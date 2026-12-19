// ==========================================
// 筋トレ管理 (Workout Tracker) モジュール
// ==========================================
(function () {
  const WORKOUT_EXERCISES_KEY = 'dump_workout_exercises_v1';
  const WORKOUT_LOGS_KEY = 'dump_workout_logs_v1';
  const WORKOUT_UPDATED_AT_KEY = 'dump_workout_updated_at';
  const WORKOUT_DIRTY_KEY = 'dump_workout_dirty';
  const WORKOUT_CHART_MODE_KEY = 'dump_workout_chart_mode_v1';
  const WORKOUT_CHART_PERIOD_KEY = 'dump_workout_chart_period_v1';
  const WORKOUT_CLOUD_FOLDER = '__SYSTEM__';
  const WORKOUT_CLOUD_FILE = 'workout_data';

  const WORKOUT_CATEGORIES = [
    { name: '胸', emoji: '🫁', badge: 'bg-rose-500/15 text-rose-400 border-rose-500/35', dot: '#fb7185' },
    { name: '背中', emoji: '🪽', badge: 'bg-sky-500/15 text-sky-400 border-sky-500/35', dot: '#38bdf8' },
    { name: '脚', emoji: '🦵', badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35', dot: '#34d399' },
    { name: '腹・体幹', emoji: '🔥', badge: 'bg-amber-500/15 text-amber-400 border-amber-500/35', dot: '#fbbf24' },
    { name: '肩・腕', emoji: '💪', badge: 'bg-violet-500/15 text-violet-400 border-violet-500/35', dot: '#a78bfa' },
    { name: '全身・有酸素', emoji: '🏃', badge: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/35', dot: '#22d3ee' },
    { name: 'その他', emoji: '🏋️', badge: 'bg-slate-500/15 text-slate-400 border-slate-500/35', dot: '#94a3b8' }
  ];

  const WORKOUT_UNITS = ['回', '秒', '分', 'm'];

  const WORKOUT_WEEKDAYS_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 月..日
  const WORKOUT_WEEKDAY_NAMES = ['日', '月', '火', '水', '木', '金', '土'];

  const WORKOUT_PRESETS = [
    { name: '腕立て伏せ', category: '胸', freqType: 'weekdays', weekdays: [1, 3, 5], targetReps: 15, unit: '回', targetSets: 3, weight: null },
    { name: 'スクワット', category: '脚', freqType: 'weekdays', weekdays: [2, 4, 6], targetReps: 20, unit: '回', targetSets: 3, weight: null },
    { name: '腹筋クランチ', category: '腹・体幹', freqType: 'daily', weekdays: [1, 3, 5], targetReps: 20, unit: '回', targetSets: 3, weight: null },
    { name: 'プランク', category: '腹・体幹', freqType: 'daily', weekdays: [1, 3, 5], targetReps: 60, unit: '秒', targetSets: 3, weight: null },
    { name: '懸垂', category: '背中', freqType: 'weekly', weeklyTarget: 3, targetReps: 8, unit: '回', targetSets: 3, weight: null },
    { name: 'ダンベルカール', category: '肩・腕', freqType: 'weekly', weeklyTarget: 3, targetReps: 12, unit: '回', targetSets: 3, weight: 10 },
    { name: 'ランジ', category: '脚', freqType: 'interval', intervalDays: 2, targetReps: 15, unit: '回', targetSets: 3, weight: null },
    { name: 'バーピー', category: '全身・有酸素', freqType: 'weekly', weeklyTarget: 2, targetReps: 15, unit: '回', targetSets: 3, weight: null }
  ];

  let workoutExercises = [];
  let workoutLogs = [];
  let workoutLoaded = false;
  let workoutStoreReady = false;
  let workoutDirty = false;
  let workoutLocalEditGen = 0;
  let workoutCloudTimer = null;
  let workoutSyncPromise = null;
  let workoutCategoryFilter = 'すべて';
  let workoutChartMode = 'reps';
  let workoutChartPeriod = 7;
  let workoutChartInstance = null;
  let workoutTabInitialized = false;

  // モーダル編集用の一時状態
  let workoutModalCategory = '胸';
  let workoutModalFreqType = 'weekdays';
  let workoutModalWeekdays = [1, 3, 5];

  try {
    workoutDirty = localStorage.getItem(WORKOUT_DIRTY_KEY) === '1';
    const savedMode = localStorage.getItem(WORKOUT_CHART_MODE_KEY);
    if (savedMode === 'reps' || savedMode === 'sets') workoutChartMode = savedMode;
    const savedPeriod = parseInt(localStorage.getItem(WORKOUT_CHART_PERIOD_KEY) || '7', 10);
    if (savedPeriod === 7 || savedPeriod === 14 || savedPeriod === 30) workoutChartPeriod = savedPeriod;
  } catch (_) { }

  function escapeWorkoutHtml(str) {
    if (str == null) return '';
    if (typeof escapeHtmlText === 'function') return escapeHtmlText(str);
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function genWorkoutId(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function getWorkoutDateStr(offsetDays = 0) {
    const d = new Date();
    if (offsetDays !== 0) d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function parseWorkoutDateLocal(dateStr) {
    const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  }

  function formatWorkoutDateStrFromObj(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function getWeekStartDateStr(refDateStr) {
    const d = parseWorkoutDateLocal(refDateStr) || new Date();
    const dow = d.getDay(); // 0=Sun..6=Sat
    const diffToMon = dow === 0 ? -6 : (1 - dow);
    d.setDate(d.getDate() + diffToMon);
    return formatWorkoutDateStrFromObj(d);
  }

  function getWorkoutNowTimeStr() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function normalizeWorkoutTime(val) {
    const m = String(val || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return '';
    const hh = Math.max(0, Math.min(23, parseInt(m[1], 10)));
    const mm = Math.max(0, Math.min(59, parseInt(m[2], 10)));
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return '';
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function formatWorkoutDateLabel(dateStr) {
    const today = getWorkoutDateStr(0);
    const yesterday = getWorkoutDateStr(-1);
    if (dateStr === today) return '今日';
    if (dateStr === yesterday) return '昨日';
    const d = parseWorkoutDateLocal(dateStr);
    if (!d) return dateStr;
    return (d.getMonth() + 1) + '/' + d.getDate() + ' (' + WORKOUT_WEEKDAY_NAMES[d.getDay()] + ')';
  }

  function formatWorkoutFullDateLabel(dateStr) {
    const d = parseWorkoutDateLocal(dateStr);
    if (!d) return dateStr;
    return (d.getMonth() + 1) + '/' + d.getDate() + ' (' + WORKOUT_WEEKDAY_NAMES[d.getDay()] + ')';
  }

  function diffWorkoutDays(fromDateStr, toDateStr) {
    const d1 = parseWorkoutDateLocal(fromDateStr);
    const d2 = parseWorkoutDateLocal(toDateStr);
    if (!d1 || !d2) return null;
    return Math.round((d2.getTime() - d1.getTime()) / 86400000);
  }

  function getCategoryInfo(categoryName) {
    return WORKOUT_CATEGORIES.find((c) => c.name === categoryName) || WORKOUT_CATEGORIES[WORKOUT_CATEGORIES.length - 1];
  }

  function normalizeWorkoutCategory(val) {
    const s = String(val || '').trim();
    return WORKOUT_CATEGORIES.some((c) => c.name === s) ? s : 'その他';
  }

  function normalizeWorkoutUnit(val) {
    const s = String(val || '').trim();
    return WORKOUT_UNITS.includes(s) ? s : '回';
  }

  function normalizeWeekdaysArray(arr) {
    if (!Array.isArray(arr)) return [1, 3, 5];
    const set = new Set();
    arr.forEach((n) => {
      const v = parseInt(n, 10);
      if (Number.isFinite(v) && v >= 0 && v <= 6) set.add(v);
    });
    if (!set.size) return [1, 3, 5];
    return WORKOUT_WEEKDAYS_ORDER.filter((d) => set.has(d));
  }

  function normalizeWeight(val) {
    if (val === '' || val === null || val === undefined) return null;
    const num = parseFloat(val);
    if (!Number.isFinite(num) || num <= 0) return null;
    return Math.round(num * 10) / 10;
  }

  function normalizeWorkoutExercise(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name || '').trim();
    if (!name) return null;
    const freqType = ['daily', 'weekdays', 'weekly', 'interval', 'free'].includes(raw.freqType)
      ? raw.freqType
      : 'weekdays';
    const targetReps = Math.max(1, Math.min(9999, parseInt(raw.targetReps, 10) || 10));
    const targetSets = Math.max(1, Math.min(99, parseInt(raw.targetSets, 10) || 3));
    const weeklyTarget = Math.max(1, Math.min(7, parseInt(raw.weeklyTarget, 10) || 3));
    const intervalDays = Math.max(2, Math.min(14, parseInt(raw.intervalDays, 10) || 2));
    const nowIso = new Date().toISOString();
    return {
      id: String(raw.id || genWorkoutId('wex')),
      name,
      category: normalizeWorkoutCategory(raw.category),
      freqType,
      weekdays: freqType === 'weekdays' ? normalizeWeekdaysArray(raw.weekdays) : [1, 3, 5],
      weeklyTarget,
      intervalDays,
      targetReps,
      unit: normalizeWorkoutUnit(raw.unit),
      targetSets,
      weight: normalizeWeight(raw.weight),
      memo: String(raw.memo || '').trim(),
      createdAt: raw.createdAt || nowIso,
      updatedAt: raw.updatedAt || nowIso
    };
  }

  function normalizeWorkoutLog(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const date = String(raw.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const exerciseName = String(raw.exerciseName || '').trim();
    if (!exerciseName) return null;
    const reps = Math.max(1, Math.min(9999, parseInt(raw.reps, 10) || 10));
    const sets = Math.max(1, Math.min(99, parseInt(raw.sets, 10) || 1));
    const createdAt = raw.createdAt || new Date().toISOString();
    return {
      id: String(raw.id || genWorkoutId('wlog')),
      exerciseId: raw.exerciseId ? String(raw.exerciseId) : '',
      exerciseName,
      category: normalizeWorkoutCategory(raw.category),
      date,
      time: normalizeWorkoutTime(raw.time) || '12:00',
      reps,
      unit: normalizeWorkoutUnit(raw.unit),
      sets,
      weight: normalizeWeight(raw.weight),
      memo: String(raw.memo || '').trim(),
      createdAt
    };
  }

  function sortWorkoutLogsDesc(list) {
    return list.slice().sort((a, b) => {
      const ka = a.date + 'T' + (a.time || '00:00') + '|' + (a.createdAt || '');
      const kb = b.date + 'T' + (b.time || '00:00') + '|' + (b.createdAt || '');
      return kb.localeCompare(ka);
    });
  }

  function setWorkoutSyncStatus(text, tone = 'normal') {
    const el = document.getElementById('workout-sync-status');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'text-[10px] font-bold mt-0.5 min-h-[14px] truncate '
      + (tone === 'error' ? 'text-rose-400' : tone === 'ok' ? 'text-emerald-400' : 'workout-muted');
  }

  function notifyWorkoutToast(msg) {
    if (typeof showToast === 'function') {
      try { showToast(msg); } catch (_) { }
    }
    setWorkoutSyncStatus(msg, 'ok');
  }

  function workoutLocalUpdatedAtMs() {
    try {
      const v = localStorage.getItem(WORKOUT_UPDATED_AT_KEY);
      if (!v) return 0;
      const ms = new Date(v).getTime();
      return Number.isFinite(ms) ? ms : 0;
    } catch (_) {
      return 0;
    }
  }

  function markWorkoutDirty() {
    workoutDirty = true;
    workoutLocalEditGen += 1;
    try { localStorage.setItem(WORKOUT_DIRTY_KEY, '1'); } catch (_) { }
  }

  function clearWorkoutDirty() {
    workoutDirty = false;
    try { localStorage.removeItem(WORKOUT_DIRTY_KEY); } catch (_) { }
  }

  function touchWorkoutUpdatedAt() {
    try { localStorage.setItem(WORKOUT_UPDATED_AT_KEY, new Date().toISOString()); } catch (_) { }
  }

  function loadWorkoutFromLocal() {
    try {
      const rawEx = localStorage.getItem(WORKOUT_EXERCISES_KEY);
      const parsedEx = rawEx ? JSON.parse(rawEx) : [];
      workoutExercises = Array.isArray(parsedEx)
        ? parsedEx.map(normalizeWorkoutExercise).filter(Boolean)
        : [];
    } catch (_) {
      workoutExercises = [];
    }
    try {
      const rawLogs = localStorage.getItem(WORKOUT_LOGS_KEY);
      const parsedLogs = rawLogs ? JSON.parse(rawLogs) : [];
      workoutLogs = Array.isArray(parsedLogs)
        ? sortWorkoutLogsDesc(parsedLogs.map(normalizeWorkoutLog).filter(Boolean)).slice(0, 1000)
        : [];
    } catch (_) {
      workoutLogs = [];
    }
    workoutLoaded = true;
  }

  function saveWorkoutToLocal(options = {}) {
    const touch = options.touch !== false;
    const queueCloud = options.queueCloud !== false;
    try {
      localStorage.setItem(WORKOUT_EXERCISES_KEY, JSON.stringify(workoutExercises));
      localStorage.setItem(WORKOUT_LOGS_KEY, JSON.stringify(workoutLogs.slice(0, 1000)));
    } catch (e) {
      console.warn('Workout localStorage write failed:', e);
    }
    if (touch) {
      touchWorkoutUpdatedAt();
      markWorkoutDirty();
    }
    if (queueCloud) queueWorkoutCloudSync();
  }

  async function ensureWorkoutStore() {
    if (workoutStoreReady || typeof callAPI !== 'function') return;
    await callAPI('addConfigRecord', {
      folder: WORKOUT_CLOUD_FOLDER,
      file: WORKOUT_CLOUD_FILE
    }, { silent: true });
    workoutStoreReady = true;
  }

  function parseCloudWorkoutSnapshot(row) {
    if (!row || row.content == null) return null;
    try {
      const payload = JSON.parse(row.content);
      if (!payload || !Array.isArray(payload.exercises) || !Array.isArray(payload.logs)) return null;
      const updatedAt = new Date(payload.updatedAt || 0).getTime();
      if (!Number.isFinite(updatedAt)) return null;
      return {
        cloudId: row.id != null ? String(row.id) : '',
        exercises: payload.exercises.map(normalizeWorkoutExercise).filter(Boolean),
        logs: sortWorkoutLogsDesc(payload.logs.map(normalizeWorkoutLog).filter(Boolean)).slice(0, 1000),
        updatedAt,
        updatedAtIso: new Date(updatedAt).toISOString()
      };
    } catch (_) {
      return null;
    }
  }

  async function fetchCloudWorkoutSnapshot() {
    if (typeof callAPI !== 'function') return null;
    const items = await callAPI('getFolderFileItems', {
      folder: WORKOUT_CLOUD_FOLDER,
      file: WORKOUT_CLOUD_FILE
    }, { silent: true });
    if (!Array.isArray(items) || !items.length) return null;
    const parsed = items.map(parseCloudWorkoutSnapshot).filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (!parsed.length) return null;
    parsed[0].extraIds = parsed.slice(1).map((p) => p.cloudId).filter(Boolean);
    return parsed[0];
  }

  function applyWorkoutDataFromCloud(snap) {
    if (!snap) return false;
    workoutExercises = snap.exercises;
    workoutLogs = snap.logs;
    workoutLoaded = true;
    saveWorkoutToLocal({ touch: false, queueCloud: false });
    try {
      if (snap.updatedAtIso) localStorage.setItem(WORKOUT_UPDATED_AT_KEY, snap.updatedAtIso);
    } catch (_) { }
    clearWorkoutDirty();
    return true;
  }

  async function publishWorkoutData(prefetched) {
    if (typeof callAPI !== 'function') return;
    await ensureWorkoutStore();
    let localUpdatedAt = workoutLocalUpdatedAtMs();
    if (!localUpdatedAt) {
      const nowIso = new Date().toISOString();
      try { localStorage.setItem(WORKOUT_UPDATED_AT_KEY, nowIso); } catch (_) { }
      localUpdatedAt = new Date(nowIso).getTime();
    }
    const existing = prefetched === undefined ? await fetchCloudWorkoutSnapshot() : prefetched;
    if (existing && existing.updatedAt > localUpdatedAt && !workoutDirty) {
      if (applyWorkoutDataFromCloud(existing)) renderWorkoutAll();
      return;
    }
    const updatedAt = new Date(Math.max(localUpdatedAt, Date.now())).toISOString();
    try { localStorage.setItem(WORKOUT_UPDATED_AT_KEY, updatedAt); } catch (_) { }
    const payload = JSON.stringify({
      v: 1,
      updatedAt,
      exercises: workoutExercises,
      logs: workoutLogs
    });
    if (typeof upsertSystemSnapshotRecord === 'function') {
      await upsertSystemSnapshotRecord({
        cloudId: existing && existing.cloudId,
        extraIds: existing && existing.extraIds,
        folder: WORKOUT_CLOUD_FOLDER,
        file: WORKOUT_CLOUD_FILE,
        content: payload
      });
    } else {
      const res = await callAPI('addDataRecord', {
        folder: WORKOUT_CLOUD_FOLDER,
        file: WORKOUT_CLOUD_FILE,
        content: payload
      }, { silent: true });
      if (!res || !res.success) throw new Error('workout_sync_failed');
    }
    clearWorkoutDirty();
  }

  function queueWorkoutCloudSync() {
    if (workoutCloudTimer) clearTimeout(workoutCloudTimer);
    setWorkoutSyncStatus('保存中…');
    workoutCloudTimer = setTimeout(() => {
      publishWorkoutData()
        .then(() => {
          const t = new Date().toLocaleTimeString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { hour: '2-digit', minute: '2-digit' });
          setWorkoutSyncStatus('同期済み ' + t, 'ok');
        })
        .catch(() => {
          setWorkoutSyncStatus('オフライン（端末に保存済み）', 'error');
        });
    }, 350);
  }

  async function syncWorkoutData(options = {}) {
    if (typeof callAPI !== 'function') return null;
    if (!workoutLoaded) loadWorkoutFromLocal();
    const wantRender = options.render !== false;
    if (workoutSyncPromise) {
      try { await workoutSyncPromise; } catch (_) { }
      if (wantRender) renderWorkoutAll();
      return;
    }
    const btn = document.getElementById('workout-sync-btn');
    if (btn) btn.classList.add('is-syncing');
    if (wantRender) setWorkoutSyncStatus('同期中…');
    workoutSyncPromise = (async () => {
      const startGen = workoutLocalEditGen;
      let cloud = null;
      try { cloud = await fetchCloudWorkoutSnapshot(); } catch (_) { cloud = null; }
      const editedDuringFetch = workoutLocalEditGen !== startGen;
      const localUpdatedAt = workoutLocalUpdatedAtMs();
      if (workoutDirty || editedDuringFetch) {
        await publishWorkoutData(cloud);
      } else if (cloud && (!localUpdatedAt || cloud.updatedAt > localUpdatedAt)) {
        if (applyWorkoutDataFromCloud(cloud) && wantRender) renderWorkoutAll();
      } else if (!cloud && (workoutExercises.length || workoutLogs.length || localUpdatedAt > 0)) {
        await publishWorkoutData(null);
      }
      const t = new Date().toLocaleTimeString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { hour: '2-digit', minute: '2-digit' });
      setWorkoutSyncStatus('同期済み ' + t, 'ok');
    })();
    try {
      await workoutSyncPromise;
    } catch (_) {
      setWorkoutSyncStatus('オフライン（端末のみ）', 'error');
    } finally {
      if (btn) btn.classList.remove('is-syncing');
      workoutSyncPromise = null;
    }
  }

  // ==========================================
  // 頻度・達成状況ロジック
  // ==========================================
  function formatFreqLabel(ex) {
    if (!ex) return '';
    if (ex.freqType === 'daily') return '毎日';
    if (ex.freqType === 'weekdays') {
      const days = normalizeWeekdaysArray(ex.weekdays);
      if (days.length === 7) return '毎日';
      return days.map((d) => WORKOUT_WEEKDAY_NAMES[d]).join('・');
    }
    if (ex.freqType === 'weekly') return '週' + (ex.weeklyTarget || 3) + '回';
    if (ex.freqType === 'interval') return (ex.intervalDays || 2) + '日おき';
    return '不定期';
  }

  function formatTargetSpec(ex) {
    const repsText = ex.targetReps + ex.unit;
    const setsText = ex.targetSets + 'セット';
    const weightText = ex.weight ? (' · ' + ex.weight + 'kg') : '';
    return repsText + ' × ' + setsText + weightText;
  }

  function getNextWeekdayLabel(weekdays, todayDow) {
    const days = normalizeWeekdaysArray(weekdays);
    for (let offset = 1; offset <= 7; offset++) {
      const d = (todayDow + offset) % 7;
      if (days.includes(d)) return WORKOUT_WEEKDAY_NAMES[d] + '曜';
    }
    return '';
  }

  function getExerciseStatus(ex, todayStr) {
    const todayDate = parseWorkoutDateLocal(todayStr) || new Date();
    const todayDow = todayDate.getDay();
    const weekStart = getWeekStartDateStr(todayStr);

    const exLogs = workoutLogs.filter((l) => l.exerciseId === ex.id);
    const todayLogs = exLogs.filter((l) => l.date === todayStr);
    const doneToday = todayLogs.length > 0;

    const weekDaySet = new Set();
    let lastDate = null;
    exLogs.forEach((l) => {
      if (l.date >= weekStart && l.date <= todayStr) weekDaySet.add(l.date);
      if (!lastDate || l.date > lastDate) lastDate = l.date;
    });

    const weekDaysCount = weekDaySet.size;
    const daysSinceLast = lastDate ? diffWorkoutDays(lastDate, todayStr) : null;

    let dueToday = false;
    let statusLabel = '';
    let statusTone = 'normal'; // 'done' | 'due' | 'normal'

    if (ex.freqType === 'daily') {
      dueToday = true;
      statusLabel = doneToday ? '今日達成' : '今日予定';
      statusTone = doneToday ? 'done' : 'due';
    } else if (ex.freqType === 'weekdays') {
      const scheduled = normalizeWeekdaysArray(ex.weekdays).includes(todayDow);
      dueToday = scheduled;
      if (doneToday) {
        statusLabel = '今日達成';
        statusTone = 'done';
      } else if (scheduled) {
        statusLabel = '今日予定';
        statusTone = 'due';
      } else {
        statusLabel = '次回 ' + getNextWeekdayLabel(ex.weekdays, todayDow);
        statusTone = 'normal';
      }
    } else if (ex.freqType === 'weekly') {
      const target = ex.weeklyTarget || 3;
      const achieved = weekDaysCount >= target;
      dueToday = !doneToday && !achieved;
      statusLabel = '今週 ' + weekDaysCount + '/' + target + '回';
      statusTone = (doneToday || achieved) ? 'done' : 'due';
    } else if (ex.freqType === 'interval') {
      const interval = ex.intervalDays || 2;
      dueToday = (daysSinceLast === null) || (daysSinceLast >= interval);
      if (doneToday) {
        statusLabel = '今日達成';
        statusTone = 'done';
      } else if (dueToday) {
        statusLabel = '今日予定';
        statusTone = 'due';
      } else {
        const remain = Math.max(1, interval - daysSinceLast);
        statusLabel = 'あと' + remain + '日';
        statusTone = 'normal';
      }
    } else {
      dueToday = false;
      statusLabel = doneToday ? '今日記録済' : 'いつでも';
      statusTone = doneToday ? 'done' : 'normal';
    }

    return {
      todayLogs,
      doneToday,
      weekDaysCount,
      lastDate,
      daysSinceLast,
      dueToday,
      statusLabel,
      statusTone
    };
  }

  // ==========================================
  // UI レンダリング
  // ==========================================
  function renderWorkoutTodaySection() {
    const todayStr = getWorkoutDateStr(0);
    const dateLabelEl = document.getElementById('workout-today-date-label');
    if (dateLabelEl) dateLabelEl.textContent = formatWorkoutFullDateLabel(todayStr);

    // 7日間の連続表示ストリップ（過去6日＋今日）
    const weekStripEl = document.getElementById('workout-week-strip');
    if (weekStripEl) {
      const activeDateCounts = {};
      workoutLogs.forEach((l) => {
        activeDateCounts[l.date] = (activeDateCounts[l.date] || 0) + 1;
      });
      const cells = [];
      for (let i = -6; i <= 0; i++) {
        const ds = getWorkoutDateStr(i);
        const dObj = parseWorkoutDateLocal(ds);
        const dowLabel = dObj ? WORKOUT_WEEKDAY_NAMES[dObj.getDay()] : '';
        const dayNum = dObj ? dObj.getDate() : '';
        const count = activeDateCounts[ds] || 0;
        const isToday = i === 0;
        cells.push(
          '<div class="rounded-xl py-1.5 px-1 text-center border transition '
          + (count > 0
            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-400'
            : isToday
              ? 'workout-subcard border-cyan-500/50'
              : 'workout-subcard opacity-75')
          + '">'
          + '<div class="text-[9px] font-bold ' + (isToday ? 'text-cyan-400' : 'workout-muted') + '">' + escapeWorkoutHtml(dowLabel) + '</div>'
          + '<div class="text-xs font-black mt-0.5 tabular-nums">' + escapeWorkoutHtml(String(dayNum)) + '</div>'
          + '<div class="text-[9px] font-black mt-0.5 h-3 leading-none">' + (count > 0 ? '●' : '·') + '</div>'
          + '</div>'
        );
      }
      weekStripEl.innerHTML = cells.join('');
    }

    const badgeEl = document.getElementById('workout-today-progress-badge');
    const listEl = document.getElementById('workout-today-list');
    if (!listEl) return;

    if (!workoutExercises.length) {
      if (badgeEl) {
        badgeEl.textContent = '種目未登録';
        badgeEl.className = 'text-[10px] font-black px-2.5 py-1 rounded-full workout-subcard workout-muted';
      }
      listEl.innerHTML = ''
        + '<div class="workout-subcard rounded-2xl p-4 text-center space-y-3">'
        + '  <div class="text-2xl">🏋️</div>'
        + '  <div class="space-y-1">'
        + '    <p class="text-xs sm:text-sm font-black">まだ種目が登録されていません</p>'
        + '    <p class="workout-muted text-[11px] font-medium">頻度（毎日・曜日指定・週N回など）と種類・回数を登録しましょう</p>'
        + '  </div>'
        + '  <div class="flex flex-wrap items-center justify-center gap-2 pt-1">'
        + '    <button type="button" onclick="openWorkoutExerciseModal()" class="h-9 px-3.5 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 text-white text-xs font-black shadow-sm active:scale-95 transition">＋ 種目を登録</button>'
        + '    <button type="button" onclick="addStarterWorkoutPack()" class="workout-card h-9 px-3.5 rounded-xl text-xs font-extrabold active:scale-95 transition">⚡ 定番3種目を追加</button>'
        + '  </div>'
        + '</div>';
      return;
    }

    const entries = workoutExercises.map((ex) => ({ ex, st: getExerciseStatus(ex, todayStr) }));
    const todayItems = entries.filter((e) => e.st.dueToday || e.st.doneToday);
    const doneCount = todayItems.filter((e) => e.st.doneToday).length;
    const totalCount = todayItems.length;

    if (badgeEl) {
      if (totalCount > 0) {
        badgeEl.textContent = doneCount + ' / ' + totalCount + ' 種目達成';
        badgeEl.className = 'text-[10px] font-black px-2.5 py-1 rounded-full border '
          + (doneCount >= totalCount
            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-400'
            : 'bg-orange-500/15 border-orange-500/40 text-orange-400');
      } else {
        badgeEl.textContent = '今日は休息日';
        badgeEl.className = 'text-[10px] font-black px-2.5 py-1 rounded-full workout-subcard workout-muted';
      }
    }

    if (!todayItems.length) {
      listEl.innerHTML = ''
        + '<div class="workout-subcard rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">'
        + '  <div>'
        + '    <p class="text-xs sm:text-sm font-black">今日の予定メニューはありません</p>'
        + '    <p class="workout-muted text-[11px] font-medium mt-0.5">下の種目一覧からいつでも記録できます</p>'
        + '  </div>'
        + '  <button type="button" onclick="openWorkoutLogModal()" class="h-9 px-3.5 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 text-white text-xs font-black shrink-0 active:scale-95 transition">＋ 追加で記録</button>'
        + '</div>';
      return;
    }

    // 未完了を上、完了済みを下に並べる
    todayItems.sort((a, b) => Number(a.st.doneToday) - Number(b.st.doneToday));

    listEl.innerHTML = todayItems.map(({ ex, st }) => {
      const cat = getCategoryInfo(ex.category);
      const safeId = escapeWorkoutHtml(ex.id);
      const todaySetsSum = st.todayLogs.reduce((acc, l) => acc + l.sets, 0);
      const todaySummary = st.doneToday
        ? ('今日 ' + st.todayLogs[0].reps + st.todayLogs[0].unit + ' × ' + todaySetsSum + 'セット済')
        : '';

      return ''
        + '<div class="workout-subcard rounded-2xl p-3 flex items-center justify-between gap-2.5 ' + (st.doneToday ? 'opacity-80' : '') + '">'
        + '  <div class="min-w-0 flex-1 space-y-1">'
        + '    <div class="flex items-center gap-1.5 flex-wrap">'
        + '      <span class="text-[10px] font-black px-2 py-0.5 rounded-full border ' + cat.badge + '">' + cat.emoji + ' ' + escapeWorkoutHtml(cat.name) + '</span>'
        + '      <span class="text-[10px] font-bold workout-muted px-1.5 py-0.5 rounded-md border border-slate-500/25">' + escapeWorkoutHtml(formatFreqLabel(ex)) + '</span>'
        + (st.doneToday
          ? '<span class="text-[10px] font-black text-emerald-400">✓ ' + escapeWorkoutHtml(todaySummary) + '</span>'
          : '<span class="text-[10px] font-bold text-orange-400">' + escapeWorkoutHtml(st.statusLabel) + '</span>')
        + '    </div>'
        + '    <div class="flex items-baseline gap-2 flex-wrap">'
        + '      <span class="text-sm font-black truncate" data-no-i18n="1">' + escapeWorkoutHtml(ex.name) + '</span>'
        + '      <span class="text-xs font-bold workout-muted tabular-nums">' + escapeWorkoutHtml(formatTargetSpec(ex)) + '</span>'
        + '    </div>'
        + '  </div>'
        + '  <div class="flex items-center gap-1.5 shrink-0">'
        + '    <button type="button" onclick="openWorkoutLogModal(null, \'' + safeId + '\')" class="workout-card h-8 px-2.5 rounded-xl text-[11px] font-bold active:scale-95 transition">調整</button>'
        + '    <button type="button" onclick="quickLogWorkoutExercise(\'' + safeId + '\')" class="h-8 px-3 rounded-xl text-[11px] font-black active:scale-95 transition '
        + (st.doneToday
          ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-400'
          : 'bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-sm')
        + '">' + (st.doneToday ? '＋1回' : '✓ 記録') + '</button>'
        + '  </div>'
        + '</div>';
    }).join('');
  }

  function renderWorkoutExerciseList() {
    const countEl = document.getElementById('workout-exercise-count');
    if (countEl) countEl.textContent = workoutExercises.length ? (workoutExercises.length + '種目') : '0種目';

    const filterEl = document.getElementById('workout-category-filters');
    if (filterEl) {
      const usedCats = new Set(workoutExercises.map((e) => e.category));
      const filterNames = ['すべて', ...WORKOUT_CATEGORIES.map((c) => c.name).filter((n) => usedCats.has(n) || workoutCategoryFilter === n)];
      filterEl.innerHTML = filterNames.map((name) => {
        const active = workoutCategoryFilter === name;
        const safeName = escapeWorkoutHtml(name);
        return '<button type="button" onclick="setWorkoutCategoryFilter(\'' + safeName + '\')" class="px-2.5 py-1 rounded-full text-[11px] font-extrabold border whitespace-nowrap transition active:scale-95 '
          + (active
            ? 'bg-orange-500 text-white border-orange-500 shadow-sm'
            : 'workout-subcard workout-muted')
          + '">' + safeName + '</button>';
      }).join('');
    }

    const listEl = document.getElementById('workout-exercise-list');
    if (!listEl) return;

    const filtered = workoutCategoryFilter === 'すべて'
      ? workoutExercises
      : workoutExercises.filter((e) => e.category === workoutCategoryFilter);

    if (!filtered.length) {
      listEl.innerHTML = '<div class="workout-subcard rounded-2xl p-4 text-center workout-muted text-xs font-bold">'
        + (workoutExercises.length ? 'この部位の登録種目はありません' : '「＋ 種目」からトレーニングメニューを登録できます')
        + '</div>';
      return;
    }

    const todayStr = getWorkoutDateStr(0);
    listEl.innerHTML = filtered.map((ex) => {
      const cat = getCategoryInfo(ex.category);
      const st = getExerciseStatus(ex, todayStr);
      const safeId = escapeWorkoutHtml(ex.id);
      const statusBadgeClass = st.statusTone === 'done'
        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
        : st.statusTone === 'due'
          ? 'bg-orange-500/15 text-orange-400 border-orange-500/40'
          : 'workout-card workout-muted';

      return ''
        + '<div class="workout-subcard rounded-2xl p-3.5 space-y-2.5">'
        + '  <div class="flex items-start justify-between gap-2">'
        + '    <div class="min-w-0 space-y-1">'
        + '      <div class="flex items-center gap-1.5 flex-wrap">'
        + '        <span class="text-[10px] font-black px-2 py-0.5 rounded-full border ' + cat.badge + '">' + cat.emoji + ' ' + escapeWorkoutHtml(cat.name) + '</span>'
        + '        <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full border ' + statusBadgeClass + '">' + escapeWorkoutHtml(formatFreqLabel(ex) + ' · ' + st.statusLabel) + '</span>'
        + '      </div>'
        + '      <div class="text-sm sm:text-base font-black truncate" data-no-i18n="1">' + escapeWorkoutHtml(ex.name) + '</div>'
        + '    </div>'
        + '    <button type="button" onclick="openWorkoutExerciseModal(\'' + safeId + '\')" class="workout-card h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0 active:scale-95 transition">編集</button>'
        + '  </div>'
        + '  <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-500/15 flex-wrap">'
        + '    <div class="text-xs font-extrabold tabular-nums">'
        + '      <span>目標: ' + escapeWorkoutHtml(formatTargetSpec(ex)) + '</span>'
        + (ex.memo ? '<span class="workout-muted font-medium ml-2 text-[11px]" data-no-i18n="1">· ' + escapeWorkoutHtml(ex.memo) + '</span>' : '')
        + '    </div>'
        + '    <div class="flex items-center gap-1.5 shrink-0">'
        + '      <button type="button" onclick="openWorkoutLogModal(null, \'' + safeId + '\')" class="workout-card h-8 px-2.5 rounded-xl text-[11px] font-bold active:scale-95 transition">回数変更</button>'
        + '      <button type="button" onclick="quickLogWorkoutExercise(\'' + safeId + '\')" class="h-8 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 text-white text-[11px] font-black shadow-sm active:scale-95 transition">✓ 記録</button>'
        + '    </div>'
        + '  </div>'
        + '</div>';
    }).join('');
  }

  // ==========================================
  // 統計・グラフ
  // ==========================================
  function syncWorkoutChartControls() {
    const btnReps = document.getElementById('workout-chart-mode-reps');
    const btnSets = document.getElementById('workout-chart-mode-sets');
    const titleEl = document.getElementById('workout-chart-title');
    const subEl = document.getElementById('workout-chart-subtitle');

    if (btnReps) {
      btnReps.classList.toggle('is-active', workoutChartMode === 'reps');
      btnReps.setAttribute('aria-pressed', workoutChartMode === 'reps' ? 'true' : 'false');
    }
    if (btnSets) {
      btnSets.classList.toggle('is-active', workoutChartMode === 'sets');
      btnSets.setAttribute('aria-pressed', workoutChartMode === 'sets' ? 'true' : 'false');
    }
    if (titleEl) {
      titleEl.textContent = workoutChartMode === 'sets' ? 'セット数グラフ' : 'トレーニング量グラフ';
    }
    if (subEl) {
      subEl.textContent = workoutChartMode === 'sets'
        ? '日別の合計セット数'
        : '日別の合計回数（回系種目の回数×セット）';
    }
    [7, 14, 30].forEach((d) => {
      const btn = document.getElementById('workout-btn-period-' + d);
      if (btn) btn.classList.toggle('is-active', workoutChartPeriod === d);
    });
  }

  function buildWorkoutStats(periodDays) {
    const byDate = {};
    workoutLogs.forEach((l) => {
      if (!byDate[l.date]) byDate[l.date] = [];
      byDate[l.date].push(l);
    });

    const days = [];
    let activeDays = 0;
    let totalReps = 0;
    let totalSets = 0;
    let hasData = false;

    for (let i = periodDays - 1; i >= 0; i--) {
      const ds = getWorkoutDateStr(-i);
      const logs = byDate[ds] || [];
      let dayReps = 0;
      let daySets = 0;
      logs.forEach((l) => {
        daySets += l.sets;
        if (l.unit === '回') {
          dayReps += l.reps * l.sets;
        } else {
          // 秒・分・m もチャート可視化のためフォールバック値とは別にセット数を保持
          dayReps += l.reps * l.sets;
        }
      });
      const dayPureReps = logs.reduce((acc, l) => acc + (l.unit === '回' ? l.reps * l.sets : 0), 0);
      if (logs.length > 0) {
        hasData = true;
        activeDays += 1;
      }
      totalReps += dayPureReps;
      totalSets += daySets;
      days.push({
        date: ds,
        logs,
        repsForChart: dayPureReps > 0 ? dayPureReps : dayReps,
        pureReps: dayPureReps,
        sets: daySets
      });
    }

    // 連続継続日数（今日または昨日から遡る）
    let streak = 0;
    const today = getWorkoutDateStr(0);
    const yesterday = getWorkoutDateStr(-1);
    let cursorOffset = (byDate[today] && byDate[today].length) ? 0 : ((byDate[yesterday] && byDate[yesterday].length) ? -1 : null);
    if (cursorOffset !== null) {
      while (true) {
        const ds = getWorkoutDateStr(cursorOffset);
        if (byDate[ds] && byDate[ds].length) {
          streak += 1;
          cursorOffset -= 1;
        } else {
          break;
        }
      }
    }

    return { days, activeDays, totalReps, totalSets, streak, hasData };
  }

  function getWorkoutChartPalette() {
    const isLight = document.documentElement.dataset.themeTone === 'light';
    return {
      gridColor: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.14)',
      tickColor: isLight ? '#475569' : '#94a3b8',
      tooltipBg: isLight ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.96)',
      tooltipText: '#f8fafc',
      repsBg: isLight ? 'rgba(249, 115, 22, 0.8)' : 'rgba(251, 146, 60, 0.78)',
      repsBorder: isLight ? '#ea580c' : '#fb923c',
      setsBg: isLight ? 'rgba(16, 185, 129, 0.78)' : 'rgba(52, 211, 153, 0.72)',
      setsBorder: isLight ? '#059669' : '#34d399'
    };
  }

  function renderWorkoutChart() {
    syncWorkoutChartControls();
    const stats = buildWorkoutStats(workoutChartPeriod);

    const elDays = document.getElementById('workout-stat-days');
    const elReps = document.getElementById('workout-stat-reps');
    const elSets = document.getElementById('workout-stat-sets');
    const elStreak = document.getElementById('workout-stat-streak');
    if (elDays) elDays.textContent = stats.activeDays + '日';
    if (elReps) elReps.textContent = stats.totalReps.toLocaleString() + '回';
    if (elSets) elSets.textContent = stats.totalSets.toLocaleString() + 'セット';
    if (elStreak) elStreak.textContent = stats.streak + '日';

    const emptyEl = document.getElementById('workout-chart-empty');
    if (emptyEl) emptyEl.classList.toggle('hidden', stats.hasData);

    const canvas = document.getElementById('workoutMainChart');
    if (!canvas) return;

    if (typeof Chart === 'undefined') {
      if (typeof window.__ensureExternalScript === 'function') {
        window.__ensureExternalScript('https://cdn.jsdelivr.net/npm/chart.js', () => typeof Chart !== 'undefined')
          .then((ok) => { if (ok) renderWorkoutChart(); });
      }
      return;
    }

    if (workoutChartInstance) {
      workoutChartInstance.destroy();
      workoutChartInstance = null;
    }
    if (typeof Chart.getChart === 'function') {
      const existing = Chart.getChart(canvas);
      if (existing) existing.destroy();
    }

    const palette = getWorkoutChartPalette();
    const isSets = workoutChartMode === 'sets';
    const labels = stats.days.map((d) => {
      const parts = d.date.split('-');
      return parseInt(parts[1], 10) + '/' + parseInt(parts[2], 10);
    });
    const values = stats.days.map((d) => (isSets ? d.sets : d.pureReps));

    const ctx = canvas.getContext('2d');
    workoutChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: isSets ? 'セット数' : '合計回数',
          data: values,
          backgroundColor: isSets ? palette.setsBg : palette.repsBg,
          borderColor: isSets ? palette.setsBorder : palette.repsBorder,
          borderWidth: 1.5,
          borderRadius: 6,
          maxBarThickness: 28
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: palette.tooltipBg,
            titleColor: palette.tooltipText,
            bodyColor: palette.tooltipText,
            padding: 10,
            cornerRadius: 10,
            displayColors: false,
            callbacks: {
              title: (items) => {
                const idx = items && items[0] ? items[0].dataIndex : 0;
                const d = stats.days[idx];
                return d ? formatWorkoutFullDateLabel(d.date) : '';
              },
              label: (c) => {
                const d = stats.days[c.dataIndex];
                if (!d || !d.logs.length) return '記録なし';
                const lines = ['合計: ' + d.sets + 'セット' + (d.pureReps ? (' / ' + d.pureReps + '回') : '')];
                d.logs.slice(0, 6).forEach((l) => {
                  lines.push('・' + l.exerciseName + ': ' + l.reps + l.unit + '×' + l.sets + (l.weight ? (' (' + l.weight + 'kg)') : ''));
                });
                return lines;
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
              autoSkip: workoutChartPeriod > 14
            }
          },
          y: {
            beginAtZero: true,
            suggestedMax: isSets ? 10 : 50,
            grid: { color: palette.gridColor },
            ticks: {
              color: palette.tickColor,
              font: { size: 10, weight: 'bold' },
              precision: 0
            }
          }
        }
      }
    });
  }

  function renderWorkoutHistory() {
    const countEl = document.getElementById('workout-history-count');
    if (countEl) countEl.textContent = workoutLogs.length ? ('全' + workoutLogs.length + '件') : '0件';

    const listEl = document.getElementById('workout-history-list');
    if (!listEl) return;

    if (!workoutLogs.length) {
      listEl.innerHTML = '<div class="workout-card rounded-2xl p-5 text-center workout-muted text-xs font-bold">まだトレーニング履歴がありません</div>';
      return;
    }

    const slice = workoutLogs.slice(0, 80);
    const groups = [];
    let currentGroup = null;
    slice.forEach((log) => {
      if (!currentGroup || currentGroup.date !== log.date) {
        currentGroup = { date: log.date, items: [] };
        groups.push(currentGroup);
      }
      currentGroup.items.push(log);
    });

    listEl.innerHTML = groups.map((g) => {
      const rows = g.items.map((log) => {
        const cat = getCategoryInfo(log.category);
        const safeId = escapeWorkoutHtml(log.id);
        const totalTxt = (log.unit === '回' && log.sets > 1) ? ('（計' + (log.reps * log.sets) + '回）') : '';
        return ''
          + '<button type="button" onclick="openWorkoutLogModal(\'' + safeId + '\')" class="workout-card w-full rounded-2xl p-3 text-left flex items-center justify-between gap-3 active:scale-[0.99] transition">'
          + '  <div class="min-w-0 space-y-1">'
          + '    <div class="flex items-center gap-1.5 flex-wrap">'
          + '      <span class="workout-muted text-[10px] font-mono font-bold">' + escapeWorkoutHtml(log.time || '') + '</span>'
          + '      <span class="text-[10px] font-black px-2 py-0.5 rounded-full border ' + cat.badge + '">' + cat.emoji + ' ' + escapeWorkoutHtml(cat.name) + '</span>'
          + (log.weight ? '<span class="text-[10px] font-bold workout-muted">' + escapeWorkoutHtml(String(log.weight)) + 'kg</span>' : '')
          + '    </div>'
          + '    <div class="text-xs sm:text-sm font-black truncate">' + escapeWorkoutHtml(log.exerciseName) + '</div>'
          + (log.memo ? '<div class="workout-muted text-[11px] truncate">' + escapeWorkoutHtml(log.memo) + '</div>' : '')
          + '  </div>'
          + '  <div class="text-right shrink-0">'
          + '    <div class="text-xs sm:text-sm font-black tabular-nums">' + escapeWorkoutHtml(log.reps + log.unit + ' × ' + log.sets + 'セット') + '</div>'
          + (totalTxt ? '<div class="workout-muted text-[10px] font-bold tabular-nums">' + escapeWorkoutHtml(totalTxt) + '</div>' : '')
          + '  </div>'
          + '</button>';
      }).join('');

      return ''
        + '<div class="space-y-1.5">'
        + '  <div class="px-1 text-[11px] font-black workout-muted">' + escapeWorkoutHtml(formatWorkoutDateLabel(g.date)) + '</div>'
        + '  <div class="space-y-2">' + rows + '</div>'
        + '</div>';
    }).join('');
  }

  function renderWorkoutAll() {
    renderWorkoutTodaySection();
    renderWorkoutExerciseList();
    renderWorkoutChart();
    renderWorkoutHistory();
  }

  // ==========================================
  // ユーザーアクション
  // ==========================================
  function initWorkoutTab() {
    if (!workoutLoaded) loadWorkoutFromLocal();
    if (!workoutTabInitialized) {
      workoutTabInitialized = true;
      renderWorkoutAll();
    }
    syncWorkoutData({ render: true });
  }

  function setWorkoutCategoryFilter(catName) {
    workoutCategoryFilter = catName || 'すべて';
    renderWorkoutExerciseList();
  }

  function setWorkoutChartMode(mode) {
    workoutChartMode = mode === 'sets' ? 'sets' : 'reps';
    try { localStorage.setItem(WORKOUT_CHART_MODE_KEY, workoutChartMode); } catch (_) { }
    renderWorkoutChart();
  }

  function setWorkoutChartPeriod(days) {
    const p = parseInt(days, 10);
    workoutChartPeriod = (p === 14 || p === 30) ? p : 7;
    try { localStorage.setItem(WORKOUT_CHART_PERIOD_KEY, String(workoutChartPeriod)); } catch (_) { }
    renderWorkoutChart();
  }

  function quickLogWorkoutExercise(exerciseId) {
    const ex = workoutExercises.find((e) => e.id === exerciseId);
    if (!ex) return;
    const log = normalizeWorkoutLog({
      id: genWorkoutId('wlog'),
      exerciseId: ex.id,
      exerciseName: ex.name,
      category: ex.category,
      date: getWorkoutDateStr(0),
      time: getWorkoutNowTimeStr(),
      reps: ex.targetReps,
      unit: ex.unit,
      sets: ex.targetSets,
      weight: ex.weight,
      memo: '',
      createdAt: new Date().toISOString()
    });
    if (!log) return;
    workoutLogs.unshift(log);
    workoutLogs = sortWorkoutLogsDesc(workoutLogs).slice(0, 1000);
    saveWorkoutToLocal();
    renderWorkoutAll();
    notifyWorkoutToast(ex.name + ' (' + ex.targetReps + ex.unit + '×' + ex.targetSets + ') を記録しました');
  }

  function addStarterWorkoutPack() {
    const starterIndices = [0, 1, 2]; // 腕立て伏せ、スクワット、腹筋クランチ
    const existingNames = new Set(workoutExercises.map((e) => e.name));
    let added = 0;
    starterIndices.forEach((idx) => {
      const p = WORKOUT_PRESETS[idx];
      if (!p || existingNames.has(p.name)) return;
      const ex = normalizeWorkoutExercise(p);
      if (ex) {
        workoutExercises.push(ex);
        existingNames.add(ex.name);
        added += 1;
      }
    });
    if (!added) return;
    saveWorkoutToLocal();
    renderWorkoutAll();
    notifyWorkoutToast('定番' + added + '種目を追加しました');
  }

  // ==========================================
  // 種目登録・編集モーダル
  // ==========================================
  function renderWorkoutModalCategoryChips() {
    const box = document.getElementById('workout-ex-category-chips');
    if (!box) return;
    box.innerHTML = WORKOUT_CATEGORIES.map((c) => {
      const selected = workoutModalCategory === c.name;
      const safeName = escapeWorkoutHtml(c.name);
      return '<button type="button" onclick="selectWorkoutExerciseCategory(\'' + safeName + '\')" class="workout-chip px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition active:scale-95 '
        + (selected ? 'is-selected' : 'workout-subcard workout-muted')
        + '">' + c.emoji + ' ' + safeName + '</button>';
    }).join('');
  }

  function selectWorkoutExerciseCategory(catName) {
    workoutModalCategory = normalizeWorkoutCategory(catName);
    renderWorkoutModalCategoryChips();
  }

  function renderWorkoutWeekdayButtons() {
    document.querySelectorAll('#workout-freq-weekdays-box [data-workout-dow]').forEach((btn) => {
      const dow = parseInt(btn.getAttribute('data-workout-dow') || '-1', 10);
      const selected = workoutModalWeekdays.includes(dow);
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
  }

  function setWorkoutFreqType(type) {
    workoutModalFreqType = ['daily', 'weekdays', 'weekly', 'interval', 'free'].includes(type) ? type : 'weekdays';
    document.querySelectorAll('#modal-workout-exercise [data-workout-freq]').forEach((btn) => {
      const val = btn.getAttribute('data-workout-freq');
      const active = val === workoutModalFreqType;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const wkBox = document.getElementById('workout-freq-weekdays-box');
    const wlyBox = document.getElementById('workout-freq-weekly-box');
    const intBox = document.getElementById('workout-freq-interval-box');
    if (wkBox) wkBox.classList.toggle('hidden', workoutModalFreqType !== 'weekdays');
    if (wlyBox) wlyBox.classList.toggle('hidden', workoutModalFreqType !== 'weekly');
    if (intBox) intBox.classList.toggle('hidden', workoutModalFreqType !== 'interval');
    if (workoutModalFreqType === 'weekdays') renderWorkoutWeekdayButtons();
  }

  function toggleWorkoutWeekday(dayNum) {
    const dow = parseInt(dayNum, 10);
    if (!Number.isFinite(dow) || dow < 0 || dow > 6) return;
    if (workoutModalWeekdays.includes(dow)) {
      if (workoutModalWeekdays.length <= 1) return; // 最低1日は残す
      workoutModalWeekdays = workoutModalWeekdays.filter((d) => d !== dow);
    } else {
      workoutModalWeekdays = WORKOUT_WEEKDAYS_ORDER.filter((d) => d === dow || workoutModalWeekdays.includes(d));
    }
    renderWorkoutWeekdayButtons();
  }

  function adjustWorkoutNumberField(inputId, delta, minVal, maxVal) {
    const el = document.getElementById(inputId);
    if (!el) return;
    const cur = parseInt(el.value || String(minVal), 10) || minVal;
    const next = Math.max(minVal, Math.min(maxVal, cur + delta));
    el.value = String(next);
  }

  function applyWorkoutExercisePreset(presetIndex) {
    const p = WORKOUT_PRESETS[parseInt(presetIndex, 10)];
    if (!p) return;
    const nameEl = document.getElementById('workout-ex-name');
    const repsEl = document.getElementById('workout-ex-reps');
    const unitEl = document.getElementById('workout-ex-unit');
    const setsEl = document.getElementById('workout-ex-sets');
    const weightEl = document.getElementById('workout-ex-weight');
    const weeklyEl = document.getElementById('workout-ex-weekly-target');
    const intervalEl = document.getElementById('workout-ex-interval-days');

    if (nameEl) nameEl.value = p.name;
    if (repsEl) repsEl.value = String(p.targetReps || 15);
    if (unitEl) unitEl.value = p.unit || '回';
    if (setsEl) setsEl.value = String(p.targetSets || 3);
    if (weightEl) weightEl.value = p.weight ? String(p.weight) : '';
    if (weeklyEl) weeklyEl.value = String(p.weeklyTarget || 3);
    if (intervalEl) intervalEl.value = String(p.intervalDays || 2);

    workoutModalCategory = normalizeWorkoutCategory(p.category);
    renderWorkoutModalCategoryChips();
    workoutModalWeekdays = normalizeWeekdaysArray(p.weekdays || [1, 3, 5]);
    setWorkoutFreqType(p.freqType || 'weekdays');
  }

  function openWorkoutExerciseModal(exerciseId) {
    const modal = document.getElementById('modal-workout-exercise');
    if (!modal) return;
    const titleEl = document.getElementById('workout-ex-modal-title');
    const idEl = document.getElementById('workout-ex-id');
    const presetBox = document.getElementById('workout-ex-preset-box');
    const presetList = document.getElementById('workout-ex-preset-list');
    const nameEl = document.getElementById('workout-ex-name');
    const weeklyEl = document.getElementById('workout-ex-weekly-target');
    const intervalEl = document.getElementById('workout-ex-interval-days');
    const repsEl = document.getElementById('workout-ex-reps');
    const unitEl = document.getElementById('workout-ex-unit');
    const setsEl = document.getElementById('workout-ex-sets');
    const weightEl = document.getElementById('workout-ex-weight');
    const memoEl = document.getElementById('workout-ex-memo');
    const delBtn = document.getElementById('workout-ex-delete-btn');
    const errEl = document.getElementById('workout-ex-error');

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    if (presetList) {
      presetList.innerHTML = WORKOUT_PRESETS.map((p, idx) =>
        '<button type="button" onclick="applyWorkoutExercisePreset(' + idx + ')" class="workout-subcard px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap active:scale-95 transition">'
        + escapeWorkoutHtml(p.name)
        + '</button>'
      ).join('');
    }

    const existing = exerciseId ? workoutExercises.find((e) => e.id === exerciseId) : null;
    if (existing) {
      if (titleEl) titleEl.textContent = '種目を編集';
      if (idEl) idEl.value = existing.id;
      if (presetBox) presetBox.classList.add('hidden');
      if (nameEl) nameEl.value = existing.name;
      workoutModalCategory = existing.category;
      workoutModalWeekdays = normalizeWeekdaysArray(existing.weekdays);
      if (weeklyEl) weeklyEl.value = String(existing.weeklyTarget || 3);
      if (intervalEl) intervalEl.value = String(existing.intervalDays || 2);
      if (repsEl) repsEl.value = String(existing.targetReps);
      if (unitEl) unitEl.value = existing.unit;
      if (setsEl) setsEl.value = String(existing.targetSets);
      if (weightEl) weightEl.value = existing.weight ? String(existing.weight) : '';
      if (memoEl) memoEl.value = existing.memo || '';
      if (delBtn) delBtn.classList.remove('hidden');
      setWorkoutFreqType(existing.freqType);
    } else {
      if (titleEl) titleEl.textContent = '種目を登録';
      if (idEl) idEl.value = '';
      if (presetBox) presetBox.classList.remove('hidden');
      if (nameEl) nameEl.value = '';
      workoutModalCategory = '胸';
      workoutModalWeekdays = [1, 3, 5];
      if (weeklyEl) weeklyEl.value = '3';
      if (intervalEl) intervalEl.value = '2';
      if (repsEl) repsEl.value = '15';
      if (unitEl) unitEl.value = '回';
      if (setsEl) setsEl.value = '3';
      if (weightEl) weightEl.value = '';
      if (memoEl) memoEl.value = '';
      if (delBtn) delBtn.classList.add('hidden');
      setWorkoutFreqType('weekdays');
    }

    renderWorkoutModalCategoryChips();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeWorkoutExerciseModal() {
    const modal = document.getElementById('modal-workout-exercise');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function saveWorkoutExerciseForm() {
    const id = String((document.getElementById('workout-ex-id') || {}).value || '').trim();
    const name = String((document.getElementById('workout-ex-name') || {}).value || '').trim();
    const weeklyTarget = parseInt((document.getElementById('workout-ex-weekly-target') || {}).value || '3', 10);
    const intervalDays = parseInt((document.getElementById('workout-ex-interval-days') || {}).value || '2', 10);
    const targetReps = parseInt((document.getElementById('workout-ex-reps') || {}).value || '0', 10);
    const unit = String((document.getElementById('workout-ex-unit') || {}).value || '回');
    const targetSets = parseInt((document.getElementById('workout-ex-sets') || {}).value || '0', 10);
    const weight = (document.getElementById('workout-ex-weight') || {}).value;
    const memo = String((document.getElementById('workout-ex-memo') || {}).value || '').trim();
    const errEl = document.getElementById('workout-ex-error');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    if (!name) {
      showErr('種目名を入力してください');
      return;
    }
    if (!Number.isFinite(targetReps) || targetReps < 1) {
      showErr('目標回数・時間は1以上を入力してください');
      return;
    }
    if (!Number.isFinite(targetSets) || targetSets < 1) {
      showErr('目標セット数は1以上を入力してください');
      return;
    }
    if (workoutModalFreqType === 'weekdays' && !workoutModalWeekdays.length) {
      showErr('曜日を1つ以上選択してください');
      return;
    }

    const existingIdx = id ? workoutExercises.findIndex((e) => e.id === id) : -1;
    const nowIso = new Date().toISOString();
    const normalized = normalizeWorkoutExercise({
      id: existingIdx >= 0 ? workoutExercises[existingIdx].id : genWorkoutId('wex'),
      name,
      category: workoutModalCategory,
      freqType: workoutModalFreqType,
      weekdays: workoutModalWeekdays,
      weeklyTarget,
      intervalDays,
      targetReps,
      unit,
      targetSets,
      weight,
      memo,
      createdAt: existingIdx >= 0 ? workoutExercises[existingIdx].createdAt : nowIso,
      updatedAt: nowIso
    });
    if (!normalized) return;

    if (existingIdx >= 0) {
      workoutExercises[existingIdx] = normalized;
    } else {
      workoutExercises.push(normalized);
    }

    saveWorkoutToLocal();
    closeWorkoutExerciseModal();
    renderWorkoutAll();
    notifyWorkoutToast(existingIdx >= 0 ? ('「' + normalized.name + '」を更新しました') : ('「' + normalized.name + '」を登録しました'));
  }

  function deleteWorkoutExerciseFromModal() {
    const id = String((document.getElementById('workout-ex-id') || {}).value || '').trim();
    if (!id) return;
    const target = workoutExercises.find((e) => e.id === id);
    if (!target) return;
    if (!confirm('「' + target.name + '」を種目リストから削除しますか？（過去の記録履歴は残ります）')) return;
    workoutExercises = workoutExercises.filter((e) => e.id !== id);
    saveWorkoutToLocal();
    closeWorkoutExerciseModal();
    renderWorkoutAll();
    notifyWorkoutToast('「' + target.name + '」を削除しました');
  }

  // ==========================================
  // トレーニング記録モーダル
  // ==========================================
  function updateWorkoutLogPreview() {
    const reps = Math.max(0, parseInt((document.getElementById('workout-log-reps') || {}).value || '0', 10) || 0);
    const unit = String((document.getElementById('workout-log-unit') || {}).value || '回');
    const sets = Math.max(0, parseInt((document.getElementById('workout-log-sets') || {}).value || '0', 10) || 0);
    const previewEl = document.getElementById('workout-log-total-preview');
    if (!previewEl) return;
    if (reps <= 0 || sets <= 0) {
      previewEl.textContent = '--';
      return;
    }
    const total = reps * sets;
    previewEl.textContent = reps + unit + ' × ' + sets + 'セット（合計 ' + total + unit + '）';
  }

  function adjustWorkoutLogField(field, delta) {
    const id = field === 'sets' ? 'workout-log-sets' : 'workout-log-reps';
    const maxVal = field === 'sets' ? 99 : 9999;
    adjustWorkoutNumberField(id, delta, 1, maxVal);
    updateWorkoutLogPreview();
  }

  function onWorkoutLogExerciseChange(isInitialPopulate) {
    const sel = document.getElementById('workout-log-exercise-select');
    const customBox = document.getElementById('workout-log-custom-fields');
    if (!sel || !customBox) return;
    const exId = sel.value;
    const isCustom = !exId || exId === '__custom__';
    customBox.classList.toggle('hidden', !isCustom);

    if (!isCustom && !isInitialPopulate) {
      const ex = workoutExercises.find((e) => e.id === exId);
      if (ex) {
        const repsEl = document.getElementById('workout-log-reps');
        const unitEl = document.getElementById('workout-log-unit');
        const setsEl = document.getElementById('workout-log-sets');
        const weightEl = document.getElementById('workout-log-weight');
        if (repsEl) repsEl.value = String(ex.targetReps);
        if (unitEl) unitEl.value = ex.unit;
        if (setsEl) setsEl.value = String(ex.targetSets);
        if (weightEl) weightEl.value = ex.weight ? String(ex.weight) : '';
      }
    }
    updateWorkoutLogPreview();
  }

  function openWorkoutLogModal(logId, presetExerciseId) {
    const modal = document.getElementById('modal-workout-log');
    if (!modal) return;

    const titleEl = document.getElementById('workout-log-modal-title');
    const idEl = document.getElementById('workout-log-id');
    const selEl = document.getElementById('workout-log-exercise-select');
    const customNameEl = document.getElementById('workout-log-custom-name');
    const customCatEl = document.getElementById('workout-log-custom-category');
    const dateEl = document.getElementById('workout-log-date');
    const timeEl = document.getElementById('workout-log-time');
    const repsEl = document.getElementById('workout-log-reps');
    const unitEl = document.getElementById('workout-log-unit');
    const setsEl = document.getElementById('workout-log-sets');
    const weightEl = document.getElementById('workout-log-weight');
    const memoEl = document.getElementById('workout-log-memo');
    const delBtn = document.getElementById('workout-log-delete-btn');
    const errEl = document.getElementById('workout-log-error');

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    if (selEl) {
      const opts = workoutExercises.map((e) =>
        '<option value="' + escapeWorkoutHtml(e.id) + '">' + escapeWorkoutHtml(e.name + ' (' + e.category + ')') + '</option>'
      );
      opts.push('<option value="__custom__">自由入力（登録外メニュー）</option>');
      selEl.innerHTML = opts.join('');
    }
    if (customCatEl) {
      customCatEl.innerHTML = WORKOUT_CATEGORIES.map((c) =>
        '<option value="' + escapeWorkoutHtml(c.name) + '">' + escapeWorkoutHtml(c.emoji + ' ' + c.name) + '</option>'
      ).join('');
    }

    const existing = logId ? workoutLogs.find((l) => l.id === logId) : null;
    if (existing) {
      if (titleEl) titleEl.textContent = 'トレーニング記録を編集';
      if (idEl) idEl.value = existing.id;
      const hasLinked = existing.exerciseId && workoutExercises.some((e) => e.id === existing.exerciseId);
      if (selEl) selEl.value = hasLinked ? existing.exerciseId : '__custom__';
      if (customNameEl) customNameEl.value = hasLinked ? '' : existing.exerciseName;
      if (customCatEl) customCatEl.value = existing.category;
      if (dateEl) dateEl.value = existing.date;
      if (timeEl) timeEl.value = existing.time || '12:00';
      if (repsEl) repsEl.value = String(existing.reps);
      if (unitEl) unitEl.value = existing.unit;
      if (setsEl) setsEl.value = String(existing.sets);
      if (weightEl) weightEl.value = existing.weight ? String(existing.weight) : '';
      if (memoEl) memoEl.value = existing.memo || '';
      if (delBtn) delBtn.classList.remove('hidden');
      onWorkoutLogExerciseChange(true);
    } else {
      if (titleEl) titleEl.textContent = 'トレーニングを記録';
      if (idEl) idEl.value = '';
      const targetEx = presetExerciseId
        ? workoutExercises.find((e) => e.id === presetExerciseId)
        : (workoutExercises[0] || null);
      if (selEl) selEl.value = targetEx ? targetEx.id : '__custom__';
      if (customNameEl) customNameEl.value = '';
      if (customCatEl) customCatEl.value = '胸';
      if (dateEl) dateEl.value = getWorkoutDateStr(0);
      if (timeEl) timeEl.value = getWorkoutNowTimeStr();
      if (repsEl) repsEl.value = targetEx ? String(targetEx.targetReps) : '15';
      if (unitEl) unitEl.value = targetEx ? targetEx.unit : '回';
      if (setsEl) setsEl.value = targetEx ? String(targetEx.targetSets) : '3';
      if (weightEl) weightEl.value = (targetEx && targetEx.weight) ? String(targetEx.weight) : '';
      if (memoEl) memoEl.value = '';
      if (delBtn) delBtn.classList.add('hidden');
      onWorkoutLogExerciseChange(true);
    }

    updateWorkoutLogPreview();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeWorkoutLogModal() {
    const modal = document.getElementById('modal-workout-log');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function saveWorkoutLogForm() {
    const id = String((document.getElementById('workout-log-id') || {}).value || '').trim();
    const selVal = String((document.getElementById('workout-log-exercise-select') || {}).value || '__custom__');
    const customName = String((document.getElementById('workout-log-custom-name') || {}).value || '').trim();
    const customCat = String((document.getElementById('workout-log-custom-category') || {}).value || 'その他');
    const date = String((document.getElementById('workout-log-date') || {}).value || '').trim();
    const time = String((document.getElementById('workout-log-time') || {}).value || '').trim();
    const reps = parseInt((document.getElementById('workout-log-reps') || {}).value || '0', 10);
    const unit = String((document.getElementById('workout-log-unit') || {}).value || '回');
    const sets = parseInt((document.getElementById('workout-log-sets') || {}).value || '0', 10);
    const weight = (document.getElementById('workout-log-weight') || {}).value;
    const memo = String((document.getElementById('workout-log-memo') || {}).value || '').trim();
    const errEl = document.getElementById('workout-log-error');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    const linkedEx = selVal !== '__custom__' ? workoutExercises.find((e) => e.id === selVal) : null;
    const exerciseName = linkedEx ? linkedEx.name : customName;
    const category = linkedEx ? linkedEx.category : customCat;

    if (!exerciseName) {
      showErr('種目名を入力してください');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      showErr('日付を入力してください');
      return;
    }
    if (!Number.isFinite(reps) || reps < 1) {
      showErr('回数・時間は1以上を入力してください');
      return;
    }
    if (!Number.isFinite(sets) || sets < 1) {
      showErr('セット数は1以上を入力してください');
      return;
    }

    const existingIdx = id ? workoutLogs.findIndex((l) => l.id === id) : -1;
    const log = normalizeWorkoutLog({
      id: existingIdx >= 0 ? workoutLogs[existingIdx].id : genWorkoutId('wlog'),
      exerciseId: linkedEx ? linkedEx.id : '',
      exerciseName,
      category,
      date,
      time: time || getWorkoutNowTimeStr(),
      reps,
      unit,
      sets,
      weight,
      memo,
      createdAt: existingIdx >= 0 ? workoutLogs[existingIdx].createdAt : new Date().toISOString()
    });
    if (!log) return;

    if (existingIdx >= 0) {
      workoutLogs[existingIdx] = log;
    } else {
      workoutLogs.unshift(log);
    }
    workoutLogs = sortWorkoutLogsDesc(workoutLogs).slice(0, 1000);

    saveWorkoutToLocal();
    closeWorkoutLogModal();
    renderWorkoutAll();
    notifyWorkoutToast(existingIdx >= 0 ? '記録を更新しました' : (log.exerciseName + ' を記録しました'));
  }

  function deleteWorkoutLogFromModal() {
    const id = String((document.getElementById('workout-log-id') || {}).value || '').trim();
    if (!id) return;
    if (!confirm('このトレーニング記録を削除しますか？')) return;
    workoutLogs = workoutLogs.filter((l) => l.id !== id);
    saveWorkoutToLocal();
    closeWorkoutLogModal();
    renderWorkoutAll();
    notifyWorkoutToast('記録を削除しました');
  }

  function closeWorkoutAllModals() {
    closeWorkoutExerciseModal();
    closeWorkoutLogModal();
  }

  // Expose public handlers on window
  window.initWorkoutTab = initWorkoutTab;
  window.syncWorkoutData = syncWorkoutData;
  window.renderWorkoutAll = renderWorkoutAll;
  window.renderWorkoutChart = renderWorkoutChart;
  window.setWorkoutCategoryFilter = setWorkoutCategoryFilter;
  window.setWorkoutChartMode = setWorkoutChartMode;
  window.setWorkoutChartPeriod = setWorkoutChartPeriod;
  window.quickLogWorkoutExercise = quickLogWorkoutExercise;
  window.addStarterWorkoutPack = addStarterWorkoutPack;
  window.openWorkoutExerciseModal = openWorkoutExerciseModal;
  window.closeWorkoutExerciseModal = closeWorkoutExerciseModal;
  window.selectWorkoutExerciseCategory = selectWorkoutExerciseCategory;
  window.setWorkoutFreqType = setWorkoutFreqType;
  window.toggleWorkoutWeekday = toggleWorkoutWeekday;
  window.adjustWorkoutNumberField = adjustWorkoutNumberField;
  window.applyWorkoutExercisePreset = applyWorkoutExercisePreset;
  window.saveWorkoutExerciseForm = saveWorkoutExerciseForm;
  window.deleteWorkoutExerciseFromModal = deleteWorkoutExerciseFromModal;
  window.openWorkoutLogModal = openWorkoutLogModal;
  window.closeWorkoutLogModal = closeWorkoutLogModal;
  window.onWorkoutLogExerciseChange = onWorkoutLogExerciseChange;
  window.adjustWorkoutLogField = adjustWorkoutLogField;
  window.updateWorkoutLogPreview = updateWorkoutLogPreview;
  window.saveWorkoutLogForm = saveWorkoutLogForm;
  window.deleteWorkoutLogFromModal = deleteWorkoutLogFromModal;
  window.closeWorkoutAllModals = closeWorkoutAllModals;
})();
