// ==========================================
// 家事 & 収支管理 (Housework & Expense Ledger) モジュール
// ==========================================
(function () {
  const HW_DATA_KEY = 'dump_housework_data_v1';
  const HW_UPDATED_AT_KEY = 'dump_housework_updated_at';
  const HW_DIRTY_KEY = 'dump_housework_dirty';
  const HW_SUBTAB_KEY = 'dump_housework_subtab_v1';
  const HW_PERIOD_KEY = 'dump_housework_period_v1';
  const HW_CHART_MODE_KEY = 'dump_housework_chart_mode_v1';
  const HW_CHART_RANGE_KEY = 'dump_housework_chart_range_v1';
  const HW_LOG_FILTER_KEY = 'dump_housework_log_filter_v1';
  const HW_TASK_SORT_KEY = 'dump_housework_task_sort_v1';
  const HW_CLOUD_FOLDER = '__SYSTEM__';
  const HW_CLOUD_FILE = 'housework_data';

  const HW_DEFAULT_CHORE_CATEGORIES = [
    { name: '掃除', emoji: '🧹', badge: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/35', color: '#06b6d4' },
    { name: '洗濯', emoji: '🧺', badge: 'bg-sky-500/15 text-sky-400 border-sky-500/35', color: '#38bdf8' },
    { name: '料理', emoji: '🍳', badge: 'bg-amber-500/15 text-amber-400 border-amber-500/35', color: '#f59e0b' },
    { name: '片付け', emoji: '📦', badge: 'bg-violet-500/15 text-violet-400 border-violet-500/35', color: '#8b5cf6' },
    { name: '買い物', emoji: '🛒', badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35', color: '#10b981' },
    { name: 'ゴミ出し', emoji: '🗑️', badge: 'bg-teal-500/15 text-teal-400 border-teal-500/35', color: '#14b8a6' },
    { name: 'その他', emoji: '✨', badge: 'bg-slate-500/15 text-slate-400 border-slate-500/35', color: '#94a3b8' }
  ];

  const HW_CHORE_CATEGORY_MAX_LENGTH = 30;
  const HW_CHORE_UNCATEGORIZED = {
    ...HW_DEFAULT_CHORE_CATEGORIES[HW_DEFAULT_CHORE_CATEGORIES.length - 1],
    name: '未分類'
  };

  const HW_EXPENSE_CATEGORIES = [
    { name: '日用品', emoji: '🧴', badge: 'bg-rose-500/15 text-rose-400 border-rose-500/35', color: '#f43f5e' },
    { name: '食費', emoji: '🍽️', badge: 'bg-orange-500/15 text-orange-400 border-orange-500/35', color: '#f97316' },
    { name: '趣味・娯楽', emoji: '🎮', badge: 'bg-purple-500/15 text-purple-400 border-purple-500/35', color: '#a855f7' },
    { name: '交通', emoji: '🚃', badge: 'bg-blue-500/15 text-blue-400 border-blue-500/35', color: '#3b82f6' },
    { name: '医療・健康', emoji: '💊', badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35', color: '#10b981' },
    { name: 'その他', emoji: '📌', badge: 'bg-slate-500/15 text-slate-400 border-slate-500/35', color: '#94a3b8' }
  ];

  const HW_EMOJI_PRESETS = ['🧹', '🍽️', '🧺', '🍳', '🛁', '🗑️', '🧽', '📦', '🛒', '🪴', '👕', '✨'];

  const HW_STARTER_TASKS = [
    { name: '食器洗い', unitPrice: 200, category: '料理', emoji: '🍽️', memo: 'シンクの片付けまで' },
    { name: '洗濯・干し', unitPrice: 300, category: '洗濯', emoji: '🧺', memo: '' },
    { name: '掃除機かけ', unitPrice: 300, category: '掃除', emoji: '🧹', memo: '' },
    { name: '料理・作り置き', unitPrice: 500, category: '料理', emoji: '🍳', memo: '' },
    { name: '風呂掃除', unitPrice: 300, category: '掃除', emoji: '🛁', memo: '' },
    { name: 'ゴミ出し', unitPrice: 100, category: 'ゴミ出し', emoji: '🗑️', memo: '' }
  ];

  const HW_WEEKDAY_NAMES = ['日', '月', '火', '水', '木', '金', '土'];

  let hwChoreCategories = [];
  let hwTasks = [];
  let hwLogs = [];
  let hwExpenses = [];
  let hwLoaded = false;
  let hwStoreReady = false;
  let hwDirty = false;
  let hwLocalEditGen = 0;
  let hwCloudTimer = null;
  let hwSyncPromise = null;

  let hwSubTab = 'overview'; // 'overview' | 'chores' | 'expenses'
  let hwPeriod = 'all'; // 'all' | 'month' | 'week'
  let hwMonthOffset = 0; // 0 = 今月, -1 = 先月
  let hwChoreCategoryFilter = null; // null = すべて、空文字 = 未分類
  let hwTaskSort = 'category'; // 'newest' | 'az' | 'category'
  let hwExpenseCategoryFilter = 'すべて';
  let hwLogViewFilter = 'split'; // 'split' | 'pending' | 'approved'
  let hwChartMode = 'daily'; // 'daily' | 'cumulative' | 'breakdown'
  let hwChartRange = 14; // 7 | 14 | 30 | 180
  let hwBreakdownType = 'chores'; // 'chores' | 'expenses'
  let hwChartInstance = null;

  let hwUndoStack = [];
  let hwUndoTimer = null;
  const HW_UNDO_MAX = 20;
  const HW_UNDO_TIMEOUT_MS = 10000;

  // モーダル一時状態
  let hwTaskModalCategory = '掃除';
  let hwTaskModalEmoji = '🧹';
  let hwEditingChoreCategory = null;
  let hwQuickExpCategory = '日用品';
  let hwExpModalCategory = '日用品';
  let hwLogModalApproved = false;

  // Amazon・楽天 自動取得 UI 状態
  let hwShoppingPanelOpen = false;
  let hwShoppingLastFetchedAt = 0;

  try {
    hwDirty = localStorage.getItem(HW_DIRTY_KEY) === '1';
    const savedSub = localStorage.getItem(HW_SUBTAB_KEY);
    if (savedSub === 'overview' || savedSub === 'chores' || savedSub === 'expenses') hwSubTab = savedSub;
    const savedPeriod = localStorage.getItem(HW_PERIOD_KEY);
    if (savedPeriod === 'all' || savedPeriod === 'month' || savedPeriod === 'week') hwPeriod = savedPeriod;
    const savedChartMode = localStorage.getItem(HW_CHART_MODE_KEY);
    if (savedChartMode === 'daily' || savedChartMode === 'cumulative' || savedChartMode === 'breakdown') hwChartMode = savedChartMode;
    const savedRange = parseInt(localStorage.getItem(HW_CHART_RANGE_KEY) || '14', 10);
    if (savedRange === 7 || savedRange === 14 || savedRange === 30 || savedRange === 180) hwChartRange = savedRange;
    const savedLogFilter = localStorage.getItem(HW_LOG_FILTER_KEY);
    if (savedLogFilter === 'split' || savedLogFilter === 'pending' || savedLogFilter === 'approved') hwLogViewFilter = savedLogFilter;
    const savedTaskSort = localStorage.getItem(HW_TASK_SORT_KEY);
    if (savedTaskSort === 'newest' || savedTaskSort === 'az' || savedTaskSort === 'category') hwTaskSort = savedTaskSort;
  } catch (_) { }

  function escapeHouseworkHtml(str) {
    if (str == null) return '';
    if (typeof escapeHtmlText === 'function') return escapeHtmlText(str);
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function safeAttr(str) {
    return escapeHouseworkHtml(str).replace(/'/g, '&#39;');
  }

  function genHwId(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function formatYen(amount) {
    const n = Math.round(Number(amount) || 0);
    return Math.abs(n).toLocaleString('ja-JP') + 'P';
  }

  function formatCurrencyYen(amount) {
    const n = Math.round(Number(amount) || 0);
    return '￥' + Math.abs(n).toLocaleString('ja-JP');
  }

  function formatSignedYen(amount) {
    const n = Math.round(Number(amount) || 0);
    if (n > 0) return '+' + n.toLocaleString('ja-JP') + 'P';
    if (n < 0) return '-￥' + Math.abs(n).toLocaleString('ja-JP');
    return '0P';
  }

  function getTodayDateStr(offsetDays = 0) {
    const d = new Date();
    if (offsetDays !== 0) d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function normalizeDateStr(raw, fallbackDate) {
    const s = String(raw || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    return fallbackDate || getTodayDateStr();
  }

  function parseDateLocal(dateStr) {
    const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  }

  function formatDateStrFromObj(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function formatDateHeading(dateStr) {
    const today = getTodayDateStr(0);
    const yesterday = getTodayDateStr(-1);
    if (dateStr === today) return '今日';
    if (dateStr === yesterday) return '昨日';
    const d = parseDateLocal(dateStr);
    if (!d) return dateStr;
    return (d.getMonth() + 1) + '/' + d.getDate() + ' (' + HW_WEEKDAY_NAMES[d.getDay()] + ')';
  }

  function diffHouseworkDays(fromDateStr, toDateStr) {
    const d1 = parseDateLocal(fromDateStr);
    const d2 = parseDateLocal(toDateStr);
    if (!d1 || !d2) return null;
    return Math.round((d2.getTime() - d1.getTime()) / 86400000);
  }

  function getHouseworkLastDoneMap() {
    const map = Object.create(null);
    for (let i = 0; i < hwLogs.length; i++) {
      const log = hwLogs[i];
      const taskId = log && log.taskId;
      const date = log && log.date;
      if (!taskId || !date) continue;
      if (!map[taskId] || date > map[taskId]) map[taskId] = date;
    }
    return map;
  }

  function formatHouseworkLastDoneLabel(lastDate) {
    if (!lastDate) return '未実施';
    const today = getTodayDateStr(0);
    const days = diffHouseworkDays(lastDate, today);
    if (days == null) return lastDate;
    if (days <= 0) return '今日';
    if (days === 1) return '昨日';
    return days + '日前';
  }

  function formatHouseworkLastDoneHtml(taskId, lastDoneMap) {
    const lastDate = lastDoneMap && taskId ? lastDoneMap[taskId] : '';
    const label = formatHouseworkLastDoneLabel(lastDate);
    return '<p class="text-[10px] housework-muted font-bold leading-tight truncate" title="最終実施: '
      + escapeHouseworkHtml(label) + '">' + escapeHouseworkHtml(label) + '</p>';
  }

  function isoToLocalDateStr(iso) {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    return formatDateStrFromObj(d);
  }

  function refreshHouseworkAlertDot() {
    if (typeof updateAppTopbarNotifDot === 'function') {
      try { updateAppTopbarNotifDot(); } catch (_) { }
    }
  }

  function getOverdueHouseworkTasks(minDays) {
    const threshold = Number(minDays) > 0 ? Math.round(Number(minDays)) : 3;
    if (!hwLoaded) loadHouseworkFromLocal();
    const today = getTodayDateStr(0);
    const lastDoneMap = getHouseworkLastDoneMap();
    const items = [];
    hwTasks.forEach((task) => {
      if (!task || !task.id) return;
      const lastDate = lastDoneMap[task.id] || '';
      let days = null;
      let label = '未実施';
      if (lastDate) {
        days = diffHouseworkDays(lastDate, today);
        if (days == null || days < threshold) return;
        label = formatHouseworkLastDoneLabel(lastDate);
      } else {
        const createdDate = isoToLocalDateStr(task.createdAt);
        days = createdDate ? diffHouseworkDays(createdDate, today) : threshold;
        if (days == null || days < threshold) return;
      }
      items.push({
        id: task.id,
        name: task.name,
        emoji: task.emoji,
        lastDate: lastDate,
        days: days,
        label: label
      });
    });
    items.sort((a, b) => (b.days - a.days) || String(a.name).localeCompare(String(b.name), 'ja'));
    return items;
  }

  function isValidChoreCategoryName(name) {
    return !!name && name.length <= HW_CHORE_CATEGORY_MAX_LENGTH && name !== '未分類' && name !== 'すべて';
  }

  function normalizeChoreCategories(raw) {
    if (!Array.isArray(raw)) {
      return HW_DEFAULT_CHORE_CATEGORIES.map(({ name, emoji }, tone) => ({ name, emoji, tone }));
    }
    const seen = new Set();
    return raw.flatMap((c) => {
      const name = typeof c?.name === 'string' ? c.name.trim() : '';
      if (!isValidChoreCategoryName(name) || seen.has(name)) return [];
      seen.add(name);
      const tone = Number.isInteger(c.tone) && HW_DEFAULT_CHORE_CATEGORIES[c.tone]
        ? c.tone : HW_DEFAULT_CHORE_CATEGORIES.length - 1;
      const emoji = HW_EMOJI_PRESETS.includes(c.emoji) ? c.emoji : HW_DEFAULT_CHORE_CATEGORIES[tone].emoji;
      return [{ name, emoji, tone }];
    });
  }

  function normalizeChoreCategory(name, categories = hwChoreCategories) {
    return categories.some((c) => c.name === name) ? name : '';
  }

  function getChoreCatMeta(name, categories = hwChoreCategories) {
    const custom = categories.find((c) => c.name === name);
    return custom ? { ...HW_DEFAULT_CHORE_CATEGORIES[custom.tone], ...custom } : HW_CHORE_UNCATEGORIZED;
  }

  function getExpenseCatMeta(name) {
    return HW_EXPENSE_CATEGORIES.find((c) => c.name === name) || HW_EXPENSE_CATEGORIES[HW_EXPENSE_CATEGORIES.length - 1];
  }

  function normalizeNonNegInt(val, maxVal = 9999999) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(maxVal, n);
  }

  function normalizePosInt(val, fallback = 1, maxVal = 999) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n) || n < 1) return fallback;
    return Math.min(maxVal, n);
  }

  function normalizeTask(raw, categories = hwChoreCategories) {
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name != null ? raw.name : '').trim();
    if (!name) return null;
    const category = normalizeChoreCategory(raw.category, categories);
    const catMeta = getChoreCatMeta(category, categories);
    const emoji = String(raw.emoji || catMeta.emoji).trim().slice(0, 8) || catMeta.emoji;
    const nowIso = new Date().toISOString();
    return {
      id: String(raw.id || genHwId('hwt')),
      name: name.slice(0, 60),
      unitPrice: normalizeNonNegInt(raw.unitPrice),
      category,
      emoji,
      memo: String(raw.memo || '').trim().slice(0, 120),
      createdAt: raw.createdAt || nowIso,
      updatedAt: raw.updatedAt || nowIso
    };
  }

  function normalizeLog(raw, categories) {
    if (!raw || typeof raw !== 'object') return null;
    const taskName = String(raw.taskName != null ? raw.taskName : '').trim();
    if (!taskName) return null;
    const category = normalizeChoreCategory(raw.category, categories);
    const catMeta = getChoreCatMeta(category, categories);
    const unitPrice = normalizeNonNegInt(raw.unitPrice);
    const count = normalizePosInt(raw.count, 1, 99);
    const amount = raw.amount != null ? normalizeNonNegInt(raw.amount) : unitPrice * count;
    const nowIso = new Date().toISOString();
    // 既存の未設定ログ（旧データ）は後方互換のため承認済みとして扱う
    const approved = raw.approved === undefined ? true : !!raw.approved;
    const approvedAt = approved ? String(raw.approvedAt || '') : '';
    return {
      id: String(raw.id || genHwId('hwl')),
      taskId: String(raw.taskId || ''),
      taskName: taskName.slice(0, 60),
      category,
      emoji: String(raw.emoji || catMeta.emoji).trim().slice(0, 8) || catMeta.emoji,
      unitPrice,
      count,
      amount,
      date: normalizeDateStr(raw.date),
      memo: String(raw.memo || '').trim().slice(0, 120),
      approved,
      approvedAt,
      createdAt: raw.createdAt || nowIso
    };
  }

  function normalizeExpense(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name != null ? raw.name : '').trim();
    if (!name) return null;
    const amount = normalizeNonNegInt(raw.amount);
    if (amount <= 0) return null;
    const category = HW_EXPENSE_CATEGORIES.some((c) => c.name === raw.category) ? raw.category : 'その他';
    const nowIso = new Date().toISOString();
    const rawSource = String(raw.source || '').trim().toLowerCase();
    const source = (rawSource === 'amazon' || rawSource === 'rakuten') ? rawSource : '';
    const sourceKey = String(raw.sourceKey || '').trim().slice(0, 120);
    const item = {
      id: String(raw.id || genHwId('hwe')),
      name: name.slice(0, 80),
      amount,
      category,
      date: normalizeDateStr(raw.date),
      memo: String(raw.memo || '').trim().slice(0, 120),
      createdAt: raw.createdAt || nowIso
    };
    if (source) item.source = source;
    if (sourceKey) item.sourceKey = sourceKey;
    return item;
  }

  function sortByDateDesc(list) {
    return list.slice().sort((a, b) => {
      const dc = String(b.date || '').localeCompare(String(a.date || ''));
      if (dc !== 0) return dc;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }

  function setHouseworkSyncStatus(text, tone = 'normal') {
    const el = document.getElementById('housework-sync-status');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'text-[10px] font-bold mt-0.5 min-h-[14px] truncate '
      + (tone === 'error' ? 'text-rose-400' : tone === 'ok' ? 'text-emerald-400' : 'housework-muted');
  }

  function notifyHouseworkToast(msg) {
    if (typeof showToast === 'function') {
      try { showToast(msg); } catch (_) { }
    }
    setHouseworkSyncStatus(msg, 'ok');
  }

  function hwLocalUpdatedAtMs() {
    try {
      const v = localStorage.getItem(HW_UPDATED_AT_KEY);
      if (!v) return 0;
      const ms = new Date(v).getTime();
      return Number.isFinite(ms) ? ms : 0;
    } catch (_) {
      return 0;
    }
  }

  function markHwDirty() {
    hwDirty = true;
    hwLocalEditGen += 1;
    try { localStorage.setItem(HW_DIRTY_KEY, '1'); } catch (_) { }
  }

  function clearHwDirty() {
    hwDirty = false;
    try { localStorage.removeItem(HW_DIRTY_KEY); } catch (_) { }
  }

  function touchHwUpdatedAt() {
    try { localStorage.setItem(HW_UPDATED_AT_KEY, new Date().toISOString()); } catch (_) { }
  }

  function normalizeHouseworkData(payload) {
    const choreCategories = normalizeChoreCategories(payload?.choreCategories);
    return {
      choreCategories,
      tasks: Array.isArray(payload?.tasks) ? payload.tasks.map((t) => normalizeTask(t, choreCategories)).filter(Boolean) : [],
      logs: sortByDateDesc(Array.isArray(payload?.logs) ? payload.logs.map((l) => normalizeLog(l, choreCategories)).filter(Boolean) : []),
      expenses: sortByDateDesc(Array.isArray(payload?.expenses) ? payload.expenses.map(normalizeExpense).filter(Boolean) : [])
    };
  }

  function getHouseworkSnapshotData() {
    return { choreCategories: hwChoreCategories, tasks: hwTasks, logs: hwLogs, expenses: hwExpenses };
  }

  function setHouseworkSnapshotData(data) {
    hwChoreCategories = data.choreCategories;
    hwTasks = data.tasks;
    hwLogs = data.logs;
    hwExpenses = data.expenses;
    hwLoaded = true;
  }

  function loadHouseworkFromLocal() {
    let data;
    try {
      const raw = localStorage.getItem(HW_DATA_KEY);
      data = normalizeHouseworkData(raw ? JSON.parse(raw) : null);
    } catch (_) {
      data = normalizeHouseworkData(null);
    }
    setHouseworkSnapshotData(data);
  }

  function saveHouseworkToLocal(options = {}) {
    const touch = options.touch !== false;
    const queueCloud = options.queueCloud !== false;
    try {
      localStorage.setItem(HW_DATA_KEY, JSON.stringify(getHouseworkSnapshotData()));
    } catch (e) {
      console.warn('Housework localStorage write failed:', e);
    }
    if (touch) {
      touchHwUpdatedAt();
      markHwDirty();
    }
    if (queueCloud) queueHouseworkCloudSync();
    refreshHouseworkAlertDot();
  }

  async function ensureHouseworkStore() {
    if (hwStoreReady || typeof callAPI !== 'function') return;
    await callAPI('addConfigRecord', {
      folder: HW_CLOUD_FOLDER,
      file: HW_CLOUD_FILE
    }, { silent: true });
    hwStoreReady = true;
  }

  function parseCloudHouseworkSnapshot(row) {
    if (!row || row.content == null) return null;
    try {
      const payload = JSON.parse(row.content);
      if (!payload || typeof payload !== 'object') return null;
      const updatedAt = new Date(payload.updatedAt || 0).getTime();
      if (!Number.isFinite(updatedAt)) return null;
      return {
        cloudId: row.id != null ? String(row.id) : '',
        ...normalizeHouseworkData(payload),
        updatedAt,
        updatedAtIso: new Date(updatedAt).toISOString()
      };
    } catch (_) {
      return null;
    }
  }

  async function fetchCloudHouseworkSnapshot() {
    if (typeof callAPI !== 'function') return null;
    const items = await callAPI('getFolderFileItems', {
      folder: HW_CLOUD_FOLDER,
      file: HW_CLOUD_FILE
    }, { silent: true });
    if (!Array.isArray(items) || !items.length) return null;
    const parsed = items.map(parseCloudHouseworkSnapshot).filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (!parsed.length) return null;
    parsed[0].extraIds = parsed.slice(1).map((p) => p.cloudId).filter(Boolean);
    return parsed[0];
  }

  function applyHouseworkDataFromCloud(snap) {
    if (!snap) return false;
    setHouseworkSnapshotData(snap);
    if (hwChoreCategoryFilter && !normalizeChoreCategory(hwChoreCategoryFilter)) hwChoreCategoryFilter = null;
    const taskModal = document.getElementById('modal-housework-task');
    if (taskModal && !taskModal.classList.contains('hidden')) {
      if (hwTaskModalCategory && !normalizeChoreCategory(hwTaskModalCategory)) {
        const editId = document.getElementById('hw-task-edit-id')?.value;
        hwTaskModalCategory = hwTasks.find((t) => t.id === editId)?.category || '';
      }
      renderHwTaskModalPickers();
    }
    if (document.getElementById('modal-housework-categories')?.open) renderHouseworkCategoryList();
    saveHouseworkToLocal({ touch: false, queueCloud: false });
    try {
      if (snap.updatedAtIso) localStorage.setItem(HW_UPDATED_AT_KEY, snap.updatedAtIso);
    } catch (_) { }
    clearHwDirty();
    const undoBar = document.getElementById('housework-undo-bar');
    if (undoBar && !undoBar.classList.contains('hidden')) renderHwUndoBar(false);
    return true;
  }

  async function publishHouseworkData(prefetched, options = {}) {
    if (typeof callAPI !== 'function') return;
    await ensureHouseworkStore();
    let localUpdatedAt = hwLocalUpdatedAtMs();
    if (!localUpdatedAt) {
      const nowIso = new Date().toISOString();
      try { localStorage.setItem(HW_UPDATED_AT_KEY, nowIso); } catch (_) { }
      localUpdatedAt = new Date(nowIso).getTime();
    }
    const existing = prefetched === undefined ? await fetchCloudHouseworkSnapshot() : prefetched;
    if (existing && existing.updatedAt > localUpdatedAt && !hwDirty) {
      if (applyHouseworkDataFromCloud(existing)) renderHouseworkAll();
      return;
    }
    const updatedAt = new Date(Math.max(localUpdatedAt, Date.now())).toISOString();
    try { localStorage.setItem(HW_UPDATED_AT_KEY, updatedAt); } catch (_) { }
    const publishedGen = hwLocalEditGen;
    const payload = JSON.stringify({
      v: 1,
      updatedAt,
      ...getHouseworkSnapshotData()
    });
    const keepalive = options.keepalive === true;
    if (typeof upsertSystemSnapshotRecord === 'function') {
      await upsertSystemSnapshotRecord({
        cloudId: existing && existing.cloudId,
        extraIds: existing && existing.extraIds,
        folder: HW_CLOUD_FOLDER,
        file: HW_CLOUD_FILE,
        content: payload,
        keepalive
      });
    } else {
      const res = await callAPI('addDataRecord', {
        folder: HW_CLOUD_FOLDER,
        file: HW_CLOUD_FILE,
        content: payload
      }, { silent: true, keepalive });
      if (!res || !res.success) throw new Error('housework_sync_failed');
    }
    if (hwLocalEditGen === publishedGen) clearHwDirty();
  }

  function queueHouseworkCloudSync() {
    if (hwCloudTimer) clearTimeout(hwCloudTimer);
    setHouseworkSyncStatus('保存中…');
    hwCloudTimer = setTimeout(() => {
      hwCloudTimer = null;
      publishHouseworkData()
        .then(() => {
          const t = new Date().toLocaleTimeString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { hour: '2-digit', minute: '2-digit' });
          setHouseworkSyncStatus('同期済み ' + t, 'ok');
        })
        .catch(() => {
          setHouseworkSyncStatus('オフライン（端末に保存済み）', 'error');
        });
    }, 300);
  }

  function flushHouseworkCloudSyncNow() {
    if (!hwDirty && !hwCloudTimer) return;
    if (hwCloudTimer) {
      clearTimeout(hwCloudTimer);
      hwCloudTimer = null;
    }
    if (typeof callAPI !== 'function') return;
    publishHouseworkData(undefined, { keepalive: true }).catch(() => { });
  }

  async function syncHouseworkData(options = {}) {
    if (typeof callAPI !== 'function') return null;
    if (!hwLoaded) loadHouseworkFromLocal();
    const wantRender = options.render !== false;
    const forceCloud = options.forceCloud === true;
    if (hwSyncPromise) {
      try { await hwSyncPromise; } catch (_) { }
      if (wantRender) renderHouseworkAll();
      return;
    }
    const btn = document.getElementById('housework-sync-btn');
    if (btn) btn.classList.add('is-syncing');
    if (wantRender) setHouseworkSyncStatus('同期中…');
    hwSyncPromise = (async () => {
      const startGen = hwLocalEditGen;
      let cloud = null;
      try { cloud = await fetchCloudHouseworkSnapshot(); } catch (_) { cloud = null; }
      const editedDuringFetch = hwLocalEditGen !== startGen;
      const localUpdatedAt = hwLocalUpdatedAtMs();
      if (forceCloud && cloud && !editedDuringFetch) {
        if (applyHouseworkDataFromCloud(cloud) && wantRender) renderHouseworkAll();
      } else if (hwDirty || editedDuringFetch) {
        await publishHouseworkData(cloud);
      } else if (cloud && (!localUpdatedAt || cloud.updatedAt > localUpdatedAt)) {
        if (applyHouseworkDataFromCloud(cloud) && wantRender) renderHouseworkAll();
      } else if (!cloud && (hwTasks.length || hwLogs.length || hwExpenses.length || localUpdatedAt > 0)) {
        await publishHouseworkData(null);
      }
      const t = new Date().toLocaleTimeString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { hour: '2-digit', minute: '2-digit' });
      setHouseworkSyncStatus('同期済み ' + t, 'ok');
    })();
    try {
      await hwSyncPromise;
    } catch (_) {
      setHouseworkSyncStatus('オフライン（端末のみ）', 'error');
    } finally {
      if (btn) btn.classList.remove('is-syncing');
      hwSyncPromise = null;
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushHouseworkCloudSyncNow();
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      flushHouseworkCloudSyncNow();
    });
  }

  // ==========================================
  // 集計・期間フィルタ
  // ==========================================
  function getTargetMonthParts() {
    const base = new Date();
    const d = new Date(base.getFullYear(), base.getMonth() + hwMonthOffset, 1);
    const ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const label = d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
    return { ym, label };
  }

  function getActivePeriodInfo() {
    if (hwPeriod === 'month') {
      const m = getTargetMonthParts();
      return { kind: 'month', ym: m.ym, label: m.label };
    }
    if (hwPeriod === 'week') {
      const start = getTodayDateStr(-6);
      const end = getTodayDateStr(0);
      return { kind: 'week', start, end, label: '直近7日間' };
    }
    return { kind: 'all', label: '全期間' };
  }

  function matchesPeriodDate(dateStr, info) {
    if (!dateStr) return false;
    if (info.kind === 'month') return dateStr.slice(0, 7) === info.ym;
    if (info.kind === 'week') return dateStr >= info.start && dateStr <= info.end;
    return true;
  }

  function getPeriodFilteredData() {
    const info = getActivePeriodInfo();
    const logs = hwLogs.filter((l) => matchesPeriodDate(l.date, info));
    const approvedLogs = logs.filter((l) => !!l.approved);
    const pendingLogs = logs.filter((l) => !l.approved);
    const expenses = hwExpenses.filter((e) => matchesPeriodDate(e.date, info));
    const houseworkTotal = approvedLogs.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
    const pendingHouseworkTotal = pendingLogs.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
    const expenseTotal = expenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    const choreCount = approvedLogs.reduce((acc, l) => acc + (Number(l.count) || 1), 0);
    const pendingChoreCount = pendingLogs.reduce((acc, l) => acc + (Number(l.count) || 1), 0);
    const pendingLogCount = pendingLogs.length;
    const expenseCount = expenses.length;
    const balance = houseworkTotal - expenseTotal;
    return {
      info,
      logs,
      approvedLogs,
      pendingLogs,
      expenses,
      houseworkTotal,
      pendingHouseworkTotal,
      expenseTotal,
      balance,
      choreCount,
      pendingChoreCount,
      pendingLogCount,
      expenseCount
    };
  }

  // ==========================================
  // サブタブ・期間切替
  // ==========================================
  function setHouseworkSubTab(tab) {
    hwSubTab = (tab === 'chores' || tab === 'expenses') ? tab : 'overview';
    try { localStorage.setItem(HW_SUBTAB_KEY, hwSubTab); } catch (_) { }
    renderHouseworkAll();
    if (hwSubTab === 'expenses') {
      refreshShoppingEmailSyncStatus(false);
    }
    const modeEl = document.getElementById('housework-mode');
    if (modeEl) modeEl.scrollTop = 0;
  }

  function setHouseworkPeriod(period) {
    hwPeriod = (period === 'month' || period === 'week') ? period : 'all';
    if (hwPeriod === 'month') hwMonthOffset = 0;
    try { localStorage.setItem(HW_PERIOD_KEY, hwPeriod); } catch (_) { }
    renderHouseworkAll();
  }

  function shiftHouseworkMonth(delta) {
    hwMonthOffset = Math.min(0, hwMonthOffset + (parseInt(delta, 10) || 0));
    renderHouseworkAll();
  }

  const hwTaskNameCollator = (typeof Intl !== 'undefined' && Intl.Collator)
    ? new Intl.Collator('ja', { numeric: true, sensitivity: 'base' })
    : null;

  function compareHouseworkTaskNames(a, b) {
    const na = String(a && a.name ? a.name : '');
    const nb = String(b && b.name ? b.name : '');
    return hwTaskNameCollator ? hwTaskNameCollator.compare(na, nb) : na.localeCompare(nb);
  }

  function getHouseworkTaskTimeMs(task) {
    const c = Date.parse(task && task.createdAt ? task.createdAt : '');
    if (Number.isFinite(c)) return c;
    const u = Date.parse(task && task.updatedAt ? task.updatedAt : '');
    return Number.isFinite(u) ? u : 0;
  }

  function getChoreCategoryOrder(catName) {
    const idx = hwChoreCategories.findIndex((c) => c.name === catName);
    return idx >= 0 ? idx : hwChoreCategories.length;
  }

  function sortHouseworkTasks(tasks, mode) {
    const sortMode = mode || hwTaskSort;
    const list = (Array.isArray(tasks) ? tasks : []).map((t, idx) => ({ t, idx }));
    list.sort((a, b) => {
      if (sortMode === 'az') {
        const cmp = compareHouseworkTaskNames(a.t, b.t);
        if (cmp !== 0) return cmp;
        return getHouseworkTaskTimeMs(b.t) - getHouseworkTaskTimeMs(a.t) || (b.idx - a.idx);
      }
      if (sortMode === 'category') {
        const catDiff = getChoreCategoryOrder(a.t.category) - getChoreCategoryOrder(b.t.category);
        if (catDiff !== 0) return catDiff;
        const cmp = compareHouseworkTaskNames(a.t, b.t);
        if (cmp !== 0) return cmp;
        return getHouseworkTaskTimeMs(b.t) - getHouseworkTaskTimeMs(a.t) || (b.idx - a.idx);
      }
      // 新しい順
      const timeDiff = getHouseworkTaskTimeMs(b.t) - getHouseworkTaskTimeMs(a.t);
      if (timeDiff !== 0) return timeDiff;
      const updDiff = (Date.parse(b.t.updatedAt || '') || 0) - (Date.parse(a.t.updatedAt || '') || 0);
      if (updDiff !== 0) return updDiff;
      return b.idx - a.idx;
    });
    return list.map((x) => x.t);
  }

  function groupHouseworkTasksByCategory(tasks) {
    const groups = new Map();
    tasks.forEach((task) => {
      const cat = task.category;
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(task);
    });
    return Array.from(groups.entries());
  }

  function setHouseworkTaskSort(mode) {
    hwTaskSort = (mode === 'newest' || mode === 'az') ? mode : 'category';
    try { localStorage.setItem(HW_TASK_SORT_KEY, hwTaskSort); } catch (_) { }
    renderHouseworkChoresView();
  }

  function setHouseworkChoreCategoryFilter(cat = null) {
    hwChoreCategoryFilter = cat === null ? null : normalizeChoreCategory(cat);
    renderHouseworkChoresView();
  }

  function setHouseworkExpenseCategoryFilter(cat) {
    hwExpenseCategoryFilter = String(cat || 'すべて');
    renderHouseworkExpensesView();
  }

  function setHouseworkLogViewFilter(mode) {
    hwLogViewFilter = (mode === 'pending' || mode === 'approved') ? mode : 'split';
    try { localStorage.setItem(HW_LOG_FILTER_KEY, hwLogViewFilter); } catch (_) { }
    renderHouseworkChoresView();
  }

  function openPendingChoresReview() {
    hwSubTab = 'chores';
    try { localStorage.setItem(HW_SUBTAB_KEY, hwSubTab); } catch (_) { }
    if (hwLogViewFilter === 'approved') {
      hwLogViewFilter = 'split';
      try { localStorage.setItem(HW_LOG_FILTER_KEY, hwLogViewFilter); } catch (_) { }
    }
    renderHouseworkAll();
    const el = document.getElementById('hw-pending-section');
    if (el && typeof el.scrollIntoView === 'function') {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { el.scrollIntoView(); }
    }
  }

  // ==========================================
  // ワンタップ家事完了・取り消し・出費クイック追加
  // ==========================================
  function pruneHwUndoStack() {
    hwUndoStack = hwUndoStack.filter((entry) => {
      if (!entry || !entry.id) return false;
      const log = hwLogs.find((l) => l.id === entry.id);
      return !!log && !log.approved;
    });
  }

  function renderHwUndoBar(animate = false) {
    pruneHwUndoStack();
    if (!hwUndoStack.length) {
      hideHwUndoBar();
      return;
    }
    const entry = hwUndoStack[hwUndoStack.length - 1];
    const bar = document.getElementById('housework-undo-bar');
    const txt = document.getElementById('housework-undo-text');
    if (txt) txt.textContent = entry.text;
    if (bar) {
      bar.classList.remove('hidden');
      if (animate) {
        bar.classList.remove('is-hw-undo-pop');
        void bar.offsetWidth;
        bar.classList.add('is-hw-undo-pop');
      }
    }
    if (hwUndoTimer) clearTimeout(hwUndoTimer);
    hwUndoTimer = setTimeout(() => {
      hideHwUndoBar();
    }, HW_UNDO_TIMEOUT_MS);
  }

  function showHwUndoBar(logId, text) {
    if (!logId) return;
    hwUndoStack = hwUndoStack.filter((entry) => entry && entry.id !== logId);
    hwUndoStack.push({ id: logId, text: String(text || '') });
    while (hwUndoStack.length > HW_UNDO_MAX) {
      hwUndoStack.shift();
    }
    renderHwUndoBar(true);
  }

  function removeHwUndoStackById(logId) {
    if (!logId) return;
    const prevLen = hwUndoStack.length;
    hwUndoStack = hwUndoStack.filter((entry) => entry && entry.id !== logId);
    if (hwUndoStack.length !== prevLen) {
      const bar = document.getElementById('housework-undo-bar');
      if (bar && !bar.classList.contains('hidden')) {
        renderHwUndoBar(false);
      }
    }
  }

  function hideHwUndoBar() {
    hwUndoStack = [];
    if (hwUndoTimer) {
      clearTimeout(hwUndoTimer);
      hwUndoTimer = null;
    }
    const bar = document.getElementById('housework-undo-bar');
    if (bar) bar.classList.add('hidden');
  }

  function undoLastHouseworkCompletion() {
    if (!hwLoaded) loadHouseworkFromLocal();
    pruneHwUndoStack();
    const entry = hwUndoStack.pop();
    if (!entry) {
      hideHwUndoBar();
      return;
    }
    const idx = hwLogs.findIndex((l) => l.id === entry.id);
    if (idx < 0) {
      if (hwUndoStack.length > 0) renderHwUndoBar(false);
      else hideHwUndoBar();
      return;
    }
    const removed = hwLogs.splice(idx, 1)[0];
    saveHouseworkToLocal();
    renderHouseworkAll();
    if (hwUndoStack.length > 0) {
      renderHwUndoBar(false);
    } else {
      hideHwUndoBar();
    }
    notifyHouseworkToast('「' + removed.taskName + '」の完了を取り消しました');
  }

  function findHouseworkActionButton(attrName, taskId) {
    const btns = document.querySelectorAll('button[' + attrName + ']');
    for (let i = 0; i < btns.length; i++) {
      if (btns[i].getAttribute(attrName) === taskId) return btns[i];
    }
    return null;
  }

  function triggerHouseworkBtnFlash(btn) {
    if (!btn) return;
    if (btn._hwFxTimer) {
      clearTimeout(btn._hwFxTimer);
      btn._hwFxTimer = null;
    }
    btn.classList.remove('is-hw-completed-fx');
    void btn.offsetWidth;
    btn.classList.add('is-hw-completed-fx');
    btn._hwFxTimer = setTimeout(() => {
      btn.classList.remove('is-hw-completed-fx');
      btn._hwFxTimer = null;
    }, 680);
  }

  function playHouseworkCompleteEffect(task, log, opts) {
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([12, 24, 18]);
      }
    } catch (_) { }

    if (typeof document === 'undefined' || !document.body) return;
    const o = opts || {};

    let targetBtn = null;
    if (o.source === 'quick') {
      targetBtn = findHouseworkActionButton('data-hw-quick-btn-id', task.id);
    } else if (o.source === 'chore-list') {
      targetBtn = findHouseworkActionButton('data-hw-chore-btn-id', task.id);
    } else {
      targetBtn = findHouseworkActionButton('data-hw-quick-btn-id', task.id)
        || findHouseworkActionButton('data-hw-chore-btn-id', task.id);
    }
    triggerHouseworkBtnFlash(targetBtn);

    let originX = null;
    let originY = null;
    if (Number.isFinite(o.clientX) && Number.isFinite(o.clientY) && (o.clientX !== 0 || o.clientY !== 0)) {
      originX = o.clientX;
      originY = o.clientY;
    } else if (targetBtn && typeof targetBtn.getBoundingClientRect === 'function') {
      const r = targetBtn.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) {
        originX = r.left + r.width / 2;
        originY = r.top + r.height / 2;
      }
    }
    if ((originX === null || originY === null) && o.fallbackRect && o.fallbackRect.width > 0 && o.fallbackRect.height > 0) {
      originX = o.fallbackRect.left + o.fallbackRect.width / 2;
      originY = o.fallbackRect.top + o.fallbackRect.height / 2;
    }
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    if (originX === null || originY === null) {
      originX = vw / 2;
      originY = vh * 0.45;
    }
    const minX = Math.min(64, vw / 2);
    const maxX = Math.max(minX, vw - 64);
    const minY = Math.min(64, vh / 2);
    const maxY = Math.max(minY, vh - 80);
    originX = Math.max(minX, Math.min(maxX, originX));
    originY = Math.max(minY, Math.min(maxY, originY));

    let layer = document.getElementById('hw-fx-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'hw-fx-layer';
      layer.className = 'hw-fx-layer';
      layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
    }
    while (layer.children.length >= 8) {
      layer.removeChild(layer.firstElementChild);
    }

    const origin = document.createElement('div');
    origin.className = 'hw-fx-origin';
    origin.style.left = Math.round(originX) + 'px';
    origin.style.top = Math.round(originY) + 'px';

    const ring1 = document.createElement('div');
    ring1.className = 'hw-fx-ring';
    const ring2 = document.createElement('div');
    ring2.className = 'hw-fx-ring hw-fx-ring-2';
    origin.appendChild(ring1);
    origin.appendChild(ring2);

    const palette = ['#34d399', '#2dd4bf', '#10b981', '#fbbf24', '#38bdf8', '#a7f3d0'];
    const particleCount = 14;
    for (let i = 0; i < particleCount; i++) {
      const p = document.createElement('span');
      const kindIdx = i % 3;
      const kind = kindIdx === 0 ? 'dot' : (kindIdx === 1 ? 'pill' : 'star');
      p.className = 'hw-fx-particle hw-fx-particle--' + kind;
      if (kind === 'star') p.textContent = '✦';

      const angle = ((Math.PI * 2) / particleCount) * i + (Math.random() - 0.5) * 0.35;
      const dist = 38 + Math.random() * 52;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 14;
      const rot = (Math.random() > 0.5 ? 1 : -1) * (90 + Math.random() * 140);
      const scale = 0.75 + Math.random() * 0.55;
      const dur = 0.56 + Math.random() * 0.26;
      const delay = Math.random() * 0.08;
      const color = palette[i % palette.length];

      p.style.setProperty('--dx', dx.toFixed(1) + 'px');
      p.style.setProperty('--dy', dy.toFixed(1) + 'px');
      p.style.setProperty('--rot', rot.toFixed(0) + 'deg');
      p.style.setProperty('--scale', scale.toFixed(2));
      p.style.setProperty('--dur', dur.toFixed(2) + 's');
      p.style.setProperty('--delay', delay.toFixed(2) + 's');
      p.style.setProperty('--color', color);
      origin.appendChild(p);
    }

    const pill = document.createElement('div');
    pill.className = 'hw-fx-float-pill';
    const emojiSpan = document.createElement('span');
    emojiSpan.textContent = task.emoji || '✨';
    const textSpan = document.createElement('span');
    textSpan.textContent = log.amount > 0 ? ('✓ +' + formatYen(log.amount)) : '✓ 完了';
    pill.appendChild(emojiSpan);
    pill.appendChild(textSpan);
    origin.appendChild(pill);

    layer.appendChild(origin);
    setTimeout(() => {
      if (origin.parentNode) origin.parentNode.removeChild(origin);
    }, 1000);
  }

  function completeHouseworkTask(taskId, triggerEl, ev) {
    if (!hwLoaded) loadHouseworkFromLocal();
    const task = hwTasks.find((t) => t.id === taskId);
    if (!task) return;

    let source = '';
    let fallbackRect = null;
    if (triggerEl && typeof triggerEl.getAttribute === 'function') {
      if (triggerEl.getAttribute('data-hw-quick-btn-id')) {
        source = 'quick';
      } else if (triggerEl.getAttribute('data-hw-chore-btn-id')) {
        source = 'chore-list';
      }
      if (typeof triggerEl.getBoundingClientRect === 'function') {
        const r = triggerEl.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0) {
          fallbackRect = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
    }

    let clientX = null;
    let clientY = null;
    if (ev) {
      if (Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY) && (ev.clientX !== 0 || ev.clientY !== 0)) {
        clientX = ev.clientX;
        clientY = ev.clientY;
      } else if (ev.changedTouches && ev.changedTouches[0]) {
        const t = ev.changedTouches[0];
        if (Number.isFinite(t.clientX) && Number.isFinite(t.clientY)) {
          clientX = t.clientX;
          clientY = t.clientY;
        }
      }
    }

    const log = normalizeLog({
      id: genHwId('hwl'),
      taskId: task.id,
      taskName: task.name,
      category: task.category,
      emoji: task.emoji,
      unitPrice: task.unitPrice,
      count: 1,
      amount: task.unitPrice,
      date: getTodayDateStr(),
      memo: '',
      approved: false,
      approvedAt: '',
      createdAt: new Date().toISOString()
    });
    if (!log) return;
    hwLogs.unshift(log);
    hwLogs = sortByDateDesc(hwLogs);
    saveHouseworkToLocal();
    renderHouseworkAll();
    const msg = task.emoji + ' ' + task.name + ' 完了（未承認） +' + formatYen(log.amount);
    showHwUndoBar(log.id, msg);
    playHouseworkCompleteEffect(task, log, { source, clientX, clientY, fallbackRect });
    notifyHouseworkToast(msg);
  }

  function cancelHouseworkTaskCompletion(taskId) {
    if (!hwLoaded) loadHouseworkFromLocal();
    const data = getPeriodFilteredData();
    const target = data.pendingLogs.find((l) => l.taskId === taskId)
      || hwLogs.find((l) => !l.approved && l.taskId === taskId);
    if (!target) return;
    const count = Number(target.count) || 1;
    if (count > 1) {
      target.count = count - 1;
      target.amount = (Number(target.unitPrice) || 0) * target.count;
      saveHouseworkToLocal();
      renderHouseworkAll();
      notifyHouseworkToast('「' + target.taskName + '」の完了を1回取り消しました（残り' + target.count + '回）');
      return;
    }
    const idx = hwLogs.findIndex((l) => l.id === target.id);
    if (idx < 0) return;
    hwLogs.splice(idx, 1);
    removeHwUndoStackById(target.id);
    saveHouseworkToLocal();
    renderHouseworkAll();
    notifyHouseworkToast('「' + target.taskName + '」の完了を取り消しました');
  }

  function cancelHouseworkLog(logId) {
    if (!hwLoaded) loadHouseworkFromLocal();
    const idx = hwLogs.findIndex((l) => l.id === logId);
    if (idx < 0 || hwLogs[idx].approved) return;
    const removed = hwLogs.splice(idx, 1)[0];
    removeHwUndoStackById(logId);
    saveHouseworkToLocal();
    renderHouseworkAll();
    notifyHouseworkToast('「' + removed.taskName + '」の完了を取り消しました');
  }

  function approveHouseworkLog(logId) {
    if (!hwLoaded) loadHouseworkFromLocal();
    const log = hwLogs.find((l) => l.id === logId);
    if (!log || log.approved) return;
    log.approved = true;
    log.approvedAt = new Date().toISOString();
    removeHwUndoStackById(log.id);
    saveHouseworkToLocal();
    renderHouseworkAll();
    notifyHouseworkToast('✅ 「' + log.taskName + '」を承認しました (+' + formatYen(log.amount) + ')');
  }

  function unapproveHouseworkLog(logId) {
    if (!hwLoaded) loadHouseworkFromLocal();
    const log = hwLogs.find((l) => l.id === logId);
    if (!log || !log.approved) return;
    log.approved = false;
    log.approvedAt = '';
    saveHouseworkToLocal();
    renderHouseworkAll();
    notifyHouseworkToast('⏳ 「' + log.taskName + '」を未承認に戻しました');
  }

  function approveAllPendingHouseworkLogs() {
    if (!hwLoaded) loadHouseworkFromLocal();
    const data = getPeriodFilteredData();
    const targets = data.pendingLogs;
    if (!targets.length) {
      notifyHouseworkToast('未承認の家事はありません');
      return;
    }
    const msg = data.info.label + 'の未承認 ' + targets.length + '件（+' + formatYen(data.pendingHouseworkTotal) + '）をすべて承認しますか？';
    if (!confirm(msg)) return;
    const nowIso = new Date().toISOString();
    targets.forEach((l) => {
      l.approved = true;
      l.approvedAt = nowIso;
    });
    hideHwUndoBar();
    saveHouseworkToLocal();
    renderHouseworkAll();
    notifyHouseworkToast('✅ ' + targets.length + '件（+' + formatYen(data.pendingHouseworkTotal) + '）を一括承認しました');
  }

  function addStarterHouseworkTasks() {
    if (!hwLoaded) loadHouseworkFromLocal();
    const nowIso = new Date().toISOString();
    let added = 0;
    HW_STARTER_TASKS.forEach((p) => {
      if (hwTasks.some((t) => t.name === p.name)) return;
      const task = normalizeTask({
        id: genHwId('hwt'),
        name: p.name,
        unitPrice: p.unitPrice,
        category: p.category,
        emoji: p.emoji,
        memo: p.memo || '',
        createdAt: nowIso,
        updatedAt: nowIso
      });
      if (task) {
        hwTasks.push(task);
        added += 1;
      }
    });
    if (added > 0) {
      saveHouseworkToLocal();
      renderHouseworkAll();
      notifyHouseworkToast('サンプル家事を' + added + '件追加しました');
    } else {
      notifyHouseworkToast('サンプル家事はすべて登録済みです');
    }
  }

  function selectQuickExpCategory(cat) {
    hwQuickExpCategory = HW_EXPENSE_CATEGORIES.some((c) => c.name === cat) ? cat : 'その他';
    renderQuickExpenseCategories();
  }

  function bumpQuickExpenseAmount(delta) {
    const el = document.getElementById('hw-quick-exp-amount');
    if (!el) return;
    const cur = normalizeNonNegInt(el.value);
    el.value = String(cur + (parseInt(delta, 10) || 0));
  }

  function submitQuickExpense() {
    if (!hwLoaded) loadHouseworkFromLocal();
    const nameEl = document.getElementById('hw-quick-exp-name');
    const amtEl = document.getElementById('hw-quick-exp-amount');
    const errEl = document.getElementById('hw-quick-exp-error');
    const name = String(nameEl ? nameEl.value : '').trim();
    const amount = normalizeNonNegInt(amtEl ? amtEl.value : 0);

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };
    if (errEl) errEl.classList.add('hidden');

    if (!name) {
      showErr('出費名を入力してください');
      if (nameEl) nameEl.focus();
      return;
    }
    if (amount <= 0) {
      showErr('金額を1P以上で入力してください');
      if (amtEl) amtEl.focus();
      return;
    }

    const exp = normalizeExpense({
      id: genHwId('hwe'),
      name,
      amount,
      category: hwQuickExpCategory,
      date: getTodayDateStr(),
      memo: '',
      createdAt: new Date().toISOString()
    });
    if (!exp) return;

    hwExpenses.unshift(exp);
    hwExpenses = sortByDateDesc(hwExpenses);
    if (nameEl) nameEl.value = '';
    if (amtEl) amtEl.value = '';
    saveHouseworkToLocal();
    renderHouseworkAll();
    notifyHouseworkToast('💸 ' + exp.name + ' (' + formatYen(exp.amount) + ') を登録しました');
  }

  // ==========================================
  // グラフデータ構築 & Chart.js 描画
  // ==========================================
  function setHouseworkChartMode(mode) {
    hwChartMode = (mode === 'cumulative' || mode === 'breakdown') ? mode : 'daily';
    try { localStorage.setItem(HW_CHART_MODE_KEY, hwChartMode); } catch (_) { }
    renderHouseworkChart();
  }

  function setHouseworkChartRange(range) {
    const r = parseInt(range, 10);
    hwChartRange = (r === 7 || r === 30 || r === 180) ? r : 14;
    try { localStorage.setItem(HW_CHART_RANGE_KEY, String(hwChartRange)); } catch (_) { }
    renderHouseworkChart();
  }

  function setHouseworkBreakdownType(type) {
    hwBreakdownType = type === 'expenses' ? 'expenses' : 'chores';
    renderHouseworkChart();
  }

  function syncHouseworkChartControls() {
    ['daily', 'cumulative', 'breakdown'].forEach((m) => {
      const btn = document.getElementById('hw-chart-mode-' + m);
      if (btn) {
        btn.classList.toggle('is-active', hwChartMode === m);
        btn.setAttribute('aria-pressed', hwChartMode === m ? 'true' : 'false');
      }
    });
    [7, 14, 30, 180].forEach((r) => {
      const btn = document.getElementById('hw-chart-range-' + r);
      if (btn) btn.classList.toggle('is-active', hwChartRange === r);
    });
    const rangeWrap = document.getElementById('hw-chart-range-wrap');
    const breakdownWrap = document.getElementById('hw-chart-breakdown-wrap');
    if (rangeWrap) rangeWrap.classList.toggle('hidden', hwChartMode === 'breakdown');
    if (breakdownWrap) breakdownWrap.classList.toggle('hidden', hwChartMode !== 'breakdown');

    const btnChores = document.getElementById('hw-chart-breakdown-chores');
    const btnExpenses = document.getElementById('hw-chart-breakdown-expenses');
    if (btnChores) btnChores.classList.toggle('is-active', hwBreakdownType === 'chores');
    if (btnExpenses) btnExpenses.classList.toggle('is-active', hwBreakdownType === 'expenses');

    const subEl = document.getElementById('hw-chart-subtitle');
    if (subEl) {
      if (hwChartMode === 'daily') {
        subEl.textContent = hwChartRange === 180 ? '月別の家事・支出と累計収支' : '日別の家事・支出と累計収支';
      } else if (hwChartMode === 'cumulative') {
        subEl.textContent = '期間内の累計収支（家事 − 支出）の推移';
      } else {
        const pInfo = getActivePeriodInfo();
        subEl.textContent = pInfo.label + 'の' + (hwBreakdownType === 'expenses' ? '支出カテゴリ別内訳' : '家事カテゴリ別内訳');
      }
    }
  }

  function buildTimeSeriesBuckets(rangeDays) {
    const buckets = [];
    const bucketMap = new Map();

    if (rangeDays === 180) {
      const now = new Date();
      for (let i = 5; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        const label = (d.getMonth() + 1) + '月';
        const fullLabel = d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
        const obj = { key, label, fullLabel, earned: 0, spent: 0, net: 0, cumEarned: 0, cumSpent: 0, cumNet: 0 };
        buckets.push(obj);
        bucketMap.set(key, obj);
      }
      hwLogs.filter((l) => l.approved).forEach((l) => {
        const b = bucketMap.get(String(l.date || '').slice(0, 7));
        if (b) b.earned += (Number(l.amount) || 0);
      });
      hwExpenses.forEach((e) => {
        const b = bucketMap.get(String(e.date || '').slice(0, 7));
        if (b) b.spent += (Number(e.amount) || 0);
      });
    } else {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      for (let i = rangeDays - 1; i >= 0; i -= 1) {
        const d = new Date(today.getTime());
        d.setDate(d.getDate() - i);
        const key = formatDateStrFromObj(d);
        const label = (d.getMonth() + 1) + '/' + d.getDate();
        const fullLabel = d.getFullYear() + '/' + label + ' (' + HW_WEEKDAY_NAMES[d.getDay()] + ')';
        const obj = { key, label, fullLabel, earned: 0, spent: 0, net: 0, cumEarned: 0, cumSpent: 0, cumNet: 0 };
        buckets.push(obj);
        bucketMap.set(key, obj);
      }
      hwLogs.filter((l) => l.approved).forEach((l) => {
        const b = bucketMap.get(l.date);
        if (b) b.earned += (Number(l.amount) || 0);
      });
      hwExpenses.forEach((e) => {
        const b = bucketMap.get(e.date);
        if (b) b.spent += (Number(e.amount) || 0);
      });
    }

    let runEarned = 0;
    let runSpent = 0;
    let hasData = false;
    buckets.forEach((b) => {
      if (b.earned > 0 || b.spent > 0) hasData = true;
      b.net = b.earned - b.spent;
      runEarned += b.earned;
      runSpent += b.spent;
      b.cumEarned = runEarned;
      b.cumSpent = runSpent;
      b.cumNet = runEarned - runSpent;
    });

    return { buckets, hasData };
  }

  function buildBreakdownData() {
    const data = getPeriodFilteredData();
    const map = new Map();
    const isExp = hwBreakdownType === 'expenses';

    if (isExp) {
      data.expenses.forEach((e) => {
        const meta = getExpenseCatMeta(e.category);
        if (!map.has(e.category)) {
          map.set(e.category, { label: e.category, emoji: meta.emoji, color: meta.color, total: 0, count: 0 });
        }
        const entry = map.get(e.category);
        entry.total += (Number(e.amount) || 0);
        entry.count += 1;
      });
    } else {
      data.approvedLogs.forEach((l) => {
        const meta = getChoreCatMeta(l.category);
        if (!map.has(l.category)) {
          map.set(l.category, { label: meta.name, emoji: meta.emoji, color: meta.color, total: 0, count: 0 });
        }
        const entry = map.get(l.category);
        entry.total += (Number(l.amount) || 0);
        entry.count += (Number(l.count) || 1);
      });
    }

    const items = Array.from(map.values()).filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
    const grandTotal = items.reduce((acc, x) => acc + x.total, 0);
    return { items, grandTotal, isExp };
  }

  function getHouseworkChartPalette() {
    const isLight = document.documentElement.dataset.themeTone === 'light';
    return {
      gridColor: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.14)',
      zeroLineColor: isLight ? 'rgba(15, 23, 42, 0.28)' : 'rgba(226, 232, 240, 0.30)',
      tickColor: isLight ? '#475569' : '#94a3b8',
      tooltipBg: isLight ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.96)',
      tooltipText: '#f8fafc',
      earnedBg: isLight ? 'rgba(5, 150, 105, 0.78)' : 'rgba(52, 211, 153, 0.78)',
      earnedBorder: isLight ? '#047857' : '#34d399',
      spentBg: isLight ? 'rgba(225, 29, 72, 0.74)' : 'rgba(251, 113, 133, 0.76)',
      spentBorder: isLight ? '#be123c' : '#fb7185',
      netLine: isLight ? '#0284c7' : '#22d3ee',
      netFill: isLight ? 'rgba(2, 132, 199, 0.14)' : 'rgba(34, 211, 238, 0.16)'
    };
  }

  function renderHouseworkChart() {
    syncHouseworkChartControls();

    const emptyEl = document.getElementById('hw-chart-empty');
    const legendEl = document.getElementById('hw-breakdown-legend');
    const canvas = document.getElementById('houseworkMainChart');
    if (!canvas) return;

    if (legendEl) {
      legendEl.innerHTML = '';
      legendEl.classList.add('hidden');
    }

    if (typeof Chart === 'undefined') {
      if (typeof window.__ensureExternalScript === 'function') {
        window.__ensureExternalScript('https://cdn.jsdelivr.net/npm/chart.js', () => typeof Chart !== 'undefined')
          .then((ok) => { if (ok) renderHouseworkChart(); });
      }
      return;
    }

    if (hwChartInstance) {
      hwChartInstance.destroy();
      hwChartInstance = null;
    }
    if (typeof Chart.getChart === 'function') {
      const existing = Chart.getChart(canvas);
      if (existing) existing.destroy();
    }

    const palette = getHouseworkChartPalette();
    const ctx = canvas.getContext('2d');

    if (hwChartMode === 'breakdown') {
      const bd = buildBreakdownData();
      if (emptyEl) emptyEl.classList.toggle('hidden', bd.items.length > 0);
      if (!bd.items.length) return;

      hwChartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: bd.items.map((x) => x.emoji + ' ' + x.label),
          datasets: [{
            data: bd.items.map((x) => x.total),
            backgroundColor: bd.items.map((x) => x.color),
            borderWidth: 2,
            borderColor: document.documentElement.dataset.themeTone === 'light' ? '#ffffff' : '#0f172a',
            hoverOffset: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: palette.tooltipBg,
              titleColor: palette.tooltipText,
              bodyColor: palette.tooltipText,
              padding: 10,
              cornerRadius: 10,
              callbacks: {
                label: (c) => {
                  const item = bd.items[c.dataIndex];
                  const pct = bd.grandTotal > 0 ? Math.round((item.total / bd.grandTotal) * 100) : 0;
                  return ' ' + formatYen(item.total) + ' (' + pct + '% / ' + item.count + (bd.isExp ? '件' : '回') + ')';
                }
              }
            }
          }
        }
      });

      if (legendEl) {
        legendEl.classList.remove('hidden');
        legendEl.innerHTML = bd.items.map((item) => {
          const pct = bd.grandTotal > 0 ? Math.round((item.total / bd.grandTotal) * 100) : 0;
          return '<div class="housework-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">'
            + '<div class="flex items-center gap-2 min-w-0">'
            + '<span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:' + safeAttr(item.color) + '"></span>'
            + '<span class="truncate font-black">' + escapeHouseworkHtml(item.emoji + ' ' + item.label) + '</span>'
            + '<span class="text-[10px] housework-muted font-bold shrink-0">' + item.count + (bd.isExp ? '件' : '回') + '</span>'
            + '</div>'
            + '<div class="flex items-center gap-2 shrink-0 tabular-nums">'
            + '<span class="text-[10px] housework-muted font-bold">' + pct + '%</span>'
            + '<span class="font-black">' + formatYen(item.total) + '</span>'
            + '</div>'
            + '</div>';
        }).join('');
      }
      return;
    }

    const { buckets, hasData } = buildTimeSeriesBuckets(hwChartRange);
    if (emptyEl) emptyEl.classList.toggle('hidden', hasData);

    const labels = buckets.map((b) => b.label);

    if (hwChartMode === 'cumulative') {
      hwChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: '累計収支',
              data: buckets.map((b) => b.cumNet),
              borderColor: palette.netLine,
              backgroundColor: palette.netFill,
              fill: true,
              tension: 0.28,
              borderWidth: 2.5,
              pointRadius: hwChartRange > 14 ? 2 : 3.5,
              pointHoverRadius: 5
            },
            {
              label: '累計家事',
              data: buckets.map((b) => b.cumEarned),
              borderColor: palette.earnedBorder,
              borderDash: [4, 4],
              fill: false,
              tension: 0.25,
              borderWidth: 1.8,
              pointRadius: 0,
              pointHoverRadius: 4
            },
            {
              label: '累計支出',
              data: buckets.map((b) => b.cumSpent),
              borderColor: palette.spentBorder,
              borderDash: [4, 4],
              fill: false,
              tension: 0.25,
              borderWidth: 1.8,
              pointRadius: 0,
              pointHoverRadius: 4
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              display: true,
              labels: { color: palette.tickColor, boxWidth: 10, font: { size: 10, weight: 'bold' } }
            },
            tooltip: {
              backgroundColor: palette.tooltipBg,
              titleColor: palette.tooltipText,
              bodyColor: palette.tooltipText,
              padding: 10,
              cornerRadius: 10,
              callbacks: {
                title: (items) => {
                  const idx = items && items[0] ? items[0].dataIndex : 0;
                  return buckets[idx] ? buckets[idx].fullLabel : '';
                },
                label: (c) => {
                  const val = c.parsed && c.parsed.y != null ? c.parsed.y : 0;
                  return c.dataset.label + ': ' + (c.datasetIndex === 0 ? formatSignedYen(val) : formatYen(val));
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: {
                color: palette.tickColor,
                font: { size: 10, weight: 'bold' },
                maxRotation: 0,
                autoSkip: hwChartRange > 14
              }
            },
            y: {
              grid: {
                color: (c) => (c.tick && c.tick.value === 0 ? palette.zeroLineColor : palette.gridColor)
              },
              ticks: {
                color: palette.tickColor,
                font: { size: 10, weight: 'bold' },
                callback: (v) => Number(v).toLocaleString('ja-JP') + 'P'
              }
            }
          }
        }
      });
      return;
    }

    // daily（日別/月別棒グラフ + 累計収支ライン）
    hwChartInstance = new Chart(ctx, {
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: '家事',
            data: buckets.map((b) => b.earned),
            backgroundColor: palette.earnedBg,
            borderColor: palette.earnedBorder,
            borderWidth: 1,
            borderRadius: 5,
            maxBarThickness: 18,
            order: 2
          },
          {
            type: 'bar',
            label: '支出',
            data: buckets.map((b) => b.spent),
            backgroundColor: palette.spentBg,
            borderColor: palette.spentBorder,
            borderWidth: 1,
            borderRadius: 5,
            maxBarThickness: 18,
            order: 3
          },
          {
            type: 'line',
            label: '累計収支',
            data: buckets.map((b) => b.cumNet),
            borderColor: palette.netLine,
            backgroundColor: palette.netFill,
            tension: 0.28,
            borderWidth: 2,
            pointRadius: hwChartRange > 14 ? 1.5 : 3,
            pointHoverRadius: 5,
            order: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            display: true,
            labels: { color: palette.tickColor, boxWidth: 10, font: { size: 10, weight: 'bold' } }
          },
          tooltip: {
            backgroundColor: palette.tooltipBg,
            titleColor: palette.tooltipText,
            bodyColor: palette.tooltipText,
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              title: (items) => {
                const idx = items && items[0] ? items[0].dataIndex : 0;
                return buckets[idx] ? buckets[idx].fullLabel : '';
              },
              label: (c) => {
                const val = c.parsed && c.parsed.y != null ? c.parsed.y : 0;
                if (c.dataset.label === '累計収支') return '累計収支: ' + formatSignedYen(val);
                return c.dataset.label + ': ' + formatYen(val);
              },
              afterBody: (items) => {
                const idx = items && items[0] ? items[0].dataIndex : 0;
                const b = buckets[idx];
                if (!b) return '';
                return '当日収支: ' + formatSignedYen(b.net);
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: palette.tickColor,
              font: { size: 10, weight: 'bold' },
              maxRotation: 0,
              autoSkip: hwChartRange > 14
            }
          },
          y: {
            grid: {
              color: (c) => (c.tick && c.tick.value === 0 ? palette.zeroLineColor : palette.gridColor)
            },
            ticks: {
              color: palette.tickColor,
              font: { size: 10, weight: 'bold' },
              callback: (v) => Number(v).toLocaleString('ja-JP') + 'P'
            }
          }
        }
      }
    });
  }

  // ==========================================
  // レンダリング
  // ==========================================
  function renderPeriodControls() {
    ['all', 'month', 'week'].forEach((p) => {
      const btn = document.getElementById('housework-period-' + p);
      if (btn) {
        btn.classList.toggle('is-active', hwPeriod === p);
        btn.setAttribute('aria-pressed', hwPeriod === p ? 'true' : 'false');
      }
    });
    const monthNav = document.getElementById('housework-month-nav');
    const monthLabel = document.getElementById('housework-month-label');
    const monthNext = document.getElementById('housework-month-next');
    if (monthNav) monthNav.classList.toggle('hidden', hwPeriod !== 'month');
    if (hwPeriod === 'month') {
      const m = getTargetMonthParts();
      if (monthLabel) monthLabel.textContent = m.label;
      if (monthNext) {
        monthNext.disabled = hwMonthOffset >= 0;
        monthNext.classList.toggle('opacity-35', hwMonthOffset >= 0);
      }
    }
  }

  function renderSubTabControls() {
    ['overview', 'chores', 'expenses'].forEach((t) => {
      const btn = document.getElementById('housework-subtab-' + t);
      const panel = document.getElementById('housework-panel-' + t);
      const isActive = hwSubTab === t;
      if (btn) {
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      }
      if (panel) panel.classList.toggle('hidden', !isActive);
    });
    const data = getPeriodFilteredData();
    const pendingBadge = document.getElementById('hw-chores-pending-badge');
    if (pendingBadge) {
      const cnt = data.pendingLogCount;
      pendingBadge.textContent = String(cnt);
      pendingBadge.classList.toggle('hidden', cnt <= 0);
    }
  }

  function renderHouseworkOverview() {
    const data = getPeriodFilteredData();

    const balLabel = document.getElementById('hw-hero-balance-label');
    const balEl = document.getElementById('hw-hero-balance');
    const earnedEl = document.getElementById('hw-hero-earned');
    const earnedCntEl = document.getElementById('hw-hero-earned-count');
    const pendingPillEl = document.getElementById('hw-hero-pending-pill');
    const pendingBanner = document.getElementById('hw-overview-pending-banner');
    const pendingBannerText = document.getElementById('hw-overview-pending-text');
    const spentEl = document.getElementById('hw-hero-spent');
    const spentCntEl = document.getElementById('hw-hero-spent-count');
    const ratioEarned = document.getElementById('hw-hero-ratio-earned');
    const ratioSpent = document.getElementById('hw-hero-ratio-spent');
    const ratioText = document.getElementById('hw-hero-ratio-text');

    if (balLabel) balLabel.textContent = data.info.label + ' の収支（家事総額 − 支出総額）';
    if (balEl) {
      balEl.textContent = formatSignedYen(data.balance);
      balEl.className = 'text-3xl sm:text-4xl font-black tracking-tight tabular-nums leading-none mt-1 '
        + (data.balance > 0 ? 'hw-amount-pos' : data.balance < 0 ? 'hw-amount-neg' : '');
    }
    if (earnedEl) earnedEl.textContent = formatYen(data.houseworkTotal);
    if (earnedCntEl) earnedCntEl.textContent = data.choreCount + '回承認済';
    if (pendingPillEl) {
      if (data.pendingChoreCount > 0) {
        pendingPillEl.textContent = '⏳ 未承認 ' + data.pendingChoreCount + '回 (+' + formatYen(data.pendingHouseworkTotal) + ')';
        pendingPillEl.classList.remove('hidden');
      } else {
        pendingPillEl.textContent = '';
        pendingPillEl.classList.add('hidden');
      }
    }
    if (pendingBanner) {
      if (data.pendingLogCount > 0) {
        if (pendingBannerText) {
          pendingBannerText.textContent = '承認待ちの家事 ' + data.pendingLogCount + '件（+' + formatYen(data.pendingHouseworkTotal) + '）';
        }
        pendingBanner.classList.remove('hidden');
      } else {
        pendingBanner.classList.add('hidden');
      }
    }
    if (spentEl) spentEl.textContent = formatCurrencyYen(data.expenseTotal);
    if (spentCntEl) spentCntEl.textContent = data.expenseCount + '件';

    const sum = data.houseworkTotal + data.expenseTotal;
    const earnedPct = sum > 0 ? Math.round((data.houseworkTotal / sum) * 100) : 50;
    const spentPct = sum > 0 ? (100 - earnedPct) : 50;
    if (ratioEarned) ratioEarned.style.width = (sum > 0 ? earnedPct : 0) + '%';
    if (ratioSpent) ratioSpent.style.width = (sum > 0 ? spentPct : 0) + '%';
    if (ratioText) {
      if (sum === 0) {
        ratioText.textContent = '家事を完了するか出費を登録すると比率が表示されます';
      } else {
        ratioText.textContent = '家事 ' + earnedPct + '% : 支出 ' + spentPct + '%';
      }
    }

    renderHouseworkChart();

    // クイック完了
    const quickWrap = document.getElementById('hw-overview-quick-tasks');
    if (quickWrap) {
      if (!hwTasks.length) {
        quickWrap.innerHTML =
          '<div class="housework-subcard rounded-2xl p-4 text-center space-y-2.5">'
          + '<p class="text-xs font-black">まだ家事が登録されていません</p>'
          + '<p class="text-[11px] housework-muted font-bold">家事ごとの単価を登録すると、1タップで完了して総額に加算できます。</p>'
          + '<div class="flex items-center justify-center gap-2 flex-wrap">'
          + '<button type="button" onclick="openHouseworkTaskModal()" class="h-9 px-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-black active:scale-95 transition">＋ 家事を登録</button>'
          + '<button type="button" onclick="addStarterHouseworkTasks()" class="housework-card h-9 px-3.5 rounded-xl text-xs font-extrabold active:scale-95 transition">✨ サンプルを追加</button>'
          + '</div>'
          + '</div>';
      } else {
        const lastDoneMap = getHouseworkLastDoneMap();
        const renderQuickTask = (t) => {
          const safeId = safeAttr(t.id);
          const pendingCount = data.pendingLogs
            .filter((l) => l.taskId === t.id)
            .reduce((acc, l) => acc + (Number(l.count) || 1), 0);
          return '<div class="hw-quick-task-card housework-subcard rounded-2xl flex flex-col overflow-hidden hover:border-emerald-500/50 transition'
            + (pendingCount > 0 ? ' border-amber-500/35' : '') + '">'
            + '<button type="button" data-hw-quick-btn-id="' + safeId + '" onclick="completeHouseworkTask(this.dataset.hwQuickBtnId, this, event)" '
            + 'class="hw-quick-task-btn w-full p-2.5 text-left flex items-center gap-2 active:scale-[0.98] transition">'
            + '<span class="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-base shrink-0">'
            + escapeHouseworkHtml(t.emoji) + '</span>'
            + '<div class="min-w-0 flex-1">'
            + '<p class="text-xs font-black truncate">' + escapeHouseworkHtml(t.name) + '</p>'
            + '<div class="flex items-center gap-1">'
            + '<p class="text-[11px] font-black hw-amount-pos tabular-nums">+' + formatYen(t.unitPrice) + '</p>'
            + '</div>'
            + formatHouseworkLastDoneHtml(t.id, lastDoneMap)
            + '</div>'
            + '<span class="hw-quick-check-badge w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 text-xs font-black flex items-center justify-center shrink-0">✓</span>'
            + '</button>'
            + (pendingCount > 0
              ? '<button type="button" data-hw-quick-cancel-id="' + safeId + '" onclick="cancelHouseworkTaskCompletion(this.dataset.hwQuickCancelId)" '
                + 'title="直前の完了を取り消す" aria-label="直前の完了を取り消す" '
                + 'class="hw-quick-cancel-btn w-full px-2.5 py-1 border-t text-[10px] font-black flex items-center justify-between gap-1 active:scale-[0.99] transition">'
                + '<span>⏳ 未承認 ' + pendingCount + '回</span><span class="whitespace-nowrap">↺ 取消</span></button>'
              : '')
            + '</div>';
        };
        const groups = groupHouseworkTasksByCategory(sortHouseworkTasks(hwTasks, 'category'));
        quickWrap.innerHTML = groups.map(([cat, items]) => {
          const meta = getChoreCatMeta(cat);
          return '<div class="space-y-1.5">'
            + '<h4 class="flex items-center gap-1 px-1 text-[11px] font-black housework-muted">'
            + '<span aria-hidden="true">' + meta.emoji + '</span><span>' + escapeHouseworkHtml(meta.name) + '</span></h4>'
            + '<div class="grid grid-cols-2 gap-2">' + items.map(renderQuickTask).join('') + '</div>'
            + '</div>';
        }).join('');
      }
    }

    // 最近の動き（家事完了 + 出費の統合タイムライン）
    const recentWrap = document.getElementById('hw-overview-recent-list');
    if (recentWrap) {
      const merged = [];
      data.logs.forEach((l) => {
        merged.push({
          kind: 'log',
          id: l.id,
          date: l.date,
          createdAt: l.createdAt,
          emoji: l.emoji,
          title: l.taskName + (l.count > 1 ? (' ×' + l.count) : ''),
          category: getChoreCatMeta(l.category).name,
          amount: l.amount,
          memo: l.memo,
          approved: !!l.approved
        });
      });
      data.expenses.forEach((e) => {
        const meta = getExpenseCatMeta(e.category);
        merged.push({
          kind: 'expense',
          id: e.id,
          date: e.date,
          createdAt: e.createdAt,
          emoji: meta.emoji,
          title: e.name,
          category: e.category,
          amount: e.amount,
          memo: e.memo
        });
      });
      merged.sort((a, b) => {
        const dc = String(b.date || '').localeCompare(String(a.date || ''));
        if (dc !== 0) return dc;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });

      const slice = merged.slice(0, 12);
      if (!slice.length) {
        recentWrap.innerHTML = '<div class="housework-subcard rounded-2xl p-4 text-center text-xs housework-muted font-bold">この期間の履歴はまだありません</div>';
      } else {
        recentWrap.innerHTML = slice.map((item) => {
          const safeId = safeAttr(item.id);
          const isLog = item.kind === 'log';
          const isPending = isLog && !item.approved;
          const handler = isLog
            ? ('openHouseworkLogModal(\'' + safeId + '\')')
            : ('openHouseworkExpenseModal(\'' + safeId + '\')');
          const statusPill = isLog && !isPending
            ? '<span class="shrink-0 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 text-[9px] font-black whitespace-nowrap">承認済</span>'
            : '';
          const iconBoxCls = isLog
            ? (isPending ? 'bg-amber-500/15 border border-amber-500/35' : 'bg-emerald-500/15 border border-emerald-500/30')
            : 'bg-rose-500/15 border border-rose-500/30';
          const amtCls = isLog ? (isPending ? 'hw-amount-pending' : 'hw-amount-pos') : 'hw-amount-neg';
          const mainBtn = '<button type="button" onclick="' + handler + '" class="flex items-center gap-2.5 min-w-0 flex-1 text-left active:scale-[0.99] transition">'
            + '<span class="w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0 ' + iconBoxCls + '">'
            + escapeHouseworkHtml(item.emoji) + '</span>'
            + '<div class="min-w-0 flex-1">'
            + '<div class="flex items-center gap-1.5 min-w-0">'
            + '<p class="text-xs font-black truncate">' + escapeHouseworkHtml(item.title) + '</p>'
            + statusPill
            + '</div>'
            + '<p class="text-[10px] housework-muted font-bold truncate">'
            + escapeHouseworkHtml(formatDateHeading(item.date)) + ' · ' + escapeHouseworkHtml(item.category)
            + (item.memo ? (' · ' + escapeHouseworkHtml(item.memo)) : '')
            + '</p>'
            + '</div>'
            + '</button>';
          if (isPending) {
            return '<div class="w-full housework-subcard rounded-2xl px-3 py-2.5 border-amber-500/35">'
              + '<div class="flex items-center justify-between gap-2">'
              + mainBtn
              + '<span class="text-xs sm:text-sm font-black tabular-nums shrink-0 ' + amtCls + '">+' + formatYen(item.amount) + '</span>'
              + '</div>'
              + '<div class="mt-2 pt-2 border-t border-amber-500/20 flex items-center justify-between gap-2">'
              + '<span class="hw-pending-pill inline-flex items-center px-2 py-0.5 rounded-full text-[10px] leading-tight font-black whitespace-nowrap">⏳ 未承認</span>'
              + '<div class="flex items-center gap-1.5 shrink-0">'
              + '<button type="button" onclick="cancelHouseworkLog(\'' + safeId + '\')" title="完了を取り消す" aria-label="完了を取り消す" '
              + 'class="hw-cancel-btn h-7 px-2.5 rounded-lg text-[11px] font-black active:scale-95 transition whitespace-nowrap">↺ 取消</button>'
              + '<button type="button" onclick="approveHouseworkLog(\'' + safeId + '\')" '
              + 'class="h-7 px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-500/45 text-emerald-400 text-[11px] font-black active:scale-95 transition whitespace-nowrap">✓ 承認</button>'
              + '</div>'
              + '</div>'
              + '</div>';
          }
          return '<div class="w-full housework-subcard rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2">'
            + mainBtn
            + '<div class="flex items-center gap-1.5 shrink-0">'
            + '<span class="text-xs sm:text-sm font-black tabular-nums ' + amtCls + '">'
            + (isLog ? '+' : '-') + formatYen(item.amount)
            + '</span>'
            + '</div>'
            + '</div>';
        }).join('');
      }
    }
  }

  function renderChoreLogGroupList(logs, isPending) {
    if (!logs.length) {
      return '<div class="housework-subcard rounded-2xl p-4 text-center text-xs housework-muted font-bold">'
        + (isPending ? '未承認の家事はありません ✓' : '承認済みの家事履歴はありません')
        + '</div>';
    }
    const grouped = new Map();
    logs.slice(0, 60).forEach((l) => {
      if (!grouped.has(l.date)) grouped.set(l.date, []);
      grouped.get(l.date).push(l);
    });
    return Array.from(grouped.entries()).map(([dateStr, items]) => {
      const daySum = items.reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
      return '<div class="space-y-1.5">'
        + '<div class="flex items-center justify-between px-1">'
        + '<span class="text-[11px] font-black housework-muted">' + escapeHouseworkHtml(formatDateHeading(dateStr)) + '</span>'
        + '<span class="text-[11px] font-black tabular-nums ' + (isPending ? 'hw-amount-pending' : 'hw-amount-pos') + '">+' + formatYen(daySum) + '</span>'
        + '</div>'
        + items.map((l) => {
          const safeId = safeAttr(l.id);
          const mainBtn = '<button type="button" onclick="openHouseworkLogModal(\'' + safeId + '\')" class="flex items-center gap-2.5 min-w-0 flex-1 text-left active:scale-[0.99] transition">'
            + '<span class="text-base shrink-0">' + escapeHouseworkHtml(l.emoji) + '</span>'
            + '<div class="min-w-0 flex-1">'
            + '<p class="text-xs font-black truncate">' + escapeHouseworkHtml(l.taskName) + (l.count > 1 ? (' ×' + l.count) : '') + '</p>'
            + '<p class="text-[10px] housework-muted font-bold truncate">'
            + formatYen(l.unitPrice) + ' × ' + l.count + '回' + (l.memo ? (' · ' + escapeHouseworkHtml(l.memo)) : '')
            + '</p>'
            + '</div>'
            + '</button>';
          if (isPending) {
            return '<div class="w-full housework-subcard rounded-2xl px-3 py-2.5 border-amber-500/35">'
              + '<div class="flex items-center justify-between gap-2">'
              + mainBtn
              + '<span class="text-xs sm:text-sm font-black tabular-nums hw-amount-pending shrink-0">+' + formatYen(l.amount) + '</span>'
              + '</div>'
              + '<div class="mt-2 pt-2 border-t border-amber-500/20 flex items-center justify-end gap-1.5">'
              + '<button type="button" onclick="cancelHouseworkLog(\'' + safeId + '\')" title="完了を取り消す" aria-label="完了を取り消す" '
              + 'class="hw-cancel-btn h-7 px-2.5 rounded-lg text-[11px] font-black active:scale-95 transition whitespace-nowrap shrink-0">↺ 取消</button>'
              + '<button type="button" onclick="approveHouseworkLog(\'' + safeId + '\')" '
              + 'class="h-7 px-3 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-[11px] font-black shadow-xs active:scale-95 transition whitespace-nowrap shrink-0">✓ 承認</button>'
              + '</div>'
              + '</div>';
          }
          return '<div class="w-full housework-subcard rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2">'
            + mainBtn
            + '<div class="flex items-center gap-1.5 shrink-0">'
            + '<span class="text-xs font-black tabular-nums hw-amount-pos">+' + formatYen(l.amount) + '</span>'
            + '<button type="button" onclick="unapproveHouseworkLog(\'' + safeId + '\')" title="未承認へ戻す" aria-label="未承認へ戻す" '
            + 'class="housework-card h-7 px-2 rounded-lg text-[10px] font-bold housework-muted active:scale-95 transition whitespace-nowrap shrink-0">戻す</button>'
            + '</div>'
            + '</div>';
        }).join('')
        + '</div>';
    }).join('');
  }

  function renderHouseworkChoresView() {
    const data = getPeriodFilteredData();
    const todayStr = getTodayDateStr();
    const todayTotal = hwLogs
      .filter((l) => l.date === todayStr && l.approved)
      .reduce((acc, l) => acc + (Number(l.amount) || 0), 0);

    const totalEl = document.getElementById('hw-chores-total');
    const countBadge = document.getElementById('hw-chores-count-badge');
    const todayEl = document.getElementById('hw-chores-today-total');
    const approvedSubEl = document.getElementById('hw-chores-approved-sub');
    const pendingSubEl = document.getElementById('hw-chores-pending-sub');
    if (totalEl) totalEl.textContent = formatYen(data.houseworkTotal);
    if (countBadge) countBadge.textContent = data.info.label + ' · 承認済 ' + data.choreCount + '回';
    if (todayEl) todayEl.textContent = formatYen(todayTotal);
    if (approvedSubEl) approvedSubEl.textContent = formatYen(data.houseworkTotal) + ' · ' + data.choreCount + '回';
    if (pendingSubEl) pendingSubEl.textContent = formatYen(data.pendingHouseworkTotal) + ' · ' + data.pendingChoreCount + '回';

    // カテゴリフィルター
    const catWrap = document.getElementById('hw-task-category-filters');
    if (catWrap) {
      const counts = new Map();
      hwTasks.forEach((t) => { counts.set(t.category, (counts.get(t.category) || 0) + 1); });
      const filters = [{ name: 'すべて', key: null }, ...getChoreCategoryChoices()];
      catWrap.innerHTML = filters.map(({ key, name, emoji }) => {
        const selected = hwChoreCategoryFilter === key;
        const attrs = key === null ? 'onclick="setHouseworkChoreCategoryFilter()"'
          : 'data-category="' + safeAttr(key) + '" onclick="setHouseworkChoreCategoryFilter(this.dataset.category)"';
        return '<button type="button" ' + attrs + ' aria-pressed="' + selected + '" '
          + 'class="housework-chip shrink-0 px-3 py-1 rounded-full text-[11px] font-black border transition active:scale-95 flex items-center gap-1 '
          + (selected ? 'is-selected' : 'housework-subcard housework-muted') + '">'
          + (emoji ? '<span aria-hidden="true">' + emoji + '</span>' : '')
          + '<span>' + escapeHouseworkHtml(name) + '</span><span class="opacity-75">('
          + (key === null ? hwTasks.length : (counts.get(key) || 0)) + ')</span></button>';
      }).join('');
    }

    // ソートボタン状態更新
    [
      ['hw-task-sort-newest', 'newest'],
      ['hw-task-sort-az', 'az'],
      ['hw-task-sort-category', 'category']
    ].forEach(([btnId, mode]) => {
      const btn = document.getElementById(btnId);
      if (!btn) return;
      const active = hwTaskSort === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    // 登録家事一覧
    const listWrap = document.getElementById('hw-task-list');
    if (listWrap) {
      const filteredTasks = hwChoreCategoryFilter === null
        ? hwTasks
        : hwTasks.filter((t) => t.category === hwChoreCategoryFilter);
      const sortedTasks = sortHouseworkTasks(filteredTasks);
      const lastDoneMap = getHouseworkLastDoneMap();

      const renderTaskCard = (t) => {
        const meta = getChoreCatMeta(t.category);
        const safeId = safeAttr(t.id);
        const pendingTaskLogs = data.pendingLogs.filter((l) => l.taskId === t.id);
        const pendingCount = pendingTaskLogs.reduce((acc, l) => acc + (Number(l.count) || 1), 0);
        return '<div class="housework-subcard rounded-2xl px-3 py-2.5' + (pendingCount > 0 ? ' border-amber-500/35' : '') + '">'
          + '<div class="flex items-center justify-between gap-2.5">'
          + '<div class="flex items-center gap-2.5 min-w-0 flex-1">'
          + '<span class="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-lg shrink-0">'
          + escapeHouseworkHtml(t.emoji) + '</span>'
          + '<div class="min-w-0 flex-1">'
          + '<div class="flex items-center gap-1.5 flex-wrap">'
          + '<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] leading-none font-black border whitespace-nowrap shrink-0 ' + meta.badge + '">'
          + escapeHouseworkHtml(meta.name) + '</span>'
          + '<span class="text-[11px] leading-none font-black hw-amount-pos tabular-nums whitespace-nowrap shrink-0">' + formatYen(t.unitPrice) + ' / 回</span>'
          + '</div>'
          + '<h4 class="text-[13px] sm:text-sm font-black leading-snug mt-1 break-words line-clamp-2">' + escapeHouseworkHtml(t.name) + '</h4>'
          + formatHouseworkLastDoneHtml(t.id, lastDoneMap)
          + (t.memo ? '<p class="text-[10px] housework-muted font-bold leading-tight truncate">' + escapeHouseworkHtml(t.memo) + '</p>' : '')
          + '</div>'
          + '</div>'
          + '<div class="flex items-center gap-1.5 shrink-0">'
          + '<button type="button" data-hw-chore-btn-id="' + safeId + '" onclick="completeHouseworkTask(\'' + safeId + '\', this, event)" '
          + 'class="hw-chore-complete-btn h-8 px-2.5 sm:px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-white text-[11px] sm:text-xs font-black shadow-sm active:scale-95 transition flex items-center gap-1 whitespace-nowrap">'
          + '<span>✓ 完了</span><span class="hidden sm:inline tabular-nums">(+' + formatYen(t.unitPrice) + ')</span></button>'
          + '<button type="button" onclick="openHouseworkTaskModal(\'' + safeId + '\')" title="編集" aria-label="編集" '
          + 'class="housework-card w-8 h-8 rounded-xl text-xs font-black flex items-center justify-center active:scale-95 transition shrink-0">✏️</button>'
          + '</div>'
          + '</div>'
          + (pendingCount > 0
            ? '<div class="mt-2 pt-2 border-t border-amber-500/20 flex items-center justify-between gap-2">'
              + '<span class="hw-pending-pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] leading-tight font-black tabular-nums whitespace-nowrap">⏳ 未承認 ' + pendingCount + '回</span>'
              + '<button type="button" data-hw-cancel-task-id="' + safeId + '" onclick="cancelHouseworkTaskCompletion(this.dataset.hwCancelTaskId)" '
              + 'title="直前の未承認完了を取り消す" aria-label="直前の完了を取り消す" '
              + 'class="hw-cancel-btn h-7 px-2.5 rounded-lg text-[11px] font-black active:scale-95 transition inline-flex items-center gap-1 whitespace-nowrap shrink-0">↺ 取消</button>'
              + '</div>'
            : '')
          + '</div>';
      };

      if (!hwTasks.length) {
        listWrap.innerHTML =
          '<div class="housework-subcard rounded-2xl p-5 text-center space-y-2.5">'
          + '<p class="text-sm font-black">家事を登録しましょう</p>'
          + '<p class="text-xs housework-muted font-bold">家事名と1回あたりの単価を登録すると、完了ボタンからすぐ記録できます。</p>'
          + '<div class="flex items-center justify-center gap-2 flex-wrap pt-1">'
          + '<button type="button" onclick="openHouseworkTaskModal()" class="h-10 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-black active:scale-95 transition">＋ 家事を登録</button>'
          + '<button type="button" onclick="addStarterHouseworkTasks()" class="housework-card h-10 px-4 rounded-xl text-xs font-extrabold active:scale-95 transition">✨ サンプルを追加</button>'
          + '</div>'
          + '</div>';
      } else if (!sortedTasks.length) {
        listWrap.innerHTML = '<div class="housework-subcard rounded-2xl p-4 text-center text-xs housework-muted font-bold">このカテゴリの家事はありません</div>';
      } else if (hwTaskSort === 'category' && hwChoreCategoryFilter === null) {
        listWrap.innerHTML = groupHouseworkTasksByCategory(sortedTasks).map(([cat, items]) => {
          const meta = getChoreCatMeta(cat);
          return '<div class="space-y-1.5 pt-1 first:pt-0">'
            + '<div class="flex items-center justify-between gap-2 px-1">'
            + '<span class="inline-flex items-center gap-1 text-[11px] font-black housework-muted">'
            + '<span>' + meta.emoji + '</span><span>' + escapeHouseworkHtml(meta.name) + '</span>'
            + '</span>'
            + '<span class="text-[10px] font-black housework-subtle tabular-nums">' + items.length + '件</span>'
            + '</div>'
            + '<div class="space-y-2">' + items.map(renderTaskCard).join('') + '</div>'
            + '</div>';
        }).join('');
      } else {
        listWrap.innerHTML = sortedTasks.map(renderTaskCard).join('');
      }
    }

    // 履歴フィルタボタン更新
    const btnSplit = document.getElementById('hw-log-filter-split');
    const btnPending = document.getElementById('hw-log-filter-pending');
    const btnApproved = document.getElementById('hw-log-filter-approved');
    if (btnSplit) {
      btnSplit.textContent = 'すべて (' + data.logs.length + ')';
      btnSplit.classList.toggle('is-active', hwLogViewFilter === 'split');
      btnSplit.setAttribute('aria-pressed', hwLogViewFilter === 'split' ? 'true' : 'false');
    }
    if (btnPending) {
      btnPending.textContent = '⏳ 未承認 (' + data.pendingLogs.length + ')';
      btnPending.classList.toggle('is-active', hwLogViewFilter === 'pending');
      btnPending.setAttribute('aria-pressed', hwLogViewFilter === 'pending' ? 'true' : 'false');
    }
    if (btnApproved) {
      btnApproved.textContent = '✅ 承認済 (' + data.approvedLogs.length + ')';
      btnApproved.classList.toggle('is-active', hwLogViewFilter === 'approved');
      btnApproved.setAttribute('aria-pressed', hwLogViewFilter === 'approved' ? 'true' : 'false');
    }

    const pendingSec = document.getElementById('hw-pending-section');
    const approvedSec = document.getElementById('hw-approved-section');
    if (pendingSec) pendingSec.classList.toggle('hidden', hwLogViewFilter === 'approved');
    if (approvedSec) approvedSec.classList.toggle('hidden', hwLogViewFilter === 'pending');

    const pendingSummaryEl = document.getElementById('hw-pending-section-summary');
    const approveAllBtn = document.getElementById('hw-approve-all-btn');
    const approvedSummaryEl = document.getElementById('hw-approved-section-summary');
    if (pendingSummaryEl) pendingSummaryEl.textContent = data.pendingLogs.length + '件 · +' + formatYen(data.pendingHouseworkTotal);
    if (approveAllBtn) approveAllBtn.classList.toggle('hidden', data.pendingLogs.length === 0);
    if (approvedSummaryEl) approvedSummaryEl.textContent = data.approvedLogs.length + '件 · +' + formatYen(data.houseworkTotal);

    const pendingListEl = document.getElementById('hw-chore-log-pending-list');
    if (pendingListEl) pendingListEl.innerHTML = renderChoreLogGroupList(data.pendingLogs, true);

    const approvedListEl = document.getElementById('hw-chore-log-approved-list');
    if (approvedListEl) approvedListEl.innerHTML = renderChoreLogGroupList(data.approvedLogs, false);
  }

  function renderQuickExpenseCategories() {
    const wrap = document.getElementById('hw-quick-exp-categories');
    if (!wrap) return;
    wrap.innerHTML = HW_EXPENSE_CATEGORIES.map((c) => {
      const sel = hwQuickExpCategory === c.name;
      return '<button type="button" onclick="selectQuickExpCategory(\'' + safeAttr(c.name) + '\')" '
        + 'class="housework-chip shrink-0 px-2.5 py-1 rounded-full text-[11px] font-black border transition active:scale-95 flex items-center gap-1 '
        + (sel ? 'is-selected' : 'housework-card housework-muted') + '">'
        + '<span>' + c.emoji + '</span><span>' + escapeHouseworkHtml(c.name) + '</span></button>';
    }).join('');
  }

  function renderHouseworkExpensesView() {
    const data = getPeriodFilteredData();
    const todayStr = getTodayDateStr();
    const todayTotal = hwExpenses
      .filter((e) => e.date === todayStr)
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

    const totalEl = document.getElementById('hw-expenses-total');
    const countBadge = document.getElementById('hw-expenses-count-badge');
    const todayEl = document.getElementById('hw-expenses-today-total');
    if (totalEl) totalEl.textContent = formatCurrencyYen(data.expenseTotal);
    if (countBadge) countBadge.textContent = data.info.label + ' · ' + data.expenseCount + '件';
    if (todayEl) todayEl.textContent = formatYen(todayTotal);

    renderQuickExpenseCategories();

    // フィルター
    const catWrap = document.getElementById('hw-expense-category-filters');
    if (catWrap) {
      const counts = {};
      data.expenses.forEach((e) => { counts[e.category] = (counts[e.category] || 0) + 1; });
      const chips = [
        '<button type="button" onclick="setHouseworkExpenseCategoryFilter(\'すべて\')" class="housework-chip shrink-0 px-3 py-1 rounded-full text-[11px] font-black border transition active:scale-95 '
        + (hwExpenseCategoryFilter === 'すべて' ? 'is-selected' : 'housework-subcard housework-muted') + '">すべて (' + data.expenses.length + ')</button>'
      ];
      HW_EXPENSE_CATEGORIES.forEach((c) => {
        const cnt = counts[c.name] || 0;
        if (!cnt && hwExpenseCategoryFilter !== c.name) return;
        chips.push(
          '<button type="button" onclick="setHouseworkExpenseCategoryFilter(\'' + safeAttr(c.name) + '\')" class="housework-chip shrink-0 px-3 py-1 rounded-full text-[11px] font-black border transition active:scale-95 flex items-center gap-1 '
          + (hwExpenseCategoryFilter === c.name ? 'is-selected' : 'housework-subcard housework-muted') + '">'
          + '<span>' + c.emoji + '</span><span>' + escapeHouseworkHtml(c.name) + '</span><span class="opacity-75">(' + cnt + ')</span></button>'
        );
      });
      catWrap.innerHTML = chips.join('');
    }

    const listWrap = document.getElementById('hw-expense-list');
    if (listWrap) {
      const filtered = hwExpenseCategoryFilter === 'すべて'
        ? data.expenses
        : data.expenses.filter((e) => e.category === hwExpenseCategoryFilter);

      if (!filtered.length) {
        listWrap.innerHTML = '<div class="housework-subcard rounded-2xl p-4 text-center text-xs housework-muted font-bold">この期間の出費はまだありません</div>';
      } else {
        const grouped = new Map();
        filtered.forEach((e) => {
          if (!grouped.has(e.date)) grouped.set(e.date, []);
          grouped.get(e.date).push(e);
        });
        listWrap.innerHTML = Array.from(grouped.entries()).map(([dateStr, items]) => {
          const daySum = items.reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
          return '<div class="space-y-1.5">'
            + '<div class="flex items-center justify-between px-1">'
            + '<span class="text-[11px] font-black housework-muted">' + escapeHouseworkHtml(formatDateHeading(dateStr)) + '</span>'
            + '<span class="text-[11px] font-black hw-amount-neg tabular-nums">-' + formatYen(daySum) + '</span>'
            + '</div>'
            + items.map((e) => {
              const meta = getExpenseCatMeta(e.category);
              const safeId = safeAttr(e.id);
              const sourceBadge = e.source === 'amazon'
                ? '<span class="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[9px] font-black">Amazon</span>'
                : (e.source === 'rakuten'
                  ? '<span class="shrink-0 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35 text-[9px] font-black">楽天</span>'
                  : '');
              return '<button type="button" onclick="openHouseworkExpenseModal(\'' + safeId + '\')" '
                + 'class="w-full housework-subcard rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition">'
                + '<div class="flex items-center gap-2.5 min-w-0 flex-1">'
                + '<span class="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-base shrink-0">'
                + meta.emoji + '</span>'
                + '<div class="min-w-0 flex-1">'
                + '<div class="flex items-center gap-1.5 min-w-0">'
                + '<p class="text-xs font-black truncate">' + escapeHouseworkHtml(e.name) + '</p>'
                + sourceBadge
                + '</div>'
                + '<p class="text-[10px] housework-muted font-bold truncate">'
                + escapeHouseworkHtml(e.category) + (e.memo ? (' · ' + escapeHouseworkHtml(e.memo)) : '')
                + '</p>'
                + '</div>'
                + '</div>'
                + '<span class="text-xs sm:text-sm font-black hw-amount-neg tabular-nums shrink-0">-' + formatYen(e.amount) + '</span>'
                + '</button>';
            }).join('')
            + '</div>';
        }).join('');
      }
    }
  }

  function renderHouseworkAll() {
    if (!hwLoaded) loadHouseworkFromLocal();
    renderSubTabControls();
    renderPeriodControls();
    if (hwSubTab === 'overview') {
      renderHouseworkOverview();
    } else if (hwSubTab === 'chores') {
      renderHouseworkChoresView();
    } else {
      renderHouseworkExpensesView();
    }
  }

  function initHouseworkTab() {
    if (!hwLoaded) loadHouseworkFromLocal();
    renderHouseworkAll();
    syncHouseworkData({ render: true });
    if (hwSubTab === 'expenses') {
      refreshShoppingEmailSyncStatus(false);
    }
  }

  // ==========================================
  // モーダル: 家事カテゴリ管理
  // ==========================================
  function getChoreCategoryChoices() {
    return [...hwChoreCategories.map((c) => ({ ...c, key: c.name })), { ...HW_CHORE_UNCATEGORIZED, key: '' }];
  }

  function renderHouseworkCategoryList() {
    const list = document.getElementById('hw-category-list');
    const buttonClass = 'housework-subcard shrink-0 px-3 h-8 rounded-lg text-xs font-bold active:scale-95';
    list.innerHTML = hwChoreCategories.map((c) => {
      const name = escapeHouseworkHtml(c.name);
      const key = safeAttr(c.name);
      return '<li class="housework-subcard rounded-xl px-3 py-2 flex items-center gap-2">'
        + '<span aria-hidden="true">' + c.emoji + '</span><span class="min-w-0 flex-1 break-all text-sm font-bold">' + name + '</span>'
        + '<button type="button" class="' + buttonClass + '" aria-label="' + key + 'を編集" data-category="' + key + '" '
        + 'onclick="editHouseworkCategory(this.dataset.category)">編集</button>'
        + '<button type="button" class="' + buttonClass + '" aria-label="' + key + 'を削除" data-category="' + key + '" '
        + 'onclick="deleteHouseworkCategory(this.dataset.category)">削除</button></li>';
    }).join('');
    document.getElementById('hw-category-empty').classList.toggle('hidden', hwChoreCategories.length > 0);
  }

  function setHwCategoryFormError(message = '') {
    const error = document.getElementById('hw-category-error');
    error.textContent = message;
    error.classList.toggle('hidden', !message);
  }

  function resetHouseworkCategoryForm() {
    hwEditingChoreCategory = null;
    document.getElementById('hw-category-name').value = '';
    document.getElementById('hw-category-emoji').value = HW_CHORE_UNCATEGORIZED.emoji;
    document.getElementById('hw-category-save').textContent = '追加';
    document.getElementById('hw-category-cancel-edit').classList.add('hidden');
    setHwCategoryFormError();
  }

  function openHouseworkCategories() {
    const dialog = document.getElementById('modal-housework-categories');
    if (!dialog || dialog.open) return;
    if (!hwLoaded) loadHouseworkFromLocal();
    document.getElementById('hw-category-emoji').replaceChildren(
      ...HW_EMOJI_PRESETS.map((emoji) => new Option(emoji, emoji))
    );
    resetHouseworkCategoryForm();
    renderHouseworkCategoryList();
    dialog.showModal();
  }

  function editHouseworkCategory(key) {
    const category = hwChoreCategories.find((c) => c.name === key);
    if (!category) return;
    hwEditingChoreCategory = key;
    const input = document.getElementById('hw-category-name');
    input.value = category.name;
    document.getElementById('hw-category-emoji').value = category.emoji;
    document.getElementById('hw-category-save').textContent = '変更を保存';
    document.getElementById('hw-category-cancel-edit').classList.remove('hidden');
    setHwCategoryFormError();
    input.focus();
  }

  function reassignHouseworkCategory(from, to) {
    hwTasks.forEach((t) => { if (t.category === from) t.category = to; });
    hwLogs.forEach((l) => { if (l.category === from) l.category = to; });
    if (hwChoreCategoryFilter === from) hwChoreCategoryFilter = to;
    if (hwTaskModalCategory === from) hwTaskModalCategory = to;
  }

  function refreshAfterHouseworkCategoryEdit(message) {
    saveHouseworkToLocal();
    renderHouseworkAll();
    renderHouseworkCategoryList();
    renderHwTaskModalPickers();
    notifyHouseworkToast(message);
  }

  function saveHouseworkCategory(event) {
    event.preventDefault();
    const name = document.getElementById('hw-category-name').value.trim();
    const pickedEmoji = document.getElementById('hw-category-emoji').value;
    const emoji = HW_EMOJI_PRESETS.includes(pickedEmoji) ? pickedEmoji : HW_CHORE_UNCATEGORIZED.emoji;
    if (!name || name.length > HW_CHORE_CATEGORY_MAX_LENGTH) {
      setHwCategoryFormError('カテゴリ名を1〜' + HW_CHORE_CATEGORY_MAX_LENGTH + '文字で入力してください');
      return;
    }
    if (!isValidChoreCategoryName(name)) {
      setHwCategoryFormError('「すべて」と「未分類」はカテゴリ名に使えません');
      return;
    }
    if (name !== hwEditingChoreCategory && hwChoreCategories.some((c) => c.name === name)) {
      setHwCategoryFormError('同じ名前のカテゴリがすでにあります');
      return;
    }
    const editing = hwEditingChoreCategory !== null;
    if (editing) {
      const category = hwChoreCategories.find((c) => c.name === hwEditingChoreCategory);
      if (!category) {
        setHwCategoryFormError('編集中のカテゴリが見つかりません。編集をキャンセルしてもう一度選んでください');
        return;
      }
      if (category.name !== name) reassignHouseworkCategory(category.name, name);
      category.name = name;
      category.emoji = emoji;
    } else {
      hwChoreCategories.push({ name, emoji, tone: hwChoreCategories.length % (HW_DEFAULT_CHORE_CATEGORIES.length - 1) });
      const taskModal = document.getElementById('modal-housework-task');
      if (taskModal && !taskModal.classList.contains('hidden')) selectHwTaskModalCategory(name);
    }
    resetHouseworkCategoryForm();
    refreshAfterHouseworkCategoryEdit(editing ? 'カテゴリを更新しました' : 'カテゴリを追加しました');
  }

  function deleteHouseworkCategory(key) {
    if (!hwChoreCategories.some((c) => c.name === key)) return;
    if (!confirm('「' + key + '」を削除しますか？このカテゴリの家事と完了記録は「未分類」に移動します。')) return;
    hwChoreCategories = hwChoreCategories.filter((c) => c.name !== key);
    reassignHouseworkCategory(key, '');
    if (hwEditingChoreCategory === key) resetHouseworkCategoryForm();
    refreshAfterHouseworkCategoryEdit('カテゴリを削除しました');
  }

  // ==========================================
  // モーダル: 家事登録・編集
  // ==========================================
  function renderHwTaskModalPickers() {
    const catWrap = document.getElementById('hw-task-form-category-chips');
    if (catWrap) {
      catWrap.innerHTML = getChoreCategoryChoices().map((c) => {
        const sel = hwTaskModalCategory === c.key;
        return '<button type="button" data-category="' + safeAttr(c.key) + '" aria-pressed="' + sel + '" '
          + 'onclick="selectHwTaskModalCategory(this.dataset.category)" '
          + 'class="housework-chip px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition active:scale-95 flex items-center gap-1 '
          + (sel ? 'is-selected' : 'housework-subcard housework-muted') + '">'
          + '<span>' + c.emoji + '</span><span>' + escapeHouseworkHtml(c.name) + '</span></button>';
      }).join('');
    }
    const emojiWrap = document.getElementById('hw-task-form-emoji-chips');
    if (emojiWrap) {
      emojiWrap.innerHTML = HW_EMOJI_PRESETS.map((em) => {
        const sel = hwTaskModalEmoji === em;
        return '<button type="button" onclick="selectHwTaskModalEmoji(\'' + safeAttr(em) + '\')" '
          + 'class="housework-chip w-9 h-9 rounded-xl text-base border flex items-center justify-center transition active:scale-95 '
          + (sel ? 'is-selected' : 'housework-subcard') + '">' + em + '</button>';
      }).join('');
    }
  }

  function selectHwTaskModalCategory(cat) {
    const previousEmoji = getChoreCatMeta(hwTaskModalCategory).emoji;
    hwTaskModalCategory = normalizeChoreCategory(cat);
    if (hwTaskModalEmoji === previousEmoji) {
      hwTaskModalEmoji = getChoreCatMeta(hwTaskModalCategory).emoji;
    }
    renderHwTaskModalPickers();
  }

  function selectHwTaskModalEmoji(em) {
    hwTaskModalEmoji = String(em || '🧹').slice(0, 8);
    renderHwTaskModalPickers();
  }

  function setHwTaskPricePreset(price) {
    const el = document.getElementById('hw-task-form-price');
    if (el) el.value = String(normalizeNonNegInt(price));
  }

  function openHouseworkTaskModal(editId) {
    const modal = document.getElementById('modal-housework-task');
    if (!modal) return;
    if (!hwLoaded) loadHouseworkFromLocal();

    const titleEl = document.getElementById('hw-task-modal-title');
    const idEl = document.getElementById('hw-task-edit-id');
    const nameEl = document.getElementById('hw-task-form-name');
    const priceEl = document.getElementById('hw-task-form-price');
    const memoEl = document.getElementById('hw-task-form-memo');
    const errEl = document.getElementById('hw-task-form-error');
    const delBtn = document.getElementById('hw-task-delete-btn');

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    const existing = editId ? hwTasks.find((t) => t.id === editId) : null;
    if (existing) {
      if (titleEl) titleEl.textContent = '家事を編集';
      if (idEl) idEl.value = existing.id;
      if (nameEl) nameEl.value = existing.name;
      if (priceEl) priceEl.value = String(existing.unitPrice);
      if (memoEl) memoEl.value = existing.memo || '';
      hwTaskModalCategory = existing.category;
      hwTaskModalEmoji = existing.emoji || getChoreCatMeta(hwTaskModalCategory).emoji;
      if (delBtn) delBtn.classList.remove('hidden');
    } else {
      if (titleEl) titleEl.textContent = '家事を登録';
      if (idEl) idEl.value = '';
      if (nameEl) nameEl.value = '';
      if (priceEl) priceEl.value = '200';
      if (memoEl) memoEl.value = '';
      hwTaskModalCategory = hwChoreCategoryFilter ?? hwChoreCategories[0]?.name ?? '';
      hwTaskModalEmoji = getChoreCatMeta(hwTaskModalCategory).emoji;
      if (delBtn) delBtn.classList.add('hidden');
    }

    renderHwTaskModalPickers();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeHouseworkTaskModal() {
    const modal = document.getElementById('modal-housework-task');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function saveHouseworkTaskForm() {
    const id = String((document.getElementById('hw-task-edit-id') || {}).value || '').trim();
    const name = String((document.getElementById('hw-task-form-name') || {}).value || '').trim();
    const priceRaw = (document.getElementById('hw-task-form-price') || {}).value;
    const memo = String((document.getElementById('hw-task-form-memo') || {}).value || '').trim();
    const errEl = document.getElementById('hw-task-form-error');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    if (!name) {
      showErr('家事の名前を入力してください');
      return;
    }
    const unitPrice = Math.round(Number(priceRaw));
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      showErr('単価は0以上の数値で入力してください');
      return;
    }

    const nowIso = new Date().toISOString();
    const existing = id ? hwTasks.find((t) => t.id === id) : null;
    if (existing) {
      existing.name = name.slice(0, 60);
      existing.unitPrice = Math.min(9999999, unitPrice);
      existing.category = normalizeChoreCategory(hwTaskModalCategory);
      existing.emoji = hwTaskModalEmoji;
      existing.memo = memo.slice(0, 120);
      existing.updatedAt = nowIso;
    } else {
      const created = normalizeTask({
        id: genHwId('hwt'),
        name,
        unitPrice,
        category: hwTaskModalCategory,
        emoji: hwTaskModalEmoji,
        memo,
        createdAt: nowIso,
        updatedAt: nowIso
      });
      if (created) hwTasks.push(created);
    }

    saveHouseworkToLocal();
    closeHouseworkTaskModal();
    renderHouseworkAll();
    notifyHouseworkToast(existing ? '家事を更新しました' : '家事を登録しました');
  }

  function deleteHouseworkTaskFromModal() {
    const id = String((document.getElementById('hw-task-edit-id') || {}).value || '').trim();
    if (!id) return;
    const target = hwTasks.find((t) => t.id === id);
    if (!target) return;
    if (!confirm('「' + target.name + '」を削除しますか？（過去の完了履歴と総額は保持されます）')) return;
    hwTasks = hwTasks.filter((t) => t.id !== id);
    saveHouseworkToLocal();
    closeHouseworkTaskModal();
    renderHouseworkAll();
    notifyHouseworkToast('家事を削除しました');
  }

  // ==========================================
  // モーダル: 家事完了ログ（日時・回数指定 / 編集）
  // ==========================================
  function updateHwLogSubtotalPreview() {
    const countEl = document.getElementById('hw-log-form-count');
    const priceEl = document.getElementById('hw-log-form-unit-price');
    const subEl = document.getElementById('hw-log-form-subtotal');
    const count = normalizePosInt(countEl ? countEl.value : 1, 1, 99);
    const price = normalizeNonNegInt(priceEl ? priceEl.value : 0);
    if (subEl) subEl.textContent = formatYen(count * price);
  }

  function onHwLogTaskSelectChange() {
    const sel = document.getElementById('hw-log-form-task');
    const priceEl = document.getElementById('hw-log-form-unit-price');
    if (!sel || !priceEl) return;
    const task = hwTasks.find((t) => t.id === sel.value);
    if (task) priceEl.value = String(task.unitPrice);
    updateHwLogSubtotalPreview();
  }

  function adjustHwLogCount(delta) {
    const el = document.getElementById('hw-log-form-count');
    if (!el) return;
    const next = Math.max(1, Math.min(99, normalizePosInt(el.value, 1, 99) + (parseInt(delta, 10) || 0)));
    el.value = String(next);
    updateHwLogSubtotalPreview();
  }

  function syncHwLogModalStatusUI() {
    const btnPending = document.getElementById('hw-log-status-pending');
    const btnApproved = document.getElementById('hw-log-status-approved');
    if (btnPending) {
      btnPending.classList.toggle('is-active', !hwLogModalApproved);
      btnPending.setAttribute('aria-pressed', !hwLogModalApproved ? 'true' : 'false');
    }
    if (btnApproved) {
      btnApproved.classList.toggle('is-active', hwLogModalApproved);
      btnApproved.setAttribute('aria-pressed', hwLogModalApproved ? 'true' : 'false');
    }
  }

  function setHwLogModalApproved(approved) {
    hwLogModalApproved = !!approved;
    syncHwLogModalStatusUI();
  }

  function openHouseworkLogModal(editLogId, preselectTaskId) {
    const modal = document.getElementById('modal-housework-log');
    if (!modal) return;
    if (!hwLoaded) loadHouseworkFromLocal();

    const titleEl = document.getElementById('hw-log-modal-title');
    const idEl = document.getElementById('hw-log-edit-id');
    const selEl = document.getElementById('hw-log-form-task');
    const dateEl = document.getElementById('hw-log-form-date');
    const countEl = document.getElementById('hw-log-form-count');
    const priceEl = document.getElementById('hw-log-form-unit-price');
    const memoEl = document.getElementById('hw-log-form-memo');
    const errEl = document.getElementById('hw-log-form-error');
    const delBtn = document.getElementById('hw-log-delete-btn');

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    const existing = editLogId ? hwLogs.find((l) => l.id === editLogId) : null;
    if (selEl) {
      const opts = hwTasks.map((t) => (
        '<option value="' + safeAttr(t.id) + '">' + escapeHouseworkHtml(t.emoji + ' ' + t.name + ' (' + formatYen(t.unitPrice) + ')') + '</option>'
      ));
      if (existing && !hwTasks.some((t) => t.id === existing.taskId)) {
        opts.unshift('<option value="__snapshot__">' + escapeHouseworkHtml(existing.emoji + ' ' + existing.taskName + ' (登録削除済み)') + '</option>');
      }
      if (!opts.length) {
        opts.push('<option value="">家事が未登録です</option>');
      }
      selEl.innerHTML = opts.join('');
    }

    if (existing) {
      if (titleEl) titleEl.textContent = '家事完了記録を編集';
      if (idEl) idEl.value = existing.id;
      if (selEl) selEl.value = hwTasks.some((t) => t.id === existing.taskId) ? existing.taskId : '__snapshot__';
      if (dateEl) dateEl.value = existing.date;
      if (countEl) countEl.value = String(existing.count);
      if (priceEl) priceEl.value = String(existing.unitPrice);
      if (memoEl) memoEl.value = existing.memo || '';
      hwLogModalApproved = !!existing.approved;
      if (delBtn) delBtn.classList.remove('hidden');
    } else {
      if (titleEl) titleEl.textContent = '家事完了を記録';
      if (idEl) idEl.value = '';
      const targetTask = (preselectTaskId && hwTasks.find((t) => t.id === preselectTaskId)) || hwTasks[0] || null;
      if (selEl && targetTask) selEl.value = targetTask.id;
      if (dateEl) dateEl.value = getTodayDateStr();
      if (countEl) countEl.value = '1';
      if (priceEl) priceEl.value = targetTask ? String(targetTask.unitPrice) : '0';
      if (memoEl) memoEl.value = '';
      hwLogModalApproved = false;
      if (delBtn) delBtn.classList.add('hidden');
    }

    syncHwLogModalStatusUI();
    updateHwLogSubtotalPreview();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeHouseworkLogModal() {
    const modal = document.getElementById('modal-housework-log');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function saveHouseworkLogForm() {
    const id = String((document.getElementById('hw-log-edit-id') || {}).value || '').trim();
    const taskVal = String((document.getElementById('hw-log-form-task') || {}).value || '').trim();
    const dateVal = String((document.getElementById('hw-log-form-date') || {}).value || '').trim();
    const countVal = (document.getElementById('hw-log-form-count') || {}).value;
    const priceVal = (document.getElementById('hw-log-form-unit-price') || {}).value;
    const memo = String((document.getElementById('hw-log-form-memo') || {}).value || '').trim();
    const errEl = document.getElementById('hw-log-form-error');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    const existing = id ? hwLogs.find((l) => l.id === id) : null;
    const pickedTask = taskVal && taskVal !== '__snapshot__' ? hwTasks.find((t) => t.id === taskVal) : null;

    if (!pickedTask && !(existing && taskVal === '__snapshot__')) {
      showErr('先に家事を登録してください');
      return;
    }

    const count = normalizePosInt(countVal, 1, 99);
    const unitPrice = normalizeNonNegInt(priceVal);
    const amount = unitPrice * count;
    const date = normalizeDateStr(dateVal);

    if (existing) {
      const wasApproved = !!existing.approved;
      if (pickedTask) {
        existing.taskId = pickedTask.id;
        existing.taskName = pickedTask.name;
        existing.category = pickedTask.category;
        existing.emoji = pickedTask.emoji;
      }
      existing.unitPrice = unitPrice;
      existing.count = count;
      existing.amount = amount;
      existing.date = date;
      existing.memo = memo.slice(0, 120);
      existing.approved = !!hwLogModalApproved;
      existing.approvedAt = existing.approved
        ? (wasApproved && existing.approvedAt ? existing.approvedAt : new Date().toISOString())
        : '';
      if (existing.approved) removeHwUndoStackById(existing.id);
    } else {
      const nowIso = new Date().toISOString();
      const created = normalizeLog({
        id: genHwId('hwl'),
        taskId: pickedTask.id,
        taskName: pickedTask.name,
        category: pickedTask.category,
        emoji: pickedTask.emoji,
        unitPrice,
        count,
        amount,
        date,
        memo,
        approved: !!hwLogModalApproved,
        approvedAt: hwLogModalApproved ? nowIso : '',
        createdAt: nowIso
      });
      if (created) hwLogs.unshift(created);
    }

    hwLogs = sortByDateDesc(hwLogs);
    saveHouseworkToLocal();
    closeHouseworkLogModal();
    renderHouseworkAll();
    notifyHouseworkToast(existing ? '完了記録を更新しました' : '家事完了を記録しました');
  }

  function deleteHouseworkLogFromModal() {
    const id = String((document.getElementById('hw-log-edit-id') || {}).value || '').trim();
    if (!id) return;
    const idx = hwLogs.findIndex((l) => l.id === id);
    if (idx < 0) return;
    if (!confirm('この完了記録を削除しますか？')) return;
    hwLogs.splice(idx, 1);
    removeHwUndoStackById(id);
    saveHouseworkToLocal();
    closeHouseworkLogModal();
    renderHouseworkAll();
    notifyHouseworkToast('完了記録を削除しました');
  }

  // ==========================================
  // モーダル: 出費登録・編集
  // ==========================================
  function renderHwExpModalCategories() {
    const wrap = document.getElementById('hw-exp-form-category-chips');
    if (!wrap) return;
    wrap.innerHTML = HW_EXPENSE_CATEGORIES.map((c) => {
      const sel = hwExpModalCategory === c.name;
      return '<button type="button" onclick="selectHwExpModalCategory(\'' + safeAttr(c.name) + '\')" '
        + 'class="housework-chip px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition active:scale-95 flex items-center gap-1 '
        + (sel ? 'is-selected' : 'housework-subcard housework-muted') + '">'
        + '<span>' + c.emoji + '</span><span>' + escapeHouseworkHtml(c.name) + '</span></button>';
    }).join('');
  }

  function selectHwExpModalCategory(cat) {
    hwExpModalCategory = HW_EXPENSE_CATEGORIES.some((c) => c.name === cat) ? cat : 'その他';
    renderHwExpModalCategories();
  }

  function openHouseworkExpenseModal(editId) {
    const modal = document.getElementById('modal-housework-expense');
    if (!modal) return;
    if (!hwLoaded) loadHouseworkFromLocal();

    const titleEl = document.getElementById('hw-exp-modal-title');
    const idEl = document.getElementById('hw-exp-edit-id');
    const nameEl = document.getElementById('hw-exp-form-name');
    const amtEl = document.getElementById('hw-exp-form-amount');
    const dateEl = document.getElementById('hw-exp-form-date');
    const memoEl = document.getElementById('hw-exp-form-memo');
    const errEl = document.getElementById('hw-exp-form-error');
    const delBtn = document.getElementById('hw-exp-delete-btn');

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    const existing = editId ? hwExpenses.find((e) => e.id === editId) : null;
    if (existing) {
      if (titleEl) titleEl.textContent = '出費を編集';
      if (idEl) idEl.value = existing.id;
      if (nameEl) nameEl.value = existing.name;
      if (amtEl) amtEl.value = String(existing.amount);
      if (dateEl) dateEl.value = existing.date;
      if (memoEl) memoEl.value = existing.memo || '';
      hwExpModalCategory = existing.category || 'その他';
      if (delBtn) delBtn.classList.remove('hidden');
    } else {
      if (titleEl) titleEl.textContent = '出費を登録';
      if (idEl) idEl.value = '';
      if (nameEl) nameEl.value = '';
      if (amtEl) amtEl.value = '';
      if (dateEl) dateEl.value = getTodayDateStr();
      if (memoEl) memoEl.value = '';
      hwExpModalCategory = hwExpenseCategoryFilter !== 'すべて' ? hwExpenseCategoryFilter : hwQuickExpCategory;
      if (delBtn) delBtn.classList.add('hidden');
    }

    renderHwExpModalCategories();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeHouseworkExpenseModal() {
    const modal = document.getElementById('modal-housework-expense');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function saveHouseworkExpenseForm() {
    const id = String((document.getElementById('hw-exp-edit-id') || {}).value || '').trim();
    const name = String((document.getElementById('hw-exp-form-name') || {}).value || '').trim();
    const amtRaw = (document.getElementById('hw-exp-form-amount') || {}).value;
    const dateVal = String((document.getElementById('hw-exp-form-date') || {}).value || '').trim();
    const memo = String((document.getElementById('hw-exp-form-memo') || {}).value || '').trim();
    const errEl = document.getElementById('hw-exp-form-error');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    if (!name) {
      showErr('出費名を入力してください');
      return;
    }
    const amount = normalizeNonNegInt(amtRaw);
    if (amount <= 0) {
      showErr('金額を1P以上で入力してください');
      return;
    }

    const date = normalizeDateStr(dateVal);
    const existing = id ? hwExpenses.find((e) => e.id === id) : null;
    if (existing) {
      existing.name = name.slice(0, 80);
      existing.amount = amount;
      existing.category = hwExpModalCategory;
      existing.date = date;
      existing.memo = memo.slice(0, 120);
    } else {
      const created = normalizeExpense({
        id: genHwId('hwe'),
        name,
        amount,
        category: hwExpModalCategory,
        date,
        memo,
        createdAt: new Date().toISOString()
      });
      if (created) hwExpenses.unshift(created);
    }

    hwExpenses = sortByDateDesc(hwExpenses);
    saveHouseworkToLocal();
    closeHouseworkExpenseModal();
    renderHouseworkAll();
    notifyHouseworkToast(existing ? '出費を更新しました' : '出費を登録しました');
  }

  function deleteHouseworkExpenseFromModal() {
    const id = String((document.getElementById('hw-exp-edit-id') || {}).value || '').trim();
    if (!id) return;
    const idx = hwExpenses.findIndex((e) => e.id === id);
    if (idx < 0) return;
    if (!confirm('この出費を削除しますか？')) return;
    hwExpenses.splice(idx, 1);
    saveHouseworkToLocal();
    closeHouseworkExpenseModal();
    renderHouseworkAll();
    notifyHouseworkToast('出費を削除しました');
  }

  function closeHouseworkAllModals() {
    document.getElementById('modal-housework-categories')?.close();
    closeHouseworkTaskModal();
    closeHouseworkLogModal();
    closeHouseworkExpenseModal();
  }

  // ==========================================
  // Amazon・楽天 Gmail 自動取得 UI & 連携
  // ==========================================
  function syncShoppingPanelVisibility() {
    const bodyEl = document.getElementById('hw-shopping-sync-body');
    const toggleBtn = document.getElementById('hw-shopping-toggle-btn');
    if (bodyEl) bodyEl.classList.toggle('hidden', !hwShoppingPanelOpen);
    if (toggleBtn) toggleBtn.textContent = hwShoppingPanelOpen ? '閉じる ▴' : '設定 ▾';
  }

  function toggleShoppingEmailSyncPanel() {
    hwShoppingPanelOpen = !hwShoppingPanelOpen;
    syncShoppingPanelVisibility();
    if (hwShoppingPanelOpen) {
      refreshShoppingEmailSyncStatus(false);
    }
  }

  function renderShoppingEmailSyncUI(data) {
    const badge = document.getElementById('hw-shopping-status-badge');
    const authBanner = document.getElementById('hw-shopping-auth-banner');
    const editorLink = document.getElementById('hw-shopping-editor-link');
    const amazonCb = document.getElementById('hw-shopping-enable-amazon');
    const rakutenCb = document.getElementById('hw-shopping-enable-rakuten');
    const daysSel = document.getElementById('hw-shopping-lookback-days');
    const forwardEl = document.getElementById('hw-shopping-forward-senders');
    const labelEl = document.getElementById('hw-shopping-gmail-label');
    const disableBtn = document.getElementById('hw-shopping-disable-btn');
    const lastSyncEl = document.getElementById('hw-shopping-last-sync');
    const logsEl = document.getElementById('hw-shopping-recent-logs');
    if (!badge) return;

    if (!data || !data.ok) {
      badge.textContent = '取得エラー';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-rose-500/45 bg-rose-950/40 text-rose-200 shrink-0';
      return;
    }

    if (editorLink && data.scriptEditorUrl) editorLink.href = data.scriptEditorUrl;
    if (amazonCb) amazonCb.checked = data.enableAmazon !== false;
    if (rakutenCb) rakutenCb.checked = data.enableRakuten !== false;
    if (daysSel && data.lookbackDays) daysSel.value = String(data.lookbackDays);
    if (forwardEl && document.activeElement !== forwardEl) {
      forwardEl.value = Array.isArray(data.forwardSenders) ? data.forwardSenders.join('\n') : '';
    }
    if (labelEl && document.activeElement !== labelEl) {
      labelEl.value = data.gmailLabel || '';
    }
    if (authBanner) authBanner.classList.toggle('hidden', !data.authRequired);
    if (disableBtn) disableBtn.classList.toggle('hidden', !data.triggerActive);

    if (data.authRequired) {
      badge.textContent = '初回権限許可が必要';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-amber-500/50 bg-amber-950/50 text-amber-200 shrink-0';
      hwShoppingPanelOpen = true;
      syncShoppingPanelVisibility();
    } else if (data.triggerActive && data.tokenConfigured) {
      badge.textContent = '稼働中（1時間おき）';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-emerald-500/50 bg-emerald-950/50 text-emerald-200 shrink-0';
    } else {
      badge.textContent = '未有効化';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-slate-500/40 bg-slate-500/15 housework-muted shrink-0';
    }

    if (lastSyncEl) {
      const parts = [];
      if (data.lastSyncAt) parts.push('最終確認: ' + data.lastSyncAt);
      if (data.lastStatus) parts.push(data.lastStatus);
      if (Array.isArray(data.forwardSenders) && data.forwardSenders.length) {
        parts.push('転送元 ' + data.forwardSenders.length + '件');
      }
      if (data.gmailLabel) parts.push('ラベル: ' + data.gmailLabel);
      lastSyncEl.textContent = parts.join(' · ') || '「自動取得を有効化」を押すと1時間おきに自動同期します';
    }

    if (logsEl) {
      const logs = Array.isArray(data.recentLogs) ? data.recentLogs : [];
      if (!logs.length) {
        logsEl.innerHTML = '';
      } else {
        logsEl.innerHTML = logs.slice(0, 5).map((l) => {
          const srcLabel = l.source === 'amazon' ? 'Amazon' : (l.source === 'rakuten' ? '楽天' : '購入');
          const amtText = l.status === 'imported'
            ? ('-' + formatYen(l.amount))
            : escapeHouseworkHtml(l.reason || 'スキップ');
          const amtCls = l.status === 'imported' ? 'text-emerald-300' : 'text-amber-300';
          return '<div class="housework-subcard rounded-xl px-2.5 py-1.5 text-[10px] flex items-center justify-between gap-2">'
            + '<div class="min-w-0 flex-1">'
            + '<span class="font-black">' + escapeHouseworkHtml(srcLabel) + '</span>'
            + '<span class="housework-muted font-bold"> · ' + escapeHouseworkHtml(l.date || l.at || '') + '</span>'
            + '<div class="font-bold truncate">' + escapeHouseworkHtml(l.name || '') + '</div>'
            + '</div>'
            + '<span class="font-black tabular-nums shrink-0 ' + amtCls + '">' + amtText + '</span>'
            + '</div>';
        }).join('');
      }
    }
  }

  async function refreshShoppingEmailSyncStatus(force = false) {
    if (typeof callAPI !== 'function') return null;
    const now = Date.now();
    if (!force && hwShoppingLastFetchedAt && (now - hwShoppingLastFetchedAt) < 60000) {
      return null;
    }
    hwShoppingLastFetchedAt = now;
    try {
      const res = await callAPI('getShoppingEmailSyncStatus', {}, { silent: true });
      renderShoppingEmailSyncUI(res);
      return res;
    } catch (_) {
      return null;
    }
  }

  async function configureShoppingEmailSync(enabled) {
    if (typeof callAPI !== 'function') return;
    const enableBtn = document.getElementById('hw-shopping-enable-btn');
    const disableBtn = document.getElementById('hw-shopping-disable-btn');
    const amazonCb = document.getElementById('hw-shopping-enable-amazon');
    const rakutenCb = document.getElementById('hw-shopping-enable-rakuten');
    const daysSel = document.getElementById('hw-shopping-lookback-days');
    const forwardEl = document.getElementById('hw-shopping-forward-senders');
    const labelEl = document.getElementById('hw-shopping-gmail-label');

    const enableAmazon = amazonCb ? amazonCb.checked : true;
    const enableRakuten = rakutenCb ? rakutenCb.checked : true;
    const lookbackDays = parseInt((daysSel && daysSel.value) || '14', 10) || 14;
    const forwardSenders = forwardEl
      ? String(forwardEl.value || '').split(/[\s,、;]+/).map((s) => s.trim()).filter(Boolean)
      : [];
    const gmailLabel = labelEl ? String(labelEl.value || '').trim() : '';

    if (enableBtn) enableBtn.disabled = true;
    if (disableBtn) disableBtn.disabled = true;
    try {
      let token = '';
      if (enabled) {
        const sleepStateRes = await callAPI('getSleepState', {}, { silent: true });
        token = String((sleepStateRes && sleepStateRes.settings && sleepStateRes.settings.webhookToken) || '').trim();
        if (!token) {
          if (typeof showToast === 'function') showToast('連携トークンの取得に失敗しました');
          return;
        }
      }
      const res = await callAPI('configureShoppingEmailSync', {
        enabled: !!enabled,
        token,
        enableAmazon,
        enableRakuten,
        lookbackDays,
        forwardSenders,
        gmailLabel
      }, { silent: true });
      if (!res || !res.ok) {
        if (typeof showToast === 'function') showToast('設定に失敗しました: ' + ((res && res.error) || 'unknown'));
        return;
      }
      renderShoppingEmailSyncUI(res);
      if (typeof showToast === 'function') {
        showToast(enabled ? 'Amazon・楽天の自動取得を有効化しました' : 'Amazon・楽天の自動取得を停止しました');
      }
    } finally {
      if (enableBtn) enableBtn.disabled = false;
      if (disableBtn) disableBtn.disabled = false;
    }
  }

  async function runShoppingEmailSyncNow() {
    if (typeof callAPI !== 'function') return;
    const quickBtn = document.getElementById('hw-shopping-quick-sync-btn');
    const syncBtn = document.getElementById('hw-shopping-sync-btn');
    if (quickBtn) quickBtn.disabled = true;
    if (syncBtn) syncBtn.disabled = true;
    try {
      const res = await callAPI('runShoppingEmailSyncNow', {}, { silent: true });
      renderShoppingEmailSyncUI(res);
      const imported = Number(res && res.importedCount) || 0;
      const skippedNoAmt = Number(res && res.skippedNoAmountCount) || 0;
      if (imported > 0) {
        await syncHouseworkData({ render: true });
        notifyHouseworkToast('Amazon・楽天から ' + imported + '件を取り込みました');
      } else if (res && res.authRequired) {
        hwShoppingPanelOpen = true;
        syncShoppingPanelVisibility();
        if (typeof showToast === 'function') showToast('初回のみ Apps Script 側で Gmail 権限を許可してください');
      } else if (res && res.runError) {
        if (typeof showToast === 'function') showToast('取得エラー: ' + res.runError);
      } else if (skippedNoAmt > 0) {
        if (typeof showToast === 'function') showToast('金額記載なしのメール ' + skippedNoAmt + '件をスキップしました');
      } else {
        if (typeof showToast === 'function') showToast('新しい注文メールはありませんでした');
      }
    } finally {
      if (quickBtn) quickBtn.disabled = false;
      if (syncBtn) syncBtn.disabled = false;
    }
  }

  // Expose public handlers on window
  window.initHouseworkTab = initHouseworkTab;
  window.syncHouseworkData = syncHouseworkData;
  window.getOverdueHouseworkTasks = getOverdueHouseworkTasks;
  window.renderHouseworkAll = renderHouseworkAll;
  window.renderHouseworkChart = renderHouseworkChart;
  window.setHouseworkSubTab = setHouseworkSubTab;
  window.setHouseworkPeriod = setHouseworkPeriod;
  window.shiftHouseworkMonth = shiftHouseworkMonth;
  window.setHouseworkChoreCategoryFilter = setHouseworkChoreCategoryFilter;
  window.setHouseworkTaskSort = setHouseworkTaskSort;
  window.setHouseworkExpenseCategoryFilter = setHouseworkExpenseCategoryFilter;
  window.setHouseworkLogViewFilter = setHouseworkLogViewFilter;
  window.openPendingChoresReview = openPendingChoresReview;
  window.completeHouseworkTask = completeHouseworkTask;
  window.cancelHouseworkTaskCompletion = cancelHouseworkTaskCompletion;
  window.cancelHouseworkLog = cancelHouseworkLog;
  window.approveHouseworkLog = approveHouseworkLog;
  window.unapproveHouseworkLog = unapproveHouseworkLog;
  window.approveAllPendingHouseworkLogs = approveAllPendingHouseworkLogs;
  window.undoLastHouseworkCompletion = undoLastHouseworkCompletion;
  window.hideHwUndoBar = hideHwUndoBar;
  window.addStarterHouseworkTasks = addStarterHouseworkTasks;
  window.selectQuickExpCategory = selectQuickExpCategory;
  window.bumpQuickExpenseAmount = bumpQuickExpenseAmount;
  window.submitQuickExpense = submitQuickExpense;
  window.setHouseworkChartMode = setHouseworkChartMode;
  window.setHouseworkChartRange = setHouseworkChartRange;
  window.setHouseworkBreakdownType = setHouseworkBreakdownType;
  window.openHouseworkCategories = openHouseworkCategories;
  window.editHouseworkCategory = editHouseworkCategory;
  window.saveHouseworkCategory = saveHouseworkCategory;
  window.resetHouseworkCategoryForm = resetHouseworkCategoryForm;
  window.deleteHouseworkCategory = deleteHouseworkCategory;
  window.openHouseworkTaskModal = openHouseworkTaskModal;
  window.closeHouseworkTaskModal = closeHouseworkTaskModal;
  window.selectHwTaskModalCategory = selectHwTaskModalCategory;
  window.selectHwTaskModalEmoji = selectHwTaskModalEmoji;
  window.setHwTaskPricePreset = setHwTaskPricePreset;
  window.saveHouseworkTaskForm = saveHouseworkTaskForm;
  window.deleteHouseworkTaskFromModal = deleteHouseworkTaskFromModal;
  window.openHouseworkLogModal = openHouseworkLogModal;
  window.closeHouseworkLogModal = closeHouseworkLogModal;
  window.onHwLogTaskSelectChange = onHwLogTaskSelectChange;
  window.adjustHwLogCount = adjustHwLogCount;
  window.updateHwLogSubtotalPreview = updateHwLogSubtotalPreview;
  window.setHwLogModalApproved = setHwLogModalApproved;
  window.saveHouseworkLogForm = saveHouseworkLogForm;
  window.deleteHouseworkLogFromModal = deleteHouseworkLogFromModal;
  window.openHouseworkExpenseModal = openHouseworkExpenseModal;
  window.closeHouseworkExpenseModal = closeHouseworkExpenseModal;
  window.selectHwExpModalCategory = selectHwExpModalCategory;
  window.saveHouseworkExpenseForm = saveHouseworkExpenseForm;
  window.deleteHouseworkExpenseFromModal = deleteHouseworkExpenseFromModal;
  window.closeHouseworkAllModals = closeHouseworkAllModals;
  window.toggleShoppingEmailSyncPanel = toggleShoppingEmailSyncPanel;
  window.refreshShoppingEmailSyncStatus = refreshShoppingEmailSyncStatus;
  window.configureShoppingEmailSync = configureShoppingEmailSync;
  window.runShoppingEmailSyncNow = runShoppingEmailSyncNow;
})();
