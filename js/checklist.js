// ==========================================
// チェックリスト (Checklist) モジュール
// ==========================================
(function () {
  const CHECKLIST_DATA_KEY = 'dump_checklist_data_v1';
  const CHECKLIST_UPDATED_AT_KEY = 'dump_checklist_updated_at';
  const CHECKLIST_DIRTY_KEY = 'dump_checklist_dirty';
  const CHECKLIST_ACTIVE_ID_KEY = 'dump_checklist_active_id_v1';
  const CHECKLIST_GENRE_FILTER_KEY = 'dump_checklist_genre_filter_v1';
  const CHECKLIST_TYPE_FILTER_KEY = 'dump_checklist_type_filter_v1';
  const CHECKLIST_CLOUD_FOLDER = '__SYSTEM__';
  const CHECKLIST_CLOUD_FILE = 'checklist_data';

  const CHECKLIST_PRESET_GENRES = [
    { name: '買い物', emoji: '🛒', badge: 'bg-amber-500/15 text-amber-400 border-amber-500/35' },
    { name: '持ち物', emoji: '🎒', badge: 'bg-sky-500/15 text-sky-400 border-sky-500/35' },
    { name: 'ルーティン', emoji: '🔁', badge: 'bg-violet-500/15 text-violet-400 border-violet-500/35' },
    { name: '家事', emoji: '🏠', badge: 'bg-teal-500/15 text-teal-400 border-teal-500/35' },
    { name: '仕事', emoji: '💼', badge: 'bg-blue-500/15 text-blue-400 border-blue-500/35' },
    { name: '旅行', emoji: '✈️', badge: 'bg-rose-500/15 text-rose-400 border-rose-500/35' },
    { name: 'その他', emoji: '📌', badge: 'bg-slate-500/15 text-slate-400 border-slate-500/35' }
  ];
  const CHECKLIST_CUSTOM_BADGE = 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35';

  const CHECKLIST_STARTER_PACK = [
    {
      title: 'いつもの買い物リスト',
      genre: '買い物',
      isMaster: true,
      items: [
        { text: '牛乳', checked: false, memo: '' },
        { text: '卵', checked: false, memo: '' },
        { text: '食パン', checked: false, memo: '' },
        { text: '鶏むね肉', checked: false, memo: '' },
        { text: '野菜（キャベツ・トマト）', checked: false, memo: '' },
        { text: 'プロテイン・サプリ補充確認', checked: false, memo: '' }
      ]
    },
    {
      title: '外出前チェック',
      genre: '持ち物',
      isMaster: true,
      items: [
        { text: 'スマートフォン', checked: false, memo: '' },
        { text: '財布・カード', checked: false, memo: '' },
        { text: '鍵', checked: false, memo: '' },
        { text: 'イヤホン', checked: false, memo: '' },
        { text: 'モバイルバッテリー', checked: false, memo: '' }
      ]
    }
  ];

  let checklistLists = [];
  let checklistCustomGenres = [];
  let checklistLoaded = false;
  let checklistStoreReady = false;
  let checklistDirty = false;
  let checklistLocalEditGen = 0;
  let checklistCloudTimer = null;
  let checklistSyncPromise = null;

  let activeChecklistId = '';
  let checklistTypeFilter = 'all'; // 'all' | 'master' | 'normal'
  let checklistGenreFilter = 'すべて';
  let checklistSearchQuery = '';

  // モーダル編集用の一時状態
  let modalChecklistGenre = '買い物';
  let modalChecklistItems = [];

  try {
    checklistDirty = localStorage.getItem(CHECKLIST_DIRTY_KEY) === '1';
    const savedActive = localStorage.getItem(CHECKLIST_ACTIVE_ID_KEY);
    if (savedActive) activeChecklistId = String(savedActive);
    const savedGenre = localStorage.getItem(CHECKLIST_GENRE_FILTER_KEY);
    if (savedGenre) checklistGenreFilter = String(savedGenre);
    const savedType = localStorage.getItem(CHECKLIST_TYPE_FILTER_KEY);
    if (savedType === 'all' || savedType === 'master' || savedType === 'normal') {
      checklistTypeFilter = savedType;
    }
  } catch (_) { }

  function escapeChecklistHtml(str) {
    if (str == null) return '';
    if (typeof escapeHtmlText === 'function') return escapeHtmlText(str);
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function genChecklistId(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function isPresetGenre(name) {
    return CHECKLIST_PRESET_GENRES.some((g) => g.name === name);
  }

  function normalizeGenreName(raw) {
    const s = String(raw || '').trim().slice(0, 24);
    if (!s || s === 'すべて') return 'その他';
    return s;
  }

  function normalizeCustomGenres(arr, lists) {
    const set = new Set();
    if (Array.isArray(arr)) {
      arr.forEach((raw) => {
        const name = String(raw || '').trim().slice(0, 24);
        if (name && name !== 'すべて' && !isPresetGenre(name)) set.add(name);
      });
    }
    if (Array.isArray(lists)) {
      lists.forEach((list) => {
        if (list && list.genre && list.genre !== 'すべて' && !isPresetGenre(list.genre)) {
          set.add(list.genre);
        }
      });
    }
    return Array.from(set);
  }

  function getAllChecklistGenres() {
    const names = CHECKLIST_PRESET_GENRES.map((g) => g.name);
    checklistCustomGenres.forEach((g) => {
      if (!names.includes(g)) names.push(g);
    });
    return names;
  }

  function getGenreMeta(name) {
    const found = CHECKLIST_PRESET_GENRES.find((g) => g.name === name);
    if (found) return found;
    return {
      name: name || 'その他',
      emoji: '🏷️',
      badge: CHECKLIST_CUSTOM_BADGE
    };
  }

  function normalizeChecklistQuantity(val) {
    if (val === '' || val === null || val === undefined) return 0;
    const n = parseInt(val, 10);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(999, n);
  }

  function parseChecklistLineWithQuantity(line) {
    const trimmed = String(line || '').trim();
    const m = trimmed.match(/^(.*?)\s*[×xX*]\s*(\d{1,3})$/);
    if (m && m[1].trim()) {
      const q = normalizeChecklistQuantity(m[2]);
      if (q > 0) {
        return { text: m[1].trim().slice(0, 200), quantity: q };
      }
    }
    return { text: trimmed.slice(0, 200), quantity: 0 };
  }

  function applyQuantityChangeToItem(item, nextQty, prevQtyOverride) {
    const prevQty = prevQtyOverride !== undefined
      ? normalizeChecklistQuantity(prevQtyOverride)
      : normalizeChecklistQuantity(item && item.quantity);
    const qty = normalizeChecklistQuantity(nextQty);
    if (qty === 0) {
      return { quantity: 0, checkedCount: 0, checked: !!(item && item.checked) };
    }
    if (prevQty === 0) {
      const cc = (item && item.checked) ? qty : 0;
      return { quantity: qty, checkedCount: cc, checked: cc >= qty };
    }
    const cc = Math.max(0, Math.min(qty, parseInt(item && item.checkedCount, 10) || 0));
    return { quantity: qty, checkedCount: cc, checked: cc >= qty };
  }

  function normalizeChecklistItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const text = String(raw.text != null ? raw.text : '').trim();
    if (!text) return null;
    const quantity = normalizeChecklistQuantity(raw.quantity);
    let checkedCount = 0;
    let checked = !!raw.checked;
    if (quantity > 0) {
      if (raw.checkedCount != null) {
        checkedCount = Math.max(0, Math.min(quantity, parseInt(raw.checkedCount, 10) || 0));
      } else {
        checkedCount = raw.checked ? quantity : 0;
      }
      checked = checkedCount >= quantity;
    }
    return {
      id: String(raw.id || genChecklistId('cli')),
      text: text.slice(0, 200),
      checked,
      quantity,
      checkedCount,
      memo: String(raw.memo || '').trim().slice(0, 200)
    };
  }

  function normalizeChecklist(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title != null ? raw.title : '').trim();
    if (!title) return null;
    const nowIso = new Date().toISOString();
    const items = Array.isArray(raw.items)
      ? raw.items.map(normalizeChecklistItem).filter(Boolean)
      : [];
    return {
      id: String(raw.id || genChecklistId('cl')),
      title: title.slice(0, 80),
      genre: normalizeGenreName(raw.genre),
      isMaster: raw.isMaster === undefined ? true : !!raw.isMaster,
      items,
      createdAt: raw.createdAt || nowIso,
      updatedAt: raw.updatedAt || nowIso
    };
  }

  function sortChecklists(list) {
    return list.slice().sort((a, b) => {
      const ua = String(a.updatedAt || a.createdAt || '');
      const ub = String(b.updatedAt || b.createdAt || '');
      return ub.localeCompare(ua);
    });
  }

  function setChecklistSyncStatus(text, tone = 'normal') {
    const el = document.getElementById('checklist-sync-status');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'text-[10px] font-bold mt-0.5 min-h-[14px] truncate '
      + (tone === 'error' ? 'text-rose-400' : tone === 'ok' ? 'text-emerald-400' : 'checklist-muted');
  }

  function notifyChecklistToast(msg) {
    if (typeof showToast === 'function') {
      try { showToast(msg); } catch (_) { }
    }
    setChecklistSyncStatus(msg, 'ok');
  }

  function checklistLocalUpdatedAtMs() {
    try {
      const v = localStorage.getItem(CHECKLIST_UPDATED_AT_KEY);
      if (!v) return 0;
      const ms = new Date(v).getTime();
      return Number.isFinite(ms) ? ms : 0;
    } catch (_) {
      return 0;
    }
  }

  function markChecklistDirty() {
    checklistDirty = true;
    checklistLocalEditGen += 1;
    try { localStorage.setItem(CHECKLIST_DIRTY_KEY, '1'); } catch (_) { }
  }

  function clearChecklistDirty() {
    checklistDirty = false;
    try { localStorage.removeItem(CHECKLIST_DIRTY_KEY); } catch (_) { }
  }

  function touchChecklistUpdatedAt() {
    try { localStorage.setItem(CHECKLIST_UPDATED_AT_KEY, new Date().toISOString()); } catch (_) { }
  }

  function persistActiveChecklistId() {
    try {
      if (activeChecklistId) {
        localStorage.setItem(CHECKLIST_ACTIVE_ID_KEY, activeChecklistId);
      } else {
        localStorage.removeItem(CHECKLIST_ACTIVE_ID_KEY);
      }
    } catch (_) { }
  }

  function loadChecklistFromLocal() {
    try {
      const raw = localStorage.getItem(CHECKLIST_DATA_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && Array.isArray(parsed.lists)) {
        checklistLists = sortChecklists(parsed.lists.map(normalizeChecklist).filter(Boolean));
        checklistCustomGenres = normalizeCustomGenres(parsed.customGenres, checklistLists);
      } else if (Array.isArray(parsed)) {
        checklistLists = sortChecklists(parsed.map(normalizeChecklist).filter(Boolean));
        checklistCustomGenres = normalizeCustomGenres([], checklistLists);
      } else {
        checklistLists = [];
        checklistCustomGenres = [];
      }
    } catch (_) {
      checklistLists = [];
      checklistCustomGenres = [];
    }
    if (activeChecklistId && !checklistLists.some((l) => l.id === activeChecklistId)) {
      activeChecklistId = '';
      persistActiveChecklistId();
    }
    checklistLoaded = true;
  }

  function saveChecklistToLocal(options = {}) {
    const touch = options.touch !== false;
    const queueCloud = options.queueCloud !== false;
    checklistCustomGenres = normalizeCustomGenres(checklistCustomGenres, checklistLists);
    try {
      localStorage.setItem(CHECKLIST_DATA_KEY, JSON.stringify({
        lists: checklistLists,
        customGenres: checklistCustomGenres
      }));
    } catch (e) {
      console.warn('Checklist localStorage write failed:', e);
    }
    if (touch) {
      touchChecklistUpdatedAt();
      markChecklistDirty();
    }
    if (queueCloud) queueChecklistCloudSync();
  }

  async function ensureChecklistStore() {
    if (checklistStoreReady || typeof callAPI !== 'function') return;
    await callAPI('addConfigRecord', {
      folder: CHECKLIST_CLOUD_FOLDER,
      file: CHECKLIST_CLOUD_FILE
    }, { silent: true });
    checklistStoreReady = true;
  }

  function parseCloudChecklistSnapshot(row) {
    if (!row || row.content == null) return null;
    try {
      const payload = JSON.parse(row.content);
      if (!payload || !Array.isArray(payload.lists)) return null;
      const updatedAt = new Date(payload.updatedAt || 0).getTime();
      if (!Number.isFinite(updatedAt)) return null;
      const lists = sortChecklists(payload.lists.map(normalizeChecklist).filter(Boolean));
      const customGenres = normalizeCustomGenres(payload.customGenres, lists);
      return {
        cloudId: row.id != null ? String(row.id) : '',
        lists,
        customGenres,
        updatedAt,
        updatedAtIso: new Date(updatedAt).toISOString()
      };
    } catch (_) {
      return null;
    }
  }

  async function fetchCloudChecklistSnapshot() {
    if (typeof callAPI !== 'function') return null;
    const items = await callAPI('getFolderFileItems', {
      folder: CHECKLIST_CLOUD_FOLDER,
      file: CHECKLIST_CLOUD_FILE
    }, { silent: true });
    if (!Array.isArray(items) || !items.length) return null;
    const parsed = items.map(parseCloudChecklistSnapshot).filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (!parsed.length) return null;
    parsed[0].extraIds = parsed.slice(1).map((p) => p.cloudId).filter(Boolean);
    return parsed[0];
  }

  function applyChecklistDataFromCloud(snap) {
    if (!snap) return false;
    checklistLists = snap.lists;
    checklistCustomGenres = snap.customGenres;
    checklistLoaded = true;
    if (activeChecklistId && !checklistLists.some((l) => l.id === activeChecklistId)) {
      activeChecklistId = '';
      persistActiveChecklistId();
    }
    saveChecklistToLocal({ touch: false, queueCloud: false });
    try {
      if (snap.updatedAtIso) localStorage.setItem(CHECKLIST_UPDATED_AT_KEY, snap.updatedAtIso);
    } catch (_) { }
    clearChecklistDirty();
    return true;
  }

  async function publishChecklistData(prefetched, options = {}) {
    if (typeof callAPI !== 'function') return;
    await ensureChecklistStore();
    let localUpdatedAt = checklistLocalUpdatedAtMs();
    if (!localUpdatedAt) {
      const nowIso = new Date().toISOString();
      try { localStorage.setItem(CHECKLIST_UPDATED_AT_KEY, nowIso); } catch (_) { }
      localUpdatedAt = new Date(nowIso).getTime();
    }
    const existing = prefetched === undefined ? await fetchCloudChecklistSnapshot() : prefetched;
    if (existing && existing.updatedAt > localUpdatedAt && !checklistDirty) {
      if (applyChecklistDataFromCloud(existing)) renderChecklistAll();
      return;
    }
    const updatedAt = new Date(Math.max(localUpdatedAt, Date.now())).toISOString();
    try { localStorage.setItem(CHECKLIST_UPDATED_AT_KEY, updatedAt); } catch (_) { }
    const payload = JSON.stringify({
      v: 1,
      updatedAt,
      lists: checklistLists,
      customGenres: checklistCustomGenres
    });
    const keepalive = options.keepalive === true;
    if (typeof upsertSystemSnapshotRecord === 'function') {
      await upsertSystemSnapshotRecord({
        cloudId: existing && existing.cloudId,
        extraIds: existing && existing.extraIds,
        folder: CHECKLIST_CLOUD_FOLDER,
        file: CHECKLIST_CLOUD_FILE,
        content: payload,
        keepalive
      });
    } else {
      const res = await callAPI('addDataRecord', {
        folder: CHECKLIST_CLOUD_FOLDER,
        file: CHECKLIST_CLOUD_FILE,
        content: payload
      }, { silent: true, keepalive });
      if (!res || !res.success) throw new Error('checklist_sync_failed');
    }
    clearChecklistDirty();
  }

  function queueChecklistCloudSync() {
    if (checklistCloudTimer) clearTimeout(checklistCloudTimer);
    setChecklistSyncStatus('保存中…');
    checklistCloudTimer = setTimeout(() => {
      checklistCloudTimer = null;
      publishChecklistData()
        .then(() => {
          const t = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
          setChecklistSyncStatus('同期済み ' + t, 'ok');
        })
        .catch(() => {
          setChecklistSyncStatus('オフライン（端末に保存済み）', 'error');
        });
    }, 300);
  }

  function flushChecklistCloudSyncNow() {
    if (!checklistDirty && !checklistCloudTimer) return;
    if (checklistCloudTimer) {
      clearTimeout(checklistCloudTimer);
      checklistCloudTimer = null;
    }
    if (typeof callAPI !== 'function') return;
    publishChecklistData(undefined, { keepalive: true }).catch(() => { });
  }

  async function syncChecklistData(options = {}) {
    if (typeof callAPI !== 'function') return null;
    if (!checklistLoaded) loadChecklistFromLocal();
    const wantRender = options.render !== false;
    if (checklistSyncPromise) {
      try { await checklistSyncPromise; } catch (_) { }
      if (wantRender) renderChecklistAll();
      return;
    }
    const btn = document.getElementById('checklist-sync-btn');
    if (btn) btn.classList.add('is-syncing');
    if (wantRender) setChecklistSyncStatus('同期中…');
    checklistSyncPromise = (async () => {
      const startGen = checklistLocalEditGen;
      let cloud = null;
      try { cloud = await fetchCloudChecklistSnapshot(); } catch (_) { cloud = null; }
      const editedDuringFetch = checklistLocalEditGen !== startGen;
      const localUpdatedAt = checklistLocalUpdatedAtMs();
      if (checklistDirty || editedDuringFetch) {
        await publishChecklistData(cloud);
      } else if (cloud && (!localUpdatedAt || cloud.updatedAt > localUpdatedAt)) {
        if (applyChecklistDataFromCloud(cloud) && wantRender) renderChecklistAll();
      } else if (!cloud && (checklistLists.length || checklistCustomGenres.length || localUpdatedAt > 0)) {
        await publishChecklistData(null);
      }
      const t = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
      setChecklistSyncStatus('同期済み ' + t, 'ok');
    })();
    try {
      await checklistSyncPromise;
    } catch (_) {
      setChecklistSyncStatus('オフライン（端末のみ）', 'error');
    } finally {
      if (btn) btn.classList.remove('is-syncing');
      checklistSyncPromise = null;
    }
  }

  // ページを閉じる・バックグラウンド移行時に保留中のクラウド同期を即座に送信
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushChecklistCloudSyncNow();
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      flushChecklistCloudSyncNow();
    });
  }

  // ==========================================
  // データ操作ヘルパー
  // ==========================================
  function findChecklistById(id) {
    return checklistLists.find((l) => l.id === id) || null;
  }

  function getChecklistStats(list) {
    const items = Array.isArray(list && list.items) ? list.items : [];
    const total = items.length;
    const checked = items.filter((it) => !!it.checked).length;
    const inProgress = items.filter((it) => !it.checked && it.quantity > 0 && it.checkedCount > 0).length;
    const hasAnyProgress = checked > 0 || inProgress > 0;
    const pct = total > 0 ? Math.round((checked / total) * 100) : 0;
    return { total, checked, inProgress, hasAnyProgress, pct, allDone: total > 0 && checked === total };
  }

  function getFilteredChecklists() {
    const q = checklistSearchQuery.trim().toLowerCase();
    return checklistLists.filter((list) => {
      if (checklistTypeFilter === 'master' && !list.isMaster) return false;
      if (checklistTypeFilter === 'normal' && list.isMaster) return false;
      if (checklistGenreFilter !== 'すべて' && list.genre !== checklistGenreFilter) return false;
      if (q) {
        const hitTitle = list.title.toLowerCase().includes(q);
        const hitGenre = list.genre.toLowerCase().includes(q);
        const hitItem = list.items.some((it) => it.text.toLowerCase().includes(q) || (it.memo && it.memo.toLowerCase().includes(q)));
        if (!hitTitle && !hitGenre && !hitItem) return false;
      }
      return true;
    });
  }

  // ==========================================
  // レンダリング
  // ==========================================
  function renderChecklistHeaderFilters() {
    // 種別セグメント
    ['all', 'master', 'normal'].forEach((t) => {
      const btn = document.getElementById('checklist-type-' + t);
      if (!btn) return;
      const active = checklistTypeFilter === t;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    // サマリーバッジ
    const badgeEl = document.getElementById('checklist-summary-badge');
    if (badgeEl) {
      const masterCount = checklistLists.filter((l) => l.isMaster).length;
      badgeEl.textContent = checklistLists.length + '件（マスター' + masterCount + '）';
    }

    // 検索クリアボタン
    const clearBtn = document.getElementById('checklist-search-clear');
    if (clearBtn) {
      clearBtn.classList.toggle('hidden', !checklistSearchQuery.trim());
    }

    // ジャンルフィルターチップ
    const genreWrap = document.getElementById('checklist-genre-filters');
    if (!genreWrap) return;

    const genreCounts = {};
    checklistLists.forEach((l) => {
      if (checklistTypeFilter === 'master' && !l.isMaster) return;
      if (checklistTypeFilter === 'normal' && l.isMaster) return;
      genreCounts[l.genre] = (genreCounts[l.genre] || 0) + 1;
    });
    const totalVisible = Object.values(genreCounts).reduce((a, b) => a + b, 0);

    const allGenres = getAllChecklistGenres();
    // 選択中ジャンルが消えていたらリセット
    if (checklistGenreFilter !== 'すべて' && !allGenres.includes(checklistGenreFilter)) {
      checklistGenreFilter = 'すべて';
      try { localStorage.setItem(CHECKLIST_GENRE_FILTER_KEY, checklistGenreFilter); } catch (_) { }
    }

    const chips = [
      '<button type="button" onclick="setChecklistGenreFilter(\'すべて\')" class="checklist-chip shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black border transition active:scale-95 '
      + (checklistGenreFilter === 'すべて' ? 'is-selected' : 'checklist-subcard checklist-muted') + '">'
      + 'すべて (' + totalVisible + ')</button>'
    ];

    allGenres.forEach((gName) => {
      const count = genreCounts[gName] || 0;
      const isSelected = checklistGenreFilter === gName;
      if (count === 0 && !isSelected) return;
      const meta = getGenreMeta(gName);
      chips.push(
        '<button type="button" onclick="setChecklistGenreFilter(\'' + escapeChecklistHtml(gName).replace(/'/g, '&#39;') + '\')" '
        + 'class="checklist-chip shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black border transition active:scale-95 flex items-center gap-1 '
        + (isSelected ? 'is-selected' : 'checklist-subcard checklist-muted') + '">'
        + '<span>' + escapeChecklistHtml(meta.emoji) + '</span>'
        + '<span>' + escapeChecklistHtml(gName) + '</span>'
        + '<span class="opacity-75">(' + count + ')</span>'
        + '</button>'
      );
    });

    chips.push(
      '<button type="button" onclick="openChecklistGenresModal()" '
      + 'class="shrink-0 px-2.5 py-1.5 rounded-full text-[11px] font-extrabold border border-dashed border-slate-500/40 checklist-muted hover:opacity-100 transition active:scale-95">'
      + '🏷️ ジャンル管理</button>'
    );

    genreWrap.innerHTML = chips.join('');
  }

  function renderChecklistCardHtml(list) {
    const meta = getGenreMeta(list.genre);
    const stats = getChecklistStats(list);
    const previewItems = list.items.slice(0, 3);
    const remainCount = Math.max(0, list.items.length - previewItems.length);
    const safeId = escapeChecklistHtml(list.id).replace(/'/g, '&#39;');

    const previewHtml = previewItems.length
      ? '<div class="space-y-1 pt-1">' + previewItems.map((it) => {
        const qty = it.quantity || 0;
        const cc = qty > 0 ? Math.max(0, Math.min(qty, it.checkedCount || 0)) : 0;
        const isPartial = !it.checked && qty > 0 && cc > 0;
        const qtyLabel = qty > 0
          ? ((qty >= 2 && cc > 0) ? (cc + '/' + qty) : ('×' + qty))
          : '';
        return '<div class="flex items-center gap-2 text-xs">'
          + '<span class="w-4 h-4 rounded-md border flex items-center justify-center text-[10px] font-black shrink-0 '
          + (it.checked
            ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-400'
            : isPartial
              ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-400'
              : 'border-slate-500/40 checklist-subtle') + '">'
          + (it.checked ? '✓' : (isPartial ? cc : '')) + '</span>'
          + '<span class="truncate flex-1 ' + (it.checked ? 'line-through opacity-50' : '') + '">' + escapeChecklistHtml(it.text) + '</span>'
          + (qtyLabel
            ? '<span class="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums '
            + (it.checked
              ? 'bg-emerald-500/15 text-emerald-400'
              : isPartial
                ? 'bg-cyan-500/15 text-cyan-400'
                : 'checklist-subcard checklist-muted') + '">' + qtyLabel + '</span>'
            : '')
          + '</div>';
      }).join('')
        + (remainCount > 0 ? '<p class="text-[10px] checklist-subtle pl-6 font-bold">ほか ' + remainCount + ' 項目…</p>' : '')
        + '</div>'
      : '<p class="text-[11px] checklist-subtle font-bold pt-1">項目がまだありません（タップして追加）</p>';

    return '<div class="checklist-card rounded-3xl p-4 space-y-2.5 transition">'
      + '<div onclick="openChecklistDetail(\'' + safeId + '\')" class="cursor-pointer space-y-2">'
      + '<div class="flex items-start justify-between gap-2">'
      + '<div class="min-w-0 flex-1">'
      + '<div class="flex items-center gap-1.5 flex-wrap">'
      + '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ' + meta.badge + '">'
      + '<span>' + escapeChecklistHtml(meta.emoji) + '</span><span>' + escapeChecklistHtml(list.genre) + '</span>'
      + '</span>'
      + (list.isMaster
        ? '<span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-400 border border-amber-500/35">⭐ マスター</span>'
        : '')
      + '</div>'
      + '<h4 class="text-sm sm:text-base font-black mt-1.5 leading-snug break-words">' + escapeChecklistHtml(list.title) + '</h4>'
      + '</div>'
      + '<div class="shrink-0 text-right">'
      + '<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-black tabular-nums '
      + (stats.allDone
        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
        : 'checklist-subcard checklist-muted') + '">'
      + (stats.total > 0 ? (stats.allDone ? '完了 ✓' : (stats.checked + ' / ' + stats.total)) : '0項目')
      + '</span>'
      + '</div>'
      + '</div>'
      + (stats.total > 0
        ? '<div class="w-full h-1.5 rounded-full checklist-subcard overflow-hidden">'
        + '<div class="h-full rounded-full transition-all duration-300 '
        + (stats.allDone ? 'bg-emerald-400' : 'bg-gradient-to-r from-cyan-400 to-emerald-400')
        + '" style="width:' + stats.pct + '%"></div>'
        + '</div>'
        : '')
      + previewHtml
      + '</div>'
      + '<div class="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-500/15 flex-wrap">'
      + '<div class="flex items-center gap-1.5 flex-wrap">'
      + '<button type="button" onclick="openChecklistDetail(\'' + safeId + '\')" '
      + 'class="h-8 px-3 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-400 text-[11px] font-black active:scale-95 transition">開く</button>'
      + '<button type="button" onclick="duplicateChecklistFromMaster(\'' + safeId + '\')" '
      + 'class="checklist-subcard h-8 px-2.5 rounded-xl text-[11px] font-extrabold active:scale-95 transition">'
      + (list.isMaster ? '📋 使う' : '📋 コピー') + '</button>'
      + (stats.hasAnyProgress
        ? '<button type="button" onclick="resetChecklistChecks(\'' + safeId + '\')" '
        + 'class="h-8 px-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 text-[11px] font-black active:scale-95 transition">↺ リセット</button>'
        : '')
      + '</div>'
      + '<div class="flex items-center gap-1.5 shrink-0">'
      + '<button type="button" onclick="openChecklistModal(\'' + safeId + '\')" aria-label="編集" '
      + 'class="checklist-subcard h-8 px-2.5 rounded-xl text-[11px] font-bold active:scale-95 transition">✏️ 編集</button>'
      + '<button type="button" onclick="deleteChecklistById(\'' + safeId + '\')" aria-label="削除" '
      + 'class="h-8 px-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[11px] font-bold active:scale-95 transition">🗑️</button>'
      + '</div>'
      + '</div>'
      + '</div>';
  }

  function renderChecklistListView() {
    renderChecklistHeaderFilters();
    const container = document.getElementById('checklist-cards-container');
    if (!container) return;

    const filtered = getFilteredChecklists();
    if (!checklistLists.length) {
      container.innerHTML =
        '<div class="checklist-card rounded-3xl p-6 text-center space-y-3">'
        + '<div class="text-3xl">☑️</div>'
        + '<div class="space-y-1">'
        + '<p class="text-sm font-black">チェックリストがありません</p>'
        + '<p class="text-xs checklist-muted font-bold">「いつもの買い物リスト」や「持ち物」をマスター登録しておくと、リセットやコピーで何度でも使えます。</p>'
        + '</div>'
        + '<div class="flex items-center justify-center gap-2 flex-wrap pt-1">'
        + '<button type="button" onclick="openChecklistModal()" '
        + 'class="h-10 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-teal-500 text-white text-xs font-black shadow-md active:scale-95 transition">'
        + '＋ チェックリストを作成</button>'
        + '<button type="button" onclick="addStarterChecklists()" '
        + 'class="checklist-subcard h-10 px-4 rounded-2xl text-xs font-extrabold active:scale-95 transition">'
        + '✨ サンプルを追加</button>'
        + '</div>'
        + '</div>';
      return;
    }

    if (!filtered.length) {
      container.innerHTML =
        '<div class="checklist-card rounded-3xl p-6 text-center space-y-2.5">'
        + '<p class="text-sm font-black">該当するチェックリストがありません</p>'
        + '<p class="text-xs checklist-muted font-bold">フィルターや検索キーワードを変更するか、新しく作成してください。</p>'
        + '<div class="flex items-center justify-center gap-2 pt-1">'
        + '<button type="button" onclick="resetChecklistViewFilters()" class="checklist-subcard h-9 px-3.5 rounded-xl text-xs font-bold active:scale-95 transition">フィルター解除</button>'
        + '<button type="button" onclick="openChecklistModal()" class="h-9 px-4 rounded-xl bg-cyan-500/20 border border-cyan-500/40 text-cyan-400 text-xs font-black active:scale-95 transition">＋ 新規作成</button>'
        + '</div>'
        + '</div>';
      return;
    }

    // ジャンルが「すべて」で検索が空のときはジャンル別の見出しでグルーピング表示
    const shouldGroup = checklistGenreFilter === 'すべて' && !checklistSearchQuery.trim();
    if (shouldGroup) {
      const allGenres = getAllChecklistGenres();
      const grouped = new Map();
      filtered.forEach((list) => {
        const g = list.genre || 'その他';
        if (!grouped.has(g)) grouped.set(g, []);
        grouped.get(g).push(list);
      });
      const orderedGenres = allGenres.filter((g) => grouped.has(g));
      grouped.forEach((_, g) => {
        if (!orderedGenres.includes(g)) orderedGenres.push(g);
      });

      container.innerHTML = orderedGenres.map((gName) => {
        const items = grouped.get(gName) || [];
        const meta = getGenreMeta(gName);
        return '<div class="space-y-2.5">'
          + '<div class="flex items-center justify-between px-1 pt-1">'
          + '<div class="flex items-center gap-1.5 min-w-0">'
          + '<span class="text-sm">' + escapeChecklistHtml(meta.emoji) + '</span>'
          + '<h3 class="text-xs sm:text-sm font-black truncate">' + escapeChecklistHtml(gName) + '</h3>'
          + '<span class="text-[11px] checklist-muted font-bold">(' + items.length + ')</span>'
          + '</div>'
          + '</div>'
          + '<div class="space-y-3">' + items.map(renderChecklistCardHtml).join('') + '</div>'
          + '</div>';
      }).join('');
      return;
    }

    container.innerHTML = '<div class="space-y-3">' + filtered.map(renderChecklistCardHtml).join('') + '</div>';
  }

  function renderChecklistDetailView() {
    const list = findChecklistById(activeChecklistId);
    if (!list) {
      activeChecklistId = '';
      persistActiveChecklistId();
      renderChecklistAll();
      return;
    }
    const meta = getGenreMeta(list.genre);
    const stats = getChecklistStats(list);
    const safeListId = escapeChecklistHtml(list.id).replace(/'/g, '&#39;');

    const titleEl = document.getElementById('checklist-detail-title');
    const genreEl = document.getElementById('checklist-detail-genre-badge');
    const masterEl = document.getElementById('checklist-detail-master-badge');
    const progTextEl = document.getElementById('checklist-detail-progress-text');
    const progBarEl = document.getElementById('checklist-detail-progress-bar');
    const resetBtn = document.getElementById('checklist-detail-reset-btn');
    const useMasterBtn = document.getElementById('checklist-detail-use-master-btn');
    const saveMasterBtn = document.getElementById('checklist-detail-save-master-btn');
    const itemsEl = document.getElementById('checklist-detail-items');

    if (titleEl) titleEl.textContent = list.title;
    if (genreEl) {
      genreEl.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ' + meta.badge;
      genreEl.innerHTML = '<span>' + escapeChecklistHtml(meta.emoji) + '</span><span>' + escapeChecklistHtml(list.genre) + '</span>';
    }
    if (masterEl) {
      masterEl.classList.toggle('hidden', !list.isMaster);
    }
    if (progTextEl) {
      progTextEl.textContent = stats.total > 0
        ? (stats.allDone ? ('すべて完了！ (' + stats.checked + ' / ' + stats.total + ')') : (stats.checked + ' / ' + stats.total + ' 完了'))
        : '項目がありません';
    }
    if (progBarEl) {
      progBarEl.style.width = stats.pct + '%';
      progBarEl.className = 'h-full rounded-full transition-all duration-300 '
        + (stats.allDone ? 'bg-emerald-400' : 'bg-gradient-to-r from-cyan-400 to-emerald-400');
    }
    if (resetBtn) {
      resetBtn.disabled = !stats.hasAnyProgress;
      resetBtn.classList.toggle('opacity-45', !stats.hasAnyProgress);
    }
    if (useMasterBtn) {
      useMasterBtn.classList.toggle('hidden', !list.isMaster);
    }
    if (saveMasterBtn) {
      saveMasterBtn.classList.toggle('hidden', !!list.isMaster);
    }

    if (!itemsEl) return;
    if (!list.items.length) {
      itemsEl.innerHTML =
        '<div class="checklist-card rounded-2xl p-5 text-center space-y-2">'
        + '<p class="text-xs font-black checklist-muted">まだ項目がありません</p>'
        + '<p class="text-[11px] checklist-subtle font-bold">上の入力欄から項目を追加するか、「✏️ 編集」からまとめて追加できます。</p>'
        + '</div>';
      return;
    }

    itemsEl.innerHTML = list.items.map((it) => {
      const safeItemId = escapeChecklistHtml(it.id).replace(/'/g, '&#39;');
      const qty = it.quantity || 0;
      const cc = qty > 0 ? Math.max(0, Math.min(qty, it.checkedCount || 0)) : 0;
      const isPartial = !it.checked && qty > 0 && cc > 0;
      const qtyBadgeClass = it.checked
        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/35'
        : isPartial
          ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/35'
          : 'checklist-subcard checklist-muted';
      const counterClass = it.checked
        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
        : isPartial
          ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/40'
          : 'checklist-subcard checklist-muted';
      const qtyPct = qty > 0 ? Math.round((cc / qty) * 100) : 0;

      return '<div class="checklist-item-row checklist-card rounded-2xl px-3.5 py-2.5 space-y-2 transition '
        + (it.checked ? 'is-checked' : '') + '">'
        + '<div class="flex items-center gap-2.5">'
        + '<button type="button" onclick="toggleChecklistItem(\'' + safeListId + '\', \'' + safeItemId + '\')" '
        + 'aria-pressed="' + (it.checked ? 'true' : 'false') + '" '
        + 'class="flex-1 min-w-0 flex items-center gap-3 text-left py-0.5 active:scale-[0.99] transition">'
        + '<span class="w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 transition '
        + (it.checked
          ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-sm shadow-emerald-500/30'
          : isPartial
            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-400'
            : 'border-slate-500/50 checklist-subcard') + '">'
        + (it.checked ? '✓' : (isPartial ? cc : ''))
        + '</span>'
        + '<span class="min-w-0 flex-1">'
        + '<span class="flex items-center gap-1.5 flex-wrap">'
        + '<span class="checklist-item-text text-sm font-bold leading-snug break-words">'
        + escapeChecklistHtml(it.text) + '</span>'
        + (qty > 0
          ? '<span class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums ' + qtyBadgeClass + '">×' + qty + '</span>'
          : '')
        + '</span>'
        + (it.memo
          ? '<span class="block text-[11px] checklist-muted font-medium mt-0.5 break-words">' + escapeChecklistHtml(it.memo) + '</span>'
          : '')
        + '</span>'
        + '</button>'
        + '<div class="flex items-center gap-1 shrink-0">'
        + '<button type="button" onclick="openChecklistItemEditModal(\'' + safeListId + '\', \'' + safeItemId + '\')" aria-label="項目を編集" '
        + 'class="checklist-subcard w-8 h-8 rounded-xl text-xs flex items-center justify-center active:scale-95 transition">✏️</button>'
        + '<button type="button" onclick="deleteChecklistItem(\'' + safeListId + '\', \'' + safeItemId + '\')" aria-label="項目を削除" '
        + 'class="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-400 text-xs flex items-center justify-center active:scale-95 transition">✕</button>'
        + '</div>'
        + '</div>'
        + (qty >= 2
          ? '<div class="pl-9 flex items-center justify-between gap-2.5">'
          + '<div class="flex items-center gap-1.5 shrink-0">'
          + '<button type="button" onclick="stepChecklistItemCount(\'' + safeListId + '\', \'' + safeItemId + '\', -1)" '
          + (cc <= 0 ? 'disabled ' : '')
          + 'aria-label="1つ減らす" class="checklist-subcard w-8 h-7 rounded-lg text-sm font-black flex items-center justify-center disabled:opacity-35 active:scale-95 transition">−</button>'
          + '<span class="min-w-[3.5rem] h-7 px-2 rounded-lg text-xs font-black tabular-nums flex items-center justify-center ' + counterClass + '">'
          + cc + ' / ' + qty + '</span>'
          + '<button type="button" onclick="stepChecklistItemCount(\'' + safeListId + '\', \'' + safeItemId + '\', 1)" '
          + (cc >= qty ? 'disabled ' : '')
          + 'aria-label="1つ増やす" class="w-8 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-400 text-sm font-black flex items-center justify-center disabled:opacity-35 active:scale-95 transition">＋</button>'
          + '</div>'
          + '<div class="flex-1 max-w-[140px] h-1.5 rounded-full checklist-subcard overflow-hidden">'
          + '<div class="h-full rounded-full transition-all duration-200 ' + (it.checked ? 'bg-emerald-400' : 'bg-gradient-to-r from-cyan-400 to-teal-400') + '" style="width:' + qtyPct + '%"></div>'
          + '</div>'
          + '</div>'
          : '')
        + '</div>';
    }).join('');
  }

  function renderChecklistAll() {
    if (!checklistLoaded) loadChecklistFromLocal();
    const listView = document.getElementById('checklist-list-view');
    const detailView = document.getElementById('checklist-detail-view');
    const inDetail = !!(activeChecklistId && findChecklistById(activeChecklistId));
    if (listView) listView.classList.toggle('hidden', inDetail);
    if (detailView) detailView.classList.toggle('hidden', !inDetail);
    if (inDetail) {
      renderChecklistDetailView();
    } else {
      if (activeChecklistId) {
        activeChecklistId = '';
        persistActiveChecklistId();
      }
      renderChecklistListView();
    }
  }

  // ==========================================
  // タブ起動・一覧/詳細ナビゲーション
  // ==========================================
  function initChecklistTab() {
    if (!checklistLoaded) loadChecklistFromLocal();
    renderChecklistAll();
    syncChecklistData({ render: true });
  }

  function isChecklistDetailOpen() {
    const mode = document.getElementById('checklist-mode');
    return !!(mode && mode.classList.contains('active') && activeChecklistId && findChecklistById(activeChecklistId));
  }

  function openChecklistDetail(id) {
    const list = findChecklistById(id);
    if (!list) return;
    if (!activeChecklistId && typeof pushAppNavLocation === 'function' && typeof getAppLocationKey === 'function') {
      pushAppNavLocation(getAppLocationKey());
    }
    activeChecklistId = list.id;
    persistActiveChecklistId();
    renderChecklistAll();
    const mode = document.getElementById('checklist-mode');
    if (mode) mode.scrollTop = 0;
  }

  function closeChecklistDetail() {
    if (!activeChecklistId) return;
    activeChecklistId = '';
    persistActiveChecklistId();
    renderChecklistAll();
    const mode = document.getElementById('checklist-mode');
    if (mode) mode.scrollTop = 0;
  }

  function setChecklistTypeFilter(type) {
    if (type !== 'all' && type !== 'master' && type !== 'normal') type = 'all';
    checklistTypeFilter = type;
    try { localStorage.setItem(CHECKLIST_TYPE_FILTER_KEY, type); } catch (_) { }
    renderChecklistListView();
  }

  function setChecklistGenreFilter(genre) {
    checklistGenreFilter = String(genre || 'すべて');
    try { localStorage.setItem(CHECKLIST_GENRE_FILTER_KEY, checklistGenreFilter); } catch (_) { }
    renderChecklistListView();
  }

  function onChecklistSearchInput(val) {
    checklistSearchQuery = String(val || '');
    renderChecklistListView();
  }

  function clearChecklistSearch() {
    checklistSearchQuery = '';
    const inp = document.getElementById('checklist-search-input');
    if (inp) inp.value = '';
    renderChecklistListView();
  }

  function resetChecklistViewFilters() {
    checklistTypeFilter = 'all';
    checklistGenreFilter = 'すべて';
    checklistSearchQuery = '';
    const inp = document.getElementById('checklist-search-input');
    if (inp) inp.value = '';
    try {
      localStorage.setItem(CHECKLIST_TYPE_FILTER_KEY, 'all');
      localStorage.setItem(CHECKLIST_GENRE_FILTER_KEY, 'すべて');
    } catch (_) { }
    renderChecklistListView();
  }

  // ==========================================
  // チェック・リセット・コピー・削除アクション
  // ==========================================
  function toggleChecklistItem(listId, itemId) {
    const list = findChecklistById(listId);
    if (!list) return;
    const item = list.items.find((it) => it.id === itemId);
    if (!item) return;
    if (item.quantity > 0) {
      if (item.checked) {
        item.checkedCount = 0;
        item.checked = false;
      } else {
        item.checkedCount = item.quantity;
        item.checked = true;
      }
    } else {
      item.checked = !item.checked;
    }
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    renderChecklistAll();
  }

  function stepChecklistItemCount(listId, itemId, delta) {
    const list = findChecklistById(listId);
    if (!list) return;
    const item = list.items.find((it) => it.id === itemId);
    if (!item || !(item.quantity > 0)) return;
    const next = Math.max(0, Math.min(item.quantity, (item.checkedCount || 0) + delta));
    if (next === item.checkedCount && item.checked === (next >= item.quantity)) return;
    item.checkedCount = next;
    item.checked = next >= item.quantity;
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    renderChecklistAll();
  }

  function resetChecklistChecks(listId) {
    const id = listId || activeChecklistId;
    const list = findChecklistById(id);
    if (!list) return;
    const progressCount = list.items.filter((it) => it.checked || (it.quantity > 0 && it.checkedCount > 0)).length;
    if (progressCount === 0) {
      notifyChecklistToast('チェックされた項目がありません');
      return;
    }
    if (!confirm('「' + list.title + '」のチェック（' + progressCount + '件）をすべてリセットしますか？')) return;
    list.items.forEach((it) => {
      it.checked = false;
      it.checkedCount = 0;
    });
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    renderChecklistAll();
    notifyChecklistToast('チェックをリセットしました');
  }

  function toggleChecklistQuickAddMemo() {
    const wrap = document.getElementById('checklist-quick-add-memo-wrap');
    const btn = document.getElementById('checklist-quick-add-memo-toggle');
    const memoInp = document.getElementById('checklist-quick-add-memo');
    if (!wrap) return;
    const willShow = wrap.classList.contains('hidden');
    wrap.classList.toggle('hidden', !willShow);
    if (btn) {
      btn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
      btn.classList.toggle('border-cyan-500/50', willShow);
      btn.classList.toggle('text-cyan-400', willShow);
    }
    if (willShow && memoInp) memoInp.focus();
  }

  function quickAddChecklistItem() {
    const list = findChecklistById(activeChecklistId);
    const inp = document.getElementById('checklist-quick-add-input');
    const qtyEl = document.getElementById('checklist-quick-add-qty');
    const memoEl = document.getElementById('checklist-quick-add-memo');
    if (!list || !inp) return;
    const raw = String(inp.value || '').trim();
    if (!raw) return;
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!lines.length) return;
    const explicitQty = normalizeChecklistQuantity(qtyEl ? qtyEl.value : '');
    const memo = String(memoEl ? memoEl.value : '').trim().slice(0, 200);
    lines.forEach((line) => {
      const parsed = parseChecklistLineWithQuantity(line);
      const qty = explicitQty > 0 ? explicitQty : parsed.quantity;
      list.items.push({
        id: genChecklistId('cli'),
        text: parsed.text,
        checked: false,
        quantity: qty,
        checkedCount: 0,
        memo
      });
    });
    list.updatedAt = new Date().toISOString();
    inp.value = '';
    if (qtyEl) qtyEl.value = '';
    if (memoEl) memoEl.value = '';
    saveChecklistToLocal();
    renderChecklistDetailView();
    notifyChecklistToast(lines.length > 1 ? (lines.length + '件追加しました') : '項目を追加しました');
  }

  function deleteChecklistItem(listId, itemId) {
    const list = findChecklistById(listId);
    if (!list) return;
    const idx = list.items.findIndex((it) => it.id === itemId);
    if (idx < 0) return;
    list.items.splice(idx, 1);
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    renderChecklistDetailView();
  }

  function duplicateChecklistFromMaster(sourceId) {
    const src = findChecklistById(sourceId);
    if (!src) return;
    const nowIso = new Date().toISOString();
    const baseTitle = src.title;
    const copyTitle = src.isMaster ? baseTitle : (baseTitle + ' (コピー)');
    const copy = normalizeChecklist({
      id: genChecklistId('cl'),
      title: copyTitle,
      genre: src.genre,
      isMaster: false,
      items: src.items.map((it) => ({
        id: genChecklistId('cli'),
        text: it.text,
        checked: false,
        quantity: it.quantity || 0,
        checkedCount: 0,
        memo: it.memo || ''
      })),
      createdAt: nowIso,
      updatedAt: nowIso
    });
    if (!copy) return;
    checklistLists.unshift(copy);
    checklistLists = sortChecklists(checklistLists);
    activeChecklistId = copy.id;
    persistActiveChecklistId();
    saveChecklistToLocal();
    renderChecklistAll();
    notifyChecklistToast('「' + copy.title + '」を作成しました');
  }

  function saveChecklistAsMaster(listId) {
    const list = findChecklistById(listId || activeChecklistId);
    if (!list) return;
    list.isMaster = true;
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    renderChecklistAll();
    notifyChecklistToast('マスターとして登録しました');
  }

  function deleteChecklistById(listId) {
    const id = listId || activeChecklistId;
    const list = findChecklistById(id);
    if (!list) return;
    if (!confirm('「' + list.title + '」を削除しますか？')) return;
    checklistLists = checklistLists.filter((l) => l.id !== id);
    if (activeChecklistId === id) {
      activeChecklistId = '';
      persistActiveChecklistId();
    }
    saveChecklistToLocal();
    renderChecklistAll();
    notifyChecklistToast('チェックリストを削除しました');
  }

  function addStarterChecklists() {
    const nowIso = new Date().toISOString();
    CHECKLIST_STARTER_PACK.forEach((pack) => {
      if (checklistLists.some((l) => l.title === pack.title)) return;
      const cl = normalizeChecklist({
        id: genChecklistId('cl'),
        title: pack.title,
        genre: pack.genre,
        isMaster: pack.isMaster,
        items: pack.items.map((it) => ({
          id: genChecklistId('cli'),
          text: it.text,
          checked: false,
          memo: it.memo || ''
        })),
        createdAt: nowIso,
        updatedAt: nowIso
      });
      if (cl) checklistLists.push(cl);
    });
    checklistLists = sortChecklists(checklistLists);
    saveChecklistToLocal();
    renderChecklistAll();
    notifyChecklistToast('サンプルチェックリストを追加しました');
  }

  // ==========================================
  // チェックリスト作成・編集モーダル
  // ==========================================
  function renderChecklistModalGenreChips() {
    const wrap = document.getElementById('checklist-form-genre-chips');
    if (!wrap) return;
    const genres = getAllChecklistGenres();
    if (!genres.includes(modalChecklistGenre)) genres.push(modalChecklistGenre);
    wrap.innerHTML = genres.map((gName) => {
      const meta = getGenreMeta(gName);
      const selected = modalChecklistGenre === gName;
      return '<button type="button" onclick="selectChecklistModalGenre(\'' + escapeChecklistHtml(gName).replace(/'/g, '&#39;') + '\')" '
        + 'class="checklist-chip px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition active:scale-95 flex items-center gap-1 '
        + (selected ? 'is-selected' : 'checklist-subcard checklist-muted') + '">'
        + '<span>' + escapeChecklistHtml(meta.emoji) + '</span><span>' + escapeChecklistHtml(gName) + '</span>'
        + '</button>';
    }).join('');
  }

  function selectChecklistModalGenre(gName) {
    modalChecklistGenre = normalizeGenreName(gName);
    renderChecklistModalGenreChips();
  }

  function addChecklistInlineGenre() {
    const inp = document.getElementById('checklist-form-new-genre');
    if (!inp) return;
    const raw = String(inp.value || '').trim().slice(0, 24);
    if (!raw || raw === 'すべて') return;
    if (!isPresetGenre(raw) && !checklistCustomGenres.includes(raw)) {
      checklistCustomGenres.push(raw);
    }
    modalChecklistGenre = raw;
    inp.value = '';
    renderChecklistModalGenreChips();
  }

  function syncModalChecklistItemsFromDom() {
    const listEl = document.getElementById('checklist-form-items-list');
    if (!listEl) return;
    listEl.querySelectorAll('input[data-modal-item-idx]').forEach((inp) => {
      const idx = parseInt(inp.getAttribute('data-modal-item-idx') || '-1', 10);
      if (idx >= 0 && idx < modalChecklistItems.length) {
        modalChecklistItems[idx].text = inp.value;
      }
    });
    listEl.querySelectorAll('input[data-modal-item-qty-idx]').forEach((inp) => {
      const idx = parseInt(inp.getAttribute('data-modal-item-qty-idx') || '-1', 10);
      if (idx >= 0 && idx < modalChecklistItems.length) {
        modalChecklistItems[idx].quantity = normalizeChecklistQuantity(inp.value);
      }
    });
    listEl.querySelectorAll('input[data-modal-item-memo-idx]').forEach((inp) => {
      const idx = parseInt(inp.getAttribute('data-modal-item-memo-idx') || '-1', 10);
      if (idx >= 0 && idx < modalChecklistItems.length) {
        modalChecklistItems[idx].memo = inp.value;
      }
    });
  }

  function renderChecklistModalItemsList() {
    const listEl = document.getElementById('checklist-form-items-list');
    if (!listEl) return;
    if (!modalChecklistItems.length) {
      listEl.innerHTML = '<p class="text-[11px] checklist-subtle font-bold py-2 text-center">項目がありません。「＋ 項目を追加」または下のまとめて追加欄から追加できます。</p>';
      return;
    }
    listEl.innerHTML = modalChecklistItems.map((it, idx) => {
      const qtyVal = it.quantity > 0 ? String(it.quantity) : '';
      return '<div class="checklist-subcard rounded-2xl p-2.5 space-y-1.5">'
        + '<div class="flex items-center gap-1.5">'
        + '<input type="text" data-modal-item-idx="' + idx + '" value="' + escapeChecklistHtml(it.text) + '" maxlength="200" '
        + 'placeholder="項目名" class="checklist-input flex-1 min-w-0 h-9 rounded-xl px-3 text-xs font-bold">'
        + '<input type="number" data-modal-item-qty-idx="' + idx + '" value="' + qtyVal + '" min="0" max="999" inputmode="numeric" '
        + 'placeholder="個数" aria-label="個数マスタ" class="checklist-input checklist-qty-input w-16 h-9 rounded-xl px-2 text-center text-xs font-black tabular-nums shrink-0">'
        + '<button type="button" onclick="moveChecklistModalItem(' + idx + ', -1)" ' + (idx === 0 ? 'disabled ' : '')
        + 'class="checklist-card w-8 h-9 rounded-xl text-[11px] font-black shrink-0 disabled:opacity-30 active:scale-95 transition">▲</button>'
        + '<button type="button" onclick="moveChecklistModalItem(' + idx + ', 1)" ' + (idx === modalChecklistItems.length - 1 ? 'disabled ' : '')
        + 'class="checklist-card w-8 h-9 rounded-xl text-[11px] font-black shrink-0 disabled:opacity-30 active:scale-95 transition">▼</button>'
        + '<button type="button" onclick="removeChecklistModalItem(' + idx + ')" '
        + 'class="w-8 h-9 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-black shrink-0 active:scale-95 transition">✕</button>'
        + '</div>'
        + '<input type="text" data-modal-item-memo-idx="' + idx + '" value="' + escapeChecklistHtml(it.memo || '') + '" maxlength="200" '
        + 'placeholder="メモ・確認事項（任意）" class="checklist-input w-full h-8 rounded-lg px-2.5 text-[11px] font-medium">'
        + '</div>';
    }).join('');
  }

  function addChecklistModalEmptyItem() {
    syncModalChecklistItemsFromDom();
    modalChecklistItems.push({
      id: genChecklistId('cli'),
      text: '',
      checked: false,
      quantity: 0,
      checkedCount: 0,
      memo: '',
      _origQuantity: 0
    });
    renderChecklistModalItemsList();
    const listEl = document.getElementById('checklist-form-items-list');
    if (listEl) {
      const inputs = listEl.querySelectorAll('input[data-modal-item-idx]');
      const last = inputs[inputs.length - 1];
      if (last) last.focus();
    }
  }

  function moveChecklistModalItem(idx, dir) {
    syncModalChecklistItemsFromDom();
    const target = idx + dir;
    if (idx < 0 || idx >= modalChecklistItems.length || target < 0 || target >= modalChecklistItems.length) return;
    const tmp = modalChecklistItems[idx];
    modalChecklistItems[idx] = modalChecklistItems[target];
    modalChecklistItems[target] = tmp;
    renderChecklistModalItemsList();
  }

  function removeChecklistModalItem(idx) {
    syncModalChecklistItemsFromDom();
    if (idx < 0 || idx >= modalChecklistItems.length) return;
    modalChecklistItems.splice(idx, 1);
    renderChecklistModalItemsList();
  }

  function appendChecklistModalBulkItems() {
    syncModalChecklistItemsFromDom();
    const bulkEl = document.getElementById('checklist-form-bulk-items');
    if (!bulkEl) return;
    const lines = String(bulkEl.value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!lines.length) return;
    lines.forEach((line) => {
      const parsed = parseChecklistLineWithQuantity(line);
      modalChecklistItems.push({
        id: genChecklistId('cli'),
        text: parsed.text,
        checked: false,
        quantity: parsed.quantity,
        checkedCount: 0,
        memo: '',
        _origQuantity: parsed.quantity
      });
    });
    bulkEl.value = '';
    renderChecklistModalItemsList();
  }

  function applyChecklistMasterTemplate(masterId) {
    if (!masterId) return;
    const master = findChecklistById(masterId);
    if (!master) return;
    const titleEl = document.getElementById('checklist-form-title');
    const masterCheckEl = document.getElementById('checklist-form-is-master');
    if (titleEl) titleEl.value = master.title;
    modalChecklistGenre = master.genre;
    renderChecklistModalGenreChips();
    modalChecklistItems = master.items.map((it) => ({
      id: genChecklistId('cli'),
      text: it.text,
      checked: false,
      quantity: it.quantity || 0,
      checkedCount: 0,
      memo: it.memo || '',
      _origQuantity: it.quantity || 0
    }));
    if (masterCheckEl) masterCheckEl.checked = false;
    renderChecklistModalItemsList();
  }

  function openChecklistModal(editId) {
    const modal = document.getElementById('modal-checklist-edit');
    if (!modal) return;
    if (!checklistLoaded) loadChecklistFromLocal();

    const modalTitleEl = document.getElementById('checklist-edit-modal-title');
    const idEl = document.getElementById('checklist-edit-id');
    const pickerWrap = document.getElementById('checklist-master-picker-wrap');
    const pickerSel = document.getElementById('checklist-master-picker');
    const titleEl = document.getElementById('checklist-form-title');
    const newGenreEl = document.getElementById('checklist-form-new-genre');
    const isMasterEl = document.getElementById('checklist-form-is-master');
    const bulkEl = document.getElementById('checklist-form-bulk-items');
    const errEl = document.getElementById('checklist-form-error');
    const delBtn = document.getElementById('checklist-form-delete-btn');

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    if (newGenreEl) newGenreEl.value = '';
    if (bulkEl) bulkEl.value = '';

    const existing = editId ? findChecklistById(editId) : null;
    if (existing) {
      if (modalTitleEl) modalTitleEl.textContent = 'チェックリストを編集';
      if (idEl) idEl.value = existing.id;
      if (pickerWrap) pickerWrap.classList.add('hidden');
      if (titleEl) titleEl.value = existing.title;
      modalChecklistGenre = existing.genre || 'その他';
      if (isMasterEl) isMasterEl.checked = !!existing.isMaster;
      modalChecklistItems = existing.items.map((it) => ({
        id: it.id,
        text: it.text,
        checked: !!it.checked,
        quantity: it.quantity || 0,
        checkedCount: it.checkedCount || 0,
        memo: it.memo || '',
        _origQuantity: it.quantity || 0
      }));
      if (delBtn) delBtn.classList.remove('hidden');
    } else {
      if (modalTitleEl) modalTitleEl.textContent = 'チェックリストを作成';
      if (idEl) idEl.value = '';
      const masters = checklistLists.filter((l) => l.isMaster);
      if (pickerWrap && pickerSel) {
        if (masters.length) {
          pickerWrap.classList.remove('hidden');
          pickerSel.innerHTML = '<option value="">テンプレートを選択して呼び出し…</option>'
            + masters.map((m) => '<option value="' + escapeChecklistHtml(m.id) + '">'
              + escapeChecklistHtml('[' + m.genre + '] ' + m.title + ' (' + m.items.length + '項目)')
              + '</option>').join('');
          pickerSel.value = '';
        } else {
          pickerWrap.classList.add('hidden');
        }
      }
      if (titleEl) titleEl.value = '';
      modalChecklistGenre = checklistGenreFilter !== 'すべて' ? checklistGenreFilter : '買い物';
      if (isMasterEl) isMasterEl.checked = true;
      modalChecklistItems = [];
      if (delBtn) delBtn.classList.add('hidden');
    }

    renderChecklistModalGenreChips();
    renderChecklistModalItemsList();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeChecklistModal() {
    const modal = document.getElementById('modal-checklist-edit');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function saveChecklistForm() {
    syncModalChecklistItemsFromDom();
    const id = String((document.getElementById('checklist-edit-id') || {}).value || '').trim();
    const title = String((document.getElementById('checklist-form-title') || {}).value || '').trim();
    const isMaster = !!((document.getElementById('checklist-form-is-master') || {}).checked);
    const bulkEl = document.getElementById('checklist-form-bulk-items');
    const errEl = document.getElementById('checklist-form-error');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    if (!title) {
      showErr('リスト名を入力してください');
      return;
    }

    // 追記欄に未確定の行があれば自動取り込み
    if (bulkEl && String(bulkEl.value || '').trim()) {
      const extraLines = String(bulkEl.value).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      extraLines.forEach((line) => {
        const parsed = parseChecklistLineWithQuantity(line);
        modalChecklistItems.push({
          id: genChecklistId('cli'),
          text: parsed.text,
          checked: false,
          quantity: parsed.quantity,
          checkedCount: 0,
          memo: '',
          _origQuantity: parsed.quantity
        });
      });
      bulkEl.value = '';
    }

    const cleanedItems = modalChecklistItems
      .map((it) => {
        const nextState = applyQuantityChangeToItem(it, it.quantity, it._origQuantity);
        return normalizeChecklistItem(Object.assign({}, it, nextState));
      })
      .filter(Boolean);

    const nowIso = new Date().toISOString();
    const existingIdx = id ? checklistLists.findIndex((l) => l.id === id) : -1;
    const updated = normalizeChecklist({
      id: existingIdx >= 0 ? checklistLists[existingIdx].id : genChecklistId('cl'),
      title,
      genre: modalChecklistGenre,
      isMaster,
      items: cleanedItems,
      createdAt: existingIdx >= 0 ? checklistLists[existingIdx].createdAt : nowIso,
      updatedAt: nowIso
    });
    if (!updated) return;

    if (existingIdx >= 0) {
      checklistLists[existingIdx] = updated;
    } else {
      checklistLists.unshift(updated);
      activeChecklistId = updated.id;
      persistActiveChecklistId();
    }
    checklistLists = sortChecklists(checklistLists);
    saveChecklistToLocal();
    closeChecklistModal();
    renderChecklistAll();
    notifyChecklistToast(existingIdx >= 0 ? 'チェックリストを更新しました' : 'チェックリストを作成しました');
  }

  function deleteChecklistFromModal() {
    const id = String((document.getElementById('checklist-edit-id') || {}).value || '').trim();
    if (!id) return;
    const list = findChecklistById(id);
    if (!list) return;
    if (!confirm('「' + list.title + '」を削除しますか？')) return;
    checklistLists = checklistLists.filter((l) => l.id !== id);
    if (activeChecklistId === id) {
      activeChecklistId = '';
      persistActiveChecklistId();
    }
    saveChecklistToLocal();
    closeChecklistModal();
    renderChecklistAll();
    notifyChecklistToast('チェックリストを削除しました');
  }

  // ==========================================
  // 個別項目編集モーダル
  // ==========================================
  function openChecklistItemEditModal(listId, itemId) {
    const list = findChecklistById(listId);
    const modal = document.getElementById('modal-checklist-item-edit');
    if (!list || !modal) return;
    const item = list.items.find((it) => it.id === itemId);
    if (!item) return;

    const listIdEl = document.getElementById('checklist-item-edit-list-id');
    const itemIdEl = document.getElementById('checklist-item-edit-id');
    const textEl = document.getElementById('checklist-item-form-text');
    const qtyEl = document.getElementById('checklist-item-form-qty');
    const memoEl = document.getElementById('checklist-item-form-memo');
    const errEl = document.getElementById('checklist-item-form-error');

    if (listIdEl) listIdEl.value = list.id;
    if (itemIdEl) itemIdEl.value = item.id;
    if (textEl) textEl.value = item.text;
    if (qtyEl) qtyEl.value = item.quantity > 0 ? String(item.quantity) : '';
    if (memoEl) memoEl.value = item.memo || '';
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeChecklistItemEditModal() {
    const modal = document.getElementById('modal-checklist-item-edit');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function adjustChecklistItemFormQty(delta) {
    const qtyEl = document.getElementById('checklist-item-form-qty');
    if (!qtyEl) return;
    const cur = normalizeChecklistQuantity(qtyEl.value);
    const next = Math.max(0, Math.min(999, cur + delta));
    qtyEl.value = next > 0 ? String(next) : '';
  }

  function clearChecklistItemFormQty() {
    const qtyEl = document.getElementById('checklist-item-form-qty');
    if (qtyEl) qtyEl.value = '';
  }

  function saveChecklistItemEditForm() {
    const listId = String((document.getElementById('checklist-item-edit-list-id') || {}).value || '').trim();
    const itemId = String((document.getElementById('checklist-item-edit-id') || {}).value || '').trim();
    const text = String((document.getElementById('checklist-item-form-text') || {}).value || '').trim();
    const qtyEl = document.getElementById('checklist-item-form-qty');
    const memo = String((document.getElementById('checklist-item-form-memo') || {}).value || '').trim();
    const errEl = document.getElementById('checklist-item-form-error');

    if (!text) {
      if (errEl) {
        errEl.textContent = '項目名を入力してください';
        errEl.classList.remove('hidden');
      }
      return;
    }

    const list = findChecklistById(listId);
    if (!list) return;
    const item = list.items.find((it) => it.id === itemId);
    if (!item) return;
    const nextState = applyQuantityChangeToItem(item, qtyEl ? qtyEl.value : '');
    item.text = text.slice(0, 200);
    item.quantity = nextState.quantity;
    item.checkedCount = nextState.checkedCount;
    item.checked = nextState.checked;
    item.memo = memo.slice(0, 200);
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    closeChecklistItemEditModal();
    renderChecklistAll();
    notifyChecklistToast('項目を更新しました');
  }

  function moveChecklistItemFromModal(dir) {
    const listId = String((document.getElementById('checklist-item-edit-list-id') || {}).value || '').trim();
    const itemId = String((document.getElementById('checklist-item-edit-id') || {}).value || '').trim();
    const list = findChecklistById(listId);
    if (!list) return;
    const idx = list.items.findIndex((it) => it.id === itemId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= list.items.length) return;
    const tmp = list.items[idx];
    list.items[idx] = list.items[target];
    list.items[target] = tmp;
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    renderChecklistDetailView();
    notifyChecklistToast(dir < 0 ? '1つ上に移動しました' : '1つ下に移動しました');
  }

  function deleteChecklistItemFromModal() {
    const listId = String((document.getElementById('checklist-item-edit-list-id') || {}).value || '').trim();
    const itemId = String((document.getElementById('checklist-item-edit-id') || {}).value || '').trim();
    const list = findChecklistById(listId);
    if (!list) return;
    list.items = list.items.filter((it) => it.id !== itemId);
    list.updatedAt = new Date().toISOString();
    saveChecklistToLocal();
    closeChecklistItemEditModal();
    renderChecklistAll();
    notifyChecklistToast('項目を削除しました');
  }

  // ==========================================
  // ジャンル管理モーダル
  // ==========================================
  function renderChecklistGenreManagerList() {
    const listEl = document.getElementById('checklist-genre-manager-list');
    if (!listEl) return;

    const presetHtml = CHECKLIST_PRESET_GENRES.map((g) => {
      const count = checklistLists.filter((l) => l.genre === g.name).length;
      return '<div class="checklist-subcard rounded-2xl px-3 py-2 flex items-center justify-between gap-2">'
        + '<div class="flex items-center gap-2 min-w-0">'
        + '<span>' + escapeChecklistHtml(g.emoji) + '</span>'
        + '<span class="text-xs font-black truncate">' + escapeChecklistHtml(g.name) + '</span>'
        + '<span class="text-[10px] checklist-muted font-bold">(' + count + '件)</span>'
        + '</div>'
        + '<span class="text-[10px] checklist-subtle font-bold shrink-0">標準</span>'
        + '</div>';
    }).join('');

    const customHtml = checklistCustomGenres.map((gName) => {
      const count = checklistLists.filter((l) => l.genre === gName).length;
      const safeName = escapeChecklistHtml(gName).replace(/'/g, '&#39;');
      return '<div class="checklist-subcard rounded-2xl px-3 py-2 flex items-center justify-between gap-2">'
        + '<div class="flex items-center gap-2 min-w-0">'
        + '<span>🏷️</span>'
        + '<span class="text-xs font-black truncate">' + escapeChecklistHtml(gName) + '</span>'
        + '<span class="text-[10px] checklist-muted font-bold">(' + count + '件)</span>'
        + '</div>'
        + '<div class="flex items-center gap-1 shrink-0">'
        + '<button type="button" onclick="renameChecklistCustomGenre(\'' + safeName + '\')" '
        + 'class="checklist-card px-2 py-1 rounded-lg text-[10px] font-bold active:scale-95 transition">名称変更</button>'
        + '<button type="button" onclick="deleteChecklistCustomGenre(\'' + safeName + '\')" '
        + 'class="px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-400 text-[10px] font-bold active:scale-95 transition">削除</button>'
        + '</div>'
        + '</div>';
    }).join('');

    listEl.innerHTML =
      '<div class="space-y-1.5">'
      + '<p class="text-[10px] font-black checklist-muted px-1">カスタムジャンル</p>'
      + (customHtml || '<p class="text-[11px] checklist-subtle font-bold px-1 py-2">追加したジャンルはまだありません</p>')
      + '</div>'
      + '<div class="space-y-1.5 pt-2">'
      + '<p class="text-[10px] font-black checklist-muted px-1">標準ジャンル</p>'
      + presetHtml
      + '</div>';
  }

  function openChecklistGenresModal() {
    const modal = document.getElementById('modal-checklist-genres');
    if (!modal) return;
    const inp = document.getElementById('checklist-genre-new-input');
    const errEl = document.getElementById('checklist-genre-error');
    if (inp) inp.value = '';
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    renderChecklistGenreManagerList();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeChecklistGenresModal() {
    const modal = document.getElementById('modal-checklist-genres');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function addChecklistCustomGenre() {
    const inp = document.getElementById('checklist-genre-new-input');
    const errEl = document.getElementById('checklist-genre-error');
    if (!inp) return;
    const name = String(inp.value || '').trim().slice(0, 24);
    if (!name || name === 'すべて') {
      if (errEl) {
        errEl.textContent = 'ジャンル名を入力してください';
        errEl.classList.remove('hidden');
      }
      return;
    }
    if (isPresetGenre(name) || checklistCustomGenres.includes(name)) {
      if (errEl) {
        errEl.textContent = '同じ名前のジャンルがすでにあります';
        errEl.classList.remove('hidden');
      }
      return;
    }
    if (errEl) errEl.classList.add('hidden');
    checklistCustomGenres.push(name);
    inp.value = '';
    saveChecklistToLocal();
    renderChecklistGenreManagerList();
    renderChecklistAll();
    notifyChecklistToast('ジャンル「' + name + '」を追加しました');
  }

  function renameChecklistCustomGenre(oldName) {
    const next = prompt('新しいジャンル名を入力してください', oldName);
    if (next == null) return;
    const trimmed = String(next).trim().slice(0, 24);
    if (!trimmed || trimmed === 'すべて' || trimmed === oldName) return;
    if (isPresetGenre(trimmed) || checklistCustomGenres.includes(trimmed)) {
      alert('同じ名前のジャンルがすでにあります');
      return;
    }
    checklistCustomGenres = checklistCustomGenres.map((g) => (g === oldName ? trimmed : g));
    checklistLists.forEach((l) => {
      if (l.genre === oldName) {
        l.genre = trimmed;
        l.updatedAt = new Date().toISOString();
      }
    });
    if (checklistGenreFilter === oldName) {
      checklistGenreFilter = trimmed;
      try { localStorage.setItem(CHECKLIST_GENRE_FILTER_KEY, trimmed); } catch (_) { }
    }
    saveChecklistToLocal();
    renderChecklistGenreManagerList();
    renderChecklistAll();
    notifyChecklistToast('ジャンル名を変更しました');
  }

  function deleteChecklistCustomGenre(name) {
    const count = checklistLists.filter((l) => l.genre === name).length;
    const msg = count > 0
      ? ('ジャンル「' + name + '」を削除しますか？（該当する' + count + '件のリストは「その他」に移動します）')
      : ('ジャンル「' + name + '」を削除しますか？');
    if (!confirm(msg)) return;
    checklistCustomGenres = checklistCustomGenres.filter((g) => g !== name);
    checklistLists.forEach((l) => {
      if (l.genre === name) {
        l.genre = 'その他';
        l.updatedAt = new Date().toISOString();
      }
    });
    if (checklistGenreFilter === name) {
      checklistGenreFilter = 'すべて';
      try { localStorage.setItem(CHECKLIST_GENRE_FILTER_KEY, 'すべて'); } catch (_) { }
    }
    saveChecklistToLocal();
    renderChecklistGenreManagerList();
    renderChecklistAll();
    notifyChecklistToast('ジャンルを削除しました');
  }

  function closeChecklistAllModals() {
    closeChecklistModal();
    closeChecklistItemEditModal();
    closeChecklistGenresModal();
  }

  // Expose public handlers on window
  window.initChecklistTab = initChecklistTab;
  window.syncChecklistData = syncChecklistData;
  window.renderChecklistAll = renderChecklistAll;
  window.isChecklistDetailOpen = isChecklistDetailOpen;
  window.openChecklistDetail = openChecklistDetail;
  window.closeChecklistDetail = closeChecklistDetail;
  window.setChecklistTypeFilter = setChecklistTypeFilter;
  window.setChecklistGenreFilter = setChecklistGenreFilter;
  window.onChecklistSearchInput = onChecklistSearchInput;
  window.clearChecklistSearch = clearChecklistSearch;
  window.resetChecklistViewFilters = resetChecklistViewFilters;
  window.toggleChecklistItem = toggleChecklistItem;
  window.stepChecklistItemCount = stepChecklistItemCount;
  window.resetChecklistChecks = resetChecklistChecks;
  window.toggleChecklistQuickAddMemo = toggleChecklistQuickAddMemo;
  window.quickAddChecklistItem = quickAddChecklistItem;
  window.deleteChecklistItem = deleteChecklistItem;
  window.duplicateChecklistFromMaster = duplicateChecklistFromMaster;
  window.saveChecklistAsMaster = saveChecklistAsMaster;
  window.deleteChecklistById = deleteChecklistById;
  window.addStarterChecklists = addStarterChecklists;
  window.openChecklistModal = openChecklistModal;
  window.closeChecklistModal = closeChecklistModal;
  window.selectChecklistModalGenre = selectChecklistModalGenre;
  window.addChecklistInlineGenre = addChecklistInlineGenre;
  window.moveChecklistModalItem = moveChecklistModalItem;
  window.removeChecklistModalItem = removeChecklistModalItem;
  window.addChecklistModalEmptyItem = addChecklistModalEmptyItem;
  window.appendChecklistModalBulkItems = appendChecklistModalBulkItems;
  window.applyChecklistMasterTemplate = applyChecklistMasterTemplate;
  window.saveChecklistForm = saveChecklistForm;
  window.deleteChecklistFromModal = deleteChecklistFromModal;
  window.openChecklistItemEditModal = openChecklistItemEditModal;
  window.closeChecklistItemEditModal = closeChecklistItemEditModal;
  window.adjustChecklistItemFormQty = adjustChecklistItemFormQty;
  window.clearChecklistItemFormQty = clearChecklistItemFormQty;
  window.saveChecklistItemEditForm = saveChecklistItemEditForm;
  window.moveChecklistItemFromModal = moveChecklistItemFromModal;
  window.deleteChecklistItemFromModal = deleteChecklistItemFromModal;
  window.openChecklistGenresModal = openChecklistGenresModal;
  window.closeChecklistGenresModal = closeChecklistGenresModal;
  window.addChecklistCustomGenre = addChecklistCustomGenre;
  window.renameChecklistCustomGenre = renameChecklistCustomGenre;
  window.deleteChecklistCustomGenre = deleteChecklistCustomGenre;
  window.closeChecklistAllModals = closeChecklistAllModals;
})();
