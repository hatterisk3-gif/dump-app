const SUPABASE_URL = "https://nxtrrqkxcmkfjblbwleo.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im54dHJycWt4Y21rZmpibGJ3bGVvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NjEwMjAsImV4cCI6MjExMTAzNzAyMH0.Az8EYMaf1_3-AYqe7kf-lXU4UFswpcokD_J8kzL489o";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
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
      if (!key || key.includes("..")) {
        return jsonResponse({ error: "bad_key" }, 400);
      }

      const obj = request.method === "HEAD"
        ? await env.MEDIA_BUCKET.head(key)
        : await env.MEDIA_BUCKET.get(key);

      if (!obj) {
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

    return jsonResponse({ error: "not_found" }, 404);
  }
};
