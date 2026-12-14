// ============================================================
// DUMP App Multi-Language (12 Languages) i18n Runtime Engine
// ============================================================
(function () {
  const STORAGE_KEY = 'setting_language';
  const WORKER_BASE_DEFAULT = 'https://dump-media.hatterisk3.workers.dev';
  const IDB_NAME = 'dump_i18n_ai_cache_v1';
  const IDB_STORE = 'translations';
  const MAX_AI_BATCH_ITEMS = 30;
  const MAX_AI_BATCH_CHARS = 12000;
  const JP_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

  const SUPPORTED_LANGS = [
    { code: 'ja', bcp47: 'ja-JP', native: '日本語', en: 'Japanese', flag: '🇯🇵' },
    { code: 'en', bcp47: 'en-US', native: 'English', en: 'English', flag: '🇺🇸' },
    { code: 'zh-CN', bcp47: 'zh-CN', native: '简体中文', en: 'Chinese (Simplified)', flag: '🇨🇳' },
    { code: 'zh-TW', bcp47: 'zh-TW', native: '繁體中文', en: 'Chinese (Traditional)', flag: '🇹🇼' },
    { code: 'ko', bcp47: 'ko-KR', native: '한국어', en: 'Korean', flag: '🇰🇷' },
    { code: 'es', bcp47: 'es-ES', native: 'Español', en: 'Spanish', flag: '🇪🇸' },
    { code: 'fr', bcp47: 'fr-FR', native: 'Français', en: 'French', flag: '🇫🇷' },
    { code: 'id', bcp47: 'id-ID', native: 'Bahasa Indonesia', en: 'Indonesian', flag: '🇮🇩' },
    { code: 'vi', bcp47: 'vi-VN', native: 'Tiếng Việt', en: 'Vietnamese', flag: '🇻🇳' },
    { code: 'fil', bcp47: 'fil-PH', native: 'Filipino', en: 'Filipino', flag: '🇵🇭' },
    { code: 'ms', bcp47: 'ms-MY', native: 'Bahasa Melayu', en: 'Malay', flag: '🇲🇾' },
    { code: 'th', bcp47: 'th-TH', native: 'ไทย', en: 'Thai', flag: '🇹🇭' }
  ];

  const LANG_MAP = Object.create(null);
  SUPPORTED_LANGS.forEach((item) => {
    LANG_MAP[item.code] = item;
  });

  const TRANSLATING_LABEL = {
    ja: '翻訳中…',
    en: 'Translating…',
    'zh-CN': '翻译中…',
    'zh-TW': '翻譯中…',
    ko: '번역 중…',
    es: 'Traduciendo…',
    fr: 'Traduction…',
    id: 'Menerjemahkan…',
    vi: 'Đang dịch…',
    fil: 'Nagsasalin…',
    ms: 'Menterjemah…',
    th: 'กำลังแปล…'
  };

  const AUTO_LABEL = {
    ja: '自動 (ブラウザ)',
    en: 'Auto (Browser)',
    'zh-CN': '自动 (浏览器)',
    'zh-TW': '自動 (瀏覽器)',
    ko: '자동 (브라우저)',
    es: 'Auto (Navegador)',
    fr: 'Auto (Navigateur)',
    id: 'Otomatis (Browser)',
    vi: 'Tự động (Trình duyệt)',
    fil: 'Auto (Browser)',
    ms: 'Auto (Pelayar)',
    th: 'อัตโนมัติ (เบราว์เซอร์)'
  };

  const FONT_URLS = {
    ko: 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;900&display=swap',
    'zh-CN': 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700;900&display=swap',
    'zh-TW': 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700;900&display=swap',
    th: 'https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;700;800&display=swap'
  };

  const NO_TRANSLATE_TAGS = new Set([
    'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE', 'NOSCRIPT', 'KBD', 'SAMP', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO'
  ]);

  const NO_TRANSLATE_SELECTOR = [
    '[data-no-i18n="1"]',
    '[contenteditable="true"]',
    '.user-content',
    '.dump-user-text',
    '#inbox-list .memo-body',
    '#diary-content'
  ].join(',');

  const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

  // WeakMaps preserve exact Japanese originals across any sequence of language switches
  const origTextMap = new WeakMap();
  const origAttrMap = new WeakMap();

  const dictCache = Object.create(null);
  const dictPromises = Object.create(null);
  const legalDictCache = Object.create(null);
  const legalDictPromises = Object.create(null);
  const aiMemoryCache = Object.create(null); // { [lang]: { [orig]: translated } }
  const aiPendingMap = Object.create(null);  // { [lang]: Map<orig, Set<target>> }

  let idbPromise = null;
  let idbLoadedLangs = new Set();
  let currentPref = 'auto';
  let currentLang = 'ja';
  let isApplying = false;
  let mutationTimer = null;
  const pendingRoots = new Set();
  let domObserver = null;
  let observerActive = false;
  let aiFlushTimer = null;
  let aiInFlight = 0;

  function normalizePref(raw) {
    const v = String(raw || '').trim();
    if (!v || v === 'auto') return 'auto';
    if (LANG_MAP[v]) return v;
    const lower = v.toLowerCase();
    if (lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh-sg' || lower === 'zh') return 'zh-CN';
    if (lower === 'zh-tw' || lower === 'zh-hant' || lower === 'zh-hk' || lower === 'zh-mo') return 'zh-TW';
    if (lower === 'tl' || lower === 'tl-ph' || lower === 'fil-ph') return 'fil';
    const base = lower.split('-')[0];
    if (LANG_MAP[base]) return base;
    return 'auto';
  }

  function mapLocaleTokenToLang(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return null;
    if (s.startsWith('ja')) return 'ja';
    if (s.startsWith('zh')) {
      if (s.includes('tw') || s.includes('hk') || s.includes('mo') || s.includes('hant')) return 'zh-TW';
      return 'zh-CN';
    }
    if (s.startsWith('ko')) return 'ko';
    if (s.startsWith('es')) return 'es';
    if (s.startsWith('fr')) return 'fr';
    if (s.startsWith('id') || s.startsWith('in')) return 'id';
    if (s.startsWith('vi')) return 'vi';
    if (s.startsWith('fil') || s.startsWith('tl')) return 'fil';
    if (s.startsWith('ms')) return 'ms';
    if (s.startsWith('th')) return 'th';
    if (s.startsWith('en')) return 'en';
    return null;
  }

  function detectBrowserLang() {
    try {
      const list = Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : [navigator.language || navigator.userLanguage || 'ja'];
      for (let i = 0; i < list.length; i++) {
        const mapped = mapLocaleTokenToLang(list[i]);
        if (mapped) return mapped;
      }
      return 'en';
    } catch (_) {
      return 'ja';
    }
  }

  function resolveLang(pref) {
    const p = normalizePref(pref);
    if (p === 'auto') return detectBrowserLang();
    return LANG_MAP[p] ? p : 'ja';
  }

  function readStoredPref() {
    try {
      const urlParams = new URLSearchParams(window.location.search || '');
      const urlLang = urlParams.get('lang');
      if (urlLang) {
        const normUrl = normalizePref(urlLang);
        if (normUrl !== 'auto' || urlLang === 'auto') {
          try { localStorage.setItem(STORAGE_KEY, normUrl); } catch (_) { }
          return normUrl;
        }
      }
    } catch (_) { }
    try {
      return normalizePref(localStorage.getItem(STORAGE_KEY) || 'auto');
    } catch (_) {
      return 'auto';
    }
  }

  function getLangInfo(code) {
    return LANG_MAP[code] || LANG_MAP.ja;
  }

  function getPref() {
    return currentPref;
  }

  function getLang() {
    return currentLang;
  }

  function getBcp47() {
    return getLangInfo(currentLang).bcp47;
  }

  function getWorkerBaseUrl() {
    try {
      if (typeof window.R2_MEDIA_WORKER_URL === 'string' && window.R2_MEDIA_WORKER_URL) {
        return window.R2_MEDIA_WORKER_URL.replace(/\/+$/, '');
      }
    } catch (_) { }
    return WORKER_BASE_DEFAULT;
  }

  async function getSupabaseJwt() {
    try {
      if (window.dumpAuth) {
        if (typeof window.dumpAuth.getAccessToken === 'function') {
          const tok = await window.dumpAuth.getAccessToken();
          if (tok) return tok;
        }
        if (typeof window.dumpAuth.getAccessTokenSync === 'function') {
          const tok = window.dumpAuth.getAccessTokenSync();
          if (tok) return tok;
        }
      }
    } catch (_) { }
    return '';
  }

  function ensureScriptFont(lang) {
    const url = FONT_URLS[lang];
    if (!url || !document.head) return;
    if (!document.head.querySelector('link[data-dump-i18n-font="' + lang + '"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      link.setAttribute('data-dump-i18n-font', lang);
      document.head.appendChild(link);
    }
    let styleEl = document.getElementById('dump-i18n-font-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dump-i18n-font-style';
      document.head.appendChild(styleEl);
    }
    const fontFamilyMap = {
      ko: '"Noto Sans KR", ui-sans-serif, system-ui, sans-serif',
      'zh-CN': '"Noto Sans SC", ui-sans-serif, system-ui, sans-serif',
      'zh-TW': '"Noto Sans TC", ui-sans-serif, system-ui, sans-serif',
      th: '"Noto Sans Thai", ui-sans-serif, system-ui, sans-serif'
    };
    if (fontFamilyMap[lang]) {
      styleEl.textContent = 'html[data-lang="' + lang + '"] body { font-family: ' + fontFamilyMap[lang] + '; }';
    } else {
      styleEl.textContent = '';
    }
  }

  function compileDict(raw) {
    const dict = raw && typeof raw === 'object' ? raw : {};
    const keys = dict.keys && typeof dict.keys === 'object' ? dict.keys : Object.create(null);
    const strings = dict.strings && typeof dict.strings === 'object' ? dict.strings : Object.create(null);
    const patterns = Array.isArray(dict.patterns)
      ? dict.patterns.map((p) => {
          try {
            return { re: new RegExp(p.re, p.flags || ''), to: String(p.to || '') };
          } catch (_) {
            return null;
          }
        }).filter(Boolean)
      : [];
    return { keys, strings, patterns };
  }

  function loadDict(lang) {
    if (lang === 'ja') return Promise.resolve(compileDict({}));
    if (dictCache[lang]) return Promise.resolve(dictCache[lang]);
    if (dictPromises[lang]) return dictPromises[lang];
    const url = './i18n/' + encodeURIComponent(lang) + '.json';
    dictPromises[lang] = fetch(url, { cache: 'default' })
      .then((res) => (res && res.ok ? res.json() : {}))
      .then((json) => {
        dictCache[lang] = compileDict(json);
        return dictCache[lang];
      })
      .catch(() => {
        dictCache[lang] = compileDict({});
        return dictCache[lang];
      });
    return dictPromises[lang];
  }

  function loadLegalDict(lang) {
    if (lang === 'ja') return Promise.resolve(null);
    if (legalDictCache[lang]) return Promise.resolve(legalDictCache[lang]);
    if (legalDictPromises[lang]) return legalDictPromises[lang];
    const url = './i18n/legal/' + encodeURIComponent(lang) + '.json';
    legalDictPromises[lang] = fetch(url, { cache: 'default' })
      .then((res) => (res && res.ok ? res.json() : null))
      .then((json) => {
        legalDictCache[lang] = json && typeof json === 'object' ? json : null;
        return legalDictCache[lang];
      })
      .catch(() => null);
    return legalDictPromises[lang];
  }

  // IndexedDB persistent AI translation cache
  function openIdb() {
    if (idbPromise) return idbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return idbPromise;
  }

  async function hydrateAiCacheFromIdb(lang) {
    if (!lang || lang === 'ja' || idbLoadedLangs.has(lang)) return;
    idbLoadedLangs.add(lang);
    const db = await openIdb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const prefix = lang + '::';
        const req = store.openCursor();
        if (!aiMemoryCache[lang]) aiMemoryCache[lang] = Object.create(null);
        req.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor) {
            const row = cursor.value;
            if (row && typeof row.id === 'string' && row.id.startsWith(prefix) && typeof row.val === 'string') {
              const orig = row.id.slice(prefix.length);
              aiMemoryCache[lang][orig] = row.val;
            }
            cursor.continue();
          } else {
            resolve();
          }
        };
        req.onerror = () => resolve();
      } catch (_) {
        resolve();
      }
    });
  }

  async function saveAiCacheEntries(lang, map) {
    if (!lang || lang === 'ja' || !map) return;
    if (!aiMemoryCache[lang]) aiMemoryCache[lang] = Object.create(null);
    const entries = Object.entries(map);
    if (!entries.length) return;
    entries.forEach(([orig, val]) => {
      if (typeof orig === 'string' && typeof val === 'string' && val.trim()) {
        aiMemoryCache[lang][orig] = val;
      }
    });
    const db = await openIdb();
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      entries.forEach(([orig, val]) => {
        if (typeof orig === 'string' && typeof val === 'string' && val.trim()) {
          store.put({ id: lang + '::' + orig, val });
        }
      });
    } catch (_) { }
  }

  function interpolateVars(str, vars) {
    if (!vars || typeof vars !== 'object') return str;
    return String(str).replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => {
      return Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m;
    });
  }

  function matchPatterns(core, patterns) {
    if (!patterns || !patterns.length) return null;
    for (let i = 0; i < patterns.length; i++) {
      const p = patterns[i];
      if (p.re.test(core)) {
        return core.replace(p.re, p.to);
      }
    }
    return null;
  }

  function lookupExactOrPattern(core, lang) {
    if (!core || lang === 'ja') return null;
    const dict = dictCache[lang];
    const collapsed = core.replace(/\s+/g, ' ');
    if (dict) {
      if (Object.prototype.hasOwnProperty.call(dict.strings, core)) {
        return dict.strings[core];
      }
      if (collapsed !== core && Object.prototype.hasOwnProperty.call(dict.strings, collapsed)) {
        return dict.strings[collapsed];
      }
      if (Object.prototype.hasOwnProperty.call(dict.keys, core)) {
        return dict.keys[core];
      }
      const pat = matchPatterns(core, dict.patterns);
      if (pat !== null) return pat;
      if (collapsed !== core) {
        const pat2 = matchPatterns(collapsed, dict.patterns);
        if (pat2 !== null) return pat2;
      }
    }
    const ai = aiMemoryCache[lang];
    if (ai && Object.prototype.hasOwnProperty.call(ai, core)) {
      return ai[core];
    }
    if (ai && collapsed !== core && Object.prototype.hasOwnProperty.call(ai, collapsed)) {
      return ai[collapsed];
    }
    return null;
  }

  function splitWhitespace(str) {
    const m = String(str).match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m ? [m[1], m[2], m[3]] : ['', String(str), ''];
  }

  function translateText(raw, vars) {
    if (raw == null) return '';
    const str = String(raw);
    if (currentLang === 'ja') {
      return interpolateVars(str, vars);
    }
    const [lead, core, trail] = splitWhitespace(str);
    if (!core || !JP_RE.test(core)) {
      return interpolateVars(str, vars);
    }
    const hit = lookupExactOrPattern(core, currentLang);
    if (hit !== null) {
      return interpolateVars(lead + hit + trail, vars);
    }
    return interpolateVars(str, vars);
  }

  function t(key, vars, fallback) {
    const dict = dictCache[currentLang];
    if (currentLang !== 'ja' && dict) {
      if (Object.prototype.hasOwnProperty.call(dict.keys, key)) {
        return interpolateVars(dict.keys[key], vars);
      }
      if (Object.prototype.hasOwnProperty.call(dict.strings, key)) {
        return interpolateVars(dict.strings[key], vars);
      }
    }
    const jaDict = dictCache.ja;
    if (jaDict && Object.prototype.hasOwnProperty.call(jaDict.keys, key)) {
      const jaText = jaDict.keys[key];
      return currentLang === 'ja' ? interpolateVars(jaText, vars) : translateText(jaText, vars);
    }
    if (fallback !== undefined) {
      return currentLang === 'ja' ? interpolateVars(fallback, vars) : translateText(fallback, vars);
    }
    return interpolateVars(key, vars);
  }

  function isElementProtected(el) {
    if (!el || el.nodeType !== 1) return false;
    if (NO_TRANSLATE_TAGS.has(el.tagName)) return true;
    // Allow explicit opt-in inside protected subtrees
    const allowEl = el.closest ? el.closest('[data-i18n-allow="1"], [data-i18n], [data-i18n-attr]') : null;
    const denyEl = el.closest ? el.closest(NO_TRANSLATE_SELECTOR) : null;
    if (!denyEl) return false;
    if (!allowEl) return true;
    // Whichever is closer wins
    return !denyEl.contains(allowEl) || allowEl === denyEl ? true : false;
  }

  function isTextNodeProtected(node) {
    const parent = node && node.parentElement;
    if (!parent) return true;
    if (NO_TRANSLATE_TAGS.has(parent.tagName)) return true;
    return isElementProtected(parent);
  }

  function shouldSkipAiForString(core) {
    if (!core || core.length < 1 || core.length > 3500) return true;
    if (!JP_RE.test(core)) return true;
    if (/^[0-9\s\-/:.,年月日時分秒]+$/.test(core)) return false; // allow date strings if missed by patterns
    if (/^https?:\/\//i.test(core)) return true;
    return false;
  }

  function queueAiTranslation(lang, core, targetRecord) {
    if (!lang || lang === 'ja' || shouldSkipAiForString(core)) return;
    if (!aiPendingMap[lang]) aiPendingMap[lang] = new Map();
    let set = aiPendingMap[lang].get(core);
    if (!set) {
      set = new Set();
      aiPendingMap[lang].set(core, set);
    }
    if (targetRecord) set.add(targetRecord);
    scheduleAiFlush();
  }

  function updateAiIndicator() {
    let el = document.getElementById('dump-i18n-indicator');
    if (aiInFlight > 0 && currentLang !== 'ja') {
      if (!el && document.body) {
        el = document.createElement('div');
        el.id = 'dump-i18n-indicator';
        el.setAttribute('data-no-i18n', '1');
        el.style.cssText = [
          'position:fixed',
          'right:12px',
          'bottom:88px',
          'z-index:9998',
          'padding:6px 11px',
          'border-radius:9999px',
          'font-size:11px',
          'font-weight:800',
          'background:rgba(15,23,42,0.88)',
          'color:#67e8f9',
          'border:1px solid rgba(34,211,238,0.45)',
          'box-shadow:0 6px 20px rgba(0,0,0,0.4)',
          'backdrop-filter:blur(8px)',
          'pointer-events:none'
        ].join(';');
        document.body.appendChild(el);
      }
      if (el) {
        el.textContent = '🌐 ' + (TRANSLATING_LABEL[currentLang] || TRANSLATING_LABEL.en);
        el.style.display = 'block';
      }
    } else if (el) {
      el.style.display = 'none';
    }
  }

  function scheduleAiFlush() {
    if (aiFlushTimer) clearTimeout(aiFlushTimer);
    aiFlushTimer = setTimeout(() => {
      aiFlushTimer = null;
      flushAiQueue();
    }, 140);
  }

  async function flushAiQueue() {
    const lang = currentLang;
    if (lang === 'ja') return;
    const map = aiPendingMap[lang];
    if (!map || map.size === 0) return;

    const jwt = await getSupabaseJwt();
    if (!jwt) {
      // Not authenticated yet; clear queue to avoid unauthenticated requests
      return;
    }

    const entries = Array.from(map.entries());
    map.clear();

    const batches = [];
    let cur = [];
    let curChars = 0;
    for (let i = 0; i < entries.length; i++) {
      const [orig, targets] = entries[i];
      if (aiMemoryCache[lang] && aiMemoryCache[lang][orig]) {
        applyAiResultToTargets(orig, aiMemoryCache[lang][orig], targets, lang);
        continue;
      }
      if (cur.length >= MAX_AI_BATCH_ITEMS || (cur.length > 0 && curChars + orig.length > MAX_AI_BATCH_CHARS)) {
        batches.push(cur);
        cur = [];
        curChars = 0;
      }
      cur.push([orig, targets]);
      curChars += orig.length;
    }
    if (cur.length) batches.push(cur);

    for (const batch of batches) {
      const texts = batch.map((b) => b[0]);
      aiInFlight++;
      updateAiIndicator();
      try {
        const res = await fetch(getWorkerBaseUrl() + '/i18n/translate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + jwt
          },
          body: JSON.stringify({ lang, texts })
        });
        if (res && res.ok) {
          const data = await res.json();
          const trMap = data && data.translations && typeof data.translations === 'object' ? data.translations : null;
          if (trMap) {
            await saveAiCacheEntries(lang, trMap);
            if (currentLang === lang) {
              batch.forEach(([orig, targets]) => {
                const tr = trMap[orig];
                if (typeof tr === 'string' && tr.trim()) {
                  applyAiResultToTargets(orig, tr, targets, lang);
                }
              });
            }
          }
        }
      } catch (_) {
      } finally {
        aiInFlight = Math.max(0, aiInFlight - 1);
        updateAiIndicator();
      }
    }
  }

  function applyAiResultToTargets(orig, translated, targets, lang) {
    if (currentLang !== lang || !targets) return;
    isApplying = true;
    try {
      targets.forEach((rec) => {
        if (!rec) return;
        if (rec.kind === 'text' && rec.node && rec.node.isConnected) {
          const info = origTextMap.get(rec.node);
          if (!info) return;
          const [lead, core, trail] = splitWhitespace(info.orig);
          if (core !== orig) return;
          const nextVal = lead + translated + trail;
          if (rec.node.nodeValue !== nextVal) {
            rec.node.nodeValue = nextVal;
          }
          info.lastTranslated = nextVal;
        } else if (rec.kind === 'attr' && rec.el && rec.el.isConnected) {
          const map = origAttrMap.get(rec.el);
          const info = map && map[rec.attr];
          if (!info) return;
          const [lead, core, trail] = splitWhitespace(info.orig);
          if (core !== orig) return;
          const nextVal = lead + translated + trail;
          if (rec.el.getAttribute(rec.attr) !== nextVal) {
            rec.el.setAttribute(rec.attr, nextVal);
          }
          info.lastTranslated = nextVal;
        }
      });
    } finally {
      isApplying = false;
    }
  }

  function processTextNode(node, lang) {
    if (!node || node.nodeType !== 3) return;
    if (isTextNodeProtected(node)) return;

    const currentVal = node.nodeValue;
    if (!currentVal) return;

    let entry = origTextMap.get(node);
    if (!entry) {
      if (!JP_RE.test(currentVal)) return;
      entry = { orig: currentVal, lastTranslated: null };
      origTextMap.set(node, entry);
    } else if (currentVal !== entry.orig && currentVal !== entry.lastTranslated) {
      // Underlying app updated the text dynamically
      entry.orig = currentVal;
      entry.lastTranslated = null;
    }

    if (lang === 'ja') {
      if (entry.lastTranslated !== null && currentVal === entry.lastTranslated && currentVal !== entry.orig) {
        node.nodeValue = entry.orig;
      }
      entry.lastTranslated = null;
      return;
    }

    const [lead, core, trail] = splitWhitespace(entry.orig);
    if (!core || !JP_RE.test(core)) return;

    const hit = lookupExactOrPattern(core, lang);
    if (hit !== null) {
      const nextVal = lead + hit + trail;
      if (node.nodeValue !== nextVal) {
        node.nodeValue = nextVal;
      }
      entry.lastTranslated = nextVal;
    } else {
      queueAiTranslation(lang, core, { kind: 'text', node });
    }
  }

  function processElementAttrs(el, lang) {
    if (!el || el.nodeType !== 1) return;

    // Handle explicit data-i18n="key"
    const explicitKey = el.getAttribute('data-i18n');
    if (explicitKey && !el.hasAttribute('data-i18n-orig-text')) {
      el.setAttribute('data-i18n-orig-text', el.textContent || '');
    }
    if (explicitKey) {
      let vars = null;
      const rawVars = el.getAttribute('data-i18n-vars');
      if (rawVars) {
        try { vars = JSON.parse(rawVars); } catch (_) { }
      }
      if (lang === 'ja') {
        const orig = el.getAttribute('data-i18n-orig-text');
        if (orig !== null && el.textContent !== orig) el.textContent = orig;
      } else {
        const orig = el.getAttribute('data-i18n-orig-text') || '';
        const tr = t(explicitKey, vars, orig);
        if (tr && el.textContent !== tr) el.textContent = tr;
      }
    }

    // Check attribute protection separately: INPUT/TEXTAREA attributes like placeholder ARE translated
    // unless inside an explicit data-no-i18n user container
    const denyEl = el.closest ? el.closest(NO_TRANSLATE_SELECTOR) : null;
    const allowEl = el.closest ? el.closest('[data-i18n-allow="1"], [data-i18n], [data-i18n-attr]') : null;
    if (denyEl && (!allowEl || allowEl === denyEl || !denyEl.contains(allowEl))) {
      return;
    }

    let attrEntryMap = origAttrMap.get(el);
    for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
      const attr = TRANSLATABLE_ATTRS[i];
      if (!el.hasAttribute(attr)) continue;
      const val = el.getAttribute(attr);
      if (!val) continue;

      let info = attrEntryMap && attrEntryMap[attr];
      if (!info) {
        if (!JP_RE.test(val)) continue;
        if (!attrEntryMap) {
          attrEntryMap = Object.create(null);
          origAttrMap.set(el, attrEntryMap);
        }
        info = { orig: val, lastTranslated: null };
        attrEntryMap[attr] = info;
      } else if (val !== info.orig && val !== info.lastTranslated) {
        info.orig = val;
        info.lastTranslated = null;
      }

      if (lang === 'ja') {
        if (info.lastTranslated !== null && val === info.lastTranslated && val !== info.orig) {
          el.setAttribute(attr, info.orig);
        }
        info.lastTranslated = null;
        continue;
      }

      const [lead, core, trail] = splitWhitespace(info.orig);
      if (!core || !JP_RE.test(core)) continue;
      const hit = lookupExactOrPattern(core, lang);
      if (hit !== null) {
        const nextVal = lead + hit + trail;
        if (val !== nextVal) el.setAttribute(attr, nextVal);
        info.lastTranslated = nextVal;
      } else {
        queueAiTranslation(lang, core, { kind: 'attr', el, attr });
      }
    }
  }

  function translateSubtree(root) {
    if (!root) return;
    const lang = currentLang;
    isApplying = true;
    try {
      if (root.nodeType === 3) {
        processTextNode(root, lang);
        return;
      }
      if (root.nodeType !== 1 && root.nodeType !== 9) return;
      const rootEl = root.nodeType === 9 ? root.documentElement : root;
      if (!rootEl) return;

      processElementAttrs(rootEl, lang);

      const walker = document.createTreeWalker(
        rootEl,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        null
      );
      let node = walker.nextNode();
      while (node) {
        if (node.nodeType === 1) {
          processElementAttrs(node, lang);
        } else if (node.nodeType === 3) {
          processTextNode(node, lang);
        }
        node = walker.nextNode();
      }
    } finally {
      isApplying = false;
    }
  }

  function applyLegalPage(legalDict) {
    const legalNodes = document.querySelectorAll('[data-legal-key]');
    if (!legalNodes.length) return;
    isApplying = true;
    try {
      legalNodes.forEach((el) => {
        const key = el.getAttribute('data-legal-key');
        if (!key) return;
        if (!el.hasAttribute('data-legal-orig-html')) {
          el.setAttribute('data-legal-orig-html', el.innerHTML);
        }
        if (currentLang === 'ja' || !legalDict || !legalDict[key]) {
          const origHtml = el.getAttribute('data-legal-orig-html');
          if (origHtml !== null && el.innerHTML !== origHtml) {
            el.innerHTML = origHtml;
          }
        } else {
          el.innerHTML = legalDict[key];
        }
      });
      document.querySelectorAll('.en-note').forEach((box) => {
        box.style.display = currentLang === 'ja' ? '' : 'none';
      });
    } finally {
      isApplying = false;
    }
  }

  function scheduleMutationFlush() {
    if (mutationTimer !== null) return;
    const raf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (fn) => setTimeout(fn, 16);
    mutationTimer = raf(() => {
      mutationTimer = null;
      const roots = Array.from(pendingRoots);
      pendingRoots.clear();
      if (!roots.length) return;
      for (let i = 0; i < roots.length; i++) {
        const r = roots[i];
        if (r && (r.isConnected || r === document || r === document.documentElement)) {
          translateSubtree(r);
        }
      }
    });
  }

  function syncObserverState() {
    if (typeof MutationObserver === 'undefined' || !document.documentElement) return;
    if (currentLang === 'ja') {
      if (observerActive && domObserver) {
        domObserver.disconnect();
        observerActive = false;
      }
      pendingRoots.clear();
      if (mutationTimer !== null) {
        if (typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(mutationTimer);
        } else {
          clearTimeout(mutationTimer);
        }
        mutationTimer = null;
      }
      return;
    }
    if (!domObserver) {
      domObserver = new MutationObserver((mutations) => {
        if (isApplying) return;
        if (currentLang === 'ja') return;
        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          if (m.type === 'childList') {
            m.addedNodes.forEach((n) => {
              if (n.nodeType === 1 || n.nodeType === 3) pendingRoots.add(n);
            });
          } else if (m.type === 'characterData') {
            if (m.target && m.target.nodeType === 3) pendingRoots.add(m.target);
          } else if (m.type === 'attributes') {
            if (m.target && m.target.nodeType === 1) pendingRoots.add(m.target);
          }
        }
        if (pendingRoots.size > 0) {
          scheduleMutationFlush();
        }
      });
    }
    if (!observerActive) {
      domObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: TRANSLATABLE_ATTRS
      });
      observerActive = true;
    }
  }

  function startObserver() {
    syncObserverState();
  }

  function populateSelectOptions(sel) {
    if (!sel) return;
    if (sel.getAttribute('data-i18n-populated') === currentLang) {
      sel.value = currentPref;
      return;
    }
    const prev = currentPref;
    sel.innerHTML = '';
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    const detected = detectBrowserLang();
    const detectedInfo = getLangInfo(detected);
    autoOpt.textContent = '🌐 ' + (AUTO_LABEL[currentLang] || AUTO_LABEL.en) + ' · ' + detectedInfo.native;
    sel.appendChild(autoOpt);

    SUPPORTED_LANGS.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.code;
      opt.textContent = item.flag + ' ' + item.native;
      sel.appendChild(opt);
    });
    sel.value = prev;
    sel.setAttribute('data-i18n-populated', currentLang);
  }

  function syncSelectorUIs() {
    ['auth-lang-select', 'standalone-lang-select'].forEach((id) => {
      const sel = document.getElementById(id);
      if (sel) populateSelectOptions(sel);
    });

    const settingsGrid = document.getElementById('settings-lang-grid');
    if (settingsGrid) {
      if (!settingsGrid.getAttribute('data-i18n-built')) {
        settingsGrid.setAttribute('data-i18n-built', '1');
        settingsGrid.setAttribute('data-no-i18n', '1');
        settingsGrid.innerHTML = '';
        const autoBtn = document.createElement('button');
        autoBtn.type = 'button';
        autoBtn.id = 'lang-btn-auto';
        autoBtn.className = 'theme-choice-btn';
        autoBtn.setAttribute('data-lang-choice', 'auto');
        autoBtn.onclick = () => setLanguage('auto');
        autoBtn.innerHTML = '<span class="theme-choice-title" id="lang-btn-auto-title">🌐 Auto</span><span class="theme-choice-sub" id="lang-btn-auto-sub"></span>';
        settingsGrid.appendChild(autoBtn);

        SUPPORTED_LANGS.forEach((item) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.id = 'lang-btn-' + item.code;
          btn.className = 'theme-choice-btn';
          btn.setAttribute('data-lang-choice', item.code);
          btn.onclick = () => setLanguage(item.code);
          btn.innerHTML = '<span class="theme-choice-title">' + item.flag + ' ' + item.native + '</span>'
            + '<span class="theme-choice-sub">' + item.en + '</span>';
          settingsGrid.appendChild(btn);
        });
      }

      const autoTitle = document.getElementById('lang-btn-auto-title');
      if (autoTitle) {
        autoTitle.textContent = '🌐 ' + (AUTO_LABEL[currentLang] || AUTO_LABEL.en);
      }
      const autoSub = document.getElementById('lang-btn-auto-sub');
      if (autoSub) {
        autoSub.textContent = getLangInfo(detectBrowserLang()).native;
      }

      settingsGrid.querySelectorAll('[data-lang-choice]').forEach((btn) => {
        const val = btn.getAttribute('data-lang-choice');
        const active = val === currentPref;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.classList.toggle('is-active', active);
      });
    }

    const statusEl = document.getElementById('settings-language-status');
    if (statusEl) {
      const info = getLangInfo(currentLang);
      statusEl.setAttribute('data-no-i18n', '1');
      if (currentPref === 'auto') {
        statusEl.textContent = (AUTO_LABEL[currentLang] || AUTO_LABEL.en) + ' → ' + info.flag + ' ' + info.native;
      } else {
        statusEl.textContent = info.flag + ' ' + info.native + ' (' + info.en + ')';
      }
    }
  }

  function applyDocumentLangMeta(lang) {
    try {
      document.documentElement.lang = getLangInfo(lang).bcp47;
      document.documentElement.dataset.lang = lang;
    } catch (_) { }
  }

  async function setLanguage(pref, opts) {
    const options = opts || {};
    const normalized = normalizePref(pref);
    const resolved = resolveLang(normalized);
    const prevLang = currentLang;
    const prevPref = currentPref;

    currentPref = normalized;
    currentLang = resolved;

    try { localStorage.setItem(STORAGE_KEY, normalized); } catch (_) { }
    applyDocumentLangMeta(resolved);
    ensureScriptFont(resolved);

    if (resolved !== 'ja') {
      await Promise.all([
        loadDict(resolved),
        hydrateAiCacheFromIdb(resolved)
      ]);
      if (document.querySelector('[data-legal-key]')) {
        const legal = await loadLegalDict(resolved);
        applyLegalPage(legal);
      }
    } else if (document.querySelector('[data-legal-key]')) {
      applyLegalPage(null);
    }

    if (document.body) {
      translateSubtree(document.body);
      if (document.title) {
        if (!document.documentElement.hasAttribute('data-i18n-orig-title')) {
          document.documentElement.setAttribute('data-i18n-orig-title', document.title);
        }
        const origTitle = document.documentElement.getAttribute('data-i18n-orig-title') || document.title;
        document.title = resolved === 'ja' ? origTitle : translateText(origTitle);
      }
    }

    syncSelectorUIs();
    syncObserverState();
    updateAiIndicator();

    if (!options.fromSync && !options.silentSync && typeof window.touchAppPrefKey === 'function') {
      try { window.touchAppPrefKey(STORAGE_KEY); } catch (_) { }
    }

    if (!options.silentEvent && (prevLang !== resolved || prevPref !== normalized || options.forceEvent)) {
      try {
        window.dispatchEvent(new CustomEvent('dump:language-changed', {
          detail: { lang: resolved, pref: normalized, bcp47: getBcp47() }
        }));
      } catch (_) { }
    }

    return resolved;
  }

  function retranslate(root) {
    if (currentLang === 'ja') return;
    const target = root || document.body;
    if (target) translateSubtree(target);
  }

  function formatDate(input, options) {
    try {
      const d = input instanceof Date ? input : new Date(input);
      if (Number.isNaN(d.getTime())) return String(input || '');
      return d.toLocaleString(getBcp47(), options);
    } catch (_) {
      return String(input || '');
    }
  }

  function formatDateOnly(input, options) {
    try {
      const d = input instanceof Date ? input : new Date(input);
      if (Number.isNaN(d.getTime())) return String(input || '');
      return d.toLocaleDateString(getBcp47(), options);
    } catch (_) {
      return String(input || '');
    }
  }

  function formatTimeOnly(input, options) {
    try {
      const d = input instanceof Date ? input : new Date(input);
      if (Number.isNaN(d.getTime())) return String(input || '');
      return d.toLocaleTimeString(getBcp47(), options);
    } catch (_) {
      return String(input || '');
    }
  }

  function installDialogWrappers() {
    if (window.__dumpI18nDialogsWrapped) return;
    window.__dumpI18nDialogsWrapped = true;
    const origAlert = typeof window.alert === 'function' ? window.alert.bind(window) : null;
    const origConfirm = typeof window.confirm === 'function' ? window.confirm.bind(window) : null;
    if (origAlert) {
      window.alert = function (msg) {
        const out = currentLang === 'ja' ? msg : translateText(msg == null ? '' : String(msg));
        return origAlert(out);
      };
    }
    if (origConfirm) {
      window.confirm = function (msg) {
        const out = currentLang === 'ja' ? msg : translateText(msg == null ? '' : String(msg));
        return origConfirm(out);
      };
    }
  }

  // Initialize synchronously for pref/meta, then fetch dict & translate DOM
  currentPref = readStoredPref();
  currentLang = resolveLang(currentPref);
  applyDocumentLangMeta(currentLang);
  ensureScriptFont(currentLang);
  installDialogWrappers();

  const initPromise = (async function bootstrapI18n() {
    if (currentLang !== 'ja') {
      await Promise.all([
        loadDict(currentLang),
        hydrateAiCacheFromIdb(currentLang)
      ]);
    }
    const run = async () => {
      if (document.querySelector('[data-legal-key]') && currentLang !== 'ja') {
        const legal = await loadLegalDict(currentLang);
        applyLegalPage(legal);
      }
      if (currentLang !== 'ja' && document.body) {
        translateSubtree(document.body);
        if (document.title) {
          document.documentElement.setAttribute('data-i18n-orig-title', document.title);
          document.title = translateText(document.title);
        }
      }
      syncSelectorUIs();
      startObserver();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => { run(); }, { once: true });
    } else {
      await run();
    }
  })();

  // Re-run pending translations once user signs in (so Tier 3 AI cache/Worker becomes available)
  window.addEventListener('dump:auth-ready', () => {
    if (currentLang !== 'ja' && document.body) {
      translateSubtree(document.body);
      flushAiQueue();
    }
  });

  window.dumpI18n = {
    STORAGE_KEY,
    SUPPORTED_LANGS,
    normalizePref,
    detectBrowserLang,
    resolveLang,
    getPref,
    getLang,
    getBcp47,
    getLangInfo,
    setLanguage,
    retranslate,
    t,
    translateText,
    formatDate,
    formatDateOnly,
    formatTimeOnly,
    syncSelectorUIs,
    flushAiQueue,
    ready: initPromise
  };

  window.dumpT = t;
})();
