import { handleMcpRoutes } from "./mcp-server.js";

const SUPABASE_URL = "https://nxtrrqkxcmkfjblbwleo.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im54dHJycWt4Y21rZmpibGJ3bGVvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NjEwMjAsImV4cCI6MjExMTAzNzAyMH0.Az8EYMaf1_3-AYqe7kf-lXU4UFswpcokD_J8kzL489o";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Dump-Token, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate"
};

async function verifySupabaseUser(request) {
  const auth = String(request.headers.get("Authorization") || "");
  const m = auth.match(/^Bearer\s+(.+)$/i);
  const token = m ? m[1].trim() : "";
  if (!token) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: "GET",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${token}`
      }
    });
    if (!res || !res.ok) return null;
    const user = await res.json();
    if (!user || typeof user.id !== "string" || !/^[0-9a-f-]{20,}$/i.test(user.id)) {
      return null;
    }
    return { id: user.id };
  } catch (_) {
    return null;
  }
}

const EXT_BY_MIME = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif"
};

function isAllowedProductImageHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return host === "yimg.jp"
    || host.endsWith(".yimg.jp")
    || host === "openfoodfacts.org"
    || host.endsWith(".openfoodfacts.org")
    || host === "r10s.jp"
    || host.endsWith(".r10s.jp")
    || host === "rakuten.co.jp"
    || host.endsWith(".rakuten.co.jp");
}

function sniffImageMime(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return "image/webp";
  return "";
}

async function fetchAllowedProductImage(rawUrl) {
  let current;
  try {
    current = new URL(rawUrl);
  } catch (_) {
    return jsonResponse({ error: "bad_url" }, 400);
  }
  if (current.protocol !== "https:" || !isAllowedProductImageHost(current.hostname)) {
    return jsonResponse({ error: "bad_url" }, 400);
  }

  let upstream = null;
  for (let hop = 0; hop < 3; hop++) {
    upstream = await fetch(current.toString(), {
      redirect: "manual",
      headers: {
        "User-Agent": "DumpAppMedia/1.0",
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
      }
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("location");
      if (!location) return jsonResponse({ error: "upstream" }, 502);
      let next;
      try {
        next = new URL(location, current);
      } catch (_) {
        return jsonResponse({ error: "upstream" }, 502);
      }
      if (next.protocol !== "https:" || !isAllowedProductImageHost(next.hostname)) {
        return jsonResponse({ error: "bad_url" }, 400);
      }
      current = next;
      continue;
    }
    break;
  }

  if (!upstream || !upstream.ok) {
    return jsonResponse({ error: "upstream" }, 502);
  }

  const buf = await upstream.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > 4 * 1024 * 1024) {
    return jsonResponse({ error: "too_large" }, 413);
  }
  const bytes = new Uint8Array(buf);
  const headerType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const mime = headerType.startsWith("image/") ? headerType : sniffImageMime(bytes);
  if (!mime) {
    return jsonResponse({ error: "not_image" }, 415);
  }

  return new Response(buf, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": mime,
      "Cache-Control": "public, max-age=86400"
    }
  });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

async function handleSleepWebhook(request, url) {
  let body = {};
  if (request.method === "POST") {
    try {
      const rawText = await request.text();
      if (rawText && rawText.trim()) {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed;
        }
      }
    } catch (_) {
      return jsonResponse({ ok: false, error: "bad_json" }, 400);
    }
  }

  const pick = (key) => {
    if (body[key] !== undefined && body[key] !== null && String(body[key]).trim() !== "") {
      return String(body[key]).trim();
    }
    const q = url.searchParams.get(key);
    return q !== null && String(q).trim() !== "" ? String(q).trim() : "";
  };

  let token = pick("token");
  if (!token) {
    const auth = String(request.headers.get("Authorization") || "");
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) token = m[1].trim();
  }
  const event = pick("event");
  if (!token) {
    return jsonResponse({ ok: false, error: "invalid_token" }, 401);
  }
  if (!event) {
    return jsonResponse({ ok: false, error: "missing_event" }, 400);
  }

  const payload = {};
  for (const k of ["at", "start", "startAt", "end", "endAt", "memo", "quality", "source", "minAutoMinutes", "mergeGapMinutes", "startDelayMinutes"]) {
    const v = pick(k);
    if (v !== "") payload[k] = v;
  }

  let upstream;
  try {
    upstream = await fetch(`${SUPABASE_URL}/rest/v1/rpc/sleep_webhook_ingest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({
        p_token: token,
        p_event: event,
        p_payload: payload
      })
    });
  } catch (_) {
    return jsonResponse({ ok: false, error: "upstream_error" }, 502);
  }

  let data;
  try {
    data = await upstream.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "upstream_bad_json" }, 502);
  }

  if (!upstream.ok && (!data || typeof data.ok !== "boolean")) {
    return jsonResponse({ ok: false, error: data?.message || "upstream_failed" }, upstream.status || 502);
  }
  const status = data && data.ok === true ? 200 : (Number(data?.status) || 400);
  return jsonResponse(data || { ok: false, error: "empty" }, status);
}

// ============================================================
// Voice / Natural-Language Assistant Parsing & Commit API
// ============================================================

const SUPPLE_UNIT_RE = /(\d+)\s*(粒|錠|カプセル|杯|スクープ|包|袋|本|枚|滴|回分|g|mg)?/i;

const KNOWN_SUPPLE_KEYWORDS = [
  "プロテイン", "ホエイプロテイン", "ソイプロテイン", "マルチビタミン", "ビタミン", "ビタミンc", "ビタミンd",
  "ビタミンb", "ビタミンe", "マルチミネラル", "オメガ3", "オメガ", "dha", "epa", "フィッシュオイル",
  "亜鉛", "マグネシウム", "鉄", "鉄分", "カルシウム", "クレアチン", "グルタミン", "bcaa", "eaa",
  "アミノ酸", "乳酸菌", "ビオフェルミン", "整腸剤", "コラーゲン", "マカ", "アシュワガンダ",
  "メラトニン", "テアニン", "グリシン", "gaba", "カフェイン", "イチョウ葉", "ルテイン", "ブルーベリー",
  "コエンザイム", "coq10", "αリポ酸", "整腸", "サプリ", "サプリメント", "エビオス", "強力わかもと"
];

const KNOWN_DRINK_KEYWORDS = [
  "コーヒー", "アイスコーヒー", "ホットコーヒー", "ブラックコーヒー", "カフェラテ", "カフェオレ",
  "エスプレッソ", "お茶", "緑茶", "烏龍茶", "ウーロン茶", "麦茶", "ほうじ茶", "ジャスミン茶",
  "紅茶", "ミルクティー", "レモンティー", "抹茶", "抹茶ラテ", "水", "お水", "ミネラルウォーター",
  "炭酸水", "白湯", "牛乳", "ミルク", "豆乳", "アーモンドミルク", "オーツミルク", "ジュース",
  "オレンジジュース", "リンゴジュース", "野菜ジュース", "トマトジュース", "コーラ", "サイダー",
  "ジンジャーエール", "スポーツドリンク", "ポカリ", "アクエリアス", "os-1", "エナジードリンク",
  "レッドブル", "モンスター", "ビール", "ハイボール", "チューハイ", "ワイン", "日本酒", "焼酎",
  "お酒", "酒", "ウイスキー", "スムージー", "ココア", "甘酒", "青汁", "ドリンク", "飲み物"
];

const KNOWN_WORKOUT_LEXICON = [
  { pattern: /腕立て伏せ|腕立て|プッシュアップ/i, name: "腕立て伏せ", category: "胸", unit: "回" },
  { pattern: /ベンチプレス/i, name: "ベンチプレス", category: "胸", unit: "回" },
  { pattern: /ダンベルフライ|チェストプレス/i, name: "ダンベルフライ", category: "胸", unit: "回" },
  { pattern: /ディップス/i, name: "ディップス", category: "胸", unit: "回" },
  { pattern: /懸垂|チンニング|プルアップ/i, name: "懸垂", category: "背中", unit: "回" },
  { pattern: /ラットプルダウン|ローイング|デッドリフト/i, name: "デッドリフト", category: "背中", unit: "回" },
  { pattern: /スクワット|ブルガリアンスクワット/i, name: "スクワット", category: "脚", unit: "回" },
  { pattern: /ランジ|レッグプレス|カーフレイズ/i, name: "ランジ", category: "脚", unit: "回" },
  { pattern: /腹筋|クランチ|シットアップ|レッグレイズ|アブローラー/i, name: "腹筋クランチ", category: "腹・体幹", unit: "回" },
  { pattern: /プランク|サイドプランク/i, name: "プランク", category: "腹・体幹", unit: "秒" },
  { pattern: /ダンベルカール|アームカール|ハンマーカール/i, name: "ダンベルカール", category: "肩・腕", unit: "回" },
  { pattern: /ショルダープレス|サイドレイズ/i, name: "ショルダープレス", category: "肩・腕", unit: "回" },
  { pattern: /バーピー/i, name: "バーピー", category: "全身・有酸素", unit: "回" },
  { pattern: /ランニング|ジョギング|ラン(?=\s|\d|$)/i, name: "ランニング", category: "全身・有酸素", unit: "分" },
  { pattern: /ウォーキング|散歩/i, name: "ウォーキング", category: "全身・有酸素", unit: "分" },
  { pattern: /エアロバイク|サイクリング|バイク/i, name: "エアロバイク", category: "全身・有酸素", unit: "分" },
  { pattern: /縄跳び|なわとび/i, name: "縄跳び", category: "全身・有酸素", unit: "分" }
];

const DEFAULT_HOUSEWORK_CATEGORIES = [
  { name: "掃除", emoji: "🧹" },
  { name: "洗濯", emoji: "🧺" },
  { name: "料理", emoji: "🍳" },
  { name: "片付け", emoji: "📦" },
  { name: "買い物", emoji: "🛒" },
  { name: "ゴミ出し", emoji: "🗑️" },
  { name: "その他", emoji: "✨" }
];

const HOUSEWORK_EMOJI_BY_CATEGORY = {
  "掃除": "🧹",
  "洗濯": "🧺",
  "料理": "🍳",
  "片付け": "📦",
  "買い物": "🛒",
  "ゴミ出し": "🗑️",
  "その他": "✨"
};

const KNOWN_HOUSEWORK_LEXICON = [
  // Laundry
  { pattern: /洗濯物?を?干し|洗濯干し|洗濯物干し/, name: "洗濯・干し", category: "洗濯", emoji: "🧺" },
  { pattern: /洗濯物?を?取り込|洗濯取り込/, name: "洗濯物取り込み", category: "洗濯", emoji: "🧺" },
  { pattern: /洗濯物?を?畳|洗濯物?を?たた|洗濯畳/, name: "洗濯物たたみ", category: "洗濯", emoji: "🧺" },
  { pattern: /洗濯機?を?回|洗濯した|洗濯し|洗濯を済|洗濯完了/, name: "洗濯", category: "洗濯", emoji: "🧺" },
  { pattern: /アイロンがけ|アイロンかけ|アイロンした|アイロンをし/, name: "アイロンがけ", category: "洗濯", emoji: "👕" },
  { pattern: /布団を?干し|布団干し/, name: "布団干し", category: "洗濯", emoji: "🧺" },
  // Dishes
  { pattern: /食器洗い|食器を?洗|皿洗い|皿を?洗|洗い物|食洗機/, name: "食器洗い", category: "料理", emoji: "🍽️" },
  // Cooking
  { pattern: /作り置き|つくおき/, name: "作り置き", category: "料理", emoji: "🍳" },
  { pattern: /お弁当?を?作|弁当作り/, name: "お弁当作り", category: "料理", emoji: "🍳" },
  { pattern: /料理を?作|料理した|夕飯を?作|夕食を?作|晩ごはんを?作|晩ご飯を?作|昼食を?作|昼ごはんを?作|昼ご飯を?作|朝食を?作|朝ごはんを?作|朝ご飯を?作|ご飯を?作|ごはんを?作|下ごしらえ|米を?研|炊飯/, name: "料理", category: "料理", emoji: "🍳" },
  // Cleaning
  { pattern: /お風呂?掃除|風呂掃除|浴槽を?洗|浴槽掃除/, name: "風呂掃除", category: "掃除", emoji: "🛁" },
  { pattern: /トイレ掃除|便器掃除|トイレを?洗|トイレを?拭/, name: "トイレ掃除", category: "掃除", emoji: "🧹" },
  { pattern: /掃除機/, name: "掃除機かけ", category: "掃除", emoji: "🧹" },
  { pattern: /クイックル|フローリング|拭き掃除|水拭き|雑巾|窓拭き|玄関掃除|部屋掃除|洗面台掃除|シンク掃除|排水溝|排水口|換気扇|エアコン掃除|コロコロ|掃除した|掃除を?し|掃除完了/, name: "掃除", category: "掃除", emoji: "🧹" },
  // Tidying
  { pattern: /ベッドメイキング|布団を?畳|布団を?たた|布団を?敷/, name: "布団・ベッド整え", category: "片付け", emoji: "📦" },
  { pattern: /衣替え/, name: "衣替え", category: "片付け", emoji: "📦" },
  { pattern: /片付け|片づけ|整理整頓/, name: "片付け", category: "片付け", emoji: "📦" },
  // Trash
  { pattern: /ゴミ出し|ごみ出し|ゴミを?出し|ごみを?出し/, name: "ゴミ出し", category: "ゴミ出し", emoji: "🗑️" },
  { pattern: /ゴミ捨て|ごみ捨て|ゴミを?捨て|ごみを?捨て/, name: "ゴミ捨て", category: "ゴミ出し", emoji: "🗑️" },
  { pattern: /ゴミまとめ|ごみまとめ|ゴミを?まとめ|ごみを?まとめ|ゴミ分別|ごみ分別/, name: "ゴミまとめ", category: "ゴミ出し", emoji: "🗑️" },
  // Errands / Other
  { pattern: /買い出し|日用品を?買|食材を?買/, name: "買い出し", category: "買い物", emoji: "🛒" },
  { pattern: /水やり|観葉植物/, name: "植物の水やり", category: "その他", emoji: "🪴" }
];

const HOUSEWORK_SYNONYM_GROUPS = [
  { group: /洗濯|干|取り込|畳|たた|アイロン/, stems: ["洗濯", "干", "取り込", "畳", "たた", "アイロン", "回"] },
  { group: /食器|皿洗|洗い物|食洗/, stems: ["食器", "皿", "洗", "食洗"] },
  { group: /風呂|浴槽/, stems: ["風呂", "浴槽", "掃除", "洗"] },
  { group: /トイレ|便器/, stems: ["トイレ", "便器", "掃除", "洗", "拭"] },
  { group: /掃除機|クイックル|拭き掃除|水拭き|雑巾|窓拭き|玄関掃除|部屋掃除|洗面台|シンク|排水溝|排水口|換気扇|エアコン掃除|コロコロ/, stems: ["掃除機", "クイックル", "拭き", "水拭き", "雑巾", "窓", "玄関", "部屋", "洗面台", "シンク", "排水", "換気扇", "エアコン", "コロコロ", "掃除"] },
  { group: /ゴミ|ごみ/, stems: ["ゴミ", "ごみ", "出", "捨", "まとめ", "分別"] },
  { group: /片付|片づ|整理|衣替え/, stems: ["片付", "片づ", "整理", "衣替え"] },
  { group: /料理|作り置き|つくおき|夕飯|夕食|晩ごはん|昼ごはん|朝ごはん|ご飯|ごはん|弁当|下ごしらえ|米を研|炊飯/, stems: ["料理", "作り置き", "つくおき", "夕飯", "夕食", "弁当", "下ごしらえ", "炊飯", "作"] }
];

function compactKey(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/[\s　・\-_'"「」『』()（）]+/g, "");
}

function getJstNowParts(nowIso) {
  let baseMs = Date.now();
  if (nowIso) {
    const parsed = Date.parse(String(nowIso));
    if (Number.isFinite(parsed)) baseMs = parsed;
  }
  const jst = new Date(baseMs + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  const hh = jst.getUTCHours();
  const mm = jst.getUTCMinutes();
  return {
    ms: baseMs,
    date: `${y}-${m}-${d}`,
    time: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
    hour: hh,
    minute: mm
  };
}

function shiftJstDateStr(dateStr, offsetDays) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offsetDays));
  return dt.toISOString().slice(0, 10);
}

function deriveMealTypeFromItems(foodItems, drinkItems, dessertItems) {
  const parts = [];
  if ((foodItems || []).length) parts.push("食事");
  if ((drinkItems || []).length) parts.push("飲料");
  if ((dessertItems || []).length) parts.push("デザート");
  return parts.join("・") || "食事";
}

function isDessertName(name) {
  const s = String(name || "");
  return /デザート|スイーツ|アイス|ケーキ|プリン|ゼリー|クッキー|ドーナツ|パフェ|チョコ|和菓子|洋菓子|スイーツ|おやつ|ティラミス|タルト|マカロン/.test(s);
}

function guessSuppleTimingFromHour(hour) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return "随時";
  if (h >= 5 && h < 11) return "朝";
  if (h >= 11 && h < 16) return "昼";
  if (h >= 16 && h < 21) return "夕";
  return "就寝前";
}

function extractTimeAndDateFromClause(clause, jstNow) {
  let date = jstNow.date;
  let time = jstNow.time;
  let explicitTime = false;
  let cleaned = String(clause || "");

  if (/一昨日|おととい/.test(cleaned)) {
    date = shiftJstDateStr(jstNow.date, -2);
    cleaned = cleaned.replace(/一昨日|おととい/g, " ");
  } else if (/昨日|きのう/.test(cleaned)) {
    date = shiftJstDateStr(jstNow.date, -1);
    cleaned = cleaned.replace(/昨日|きのう/g, " ");
  } else if (/今日|きょう/.test(cleaned)) {
    cleaned = cleaned.replace(/今日|きょう/g, " ");
  }

  const agoMin = cleaned.match(/(\d+)\s*分前/);
  if (agoMin) {
    const dt = new Date(jstNow.ms - Math.min(720, Number(agoMin[1])) * 60000 + 9 * 3600000);
    date = dt.toISOString().slice(0, 10);
    time = dt.toISOString().slice(11, 16);
    explicitTime = true;
    cleaned = cleaned.replace(agoMin[0], " ");
  }

  const agoHr = cleaned.match(/(\d+)\s*時間前/);
  if (!explicitTime && agoHr) {
    const dt = new Date(jstNow.ms - Math.min(24, Number(agoHr[1])) * 3600000 + 9 * 3600000);
    date = dt.toISOString().slice(0, 10);
    time = dt.toISOString().slice(11, 16);
    explicitTime = true;
    cleaned = cleaned.replace(agoHr[0], " ");
  }

  const colonTime = cleaned.match(/(?:^|\s|に|は)(\d{1,2}):(\d{2})(?!\d)/);
  if (!explicitTime && colonTime) {
    const hh = Math.max(0, Math.min(23, Number(colonTime[1])));
    const mm = Math.max(0, Math.min(59, Number(colonTime[2])));
    time = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    explicitTime = true;
    cleaned = cleaned.replace(colonTime[0], " ");
  }

  const jpTime = cleaned.match(/(午前|午後|朝|昼|夕方|夜)?\s*(\d{1,2})\s*時\s*(?:(半)|(\d{1,2})\s*分?)?/);
  if (!explicitTime && jpTime && !/時間/.test(cleaned.slice(jpTime.index || 0, (jpTime.index || 0) + jpTime[0].length + 2))) {
    let hh = Number(jpTime[2]);
    const mm = jpTime[3] ? 30 : (jpTime[4] ? Number(jpTime[4]) : 0);
    const prefix = jpTime[1] || "";
    if ((prefix === "午後" || prefix === "夕方" || prefix === "夜") && hh >= 1 && hh <= 11) {
      hh += 12;
    }
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      time = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
      explicitTime = true;
      cleaned = cleaned.replace(jpTime[0], " ");
    }
  }

  if (!explicitTime) {
    if (/今朝|朝ごはん|朝食/.test(clause)) time = "08:00";
    else if (/昼ごはん|昼食|ランチ|お昼/.test(clause)) time = "12:30";
    else if (/おやつ|間食/.test(clause)) time = "15:30";
    else if (/晩ごはん|夕飯|夕食|夜ごはん/.test(clause)) time = "19:30";
    else if (/夜食/.test(clause)) time = "22:30";
  }

  return { date, time, explicitTime, cleaned: cleaned.replace(/\s+/g, " ").trim() };
}

function isDrinkName(name, recentDrinkSet) {
  const key = compactKey(name);
  if (!key) return false;
  if (recentDrinkSet.has(key)) return true;
  return KNOWN_DRINK_KEYWORDS.some((kw) => {
    const k = compactKey(kw);
    return key === k || key.includes(k);
  });
}

function findMatchingSuppleMaster(fragment, masters) {
  const fKey = compactKey(fragment);
  if (!fKey) return null;
  let best = null;
  let bestScore = 0;
  for (const m of masters || []) {
    const mKey = compactKey(m?.name);
    if (!mKey) continue;
    if (mKey === fKey) return m;
    if (fKey.includes(mKey) && mKey.length > bestScore) {
      best = m;
      bestScore = mKey.length;
    } else if (mKey.includes(fKey) && fKey.length >= 2 && fKey.length > bestScore) {
      best = m;
      bestScore = fKey.length;
    }
  }
  return best;
}

function isLikelySupplementName(fragment, masters) {
  if (findMatchingSuppleMaster(fragment, masters)) return true;
  const fKey = compactKey(fragment);
  if (!fKey) return false;
  return KNOWN_SUPPLE_KEYWORDS.some((kw) => {
    const k = compactKey(kw);
    return fKey === k || fKey.includes(k);
  });
}

function splitItemTokens(text) {
  return String(text || "")
    .split(/[、,・\/／\n]+|\s+と\s+|(?<=[^\x00-\x7F])と(?=[^\x00-\x7F])|それから|あと/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function stripMealFiller(s) {
  return String(s || "")
    .replace(/^(?:朝ごはん|昼ごはん|晩ごはん|夜ごはん|夕飯|朝食|昼食|夕食|間食|おやつ|夜食|ランチ|ご飯|食事|飲料|飲み物|今朝|お昼|朝|昼|夜|夕方)(?:に|で|は|として)?\s*/g, "")
    .replace(/(?:を|が)?(?:食べた|食った|食べました|飲んだ|飲みました|摂取した|摂取しました|摂った|摂りました|飲んだよ|食べたよ|追加した|追加して|追加|記録して|記録|した|しました)$/g, "")
    .replace(/^(?:に|で|を|は|と)+|(?:に|で|を|は|と)+$/g, "")
    .trim();
}

function parseSleepClause(clause, dateTimeInfo, jstNow) {
  const c = String(clause || "");
  if (/今から寝|これから寝|おやすみ|寝ます|就寝開始/.test(c)) {
    return {
      type: "sleep",
      mode: "start",
      startAt: new Date(jstNow.ms).toISOString(),
      memo: ""
    };
  }
  if (/今起きた|起きたばかり|おはよう|起きました|起床した/.test(c)) {
    return {
      type: "sleep",
      mode: "end",
      endAt: new Date(jstNow.ms).toISOString(),
      memo: ""
    };
  }
  const spanMatch = c.match(/(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分?|半)?)\s*(?:から|〜|~|-|−)\s*(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分?|半)?)\s*(?:まで)?(?:寝|睡眠)/);
  if (spanMatch) {
    const sh = Math.max(0, Math.min(23, Number(spanMatch[1])));
    const sm = spanMatch[2] ? Number(spanMatch[2]) : (spanMatch[3] ? Number(spanMatch[3]) : (/半/.test(spanMatch[0].split(/から|〜|~|-|−/)[0]) ? 30 : 0));
    const eh = Math.max(0, Math.min(23, Number(spanMatch[4])));
    const em = spanMatch[5] ? Number(spanMatch[5]) : (spanMatch[6] ? Number(spanMatch[6]) : (/半/.test(spanMatch[0].split(/から|〜|~|-|−/)[1] || "") ? 30 : 0));
    const endDate = dateTimeInfo.date;
    let startDate = endDate;
    if (sh > eh || (sh === eh && sm >= em)) {
      startDate = shiftJstDateStr(endDate, -1);
    }
    const startAt = `${startDate}T${String(sh).padStart(2, "0")}:${String(sm).padStart(2, "0")}:00+09:00`;
    const endAt = `${endDate}T${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}:00+09:00`;
    return { type: "sleep", mode: "record", startAt, endAt, memo: "" };
  }
  const durMatch = c.match(/(\d+(?:\.\d+)?)\s*時間(?:\s*(\d+)\s*分)?\s*(?:寝た|睡眠|寝ました)/);
  if (durMatch) {
    const mins = Math.max(15, Math.min(1440, Math.round(Number(durMatch[1]) * 60 + Number(durMatch[2] || 0))));
    const endMs = jstNow.ms;
    const startMs = endMs - mins * 60000;
    return {
      type: "sleep",
      mode: "record",
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      memo: ""
    };
  }
  return null;
}

function parseChecklistClause(clause, context) {
  const c = String(clause || "").trim();
  const lists = Array.isArray(context?.checklists) ? context.checklists : [];

  // Pattern A: <listName>に<items>を追加/チェック
  let m = c.match(/^(.+?リスト|買い物|買物|持ち物|ルーティン|チェック)\s*に\s*(.+?)\s*(?:を)?\s*(追加|足して|足す|入れて|入れる|登録|チェック|完了|済|済みに)(?:して|する|した)?$/);
  let targetHint = "";
  let rawItems = "";
  let op = "add";

  if (m) {
    targetHint = m[1].trim();
    rawItems = m[2].trim();
    op = /チェック|完了|済/.test(m[3]) ? "check" : "add";
  } else {
    // Pattern B: <items>を<listName>に追加/チェック
    m = c.match(/^(.+?)\s*を\s*(.+?リスト|買い物|買物|持ち物|ルーティン|チェック)\s*に\s*(追加|足して|足す|入れて|入れる|登録|チェック|完了)(?:して|する|した)?$/);
    if (m) {
      rawItems = m[1].trim();
      targetHint = m[2].trim();
      op = /チェック|完了/.test(m[3]) ? "check" : "add";
    }
  }

  if (!rawItems) {
    // Pattern C: 買い物リスト: 牛乳、卵
    m = c.match(/^(.+?リスト)\s*[:：]\s*(.+)$/);
    if (m) {
      targetHint = m[1].trim();
      rawItems = m[2].trim();
    }
  }

  if (!rawItems) return null;

  const items = splitItemTokens(rawItems)
    .map((x) => x.replace(/^(?:と|を|も)\s*/, "").trim())
    .filter(Boolean);
  if (!items.length) return null;

  const hintKey = compactKey(targetHint);
  let matchedList = lists.find((l) => {
    const lk = compactKey(l?.title);
    return lk && (lk === hintKey || lk.includes(hintKey) || hintKey.includes(lk));
  });
  if (!matchedList && /買|かいもの/.test(targetHint)) {
    matchedList = lists.find((l) => l?.genre === "買い物") || lists[0];
  }
  if (!matchedList && lists.length) {
    matchedList = lists[0];
  }

  return {
    type: "checklist",
    op,
    listId: matchedList ? String(matchedList.id || "") : "",
    listTitle: matchedList ? String(matchedList.title || targetHint) : (targetHint || "買い物リスト"),
    items
  };
}

function parseWorkoutClause(clause, dateTimeInfo, context) {
  const c = String(clause || "").trim();
  const userEx = Array.isArray(context?.workoutExercises) ? context.workoutExercises : [];

  let matchedUser = null;
  for (const ex of userEx) {
    const k = compactKey(ex?.name);
    if (k && compactKey(c).includes(k)) {
      matchedUser = ex;
      break;
    }
  }

  let matchedLex = null;
  if (!matchedUser) {
    for (const item of KNOWN_WORKOUT_LEXICON) {
      if (item.pattern.test(c)) {
        matchedLex = item;
        break;
      }
    }
  }

  if (!matchedUser && !matchedLex) return null;

  const repsMatch = c.match(/(\d+)\s*(回|秒|分|m|メートル)/i);
  const setsMatch = c.match(/(\d+)\s*(?:セット|set)/i);
  const weightMatch = c.match(/(\d+(?:\.\d+)?)\s*(?:kg|キロ)/i);

  let unit = matchedUser?.unit || matchedLex?.unit || "回";
  let reps = matchedUser?.targetReps ? Number(matchedUser.targetReps) : 10;
  if (repsMatch) {
    reps = Math.max(1, Math.min(9999, Number(repsMatch[1])));
    const u = repsMatch[2].toLowerCase();
    unit = u === "メートル" ? "m" : u;
  }

  const sets = setsMatch ? Math.max(1, Math.min(99, Number(setsMatch[1]))) : (matchedUser?.targetSets ? Number(matchedUser.targetSets) : 1);
  const weight = weightMatch ? Math.round(Number(weightMatch[1]) * 10) / 10 : (matchedUser?.weight ?? null);

  return {
    type: "workout",
    exerciseId: matchedUser ? String(matchedUser.id || "") : "",
    exerciseName: matchedUser ? String(matchedUser.name) : matchedLex.name,
    category: matchedUser?.category || matchedLex?.category || "その他",
    date: dateTimeInfo.date,
    time: dateTimeInfo.time,
    reps,
    unit,
    sets,
    weight,
    memo: ""
  };
}

function findMatchingHouseworkTask(fragment, tasks) {
  const fKey = compactKey(fragment);
  if (!fKey || !Array.isArray(tasks) || !tasks.length) return null;

  // 1. Exact compact match
  for (const t of tasks) {
    const tKey = compactKey(t?.name);
    if (tKey && tKey === fKey) return t;
  }

  // 2. Substring match (longest key wins)
  let bestSub = null;
  let bestSubLen = 0;
  for (const t of tasks) {
    const tKey = compactKey(t?.name);
    if (!tKey) continue;
    if (fKey.includes(tKey) && tKey.length >= 2 && tKey.length > bestSubLen) {
      bestSub = t;
      bestSubLen = tKey.length;
    } else if (tKey.includes(fKey) && fKey.length >= 2 && fKey.length > bestSubLen) {
      bestSub = t;
      bestSubLen = fKey.length;
    }
  }
  if (bestSub) return bestSub;

  // 3. Synonym group overlap scoring (e.g., "洗濯物を干しました" -> "洗濯・干し")
  const fStr = String(fragment || "");
  let bestSyn = null;
  let bestScore = 0;
  for (const grp of HOUSEWORK_SYNONYM_GROUPS) {
    if (!grp.group.test(fStr)) continue;
    for (const t of tasks) {
      const tName = String(t?.name || "");
      if (!tName || !grp.group.test(tName)) continue;
      let score = 0;
      for (const stem of grp.stems) {
        if (fStr.includes(stem) && tName.includes(stem)) score += 2;
      }
      if (score === 0 && tName.includes("洗濯") && fStr.includes("洗濯")) score = 1;
      if (score > bestScore) {
        bestScore = score;
        bestSyn = t;
      }
    }
  }
  return bestScore >= 2 ? bestSyn : null;
}

function inferHouseworkCategoryAndEmoji(name, rawCategory, hwCategories) {
  const cats = Array.isArray(hwCategories) && hwCategories.length ? hwCategories : DEFAULT_HOUSEWORK_CATEGORIES;
  const trimmedCat = String(rawCategory || "").trim();
  const catObj = cats.find((c) => c && c.name === trimmedCat);
  if (catObj) {
    return {
      category: catObj.name,
      emoji: String(catObj.emoji || HOUSEWORK_EMOJI_BY_CATEGORY[catObj.name] || "✨").trim()
    };
  }
  const s = String(name || "");
  const matchedLex = KNOWN_HOUSEWORK_LEXICON.find((item) => item.pattern.test(s));
  if (matchedLex) {
    const lexCat = cats.find((c) => c && c.name === matchedLex.category);
    return {
      category: lexCat ? lexCat.name : (cats.some((c) => c && c.name === "その他") ? "その他" : ""),
      emoji: matchedLex.emoji || HOUSEWORK_EMOJI_BY_CATEGORY[matchedLex.category] || "✨"
    };
  }
  const fallbackCat = cats.some((c) => c && c.name === "その他") ? "その他" : "";
  return {
    category: fallbackCat,
    emoji: HOUSEWORK_EMOJI_BY_CATEGORY[fallbackCat] || "✨"
  };
}

function parseHouseworkClause(clause, dateTimeInfo, context) {
  const c = String(clause || "").trim();
  if (!c) return null;

  // Reject future / uncompleted intent
  if (/これから|あとで|明日|明後日|予定|しないと|しなきゃ|しなけりゃ|する予定|リストに追加|TODO|todo|やること/.test(c)) {
    return null;
  }

  // Reject eating/drinking unless explicitly washing dishes
  if (/食べた|食べました|食った|飲んだ|飲みました|摂取/.test(c) && !/食器|皿洗|洗い物|食洗/.test(c)) {
    return null;
  }

  const hwTasks = Array.isArray(context?.houseworkTasks) ? context.houseworkTasks : [];
  const hwCats = Array.isArray(context?.houseworkCategories) && context.houseworkCategories.length
    ? context.houseworkCategories
    : DEFAULT_HOUSEWORK_CATEGORIES;

  const matchedUser = findMatchingHouseworkTask(c, hwTasks);
  let matchedLex = null;
  for (const item of KNOWN_HOUSEWORK_LEXICON) {
    if (item.pattern.test(c)) {
      matchedLex = item;
      break;
    }
  }

  if (!matchedUser && !matchedLex) return null;

  const hasCompletionCue = /した|しました|やった|やりました|終えた|終わった|済んだ|完了|かけた|かけました|干した|干しました|洗った|洗いました|出した|出しました|捨てた|捨てました|片付けた|片付けました|片づけた|片づけました|作った|作りました|畳んだ|畳みました|たたんだ|たたみました|拭いた|拭きました|取り込んだ|取り込みました|回した|回しました|研いだ|研ぎました|整えた|整えました|まとめた|まとめました|分別した|分別しました|済$/.test(c);

  if (!hasCompletionCue && !matchedLex) return null;

  const countMatch = c.match(/(\d+)\s*回/);
  const count = countMatch ? Math.max(1, Math.min(99, Number(countMatch[1]))) : 1;

  if (matchedUser) {
    return {
      type: "housework",
      taskId: String(matchedUser.id || ""),
      taskName: String(matchedUser.name),
      category: String(matchedUser.category || ""),
      emoji: String(matchedUser.emoji || HOUSEWORK_EMOJI_BY_CATEGORY[matchedUser.category] || "🧹"),
      unitPrice: Math.max(0, Math.min(9999999, Math.round(Number(matchedUser.unitPrice) || 0))),
      count,
      date: dateTimeInfo.date,
      memo: "",
      isCustom: false
    };
  }

  const inferred = inferHouseworkCategoryAndEmoji(matchedLex.name, matchedLex.category, hwCats);
  return {
    type: "housework",
    taskId: "",
    taskName: matchedLex.name,
    category: inferred.category,
    emoji: matchedLex.emoji || inferred.emoji,
    unitPrice: 0,
    count,
    date: dateTimeInfo.date,
    memo: "",
    isCustom: true
  };
}

export function parseWithRules(text, context, jstNow) {
  const refNow = jstNow || getJstNowParts();
  const masters = Array.isArray(context?.suppleMasters) ? context.suppleMasters : [];
  const recentMeals = Array.isArray(context?.recentMealItems) ? context.recentMealItems : [];
  const recentDrinkSet = new Set(recentMeals.filter((x) => x && x.kind === "drink").map((x) => compactKey(x.name)));
  const recentFoodSet = new Set(recentMeals.filter((x) => x && x.kind === "food").map((x) => compactKey(x.name)));

  const clauses = String(text || "")
    .replace(/\r\n/g, "\n")
    .split(/[。\n]+|(?:\s*(?:、あと|あとで|それと|それから|あとは)\s*)/)
    .map((s) => s.trim())
    .filter(Boolean);

  const actions = [];

  for (const rawClause of clauses) {
    const dtInfo = extractTimeAndDateFromClause(rawClause, refNow);
    const clause = dtInfo.cleaned || rawClause;

    // 1. Sleep
    const sleepAct = parseSleepClause(rawClause, dtInfo, refNow);
    if (sleepAct) {
      actions.push(sleepAct);
      continue;
    }

    // 2. Checklist
    const checklistAct = parseChecklistClause(clause, context);
    if (checklistAct) {
      actions.push(checklistAct);
      continue;
    }

    // 3. Explicit DUMP lanes (TODO / Log)
    const todoMatch = clause.match(/^(?:TODO|todo|やること|タスク)[:：\s]*(.+)$/)
      || clause.match(/^(.+?)(?:を)?(?:TODO|やることリスト|タスク)に(?:追加|入れ|書|登録)(?:して|した|る)?$/);
    if (todoMatch && todoMatch[1].trim()) {
      actions.push({ type: "inbox", lane: "todo", content: todoMatch[1].trim() });
      continue;
    }
    const logMatch = clause.match(/^(?:ログ|日記|メモ)[:：\s]*(.+)$/)
      || clause.match(/^(.+?)(?:を)?(?:ログ|INBOX|インボックス)に(?:追加|保存|書|メモ|入れ)(?:して|した|る)?$/);
    if (logMatch && logMatch[1].trim()) {
      const isLog = /ログ|日記/.test(clause);
      actions.push({ type: "inbox", lane: isLog ? "log" : "inbox", content: logMatch[1].trim() });
      continue;
    }

    // 4. Workout
    const workoutAct = parseWorkoutClause(clause, dtInfo, context);
    if (workoutAct) {
      actions.push(workoutAct);
      continue;
    }

    // 4.5. Housework (completed chores)
    const houseworkAct = parseHouseworkClause(clause, dtInfo, context);
    if (houseworkAct) {
      actions.push(houseworkAct);
      continue;
    }

    // 5. Supplements & Meals/Drinks
    const hasIntakeVerb = /飲んだ|飲みました|食べた|食った|食べました|摂取|摂った|ランチ|朝ごはん|昼ごはん|晩ごはん|夜ごはん|夕飯|朝食|昼食|夕食|間食|おやつ|夜食|今朝|お昼|(?:^|[\s、。])(?:朝|昼|夜|晩)に/.test(rawClause);
    const tokens = splitItemTokens(clause);
    const suppleHits = [];
    const foodItems = [];
    const drinkItems = [];
    const dessertItems = [];

    for (const tok of tokens) {
      const cleanedTok = stripMealFiller(tok);
      if (!cleanedTok) continue;

      // Extract leading/trailing quantity for supplement detection
      const qtyMatch = cleanedTok.match(/(\d+)\s*(?:粒|錠|カプセル|杯|スクープ|包|袋|本)$/);
      const nameCandidate = qtyMatch ? cleanedTok.slice(0, qtyMatch.index).trim() : cleanedTok;
      const qty = qtyMatch ? Math.max(1, Math.min(99, Number(qtyMatch[1]))) : 1;

      const matchedMaster = findMatchingSuppleMaster(nameCandidate || cleanedTok, masters);
      const isSupple = Boolean(matchedMaster) || isLikelySupplementName(nameCandidate || cleanedTok, masters);

      if (isSupple && !isDrinkName(nameCandidate || cleanedTok, recentDrinkSet)) {
        suppleHits.push({
          suppleId: matchedMaster ? String(matchedMaster.id || "") : "",
          name: matchedMaster ? String(matchedMaster.name) : (nameCandidate || cleanedTok),
          qty
        });
        continue;
      }

      const isKnownFood = recentFoodSet.has(compactKey(cleanedTok));
      const isKnownDrink = isDrinkName(cleanedTok, recentDrinkSet);
      const isDessert = isDessertName(cleanedTok);
      if (isKnownDrink && !isKnownFood && !isDessert) {
        drinkItems.push(cleanedTok);
      } else if (hasIntakeVerb || isKnownFood || isKnownDrink || isDessert) {
        if (isKnownDrink && !isDessert) drinkItems.push(cleanedTok);
        else if (isDessert) dessertItems.push(cleanedTok);
        else foodItems.push(cleanedTok);
      }
    }

    if (suppleHits.length || foodItems.length || drinkItems.length || dessertItems.length) {
      const hourNum = Number(dtInfo.time.slice(0, 2));
      for (const s of suppleHits) {
        actions.push({
          type: "supple",
          suppleId: s.suppleId,
          name: s.name,
          qty: s.qty,
          date: dtInfo.date,
          time: dtInfo.time,
          timing: guessSuppleTimingFromHour(hourNum),
          note: ""
        });
      }
      if (foodItems.length || drinkItems.length || dessertItems.length) {
        actions.push({
          type: "meal",
          date: dtInfo.date,
          time: dtInfo.time,
          mealType: deriveMealTypeFromItems(foodItems, drinkItems, dessertItems),
          foodItems,
          drinkItems,
          dessertItems,
          note: ""
        });
      }
      continue;
    }

    // 6. Fallback -> DUMP Inbox
    actions.push({
      type: "inbox",
      lane: "inbox",
      content: rawClause
    });
  }

  return actions;
}

export function normalizeParsedActions(rawActions, context, jstNow) {
  const refNow = jstNow || getJstNowParts();
  const masters = Array.isArray(context?.suppleMasters) ? context.suppleMasters : [];
  const checklists = Array.isArray(context?.checklists) ? context.checklists : [];
  const exercises = Array.isArray(context?.workoutExercises) ? context.workoutExercises : [];
  const hwTasks = Array.isArray(context?.houseworkTasks) ? context.houseworkTasks : [];
  const hwCats = Array.isArray(context?.houseworkCategories) && context.houseworkCategories.length
    ? context.houseworkCategories
    : DEFAULT_HOUSEWORK_CATEGORIES;
  const recentMeals = Array.isArray(context?.recentMealItems) ? context.recentMealItems : [];
  const recentDrinkSet = new Set(recentMeals.filter((x) => x && x.kind === "drink").map((x) => compactKey(x.name)));
  const list = Array.isArray(rawActions) ? rawActions : [];
  const out = [];

  for (const raw of list.slice(0, 20)) {
    if (!raw || typeof raw !== "object") continue;
    const type = String(raw.type || "").trim().toLowerCase();

    if (type === "supple") {
      let suppleId = String(raw.suppleId || "").trim();
      let name = String(raw.name || raw.suppleName || "").trim();
      const matched = (suppleId && masters.find((m) => String(m.id) === suppleId))
        || findMatchingSuppleMaster(name, masters);
      if (matched) {
        suppleId = String(matched.id || "");
        name = String(matched.name || name);
      }
      if (!name) continue;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : refNow.date;
      const time = /^\d{2}:\d{2}$/.test(String(raw.time || "")) ? String(raw.time) : refNow.time;
      const qty = Math.max(1, Math.min(99, parseInt(raw.qty, 10) || 1));
      const validTimings = ["朝", "昼", "夕", "就寝前", "随時"];
      const timing = validTimings.includes(raw.timing) ? raw.timing : guessSuppleTimingFromHour(Number(time.slice(0, 2)));
      const note = String(raw.note || "").trim();
      out.push({
        type: "supple",
        selected: true,
        suppleId,
        name,
        qty,
        date,
        time,
        timing,
        note,
        summary: `${name} ×${qty}`,
        detail: `${date} ${time} · ${timing}${matched ? "" : "（新規サプリ追加）"}`
      });
    } else if (type === "meal") {
      let foodItems = Array.isArray(raw.foodItems) ? raw.foodItems.map((s) => String(s || "").trim()).filter(Boolean) : [];
      let drinkItems = Array.isArray(raw.drinkItems) ? raw.drinkItems.map((s) => String(s || "").trim()).filter(Boolean) : [];
      let dessertItems = Array.isArray(raw.dessertItems) ? raw.dessertItems.map((s) => String(s || "").trim()).filter(Boolean) : [];
      // Ensure known drinks / desserts inside foodItems move to the right buckets
      const nextFood = [];
      for (const f of foodItems) {
        if (isDrinkName(f, recentDrinkSet) && !isDessertName(f) && !drinkItems.includes(f)) drinkItems.push(f);
        else if (isDessertName(f) && !dessertItems.includes(f)) dessertItems.push(f);
        else nextFood.push(f);
      }
      foodItems = nextFood;
      if (!foodItems.length && !drinkItems.length && !dessertItems.length) continue;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : refNow.date;
      const time = /^\d{2}:\d{2}$/.test(String(raw.time || "")) ? String(raw.time) : refNow.time;
      const mealType = deriveMealTypeFromItems(foodItems, drinkItems, dessertItems);
      const note = String(raw.note || "").trim();
      const parts = [];
      if (foodItems.length) parts.push(foodItems.join("・"));
      if (drinkItems.length) parts.push(`🥤${drinkItems.join("・")}`);
      if (dessertItems.length) parts.push(`🍰${dessertItems.join("・")}`);
      out.push({
        type: "meal",
        selected: true,
        date,
        time,
        mealType,
        foodItems,
        drinkItems,
        dessertItems,
        note,
        summary: parts.join(" / "),
        detail: `${date} ${time} · ${mealType}`
      });
    } else if (type === "inbox") {
      const content = String(raw.content || raw.text || "").trim();
      if (!content) continue;
      const laneRaw = String(raw.lane || "inbox").trim().toLowerCase();
      const lane = (laneRaw === "todo" || laneRaw === "log") ? laneRaw : "inbox";
      const laneLabel = lane === "todo" ? "やることリスト" : (lane === "log" ? "ログ" : "INBOX");
      out.push({
        type: "inbox",
        selected: true,
        lane,
        content,
        summary: content,
        detail: `DUMP保存先: ${laneLabel}`
      });
    } else if (type === "checklist") {
      const op = String(raw.op || "add").trim().toLowerCase() === "check" ? "check" : "add";
      const items = Array.isArray(raw.items)
        ? raw.items.map((s) => String(s || "").trim()).filter(Boolean)
        : (raw.item ? [String(raw.item).trim()] : []);
      if (!items.length) continue;
      let listId = String(raw.listId || "").trim();
      let listTitle = String(raw.listTitle || "").trim();
      const matched = (listId && checklists.find((l) => String(l.id) === listId))
        || checklists.find((l) => listTitle && (compactKey(l.title).includes(compactKey(listTitle)) || compactKey(listTitle).includes(compactKey(l.title))))
        || checklists[0];
      if (matched) {
        listId = String(matched.id || "");
        listTitle = String(matched.title || listTitle);
      } else if (!listTitle) {
        listTitle = "メモリスト";
      }
      out.push({
        type: "checklist",
        selected: true,
        op,
        listId,
        listTitle,
        items,
        summary: `${listTitle}: ${items.join("、")}`,
        detail: op === "check" ? "項目をチェック済みにする" : "チェックリストへ追加"
      });
    } else if (type === "workout") {
      let exerciseId = String(raw.exerciseId || "").trim();
      let exerciseName = String(raw.exerciseName || raw.name || "").trim();
      const matched = (exerciseId && exercises.find((e) => String(e.id) === exerciseId))
        || exercises.find((e) => exerciseName && (compactKey(e.name).includes(compactKey(exerciseName)) || compactKey(exerciseName).includes(compactKey(e.name))));
      if (matched) {
        exerciseId = String(matched.id || "");
        exerciseName = String(matched.name || exerciseName);
      }
      if (!exerciseName) continue;
      const validCats = ["胸", "背中", "脚", "腹・体幹", "肩・腕", "全身・有酸素", "その他"];
      const category = validCats.includes(raw.category) ? raw.category : (matched?.category || "その他");
      const validUnits = ["回", "秒", "分", "m"];
      const unit = validUnits.includes(raw.unit) ? raw.unit : (matched?.unit || "回");
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : refNow.date;
      const time = /^\d{2}:\d{2}$/.test(String(raw.time || "")) ? String(raw.time) : refNow.time;
      const reps = Math.max(1, Math.min(9999, parseInt(raw.reps, 10) || 10));
      const sets = Math.max(1, Math.min(99, parseInt(raw.sets, 10) || 1));
      const weightNum = raw.weight != null && raw.weight !== "" ? Number(raw.weight) : null;
      const weight = (weightNum != null && Number.isFinite(weightNum) && weightNum > 0) ? Math.round(weightNum * 10) / 10 : null;
      const memo = String(raw.memo || raw.note || "").trim();
      out.push({
        type: "workout",
        selected: true,
        exerciseId,
        exerciseName,
        category,
        date,
        time,
        reps,
        unit,
        sets,
        weight,
        memo,
        summary: `${exerciseName} ${reps}${unit} × ${sets}セット${weight ? ` (${weight}kg)` : ""}`,
        detail: `${date} ${time} · ${category}`
      });
    } else if (type === "housework") {
      const explicitCustom = raw.isCustom === true || String(raw.taskId || "").trim() === "__custom__";
      let taskId = explicitCustom ? "" : String(raw.taskId || "").trim();
      let taskName = String(raw.taskName || raw.name || "").trim().slice(0, 60);
      const matched = explicitCustom
        ? null
        : ((taskId && hwTasks.find((t) => String(t.id) === taskId)) || findMatchingHouseworkTask(taskName, hwTasks));

      let category = "";
      let emoji = "🧹";
      let unitPrice = 0;
      let isCustom = true;

      if (matched) {
        taskId = String(matched.id || "");
        taskName = String(matched.name || taskName).slice(0, 60);
        category = String(matched.category || "");
        emoji = String(matched.emoji || HOUSEWORK_EMOJI_BY_CATEGORY[category] || "🧹").trim().slice(0, 8) || "🧹";
        const rawPrice = raw.unitPrice != null && raw.unitPrice !== "" ? Math.round(Number(raw.unitPrice)) : NaN;
        unitPrice = Number.isFinite(rawPrice) && rawPrice >= 0
          ? Math.min(9999999, rawPrice)
          : Math.max(0, Math.min(9999999, Math.round(Number(matched.unitPrice) || 0)));
        isCustom = false;
      } else {
        if (!taskName) continue;
        const inferred = inferHouseworkCategoryAndEmoji(taskName, raw.category, hwCats);
        category = inferred.category;
        const rawEmoji = String(raw.emoji || "").trim().slice(0, 8);
        emoji = rawEmoji || inferred.emoji || "✨";
        const rawPrice = raw.unitPrice != null && raw.unitPrice !== "" ? Math.round(Number(raw.unitPrice)) : NaN;
        unitPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.min(9999999, rawPrice) : 0;
        isCustom = true;
      }

      const count = Math.max(1, Math.min(99, parseInt(raw.count, 10) || 1));
      const amount = unitPrice * count;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : refNow.date;
      const memo = String(raw.memo || raw.note || "").trim().slice(0, 120);
      const summary = `${taskName}${count > 1 ? ` ×${count}` : ""}`;
      const detailParts = [date];
      if (category) detailParts.push(category);
      if (amount > 0) detailParts.push(`+${amount}P`);
      detailParts.push(matched ? "家事タブ（未承認）" : "家事タブ（新規登録・未承認）");

      out.push({
        type: "housework",
        selected: true,
        taskId,
        taskName,
        category,
        emoji,
        unitPrice,
        count,
        amount,
        date,
        memo,
        isCustom,
        summary,
        detail: detailParts.join(" · ")
      });
    } else if (type === "sleep") {
      const modeRaw = String(raw.mode || "record").trim().toLowerCase();
      const mode = (modeRaw === "start" || modeRaw === "end") ? modeRaw : "record";
      const memo = String(raw.memo || raw.note || "").trim();
      if (mode === "start") {
        const startAt = raw.startAt || new Date(refNow.ms).toISOString();
        out.push({
          type: "sleep",
          selected: true,
          mode,
          startAt,
          memo,
          summary: "就寝開始を記録",
          detail: `${refNow.date} ${refNow.time}〜`
        });
      } else if (mode === "end") {
        const endAt = raw.endAt || new Date(refNow.ms).toISOString();
        out.push({
          type: "sleep",
          selected: true,
          mode,
          endAt,
          memo,
          summary: "起床（就寝終了）を記録",
          detail: `${refNow.date} ${refNow.time} 起床`
        });
      } else {
        const startAt = String(raw.startAt || "").trim();
        const endAt = String(raw.endAt || "").trim();
        if (!startAt || !endAt) continue;
        const qualityNum = raw.quality != null && raw.quality !== "" ? parseInt(raw.quality, 10) : null;
        const quality = (qualityNum != null && qualityNum >= 1 && qualityNum <= 5) ? qualityNum : null;
        const startD = new Date(startAt);
        const endD = new Date(endAt);
        const mins = (!Number.isNaN(startD.getTime()) && !Number.isNaN(endD.getTime()))
          ? Math.max(1, Math.round((endD.getTime() - startD.getTime()) / 60000))
          : 0;
        const durLabel = mins ? `${Math.floor(mins / 60)}時間${String(mins % 60).padStart(2, "0")}分` : "睡眠記録";
        out.push({
          type: "sleep",
          selected: true,
          mode: "record",
          startAt,
          endAt,
          quality,
          memo,
          summary: `睡眠 ${durLabel}`,
          detail: `${startAt.slice(11, 16)} 〜 ${endAt.slice(11, 16)}`
        });
      }
    }
  }
  return out;
}

const DEFAULT_GEMINI_MODELS = [
  "gemini-helium",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite"
];

const DEFAULT_ASSISTANT_GEMINI_MODELS = DEFAULT_GEMINI_MODELS.slice();

function buildGeminiModelChain(rawEnvValue, fallbackModels = DEFAULT_GEMINI_MODELS) {
  const raw = String(rawEnvValue || "").trim();
  if (!raw) return fallbackModels.slice();
  const seen = new Set();
  const out = [];
  for (const candidate of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    if (!seen.has(candidate)) {
      seen.add(candidate);
      out.push(candidate);
    }
  }
  for (const model of fallbackModels) {
    if (!seen.has(model)) {
      seen.add(model);
      out.push(model);
    }
  }
  return out.length ? out : fallbackModels.slice();
}

function getGeminiModelChain(env) {
  return buildGeminiModelChain(env?.GEMINI_MODEL, DEFAULT_GEMINI_MODELS);
}

function getAssistantGeminiModelChain(env) {
  return buildGeminiModelChain(env?.GEMINI_ASSISTANT_MODEL || env?.GEMINI_MODEL, DEFAULT_ASSISTANT_GEMINI_MODELS);
}

function buildGeminiGenerationConfig(model, { responseMimeType = "application/json", fast = false, maxOutputTokens = null } = {}) {
  const config = {};
  if (responseMimeType) config.responseMimeType = responseMimeType;
  if (Number.isInteger(maxOutputTokens) && maxOutputTokens > 0) {
    config.maxOutputTokens = maxOutputTokens;
  }
  if (fast) {
    const m = String(model || "");
    if (/gemini-(?:4-)?helium|gemini-3\.5-flash(?:-lite)?|gemini-3\.6-flash|gemini-3\.1-flash-lite|gemini-3-flash-preview/i.test(m)) {
      config.thinkingConfig = { thinkingLevel: "MINIMAL" };
    } else if (/gemini-(?:4-|3\.8-|3\.1-pro|3-pro|2\.5-)/i.test(m)) {
      config.thinkingConfig = { thinkingLevel: "LOW" };
    }
  }
  return config;
}

function extractGeminiResponseText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || !parts.length) return "";
  const nonThoughtTexts = parts
    .filter((p) => p && !p.thought && typeof p.text === "string")
    .map((p) => p.text);
  if (nonThoughtTexts.length) return nonThoughtTexts.join("");
  const firstTextPart = parts.find((p) => p && typeof p.text === "string");
  return firstTextPart ? firstTextPart.text : "";
}

function parseGeminiJsonText(rawText) {
  let cleaned = String(rawText || "").trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return JSON.parse(cleaned);
}

function compactAssistantContext(context) {
  const toTrimmedNames = (arr, field, maxCount, maxLen = 50) => {
    const out = [];
    const list = Array.isArray(arr) ? arr : [];
    for (const item of list) {
      const val = String(item?.[field] || "").trim().slice(0, maxLen);
      if (val) out.push(val);
      if (out.length >= maxCount) break;
    }
    return out;
  };

  const supple = toTrimmedNames(context?.suppleMasters, "name", 60, 50);

  const recentRaw = Array.isArray(context?.recentMealItems) ? context.recentMealItems : [];
  const food = [];
  const drink = [];
  for (const it of recentRaw) {
    const name = String(it?.name || "").trim().slice(0, 40);
    if (!name) continue;
    if (it?.kind === "drink") {
      if (drink.length < 15) drink.push(name);
    } else if (food.length < 20) {
      food.push(name);
    }
    if (food.length >= 20 && drink.length >= 15) break;
  }

  const lists = toTrimmedNames(context?.checklists, "title", 25, 50);
  const workouts = toTrimmedNames(context?.workoutExercises, "name", 35, 50);
  const housework = toTrimmedNames(context?.houseworkTasks, "name", 40, 50);
  const houseworkCategories = toTrimmedNames(context?.houseworkCategories, "name", 15, 30);

  const compact = {};
  if (supple.length) compact.supple = supple;
  if (food.length) compact.food = food;
  if (drink.length) compact.drink = drink;
  if (lists.length) compact.lists = lists;
  if (workouts.length) compact.workouts = workouts;
  if (housework.length) compact.housework = housework;
  if (houseworkCategories.length) compact.houseworkCategories = houseworkCategories;
  return compact;
}

async function parseWithGemini(text, context, jstNow, env, lang) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key", geminiMs: 0 };
  const models = getAssistantGeminiModelChain(env);
  const userLang = String(lang || "ja").trim() || "ja";
  const compactCtx = compactAssistantContext(context);
  const geminiStartedAt = Date.now();

  const systemPrompt = [
    "個人記録アプリ「DUMP」の多言語・自然言語パーサー。",
    `入力テキスト(UI言語:${userLang}、多言語対応)を分割解析し、JSON {"actions":[...]} のみ返す。`,
    "テキスト値は入力言語・表記を維持。列挙値(type,timing,lane,op,category,unit,mode)は正規値のみ使用。",
    "空文字・空配列・null・省略可能なデフォルト値・IDフィールドは出力しない。",
    `現在時刻(JST): ${jstNow.date} ${jstNow.time} (+09:00)`,
    `コンテキスト: ${JSON.stringify(compactCtx)}`,
    "actions仕様(必須以外は該当時のみ出力):",
    '1. supple: {"type":"supple","name":"","qty":1以外,"date":今日以外,"time":現在以外,"timing":"朝|昼|夕|就寝前|随時","note":""} (プロテイン/ビタミン/ミネラル/アミノ酸/整腸剤等。nameは可能な限りsuppleと一致)',
    '2. meal: {"type":"meal","foodItems":[],"drinkItems":[],"dessertItems":[],"date":今日以外,"time":現在以外,"note":""} (foodItems/drinkItems/dessertItemsは該当のみ。mealType不要)',
    '3. inbox: {"type":"inbox","content":"","lane":"todo|log"} (todo=未完了のやること/タスク, log=日記/出来事/感想。完了した家事はinboxにせずhouseworkにする。inboxはlane省略)',
    '4. checklist: {"type":"checklist","items":[],"listTitle":"","op":"check"} (addはop省略。listTitleは可能な限りlistsと一致)',
    '5. workout: {"type":"workout","exerciseName":"","reps":10以外,"unit":"秒|分|m","sets":1以外,"weight":正数,"category":"胸|背中|脚|腹・体幹|肩・腕|全身・有酸素|その他","date":今日以外,"time":現在以外,"memo":""} (exerciseNameは可能な限りworkoutsと一致、unit回は省略)',
    '6. sleep: {"type":"sleep","mode":"start|end|record","startAt":"ISO(+09:00)","endAt":"ISO(+09:00)","quality":1-5,"memo":""} (recordのみstartAt/endAt必須)',
    '7. housework: {"type":"housework","taskName":"","category":"掃除|洗濯|料理|片付け|買い物|ゴミ出し|その他","count":1以外,"date":今日以外,"memo":""} (完了した家事: 洗濯物を干す/取り込む/畳む、食器洗い、掃除機、風呂/トイレ掃除、ゴミ出し、料理作り、片付け等。taskNameは可能な限りhousework配列の既存家事名と一致させる。未完了の予定・やることはinboxのlane="todo")'
  ].join("\n");

  const attempts = [];
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text }] }],
          generationConfig: buildGeminiGenerationConfig(model, {
            responseMimeType: "application/json",
            fast: true,
            maxOutputTokens: 1024
          })
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      const rawText = extractGeminiResponseText(data);
      const parsed = parseGeminiJsonText(rawText);
      const actions = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.actions) ? parsed.actions : []);
      if (!actions.length) {
        attempts.push(`${model}:empty_actions`);
        continue;
      }
      return { ok: true, actions, model, geminiMs: Date.now() - geminiStartedAt };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    ok: false,
    reason: attempts.length ? attempts.join(" -> ") : "gemini_failed",
    geminiMs: Date.now() - geminiStartedAt
  };
}

function extractAssistantAuth(request, url, body) {
  const authHeader = String(request.headers.get("Authorization") || "");
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearer = m ? m[1].trim() : "";
  let jwt = "";
  let webhookToken = "";

  if (bearer) {
    if (/^[^.]+\.[^.]+\.[^.]+$/.test(bearer)) {
      jwt = bearer;
    } else if (bearer.length >= 16) {
      webhookToken = bearer;
    }
  }
  if (!webhookToken && body && typeof body.token === "string" && body.token.trim()) {
    webhookToken = body.token.trim();
  }
  if (!webhookToken) {
    const hdrTok = String(request.headers.get("X-Dump-Token") || "").trim();
    if (hdrTok) webhookToken = hdrTok;
  }
  if (!webhookToken) {
    const qTok = String(url.searchParams.get("token") || "").trim();
    if (qTok) webhookToken = qTok;
  }
  return { jwt, webhookToken };
}

async function callSupabaseAssistantRpc(rpcName, rpcBody, auth) {
  if (!auth.jwt && !auth.webhookToken) {
    return { ok: false, status: 401, data: { ok: false, error: "unauthorized" } };
  }
  const payload = { ...rpcBody };
  payload.p_token = auth.jwt ? null : auth.webhookToken;
  const upstream = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${rpcName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": `Bearer ${auth.jwt || SUPABASE_ANON_KEY}`
    },
    body: JSON.stringify(payload)
  });
  let data = null;
  try {
    data = await upstream.json();
  } catch (_) {
    return { ok: false, status: 502, data: { ok: false, error: "upstream_bad_json" } };
  }
  if (!upstream.ok && (!data || typeof data.ok !== "boolean")) {
    return { ok: false, status: upstream.status || 502, data: { ok: false, error: data?.message || "upstream_failed" } };
  }
  const status = data && data.ok === true ? 200 : (Number(data?.status) || 400);
  return { ok: Boolean(data && data.ok === true), status, data };
}

const ASSISTANT_CONTEXT_CACHE = new Map();
const ASSISTANT_CONTEXT_CACHE_TTL_MS = 5 * 60 * 1000;
const ASSISTANT_CONTEXT_CACHE_MAX_ENTRIES = 200;

function getJwtExpiryMs(jwt) {
  try {
    const parts = String(jwt || "").split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded));
    const exp = Number(decoded?.exp);
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
  } catch (_) {
    return null;
  }
}

async function getAssistantAuthCacheKey(auth) {
  const raw = auth?.jwt ? `jwt:${auth.jwt}` : (auth?.webhookToken ? `tok:${auth.webhookToken}` : "");
  if (!raw) return "";
  return sha256Hex(raw);
}

function getCachedAssistantContext(cacheKey) {
  if (!cacheKey) return null;
  const entry = ASSISTANT_CONTEXT_CACHE.get(cacheKey);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    ASSISTANT_CONTEXT_CACHE.delete(cacheKey);
    return null;
  }
  return entry.context;
}

function setCachedAssistantContext(cacheKey, context, auth) {
  if (!cacheKey || !context || typeof context !== "object") return;
  const expMs = auth?.jwt ? getJwtExpiryMs(auth.jwt) : null;
  const expiresAt = Math.min(
    Date.now() + ASSISTANT_CONTEXT_CACHE_TTL_MS,
    expMs ? expMs - 10000 : Infinity
  );
  if (expiresAt <= Date.now()) return;
  if (ASSISTANT_CONTEXT_CACHE.size >= ASSISTANT_CONTEXT_CACHE_MAX_ENTRIES && !ASSISTANT_CONTEXT_CACHE.has(cacheKey)) {
    const oldestKey = ASSISTANT_CONTEXT_CACHE.keys().next().value;
    if (oldestKey !== undefined) ASSISTANT_CONTEXT_CACHE.delete(oldestKey);
  }
  ASSISTANT_CONTEXT_CACHE.set(cacheKey, { context, expiresAt });
}

function invalidateAssistantContextCache(cacheKey) {
  if (cacheKey) ASSISTANT_CONTEXT_CACHE.delete(cacheKey);
}

function sanitizeClientAssistantContext(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const hasKnownArray = Array.isArray(raw.suppleMasters)
    || Array.isArray(raw.recentMealItems)
    || Array.isArray(raw.checklists)
    || Array.isArray(raw.workoutExercises)
    || Array.isArray(raw.houseworkTasks);
  if (!hasKnownArray) return null;
  const clip = (v) => String(v || "").trim().slice(0, 80);
  const suppleMasters = (Array.isArray(raw.suppleMasters) ? raw.suppleMasters : [])
    .slice(0, 80)
    .map((m) => ({
      id: clip(m?.id),
      name: clip(m?.name),
      category: clip(m?.category || "その他"),
      dose: clip(m?.dose),
      dailyDose: m?.dailyDose ?? null
    }))
    .filter((m) => m.name);
  const recentMealItems = (Array.isArray(raw.recentMealItems) ? raw.recentMealItems : [])
    .slice(0, 60)
    .map((it) => ({
      name: clip(it?.name),
      kind: it?.kind === "drink" ? "drink" : "food"
    }))
    .filter((it) => it.name);
  const checklists = (Array.isArray(raw.checklists) ? raw.checklists : [])
    .slice(0, 40)
    .map((l) => ({
      id: clip(l?.id),
      title: clip(l?.title),
      genre: clip(l?.genre || "その他"),
      itemCount: Number.isFinite(Number(l?.itemCount)) ? Math.max(0, Math.floor(Number(l.itemCount))) : 0
    }))
    .filter((l) => l.title);
  const workoutExercises = (Array.isArray(raw.workoutExercises) ? raw.workoutExercises : [])
    .slice(0, 50)
    .map((ex) => ({
      id: clip(ex?.id),
      name: clip(ex?.name),
      category: clip(ex?.category || "その他"),
      unit: clip(ex?.unit || "回"),
      targetReps: ex?.targetReps ?? null,
      targetSets: ex?.targetSets ?? null,
      weight: ex?.weight ?? null
    }))
    .filter((ex) => ex.name);
  const houseworkTasks = (Array.isArray(raw.houseworkTasks) ? raw.houseworkTasks : [])
    .slice(0, 60)
    .map((t) => ({
      id: clip(t?.id),
      name: clip(t?.name),
      category: clip(t?.category || ""),
      emoji: String(t?.emoji || "🧹").trim().slice(0, 8) || "🧹",
      unitPrice: Number.isFinite(Number(t?.unitPrice)) ? Math.max(0, Math.min(9999999, Math.round(Number(t.unitPrice)))) : 0
    }))
    .filter((t) => t.name);
  const houseworkCategories = (Array.isArray(raw.houseworkCategories) ? raw.houseworkCategories : [])
    .slice(0, 30)
    .map((c) => ({
      name: String(c?.name || "").trim().slice(0, 30),
      emoji: String(c?.emoji || "✨").trim().slice(0, 8) || "✨"
    }))
    .filter((c) => c.name);
  return { suppleMasters, recentMealItems, checklists, workoutExercises, houseworkTasks, houseworkCategories };
}

async function handleAssistantContext(request, url) {
  const auth = extractAssistantAuth(request, url, null);
  if (!auth.jwt && !auth.webhookToken) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  const cacheKey = await getAssistantAuthCacheKey(auth);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  if (!forceRefresh) {
    const cached = getCachedAssistantContext(cacheKey);
    if (cached) {
      return jsonResponse({ ok: true, cached: true, context: cached });
    }
  }
  const ctxRes = await callSupabaseAssistantRpc("assistant_get_context", {}, auth);
  if (!ctxRes.ok) {
    return jsonResponse(ctxRes.data, ctxRes.status);
  }
  const context = ctxRes.data.context || {};
  setCachedAssistantContext(cacheKey, context, auth);
  return jsonResponse({ ok: true, cached: false, context });
}

async function handleAssistantStatus(request, url, env) {
  const auth = extractAssistantAuth(request, url, null);
  const ctxRes = await callSupabaseAssistantRpc("assistant_get_context", {}, auth);
  if (!ctxRes.ok) {
    return jsonResponse(ctxRes.data, ctxRes.status);
  }
  const cacheKey = await getAssistantAuthCacheKey(auth);
  setCachedAssistantContext(cacheKey, ctxRes.data.context || {}, auth);
  const chain = getAssistantGeminiModelChain(env);
  return jsonResponse({
    ok: true,
    geminiConfigured: Boolean(env?.GEMINI_API_KEY),
    model: chain[0],
    models: chain
  });
}

async function handleAssistantParse(request, url, env) {
  const startedAt = Date.now();
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }
  const auth = extractAssistantAuth(request, url, body);
  if (!auth.jwt && !auth.webhookToken) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  const text = String(body?.text || "").trim();
  if (!text) {
    return jsonResponse({ ok: false, error: "empty_text" }, 400);
  }
  if (text.length > 2000) {
    return jsonResponse({ ok: false, error: "text_too_long" }, 400);
  }

  const contextStartedAt = Date.now();
  const cacheKey = await getAssistantAuthCacheKey(auth);
  let context = getCachedAssistantContext(cacheKey);
  let contextSource = "worker_cache";

  if (!context) {
    const clientCtx = auth.jwt ? sanitizeClientAssistantContext(body?.context) : null;
    if (clientCtx) {
      const user = await verifySupabaseUser(request);
      if (!user) {
        return jsonResponse({ ok: false, error: "unauthorized" }, 401);
      }
      context = clientCtx;
      contextSource = "client_prefetched";
      setCachedAssistantContext(cacheKey, context, auth);
    } else {
      const ctxRes = await callSupabaseAssistantRpc("assistant_get_context", {}, auth);
      if (!ctxRes.ok) {
        return jsonResponse(ctxRes.data, ctxRes.status);
      }
      context = ctxRes.data.context || {};
      contextSource = "supabase_rpc";
      setCachedAssistantContext(cacheKey, context, auth);
    }
  }
  const contextMs = Date.now() - contextStartedAt;

  const jstNow = getJstNowParts(body?.nowIso);
  const reqLang = String(body?.lang || "ja").trim() || "ja";
  let engine = "rules";
  let usedModel = null;
  let fallbackReason = null;
  let geminiMs = 0;
  let rawActions = [];

  if (env?.GEMINI_API_KEY) {
    const gem = await parseWithGemini(text, context, jstNow, env, reqLang);
    geminiMs = Number(gem.geminiMs) || 0;
    if (gem.ok && Array.isArray(gem.actions) && gem.actions.length) {
      rawActions = gem.actions;
      engine = "gemini";
      usedModel = gem.model || null;
    } else {
      fallbackReason = gem.reason || "gemini_failed";
    }
  }

  if (engine !== "gemini") {
    rawActions = parseWithRules(text, context, jstNow);
  }

  let actions = normalizeParsedActions(rawActions, context, jstNow);
  if (!actions.length) {
    if (engine === "gemini") {
      fallbackReason = "gemini_unusable_output";
      engine = "rules";
      usedModel = null;
      actions = normalizeParsedActions(parseWithRules(text, context, jstNow), context, jstNow);
    }
    if (!actions.length) {
      actions = normalizeParsedActions([{ type: "inbox", lane: "inbox", content: text }], context, jstNow);
    }
  }

  const totalMs = Date.now() - startedAt;
  return jsonResponse({
    ok: true,
    engine,
    model: usedModel,
    fallbackReason,
    elapsedMs: totalMs,
    timings: {
      contextMs,
      geminiMs,
      totalMs,
      contextSource
    },
    text,
    actions,
    context
  });
}

const I18N_LANG_NAMES = {
  en: "English",
  "zh-CN": "Simplified Chinese (简体中文)",
  "zh-TW": "Traditional Chinese (繁體中文)",
  ko: "Korean (한국어)",
  es: "Spanish (Español)",
  fr: "French (Français)",
  id: "Indonesian (Bahasa Indonesia)",
  vi: "Vietnamese (Tiếng Việt)",
  fil: "Filipino (Tagalog / Filipino)",
  ms: "Malay (Bahasa Melayu)",
  th: "Thai (ไทย)"
};

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function translateBatchWithGemini(texts, lang, env) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key" };
  const targetName = I18N_LANG_NAMES[lang];
  if (!targetName) return { ok: false, reason: "unsupported_lang" };
  const models = getGeminiModelChain(env);

  const systemPrompt = [
    `You are a professional UI and East Asian fortune-telling (Sanmeigaku / Zi Wei Dou Shu / Four Pillars / Bazi) translator.`,
    `Translate each Japanese string in the input JSON array into natural, accurate ${targetName}.`,
    `Rules:`,
    `1. Return ONLY a JSON object: {"translations": ["...", ...]} with the EXACT same array length and order as the input.`,
    `2. Preserve all emojis, symbols, numbers, line breaks, and placeholders like {n} or {name}.`,
    `3. For traditional East Asian astrology terms (palace names, stars, stems/branches, five elements), translate clearly into ${targetName} so users understand the meaning naturally.`,
    `4. Keep UI labels concise and idiomatic in ${targetName}.`
  ].join("\n");

  const attempts = [];
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: JSON.stringify({ texts }) }] }],
          generationConfig: buildGeminiGenerationConfig(model, {
            responseMimeType: "application/json",
            fast: true
          })
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      const rawText = extractGeminiResponseText(data);
      const parsed = parseGeminiJsonText(rawText);
      const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.translations) ? parsed.translations : null);
      if (!list || list.length !== texts.length) {
        attempts.push(`${model}:length_mismatch`);
        continue;
      }
      return { ok: true, translations: list.map((v, i) => (typeof v === "string" && v.trim() ? v : texts[i])) };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, reason: attempts.length ? attempts.join(" -> ") : "gemini_failed" };
}

async function handleI18nTranslate(request, env) {
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }
  const lang = String(body?.lang || "").trim();
  if (!I18N_LANG_NAMES[lang]) {
    return jsonResponse({ ok: false, error: "unsupported_lang" }, 400);
  }
  const rawTexts = Array.isArray(body?.texts) ? body.texts : [];
  const unique = [];
  const seen = new Set();
  let totalChars = 0;
  for (const item of rawTexts) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 4000 || seen.has(trimmed)) continue;
    if (unique.length >= 40 || totalChars + trimmed.length > 16000) break;
    seen.add(trimmed);
    unique.push(trimmed);
    totalChars += trimmed.length;
  }
  if (!unique.length) {
    return jsonResponse({ ok: true, lang, translations: {}, cachedCount: 0, translatedCount: 0 });
  }

  const hashes = await Promise.all(unique.map((t) => sha256Hex(t)));
  const translations = {};
  const misses = [];
  let cachedCount = 0;

  if (env?.MEDIA_BUCKET) {
    const r2Results = await Promise.all(
      hashes.map(async (h) => {
        try {
          const obj = await env.MEDIA_BUCKET.get(`i18n-cache/${lang}/${h}.json`);
          if (!obj) return null;
          const data = await obj.json();
          return data && typeof data.t === "string" ? data.t : null;
        } catch (_) {
          return null;
        }
      })
    );
    unique.forEach((orig, idx) => {
      const hit = r2Results[idx];
      if (hit) {
        translations[orig] = hit;
        cachedCount++;
      } else {
        misses.push({ orig, hash: hashes[idx] });
      }
    });
  } else {
    unique.forEach((orig, idx) => misses.push({ orig, hash: hashes[idx] }));
  }

  let translatedCount = 0;
  if (misses.length) {
    const gem = await translateBatchWithGemini(misses.map((m) => m.orig), lang, env);
    if (!gem.ok) {
      return jsonResponse({ ok: false, error: gem.reason || "translate_failed", translations, cachedCount }, 502);
    }
    const writes = [];
    misses.forEach((m, idx) => {
      const tr = gem.translations[idx];
      translations[m.orig] = tr;
      translatedCount++;
      if (env?.MEDIA_BUCKET && tr && tr !== m.orig) {
        writes.push(
          env.MEDIA_BUCKET.put(
            `i18n-cache/${lang}/${m.hash}.json`,
            JSON.stringify({ o: m.orig, t: tr }),
            { httpMetadata: { contentType: "application/json" } }
          ).catch(() => { })
        );
      }
    });
    if (writes.length) {
      await Promise.allSettled(writes);
    }
  }

  return jsonResponse({ ok: true, lang, translations, cachedCount, translatedCount });
}

async function handleAssistantCommit(request, url) {
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }
  const auth = extractAssistantAuth(request, url, body);
  const actions = Array.isArray(body?.actions) ? body.actions : [];
  if (!actions.length || actions.length > 20) {
    return jsonResponse({ ok: false, error: "invalid_actions" }, 400);
  }
  const rpcRes = await callSupabaseAssistantRpc("assistant_commit_actions", { p_actions: actions }, auth);
  if (rpcRes.ok) {
    invalidateAssistantContextCache(await getAssistantAuthCacheKey(auth));
  }
  return jsonResponse(rpcRes.data, rpcRes.status);
}

const CLEANUP_ALLOWED_CATEGORIES = new Set(["expired", "temporary", "duplicate", "fragment", "done", "noise"]);

async function analyzeCleanupCandidatesWithGemini(items, jstNow, env, lang) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key" };
  const models = getGeminiModelChain(env);
  const userLang = String(lang || "ja").trim() || "ja";
  const todayStr = jstNow?.date || new Date().toISOString().slice(0, 10);

  const sanitized = items.map((it) => ({
    id: String(it.id || "").trim(),
    folder: String(it.folder || "").slice(0, 60),
    file: String(it.file || "").slice(0, 60),
    timestamp: String(it.timestamp || "").slice(0, 32),
    isInbox: Boolean(it.isInbox),
    content: String(it.content || "").slice(0, 300),
    ruleReasons: Array.isArray(it.ruleReasons)
      ? it.ruleReasons.map((r) => String(r || "").slice(0, 40)).filter(Boolean).slice(0, 3)
      : []
  })).filter((it) => it.id && it.content);

  if (!sanitized.length) {
    return { ok: true, candidates: [], model: null };
  }

  const allowedIds = new Set(sanitized.map((it) => it.id));
  const systemPrompt = [
    "あなたは個人メモアプリ「DUMP」の不要メモ整理アシスタントです。",
    `今日の日付 (JST): ${todayStr}（UI言語: ${userLang}）`,
    "入力されたメモ一覧から「もう役目を終えた・削除候補になり得るメモ」のみを慎重に選んでください。",
    "",
    "削除候補になり得るメモの例:",
    "- expired: 過去の単発の買い物メモ・用事・待ち合わせ・期限切れリマインダー",
    "- temporary: 一時的な認証コード・数値・説明のない古いURLや一時メモ",
    "- duplicate: 他のメモと重複・統合済みとみられる内容",
    "- fragment: テスト入力・意味の薄い断片・記号のみ・入力ミス",
    "- done: 「済」「完了」「買った」など既に終わった単発タスク",
    "- noise: 使い捨ての殴り書きや継続価値の低いノイズメモ",
    "",
    "保守的な保護ルール（重要）:",
    "- 継続価値のある知識メモ・手順・レシピ・設定情報・日記や振り返り・長期計画・アカウントやID/パスワード関連・判断に迷うものは候補に入れないでください。",
    "- 入力に存在する id のみを使い、不要候補がなければ空配列 {\"candidates\":[]} を返してください。",
    "",
    "出力フォーマット (JSON のみ):",
    "{\"candidates\":[{\"id\":\"<入力ID>\",\"score\":55〜100の整数,\"category\":\"expired|temporary|duplicate|fragment|done|noise\",\"reason\":\"25文字以内の簡潔な日本語理由\"}]}"
  ].join("\n");

  const attempts = [];
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: JSON.stringify({ items: sanitized }) }] }],
          generationConfig: buildGeminiGenerationConfig(model, {
            responseMimeType: "application/json"
          })
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      const rawText = extractGeminiResponseText(data);
      const parsed = parseGeminiJsonText(rawText);
      const rawCandidates = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed?.candidates) ? parsed.candidates : null);
      if (!rawCandidates) {
        attempts.push(`${model}:bad_format`);
        continue;
      }
      const seenIds = new Set();
      const candidates = [];
      for (const entry of rawCandidates) {
        if (!entry || typeof entry !== "object") continue;
        const id = String(entry.id || "").trim();
        if (!id || !allowedIds.has(id) || seenIds.has(id)) continue;
        const rawScore = Number(entry.score);
        if (!Number.isFinite(rawScore)) continue;
        const score = Math.max(1, Math.min(100, Math.round(rawScore)));
        if (score < 55) continue;
        seenIds.add(id);
        const cat = String(entry.category || "").trim();
        const category = CLEANUP_ALLOWED_CATEGORIES.has(cat) ? cat : "temporary";
        const reason = String(entry.reason || "AIが不要候補と判定").trim().slice(0, 60) || "AIが不要候補と判定";
        candidates.push({ id, score, category, reason });
      }
      return { ok: true, candidates, model };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, reason: attempts.length ? attempts.join(" -> ") : "gemini_failed" };
}

async function handleCleanupSuggest(request, env) {
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }
  const rawItems = Array.isArray(body?.items) ? body.items : null;
  if (!rawItems) {
    return jsonResponse({ ok: false, error: "invalid_items" }, 400);
  }
  const batch = rawItems.slice(0, 80);
  if (!batch.length) {
    return jsonResponse({ ok: true, engine: "rules_fallback", model: null, fallbackReason: "empty_items", suggestions: [] });
  }
  const jstNow = getJstNowParts(body?.nowIso);
  const reqLang = String(body?.lang || "ja").trim() || "ja";
  if (!String(env?.GEMINI_API_KEY || "").trim()) {
    return jsonResponse({ ok: true, engine: "rules_fallback", model: null, fallbackReason: "no_api_key", suggestions: [] });
  }
  const gem = await analyzeCleanupCandidatesWithGemini(batch, jstNow, env, reqLang);
  if (!gem.ok) {
    return jsonResponse({
      ok: true,
      engine: "rules_fallback",
      model: null,
      fallbackReason: gem.reason || "gemini_failed",
      suggestions: []
    });
  }
  return jsonResponse({
    ok: true,
    engine: "gemini",
    model: gem.model || null,
    fallbackReason: null,
    suggestions: gem.candidates || []
  });
}

const DEFAULT_DECISION_MODELS = ["gemini-decision-2", "gemini-decision-1"];
const DECISION_ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif"
]);
const DECISION_BUILTIN_ROLE_HINTS = {
  inbox: "未分類・一時メモ・他のどの特定フォルダにも明確に当てはまらない内容",
  todo: "やること・タスク・買い物・予定・確認事項などこれから実行すること",
  log: "日記・出来事・記録・感想・振り返り"
};

function getDecisionModelChain(env) {
  return buildGeminiModelChain(env?.GEMINI_DECISION_MODEL, DEFAULT_DECISION_MODELS);
}

async function classifyDumpLaneWithGemini(content, images, lanes, env) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key", attempts: [] };

  const criteria = {};
  const idToLane = new Map();
  lanes.forEach((lane, idx) => {
    const optId = `opt_${idx}`;
    idToLane.set(optId, lane);
    const roleHint = DECISION_BUILTIN_ROLE_HINTS[lane.key] || "";
    const examples = (Array.isArray(lane.recentMemos) ? lane.recentMemos : [])
      .map((m) => String(m || "").replace(/\s+/g, " ").trim().slice(0, 90))
      .filter(Boolean)
      .slice(0, 6);
    const parts = [`フォルダ名:「${lane.name}」`];
    if (roleHint) parts.push(`役割: ${roleHint}`);
    if (examples.length) parts.push(`直近メモ例: ${examples.map((e) => `「${e}」`).join(" / ")}`);
    criteria[optId] = parts.join(" / ");
  });

  const inputBlocks = [];
  const cleanText = String(content || "").trim();
  if (cleanText) {
    inputBlocks.push({ type: "text", text: cleanText.slice(0, 4000) });
  } else {
    inputBlocks.push({ type: "text", text: "添付画像のみのメモです。画像の内容に最も合うフォルダを選んでください。" });
  }
  for (const img of (Array.isArray(images) ? images : []).slice(0, 2)) {
    inputBlocks.push({
      type: "image",
      data: img.data,
      mime_type: img.mimeType,
      resolution: "low"
    });
  }

  const instructions = "このメモを個人メモアプリ「DUMP」のどのフォルダに保存すべきか選んでください。判断基準は(1)フォルダ名とメモ内容の一致度、(2)各フォルダの直近メモ例との傾向の一致度です。どの特定フォルダにも明確に当てはまらない雑記や一時メモはINBOXを選んでください。";

  const models = getDecisionModelChain(env);
  const attempts = [];
  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          model,
          input: inputBlocks,
          questions: {
            lane: {
              type: "choice",
              instructions,
              criteria
            }
          }
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      if (data?.prompt_feedback?.block_reason) {
        attempts.push(`${model}:blocked_${data.prompt_feedback.block_reason}`);
        continue;
      }
      const answer = data?.answers?.lane;
      if (!answer || answer.type !== "choice" || !answer.probabilities || typeof answer.probabilities !== "object") {
        attempts.push(`${model}:bad_format`);
        continue;
      }
      const ranked = [];
      for (const [optId, rawProb] of Object.entries(answer.probabilities)) {
        const lane = idToLane.get(optId);
        if (!lane) continue;
        const p = Number(rawProb);
        ranked.push({
          key: lane.key,
          name: lane.name,
          probability: Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0
        });
      }
      if (!ranked.length) {
        attempts.push(`${model}:empty_probabilities`);
        continue;
      }
      ranked.sort((a, b) => b.probability - a.probability);
      const top1 = ranked[0];
      const top2 = ranked[1] || null;
      const top3 = ranked[2] || null;
      const confidence = top1.probability;
      const margin = confidence - (top2 ? top2.probability : 0);
      const mode = (confidence >= 0.72 && margin >= 0.25) ? "auto" : "suggest";
      const candidates = [top1];
      if (top2) candidates.push(top2);
      if (top3 && (top3.probability >= 0.12 || (confidence < 0.55 && top3.probability >= 0.08))) {
        candidates.push(top3);
      }
      return {
        ok: true,
        model,
        fallbackUsed: idx > 0,
        attempts,
        mode,
        choice: top1.key,
        confidence,
        margin,
        candidates
      };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    ok: false,
    reason: attempts.length ? attempts.join(" -> ") : "decision_failed",
    attempts
  };
}

async function handleDumpClassifyLane(request, env) {
  const startedAt = Date.now();
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }

  const rawLanes = Array.isArray(body?.lanes) ? body.lanes : null;
  if (!rawLanes || rawLanes.length < 2 || rawLanes.length > 30) {
    return jsonResponse({ ok: false, error: "invalid_lanes" }, 400);
  }
  const seenKeys = new Set();
  const lanes = [];
  for (const raw of rawLanes) {
    if (!raw || typeof raw !== "object") continue;
    const key = String(raw.key || "").trim();
    const name = String(raw.name || "").trim().slice(0, 60);
    if (!key || !name || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const recentMemos = Array.isArray(raw.recentMemos)
      ? raw.recentMemos
        .map((m) => String(m || "").replace(/\s+/g, " ").trim().slice(0, 90))
        .filter(Boolean)
        .slice(0, 6)
      : [];
    lanes.push({ key, name, recentMemos });
  }
  if (lanes.length < 2) {
    return jsonResponse({ ok: false, error: "invalid_lanes" }, 400);
  }

  const content = String(body?.content || "").trim();
  const rawImages = Array.isArray(body?.images) ? body.images : [];
  const images = [];
  for (const rawImg of rawImages.slice(0, 2)) {
    if (!rawImg || typeof rawImg !== "object") continue;
    let mimeType = String(rawImg.mimeType || "").trim().toLowerCase();
    let data = String(rawImg.data || "").replace(/\s+/g, "");
    const m = data.match(/^data:([^;]+);base64,(.+)$/i);
    if (m) {
      mimeType = (m[1] || mimeType).toLowerCase();
      data = m[2].replace(/\s+/g, "");
    }
    if (mimeType === "image/jpg") mimeType = "image/jpeg";
    if (!data || data.length > 2000000 || !DECISION_ALLOWED_IMAGE_MIMES.has(mimeType)) continue;
    images.push({ data, mimeType });
  }

  if (!content && !images.length) {
    return jsonResponse({ ok: false, error: "empty_input" }, 400);
  }

  const res = await classifyDumpLaneWithGemini(content, images, lanes, env);
  if (!res.ok) {
    return jsonResponse({
      ok: false,
      error: res.reason || "decision_failed",
      attempts: res.attempts || []
    }, 502);
  }
  return jsonResponse({
    ok: true,
    ...res,
    elapsedMs: Date.now() - startedAt
  }, 200);
}


async function classifyDumpBatchWithGemini(items, lanes, env) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key", attempts: [] };

  const idToLane = new Map();
  const keyToOptId = new Map();
  const criteria = {};
  const folderLines = [];

  lanes.forEach((lane, idx) => {
    const optId = `opt_${idx}`;
    idToLane.set(optId, lane);
    keyToOptId.set(lane.key, optId);
    criteria[optId] = `フォルダ名:「${lane.name}」`;

    const roleHint = DECISION_BUILTIN_ROLE_HINTS[lane.key] || "";
    const examples = (Array.isArray(lane.recentMemos) ? lane.recentMemos : [])
      .map((m) => String(m || "").replace(/\s+/g, " ").trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 6);
    folderLines.push(
      `- 「${lane.name}」${roleHint ? `（${roleHint}）` : ""}${examples.length ? ` / 例: ${examples.map((e) => `「${e}」`).join("・")}` : ""}`
    );
  });

  const itemLines = items.map((item, i) => (
    `[M${i}] 現在のフォルダ: ${item.currentFolder}\n${item.content}`
  ));

  const inputText = [
    "=== フォルダ一覧 ===",
    folderLines.join("\n"),
    "",
    "=== 判定対象メモ一覧 ===",
    itemLines.join("\n\n")
  ].join("\n");

  const questions = {};
  items.forEach((item, i) => {
    questions[`m_${i}`] = {
      type: "choice",
      instructions: `上の「判定対象メモ一覧」の [M${i}]（現在: ${item.currentFolder}）の内容だけを見て、最も適したフォルダを「フォルダ一覧」から1つ選んでください。現在が適切ならそのまま現在のフォルダを選び、どの特定フォルダにも明確に当てはまらない雑記や一時メモはINBOXを選んでください。`,
      criteria
    };
  });

  const models = getDecisionModelChain(env);
  const attempts = [];
  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          model,
          input: [{ type: "text", text: inputText }],
          questions
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      if (data?.prompt_feedback?.block_reason) {
        attempts.push(`${model}:blocked_${data.prompt_feedback.block_reason}`);
        continue;
      }
      const answers = data?.answers;
      if (!answers || typeof answers !== "object") {
        attempts.push(`${model}:bad_format`);
        continue;
      }

      const results = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const answer = answers[`m_${i}`];
        if (!answer || answer.type !== "choice" || !answer.probabilities || typeof answer.probabilities !== "object") {
          continue;
        }
        const ranked = [];
        for (const [optId, rawProb] of Object.entries(answer.probabilities)) {
          const lane = idToLane.get(optId);
          if (!lane) continue;
          const p = Number(rawProb);
          ranked.push({
            key: lane.key,
            name: lane.name,
            probability: Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0
          });
        }
        if (!ranked.length) continue;
        ranked.sort((a, b) => b.probability - a.probability);
        const top1 = ranked[0];
        const top2 = ranked[1] || null;
        const top3 = ranked[2] || null;
        const confidence = top1.probability;
        const margin = confidence - (top2 ? top2.probability : 0);
        const currentEntry = item.currentLane
          ? ranked.find((r) => r.key === item.currentLane)
          : null;
        const currentProbability = currentEntry ? currentEntry.probability : 0;
        const candidates = ranked.slice(0, 4);

        results.push({
          id: item.id,
          choice: top1.key,
          confidence,
          margin,
          currentProbability,
          candidates
        });
      }

      if (!results.length) {
        attempts.push(`${model}:empty_answers`);
        continue;
      }
      return {
        ok: true,
        model,
        fallbackUsed: idx > 0,
        attempts,
        results
      };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    ok: false,
    reason: attempts.length ? attempts.join(" -> ") : "decision_failed",
    attempts
  };
}

async function handleDumpClassifyBatch(request, env) {
  const startedAt = Date.now();
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }

  const rawLanes = Array.isArray(body?.lanes) ? body.lanes : null;
  if (!rawLanes || rawLanes.length < 2 || rawLanes.length > 30) {
    return jsonResponse({ ok: false, error: "invalid_lanes" }, 400);
  }
  const seenKeys = new Set();
  const lanes = [];
  for (const raw of rawLanes) {
    if (!raw || typeof raw !== "object") continue;
    const key = String(raw.key || "").trim();
    const name = String(raw.name || "").trim().slice(0, 60);
    if (!key || !name || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const recentMemos = Array.isArray(raw.recentMemos)
      ? raw.recentMemos
        .map((m) => String(m || "").replace(/\s+/g, " ").trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 6)
      : [];
    lanes.push({ key, name, recentMemos });
  }
  if (lanes.length < 2) {
    return jsonResponse({ ok: false, error: "invalid_lanes" }, 400);
  }

  const rawItems = Array.isArray(body?.items) ? body.items : null;
  if (!rawItems || !rawItems.length || rawItems.length > 30) {
    return jsonResponse({ ok: false, error: "invalid_items" }, 400);
  }
  const items = [];
  const seenIds = new Set();
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const id = String(raw.id || "").trim();
    const content = String(raw.content || "").replace(/\s+/g, " ").trim().slice(0, 220);
    if (!id || !content || seenIds.has(id)) continue;
    seenIds.add(id);
    items.push({
      id,
      content,
      currentLane: String(raw.currentLane || "").trim(),
      currentFolder: String(raw.currentFolder || "INBOX").trim().slice(0, 60) || "INBOX"
    });
  }
  if (!items.length) {
    return jsonResponse({ ok: false, error: "invalid_items" }, 400);
  }

  const res = await classifyDumpBatchWithGemini(items, lanes, env);
  if (!res.ok) {
    return jsonResponse({
      ok: false,
      error: res.reason || "decision_failed",
      attempts: res.attempts || []
    }, 502);
  }
  return jsonResponse({
    ok: true,
    ...res,
    elapsedMs: Date.now() - startedAt
  }, 200);
}

const NUTRITION_NUTRIENT_SPECS = [
  {
    key: "protein",
    label: "たんぱく質",
    mode: "adequacy",
    instructions: "直近24〜48時間の肉・魚・卵・大豆製品・乳製品・プロテイン（サプリ含む）の摂取履歴と経過時間から、今の体内のたんぱく質充足状態を評価してください。",
    criteria: [
      "明確に不足（直近24〜48時間でたんぱく質源がほぼ無い、または大幅に少ない）",
      "やや不足（1〜2品程度で1日の必要量を下回っている傾向）",
      "おおむね適正（標準的な量が摂れている）",
      "十分・良好（複数回に分けて良質なたんぱく質が摂れている）",
      "非常に豊富（高たんぱく食やプロテイン等で十分に満たされている）"
    ]
  },
  {
    key: "carbs",
    label: "糖質・エネルギー",
    mode: "balance",
    instructions: "現在時刻・直近の食事からの経過時間・直近6〜36時間の主食（米・麺・パン）・果物・甘い飲み物・デザートの量から、今の体内の糖質・エネルギーバランスを評価してください（中央の2が適正）。",
    criteria: [
      "明確に不足（エネルギー切れ傾向・主食や糖質がほとんど無い、または長時間の空腹）",
      "やや不足（軽め・少なめで活動量に対してやや足りない傾向）",
      "適正バランス（過不足なく安定してエネルギー補給できている）",
      "やや過多（主食の重ね食い・甘味や甘い飲料等で糖質がやや多め）",
      "過剰（大量の精製糖質・デザート・甘い飲料が集中し明らかに摂りすぎ）"
    ]
  },
  {
    key: "fat",
    label: "脂質",
    mode: "balance",
    instructions: "直近24〜72時間の揚げ物・脂身の多い肉・乳製品・洋菓子/デザート・ドレッシング・オメガ3等サプリの履歴から、今の体内の脂質バランスを評価してください（中央の2が適正）。",
    criteria: [
      "明確に不足（脂質源が極端に少なく低脂質に偏りすぎている）",
      "やや不足（全体的に脂質が控えめでやや少なめの傾向）",
      "適正バランス（過不足なく良質な脂質を含め安定している）",
      "やや過多（揚げ物・脂っこい食事・洋菓子等でやや多め）",
      "過剰（高脂質食・外食・スナック・デザートが連続し明らかに摂りすぎ）"
    ]
  },
  {
    key: "fiber",
    label: "食物繊維",
    mode: "adequacy",
    instructions: "直近24〜72時間の野菜・海藻・きのこ・豆類・果物・全粒穀物・発酵食品・関連サプリの摂取履歴から、今の体内の食物繊維充足状態を評価してください。",
    criteria: [
      "明確に不足（野菜・海藻・きのこ・豆・全粒穀物がほぼ見当たらない）",
      "やや不足（少量の付け合わせ程度で全体的に不足気味）",
      "おおむね適正（毎食に近い頻度で野菜や穀物等から摂れている）",
      "十分・良好（野菜・海藻・きのこ・豆等がしっかり揃っている）",
      "非常に豊富（多品目で十分な食物繊維を継続摂取できている）"
    ]
  },
  {
    key: "vitamins",
    label: "ビタミン",
    mode: "adequacy",
    instructions: "水溶性ビタミン（直近1〜2日）と脂溶性ビタミン（直近3〜7日）の食事（野菜・果物・魚・卵・肉・乳製品等）とサプリメント（マルチビタミン・ビタミンC/D/B群等）を合わせて、今の体内のビタミン充足状態を総合評価してください。",
    criteria: [
      "明確に不足（野菜・果物・ビタミン系サプリがいずれも乏しい）",
      "やや不足（一部は摂れているが偏りがあり全体としてやや不足）",
      "おおむね適正（食事とサプリを合わせて標準的に補えている）",
      "十分・良好（幅広い食材またはサプリでバランスよく充足）",
      "非常に豊富（食事とサプリの両面で高い水準を維持）"
    ]
  },
  {
    key: "minerals",
    label: "ミネラル",
    mode: "adequacy",
    instructions: "直近2〜7日の食事（海藻・小魚・乳製品・大豆・緑黄色野菜・ナッツ・肉類等）とサプリメント（鉄・亜鉛・カルシウム・マグネシウム・マルチミネラル等）から、今の体内のミネラル充足状態を総合評価してください。",
    criteria: [
      "明確に不足（ミネラル源の食材もサプリも乏しい）",
      "やや不足（単調な食事で鉄・マグネシウム・カルシウム等が不足気味）",
      "おおむね適正（標準的な範囲で補えている）",
      "十分・良好（多様な食材またはサプリで良好に充足）",
      "非常に豊富（十分に満たされバランスも良好）"
    ]
  },
  {
    key: "hydration",
    label: "水分",
    mode: "adequacy",
    instructions: "現在時刻と直近12〜24時間の飲料（水・お茶・スポーツ飲料等）・汁物・食事由来の水分、無補給時間の長さ、さらにカフェイン・アルコールの利尿作用を考慮して、今の体内の水分充足状態を評価してください。",
    criteria: [
      "明確に不足（水分記録が極端に少ない、または長時間無補給・アルコール多量）",
      "やや不足（水・お茶の補給が少なめ、またはカフェイン比率が高い）",
      "おおむね適正（食事や飲料を通じてある程度は補えている）",
      "十分・良好（こまめに適切な水分補給ができている）",
      "非常に豊富（非常に理想的な水分補給ペースを維持できている）"
    ]
  }
];

const NUTRITION_OVERALL_SPEC = {
  key: "overall_balance",
  instructions: "記録された食事・飲料・デザート・サプリ履歴と現在時刻の経過時間を総合して、今の体の総合的な栄養バランスを5段階で評価してください。",
  criteria: [
    "大きく偏っている（欠食・極端な栄養不足・強い偏食が重なっている）",
    "やや偏っている（一部の栄養素が不足または過多になり調整が必要）",
    "まずまず（基本的なエネルギーは摂れているが改善余地あり）",
    "良好（三大栄養素と微量栄養素・水分がおおむね整っている）",
    "非常に良好（理想的で安定した栄養バランス）"
  ]
};

const NUTRITION_BODY_CONDITION_CRITERIA = {
  well_balanced: "三大栄養素・ビタミン・ミネラル・水分がおおむねバランスよく整っている状態",
  energy_low: "直近の食事間隔が長い、または主食・たんぱく質が少なくエネルギー不足気味の可能性が高い状態",
  carb_sugar_heavy: "主食の重ね食い・甘い飲料・デザート等により糖質・血糖負荷が高めの傾向にある状態",
  fat_salt_heavy: "揚げ物・外食・加工食品・脂っこい食事等により脂質・塩分が重めになっている状態",
  micronutrient_low: "主食中心で野菜・果物・海藻・サプリが少なく、食物繊維やビタミン・ミネラル不足が疑われる状態",
  dehydrated_tendency: "水分記録が少ない、無補給時間が長い、またはカフェイン・アルコールにより水分不足傾向にある状態"
};

const NUTRITION_PRIORITY_NEXT_CRITERIA = {
  add_protein: "次の食事や間食で、卵・鶏肉・魚・大豆製品・ヨーグルト・プロテイン等のたんぱく質を優先補給する",
  add_veggies_fiber: "次の食事で野菜・海藻・きのこ・豆類・果物等を取り入れ、食物繊維と微量栄養素を補う",
  hydrate_water: "まずは水・白湯・麦茶などのノンカフェイン飲料でこまめに水分補給する",
  add_balanced_energy: "エネルギー切れを防ぐため、主食と主菜・副菜を揃えたバランスの良い食事をとる",
  lighten_fat_salt: "次の食事は揚げ物や濃い味付け・脂身の多い食品を控え、蒸し物や和食など軽めにする",
  cut_sugar: "甘い飲料・デザート・精製糖質を少し控え、たんぱく質や食物繊維中心に整える",
  keep_current: "今の良いバランスを維持し、普段どおり規則的な食事と水分補給を続ける"
};

const NUTRITION_FLAG_SPECS = [
  {
    key: "salt_excess",
    instructions: "直近24〜48時間の食事内容（ラーメン・外食・コンビニ弁当・加工肉・濃い味付け・汁物等）から、塩分過多の傾向がありますか？",
    criteria: {
      true_description: "塩分が高くなりやすい外食・麺類・加工食品・濃い味付けが複数回または中心になっている",
      false_description: "塩分の強い食事は少ない、または標準的な範囲に収まっている"
    }
  },
  {
    key: "sugar_spike",
    instructions: "直近24時間の食事・飲料・デザートから、急激な血糖値上昇（糖質スパイク）を起こしやすい偏りがありますか？",
    criteria: {
      true_description: "空腹時の甘味・清涼飲料水・菓子パン・麺や丼など単体糖質が集中している",
      false_description: "単体糖質の集中はなく、たんぱく質や食物繊維と一緒に摂れているか適量"
    }
  },
  {
    key: "caffeine_alcohol",
    instructions: "直近24時間の飲料記録に、利尿や睡眠の質に影響し得るカフェイン（コーヒー・エナジードリンク・濃い茶等）またはアルコールの偏りがありますか？",
    criteria: {
      true_description: "コーヒー/エナジードリンク等の複数杯・遅い時間の摂取、またはアルコール摂取がある",
      false_description: "カフェインやアルコールは記録されていないか、ごく少量で問題ない範囲"
    }
  },
  {
    key: "protein_gap",
    instructions: "現在時刻と直近の摂取履歴から、たんぱく質の摂取間隔が空きすぎている（目安6〜8時間以上）または直近のたんぱく質不足リスクがありますか？",
    criteria: {
      true_description: "長時間たんぱく質源の記録がなく、血中アミノ酸や筋肉合成の観点から補給が望ましい",
      false_description: "比較的最近に十分なたんぱく質を摂取している"
    }
  },
  {
    key: "veggie_gap",
    instructions: "直近24〜48時間で野菜・海藻・きのこ・果物などの植物性食品が明らかに不足している傾向がありますか？",
    criteria: {
      true_description: "野菜・海藻・きのこ・果物がほとんど記録されていないか極端に少ない",
      false_description: "野菜・海藻・きのこ・果物が適度に記録されている"
    }
  }
];

const NUTRITION_DISEASE_RISK_SPECS = [
  {
    key: "diabetes",
    instructions: "直近の食事・飲料・デザート履歴から、糖尿病・血糖異常のリスクを高める食習慣（精製糖質・甘い飲料・デザートの過多、食物繊維不足）に当てはまりますか？",
    criteria: {
      true_description: "白米・麺・パン・菓子・甘い飲料など糖質や血糖負荷が重なりやすく、食物繊維も少なめである",
      false_description: "糖質量は適正で、食物繊維やたんぱく質とのバランスも保たれている"
    }
  },
  {
    key: "dental_caries",
    instructions: "直近の食事・飲料・デザート履歴から、虫歯（う蝕）のリスクが高まりやすい傾向（甘い飲料・お菓子・デザート・間食の頻度、精製糖質の多さ、水分補給の少なさ）がありますか？",
    criteria: {
      true_description: "甘い飲料・スイーツ・お菓子・精製糖質や間食が多く、口腔内に糖が残りやすい傾向がある",
      false_description: "甘味や間食は少なく、水分補給や食事内容の面で虫歯リスクの偏りは小さい"
    }
  },
  {
    key: "hypertension",
    instructions: "直近の食事・飲料履歴から、高血圧リスクを高める傾向（塩分過多・ラーメン・外食・加工食品・濃い味付け・アルコール、野菜やカリウム不足）がありますか？",
    criteria: {
      true_description: "麺類・外食・加工食品・濃い味付けやアルコールが多く、野菜・海藻・果物が少ない",
      false_description: "塩分が控えめ、または野菜・果物等が摂れており高血圧リスクの偏りは小さい"
    }
  },
  {
    key: "dyslipidemia",
    instructions: "直近の食事・デザート履歴から、脂質異常症・動脈硬化リスクを高める傾向（揚げ物・脂身の多い肉・ファストフード・洋菓子/スナック過多、魚・食物繊維不足）がありますか？",
    criteria: {
      true_description: "揚げ物・脂っこい外食・加工肉・洋菓子・スナックが続き、青魚や食物繊維が少ない",
      false_description: "脂質の質・量が適正で、魚や野菜・食物繊維も適度に取り入れている"
    }
  },
  {
    key: "anemia",
    instructions: "直近の食事・サプリ履歴から、貧血（鉄・栄養不足）のリスクにつながる傾向（赤身肉・魚・卵・大豆製品・緑黄色野菜・鉄やビタミンB群サプリの不足、または全体的な摂取量低下）がありますか？",
    criteria: {
      true_description: "鉄分源となる肉・魚・卵・豆類・葉物野菜や関連サプリが乏しい、または食事量が少ない",
      false_description: "たんぱく質源・野菜・鉄分やビタミンB群系サプリ等で十分に補えている"
    }
  },
  {
    key: "fatty_liver",
    instructions: "直近の食事・飲料・デザート履歴から、肥満・脂肪肝リスクを高める傾向（糖質と脂質の同時過多、果糖・甘い飲料、デザート、アルコール、遅い時間の重い食事）がありますか？",
    criteria: {
      true_description: "糖質・脂質の両方が多め、または甘い飲料・デザート・アルコール・夜間の重い食事が重なっている",
      false_description: "エネルギー・糖質・脂質のバランスが落ち着いており、過食傾向は小さい"
    }
  },
  {
    key: "gout_uric_acid",
    instructions: "直近の食事・飲料履歴から、高尿酸血症・痛風リスクを高める傾向（アルコール/ビール、肉類・プリン体食品の偏重、甘い果糖飲料、水分不足）がありますか？",
    criteria: {
      true_description: "アルコールや肉類・魚卵/内臓系・果糖を含む甘い飲料が目立ち、水分補給も少なめである",
      false_description: "アルコールや果糖飲料・肉類偏重は少なく、水分もしっかり摂れている"
    }
  }
];

const NUTRITION_SYMPTOM_SPECS = [
  {
    key: "canker_sore",
    instructions: "直近の食事・サプリ履歴から、口内炎・口角炎が発生しやすい栄養状態（ビタミンB2/B6/C・鉄・亜鉛不足、野菜・果物・卵・肉・大豆やマルチビタミン/B群サプリの不足、糖質・脂質の偏り）ですか？",
    criteria: {
      true_description: "ビタミンB群・Cやミネラル源（野菜・果物・卵・肉・大豆・関連サプリ）が乏しく、糖質や脂質に偏っている",
      false_description: "ビタミンB群・Cや亜鉛・鉄を食事やサプリで十分に補えており粘膜状態のリスクは低い"
    }
  },
  {
    key: "acne_skin",
    instructions: "直近の食事・飲料・デザート・サプリ履歴から、ニキビ・肌荒れが発生しやすい栄養状態（脂質・揚げ物・糖質・スイーツ・スナックの過多、ビタミンB群/C・亜鉛・たんぱく質・水分の不足）ですか？",
    criteria: {
      true_description: "甘い菓子・飲料や揚げ物・高脂質食が多く、ビタミンB群/C・亜鉛・水分が不足気味である",
      false_description: "糖質・脂質の偏りが少なく、肌に関わる栄養素と水分がバランスよく摂れている"
    }
  },
  {
    key: "fatigue",
    instructions: "直近の食事・サプリ履歴と経過時間から、だるさ・疲労感が出やすい栄養状態（エネルギー・たんぱく質・ビタミンB1/B群・鉄・マグネシウムの不足、食事間隔の空きすぎ、糖質中心の偏り）ですか？",
    criteria: {
      true_description: "食事量・たんぱく質・ビタミンB群・鉄分が不足しているか、食事間隔が空いてエネルギー切れしやすい",
      false_description: "エネルギー・たんぱく質・ビタミン・ミネラルが安定して補給されている"
    }
  },
  {
    key: "sleepiness_focus",
    instructions: "直近の食事・飲料・デザート履歴から、食後の眠気や集中力低下が起きやすい状態（単体糖質・甘い飲料・デザートによる血糖値スパイク、または長時間の空腹・エネルギー低下）ですか？",
    criteria: {
      true_description: "主食単体・甘い飲み物・デザート等の集中による血糖値スパイク、または強いエネルギー不足が疑われる",
      false_description: "血糖値が急変動しにくいバランス食で、適度なエネルギーが保たれている"
    }
  },
  {
    key: "constipation",
    instructions: "直近の食事・飲料・サプリ履歴から、便秘やお腹の不調が起きやすい栄養状態（野菜・海藻・きのこ・豆類・発酵食品の不足と水分不足）ですか？",
    criteria: {
      true_description: "食物繊維源（野菜・海藻・きのこ・豆）や発酵食品が少なく、水分も不足気味である",
      false_description: "食物繊維と水分が適度に摂れており、腸内環境への負担は小さい"
    }
  },
  {
    key: "headache_dehydration",
    instructions: "直近の飲料・食事履歴と経過時間から、頭痛・むくみ・めまいが起きやすい状態（水分不足、長時間の無補給、塩分過多、カフェイン・アルコールの過剰）ですか？",
    criteria: {
      true_description: "水分記録が少ない/無補給時間が長い、または塩分過多・カフェインやアルコールの影響が強い",
      false_description: "水分補給がこまめに行われ、塩分やカフェイン・アルコールの偏りも少ない"
    }
  },
  {
    key: "stomach_heaviness",
    instructions: "直近の食事・飲料・デザート履歴から、胃もたれ・消化不良が起きやすい状態（揚げ物・高脂質食の連続、濃い味付け、アルコール、重いデザートの集中）ですか？",
    criteria: {
      true_description: "脂っこい食事・揚げ物・濃い味付け・アルコール・重いスイーツが続き胃腸に負担がかかっている",
      false_description: "消化に負担の大きい食事の偏りは少なく、胃腸への影響は小さい"
    }
  }
];

function uint8ArrayToBase64(bytes) {
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

function parseJstEventMs(dateStr, timeStr) {
  const dm = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm) return NaN;
  const tm = String(timeStr || "").trim().match(/^(\d{1,2}):(\d{2})/);
  const hh = tm ? Math.max(0, Math.min(23, parseInt(tm[1], 10))) : 12;
  const mm = tm ? Math.max(0, Math.min(59, parseInt(tm[2], 10))) : 0;
  const iso = `${dm[1]}-${dm[2]}-${dm[3]}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+09:00`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : NaN;
}

function formatElapsedJa(diffMs) {
  if (!Number.isFinite(diffMs) || diffMs < 0) return "たった今";
  const mins = Math.round(diffMs / 60000);
  if (mins < 5) return "たった今";
  if (mins < 60) return `${mins}分前`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins >= 5 ? `${hours}時間${remMins}分前` : `${hours}時間前`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours >= 2 ? `${days}日${remHours}時間前` : `${days}日前`;
}

async function loadRecentMealPhotosFromR2(meals, userId, nowMs, env) {
  const photos = [];
  if (!env?.MEDIA_BUCKET || !userId || !Array.isArray(meals) || !meals.length) return photos;
  const prefix = `u/${userId}/`;
  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;

  for (let i = 0; i < meals.length && photos.length < 2; i++) {
    const meal = meals[i];
    if (!meal || typeof meal.photo !== "string" || !meal.photo) continue;
    const evMs = parseJstEventMs(meal.date, meal.time);
    if (!Number.isFinite(evMs) || evMs < cutoffMs || evMs > nowMs + 10 * 60 * 1000) continue;

    let key = "";
    try {
      const u = new URL(meal.photo);
      if (!u.pathname.startsWith("/img/")) continue;
      key = decodeURIComponent(u.pathname.slice(5));
    } catch (_) {
      continue;
    }
    if (!key || key.includes("..") || !key.startsWith(prefix)) continue;

    try {
      const obj = await env.MEDIA_BUCKET.get(key);
      if (!obj || typeof obj.size === "number" && obj.size > 1500000) continue;
      const buf = new Uint8Array(await obj.arrayBuffer());
      if (!buf.byteLength || buf.byteLength > 1500000) continue;
      let mimeType = String(obj.httpMetadata?.contentType || "").trim().toLowerCase();
      if (mimeType === "image/jpg") mimeType = "image/jpeg";
      if (!DECISION_ALLOWED_IMAGE_MIMES.has(mimeType)) {
        mimeType = sniffImageMime(buf);
      }
      if (!DECISION_ALLOWED_IMAGE_MIMES.has(mimeType)) continue;
      const itemsLabel = [...(meal.foodItems || []), ...(meal.drinkItems || []), ...(meal.dessertItems || [])]
        .slice(0, 4)
        .join("・");
      photos.push({
        mealIdx: i,
        label: `${meal.date} ${meal.time || "--:--"}（${formatElapsedJa(nowMs - evMs)}）${itemsLabel ? ` ${itemsLabel}` : ""}`,
        mimeType,
        data: uint8ArrayToBase64(buf)
      });
    } catch (_) {
      // Skip R2 read failures silently so text evaluation still succeeds.
    }
  }
  return photos;
}

function buildNutritionInputBlocks(meals, intakes, nowMs, jstNow, windowDays, includeSupplements, photos) {
  const b24 = [];
  const b72 = [];
  const b168 = [];

  let latestFoodMs = -Infinity;
  let latestFoodLabel = "記録なし";
  let latestDrinkMs = -Infinity;
  let latestDrinkLabel = "記録なし";

  for (const meal of meals) {
    const evMs = parseJstEventMs(meal.date, meal.time);
    if (!Number.isFinite(evMs)) continue;
    const diffMs = Math.max(0, nowMs - evMs);
    const diffH = diffMs / 3600000;
    const parts = [];
    if (meal.foodItems.length) parts.push(`食事: ${meal.foodItems.join("、")}`);
    if (meal.drinkItems.length) parts.push(`飲料: ${meal.drinkItems.join("、")}`);
    if (meal.dessertItems.length) parts.push(`デザート: ${meal.dessertItems.join("、")}`);
    if (meal.note) parts.push(`メモ: ${meal.note}`);
    if (!parts.length) continue;

    if (meal.foodItems.length && evMs > latestFoodMs) {
      latestFoodMs = evMs;
      latestFoodLabel = `${formatElapsedJa(diffMs)}（${meal.date} ${meal.time || "--:--"} / ${meal.foodItems.join("、").slice(0, 60)}）`;
    }
    if ((meal.drinkItems.length || meal.foodItems.some((f) => /汁|スープ|味噌|みそ|鍋|お茶漬け/.test(f))) && evMs > latestDrinkMs) {
      latestDrinkMs = evMs;
      latestDrinkLabel = `${formatElapsedJa(diffMs)}（${meal.date} ${meal.time || "--:--"} / ${(meal.drinkItems.length ? meal.drinkItems : meal.foodItems).join("、").slice(0, 60)}）`;
    }

    const timeLabel = meal.timeStart
      ? `${meal.timeStart}〜${meal.time || "--:--"}`
      : (meal.time || "--:--");
    const entry = {
      ms: evMs,
      line: `- [${formatElapsedJa(diffMs)} / ${meal.date} ${timeLabel}] ${parts.join(" / ")}`
    };
    if (diffH <= 24) b24.push(entry);
    else if (diffH <= 72) b72.push(entry);
    else if (diffH <= 168) b168.push(entry);
  }

  if (includeSupplements) {
    for (const it of intakes) {
      const evMs = parseJstEventMs(it.date, it.time);
      if (!Number.isFinite(evMs)) continue;
      const diffMs = Math.max(0, nowMs - evMs);
      const diffH = diffMs / 3600000;
      const detail = [
        `サプリ: ${it.name}`,
        it.qty ? `×${it.qty}` : "",
        it.category ? `(${it.category})` : "",
        it.dose ? `目安:${it.dose}` : "",
        it.note ? `メモ:${it.note}` : ""
      ].filter(Boolean).join(" ");
      const entry = {
        ms: evMs,
        line: `- [${formatElapsedJa(diffMs)} / ${it.date} ${it.time || "--:--"}] ${detail}`
      };
      if (diffH <= 24) b24.push(entry);
      else if (diffH <= 72) b72.push(entry);
      else if (diffH <= 168) b168.push(entry);
    }
  }

  const sortDesc = (arr) => arr.sort((a, b) => b.ms - a.ms).map((x) => x.line);
  const lines = [
    `現在時刻(JST): ${jstNow.date} ${jstNow.time}`,
    `主な分析ウィンドウ: 直近${windowDays}日（サプリ反映: ${includeSupplements ? "あり" : "なし"}）`,
    `直近の食事からの経過: ${latestFoodLabel}`,
    `直近の飲料・汁物からの経過: ${latestDrinkLabel}`,
    "注意: 一般的な栄養学に基づき、各栄養素の代謝・蓄積特性（糖質・水分は短時間、たんぱく質・水溶性ビタミンは1〜2日、脂質・食物繊維・ミネラル・脂溶性ビタミンは数日〜1週間）を加味して「今の体の状態」を推測してください。記録がないものは未摂取または不明として無理に満点にせず現実的に評価してください。",
    "",
    `【直近24時間】（${b24.length}件）`,
    ...(b24.length ? sortDesc(b24) : ["- 記録なし"]),
    "",
    `【24〜72時間前（2〜3日前）】（${b72.length}件）`,
    ...(b72.length ? sortDesc(b72) : ["- 記録なし"]),
    "",
    `【4〜7日前（参考・蓄積用）】（${b168.length}件）`,
    ...(b168.length ? sortDesc(b168) : ["- 記録なし"])
  ];

  const inputBlocks = [
    { type: "text", text: lines.join("\n").slice(0, 16000) }
  ];

  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    inputBlocks.push({ type: "text", text: `\n【参考写真${i + 1}: ${p.label}】` });
    inputBlocks.push({
      type: "image",
      data: p.data,
      mime_type: p.mimeType,
      resolution: "low"
    });
  }

  return inputBlocks;
}

function buildNutritionQuestions() {
  const questions = {};
  for (const spec of NUTRITION_NUTRIENT_SPECS) {
    questions[spec.key] = {
      type: "score",
      instructions: spec.instructions,
      criteria: spec.criteria
    };
  }
  questions[NUTRITION_OVERALL_SPEC.key] = {
    type: "score",
    instructions: NUTRITION_OVERALL_SPEC.instructions,
    criteria: NUTRITION_OVERALL_SPEC.criteria
  };
  questions.body_condition = {
    type: "choice",
    instructions: "記録された食事・飲料・デザート・サプリ履歴と経過時間から、今の体の栄養状態に最も近いタイプを1つ選んでください。",
    criteria: NUTRITION_BODY_CONDITION_CRITERIA
  };
  questions.priority_next = {
    type: "choice",
    instructions: "今の栄養状態を踏まえ、次の食事や補給で最も優先すべき行動を1つ選んでください。",
    criteria: NUTRITION_PRIORITY_NEXT_CRITERIA
  };
  for (const flag of NUTRITION_FLAG_SPECS) {
    questions[`f_${flag.key}`] = {
      type: "noul",
      instructions: flag.instructions,
      criteria: flag.criteria
    };
  }
  for (const risk of NUTRITION_DISEASE_RISK_SPECS) {
    questions[`d_${risk.key}`] = {
      type: "noul",
      instructions: risk.instructions,
      criteria: risk.criteria
    };
  }
  for (const sym of NUTRITION_SYMPTOM_SPECS) {
    questions[`s_${sym.key}`] = {
      type: "noul",
      instructions: sym.instructions,
      criteria: sym.criteria
    };
  }
  return questions;
}

function computeNutritionRadarScore(score, mode) {
  if (mode === "balance") {
    return Math.round(Math.max(15, Math.min(100, 100 - Math.abs(score - 2) * 40)));
  }
  if (score <= 2) {
    return Math.round(Math.max(0, (score / 2) * 75));
  }
  return Math.round(Math.min(100, 75 + Math.min(2, score - 2) * 12.5));
}

function normalizeScoreProbabilities(rawProbs) {
  const probs = {};
  let topProb = 0;
  if (rawProbs && typeof rawProbs === "object") {
    for (const [k, v] of Object.entries(rawProbs)) {
      const p = Number(v);
      const clamped = Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
      probs[k] = clamped;
      if (clamped > topProb) topProb = clamped;
    }
  }
  return { probs, topProb };
}

async function evaluateNutritionWithGeminiDecision(inputBlocks, env) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key", attempts: [] };

  const questions = buildNutritionQuestions();
  const models = getDecisionModelChain(env);
  const attempts = [];

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          model,
          input: inputBlocks,
          questions
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      if (data?.prompt_feedback?.block_reason) {
        attempts.push(`${model}:blocked_${data.prompt_feedback.block_reason}`);
        continue;
      }
      const answers = data?.answers;
      if (!answers || typeof answers !== "object") {
        attempts.push(`${model}:bad_format`);
        continue;
      }

      const nutrients = {};
      let validNutrientCount = 0;
      for (const spec of NUTRITION_NUTRIENT_SPECS) {
        const ans = answers[spec.key];
        if (!ans || ans.type !== "score") continue;
        const rawScore = Number(ans.score);
        if (!Number.isFinite(rawScore)) continue;
        const score = Math.max(0, Math.min(4, rawScore));
        const { probs, topProb } = normalizeScoreProbabilities(ans.probabilities);
        const rawConf = Number(ans.confidence);
        const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : topProb;
        nutrients[spec.key] = {
          score: Math.round(score * 100) / 100,
          radarScore: computeNutritionRadarScore(score, spec.mode),
          confidence: Math.round(confidence * 1000) / 1000,
          topProbability: Math.round(topProb * 1000) / 1000,
          probabilities: probs,
          mode: spec.mode
        };
        validNutrientCount++;
      }

      if (validNutrientCount < 5) {
        attempts.push(`${model}:incomplete_nutrients_${validNutrientCount}`);
        continue;
      }

      const overallAns = answers.overall_balance;
      let overall = { score: 2, score100: 50, confidence: 0.5, topProbability: 0.5, probabilities: {} };
      if (overallAns && overallAns.type === "score" && Number.isFinite(Number(overallAns.score))) {
        const oScore = Math.max(0, Math.min(4, Number(overallAns.score)));
        const { probs, topProb } = normalizeScoreProbabilities(overallAns.probabilities);
        const rawConf = Number(overallAns.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : topProb;
        overall = {
          score: Math.round(oScore * 100) / 100,
          score100: Math.round((oScore / 4) * 100),
          confidence: Math.round(conf * 1000) / 1000,
          topProbability: Math.round(topProb * 1000) / 1000,
          probabilities: probs
        };
      }

      const parseChoice = (ans, allowedKeys) => {
        if (!ans || ans.type !== "choice") return null;
        const ranked = [];
        if (ans.probabilities && typeof ans.probabilities === "object") {
          for (const [k, v] of Object.entries(ans.probabilities)) {
            if (!allowedKeys[k]) continue;
            const p = Number(v);
            ranked.push({
              key: k,
              probability: Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0
            });
          }
        }
        ranked.sort((a, b) => b.probability - a.probability);
        const choice = (ranked[0] && ranked[0].key) || (allowedKeys[ans.choice] ? ans.choice : "");
        if (!choice) return null;
        const rawConf = Number(ans.confidence);
        const confidence = Number.isFinite(rawConf)
          ? Math.max(0, Math.min(1, rawConf))
          : (ranked[0] ? ranked[0].probability : 0);
        return {
          choice,
          confidence: Math.round(confidence * 1000) / 1000,
          candidates: ranked.slice(0, 3)
        };
      };

      const bodyCondition = parseChoice(answers.body_condition, NUTRITION_BODY_CONDITION_CRITERIA);
      const priorityNext = parseChoice(answers.priority_next, NUTRITION_PRIORITY_NEXT_CRITERIA);

      const flags = {};
      for (const spec of NUTRITION_FLAG_SPECS) {
        const ans = answers[`f_${spec.key}`];
        if (!ans || ans.type !== "noul") continue;
        const rawNoul = Number(ans.noul);
        if (!Number.isFinite(rawNoul)) continue;
        const prob = Math.max(0, Math.min(1, rawNoul));
        const rawConf = Number(ans.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : Math.max(prob, 1 - prob);
        flags[spec.key] = {
          probability: Math.round(prob * 1000) / 1000,
          confidence: Math.round(conf * 1000) / 1000
        };
      }

      const parseNoulGroup = (specs, prefix) => {
        const out = {};
        for (const spec of specs) {
          const ans = answers[`${prefix}${spec.key}`];
          if (!ans || ans.type !== "noul") continue;
          const rawNoul = Number(ans.noul);
          if (!Number.isFinite(rawNoul)) continue;
          const prob = Math.max(0, Math.min(1, rawNoul));
          const rawConf = Number(ans.confidence);
          const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : Math.max(prob, 1 - prob);
          out[spec.key] = {
            probability: Math.round(prob * 1000) / 1000,
            confidence: Math.round(conf * 1000) / 1000
          };
        }
        return out;
      };

      const diseaseRisks = parseNoulGroup(NUTRITION_DISEASE_RISK_SPECS, "d_");
      const symptoms = parseNoulGroup(NUTRITION_SYMPTOM_SPECS, "s_");

      return {
        ok: true,
        model,
        fallbackUsed: idx > 0,
        attempts,
        overall,
        nutrients,
        bodyCondition,
        priorityNext,
        flags,
        diseaseRisks,
        symptoms
      };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    reason: attempts.length ? attempts.join(" -> ") : "decision_failed",
    attempts
  };
}

async function handleNutritionEvaluate(request, env) {
  const startedAt = Date.now();
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }

  const rawWindow = parseInt(body?.windowDays, 10);
  const windowDays = (rawWindow === 1 || rawWindow === 7) ? rawWindow : 3;
  const includeSupplements = body?.includeSupplements !== false;
  const jstNow = getJstNowParts(body?.nowIso);
  const nowMs = jstNow.ms;

  const sanitizeList = (arr, maxItems = 12, maxLen = 60) => (
    Array.isArray(arr)
      ? arr.map((v) => String(v || "").replace(/\s+/g, " ").trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems)
      : []
  );

  const rawMeals = Array.isArray(body?.meals) ? body.meals : [];
  const meals = rawMeals
    .map((m) => {
      if (!m || typeof m !== "object") return null;
      const date = String(m.date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      const time = String(m.time || "").trim().slice(0, 5);
      const timeStart = String(m.timeStart || "").trim().slice(0, 5);
      const foodItems = sanitizeList(m.foodItems, 12, 60);
      const drinkItems = sanitizeList(m.drinkItems, 10, 60);
      const dessertItems = sanitizeList(m.dessertItems, 10, 60);
      const note = String(m.note || "").replace(/\s+/g, " ").trim().slice(0, 120);
      const photo = typeof m.photo === "string" ? m.photo.trim().slice(0, 500) : "";
      if (!foodItems.length && !drinkItems.length && !dessertItems.length && !note) return null;
      return { date, time, timeStart, foodItems, drinkItems, dessertItems, note, photo };
    })
    .filter(Boolean)
    .slice(0, 80);

  const rawIntakes = includeSupplements && Array.isArray(body?.intakes) ? body.intakes : [];
  const intakes = rawIntakes
    .map((it) => {
      if (!it || typeof it !== "object") return null;
      const date = String(it.date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      const name = String(it.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
      if (!name) return null;
      const time = String(it.time || "").trim().slice(0, 5);
      const category = String(it.category || "").replace(/\s+/g, " ").trim().slice(0, 30);
      const dose = String(it.dose || "").replace(/\s+/g, " ").trim().slice(0, 60);
      const note = String(it.note || "").replace(/\s+/g, " ").trim().slice(0, 80);
      const qtyNum = Number(it.qty);
      const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? Math.min(99, Math.round(qtyNum * 100) / 100) : 1;
      return { date, time, name, category, dose, qty, note };
    })
    .filter(Boolean)
    .slice(0, 120);

  if (!meals.length && !intakes.length) {
    return jsonResponse({ ok: false, error: "empty_history" }, 400);
  }

  meals.sort((a, b) => (parseJstEventMs(b.date, b.time) || 0) - (parseJstEventMs(a.date, a.time) || 0));
  intakes.sort((a, b) => (parseJstEventMs(b.date, b.time) || 0) - (parseJstEventMs(a.date, a.time) || 0));

  const photos = await loadRecentMealPhotosFromR2(meals, user.id, nowMs, env);
  const inputBlocks = buildNutritionInputBlocks(meals, intakes, nowMs, jstNow, windowDays, includeSupplements, photos);

  const res = await evaluateNutritionWithGeminiDecision(inputBlocks, env);
  if (!res.ok) {
    return jsonResponse({
      ok: false,
      error: res.reason || "decision_failed",
      attempts: res.attempts || []
    }, 502);
  }

  return jsonResponse({
    ok: true,
    evaluatedAt: new Date(nowMs).toISOString(),
    windowDays,
    includeSupplements,
    mealCount: meals.length,
    intakeCount: intakes.length,
    photoCount: photos.length,
    elapsedMs: Date.now() - startedAt,
    ...res
  }, 200);
}

const MEAL_KIND_CRITERIA = {
  food: "主食・おかず・汁物・スープ・パン・麺類・丼・サラダ・おにぎり・果物（食事の一部）などの「食事」",
  drink: "水・お茶・コーヒー・ラテ・ジュース・牛乳・豆乳・プロテイン飲料・スムージー・スポーツ飲料・酒類などの「飲料」",
  dessert: "ケーキ・プリン・アイス・チョコ・クッキー・和菓子・スナック菓子・スイーツ・甘いヨーグルト・菓子類などの「デザート・間食」"
};

async function classifyMealKindsWithGemini(items, examples, note, env) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key", attempts: [] };

  const lines = [];
  const exFood = Array.isArray(examples?.food) ? examples.food : [];
  const exDrink = Array.isArray(examples?.drink) ? examples.drink : [];
  const exDessert = Array.isArray(examples?.dessert) ? examples.dessert : [];
  if (exFood.length || exDrink.length || exDessert.length) {
    lines.push("=== ユーザーの過去の分類傾向 ===");
    if (exFood.length) lines.push(`- 食事(food): ${exFood.join("、")}`);
    if (exDrink.length) lines.push(`- 飲料(drink): ${exDrink.join("、")}`);
    if (exDessert.length) lines.push(`- デザート(dessert): ${exDessert.join("、")}`);
    lines.push("");
  }
  if (note) {
    lines.push(`メモ: ${note}`);
    lines.push("");
  }
  lines.push("=== 振り分け対象項目一覧 ===");
  items.forEach((item, i) => {
    lines.push(`[I${i}] ${item.text}`);
  });
  const inputText = lines.join("\n");

  const questions = {};
  items.forEach((item, i) => {
    questions[`m_${i}`] = {
      type: "choice",
      instructions: `上の「振り分け対象項目一覧」の [I${i}]（「${item.text}」）が「食事（food）」「飲料（drink）」「デザート（dessert）」のどれに最も当てはまるか1つ選んでください。ユーザーの過去の分類傾向に同一・類似の項目があればそれを優先してください。`,
      criteria: MEAL_KIND_CRITERIA
    };
  });

  const allowedKeys = ["food", "drink", "dessert"];
  const models = getDecisionModelChain(env);
  const attempts = [];

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          model,
          input: [{ type: "text", text: inputText }],
          questions
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      if (data?.prompt_feedback?.block_reason) {
        attempts.push(`${model}:blocked_${data.prompt_feedback.block_reason}`);
        continue;
      }
      const answers = data?.answers;
      if (!answers || typeof answers !== "object") {
        attempts.push(`${model}:bad_format`);
        continue;
      }

      const results = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const answer = answers[`m_${i}`];
        if (!answer || answer.type !== "choice" || !answer.probabilities || typeof answer.probabilities !== "object") {
          continue;
        }
        const probabilities = {};
        const ranked = [];
        for (const key of allowedKeys) {
          const p = Number(answer.probabilities[key]);
          const clamped = Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
          probabilities[key] = Math.round(clamped * 1000) / 1000;
          ranked.push({ key, probability: probabilities[key] });
        }
        ranked.sort((a, b) => b.probability - a.probability);
        const top1 = ranked[0];
        const top2 = ranked[1] || null;
        if (!top1) continue;
        const confidence = top1.probability;
        const margin = Math.round((confidence - (top2 ? top2.probability : 0)) * 1000) / 1000;
        const mode = (confidence >= 0.72 && margin >= 0.25) ? "auto" : "suggest";
        results.push({
          index: item.index,
          text: item.text,
          choice: top1.key,
          confidence,
          margin,
          mode,
          probabilities,
          candidates: ranked
        });
      }

      if (!results.length) {
        attempts.push(`${model}:empty_answers`);
        continue;
      }
      return {
        ok: true,
        model,
        fallbackUsed: idx > 0,
        attempts,
        results
      };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    reason: attempts.length ? attempts.join(" -> ") : "decision_failed",
    attempts
  };
}

async function handleMealClassifyKind(request, env) {
  const startedAt = Date.now();
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }

  const rawItems = Array.isArray(body?.items) ? body.items : null;
  if (!rawItems || !rawItems.length || rawItems.length > 20) {
    return jsonResponse({ ok: false, error: "invalid_items" }, 400);
  }
  const items = [];
  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    if (!raw || typeof raw !== "object") continue;
    const text = String(raw.text || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!text) continue;
    const idxNum = Number(raw.index);
    items.push({
      index: Number.isInteger(idxNum) && idxNum >= 0 ? idxNum : i,
      text
    });
  }
  if (!items.length) {
    return jsonResponse({ ok: false, error: "invalid_items" }, 400);
  }

  const sanitizeExamples = (arr) => (
    Array.isArray(arr)
      ? arr.map((v) => String(v || "").replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean).slice(0, 12)
      : []
  );
  const rawExamples = body?.examples && typeof body.examples === "object" ? body.examples : {};
  const examples = {
    food: sanitizeExamples(rawExamples.food),
    drink: sanitizeExamples(rawExamples.drink),
    dessert: sanitizeExamples(rawExamples.dessert)
  };
  const note = String(body?.note || "").replace(/\s+/g, " ").trim().slice(0, 120);

  const res = await classifyMealKindsWithGemini(items, examples, note, env);
  if (!res.ok) {
    return jsonResponse({
      ok: false,
      error: res.reason || "decision_failed",
      attempts: res.attempts || []
    }, 502);
  }
  return jsonResponse({
    ok: true,
    ...res,
    elapsedMs: Date.now() - startedAt
  }, 200);
}

// ============================================================
// Five Elements (五行) Facial Expression Analysis (Gemini Decision)
// ============================================================

const WUXING_ELEMENT_SPECS = [
  {
    key: "wood",
    instructions: "この顔の表情に、五行の「木」のサイン（眉間にシワ、目力が強い、口元をギュッと結ぶ、前進・集中・張り詰め）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。眉間・目元・口元に鋭さや前進の力みがない。",
      "わずかに感じる。やや集中しているが、全体的に柔らかさが勝っている。",
      "中程度に表れている。目力や引き締まりがあり、適度な集中・自立モード。",
      "強く表れている。眉間や口元に明確な緊張・気迫があり、かなり張り詰めた印象。",
      "非常に強く過剰気味。眉間のシワや食いしばり・険しい目力が目立ち、イライラや譲れなさが出ている。"
    ]
  },
  {
    key: "fire",
    instructions: "この顔の表情に、五行の「火」のサイン（自然な笑顔、目尻が下がる、表情の動きが豊か、楽しさ・発散・愛想笑い）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。笑顔や頬の上がり、目元の柔らかさがほとんどない。",
      "わずかに感じる。口元にほのかな明るさがあるが、動きは控えめ。",
      "中程度に表れている。穏やかで自然な明るさ・柔らかさがあり、親しみやすい表情。",
      "強く表れている。はっきりした笑顔や下がった目尻、豊かな表情の動きがある。",
      "非常に強く過剰気味。大げさな笑顔、または目元が硬い無理な愛想笑い・空回り感が強い。"
    ]
  },
  {
    key: "earth",
    instructions: "この顔の表情に、五行の「土」のサイン（穏やかな微笑み、力が抜けた真顔、どっしりした目元、受容・安定・考え込み・重さ）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。落ち着いたどっしり感や脱力した真顔ではなく、別の緊張や動きが強い。",
      "わずかに感じる。少し落ち着きがあるが、別の性質の表情が優勢。",
      "中程度に表れている。穏やかな微笑みや力の抜けた真顔で、安定した受容・思考モード。",
      "強く表れている。どっしり構えた目元と動きの少ない落ち着いた表情が際立つ。",
      "非常に強く過剰気味。表情が重く固定され、考え込みすぎや停滞した重だるさが目立つ。"
    ]
  },
  {
    key: "metal",
    instructions: "この顔の表情に、五行の「金」のサイン（スッと引き締まった無表情、涼しげ・少し憂いのある目、冷静・客観視・割り切り・硬直）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。涼しげな無表情やスッと整った輪郭の引き締まりはない。",
      "わずかに感じる。少し冷静さはあるが、温かさや別要素の緊張が優勢。",
      "中程度に表れている。すっきりと落ち着いた冷静な目元で、客観視・割り切りモード。",
      "強く表れている。引き締まった無表情と涼しげ・少し憂いのある目が印象的。",
      "非常に強く過剰気味。表情が硬直しドライすぎる、距離感や寂しさを強く感じる状態。"
    ]
  },
  {
    key: "water",
    instructions: "この顔の表情に、五行の「水」のサイン（伏し目がち、静かに観察する目、少しこわばった口元、慎重・内省・警戒心・疲労感）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。視線の伏せや静かな観察眼、口元のこわばり・疲労感がない。",
      "わずかに感じる。やや静かな印象はあるが、警戒や疲れは薄い。",
      "中程度に表れている。静かに観察する目元や慎重な佇まいで、内省・知性モード。",
      "強く表れている。伏し目がちな視線、少しこわばった口元、内向きな慎重さが目立つ。",
      "非常に強く過剰気味。強い警戒心・不安感・疲労感が目元と口元にはっきり出ている。"
    ]
  }
];

const WUXING_DOMINANT_CRITERIA = {
  wood: "木：眉間にシワ、目力が強い、口元をギュッと結ぶ。前進・集中・自立、または張り詰め・イライラ。",
  fire: "火：自然な笑顔、目尻が下がる、表情の動きが豊か。楽しさ・発散・表現、または空回り・無理な愛想笑い。",
  earth: "土：穏やかな微笑み、力が抜けた真顔、どっしりした目元。安定・受容・思考、または考え込みすぎ・重さ。",
  metal: "金：スッと引き締まった無表情、涼しげ・少し憂いのある目。冷静・客観視・割り切り、または硬直・ドライすぎ・寂しさ。",
  water: "水：伏し目がち、静かに観察する目、少しこわばった口元。慎重・内省・知性、または警戒心・不安・疲労感。"
};

const WUXING_CUE_SPECS = [
  {
    key: "cue_brow_furrow",
    instructions: "眉間にシワや力み、眉が中央・下に寄る緊張サインがありますか？",
    trueDesc: "眉間に縦ジワ・寄せ・力みがはっきり見られる。",
    falseDesc: "眉間は平らでリラックスしており、力みが見られない。"
  },
  {
    key: "cue_strong_gaze",
    instructions: "目力が強く、鋭く真っ直ぐ見据えるような集中・気迫のある目元ですか？",
    trueDesc: "瞳や目元に強い力・鋭さ・一点集中の印象がある。",
    falseDesc: "柔らかい、穏やか、涼しげ、または伏し目がちな目元。"
  },
  {
    key: "cue_tight_lips",
    instructions: "口元をギュッと結んだり、唇や顎まわりにこわばり・力みがありますか？",
    trueDesc: "唇を強く閉じている、口角が固い、または顎に力が入っている。",
    falseDesc: "口元が自然に緩んでいる、または柔らかく微笑んでいる。"
  },
  {
    key: "cue_natural_smile",
    instructions: "目尻が下がり頬も柔らかく上がった、自然な笑顔ですか？",
    trueDesc: "目元と口元が連動した自然な笑顔・柔らかな微笑みがある。",
    falseDesc: "笑顔ではない、または口元だけで目元が笑っていない。"
  },
  {
    key: "cue_forced_smile",
    instructions: "口角だけ上がっていて目元が硬いなど、無理な愛想笑い・空回り感のある笑顔ですか？",
    trueDesc: "笑っているが目元や頬が硬く、やや無理をしている印象がある。",
    falseDesc: "自然な笑顔、またはそもそも笑顔ではない。"
  },
  {
    key: "cue_calm_heavy",
    instructions: "力が抜けた真顔や穏やかな微笑み、どっしり・やや重い印象の目元ですか？",
    trueDesc: "動きが少なく安定している、または考え込みで重めの表情。",
    falseDesc: "鋭い緊張、豊かな笑顔、または強い伏し目・硬直が優勢。"
  },
  {
    key: "cue_cool_composed",
    instructions: "スッと引き締まった無表情、あるいは涼しげ・少し憂いのある冷静な目元ですか？",
    trueDesc: "感情の起伏を抑えたクールで整った無表情・涼しげな目元。",
    falseDesc: "明確な笑顔、強い眉間の力み、または重さや強い疲労が優勢。"
  },
  {
    key: "cue_downcast_tired",
    instructions: "伏し目がち、静かに観察する視線、または疲労感・警戒心・不安がにじむ目元ですか？",
    trueDesc: "視線が控えめ・下向き、または目の下の重さ・警戒・疲れを感じる。",
    falseDesc: "視線が明るく真っ直ぐ、または疲労・警戒のサインが薄い。"
  }
];

const WUXING_PHYS_FACE_TYPE_CRITERIA = {
  wood: "木形顔：面長・細面・すっきりした輪郭、高めの額や通った鼻筋など、縦に伸びやかで知的な骨格バランス。",
  fire: "火形顔：逆三角形やシャープな顎ライン、印象的で目力のある目元・華やかなパーツ配置など、鋭さと華のある顔立ち。",
  earth: "土形顔：丸顔〜ベース型で肉付きの良い頬や安定した顎・どっしりした鼻など、包容力と安定感のある顔立ち。",
  metal: "金形顔：卵型〜四角寄りで左右の均整が取れ、引き締まった頬や整った鼻筋・凛とした輪郭を持つ顔立ち。",
  water: "水形顔：丸みと柔らかさのある輪郭、潤いを感じる目元、ふっくらした頬や柔らかな口元など、しなやかで親しみやすい顔立ち。"
};

const WUXING_SANTEI_CRITERIA = {
  upper: "上停優勢：生え際〜眉の額ゾーンが広くすっきりしており、知性・思考力・先見性が際立つバランス。",
  middle: "中停優勢：眉〜鼻先の目・鼻・頬ゾーンが印象的で、行動力・意志力・社会的推進力が際立つバランス。",
  lower: "下停優勢：鼻先〜顎先の口元・顎ゾーンに安定感・ハリがあり、実行力・持続力・生活基盤の強さが際立つバランス。",
  balanced: "三停均等：上停・中停・下停の比率が均整よく整った安定バランス。"
};

const WUXING_PHYS_ELEMENT_SPECS = [
  {
    key: "wood",
    instructions: "この顔の骨格・顔型・パーツ配置（静的な人相）に、五行の「木形」の特徴（面長・細面・すっきりした輪郭、高めの額や縦に伸びやかな骨格バランス）がどの程度備わっていますか？",
    criteria: [
      "ほとんど見られない。丸みや横幅の安定感が中心で、縦長の伸びやかさは薄い。",
      "わずかに感じる。やや縦のラインはあるが、他の顔型の要素が優勢。",
      "中程度に備わっている。すっきりした輪郭や通った縦ラインが適度に見える。",
      "強く備わっている。面長・細面や伸びやかな額・鼻筋など木形の調和が明確。",
      "非常に際立つ。縦にスッと通った知的な骨格・輪郭バランスがとても印象的。"
    ]
  },
  {
    key: "fire",
    instructions: "この顔の骨格・顔型・パーツ配置（静的な人相）に、五行の「火形」の特徴（逆三角形やシャープな顎ライン、印象的な目元・華やかなパーツ配置）がどの程度備わっていますか？",
    criteria: [
      "ほとんど見られない。落ち着いた丸みや均一な幅が中心で、鋭さや華やかさは薄い。",
      "わずかに感じる。一部のパーツに印象深さはあるが、他の顔型の要素が優勢。",
      "中程度に備わっている。顎先の引き締まりや華やかな目元バランスが適度に見える。",
      "強く備わっている。シャープな顎ラインや印象的な目元など火形の特徴が明確。",
      "非常に際立つ。逆三角形寄りの輪郭と華やかで引きつけるパーツ配置がとても印象的。"
    ]
  },
  {
    key: "earth",
    instructions: "この顔の骨格・顔型・パーツ配置（静的な人相）に、五行の「土形」の特徴（丸顔〜ベース型、肉付きの良い頬、安定した顎やどっしりした鼻の骨格バランス）がどの程度備わっていますか？",
    criteria: [
      "ほとんど見られない。細面やシャープな顎が中心で、横幅や安定感は薄い。",
      "わずかに感じる。部分的に穏やかな丸みはあるが、他の顔型の要素が優勢。",
      "中程度に備わっている。安定した顎やふっくらした頬・鼻の土台が適度に見える。",
      "強く備わっている。丸〜ベース型の包容力ある輪郭や安定感のあるパーツ配置が明確。",
      "非常に際立つ。どっしりした安心感・包容力を感じる豊かな骨格バランスがとても印象的。"
    ]
  },
  {
    key: "metal",
    instructions: "この顔の骨格・顔型・パーツ配置（静的な人相）に、五行の「金形」の特徴（卵型〜四角寄りで左右の均整が取れ、引き締まった頬・整った鼻筋・凛とした輪郭）がどの程度備わっていますか？",
    criteria: [
      "ほとんど見られない。柔らかさや丸みが中心で、直線的・均整的な引き締まりは薄い。",
      "わずかに感じる。一部に整ったラインはあるが、他の顔型の要素が優勢。",
      "中程度に備わっている。左右の均整や引き締まった輪郭・鼻筋が適度に見える。",
      "強く備わっている。卵型〜四角寄りの凛とした骨格と整った五官バランスが明確。",
      "非常に際立つ。均整の取れたクリアな輪郭と凛としたパーツ配置がとても印象的。"
    ]
  },
  {
    key: "water",
    instructions: "この顔の骨格・顔型・パーツ配置（静的な人相）に、五行の「水形」の特徴（丸みと柔らかさのある輪郭、潤いを感じる目元、ふっくらした頬や柔らかな口元）がどの程度備わっていますか？",
    criteria: [
      "ほとんど見られない。シャープさや直線的な輪郭が中心で、柔らかな丸みは薄い。",
      "わずかに感じる。目元や口元に少し柔らかさがあるが、他の顔型の要素が優勢。",
      "中程度に備わっている。丸みのある輪郭や親しみやすい目元・口元の柔らかさが適度に見える。",
      "強く備わっている。しなやかな曲線輪郭と潤い・柔らかさのある五官が明確。",
      "非常に際立つ。全体を包む柔らかな曲線美としなやかで親しみやすい印象がとても際立つ。"
    ]
  }
];

const WUXING_PHYS_CUE_SPECS = [
  {
    key: "phys_broad_forehead",
    instructions: "額（上停）が広くすっきり張っており、知性や視野の広さを感じる顔立ちですか？",
    trueDesc: "生え際から眉までの額が程よく広く、丸みや張りが整っている。",
    falseDesc: "額は狭め・前髪等で隠れ気味、または中停・下停の方が際立っている。"
  },
  {
    key: "phys_defined_brows",
    instructions: "眉がはっきり整っており、凛々しさや芯の強さを感じますか？",
    trueDesc: "眉のライン・濃さ・形が明確で、目元の骨格を支える芯の強さがある。",
    falseDesc: "眉が薄め・柔らかめ、または前髪等で一部が見えにくい。"
  },
  {
    key: "phys_bright_eyes",
    instructions: "瞳・目元に澄んだ輝き・潤い・張りのある生命力を感じますか？",
    trueDesc: "黒目や目元にクリアな光・潤い・澄んだ印象がある。",
    falseDesc: "照明や角度の影響もあり、輝きや潤いは控えめ・落ち着いた印象。"
  },
  {
    key: "phys_strong_nose",
    instructions: "鼻筋が通っている、または小鼻にしっかりした安定感がありますか？",
    trueDesc: "鼻根〜鼻先のラインが整っているか、小鼻の土台に安定感がある。",
    falseDesc: "鼻は小ぶり・丸く控えめなバランスで、他のパーツの方が印象的。"
  },
  {
    key: "phys_full_cheeks",
    instructions: "頬に適度なハリやふっくら感があり、包容力や健康的な土台を感じますか？",
    trueDesc: "頬骨まわり〜中顔面に柔らかなハリ・ふっくら感がある。",
    falseDesc: "頬はすっきり細身で、シャープな骨格ラインが際立っている。"
  },
  {
    key: "phys_balanced_mouth",
    instructions: "口元・唇にハリや引き締まりがあり、口角ラインがバランスよく整っていますか？",
    trueDesc: "唇の輪郭・厚み・口角の左右バランスが良く整って見える。",
    falseDesc: "口角の傾きが非対称寄り、または力み・控えめな印象が勝る。"
  },
  {
    key: "phys_solid_jaw",
    instructions: "顎やフェイスラインに安定感・芯の強さ（または整った収まり）がありますか？",
    trueDesc: "顎先からフェイスラインにかけてブレない安定感や綺麗な収まりがある。",
    falseDesc: "顎先が極めて華奢、または角度・陰影で輪郭が見えにくい。"
  },
  {
    key: "phys_clear_complexion",
    instructions: "顔色・肌ツヤ（気色）に明るさや巡りの良さを感じますか？",
    trueDesc: "肌全体に自然な明るさやツヤ・血色の良さが感じられる。",
    falseDesc: "照明の暗さ・影、またはくすみや疲れ気味の落ち着いた印象。"
  }
];

const WUXING_FASHION_ELEMENT_CRITERIA = {
  wood: "木の装い：グリーン・オリーブ・ボタニカル系や自然素材・シャツ・爽やかで動きやすい縦ラインの装い。",
  fire: "火の装い：赤・ピンク・オレンジ・暖色や鮮やかな差し色・華やかな柄・存在感のあるアクセや眼鏡・明るい印象の装い。",
  earth: "土の装い：ベージュ・ブラウン・イエロー・アースカラー・柔らかなニットや安定した落ち着いたシルエットの装い。",
  metal: "金の装い：白・グレー・シルバー・モノトーン・端正な襟元やジャケット・メタル系眼鏡・すっきり整った髪と清潔感のある装い。",
  water: "水の装い：黒・ネイビー・ブルー・深いダークトーン・ミニマルで落ち感のある静かで知的な装い。"
};

const WUXING_FASHION_STYLE_CRITERIA = {
  clean: "きれいめ・清潔感：シャツ・襟付き・端正でまとまりのある装い。",
  casual: "ナチュラル・カジュアル：Tシャツ・パーカー・自然体で親しみやすい装い。",
  warm: "穏やか・やわらか：ニット・暖色やアースカラー・優しい雰囲気の装い。",
  chic: "クール・シック：黒・ネイビー・モノトーン・洗練されたシャープな装い。",
  expressive: "華やか・個性的：明るい差し色・柄・存在感のある眼鏡や小物・帽子・個性あるヘア。"
};

const WUXING_FASHION_ELEMENT_SPECS = [
  {
    key: "wood",
    instructions: "顔周辺のファッション（服の色・襟元・髪型・眼鏡・小物）に、五行の「木」の要素（グリーン・オリーブ系、自然素材、爽やかなシャツや縦ライン）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。緑系や自然・爽やかなラインの要素はほぼない。",
      "わずかに感じる。少し軽やかさや自然なニュアンスがある。",
      "中程度に表れている。爽やかなシャツ感やナチュラルな色・ラインが見える。",
      "強く表れている。グリーン系や伸びやかでフレッシュな印象が明確。",
      "非常に際立つ。顔まわりの装い全体が爽やかな木の調和でまとまっている。"
    ]
  },
  {
    key: "fire",
    instructions: "顔周辺のファッション（服の色・襟元・髪型・眼鏡・小物）に、五行の「火」の要素（赤・ピンク・オレンジ等の暖色、鮮やかな差し色、華やかな柄・アクセ・眼鏡）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。暖色や華やかな差し色・目立つアクセントはほぼない。",
      "わずかに感じる。控えめな明るさやワンポイントがある。",
      "中程度に表れている。顔色を明るく見せる暖色や程よい華やかさがある。",
      "強く表れている。鮮やかな暖色や存在感のある小物・華やかな柄が明確。",
      "非常に際立つ。顔まわりの装い全体が華やかでエネルギッシュな印象。"
    ]
  },
  {
    key: "earth",
    instructions: "顔周辺のファッション（服の色・襟元・髪型・眼鏡・小物）に、五行の「土」の要素（ベージュ・ブラウン・イエロー等のアースカラー、柔らかなニット、落ち着いた安定感）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。アースカラーや柔らかな素材・温もりのある質感はほぼない。",
      "わずかに感じる。少し落ち着いた柔らかさや中間色がある。",
      "中程度に表れている。ベージュ・ブラウン系や親しみやすい落ち着いた雰囲気がある。",
      "強く表れている。アースカラーや柔らかなニット等の包容力ある装いが明確。",
      "非常に際立つ。顔まわりの装い全体が穏やかで安定した土の調和でまとまっている。"
    ]
  },
  {
    key: "metal",
    instructions: "顔周辺のファッション（服の色・襟元・髪型・眼鏡・小物）に、五行の「金」の要素（白・グレー・シルバー・モノトーン、端正な襟元、メタル系眼鏡、すっきり整った清潔感）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。白・グレー系や端正・シャープな清潔感の要素はほぼない。",
      "わずかに感じる。部分的にすっきりした色や整いがある。",
      "中程度に表れている。清潔感のある白・グレーや整った襟元・髪型が見える。",
      "強く表れている。端正なモノトーンやシャープな眼鏡・凛とした清潔感が明確。",
      "非常に際立つ。顔まわりの装い全体が洗練された金の均整でまとまっている。"
    ]
  },
  {
    key: "water",
    instructions: "顔周辺のファッション（服の色・襟元・髪型・眼鏡・小物）に、五行の「水」の要素（黒・ネイビー・ブルー等のダークトーン、ミニマルで落ち感のある静かで知的な印象）がどの程度表れていますか？",
    criteria: [
      "ほとんど見られない。黒・ネイビー・ブルー系や静かなミニマル感はほぼない。",
      "わずかに感じる。一部に濃い色や落ち着いたトーンが入っている。",
      "中程度に表れている。ネイビーや黒の引き締めや静かな知性を感じる。",
      "強く表れている。深いダークトーンや落ち感ある洗練された装いが明確。",
      "非常に際立つ。顔まわりの装い全体が静謐で知的な水の調和でまとまっている。"
    ]
  }
];

const WUXING_FASHION_CUE_SPECS = [
  {
    key: "fashion_bright_color",
    instructions: "顔まわりに白・暖色・明るいトーンなど、顔色を明るく見せる色使いがありますか？",
    trueDesc: "トップスや襟元・小物に明るい色や白・暖色トーンが見られる。",
    falseDesc: "暗い色・落ち着いた中間色が中心、または服がほとんど写っていない。"
  },
  {
    key: "fashion_dark_tone",
    instructions: "顔まわりの服や小物は、黒・ネイビー・ダークグレーなど引き締め・落ち着きのダークトーンが中心ですか？",
    trueDesc: "トップスや帽子・眼鏡等に濃いダークトーンが主に使われている。",
    falseDesc: "明るい色や柔らかい中間色が中心、または服がほとんど写っていない。"
  },
  {
    key: "fashion_earth_natural",
    instructions: "顔まわりにベージュ・ブラウン・カーキ・グリーンなど自然で柔らかなアース／ナチュラルカラーがありますか？",
    trueDesc: "自然味のある中間色やグリーン・ブラウン系の色使いが見える。",
    falseDesc: "モノトーンや原色系が中心、または服がほとんど写っていない。"
  },
  {
    key: "fashion_eyewear",
    instructions: "メガネやサングラスなどのアイウェアを着用していますか？",
    trueDesc: "顔にメガネ・サングラスをかけていることがはっきり確認できる。",
    falseDesc: "アイウェアは着用していない。"
  },
  {
    key: "fashion_accessory_hat",
    instructions: "ピアス・イヤリング・ネックレス・帽子・ヘアアクセ・スカーフなど、顔まわりの小物やアクセントがありますか？",
    trueDesc: "耳・首元・頭まわりにファッション小物やアクセサリーが確認できる。",
    falseDesc: "目立つ小物・アクセサリー・帽子は写っていない。"
  },
  {
    key: "fashion_neat_hair",
    instructions: "髪型・前髪・襟元がすっきり整っており、清潔感やまとまりがありますか？",
    trueDesc: "顔まわりの髪や襟元が整えられ、すっきり清潔感のある印象。",
    falseDesc: "髪が乱れ気味・寝癖寄り、または画角で頭・襟元がほとんど見えない。"
  }
];

function buildWuxingFaceQuestions() {
  const questions = {
    face_visible: {
      type: "noul",
      instructions: "この画像に人の顔全体がはっきり写っており、表情と顔立ち（人相）を読み取れる状態ですか？",
      criteria: {
        true_description: "人の顔全体（額・眉・目・鼻・口・顎）が十分明るく鮮明に写っており、表情と骨格・パーツの特徴を判断できる。",
        false_description: "顔が写っていない、暗すぎる・ぼやけている、マスクや手・スタンプ等で顔の大半が隠れている、またはイラスト・風景など実写の人の顔ではない。"
      }
    },
    dominant_element: {
      type: "choice",
      instructions: "この表情全体から最も強く表れている五行の気を1つ選んでください。",
      criteria: WUXING_DOMINANT_CRITERIA
    },
    excess_state: {
      type: "score",
      instructions: "表情全体の力み・こわばり・疲労・無理な愛想笑い・重さなど、「気が強すぎる／滞っている」サインはどの程度ありますか？",
      criteria: [
        "とても自然で軽やか。力みや滞りのサインはほとんどない。",
        "概ね調和しているが、わずかに片寄りの癖が出始めている。",
        "やや強すぎ・滞り気味。力み・重さ・硬さ・無理・疲労のいずれかが感じられる。",
        "はっきり強すぎ・滞り状態。強い緊張・硬直・重さ・愛想笑い・疲労感が目立つ。"
      ]
    },
    phys_face_type: {
      type: "choice",
      instructions: "表情の動きとは切り離した、この人の静的な顔型・骨格・パーツ配置（人相）に最も近い五行顔型を1つ選んでください。",
      criteria: WUXING_PHYS_FACE_TYPE_CRITERIA
    },
    phys_santei: {
      type: "choice",
      instructions: "顔の縦の三分割（上停：生え際〜眉、中停：眉〜鼻先、下停：鼻先〜顎先）の比率バランスとして最も近いものを1つ選んでください。",
      criteria: WUXING_SANTEI_CRITERIA
    },
    fashion_visible: {
      type: "noul",
      instructions: "この画像に顔周辺のファッション・装い（トップスの色・襟元・髪型・メガネ・帽子・アクセサリー等）を読み取れる程度に写っていますか？",
      criteria: {
        true_description: "髪型や首元・肩・服の一部、またはメガネ・帽子・アクセ等の顔まわりの装いが確認でき、雰囲気を判断できる。",
        false_description: "顔の中央だけの極端なドアップや暗所等で、服・髪・小物などの装い情報がほとんど写っていない。"
      }
    },
    fashion_element: {
      type: "choice",
      instructions: "顔周辺のファッション・装い（服の色・襟元・髪型・眼鏡・小物）から最も強く感じる五行の気を1つ選んでください。",
      criteria: WUXING_FASHION_ELEMENT_CRITERIA
    },
    fashion_style: {
      type: "choice",
      instructions: "顔周辺のファッション・装いのテイストに最も近い印象を1つ選んでください。",
      criteria: WUXING_FASHION_STYLE_CRITERIA
    },
    fashion_harmony: {
      type: "score",
      instructions: "顔周辺の装い（色・質感・髪型・小物）は、この人の顔立ち・肌色・表情とどの程度調和して魅力を引き立てていますか？",
      criteria: [
        "装い情報があまり見えない、または顔立ち・表情との噛み合わせが控えめ。",
        "自然で馴染んでいる。可もなく不可もなく日常的に落ち着いた印象。",
        "よく調和している。色・髪型・小物が顔立ちや表情をすっきり引き立てている。",
        "非常に調和している。顔まわりの装いが本人の雰囲気と魅力を強く高めている。"
      ]
    }
  };

  for (const spec of WUXING_ELEMENT_SPECS) {
    questions[`elem_${spec.key}`] = {
      type: "score",
      instructions: spec.instructions,
      criteria: spec.criteria
    };
  }

  for (const cue of WUXING_CUE_SPECS) {
    questions[cue.key] = {
      type: "noul",
      instructions: cue.instructions,
      criteria: {
        true_description: cue.trueDesc,
        false_description: cue.falseDesc
      }
    };
  }

  for (const spec of WUXING_PHYS_ELEMENT_SPECS) {
    questions[`phys_elem_${spec.key}`] = {
      type: "score",
      instructions: spec.instructions,
      criteria: spec.criteria
    };
  }

  for (const cue of WUXING_PHYS_CUE_SPECS) {
    questions[cue.key] = {
      type: "noul",
      instructions: cue.instructions,
      criteria: {
        true_description: cue.trueDesc,
        false_description: cue.falseDesc
      }
    };
  }

  for (const spec of WUXING_FASHION_ELEMENT_SPECS) {
    questions[`fashion_elem_${spec.key}`] = {
      type: "score",
      instructions: spec.instructions,
      criteria: spec.criteria
    };
  }

  for (const cue of WUXING_FASHION_CUE_SPECS) {
    questions[cue.key] = {
      type: "noul",
      instructions: cue.instructions,
      criteria: {
        true_description: cue.trueDesc,
        false_description: cue.falseDesc
      }
    };
  }

  return questions;
}

async function analyzeWuxingFaceWithGeminiDecision(image, env) {
  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, reason: "no_api_key", attempts: [] };

  const inputBlocks = [
    {
      type: "text",
      text: "人物の顔写真から、①今の表情（動相）の五行サイン、②顔の人相（静相：五行顔型・骨格・三停バランス・五官・気色）の特徴、③顔周辺のファッション（外相：服の色・襟元・髪型・眼鏡・小物と顔立ちとの調和）の3つを、客観的かつ前向きな視点で読み取ってください。背景・画質・性別・年齢の優劣評価は行わず、表情の緊張や動き、顔の各ゾーンのバランス、および顔まわりの装いの特徴と調和のみに注目してください。"
    },
    {
      type: "image",
      data: image.data,
      mime_type: image.mimeType,
      resolution: "high"
    }
  ];

  const questions = buildWuxingFaceQuestions();
  const models = getDecisionModelChain(env);
  const attempts = [];

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          model,
          input: inputBlocks,
          questions
        })
      });
      if (!res.ok) {
        attempts.push(`${model}:http_${res.status}`);
        continue;
      }
      const data = await res.json();
      if (data?.prompt_feedback?.block_reason) {
        attempts.push(`${model}:blocked_${data.prompt_feedback.block_reason}`);
        continue;
      }
      const answers = data?.answers;
      if (!answers || typeof answers !== "object") {
        attempts.push(`${model}:bad_format`);
        continue;
      }

      // Face visibility
      const visAns = answers.face_visible;
      let faceVisible = { visible: true, probability: 0.5, confidence: 0.5 };
      if (visAns && visAns.type === "noul" && Number.isFinite(Number(visAns.noul))) {
        const prob = Math.max(0, Math.min(1, Number(visAns.noul)));
        const rawConf = Number(visAns.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : Math.max(prob, 1 - prob);
        faceVisible = {
          visible: prob >= 0.35,
          probability: Math.round(prob * 1000) / 1000,
          confidence: Math.round(conf * 1000) / 1000
        };
      }

      // Expression dominant element choice probabilities
      const domAns = answers.dominant_element;
      const exprShareByKey = {};
      const exprRanked = [];
      if (domAns && domAns.type === "choice" && domAns.probabilities && typeof domAns.probabilities === "object") {
        for (const spec of WUXING_ELEMENT_SPECS) {
          const rawP = Number(domAns.probabilities[spec.key]);
          const p = Number.isFinite(rawP) ? Math.max(0, Math.min(1, rawP)) : 0;
          exprShareByKey[spec.key] = Math.round(p * 1000) / 1000;
          exprRanked.push({ key: spec.key, probability: Math.round(p * 1000) / 1000 });
        }
        exprRanked.sort((a, b) => b.probability - a.probability);
      }

      // 5 expression element intensity rubrics
      const expressionElements = {};
      let validElemCount = 0;
      for (const spec of WUXING_ELEMENT_SPECS) {
        const ans = answers[`elem_${spec.key}`];
        if (!ans || ans.type !== "score") continue;
        const rawScore = Number(ans.score);
        if (!Number.isFinite(rawScore)) continue;
        const score = Math.max(0, Math.min(4, rawScore));
        const { probs, topProb } = normalizeScoreProbabilities(ans.probabilities);
        const rawConf = Number(ans.confidence);
        const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : topProb;
        expressionElements[spec.key] = {
          score: Math.round(score * 100) / 100,
          score100: Math.round((score / 4) * 100),
          share: exprShareByKey[spec.key] ?? 0,
          confidence: Math.round(confidence * 1000) / 1000,
          topProbability: Math.round(topProb * 1000) / 1000,
          probabilities: probs
        };
        validElemCount++;
      }

      if (validElemCount < 5) {
        attempts.push(`${model}:incomplete_elements_${validElemCount}`);
        continue;
      }

      if (!exprRanked.length) {
        for (const spec of WUXING_ELEMENT_SPECS) {
          exprRanked.push({ key: spec.key, probability: expressionElements[spec.key].score100 / 100 });
        }
        exprRanked.sort((a, b) => b.probability - a.probability);
      }

      const exprDomKey = (exprRanked[0] && exprRanked[0].key) || (domAns?.choice && expressionElements[domAns.choice] ? domAns.choice : "earth");
      const exprDomProb = exprRanked[0] ? exprRanked[0].probability : 0;
      const domRawConf = Number(domAns?.confidence);
      const expressionDominant = {
        key: exprDomKey,
        probability: exprDomProb,
        confidence: Math.round((Number.isFinite(domRawConf) ? Math.max(0, Math.min(1, domRawConf)) : exprDomProb) * 1000) / 1000,
        ranked: exprRanked
      };

      // Excess / stagnation rubric
      const excAns = answers.excess_state;
      let excess = { score: 1, score100: 33, confidence: 0.5, probabilities: {} };
      if (excAns && excAns.type === "score" && Number.isFinite(Number(excAns.score))) {
        const eScore = Math.max(0, Math.min(3, Number(excAns.score)));
        const { probs, topProb } = normalizeScoreProbabilities(excAns.probabilities);
        const rawConf = Number(excAns.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : topProb;
        excess = {
          score: Math.round(eScore * 100) / 100,
          score100: Math.round((eScore / 3) * 100),
          confidence: Math.round(conf * 1000) / 1000,
          probabilities: probs
        };
      }

      // 8 facial expression cues
      const cues = {};
      for (const spec of WUXING_CUE_SPECS) {
        const ans = answers[spec.key];
        if (!ans || ans.type !== "noul") continue;
        const rawNoul = Number(ans.noul);
        if (!Number.isFinite(rawNoul)) continue;
        const prob = Math.max(0, Math.min(1, rawNoul));
        const rawConf = Number(ans.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : Math.max(prob, 1 - prob);
        cues[spec.key] = {
          probability: Math.round(prob * 1000) / 1000,
          confidence: Math.round(conf * 1000) / 1000
        };
      }

      // Physiognomy (static face reading) answers — defensive parsing
      const ftAns = answers.phys_face_type;
      const physShareByKey = {};
      const physRanked = [];
      if (ftAns && ftAns.type === "choice" && ftAns.probabilities && typeof ftAns.probabilities === "object") {
        for (const spec of WUXING_PHYS_ELEMENT_SPECS) {
          const rawP = Number(ftAns.probabilities[spec.key]);
          const p = Number.isFinite(rawP) ? Math.max(0, Math.min(1, rawP)) : 0;
          physShareByKey[spec.key] = Math.round(p * 1000) / 1000;
          physRanked.push({ key: spec.key, probability: Math.round(p * 1000) / 1000 });
        }
        physRanked.sort((a, b) => b.probability - a.probability);
      }

      const physElements = {};
      let validPhysCount = 0;
      for (const spec of WUXING_PHYS_ELEMENT_SPECS) {
        const ans = answers[`phys_elem_${spec.key}`];
        if (!ans || ans.type !== "score") continue;
        const rawScore = Number(ans.score);
        if (!Number.isFinite(rawScore)) continue;
        const score = Math.max(0, Math.min(4, rawScore));
        const { probs, topProb } = normalizeScoreProbabilities(ans.probabilities);
        const rawConf = Number(ans.confidence);
        const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : topProb;
        physElements[spec.key] = {
          score: Math.round(score * 100) / 100,
          score100: Math.round((score / 4) * 100),
          share: physShareByKey[spec.key] ?? 0,
          confidence: Math.round(confidence * 1000) / 1000,
          topProbability: Math.round(topProb * 1000) / 1000,
          probabilities: probs
        };
        validPhysCount++;
      }

      const santeiKeys = ["upper", "middle", "lower", "balanced"];
      const stAns = answers.phys_santei;
      let santei = {
        key: "balanced",
        probability: 0.25,
        confidence: 0.5,
        probabilities: { upper: 0.25, middle: 0.25, lower: 0.25, balanced: 0.25 }
      };
      if (stAns && stAns.type === "choice") {
        const stProbs = {};
        for (const k of santeiKeys) {
          const rawP = Number(stAns.probabilities && stAns.probabilities[k]);
          stProbs[k] = Number.isFinite(rawP) ? Math.round(Math.max(0, Math.min(1, rawP)) * 1000) / 1000 : 0;
        }
        const stRanked = santeiKeys
          .map((k) => ({ key: k, probability: stProbs[k] }))
          .sort((a, b) => b.probability - a.probability);
        const stKey = santeiKeys.includes(stAns.choice)
          ? stAns.choice
          : (stRanked[0] ? stRanked[0].key : "balanced");
        const stProb = stProbs[stKey] ?? (stRanked[0] ? stRanked[0].probability : 0);
        const stRawConf = Number(stAns.confidence);
        santei = {
          key: stKey,
          probability: stProb,
          confidence: Math.round((Number.isFinite(stRawConf) ? Math.max(0, Math.min(1, stRawConf)) : stProb) * 1000) / 1000,
          probabilities: stProbs
        };
      }

      const physFeatures = {};
      for (const spec of WUXING_PHYS_CUE_SPECS) {
        const ans = answers[spec.key];
        if (!ans || ans.type !== "noul") continue;
        const rawNoul = Number(ans.noul);
        if (!Number.isFinite(rawNoul)) continue;
        const prob = Math.max(0, Math.min(1, rawNoul));
        const rawConf = Number(ans.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : Math.max(prob, 1 - prob);
        physFeatures[spec.key] = {
          probability: Math.round(prob * 1000) / 1000,
          confidence: Math.round(conf * 1000) / 1000
        };
      }

      // Face-area fashion (outer appearance) answers — defensive parsing
      const fVisAns = answers.fashion_visible;
      let fashionVisible = { visible: true, probability: 0.5, confidence: 0.5 };
      if (fVisAns && fVisAns.type === "noul" && Number.isFinite(Number(fVisAns.noul))) {
        const prob = Math.max(0, Math.min(1, Number(fVisAns.noul)));
        const rawConf = Number(fVisAns.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : Math.max(prob, 1 - prob);
        fashionVisible = {
          visible: prob >= 0.35,
          probability: Math.round(prob * 1000) / 1000,
          confidence: Math.round(conf * 1000) / 1000
        };
      }

      const fElemChoiceAns = answers.fashion_element;
      const fashionShareByKey = {};
      const fashionRanked = [];
      if (fElemChoiceAns && fElemChoiceAns.type === "choice" && fElemChoiceAns.probabilities && typeof fElemChoiceAns.probabilities === "object") {
        for (const spec of WUXING_FASHION_ELEMENT_SPECS) {
          const rawP = Number(fElemChoiceAns.probabilities[spec.key]);
          const p = Number.isFinite(rawP) ? Math.max(0, Math.min(1, rawP)) : 0;
          fashionShareByKey[spec.key] = Math.round(p * 1000) / 1000;
          fashionRanked.push({ key: spec.key, probability: Math.round(p * 1000) / 1000 });
        }
        fashionRanked.sort((a, b) => b.probability - a.probability);
      }

      const fashionElements = {};
      let validFashionCount = 0;
      for (const spec of WUXING_FASHION_ELEMENT_SPECS) {
        const ans = answers[`fashion_elem_${spec.key}`];
        if (!ans || ans.type !== "score") continue;
        const rawScore = Number(ans.score);
        if (!Number.isFinite(rawScore)) continue;
        const score = Math.max(0, Math.min(4, rawScore));
        const { probs, topProb } = normalizeScoreProbabilities(ans.probabilities);
        const rawConf = Number(ans.confidence);
        const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : topProb;
        fashionElements[spec.key] = {
          score: Math.round(score * 100) / 100,
          score100: Math.round((score / 4) * 100),
          share: fashionShareByKey[spec.key] ?? 0,
          confidence: Math.round(confidence * 1000) / 1000,
          topProbability: Math.round(topProb * 1000) / 1000,
          probabilities: probs
        };
        validFashionCount++;
      }

      const fStyleKeys = ["clean", "casual", "warm", "chic", "expressive"];
      const fStyleAns = answers.fashion_style;
      let fashionStyle = { key: "casual", probability: 0.2, confidence: 0.5 };
      if (fStyleAns && fStyleAns.type === "choice") {
        const fsRanked = fStyleKeys
          .map((k) => {
            const rawP = Number(fStyleAns.probabilities && fStyleAns.probabilities[k]);
            return { key: k, probability: Number.isFinite(rawP) ? Math.round(Math.max(0, Math.min(1, rawP)) * 1000) / 1000 : 0 };
          })
          .sort((a, b) => b.probability - a.probability);
        const fsKey = fStyleKeys.includes(fStyleAns.choice)
          ? fStyleAns.choice
          : (fsRanked[0] ? fsRanked[0].key : "casual");
        const fsFound = fsRanked.find((x) => x.key === fsKey);
        const fsProb = fsFound ? fsFound.probability : 0;
        const fsRawConf = Number(fStyleAns.confidence);
        fashionStyle = {
          key: fsKey,
          probability: fsProb,
          confidence: Math.round((Number.isFinite(fsRawConf) ? Math.max(0, Math.min(1, fsRawConf)) : fsProb) * 1000) / 1000
        };
      }

      const fHarmAns = answers.fashion_harmony;
      let fashionHarmony = { score: 1.5, score100: 50, confidence: 0.5 };
      if (fHarmAns && fHarmAns.type === "score" && Number.isFinite(Number(fHarmAns.score))) {
        const hScore = Math.max(0, Math.min(3, Number(fHarmAns.score)));
        const { topProb } = normalizeScoreProbabilities(fHarmAns.probabilities);
        const rawConf = Number(fHarmAns.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : topProb;
        fashionHarmony = {
          score: Math.round(hScore * 100) / 100,
          score100: Math.round((hScore / 3) * 100),
          confidence: Math.round(conf * 1000) / 1000
        };
      }

      const fashionCues = {};
      for (const spec of WUXING_FASHION_CUE_SPECS) {
        const ans = answers[spec.key];
        if (!ans || ans.type !== "noul") continue;
        const rawNoul = Number(ans.noul);
        if (!Number.isFinite(rawNoul)) continue;
        const prob = Math.max(0, Math.min(1, rawNoul));
        const rawConf = Number(ans.confidence);
        const conf = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : Math.max(prob, 1 - prob);
        fashionCues[spec.key] = {
          probability: Math.round(prob * 1000) / 1000,
          confidence: Math.round(conf * 1000) / 1000
        };
      }

      const hasFashion = fashionVisible.visible && validFashionCount === 5;
      let fashionResult = null;
      if (hasFashion) {
        if (!fashionRanked.length) {
          for (const spec of WUXING_FASHION_ELEMENT_SPECS) {
            fashionRanked.push({ key: spec.key, probability: Math.round((fashionElements[spec.key].score100 / 100) * 1000) / 1000 });
          }
          fashionRanked.sort((a, b) => b.probability - a.probability);
        }
        const fDomKey = (fashionRanked[0] && fashionRanked[0].key) || (fElemChoiceAns?.choice && fashionElements[fElemChoiceAns.choice] ? fElemChoiceAns.choice : "earth");
        const fDomProb = fashionRanked[0] ? fashionRanked[0].probability : 0;
        const fRawConf = Number(fElemChoiceAns?.confidence);
        fashionResult = {
          visible: true,
          visibility: fashionVisible,
          dominant: {
            key: fDomKey,
            probability: fDomProb,
            confidence: Math.round((Number.isFinite(fRawConf) ? Math.max(0, Math.min(1, fRawConf)) : fDomProb) * 1000) / 1000,
            ranked: fashionRanked
          },
          style: fashionStyle,
          harmony: fashionHarmony,
          elements: fashionElements,
          cues: fashionCues
        };
      } else {
        fashionResult = {
          visible: false,
          visibility: fashionVisible,
          cues: fashionCues
        };
      }

      // Combined scoring:
      // - Expression (50%) + Physiognomy (30%) + Fashion (20%) when both are available
      // - Expression (60%) + Physiognomy (40%) when fashion is not visible
      if (validPhysCount === 5) {
        if (!physRanked.length) {
          for (const spec of WUXING_PHYS_ELEMENT_SPECS) {
            physRanked.push({ key: spec.key, probability: Math.round((physElements[spec.key].score100 / 100) * 1000) / 1000 });
          }
          physRanked.sort((a, b) => b.probability - a.probability);
        }
        const faceTypeKey = (physRanked[0] && physRanked[0].key) || (ftAns?.choice && physElements[ftAns.choice] ? ftAns.choice : "earth");
        const faceTypeProb = physRanked[0] ? physRanked[0].probability : 0;
        const ftRawConf = Number(ftAns?.confidence);
        const faceType = {
          key: faceTypeKey,
          probability: faceTypeProb,
          confidence: Math.round((Number.isFinite(ftRawConf) ? Math.max(0, Math.min(1, ftRawConf)) : faceTypeProb) * 1000) / 1000,
          ranked: physRanked
        };

        const EXPR_W = hasFashion ? 0.5 : 0.6;
        const PHYS_W = hasFashion ? 0.3 : 0.4;
        const FASH_W = hasFashion ? 0.2 : 0;
        const elements = {};
        const combinedRanked = [];
        for (const spec of WUXING_ELEMENT_SPECS) {
          const k = spec.key;
          const expr = expressionElements[k];
          const phys = physElements[k];
          const fash = hasFashion ? fashionElements[k] : null;
          const score = Math.round((expr.score * EXPR_W + phys.score * PHYS_W + (fash ? fash.score * FASH_W : 0)) * 100) / 100;
          const score100 = Math.round((score / 4) * 100);
          const share = Math.round(((expr.share || 0) * EXPR_W + (phys.share || 0) * PHYS_W + (fash ? (fash.share || 0) * FASH_W : 0)) * 1000) / 1000;
          const confidence = Math.round((expr.confidence * EXPR_W + phys.confidence * PHYS_W + (fash ? fash.confidence * FASH_W : 0)) * 1000) / 1000;
          const composite = share * 0.55 + (score100 / 100) * 0.45;
          const elObj = {
            score,
            score100,
            share,
            confidence,
            expressionScore100: expr.score100,
            physiognomyScore100: phys.score100
          };
          if (fash) elObj.fashionScore100 = fash.score100;
          elements[k] = elObj;
          combinedRanked.push({ key: k, probability: share, score100, composite });
        }
        combinedRanked.sort((a, b) => (b.composite - a.composite) || (b.score100 - a.score100));
        const topComb = combinedRanked[0] || { key: exprDomKey, probability: exprDomProb };
        const dominant = {
          key: topComb.key,
          probability: topComb.probability,
          confidence: elements[topComb.key] ? elements[topComb.key].confidence : expressionDominant.confidence,
          ranked: combinedRanked.map(({ key, probability }) => ({ key, probability }))
        };

        return {
          ok: true,
          model,
          fallbackUsed: idx > 0,
          attempts,
          diagnosisMode: hasFashion ? "combined_full" : "combined",
          weights: hasFashion
            ? { expression: EXPR_W, physiognomy: PHYS_W, fashion: FASH_W }
            : { expression: EXPR_W, physiognomy: PHYS_W },
          faceVisible,
          dominant,
          elements,
          excess,
          cues,
          expression: {
            dominant: expressionDominant,
            elements: expressionElements
          },
          physiognomy: {
            faceType,
            santei,
            elements: physElements,
            features: physFeatures
          },
          fashion: fashionResult
        };
      }

      return {
        ok: true,
        model,
        fallbackUsed: idx > 0,
        attempts,
        diagnosisMode: "expression_only",
        faceVisible,
        dominant: expressionDominant,
        elements: expressionElements,
        excess,
        cues,
        expression: {
          dominant: expressionDominant,
          elements: expressionElements
        },
        physiognomy: null,
        fashion: fashionResult
      };
    } catch (err) {
      attempts.push(err?.name === "AbortError" ? `${model}:timeout` : `${model}:error`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    reason: attempts.length ? attempts.join(" -> ") : "decision_failed",
    attempts
  };
}

async function handleWuxingFaceAnalyze(request, env) {
  const startedAt = Date.now();
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }

  const rawImg = (body?.image && typeof body.image === "object") ? body.image : body;
  let mimeType = String(rawImg?.mimeType || rawImg?.mime_type || "image/jpeg").trim().toLowerCase();
  let data = String(rawImg?.data || "").replace(/\s+/g, "");
  const m = data.match(/^data:([^;]+);base64,(.+)$/i);
  if (m) {
    mimeType = (m[1] || mimeType).toLowerCase();
    data = m[2].replace(/\s+/g, "");
  }
  if (mimeType === "image/jpg") mimeType = "image/jpeg";

  if (!data) {
    return jsonResponse({ ok: false, error: "empty_image" }, 400);
  }
  if (data.length > 3000000) {
    return jsonResponse({ ok: false, error: "image_too_large" }, 413);
  }
  if (!DECISION_ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return jsonResponse({ ok: false, error: "unsupported_mime" }, 400);
  }

  const res = await analyzeWuxingFaceWithGeminiDecision({ data, mimeType }, env);
  if (!res.ok) {
    return jsonResponse({
      ok: false,
      error: res.reason || "decision_failed",
      attempts: res.attempts || []
    }, 502);
  }

  return jsonResponse({
    ok: true,
    analyzedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    ...res
  }, 200);
}

const WUXING_PHOTO_MAX_BYTES = 3 * 1024 * 1024;
const WUXING_PHOTO_DELETE_MAX = 50;

function isOwnedWuxingPhotoKey(key, userId) {
  if (typeof key !== "string" || typeof userId !== "string") return false;
  if (!key || key.length > 256 || key.includes("..")) return false;
  if (!key.startsWith(`wuxing/${userId}/`)) return false;
  return /^wuxing\/[0-9a-f-]{20,}\/[a-zA-Z0-9._-]+$/i.test(key);
}

async function handleWuxingPhotoUpload(request, env) {
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }

  let mimeType = String(body?.mimeType || "image/jpeg").trim().toLowerCase();
  let b64 = String(body?.data || "");
  if (!b64) {
    return jsonResponse({ ok: false, error: "empty" }, 400);
  }

  const m = b64.match(/^data:([^;]+);base64,(.+)$/i);
  if (m) {
    mimeType = (m[1] || mimeType).trim().toLowerCase();
    b64 = m[2];
  }
  if (mimeType === "image/jpg") mimeType = "image/jpeg";
  if (!DECISION_ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return jsonResponse({ ok: false, error: "unsupported_mime" }, 400);
  }

  b64 = String(b64 || "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!b64) {
    return jsonResponse({ ok: false, error: "empty" }, 400);
  }

  let bytes;
  try {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_base64" }, 400);
  }

  if (!bytes.byteLength) {
    return jsonResponse({ ok: false, error: "empty" }, 400);
  }
  if (bytes.byteLength > WUXING_PHOTO_MAX_BYTES) {
    return jsonResponse({ ok: false, error: "too_large" }, 413);
  }

  const ext = EXT_BY_MIME[mimeType] || "jpg";
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 8);
  const key = `wuxing/${user.id}/${ymd}-${Date.now()}-${rand}.${ext}`;

  await env.MEDIA_BUCKET.put(key, bytes, {
    httpMetadata: {
      contentType: mimeType,
      cacheControl: "private, max-age=31536000, immutable"
    }
  });

  return jsonResponse({
    ok: true,
    photoKey: key,
    size: bytes.byteLength,
    mimeType
  }, 200);
}

async function handleWuxingPhotoGet(request, url, env) {
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }

  let key = "";
  try {
    key = decodeURIComponent(url.pathname.slice("/wuxing/photo/".length));
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_key" }, 400);
  }

  if (!isOwnedWuxingPhotoKey(key, user.id)) {
    return jsonResponse({ ok: false, error: "forbidden" }, 403);
  }

  const obj = await env.MEDIA_BUCKET.get(key);
  if (!obj) {
    return jsonResponse({ ok: false, error: "not_found" }, 404);
  }

  const headers = {
    ...CORS_HEADERS,
    "Content-Type": obj.httpMetadata?.contentType || "image/jpeg",
    "Cache-Control": "private, max-age=86400"
  };
  if (obj.httpEtag) headers["ETag"] = obj.httpEtag;
  if (typeof obj.size === "number") headers["Content-Length"] = String(obj.size);

  return new Response(obj.body, {
    status: 200,
    headers
  });
}

async function handleWuxingPhotoDelete(request, env) {
  const user = await verifySupabaseUser(request);
  if (!user) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: "bad_json" }, 400);
  }

  const rawList = Array.isArray(body?.keys)
    ? body.keys
    : (typeof body?.key === "string" ? [body.key] : []);
  const uniqueKeys = Array.from(
    new Set(rawList.map((k) => String(k || "").trim()).filter(Boolean))
  ).slice(0, WUXING_PHOTO_DELETE_MAX);
  const validKeys = uniqueKeys.filter((k) => isOwnedWuxingPhotoKey(k, user.id));

  if (validKeys.length > 0) {
    await env.MEDIA_BUCKET.delete(validKeys);
  }

  return jsonResponse({
    ok: true,
    deletedCount: validKeys.length
  }, 200);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/img/")) {
      let key = "";
      try {
        key = decodeURIComponent(url.pathname.slice(5));
      } catch (_) {
        return jsonResponse({ error: "bad_key" }, 400);
      }
      if (!key || key.includes("..") || key.startsWith("wuxing/") || key.includes("/wuxing/")) {
        return jsonResponse({ error: "not_found" }, 404);
      }

      const obj = request.method === "HEAD"
        ? await env.MEDIA_BUCKET.head(key)
        : await env.MEDIA_BUCKET.get(key);

      if (!obj) {
        if (url.pathname === "/mcp" || url.pathname.startsWith("/oauth/") || url.pathname.startsWith("/.well-known/")) {
      const mcpRes = await handleMcpRoutes(request, url, env, {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        CORS_HEADERS,
        jsonResponse,
        extractAssistantAuth,
        callSupabaseAssistantRpc,
        parseWithGemini,
        parseWithRules,
        normalizeParsedActions,
        getJstNowParts
      });
      if (mcpRes) return mcpRes;
    }

    return jsonResponse({ error: "not_found" }, 404);
      }

      const headers = {
        ...CORS_HEADERS,
        "Content-Type": obj.httpMetadata?.contentType || "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable"
      };
      if (obj.httpEtag) headers["ETag"] = obj.httpEtag;
      if (typeof obj.size === "number") headers["Content-Length"] = String(obj.size);

      return new Response(request.method === "HEAD" ? null : obj.body, {
        status: 200,
        headers
      });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return jsonResponse({ ok: true, service: "dump-media" });
    }

    if (request.method === "GET" && url.pathname === "/fetch-image") {
      return fetchAllowedProductImage(url.searchParams.get("url") || "");
    }

    if ((request.method === "GET" || request.method === "POST") && url.pathname === "/sleep") {
      return handleSleepWebhook(request, url);
    }

    if (request.method === "GET" && url.pathname === "/assistant/status") {
      return handleAssistantStatus(request, url, env);
    }

    if (request.method === "GET" && url.pathname === "/assistant/context") {
      return handleAssistantContext(request, url);
    }

    if (request.method === "POST" && url.pathname === "/assistant/parse") {
      return handleAssistantParse(request, url, env);
    }

    if (request.method === "POST" && url.pathname === "/assistant/commit") {
      return handleAssistantCommit(request, url);
    }

    if (request.method === "POST" && url.pathname === "/i18n/translate") {
      return handleI18nTranslate(request, env);
    }

    if (request.method === "POST" && url.pathname === "/cleanup/suggest") {
      return handleCleanupSuggest(request, env);
    }

    if (request.method === "POST" && url.pathname === "/dump/classify-lane") {
      return handleDumpClassifyLane(request, env);
    }

    if (request.method === "POST" && url.pathname === "/dump/classify-batch") {
      return handleDumpClassifyBatch(request, env);
    }

    if (request.method === "POST" && url.pathname === "/nutrition/evaluate") {
      return handleNutritionEvaluate(request, env);
    }

    if (request.method === "POST" && url.pathname === "/meal/classify-kind") {
      return handleMealClassifyKind(request, env);
    }

    if (request.method === "POST" && url.pathname === "/wuxing/face-analyze") {
      return handleWuxingFaceAnalyze(request, env);
    }

    if (request.method === "POST" && url.pathname === "/wuxing/photo") {
      return handleWuxingPhotoUpload(request, env);
    }

    if (request.method === "GET" && url.pathname.startsWith("/wuxing/photo/")) {
      return handleWuxingPhotoGet(request, url, env);
    }

    if (request.method === "DELETE" && url.pathname === "/wuxing/photo") {
      return handleWuxingPhotoDelete(request, env);
    }

    if (request.method === "POST" && (url.pathname === "/upload" || url.pathname === "/")) {
      const user = await verifySupabaseUser(request);
      if (!user) {
        return jsonResponse({ success: false, error: "unauthorized" }, 401);
      }

      let body;
      try {
        body = await request.json();
      } catch (_) {
        return jsonResponse({ success: false, error: "bad_json" }, 400);
      }

      const raw = String(body?.data || body?.dataUrl || "");
      if (!raw) {
        return jsonResponse({ success: false, error: "empty" }, 400);
      }

      let mime = String(body?.mimeType || "image/jpeg").toLowerCase();
      let b64 = raw;
      const m = raw.match(/^data:([^;]+);base64,(.+)$/i);
      if (m) {
        mime = (m[1] || mime).toLowerCase();
        b64 = m[2];
      }
      b64 = String(b64 || "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
      if (!b64) {
        return jsonResponse({ success: false, error: "empty" }, 400);
      }

      let bytes;
      try {
        const bin = atob(b64);
        bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
      } catch (_) {
        return jsonResponse({ success: false, error: "bad_base64" }, 400);
      }

      if (!bytes.byteLength) {
        return jsonResponse({ success: false, error: "empty" }, 400);
      }
      if (bytes.byteLength > 10 * 1024 * 1024) {
        return jsonResponse({ success: false, error: "too_large" }, 413);
      }

      const ext = EXT_BY_MIME[mime] || "jpg";
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const rand = Math.random().toString(36).slice(2, 8);
      const key = `u/${user.id}/${ymd}-${Date.now()}-${rand}.${ext}`;

      await env.MEDIA_BUCKET.put(key, bytes, {
        httpMetadata: {
          contentType: mime,
          cacheControl: "public, max-age=31536000, immutable"
        }
      });

      const publicUrl = `${url.origin}/img/${key}`;
      return jsonResponse({
        success: true,
        id: key,
        url: publicUrl,
        viewUrl: publicUrl,
        thumb: publicUrl,
        storage: "r2"
      });
    }

    if (url.pathname === "/mcp" || url.pathname.startsWith("/oauth/") || url.pathname.startsWith("/.well-known/")) {
      const mcpRes = await handleMcpRoutes(request, url, env, {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        CORS_HEADERS,
        jsonResponse,
        extractAssistantAuth,
        callSupabaseAssistantRpc,
        parseWithGemini,
        parseWithRules,
        normalizeParsedActions,
        getJstNowParts
      });
      if (mcpRes) return mcpRes;
    }

    return jsonResponse({ error: "not_found" }, 404);
  }
};
