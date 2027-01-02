const CACHE_NAME = 'dump-app-v761';
const PENDING_WRITES_CACHE = 'dump-pending-writes-v1';
const PENDING_WRITES_CACHE_URL = './__pending_inbox_writes.json';
const LIVE_INPUT_DRAFT_CACHE = 'dump-input-draft-v1';
const LIVE_INPUT_DRAFT_CACHE_URL = './__live_input_draft.json';
const SHARE_TARGET_CACHE = 'dump-share-target-v1';
const SHARE_TARGET_META_URL = './__dump_share_meta.json';
const SHARE_TARGET_MAX_FILES = 6;
const SHARE_TARGET_MAX_BYTES = 20 * 1024 * 1024;
/** activate 時に残す直前ビルド数（更新直後のネット失敗でも旧 index で開ける） */
const KEEP_PREVIOUS_CACHES = 2;
/**
 * アプリ本体は ./ から取る。Cloudflare Pages は /index.html を / へ 308 リダイレクトするため、
 * ./index.html を fetch すると「リダイレクト済み」応答になり、それを画面遷移に返すと
 * Chrome が ERR_FAILED（このサイトにアクセスできません）にする。
 */
const APP_SHELL_PATH = './';
const NAV_NETWORK_TIMEOUT_MS = 2500;
const ASSETS = [
  './manifest.json',
  './release-notes.json',
  './iztro.min.js',
  './splash-dark.png',
  './js/i18n.js',
  './js/dump-auth.js',
  './js/dump-boot.js',
  './js/app.js',
  './js/supplement.js',
  './js/sleep.js',
  './js/workout.js',
  './js/housework.js',
  './js/assistant.js',
  './js/weather.js',
  './js/wuxing-face.js'
];

// レイアウト・認証用 CDN（オペーク応答も cache.put できるよう専用扱い）
const SUPABASE_CDN_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js';
const RESILIENT_CDN_HOSTS = [
  'cdn.tailwindcss.com',
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

function parseBuildNum(value) {
  const m = String(value || '').match(/v(\d+)/i);
  return m ? parseInt(m[1], 10) : 0;
}

function isResilientCdnRequest(request) {
  const url = request.url || '';
  return RESILIENT_CDN_HOSTS.some((host) => url.includes(host));
}

function networkFirstAsset(url) {
  return fetch(url, { cache: 'no-store' }).then((res) => {
    if (!res || !res.ok) throw new Error('asset fetch failed: ' + url);
    return res;
  });
}

/** リダイレクト経由の応答を作り直す（画面遷移に redirected 応答は使えない） */
async function cleanResponse(res) {
  if (!res || !res.redirected) return res;
  if (res.type === 'opaque' || res.type === 'opaqueredirect') return res;
  const body = await res.blob();
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers
  });
}

function appShellUrl() {
  return new URL(APP_SHELL_PATH, self.registration.scope).href;
}

/** / と /index.html（アプリ本体）への遷移か */
function isAppShellUrl(url) {
  try {
    const u = new URL(url);
    const scope = new URL(self.registration.scope);
    if (u.origin !== scope.origin) return false;
    return u.pathname === scope.pathname || u.pathname === scope.pathname + 'index.html';
  } catch (_) {
    return false;
  }
}

async function cacheHasIndex(cache) {
  return (
    (await cache.match('./index.html')) ||
    (await cache.match('index.html')) ||
    (await cache.match('./')) ||
    null
  );
}

async function findNewestCachedIndex() {
  try {
    const keys = await caches.keys();
    const ranked = keys
      .filter((k) => String(k).indexOf('dump-app-') === 0)
      .map((k) => ({ key: k, num: parseBuildNum(k) }))
      .filter((x) => x.num > 0)
      .sort((a, b) => b.num - a.num);

    for (const item of ranked) {
      try {
        const cache = await caches.open(item.key);
        const hit = await cacheHasIndex(cache);
        // 旧ビルドが保存した「リダイレクト済み」控えもここで無害化する
        if (hit) return await cleanResponse(hit);
      } catch (_) { }
    }
  } catch (_) { }
  return null;
}

async function putIndexInCache(res) {
  if (!res) return;
  try {
    const clean = await cleanResponse(res);
    if (!clean || !clean.ok) return;
    const cache = await caches.open(CACHE_NAME);
    await cache.put(APP_SHELL_PATH, clean).catch(() => { });
  } catch (_) { }
}

/** respondWith に必ず Response を渡す（undefined/reject → ERR_FAILED の根本対策） */
function asResponse(value, fallback) {
  if (value && typeof value === 'object' && typeof value.status === 'number') return value;
  return fallback;
}

const RECOVERY_HTML = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DUMP 復旧</title>
<style>
  body{font-family:system-ui,sans-serif;background:#0b1021;color:#e2e8f0;margin:0;padding:2rem;line-height:1.6}
  button{margin-top:1rem;padding:.75rem 1.25rem;font-weight:800;border-radius:.75rem;border:0;background:#0891b2;color:#fff;cursor:pointer}
  p{opacity:.9}
</style>
</head>
<body>
  <h1>アプリを開けませんでした</h1>
  <p>キャッシュが破損している可能性があります。下のボタンで修復して開き直します（保存データは消えません）。</p>
  <button type="button" id="fix">修復して開き直す</button>
  <script>
  document.getElementById('fix').onclick = async function () {
    try {
      if (window.caches && caches.keys) {
        var keys = await caches.keys();
        await Promise.all(keys.filter(function (k) { return String(k).indexOf('dump-app-') === 0; }).map(function (k) { return caches.delete(k); }));
      }
    } catch (e) {}
    try {
      if ('serviceWorker' in navigator) {
        var regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(function (r) { return r.unregister(); }));
      }
    } catch (e) {}
    location.href = './index.html?recovered=' + Date.now();
  };
  </script>
</body>
</html>`;

function recoveryResponse() {
  return new Response(RECOVERY_HTML, {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

async function precacheResilientCdn() {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.add(new Request('https://cdn.tailwindcss.com', { mode: 'no-cors' })).catch(() => { });
    try {
      await cache.add(new Request(SUPABASE_CDN_URL, { mode: 'cors' }));
    } catch (_) {
      await cache.add(new Request(SUPABASE_CDN_URL, { mode: 'no-cors' })).catch(() => { });
    }
  } catch (_) { }
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    let indexOk = false;
    try {
      const shell = await cleanResponse(await networkFirstAsset(APP_SHELL_PATH));
      await cache.put(APP_SHELL_PATH, shell);
      indexOk = true;
    } catch (_) { }
    for (const path of ASSETS) {
      try {
        const res = await networkFirstAsset(path);
        await cache.put(path, res);
      } catch (_) { }
    }
    await precacheResilientCdn();

    // ネット取得に失敗しても、直前ビルドの index を新キャッシュへ引き継ぐ
    if (!indexOk) {
      try {
        const old = await findNewestCachedIndex();
        if (old) {
          await cache.put(APP_SHELL_PATH, old);
          indexOk = true;
        }
      } catch (_) { }
    }

    // index が無い状態では skipWaiting しない（旧 SW が画面を守り続ける）
    if (indexOk) {
      await self.skipWaiting();
    }
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try {
      const current = await caches.open(CACHE_NAME);
      const hasIndex = !!(await cacheHasIndex(current));
      const myNum = parseBuildNum(CACHE_NAME);
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key === CACHE_NAME || key === PENDING_WRITES_CACHE || key === LIVE_INPUT_DRAFT_CACHE || key === SHARE_TARGET_CACHE) return null;
          if (String(key).indexOf('dump-launch-sounds') === 0) return caches.delete(key);
          if (String(key).indexOf('dump-app-') !== 0) return null;
          if (!hasIndex) return null;
          const keyNum = parseBuildNum(key);
          // 直後の数世代は残し、更新レース中のキャッシュ欠落を防ぐ
          if (keyNum >= myNum - KEEP_PREVIOUS_CACHES) return null;
          return caches.delete(key);
        })
      );
    } catch (_) { }
    await self.clients.claim();
  })());
});

function dumpContentKey(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\u3000]+/g, ' ')
    .trim()
    .toLowerCase();
}

async function postGas(gasUrl, payload, supabaseRpcUrl, supabaseAnonKey, supabaseAccessToken) {
  const useSupabase = !!(supabaseRpcUrl && supabaseAnonKey);
  if (useSupabase && !supabaseAccessToken) return false;
  const url = useSupabase ? supabaseRpcUrl : gasUrl;
  if (!url) return false;
  const body = JSON.stringify(useSupabase ? { payload: payload } : payload);
  if (body.length > 60000) return false;
  const headers = useSupabase
    ? {
      'Content-Type': 'application/json',
      'apikey': supabaseAnonKey,
      'Authorization': 'Bearer ' + supabaseAccessToken
    }
    : { 'Content-Type': 'text/plain;charset=UTF-8' };
  const res = await fetch(url, {
    method: 'POST',
    body: body,
    keepalive: true,
    headers: headers
  });
  if (!res || !res.ok) return false;
  try {
    const json = await res.json();
    if (json && (json.error || json.success === false)) return false;
  } catch (_) { }
  return true;
}

async function flushPendingWritesFromCache() {
  try {
    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });
    if (windowClients.length > 0) return;

    const cache = await caches.open(PENDING_WRITES_CACHE);
    const res = await cache.match(PENDING_WRITES_CACHE_URL);
    if (!res) return;
    const data = await res.json();
    if (!data || (!data.gasUrl && !data.supabaseRpcUrl) || !Array.isArray(data.writes) || !data.writes.length) return;

    const seen = new Set();
    const contents = [];
    const dumpJobIds = new Set();
    const folderJobs = [];
    const replaceJobs = [];
    data.writes.forEach((job) => {
      if (!job || job.keepaliveSent) return;
      if (job.type === 'history_replace') {
        replaceJobs.push(job);
        return;
      }
      if (job.type !== 'dump_add') return;
      const destFolder = String(job.destFolder || '').replace(/^📥\s*/, '').trim();
      const isInboxDest = job.isInboxDest !== false && (!destFolder || destFolder === 'INBOX');
      if (!isInboxDest && destFolder) {
        const parts = (job.addedChunks || []).map((c) => String(c || '').trim()).filter(Boolean);
        if (parts.length) {
          folderJobs.push({
            id: job.id,
            destFolder: destFolder,
            destFile: job.destFile || '未整理',
            parts: parts
          });
        }
        return;
      }
      let addedAny = false;
      (job.addedChunks || []).forEach((c) => {
        const raw = String(c || '').trim();
        if (!raw) return;
        addedAny = true;
        const key = dumpContentKey(raw);
        if (!key || seen.has(key)) return;
        seen.add(key);
        contents.push(raw);
      });
      if (addedAny && job.id != null) dumpJobIds.add(String(job.id));
    });

    const sentJobIds = new Set();
    const tasks = [];
    if (contents.length) {
      tasks.push(
        postGas(data.gasUrl, { action: 'addManyInbox', contents: contents }, data.supabaseRpcUrl, data.supabaseAnonKey, data.supabaseAccessToken)
          .then((ok) => {
            if (ok) {
              dumpJobIds.forEach((id) => sentJobIds.add(id));
            }
          })
          .catch(() => false)
      );
    }
    folderJobs.forEach((job) => {
      const nowIso = new Date().toISOString();
      const ops = [
        { action: 'addConfigRecord', folder: job.destFolder, file: job.destFile },
        {
          action: 'addManyDataRecords',
          items: job.parts.map((content) => ({
            folder: job.destFolder,
            file: job.destFile,
            content: content
          }))
        },
        {
          action: 'addManyDataRecords',
          items: job.parts.map((content) => ({
            folder: '__SYSTEM__',
            file: 'input_history',
            content: JSON.stringify({
              content: content,
              folder: job.destFolder,
              file: job.destFile,
              updatedAt: nowIso
            })
          }))
        }
      ];
      tasks.push(
        postGas(data.gasUrl, { action: 'batch', ops: ops }, data.supabaseRpcUrl, data.supabaseAnonKey, data.supabaseAccessToken)
          .then((ok) => {
            if (ok && job.id != null) {
              sentJobIds.add(String(job.id));
            }
          })
          .catch(() => false)
      );
    });
    replaceJobs.slice(0, 3).forEach((job) => {
      const newContent = String(job.newContent || '').trim();
      if (!newContent) return;
      const subTasks = [];
      if (job.dumpId) {
        const action = job.dumpIsInbox === false ? 'updateDataRecord' : 'updateInbox';
        subTasks.push(postGas(data.gasUrl, { action: action, id: String(job.dumpId), content: newContent }, data.supabaseRpcUrl, data.supabaseAnonKey, data.supabaseAccessToken));
      }
      if (job.historyId && !String(job.historyId).startsWith('local-')) {
        const payload = JSON.stringify({
          content: newContent,
          folder: job.destFolder || 'INBOX',
          file: job.destFile || '未整理',
          updatedAt: new Date().toISOString()
        });
        subTasks.push(postGas(data.gasUrl, {
          action: 'updateDataRecord',
          id: String(job.historyId),
          content: payload
        }, data.supabaseRpcUrl, data.supabaseAnonKey, data.supabaseAccessToken));
      }
      if (subTasks.length) {
        tasks.push(
          Promise.all(subTasks)
            .then((oks) => {
              if (oks.length && oks.every(Boolean) && job.id != null) {
                sentJobIds.add(String(job.id));
              }
            })
            .catch(() => false)
        );
      }
    });
    if (!tasks.length) return;
    await Promise.all(tasks);

    if (sentJobIds.size > 0) {
      const remaining = data.writes.filter((job) => job && job.id != null && !sentJobIds.has(String(job.id)));
      const updated = Object.assign({}, data, {
        updatedAt: Date.now(),
        writes: remaining
      });
      await cache.put(
        PENDING_WRITES_CACHE_URL,
        new Response(JSON.stringify(updated), {
          headers: { 'Content-Type': 'application/json' }
        })
      );
    }
  } catch (err) {
    console.warn('SW flush pending writes failed', err);
  }
}

async function flushLiveInputDraftFromCache() {
  try {
    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });
    if (windowClients.length > 0) return;

    const cache = await caches.open(LIVE_INPUT_DRAFT_CACHE);
    const res = await cache.match(LIVE_INPUT_DRAFT_CACHE_URL);
    if (!res) return;
    const data = await res.json();
    if (!data || !data.dirty || (!data.gasUrl && !data.supabaseRpcUrl)) return;

    const updatedAtMs = Number(data.updatedAtMs) || Date.now();
    const content = JSON.stringify({
      v: 1,
      updatedAt: data.updatedAt || new Date(updatedAtMs).toISOString(),
      updatedAtMs: updatedAtMs,
      instanceId: data.instanceId ? String(data.instanceId) : '',
      draftText: data.draftText != null ? String(data.draftText) : '',
      remoteUrls: Array.isArray(data.remoteUrls) ? data.remoteUrls : []
    });

    let ok = false;
    if (data.cloudId) {
      ok = await postGas(
        data.gasUrl,
        {
          action: 'updateDataRecord',
          id: String(data.cloudId),
          folder: '__SYSTEM__',
          file: 'input_draft_sync',
          content: content
        },
        data.supabaseRpcUrl,
        data.supabaseAnonKey,
        data.supabaseAccessToken
      );
    } else if (String(data.draftText || '').trim() || (Array.isArray(data.remoteUrls) && data.remoteUrls.length)) {
      ok = await postGas(
        data.gasUrl,
        {
          action: 'addDataRecord',
          folder: '__SYSTEM__',
          file: 'input_draft_sync',
          content: content
        },
        data.supabaseRpcUrl,
        data.supabaseAnonKey,
        data.supabaseAccessToken
      );
    }
    if (ok) {
      const updated = Object.assign({}, data, { dirty: false });
      await cache.put(
        LIVE_INPUT_DRAFT_CACHE_URL,
        new Response(JSON.stringify(updated), {
          headers: { 'Content-Type': 'application/json' }
        })
      );
    }
  } catch (err) {
    console.warn('SW flush live input draft failed', err);
  }
}

self.addEventListener('sync', (e) => {
  if (e.tag === 'dump-pending-writes') {
    e.waitUntil(Promise.all([flushPendingWritesFromCache(), flushLiveInputDraftFromCache()]));
  } else if (e.tag === 'dump-live-input-draft') {
    e.waitUntil(flushLiveInputDraftFromCache());
  }
});

self.addEventListener('message', (e) => {
  const data = e && e.data;
  if (!data || !data.type) return;
  if (data.type === 'SKIP_WAITING') {
    // index 未キャッシュのまま activate しない（クライアントからの催促でも同様）
    e.waitUntil((async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        if (await cacheHasIndex(cache)) {
          await self.skipWaiting();
        }
      } catch (_) { }
    })());
    return;
  }
  if (data.type === 'flush-pending-writes') {
    e.waitUntil(Promise.all([flushPendingWritesFromCache(), flushLiveInputDraftFromCache()]));
  }
});

function deferBackgroundRevalidate(task, delayMs = 4000) {
  setTimeout(() => {
    try {
      Promise.resolve(task()).catch(() => { });
    } catch (_) { }
  }, delayMs);
}

/**
 * 画面遷移（HTML）: 短時間ネット優先、だめなら全世代キャッシュ、最後に復旧ページ。
 * reject / undefined / リダイレクト済み応答は返さない（いずれも ERR_FAILED になる）。
 */
async function handleNavigate(request) {
  const shell = isAppShellUrl(request.url);
  const cacheHitP = (shell
    ? findNewestCachedIndex()
    : caches.match(request).then((r) => cleanResponse(r)))
    .catch(() => null);

  // 現行キャッシュが揃っていれば即座（0ms）に返し、起動直後の負荷を避けて数秒後に裏でキャッシュ更新
  if (shell) {
    try {
      const host = self.location && self.location.hostname;
      if (host !== 'localhost' && host !== '127.0.0.1') {
        const currentCache = await caches.open(CACHE_NAME);
        const currentShell = await cleanResponse(await currentCache.match(APP_SHELL_PATH));
        if (currentShell && currentShell.ok) {
          deferBackgroundRevalidate(async () => {
            try {
              const verUrl = new URL('./version.json?ts=' + Date.now(), self.registration.scope).href;
              const verRes = await fetch(verUrl, { cache: 'no-store' }).catch(() => null);
              if (verRes && verRes.ok) {
                const verJson = await verRes.json().catch(() => null);
                const curNum = parseBuildNum(CACHE_NAME);
                const remoteNum = verJson ? parseBuildNum(verJson.build) : 0;
                if (curNum > 0 && remoteNum === curNum) return;
              }
              const fresh = await fetch(appShellUrl(), { cache: 'no-store' }).catch(() => null);
              if (fresh && fresh.ok) await putIndexInCache(fresh);
            } catch (_) { }
          }, 4000);
          return currentShell;
        }
      }
    } catch (_) { }
  }

  // 本体は ./ を直接取得し、/index.html → / の 308 を SW 内で踏まない
  const netP = (shell ? fetch(appShellUrl(), { cache: 'no-store' }) : fetch(request))
    .then(async (net) => {
      if (!net) return null;
      // リダイレクトはブラウザに任せる（画面遷移では opaqueredirect をそのまま返してよい）
      if (net.type === 'opaqueredirect') return net;
      if (!net.ok) return shell ? null : net;
      const clean = await cleanResponse(net);
      if (shell) putIndexInCache(clean.clone());
      return clean;
    })
    .catch(() => null);

  // ネットが遅い／切れているとき、何秒も待たずにキャッシュへ倒す
  const raced = await Promise.race([
    netP.then((r) => (r ? { kind: 'net', r } : { kind: 'miss' })),
    new Promise((resolve) => setTimeout(() => resolve({ kind: 'timeout' }), NAV_NETWORK_TIMEOUT_MS))
  ]);

  if (raced && raced.kind === 'net' && raced.r) return raced.r;

  const cached = await cacheHitP;
  if (cached) return cached;

  const lateNet = await netP;
  if (lateNet) return lateNet;

  try {
    const net2 = shell ? await fetch(appShellUrl()) : await fetch(request);
    if (net2) return await cleanResponse(net2);
  } catch (_) { }

  return recoveryResponse();
}

async function handleCdn(request) {
  const fallback = new Response('', { status: 504, statusText: 'CDN unavailable' });
  try {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) {
      deferBackgroundRevalidate(() => fetch(request).then((res) => {
        if (res) cache.put(request, res.clone()).catch(() => { });
      }), 4000);
      return cached;
    }
    try {
      const res = await fetch(request);
      if (res) {
        cache.put(request, res.clone()).catch(() => { });
        return res;
      }
    } catch (_) { }
    return asResponse(cached, fallback);
  } catch (_) {
    return fallback;
  }
}

async function handleAsset(request) {
  const fallback = new Response('', { status: 504, statusText: 'Offline' });
  const host = self.location && self.location.hostname;
  const isLocalDev = host === 'localhost' || host === '127.0.0.1';
  if (!isLocalDev && request.method === 'GET') {
    try {
      const currentCache = await caches.open(CACHE_NAME);
      const cachedCurrent = await currentCache.match(request);
      if (cachedCurrent) {
        deferBackgroundRevalidate(() => fetch(request, { cache: 'no-store' }).then((net) => {
          if (net && net.ok) currentCache.put(request, net.clone()).catch(() => { });
        }), 4000);
        return cachedCurrent;
      }
    } catch (_) { }
  }
  try {
    const net = await fetch(request, { cache: 'no-store' });
    if (net && net.ok && request.method === 'GET') {
      try {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, net.clone()).catch(() => { });
      } catch (_) { }
      return net;
    }
    if (net) return net;
  } catch (_) { }
  try {
    const cached = await caches.match(request);
    if (cached) return cached;
    const index = await findNewestCachedIndex();
    if (index && String(request.url || '').includes('index.html')) return index;
  } catch (_) { }
  return fallback;
}

function isShareTargetRequest(request) {
  try {
    const url = new URL(request.url);
    const scope = new URL(self.registration.scope);
    if (url.origin !== scope.origin) return false;
    const path = url.pathname.replace(/\/+$/, '') || '/';
    return path === '/share-target' || path.endsWith('/share-target');
  } catch (_) {
    return false;
  }
}

function isNativeShareImageRequest(request) {
  try {
    const path = new URL(request.url).pathname;
    return path.indexOf('/__dump_share_img__/') === 0;
  } catch (_) {
    return false;
  }
}

async function clearShareTargetCache(cache) {
  const keys = await cache.keys();
  await Promise.all(keys.map((req) => cache.delete(req)));
}

async function handleShareTarget(request) {
  const redirectUrl = new URL('./?share=1', self.registration.scope).href;
  try {
    const form = await request.formData();
    const title = String(form.get('title') || '').trim();
    const text = String(form.get('text') || '').trim();
    const sharedUrl = String(form.get('url') || '').trim();
    const rawFiles = [];
    form.forEach((value, key) => {
      if (value && typeof value === 'object' && typeof value.arrayBuffer === 'function') {
        rawFiles.push(value);
      }
    });
    const files = [];
    for (const file of rawFiles) {
      if (files.length >= SHARE_TARGET_MAX_FILES) break;
      const type = String(file.type || '').toLowerCase();
      const name = String(file.name || '');
      const looksImage = type.indexOf('image/') === 0
        || /\.(?:jpe?g|png|webp|gif|bmp|avif|heic|heif|jfif)$/i.test(name)
        || (!type && file.size > 0);
      if (!looksImage) continue;
      if (file.size > SHARE_TARGET_MAX_BYTES) continue;
      files.push(file);
    }
    const cache = await caches.open(SHARE_TARGET_CACHE);
    await clearShareTargetCache(cache);
    const meta = {
      title,
      text,
      url: sharedUrl,
      fileCount: files.length,
      fileNames: files.map((file, i) => String(file.name || ('share-' + (i + 1) + '.jpg'))),
      fileTypes: files.map((file) => String(file.type || 'image/jpeg')),
      savedAt: Date.now()
    };
    await cache.put(SHARE_TARGET_META_URL, new Response(JSON.stringify(meta), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    }));
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      await cache.put('./__dump_share_file_' + i, new Response(file, {
        headers: {
          'Content-Type': String(file.type || 'application/octet-stream'),
          'Cache-Control': 'no-store'
        }
      }));
    }
  } catch (_) { }
  return Response.redirect(redirectUrl, 303);
}

self.addEventListener('fetch', (e) => {
  const request = e.request;
  if (!request) return;
  if (request.method === 'POST' && isShareTargetRequest(request)) {
    e.respondWith(handleShareTarget(request).catch(() => Response.redirect(new URL('./?share=1', self.registration.scope).href, 303)));
    return;
  }
  if (request.method === 'POST') return;
  if (isNativeShareImageRequest(request)) return;
  if (['/dump.apk', '/android-login'].includes(new URL(request.url).pathname)) return;
  if (String(request.url || '').includes('script.google.com') || String(request.url || '').includes('.supabase.co') || String(request.url || '').includes('dump-media.hatterisk3.workers.dev') || String(request.url || '').includes('open-meteo.com') || String(request.url || '').includes('bigdatacloud.net') || String(request.url || '').includes('nominatim.openstreetmap.org')) return;

  const url = String(request.url || '');

  // 緊急回避: ?nosw=1 でキャッシュを使わずネット直通（壊れたSWから脱出用）
  if (url.includes('nosw=1') || url.includes('bypass_sw=1')) {
    e.respondWith(
      fetch(request, { cache: 'no-store' })
        .catch(() => recoveryResponse())
    );
    return;
  }

  // version / SW 本体は常にネット（失敗しても空で返す＝ERR_FAILED 防止）
  if (url.includes('version.json')) {
    e.respondWith(
      fetch(request, { cache: 'no-store' })
        .catch(() => new Response('{"build":"unknown"}', {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        }))
    );
    return;
  }
  if (url.includes('release-notes.json')) {
    e.respondWith((async () => {
      try {
        const net = await fetch(request, { cache: 'no-store' });
        if (net && net.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put('./release-notes.json', net.clone()).catch(() => { });
          return net;
        }
      } catch (_) { }
      try {
        const cached = (await caches.match('./release-notes.json')) || (await caches.match(request));
        if (cached) return cached;
      } catch (_) { }
      return new Response('{"notes":[]}', {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    })());
    return;
  }
  if (url.includes('service-worker.js')) {
    e.respondWith(
      fetch(request, { cache: 'no-store' })
        .catch(() => new Response('// offline', {
          headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' }
        }))
    );
    return;
  }

  if (request.method === 'GET' && isResilientCdnRequest(request)) {
    e.respondWith(handleCdn(request).catch(() => new Response('', { status: 504 })));
    return;
  }

  // 画面を開くリクエストは専用の安全経路
  const isNavigate = request.mode === 'navigate' || isAppShellUrl(url);
  if (isNavigate) {
    e.respondWith(handleNavigate(request).catch(() => recoveryResponse()));
    return;
  }

  e.respondWith(handleAsset(request).catch(() => new Response('', { status: 504 })));
});
