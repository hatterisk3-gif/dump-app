// ============================================================
// DUMP Remote MCP Server (Streamable HTTP) + OAuth 2.1 (PKCE)
// ============================================================

const MCP_SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const OAUTH_SCOPES = ["dump:read", "dump:write"];

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function sha256Bytes(str) {
  const data = new TextEncoder().encode(String(str || ""));
  const buf = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(buf);
}

async function sha256Hex(str) {
  const bytes = await sha256Bytes(str);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function pkceS256Challenge(verifier) {
  const bytes = await sha256Bytes(verifier);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function isAllowedRedirectUri(uri) {
  const s = String(uri || "").trim();
  return /^https:\/\/[a-zA-Z0-9._-]+(:\d+)?(\/.*)?$/.test(s)
    || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/.test(s);
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY"
    }
  });
}

function oauthErrorJson(error, description, status = 400, extraHeaders = {}) {
  return new Response(JSON.stringify({ error, error_description: description }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

async function callSupabaseAnonRpc(rpcName, body, deps) {
  const res = await fetch(`${deps.SUPABASE_URL}/rest/v1/rpc/${rpcName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": deps.SUPABASE_ANON_KEY,
      "Authorization": `Bearer ${deps.SUPABASE_ANON_KEY}`
    },
    body: JSON.stringify(body || {})
  });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {
    return { ok: false, status: 502, data: { ok: false, error: "upstream_bad_json" } };
  }
  if (!res.ok && (!data || typeof data.ok !== "boolean")) {
    return { ok: false, status: res.status || 502, data: { ok: false, error: data?.message || "upstream_failed" } };
  }
  return { ok: Boolean(data && data.ok === true), status: data?.status || (res.ok ? 200 : 400), data };
}

function buildAuthorizeHtml(params, errorMsg = "") {
  const {
    clientId,
    redirectUri,
    state,
    codeChallenge,
    codeChallengeMethod,
    scope,
    resource
  } = params;

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DUMP アカウント連携 (OAuth 2.1)</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; padding: 20px;
      display: flex; align-items: center; justify-content: center;
      background: #0b0e14; color: #eef2f7;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      width: 100%; max-width: 440px; padding: 24px;
      background: #111621; border: 1px solid #2a3346; border-radius: 20px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    }
    h1 { margin: 0 0 6px; font-size: 18px; color: #e0f2fe; }
    .sub { margin: 0 0 16px; font-size: 12px; color: #9aa7bc; line-height: 1.5; }
    .err {
      margin-bottom: 14px; padding: 10px 12px; border-radius: 10px;
      background: rgba(244,63,94,0.14); border: 1px solid rgba(244,63,94,0.45);
      color: #fda4af; font-size: 12px; font-weight: 700;
    }
    .box {
      padding: 12px; border-radius: 12px; background: #0c1019;
      border: 1px solid #243047; margin-bottom: 14px;
    }
    .tabs { display: flex; gap: 6px; margin-bottom: 12px; }
    .tab-btn {
      flex: 1; height: 34px; border-radius: 8px; border: 1px solid #2a3346;
      background: #0c1019; color: #9aa7bc; font-size: 12px; font-weight: 700; cursor: pointer;
    }
    .tab-btn.active { background: #1e293b; color: #38bdf8; border-color: #38bdf8; }
    label { display: block; font-size: 11px; font-weight: 700; color: #cbd5e1; margin-bottom: 6px; }
    input[type="email"], input[type="password"], input[type="text"] {
      width: 100%; height: 40px; padding: 0 12px; margin-bottom: 10px;
      border-radius: 10px; border: 1px solid #334155; background: #070a11;
      color: #f8fafc; font-size: 13px;
    }
    .hint { font-size: 11px; color: #94a3b8; line-height: 1.45; margin: 0 0 6px; }
    .actions { display: flex; gap: 10px; margin-top: 14px; }
    .btn {
      flex: 1; height: 42px; border-radius: 11px; border: none;
      font-size: 13px; font-weight: 800; cursor: pointer;
    }
    .btn-cancel { background: #1e293b; color: #cbd5e1; }
    .btn-approve { background: linear-gradient(90deg, #10b981, #0ea5e9); color: #05131a; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🔗 DUMP アプリ連携を許可</h1>
    <p class="sub">外部アシスタント（Gemini / MCP クライアント）から DUMP への記録・参照アクセスを許可します。</p>
    ${errorMsg ? `<div class="err">${escapeHtml(errorMsg)}</div>` : ""}
    <div class="box">
      <div class="hint">要求スコープ: <strong>${escapeHtml(scope || "dump:read dump:write")}</strong></div>
      <div class="hint">クライアント: <code>${escapeHtml(clientId)}</code></div>
    </div>
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}">
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}">
      <input type="hidden" name="state" value="${escapeHtml(state)}">
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}">
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}">
      <input type="hidden" name="scope" value="${escapeHtml(scope)}">
      <input type="hidden" name="resource" value="${escapeHtml(resource)}">
      <input type="hidden" id="auth_mode_input" name="auth_mode" value="token">

      <div class="tabs">
        <button type="button" class="tab-btn active" id="tab-token" onclick="setMode('token')">🔗 連携トークン</button>
        <button type="button" class="tab-btn" id="tab-password" onclick="setMode('password')">📧 メール/PW</button>
      </div>

      <div id="panel-token">
        <label for="webhook_token">DUMP 連携トークン（Googleログイン利用の方はこちら）</label>
        <input type="text" id="webhook_token" name="webhook_token" placeholder="設定タブ・睡眠設定の連携トークンを貼り付け" autocomplete="off">
        <p class="hint">DUMPアプリ「ヘルスケア ＞ 睡眠 ＞ 設定」の連携トークンを貼り付けてください。</p>
      </div>

      <div id="panel-password" class="hidden">
        <label for="email">メールアドレス</label>
        <input type="email" id="email" name="email" placeholder="you@example.com" autocomplete="email">
        <label for="password">パスワード</label>
        <input type="password" id="password" name="password" placeholder="••••••••" autocomplete="current-password">
      </div>

      <div class="actions">
        <button type="submit" name="decision" value="deny" class="btn btn-cancel">キャンセル</button>
        <button type="submit" name="decision" value="approve" class="btn btn-approve">許可して連携する</button>
      </div>
    </form>
  </div>
  <script>
    function setMode(mode) {
      document.getElementById('auth_mode_input').value = mode;
      document.getElementById('panel-token').classList.toggle('hidden', mode !== 'token');
      document.getElementById('panel-password').classList.toggle('hidden', mode !== 'password');
      document.getElementById('tab-token').classList.toggle('active', mode === 'token');
      document.getElementById('tab-password').classList.toggle('active', mode === 'password');
    }
  </script>
</body>
</html>`;
}

function getMcpToolsDefinition() {
  return [
    {
      name: "get_dump_context",
      title: "DUMP コンテキスト取得",
      description: "登録済みのサプリメントマスタ、最近の食事・飲料項目、チェックリスト一覧、筋トレ種目一覧を取得します。記録前に正確な名称やIDを確認したいときに使います。",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    {
      name: "record_supplement",
      title: "サプリ摂取記録",
      description: "サプリメントやプロテインなどの摂取を記録します。登録済みマスタに一致すれば自動紐付けし、在庫があれば自動減算します。",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "サプリメント名（例: ビタミンC, ホエイプロテイン）" },
          suppleId: { type: "string", description: "既知のサプリマスタID（任意）" },
          qty: { type: "integer", minimum: 1, maximum: 99, default: 1, description: "摂取数（粒・杯など）" },
          date: { type: "string", description: "日付 YYYY-MM-DD（省略時は今日のJST）" },
          time: { type: "string", description: "時刻 HH:MM（省略時は現在のJST）" },
          timing: { type: "string", enum: ["朝", "昼", "夕", "就寝前", "随時"], description: "摂取タイミング" },
          note: { type: "string", description: "メモ（任意）" }
        },
        required: ["name"]
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    {
      name: "record_meal",
      title: "食事・飲料・デザート記録",
      description: "食事・飲み物・デザートを記録します。foodItems / drinkItems / dessertItems を分けて渡せます。時間帯区分は不要です。",
      inputSchema: {
        type: "object",
        properties: {
          foodItems: { type: "array", items: { type: "string" }, description: "食べたもののリスト" },
          drinkItems: { type: "array", items: { type: "string" }, description: "飲んだもののリスト" },
          dessertItems: { type: "array", items: { type: "string" }, description: "デザートのリスト" },
          date: { type: "string", description: "日付 YYYY-MM-DD（省略時は今日）" },
          time: { type: "string", description: "時刻 HH:MM（省略時は現在時刻）" },
          note: { type: "string", description: "メモ（任意）" }
        }
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    {
      name: "add_dump_memo",
      title: "DUMPメモ・TODO・ログ保存",
      description: "INBOX・やることリスト(todo)・ログ(log)にテキストを保存します。",
      inputSchema: {
        type: "object",
        properties: {
          content: { type: "string", description: "保存する本文" },
          lane: { type: "string", enum: ["inbox", "todo", "log"], default: "inbox", description: "保存先レーン" }
        },
        required: ["content"]
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    {
      name: "update_checklist",
      title: "チェックリスト追加・チェック",
      description: "指定したチェックリスト（買い物リストなど）に項目を追加、または完了チェックを付けます。",
      inputSchema: {
        type: "object",
        properties: {
          items: { type: "array", items: { type: "string" }, description: "追加またはチェックする項目名リスト" },
          op: { type: "string", enum: ["add", "check"], default: "add", description: "add=追加, check=完了チェック" },
          listId: { type: "string", description: "リストID（任意）" },
          listTitle: { type: "string", description: "リスト名（例: いつもの買い物リスト）" }
        },
        required: ["items"]
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    {
      name: "record_workout",
      title: "筋トレ記録",
      description: "筋トレ・運動のセット・回数・重量を記録します。",
      inputSchema: {
        type: "object",
        properties: {
          exerciseName: { type: "string", description: "種目名（例: 腕立て伏せ, スクワット）" },
          exerciseId: { type: "string", description: "種目ID（任意）" },
          reps: { type: "integer", minimum: 1, maximum: 9999, default: 10, description: "回数または秒・分・m" },
          unit: { type: "string", enum: ["回", "秒", "分", "m"], default: "回", description: "単位" },
          sets: { type: "integer", minimum: 1, maximum: 99, default: 1, description: "セット数" },
          weight: { type: "number", description: "重量(kg、任意)" },
          category: { type: "string", enum: ["胸", "背中", "脚", "腹・体幹", "肩・腕", "全身・有酸素", "その他"] },
          date: { type: "string", description: "日付 YYYY-MM-DD" },
          time: { type: "string", description: "時刻 HH:MM" },
          memo: { type: "string", description: "メモ" }
        },
        required: ["exerciseName"]
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    {
      name: "record_sleep",
      title: "睡眠記録",
      description: "就寝開始(start)・起床終了(end)・睡眠時間の直接記録(record)を行います。",
      inputSchema: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["start", "end", "record"], default: "record" },
          startAt: { type: "string", description: "開始日時 ISO8601（例: 2026-12-09T23:30:00+09:00）" },
          endAt: { type: "string", description: "終了日時 ISO8601（例: 2026-12-10T07:00:00+09:00）" },
          quality: { type: "integer", minimum: 1, maximum: 5, description: "睡眠の質 (1..5)" },
          memo: { type: "string", description: "メモ" }
        },
        required: ["mode"]
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    {
      name: "record_natural_language",
      title: "自然言語で一括記録",
      description: "複数の記録が含まれた自然な日本語文章（「プロテイン飲んだ、昼にパスタ、買い物リストに卵追加」など）を自動解析して DUMP に一括保存します。",
      inputSchema: {
        type: "object",
        properties: {
          text: { type: "string", description: "記録したい自然言語テキスト" },
          nowIso: { type: "string", description: "基準日時 ISO8601（任意）" }
        },
        required: ["text"]
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    }
  ];
}

function jsonRpcOk(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0", id: id ?? null, error: err };
}

async function executeMcpTool(name, args, auth, context, env, deps) {
  const a = (args && typeof args === "object") ? args : {};
  const commitSingle = async (actionObj) => {
    const res = await deps.callSupabaseAssistantRpc("assistant_commit_actions", { p_actions: [actionObj] }, auth);
    if (!res.ok) {
      return {
        isError: true,
        content: [{ type: "text", text: `保存エラー: ${res.data?.error || "commit_failed"}` }],
        structuredContent: res.data
      };
    }
    return {
      isError: false,
      content: [{ type: "text", text: `記録を保存しました (${res.data?.savedCount || 1}件)` }],
      structuredContent: res.data
    };
  };

  if (name === "get_dump_context") {
    return {
      isError: false,
      content: [{ type: "text", text: JSON.stringify(context, null, 2) }],
      structuredContent: context
    };
  }
  if (name === "record_supplement") {
    return commitSingle({ type: "supple", ...a });
  }
  if (name === "record_meal") {
    if (!Array.isArray(a.foodItems) && !Array.isArray(a.drinkItems) && !Array.isArray(a.dessertItems)) {
      return { isError: true, content: [{ type: "text", text: "foodItems / drinkItems / dessertItems のいずれかを1つ以上指定してください。" }] };
    }
    return commitSingle({ type: "meal", ...a });
  }
  if (name === "add_dump_memo") {
    return commitSingle({ type: "inbox", ...a });
  }
  if (name === "update_checklist") {
    return commitSingle({ type: "checklist", ...a });
  }
  if (name === "record_workout") {
    return commitSingle({ type: "workout", ...a });
  }
  if (name === "record_sleep") {
    return commitSingle({ type: "sleep", ...a });
  }
  if (name === "record_natural_language") {
    const text = String(a.text || "").trim();
    if (!text) {
      return { isError: true, content: [{ type: "text", text: "text が空です。" }] };
    }
    const jstNow = deps.getJstNowParts(a.nowIso);
    let engine = "rules";
    let rawActions = [];
    if (env?.GEMINI_API_KEY) {
      const gem = await deps.parseWithGemini(text, context, jstNow, env);
      if (gem.ok && Array.isArray(gem.actions) && gem.actions.length) {
        rawActions = gem.actions;
        engine = "gemini";
      }
    }
    if (engine !== "gemini") {
      rawActions = deps.parseWithRules(text, context, jstNow);
    }
    let actions = deps.normalizeParsedActions(rawActions, context, jstNow);
    if (!actions.length) {
      actions = deps.normalizeParsedActions([{ type: "inbox", lane: "inbox", content: text }], context, jstNow);
    }
    const res = await deps.callSupabaseAssistantRpc("assistant_commit_actions", { p_actions: actions }, auth);
    if (!res.ok) {
      return {
        isError: true,
        content: [{ type: "text", text: `一括保存エラー: ${res.data?.error || "commit_failed"}` }],
        structuredContent: res.data
      };
    }
    const summaries = actions.map((x) => x.summary).filter(Boolean).join(" / ");
    return {
      isError: false,
      content: [{ type: "text", text: `✓ ${res.data?.savedCount || actions.length}件をDUMPに保存しました: ${summaries}` }],
      structuredContent: { engine, actions, commitResult: res.data }
    };
  }

  return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}` }] };
}

export async function handleMcpRoutes(request, url, env, deps) {
  const path = url.pathname;
  const origin = url.origin;

  // 1. Google Connected Apps domain verification file
  if (request.method === "GET" && path === "/.well-known/google-connected-apps") {
    const token = String(env?.GOOGLE_CONNECTED_APPS_VERIFICATION || "").trim();
    if (!token) {
      return deps.jsonResponse({ ok: false, error: "verification_not_configured" }, 404);
    }
    return new Response(token, {
      status: 200,
      headers: {
        ...deps.CORS_HEADERS,
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=300"
      }
    });
  }

  // 2. RFC 9728 OAuth 2.0 Protected Resource Metadata
  if (request.method === "GET" && (path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource/mcp")) {
    return deps.jsonResponse({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      scopes_supported: OAUTH_SCOPES,
      bearer_methods_supported: ["header"]
    });
  }

  // 3. RFC 8414 OAuth 2.0 Authorization Server Metadata (+ OIDC alias)
  if (request.method === "GET" && (path === "/.well-known/oauth-authorization-server" || path === "/.well-known/openid-configuration")) {
    return deps.jsonResponse({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
      scopes_supported: OAUTH_SCOPES
    });
  }

  // 4. RFC 7591 Dynamic Client Registration
  if (request.method === "POST" && path === "/oauth/register") {
    let body;
    try {
      body = await request.json();
    } catch (_) {
      return oauthErrorJson("invalid_client_metadata", "Invalid JSON body", 400, deps.CORS_HEADERS);
    }
    const redirectUris = Array.isArray(body?.redirect_uris) ? body.redirect_uris : [];
    const clientName = String(body?.client_name || "MCP Client").trim();
    const res = await callSupabaseAnonRpc("mcp_oauth_register_client", {
      p_client_name: clientName,
      p_redirect_uris: redirectUris
    }, deps);
    if (!res.ok) {
      return oauthErrorJson("invalid_client_metadata", res.data?.error || "Registration failed", 400, deps.CORS_HEADERS);
    }
    return deps.jsonResponse({
      client_id: res.data.client_id,
      client_name: res.data.client_name,
      redirect_uris: res.data.redirect_uris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"]
    }, 201);
  }

  // 5. OAuth 2.1 Authorization Endpoint
  if (path === "/oauth/authorize" && request.method === "GET") {
    const q = url.searchParams;
    const responseType = q.get("response_type") || "";
    const clientId = q.get("client_id") || "";
    const redirectUri = q.get("redirect_uri") || "";
    const state = q.get("state") || "";
    const codeChallenge = q.get("code_challenge") || "";
    const codeChallengeMethod = (q.get("code_challenge_method") || "").toUpperCase();
    const scope = q.get("scope") || "dump:read dump:write";
    const resource = q.get("resource") || "";

    if (responseType !== "code") {
      return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, "unsupported_response_type: response_type=code のみ対応しています"), 400);
    }
    if (!clientId || !isAllowedRedirectUri(redirectUri)) {
      return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, "invalid_request: client_id または redirect_uri が不正です"), 400);
    }
    if (codeChallengeMethod !== "S256" || codeChallenge.length < 32) {
      return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, "invalid_request: PKCE (code_challenge_method=S256) が必須です"), 400);
    }

    return htmlResponse(buildAuthorizeHtml({
      clientId,
      redirectUri,
      state,
      codeChallenge,
      codeChallengeMethod,
      scope,
      resource
    }));
  }

  if (path === "/oauth/authorize" && request.method === "POST") {
    let form;
    try {
      form = await request.formData();
    } catch (_) {
      return oauthErrorJson("invalid_request", "Expected form data", 400);
    }
    const getField = (k) => String(form.get(k) || "").trim();
    const clientId = getField("client_id");
    const redirectUri = getField("redirect_uri");
    const state = getField("state");
    const codeChallenge = getField("code_challenge");
    const codeChallengeMethod = getField("code_challenge_method").toUpperCase();
    const scope = getField("scope") || "dump:read dump:write";
    const resource = getField("resource");
    const decision = getField("decision");
    const authMode = getField("auth_mode") || "token";

    if (!isAllowedRedirectUri(redirectUri)) {
      return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, "redirect_uri が不正です"), 400);
    }

    if (decision !== "approve") {
      const target = new URL(redirectUri);
      target.searchParams.set("error", "access_denied");
      if (state) target.searchParams.set("state", state);
      return Response.redirect(target.toString(), 302);
    }

    let userJwt = "";
    let webhookToken = "";

    if (authMode === "password") {
      const email = getField("email");
      const password = String(form.get("password") || "");
      if (!email || !password) {
        return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, "メールアドレスとパスワードを入力してください"), 400);
      }
      const loginRes = await fetch(`${deps.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": deps.SUPABASE_ANON_KEY
        },
        body: JSON.stringify({ email, password })
      });
      const loginData = await loginRes.json().catch(() => null);
      if (!loginRes.ok || !loginData?.access_token) {
        return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, "メールアドレスまたはパスワードが正しくありません"), 401);
      }
      userJwt = String(loginData.access_token);
    } else {
      webhookToken = getField("webhook_token");
      if (webhookToken.length < 32) {
        return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, "正しい DUMP 連携トークンを入力してください"), 400);
      }
    }

    const rpcRes = await fetch(`${deps.SUPABASE_URL}/rest/v1/rpc/mcp_oauth_create_code`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": deps.SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${userJwt || deps.SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({
        p_client_id: clientId,
        p_redirect_uri: redirectUri,
        p_code_challenge: codeChallenge,
        p_code_challenge_method: codeChallengeMethod,
        p_scope: scope,
        p_resource: resource,
        p_webhook_token: userJwt ? null : webhookToken
      })
    });
    const codeData = await rpcRes.json().catch(() => null);
    if (!rpcRes.ok || !codeData || !codeData.ok || !codeData.code) {
      const errMsg = codeData?.error === "invalid_credentials"
        ? "連携トークンが無効です。DUMPの設定を確認してください。"
        : `認可コード発行に失敗しました (${codeData?.error || rpcRes.status})`;
      return htmlResponse(buildAuthorizeHtml({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, resource }, errMsg), 401);
    }

    const target = new URL(redirectUri);
    target.searchParams.set("code", codeData.code);
    if (state) target.searchParams.set("state", state);
    return Response.redirect(target.toString(), 302);
  }

  // 6. OAuth 2.1 Token Endpoint
  if (request.method === "POST" && path === "/oauth/token") {
    let params = {};
    const ctype = String(request.headers.get("Content-Type") || "").toLowerCase();
    try {
      const raw = await request.text();
      if (ctype.includes("application/json")) {
        params = JSON.parse(raw || "{}");
      } else {
        const usp = new URLSearchParams(raw);
        usp.forEach((v, k) => { params[k] = v; });
      }
    } catch (_) {
      return oauthErrorJson("invalid_request", "Malformed token request body", 400, deps.CORS_HEADERS);
    }

    const grantType = String(params.grant_type || "").trim();
    const clientId = String(params.client_id || "").trim();

    if (grantType === "authorization_code") {
      const code = String(params.code || "").trim();
      const redirectUri = String(params.redirect_uri || "").trim();
      const codeVerifier = String(params.code_verifier || "").trim();
      if (!code || !clientId || !redirectUri || codeVerifier.length < 43) {
        return oauthErrorJson("invalid_request", "Missing code, client_id, redirect_uri, or valid code_verifier", 400, deps.CORS_HEADERS);
      }
      const codeHash = await sha256Hex(code);
      const computedChallenge = await pkceS256Challenge(codeVerifier);
      const res = await callSupabaseAnonRpc("mcp_oauth_exchange_code", {
        p_code_hash: codeHash,
        p_client_id: clientId,
        p_redirect_uri: redirectUri,
        p_computed_challenge: computedChallenge
      }, deps);
      if (!res.ok) {
        return oauthErrorJson(res.data?.error || "invalid_grant", "Authorization code is invalid, expired, or PKCE mismatch", 400, deps.CORS_HEADERS);
      }
      return new Response(JSON.stringify({
        access_token: res.data.access_token,
        refresh_token: res.data.refresh_token,
        token_type: "Bearer",
        expires_in: res.data.expires_in || 86400,
        scope: res.data.scope || "dump:read dump:write"
      }), {
        status: 200,
        headers: {
          ...deps.CORS_HEADERS,
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Pragma": "no-cache"
        }
      });
    }

    if (grantType === "refresh_token") {
      const refreshToken = String(params.refresh_token || "").trim();
      if (!refreshToken) {
        return oauthErrorJson("invalid_request", "Missing refresh_token", 400, deps.CORS_HEADERS);
      }
      const refreshHash = await sha256Hex(refreshToken);
      const res = await callSupabaseAnonRpc("mcp_oauth_refresh_token", {
        p_refresh_token_hash: refreshHash,
        p_client_id: clientId || null
      }, deps);
      if (!res.ok) {
        return oauthErrorJson(res.data?.error || "invalid_grant", "Refresh token is invalid or expired", 400, deps.CORS_HEADERS);
      }
      return new Response(JSON.stringify({
        access_token: res.data.access_token,
        refresh_token: res.data.refresh_token,
        token_type: "Bearer",
        expires_in: res.data.expires_in || 86400,
        scope: res.data.scope || "dump:read dump:write"
      }), {
        status: 200,
        headers: {
          ...deps.CORS_HEADERS,
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Pragma": "no-cache"
        }
      });
    }

    return oauthErrorJson("unsupported_grant_type", "Supported grants: authorization_code, refresh_token", 400, deps.CORS_HEADERS);
  }

  // 7. OAuth 2.1 Revocation Endpoint
  if (request.method === "POST" && path === "/oauth/revoke") {
    let token = "";
    try {
      const raw = await request.text();
      const ctype = String(request.headers.get("Content-Type") || "").toLowerCase();
      if (ctype.includes("application/json")) {
        token = String((JSON.parse(raw || "{}")).token || "").trim();
      } else {
        token = String(new URLSearchParams(raw).get("token") || "").trim();
      }
    } catch (_) { }
    if (token) {
      const hash = await sha256Hex(token);
      await callSupabaseAnonRpc("mcp_oauth_revoke_token", { p_token_hash: hash }, deps);
    }
    return deps.jsonResponse({ ok: true });
  }

  // 8. Streamable HTTP MCP Endpoint (/mcp)
  if (path === "/mcp") {
    if (request.method === "GET") {
      return new Response(null, { status: 405, headers: { ...deps.CORS_HEADERS, "Allow": "POST, DELETE, OPTIONS" } });
    }
    if (request.method === "DELETE") {
      return new Response(null, { status: 204, headers: deps.CORS_HEADERS });
    }
    if (request.method !== "POST") {
      return deps.jsonResponse({ error: "method_not_allowed" }, 405);
    }

    const wwwAuth = `Bearer realm="dump-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="dump:read dump:write"`;
    const auth = deps.extractAssistantAuth(request, url, null);
    if (!auth.jwt && !auth.webhookToken) {
      return new Response(JSON.stringify({ error: "unauthorized", error_description: "Missing Bearer token" }), {
        status: 401,
        headers: {
          ...deps.CORS_HEADERS,
          "Content-Type": "application/json; charset=utf-8",
          "WWW-Authenticate": wwwAuth
        }
      });
    }

    const ctxRes = await deps.callSupabaseAssistantRpc("assistant_get_context", {}, auth);
    if (!ctxRes.ok) {
      return new Response(JSON.stringify({ error: "invalid_token", error_description: ctxRes.data?.error || "Unauthorized" }), {
        status: 401,
        headers: {
          ...deps.CORS_HEADERS,
          "Content-Type": "application/json; charset=utf-8",
          "WWW-Authenticate": wwwAuth
        }
      });
    }
    const userContext = ctxRes.data.context || {};

    let rpcPayload;
    try {
      rpcPayload = await request.json();
    } catch (_) {
      return deps.jsonResponse(jsonRpcError(null, -32700, "Parse error"), 400);
    }

    const isBatch = Array.isArray(rpcPayload);
    const messages = isBatch ? rpcPayload : [rpcPayload];
    if (!messages.length) {
      return deps.jsonResponse(jsonRpcError(null, -32600, "Invalid Request"), 400);
    }

    const responses = [];
    for (const msg of messages) {
      if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
        responses.push(jsonRpcError(msg?.id ?? null, -32600, "Invalid Request"));
        continue;
      }
      const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined && msg.id !== null;
      const method = msg.method;

      if (method === "notifications/initialized" || method.startsWith("notifications/")) {
        if (hasId) responses.push(jsonRpcOk(msg.id, {}));
        continue;
      }
      if (!hasId) {
        continue;
      }

      if (method === "initialize") {
        const reqVer = String(msg.params?.protocolVersion || "");
        const negotiated = MCP_SUPPORTED_VERSIONS.includes(reqVer) ? reqVer : MCP_SUPPORTED_VERSIONS[0];
        responses.push(jsonRpcOk(msg.id, {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false }
          },
          serverInfo: {
            name: "dump-app-mcp",
            title: "DUMP 記録アシスタント",
            version: "1.0.0"
          },
          instructions: "ユーザーのサプリメント・食事・飲料・メモ/TODO・チェックリスト・筋トレ・睡眠を DUMP に記録します。自然な発話まとめて渡す場合は record_natural_language を、個別構造化呼び出しには各 record_* / add_* ツールを使用してください。"
        }));
      } else if (method === "ping") {
        responses.push(jsonRpcOk(msg.id, {}));
      } else if (method === "tools/list") {
        responses.push(jsonRpcOk(msg.id, { tools: getMcpToolsDefinition() }));
      } else if (method === "tools/call") {
        const toolName = String(msg.params?.name || "");
        const toolArgs = msg.params?.arguments || {};
        const result = await executeMcpTool(toolName, toolArgs, auth, userContext, env, deps);
        responses.push(jsonRpcOk(msg.id, result));
      } else {
        responses.push(jsonRpcError(msg.id, -32601, `Method not found: ${method}`));
      }
    }

    if (!responses.length) {
      return new Response(null, { status: 202, headers: deps.CORS_HEADERS });
    }
    const out = isBatch ? responses : responses[0];
    return deps.jsonResponse(out, 200);
  }

  return null;
}
