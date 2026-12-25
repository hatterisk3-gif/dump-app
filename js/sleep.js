// ==========================================
// 睡眠時間管理 (Sleep Tracker & Android Webhook)
// ==========================================
(function () {
  const SLEEP_CACHE_KEY = 'dump_sleep_cache_v1';
  const SLEEP_CHART_MODE_KEY = 'dump_sleep_chart_mode_v1';
  const SLEEP_CHART_PERIOD_KEY = 'dump_sleep_chart_period_v1';

  const DEFAULT_SLEEP_SETTINGS = {
    goalMinutes: 450,
    minAutoMinutes: 120,
    mergeGapMinutes: 30,
    startDelayMinutes: 0,
    activeSleepStart: null,
    activeSleepSource: null,
    lastScreenOffAt: null,
    lastEventAt: null,
    lastEventType: null,
    lastEventDetail: null,
    webhookToken: ''
  };

  let sleepState = {
    loaded: false,
    settings: { ...DEFAULT_SLEEP_SETTINGS },
    records: []
  };

  let sleepChartMode = 'duration';
  let sleepChartPeriod = 7;
  let sleepChartInstance = null;
  let sleepTimerInterval = null;
  let sleepSyncPromise = null;
  let sleepEditQuality = null;
  let nativeSleepStatus = null;

  function isDumpNativeAndroid() {
    return typeof navigator !== 'undefined' && String(navigator.userAgent || '').includes('DumpNative/');
  }

  function callDumpNativePrompt(cmd, value) {
    if (!isDumpNativeAndroid()) return null;
    try {
      const res = window.prompt(cmd, value == null ? '' : String(value));
      return res == null ? '' : String(res);
    } catch (_) {
      return null;
    }
  }

  function parseNativeStatusJson(raw) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function formatNativeLastSyncLabel(status) {
    if (!status) return '';
    const msg = String(status.lastSyncMessage || '').trim();
    const at = Number(status.lastSyncAt || 0);
    if (at > 0) {
      const clock = formatSleepMonthDayClock(new Date(at));
      return msg ? `${clock} / ${msg}` : clock;
    }
    return msg || 'まだ同期履歴がありません';
  }

  function pushSleepConfigToNative(settings) {
    if (!isDumpNativeAndroid() || !settings || typeof settings !== 'object') return null;
    const payload = {
      token: String(settings.webhookToken || '').trim(),
      endpoint: getSleepWorkerBaseUrl(),
      minAutoMinutes: settings.minAutoMinutes,
      mergeGapMinutes: settings.mergeGapMinutes,
      startDelayMinutes: settings.startDelayMinutes
    };
    const raw = callDumpNativePrompt('DUMP:sleepConfig', JSON.stringify(payload));
    const status = parseNativeStatusJson(raw);
    if (status) {
      nativeSleepStatus = status;
      renderNativeSleepControls(status);
    }
    return status;
  }

  function readNativeSleepStatus() {
    if (!isDumpNativeAndroid()) return null;
    const status = parseNativeStatusJson(callDumpNativePrompt('DUMP:sleepStatus', ''));
    if (status) nativeSleepStatus = status;
    return status || nativeSleepStatus;
  }

  function renderNativeSleepControls(status) {
    const controlsEl = document.getElementById('sleep-native-controls');
    const externalEl = document.getElementById('sleep-external-apk-guide');
    const isNative = isDumpNativeAndroid();
    if (controlsEl) controlsEl.classList.toggle('hidden', !isNative);
    if (externalEl) externalEl.classList.toggle('hidden', isNative);
    if (!isNative) return;

    const st = status || nativeSleepStatus || readNativeSleepStatus();
    if (!st) return;

    const permEl = document.getElementById('sleep-native-perm-status');
    const permBtn = document.getElementById('sleep-native-perm-btn');
    const autoToggle = document.getElementById('sleep-native-auto-sync-toggle');
    const lastSyncEl = document.getElementById('sleep-native-last-sync');

    if (permEl) {
      if (st.hasPermission) {
        permEl.textContent = '✓ 使用状況へのアクセスが許可されています';
        permEl.className = 'text-[11px] font-bold text-emerald-400';
      } else {
        permEl.textContent = '未許可です。下のボタンから「DUMP」を許可すると自動検出できます';
        permEl.className = 'text-[11px] font-bold text-amber-400';
      }
    }
    if (permBtn) {
      permBtn.classList.toggle('hidden', !!st.hasPermission);
    }
    if (autoToggle) {
      autoToggle.checked = st.autoSyncEnabled !== false;
    }
    if (lastSyncEl) {
      lastSyncEl.textContent = formatNativeLastSyncLabel(st);
    }
  }

  function openNativeUsageSettings() {
    if (!isDumpNativeAndroid()) return;
    callDumpNativePrompt('DUMP:sleepOpenPermission', '');
  }

  function toggleNativeSleepAutoSync(enabled) {
    if (!isDumpNativeAndroid()) return;
    const status = parseNativeStatusJson(callDumpNativePrompt('DUMP:sleepSetAutoSync', enabled ? '1' : '0'));
    if (status) {
      nativeSleepStatus = status;
      renderNativeSleepControls(status);
      updateSleepTimerDisplay();
    }
  }

  function syncNativeSleepNow() {
    if (!isDumpNativeAndroid()) return;
    const syncBtn = document.getElementById('sleep-native-sync-btn');
    const resEl = document.getElementById('sleep-native-sync-result');
    if (syncBtn) {
      syncBtn.disabled = true;
      syncBtn.textContent = '検出・送信中...';
    }
    if (resEl) {
      resEl.textContent = 'OS履歴から睡眠を検出して送信中...';
      resEl.className = 'text-[11px] font-bold sleep-muted';
      resEl.classList.remove('hidden');
    }
    callDumpNativePrompt('DUMP:sleepSyncNow', '');
  }

  function openNativeSleepSensorScreen() {
    if (!isDumpNativeAndroid()) return;
    callDumpNativePrompt('DUMP:sleepOpenNativeUI', '');
  }

  try {
    const savedMode = localStorage.getItem(SLEEP_CHART_MODE_KEY);
    if (savedMode === 'schedule' || savedMode === 'duration') sleepChartMode = savedMode;
    const savedPeriod = parseInt(localStorage.getItem(SLEEP_CHART_PERIOD_KEY) || '7', 10);
    if (savedPeriod === 7 || savedPeriod === 14 || savedPeriod === 30) sleepChartPeriod = savedPeriod;
  } catch (_) { }

  function escapeSleepHtml(str) {
    if (str == null) return '';
    if (typeof escapeHtmlText === 'function') return escapeHtmlText(str);
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function getSleepWorkerBaseUrl() {
    const base = (typeof R2_MEDIA_WORKER_URL === 'string' && R2_MEDIA_WORKER_URL)
      ? R2_MEDIA_WORKER_URL.replace(/\/+$/, '')
      : 'https://dump-media.hatterisk3.workers.dev';
    return base + '/sleep';
  }

  function buildSleepWebhookUrl(eventType) {
    const token = String((sleepState.settings && sleepState.settings.webhookToken) || '').trim();
    if (!token) return '';
    return getSleepWorkerBaseUrl()
      + '?token=' + encodeURIComponent(token)
      + '&event=' + encodeURIComponent(eventType);
  }

  function setSleepSyncStatus(text, tone = 'normal') {
    const el = document.getElementById('sleep-sync-status');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'text-[10px] font-bold mt-0.5 min-h-[14px] truncate '
      + (tone === 'error' ? 'text-rose-400' : tone === 'ok' ? 'text-emerald-400' : 'sleep-muted');
  }

  function readSleepCache() {
    try {
      const raw = localStorage.getItem(SLEEP_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function writeSleepCache() {
    try {
      localStorage.setItem(SLEEP_CACHE_KEY, JSON.stringify({
        settings: sleepState.settings,
        records: sleepState.records.slice(0, 400),
        cachedAt: Date.now()
      }));
    } catch (_) { }
  }

  function normalizeSleepSettings(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const parsedGoal = parseInt(s.goalMinutes, 10);
    const parsedMinAuto = parseInt(s.minAutoMinutes, 10);
    const parsedMergeGap = parseInt(s.mergeGapMinutes, 10);
    const parsedStartDelay = parseInt(s.startDelayMinutes, 10);
    return {
      goalMinutes: Math.max(180, Math.min(720, Number.isFinite(parsedGoal) ? parsedGoal : 450)),
      minAutoMinutes: Math.max(30, Math.min(480, Number.isFinite(parsedMinAuto) ? parsedMinAuto : 120)),
      mergeGapMinutes: Math.max(0, Math.min(120, Number.isFinite(parsedMergeGap) ? parsedMergeGap : 30)),
      startDelayMinutes: Math.max(0, Math.min(60, Number.isFinite(parsedStartDelay) ? parsedStartDelay : 0)),
      activeSleepStart: s.activeSleepStart || null,
      activeSleepSource: s.activeSleepSource || null,
      lastScreenOffAt: s.lastScreenOffAt || null,
      lastEventAt: s.lastEventAt || null,
      lastEventType: s.lastEventType || null,
      lastEventDetail: s.lastEventDetail || null,
      webhookToken: String(s.webhookToken || '')
    };
  }

  function normalizeSleepRecord(r) {
    if (!r || typeof r !== 'object' || !r.id) return null;
    const startMs = new Date(r.startAt).getTime();
    const endMs = new Date(r.endAt).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
    const awake = Math.max(0, parseInt(r.awakeMinutes, 10) || 0);
    const totalMin = Math.max(1, Math.round((endMs - startMs) / 60000));
    const duration = Math.max(1, parseInt(r.durationMinutes, 10) || Math.max(1, totalMin - awake));
    const wakeDate = String(r.wakeDate || toJstYmd(new Date(endMs)));
    return {
      id: String(r.id),
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      durationMinutes: duration,
      awakeMinutes: awake,
      wakeDate,
      source: String(r.source || 'manual'),
      quality: r.quality != null && r.quality !== '' ? Math.max(1, Math.min(5, parseInt(r.quality, 10))) : null,
      memo: String(r.memo || ''),
      createdAt: r.createdAt || null,
      updatedAt: r.updatedAt || null
    };
  }

  function applySleepPayload(res) {
    if (!res || typeof res !== 'object') return;
    if (res.settings) {
      sleepState.settings = normalizeSleepSettings(res.settings);
    }
    if (Array.isArray(res.records)) {
      sleepState.records = res.records
        .map(normalizeSleepRecord)
        .filter(Boolean)
        .sort((a, b) => new Date(b.endAt).getTime() - new Date(a.endAt).getTime());
    }
    sleepState.loaded = true;
    writeSleepCache();
    pushSleepConfigToNative(sleepState.settings);
  }

  function upsertLocalSleepRecord(record) {
    const norm = normalizeSleepRecord(record);
    if (!norm) return;
    const idx = sleepState.records.findIndex((x) => x.id === norm.id);
    if (idx >= 0) {
      sleepState.records[idx] = norm;
    } else {
      sleepState.records.unshift(norm);
    }
    sleepState.records.sort((a, b) => new Date(b.endAt).getTime() - new Date(a.endAt).getTime());
    writeSleepCache();
  }

  function toJstYmd(date) {
    const d = date instanceof Date ? date : new Date(date);
    const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    return jst.toISOString().slice(0, 10);
  }

  function getJstDateRange(days) {
    const nowJst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const baseUtc = Date.UTC(nowJst.getUTCFullYear(), nowJst.getUTCMonth(), nowJst.getUTCDate());
    const list = [];
    for (let i = days - 1; i >= 0; i--) {
      const dt = new Date(baseUtc - i * 86400000);
      list.push(dt.toISOString().slice(0, 10));
    }
    return list;
  }

  function formatSleepDuration(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h === 0) return rem + '分';
    return h + '時間' + String(rem).padStart(2, '0') + '分';
  }

  function formatSleepDurationShort(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return h + 'h' + (rem > 0 ? String(rem).padStart(2, '0') + 'm' : '');
  }

  function formatSleepClock(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '--:--';
    const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    return String(jst.getUTCHours()).padStart(2, '0') + ':' + String(jst.getUTCMinutes()).padStart(2, '0');
  }

  function formatSleepMonthDayClock(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '--/-- --:--';
    const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    return (jst.getUTCMonth() + 1) + '/' + jst.getUTCDate() + ' '
      + String(jst.getUTCHours()).padStart(2, '0') + ':' + String(jst.getUTCMinutes()).padStart(2, '0');
  }

  function formatSleepDateLabel(ymd) {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(ymd || '');
    const d = new Date(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)));
    const w = ['日', '月', '火', '水', '木', '金', '土'][d.getUTCDay()];
    return parseInt(m[2], 10) + '/' + parseInt(m[3], 10) + ' (' + w + ')';
  }

  function toLocalDatetimeInputValue(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    return jst.toISOString().slice(0, 16);
  }

  function fromLocalDatetimeInputValue(val) {
    const s = String(val || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return null;
    const d = new Date(s + ':00+09:00');
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function getShiftedSleepHour(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    const h = jst.getUTCHours() + jst.getUTCMinutes() / 60;
    return h < 16 ? h + 24 : h;
  }

  function formatHourAxisLabel(shiftedHour) {
    const norm = ((Math.round(shiftedHour) % 24) + 24) % 24;
    return String(norm).padStart(2, '0') + ':00';
  }

  function formatShiftedHourClock(shiftedHour) {
    const totalMin = Math.round(shiftedHour * 60);
    const normMin = ((totalMin % 1440) + 1440) % 1440;
    const hh = Math.floor(normMin / 60);
    const mm = normMin % 60;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function isSleepTabActive() {
    const el = document.getElementById('sleep-mode');
    return !!(el && el.classList.contains('active'));
  }

  function stopSleepTimerInterval() {
    if (sleepTimerInterval) {
      clearInterval(sleepTimerInterval);
      sleepTimerInterval = null;
    }
  }

  function updateSleepTimerDisplay() {
    const idleEl = document.getElementById('sleep-timer-idle');
    const activeEl = document.getElementById('sleep-timer-active');
    const startedEl = document.getElementById('sleep-timer-started-label');
    const elapsedEl = document.getElementById('sleep-timer-elapsed');
    const goalHintEl = document.getElementById('sleep-goal-hint');
    const autoTextEl = document.getElementById('sleep-auto-status-text');

    const cfg = sleepState.settings || DEFAULT_SLEEP_SETTINGS;
    if (goalHintEl) {
      goalHintEl.textContent = '目標睡眠: ' + formatSleepDuration(cfg.goalMinutes);
    }

    if (autoTextEl) {
      if (isDumpNativeAndroid()) {
        const st = nativeSleepStatus || readNativeSleepStatus();
        if (st && !st.hasPermission) {
          autoTextEl.textContent = '使用状況へのアクセスを許可してください →';
        } else if (st && st.lastSyncMessage) {
          autoTextEl.textContent = st.lastSyncMessage;
        } else if (st && st.autoSyncEnabled !== false) {
          autoTextEl.textContent = '内蔵センサー自動同期 ON（約2時間おき）';
        } else {
          autoTextEl.textContent = '内蔵センサー自動同期 OFF →';
        }
      } else if (cfg.lastScreenOffAt) {
        autoTextEl.textContent = '画面オフ検知中 (' + formatSleepMonthDayClock(cfg.lastScreenOffAt) + '〜)';
      } else if (cfg.lastEventDetail) {
        autoTextEl.textContent = cfg.lastEventDetail;
      } else {
        autoTextEl.textContent = '画面オフ〜ロック解除の自動記録を設定 →';
      }
    }

    const activeStart = cfg.activeSleepStart ? new Date(cfg.activeSleepStart) : null;
    if (activeStart && !Number.isNaN(activeStart.getTime())) {
      if (idleEl) idleEl.classList.add('hidden');
      if (activeEl) activeEl.classList.remove('hidden');
      if (startedEl) startedEl.textContent = '開始 ' + formatSleepMonthDayClock(activeStart);
      if (elapsedEl) {
        const diffSec = Math.max(0, Math.floor((Date.now() - activeStart.getTime()) / 1000));
        const hh = Math.floor(diffSec / 3600);
        const mm = Math.floor((diffSec % 3600) / 60);
        const ss = diffSec % 60;
        elapsedEl.textContent =
          String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
      }
      if (isSleepTabActive() && !sleepTimerInterval) {
        sleepTimerInterval = setInterval(() => {
          if (!isSleepTabActive()) {
            stopSleepTimerInterval();
            return;
          }
          updateSleepTimerDisplay();
        }, 1000);
      }
    } else {
      if (idleEl) idleEl.classList.remove('hidden');
      if (activeEl) activeEl.classList.add('hidden');
      stopSleepTimerInterval();
    }
  }

  function syncSleepChartControls() {
    const btnDur = document.getElementById('sleep-chart-mode-duration');
    const btnSch = document.getElementById('sleep-chart-mode-schedule');
    const titleEl = document.getElementById('sleep-chart-title');
    const subEl = document.getElementById('sleep-chart-subtitle');

    if (btnDur) {
      btnDur.classList.toggle('is-active', sleepChartMode === 'duration');
      btnDur.setAttribute('aria-pressed', sleepChartMode === 'duration' ? 'true' : 'false');
    }
    if (btnSch) {
      btnSch.classList.toggle('is-active', sleepChartMode === 'schedule');
      btnSch.setAttribute('aria-pressed', sleepChartMode === 'schedule' ? 'true' : 'false');
    }
    if (titleEl) {
      titleEl.textContent = sleepChartMode === 'schedule' ? '就寝・起床リズム' : '睡眠時間グラフ';
    }
    if (subEl) {
      subEl.textContent = sleepChartMode === 'schedule'
        ? '日別の主睡眠時間帯（夜→朝）'
        : '日別合計（起床日基準・目標 ' + formatSleepDurationShort(sleepState.settings.goalMinutes) + '）';
    }

    [7, 14, 30].forEach((d) => {
      const btn = document.getElementById('sleep-btn-period-' + d);
      if (btn) btn.classList.toggle('is-active', sleepChartPeriod === d);
    });
  }

  function buildSleepStats(days) {
    const dates = getJstDateRange(days);
    const dateSet = new Set(dates);
    const goalMin = (sleepState.settings && sleepState.settings.goalMinutes) || 450;

    const byDate = new Map();
    dates.forEach((d) => byDate.set(d, []));
    sleepState.records.forEach((rec) => {
      if (dateSet.has(rec.wakeDate)) {
        byDate.get(rec.wakeDate).push(rec);
      }
    });

    const daySummaries = dates.map((d) => {
      const list = byDate.get(d) || [];
      const totalMinutes = list.reduce((sum, r) => sum + (r.durationMinutes || 0), 0);
      let primary = null;
      list.forEach((r) => {
        if (r.source === 'nap') return;
        if (!primary || r.durationMinutes > primary.durationMinutes) primary = r;
      });
      return { date: d, records: list, totalMinutes, primary };
    });

    const activeDays = daySummaries.filter((d) => d.totalMinutes > 0);
    const avgDurationEl = document.getElementById('sleep-stat-avg-duration');
    const goalRateEl = document.getElementById('sleep-stat-goal-rate');
    const avgBedEl = document.getElementById('sleep-stat-avg-bed');
    const avgWakeEl = document.getElementById('sleep-stat-avg-wake');

    if (activeDays.length === 0) {
      if (avgDurationEl) avgDurationEl.textContent = '—';
      if (goalRateEl) goalRateEl.textContent = '—';
      if (avgBedEl) avgBedEl.textContent = '—';
      if (avgWakeEl) avgWakeEl.textContent = '—';
    } else {
      const avgMin = activeDays.reduce((s, d) => s + d.totalMinutes, 0) / activeDays.length;
      const goalHitCount = activeDays.filter((d) => d.totalMinutes >= goalMin).length;
      const ratePct = Math.round((goalHitCount / activeDays.length) * 100);

      const bedHours = activeDays.filter((d) => d.primary).map((d) => getShiftedSleepHour(d.primary.startAt));
      const wakeHours = activeDays.filter((d) => d.primary).map((d) => getShiftedSleepHour(d.primary.endAt));

      const avgBed = bedHours.length ? bedHours.reduce((a, b) => a + b, 0) / bedHours.length : null;
      const avgWake = wakeHours.length ? wakeHours.reduce((a, b) => a + b, 0) / wakeHours.length : null;

      if (avgDurationEl) avgDurationEl.textContent = formatSleepDurationShort(avgMin);
      if (goalRateEl) goalRateEl.textContent = ratePct + '% (' + goalHitCount + '/' + activeDays.length + '日)';
      if (avgBedEl) avgBedEl.textContent = avgBed != null ? formatShiftedHourClock(avgBed) : '—';
      if (avgWakeEl) avgWakeEl.textContent = avgWake != null ? formatShiftedHourClock(avgWake) : '—';
    }

    return { dates, daySummaries, hasData: activeDays.length > 0 };
  }

  const sleepGoalLinePlugin = {
    id: 'sleepGoalLine',
    afterDatasetsDraw(chart) {
      const cfg = chart.options && chart.options.plugins && chart.options.plugins.sleepGoalLine;
      if (!cfg || !cfg.enabled || !Number.isFinite(cfg.goalHours)) return;
      const yScale = chart.scales && chart.scales.y;
      const area = chart.chartArea;
      if (!yScale || !area) return;
      const y = yScale.getPixelForValue(cfg.goalHours);
      if (y < area.top || y > area.bottom) return;

      const ctx = chart.ctx;
      ctx.save();
      ctx.strokeStyle = cfg.color || 'rgba(52, 211, 153, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(area.left, y);
      ctx.lineTo(area.right, y);
      ctx.stroke();

      if (cfg.label) {
        ctx.setLineDash([]);
        ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
        ctx.fillStyle = cfg.color || 'rgba(52, 211, 153, 0.9)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(cfg.label, area.right - 4, y - 3);
      }
      ctx.restore();
    }
  };

  function getSleepChartPalette() {
    const isLight = document.documentElement.dataset.themeTone === 'light';
    return {
      isLight,
      gridColor: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.14)',
      tickColor: isLight ? '#475569' : '#94a3b8',
      tooltipBg: isLight ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.96)',
      tooltipText: '#f8fafc',
      goalColor: isLight ? '#059669' : '#34d399',
      goodBg: isLight ? 'rgba(16, 185, 129, 0.78)' : 'rgba(52, 211, 153, 0.72)',
      goodBorder: isLight ? '#059669' : '#34d399',
      midBg: isLight ? 'rgba(99, 102, 241, 0.78)' : 'rgba(129, 140, 248, 0.72)',
      midBorder: isLight ? '#4f46e5' : '#818cf8',
      lowBg: isLight ? 'rgba(245, 158, 11, 0.78)' : 'rgba(251, 191, 36, 0.72)',
      lowBorder: isLight ? '#d97706' : '#fbbf24',
      schedBg: isLight ? 'rgba(99, 102, 241, 0.75)' : 'rgba(129, 140, 248, 0.68)',
      schedBorder: isLight ? '#4f46e5' : '#a5b4fc'
    };
  }

  function renderSleepCharts() {
    syncSleepChartControls();
    const { daySummaries, hasData } = buildSleepStats(sleepChartPeriod);

    const emptyEl = document.getElementById('sleep-chart-empty');
    if (emptyEl) emptyEl.classList.toggle('hidden', hasData);

    const canvas = document.getElementById('sleepMainChart');
    if (!canvas) return;

    if (typeof Chart === 'undefined') {
      if (typeof window.__ensureExternalScript === 'function') {
        window.__ensureExternalScript('https://cdn.jsdelivr.net/npm/chart.js', () => typeof Chart !== 'undefined')
          .then((ok) => { if (ok) renderSleepCharts(); });
      }
      return;
    }

    if (sleepChartInstance) {
      sleepChartInstance.destroy();
      sleepChartInstance = null;
    }
    if (typeof Chart.getChart === 'function') {
      const existing = Chart.getChart(canvas);
      if (existing) existing.destroy();
    }

    const palette = getSleepChartPalette();
    const goalMin = (sleepState.settings && sleepState.settings.goalMinutes) || 450;
    const goalHours = Math.round((goalMin / 60) * 100) / 100;
    const labels = daySummaries.map((d) => {
      const parts = d.date.split('-');
      return parseInt(parts[1], 10) + '/' + parseInt(parts[2], 10);
    });

    const ctx = canvas.getContext('2d');
    const isSchedule = sleepChartMode === 'schedule';

    if (!isSchedule) {
      const values = daySummaries.map((d) => (d.totalMinutes > 0 ? Math.round((d.totalMinutes / 60) * 100) / 100 : 0));
      const maxVal = Math.max(goalHours + 1, ...values, 9);
      const yMax = Math.min(16, Math.ceil(maxVal));

      const bgColors = daySummaries.map((d) => {
        if (!d.totalMinutes) return 'transparent';
        if (d.totalMinutes >= goalMin) return palette.goodBg;
        if (d.totalMinutes >= goalMin * 0.85) return palette.midBg;
        return palette.lowBg;
      });
      const borderColors = daySummaries.map((d) => {
        if (!d.totalMinutes) return 'transparent';
        if (d.totalMinutes >= goalMin) return palette.goodBorder;
        if (d.totalMinutes >= goalMin * 0.85) return palette.midBorder;
        return palette.lowBorder;
      });

      sleepChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: '睡眠時間',
            data: values,
            backgroundColor: bgColors,
            borderColor: borderColors,
            borderWidth: 1.5,
            borderRadius: 6,
            maxBarThickness: 28
          }]
        },
        plugins: [sleepGoalLinePlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            sleepGoalLine: {
              enabled: true,
              goalHours,
              color: palette.goalColor,
              label: '目標 ' + goalHours.toFixed(1) + 'h'
            },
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
                  const item = daySummaries[idx];
                  return item ? formatSleepDateLabel(item.date) : '';
                },
                label: (c) => {
                  const item = daySummaries[c.dataIndex];
                  if (!item || !item.totalMinutes) return '記録なし';
                  const lines = ['合計: ' + formatSleepDuration(item.totalMinutes)];
                  item.records.forEach((r) => {
                    lines.push(formatSleepClock(r.startAt) + ' 〜 ' + formatSleepClock(r.endAt) + ' (' + formatSleepDuration(r.durationMinutes) + ')');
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
                autoSkip: sleepChartPeriod > 14
              }
            },
            y: {
              beginAtZero: true,
              suggestedMax: yMax,
              grid: { color: palette.gridColor },
              ticks: {
                color: palette.tickColor,
                font: { size: 10, weight: 'bold' },
                stepSize: 2,
                callback: (v) => v + 'h'
              }
            }
          }
        }
      });
    } else {
      let minY = 21;
      let maxY = 34;
      const floatingData = daySummaries.map((d) => {
        if (!d.primary) return null;
        let bed = getShiftedSleepHour(d.primary.startAt);
        let wake = getShiftedSleepHour(d.primary.endAt);
        if (wake <= bed) wake += 24;
        if (bed < minY) minY = Math.floor(bed);
        if (wake > maxY) maxY = Math.ceil(wake);
        return [Math.round(bed * 100) / 100, Math.round(wake * 100) / 100];
      });
      minY = Math.max(16, minY - 1);
      maxY = Math.min(40, maxY + 1);

      sleepChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: '就寝〜起床',
            data: floatingData,
            backgroundColor: palette.schedBg,
            borderColor: palette.schedBorder,
            borderWidth: 1.5,
            borderRadius: 6,
            borderSkipped: false,
            maxBarThickness: 24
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
                  const item = daySummaries[idx];
                  return item ? formatSleepDateLabel(item.date) : '';
                },
                label: (c) => {
                  const item = daySummaries[c.dataIndex];
                  if (!item || !item.primary) return '記録なし';
                  const r = item.primary;
                  return [
                    '就寝 ' + formatSleepClock(r.startAt) + ' → 起床 ' + formatSleepClock(r.endAt),
                    '睡眠 ' + formatSleepDuration(r.durationMinutes)
                  ];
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
                autoSkip: sleepChartPeriod > 14
              }
            },
            y: {
              reverse: true,
              min: minY,
              max: maxY,
              grid: { color: palette.gridColor },
              ticks: {
                color: palette.tickColor,
                font: { size: 10, weight: 'bold' },
                stepSize: 3,
                callback: (v) => formatHourAxisLabel(v)
              }
            }
          }
        }
      });
    }
  }

  function getSleepSourceBadge(source) {
    if (source === 'nap') {
      return { label: '😴 仮眠', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/35' };
    }
    if (source === 'auto_screen') {
      return { label: '📱 自動(画面)', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35' };
    }
    if (source === 'auto_event') {
      return { label: '🤖 自動連携', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/35' };
    }
    if (source === 'timer') {
      return { label: '⏱️ タイマー', cls: 'bg-violet-500/15 text-violet-400 border-violet-500/35' };
    }
    return { label: '✏️ 手入力', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/35' };
  }

  function renderSleepHistory() {
    const listEl = document.getElementById('sleep-history-list');
    const countEl = document.getElementById('sleep-history-count');
    if (!listEl) return;

    const list = sleepState.records || [];
    if (countEl) countEl.textContent = list.length + '件';

    if (!list.length) {
      listEl.innerHTML = `
        <div class="sleep-card rounded-2xl p-6 text-center space-y-2">
          <div class="text-2xl">🌙</div>
          <p class="text-xs font-bold">睡眠記録がまだありません</p>
          <p class="sleep-muted text-[11px]">「おやすみ」ボタン、手入力、またはAndroid自動連携から記録できます。</p>
        </div>
      `;
      return;
    }

    const goalMin = (sleepState.settings && sleepState.settings.goalMinutes) || 450;
    listEl.innerHTML = list.slice(0, 60).map((rec) => {
      const badge = getSleepSourceBadge(rec.source);
      const hitGoal = rec.durationMinutes >= goalMin;
      const stars = rec.quality ? '★'.repeat(rec.quality) : '';
      const awakeTag = rec.awakeMinutes > 0
        ? `<span class="sleep-muted text-[10px] font-bold">途中覚醒 ${rec.awakeMinutes}分</span>`
        : '';
      const memoHtml = rec.memo
        ? `<p class="sleep-muted text-[11px] mt-1.5 leading-snug break-words" data-no-i18n="1">${escapeSleepHtml(rec.memo)}</p>`
        : '';

      return `
        <button type="button" onclick="openSleepEditModal('${escapeSleepHtml(rec.id)}')"
          class="sleep-card w-full rounded-2xl p-3.5 text-left hover:opacity-95 active:scale-[0.99] transition block">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-xs font-black">${escapeSleepHtml(formatSleepDateLabel(rec.wakeDate))}</span>
                <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${badge.cls}">${badge.label}</span>
                ${stars ? `<span class="text-[10px] font-black text-amber-400">${stars}</span>` : ''}
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                <span class="sleep-muted text-xs font-bold font-mono">${formatSleepClock(rec.startAt)} → ${formatSleepClock(rec.endAt)}</span>
                ${awakeTag}
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-sm sm:text-base font-black font-mono ${hitGoal ? 'text-emerald-400' : ''}">
                ${formatSleepDuration(rec.durationMinutes)}
              </div>
              <div class="sleep-subtle text-[10px] font-bold">${hitGoal ? '目標達成' : '編集 ›'}</div>
            </div>
          </div>
          ${memoHtml}
        </button>
      `;
    }).join('');
  }

  function renderSleepAll() {
    updateSleepTimerDisplay();
    renderSleepCharts();
    renderSleepHistory();
  }

  async function syncSleepData(options = {}) {
    if (typeof callAPI !== 'function') return false;
    if (sleepSyncPromise) return sleepSyncPromise;

    const force = !!options.force;
    const render = options.render !== false;
    const btn = document.getElementById('sleep-sync-btn');
    if (btn && force) btn.classList.add('is-syncing');
    if (force) setSleepSyncStatus('同期中...', 'normal');

    sleepSyncPromise = (async () => {
      try {
        const res = await callAPI('getSleepState', { limit: 400 }, { silent: !force });
        if (!res || res.error || res.success === false) {
          if (force) setSleepSyncStatus('同期に失敗しました', 'error');
          return false;
        }
        applySleepPayload(res);
        if (render && (isSleepTabActive() || force)) {
          renderSleepAll();
        }
        setSleepSyncStatus('同期済み (' + formatSleepClock(new Date()) + ')', 'ok');
        return true;
      } catch (err) {
        console.error('syncSleepData failed:', err);
        if (force) setSleepSyncStatus('通信エラー', 'error');
        return false;
      } finally {
        if (btn) btn.classList.remove('is-syncing');
        sleepSyncPromise = null;
      }
    })();

    return sleepSyncPromise;
  }

  function initSleepTab() {
    if (!sleepState.loaded) {
      const cached = readSleepCache();
      if (cached) {
        applySleepPayload(cached);
      }
    }
    renderSleepAll();
    syncSleepData({ force: false, render: true });
  }

  function setSleepChartMode(mode) {
    sleepChartMode = mode === 'schedule' ? 'schedule' : 'duration';
    try { localStorage.setItem(SLEEP_CHART_MODE_KEY, sleepChartMode); } catch (_) { }
    renderSleepCharts();
  }

  function setSleepChartPeriod(days) {
    const p = parseInt(days, 10);
    sleepChartPeriod = (p === 14 || p === 30) ? p : 7;
    try { localStorage.setItem(SLEEP_CHART_PERIOD_KEY, String(sleepChartPeriod)); } catch (_) { }
    renderSleepCharts();
  }

  async function startSleepNow() {
    if (typeof callAPI !== 'function') return;
    setSleepSyncStatus('就寝時刻を保存中...', 'normal');
    const nowIso = new Date().toISOString();
    const res = await callAPI('startSleepTimer', { startAt: nowIso, source: 'timer' });
    if (!res || res.error || res.success === false) {
      setSleepSyncStatus('開始の保存に失敗しました', 'error');
      return;
    }
    if (res.settings) sleepState.settings = normalizeSleepSettings(res.settings);
    writeSleepCache();
    updateSleepTimerDisplay();
    setSleepSyncStatus('おやすみ計測を開始しました', 'ok');
  }

  async function cancelSleepNow() {
    if (typeof callAPI !== 'function') return;
    if (!confirm('進行中の睡眠計測を取り消しますか？')) return;
    const res = await callAPI('cancelSleepTimer', {});
    if (!res || res.error || res.success === false) {
      setSleepSyncStatus('取り消しに失敗しました', 'error');
      return;
    }
    if (res.settings) sleepState.settings = normalizeSleepSettings(res.settings);
    writeSleepCache();
    updateSleepTimerDisplay();
    setSleepSyncStatus('計測を取り消しました', 'normal');
  }

  async function finishSleepNow() {
    if (typeof callAPI !== 'function') return;
    const activeStart = sleepState.settings && sleepState.settings.activeSleepStart;
    if (!activeStart) return;
    const now = new Date();
    const diffMin = Math.round((now.getTime() - new Date(activeStart).getTime()) / 60000);
    if (diffMin < 1) {
      alert('1分以上経過してから「おはよう」を押してください。不要な場合は「取消」を押してください。');
      return;
    }
    if (diffMin > 1440) {
      alert('計測開始から24時間以上経過しています。手入力で調整するか「取消」を押してください。');
      return;
    }

    setSleepSyncStatus('起床時刻を保存中...', 'normal');
    const res = await callAPI('finishSleepTimer', { endAt: now.toISOString() });
    if (!res || res.error || res.success === false) {
      setSleepSyncStatus('記録の保存に失敗しました', 'error');
      return;
    }
    if (res.settings) sleepState.settings = normalizeSleepSettings(res.settings);
    if (res.record) upsertLocalSleepRecord(res.record);
    renderSleepAll();
    setSleepSyncStatus('睡眠を記録しました (' + formatSleepDuration(res.record?.durationMinutes || diffMin) + ')', 'ok');
  }

  function applySleepEditQualityButtons(q) {
    sleepEditQuality = q ? Math.max(1, Math.min(5, q)) : null;
    document.querySelectorAll('#modal-sleep-edit [data-sleep-quality]').forEach((btn) => {
      const val = parseInt(btn.getAttribute('data-sleep-quality') || '0', 10);
      btn.classList.toggle('is-selected', sleepEditQuality === val);
    });
  }

  function setSleepEditQuality(val) {
    const parsed = parseInt(val, 10);
    applySleepEditQualityButtons(sleepEditQuality === parsed ? null : parsed);
  }

  function updateSleepEditPreview() {
    const startEl = document.getElementById('sleep-edit-start');
    const endEl = document.getElementById('sleep-edit-end');
    const awakeEl = document.getElementById('sleep-edit-awake');
    const previewEl = document.getElementById('sleep-edit-duration-preview');
    const errEl = document.getElementById('sleep-edit-error');
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    if (!previewEl || !startEl || !endEl) return;

    const start = fromLocalDatetimeInputValue(startEl.value);
    const end = fromLocalDatetimeInputValue(endEl.value);
    if (!start || !end || end <= start) {
      previewEl.textContent = '--時間--分';
      return;
    }
    const totalMin = Math.round((end.getTime() - start.getTime()) / 60000);
    const awake = Math.max(0, parseInt((awakeEl && awakeEl.value) || '0', 10) || 0);
    const dur = Math.max(0, totalMin - awake);
    previewEl.textContent = formatSleepDuration(dur);
  }

  function shiftSleepEditStart(deltaMin) {
    const startEl = document.getElementById('sleep-edit-start');
    if (!startEl) return;
    const d = fromLocalDatetimeInputValue(startEl.value) || new Date();
    d.setMinutes(d.getMinutes() + deltaMin);
    startEl.value = toLocalDatetimeInputValue(d);
    updateSleepEditPreview();
  }

  function setSleepEditEndNow() {
    const endEl = document.getElementById('sleep-edit-end');
    if (!endEl) return;
    endEl.value = toLocalDatetimeInputValue(new Date());
    updateSleepEditPreview();
  }

  function openSleepNapModal() {
    openSleepEditModal(null, { isNap: true });
  }

  function applySleepNapDurationPreset(minutes) {
    const mins = Math.max(1, parseInt(minutes, 10) || 20);
    const startEl = document.getElementById('sleep-edit-start');
    const endEl = document.getElementById('sleep-edit-end');
    if (!startEl || !endEl) return;
    const end = fromLocalDatetimeInputValue(endEl.value) || new Date();
    endEl.value = toLocalDatetimeInputValue(end);
    const start = new Date(end.getTime() - mins * 60000);
    startEl.value = toLocalDatetimeInputValue(start);
    updateSleepEditPreview();
  }

  function openSleepEditModal(recordId, options) {
    const modal = document.getElementById('modal-sleep-edit');
    if (!modal) return;
    const opts = options && typeof options === 'object' ? options : {};
    const iconEl = document.getElementById('sleep-edit-modal-icon');
    const titleEl = document.getElementById('sleep-edit-modal-title');
    const idEl = document.getElementById('sleep-edit-id');
    const sourceEl = document.getElementById('sleep-edit-source');
    const napPresetsEl = document.getElementById('sleep-nap-presets');
    const extraFieldsEl = document.getElementById('sleep-edit-extra-fields');
    const startEl = document.getElementById('sleep-edit-start');
    const endEl = document.getElementById('sleep-edit-end');
    const awakeEl = document.getElementById('sleep-edit-awake');
    const memoEl = document.getElementById('sleep-edit-memo');
    const delBtn = document.getElementById('sleep-edit-delete-btn');
    const errEl = document.getElementById('sleep-edit-error');

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    const existing = recordId ? sleepState.records.find((r) => r.id === recordId) : null;
    const isNap = existing ? existing.source === 'nap' : !!opts.isNap;
    if (napPresetsEl) napPresetsEl.classList.toggle('hidden', !isNap);
    if (extraFieldsEl) extraFieldsEl.classList.toggle('hidden', isNap);
    if (iconEl) iconEl.textContent = isNap ? '😴' : '🌙';

    if (existing) {
      if (titleEl) titleEl.textContent = isNap ? '仮眠記録を編集' : '睡眠記録を編集';
      if (idEl) idEl.value = existing.id;
      if (sourceEl) sourceEl.value = existing.source || 'manual';
      if (startEl) startEl.value = toLocalDatetimeInputValue(existing.startAt);
      if (endEl) endEl.value = toLocalDatetimeInputValue(existing.endAt);
      if (awakeEl) awakeEl.value = String(existing.awakeMinutes || 0);
      if (memoEl) memoEl.value = existing.memo || '';
      applySleepEditQualityButtons(existing.quality);
      if (delBtn) delBtn.classList.remove('hidden');
    } else {
      const now = new Date();
      const defaultMinutes = isNap ? 20 : ((sleepState.settings && sleepState.settings.goalMinutes) || 450);
      const defaultStart = new Date(now.getTime() - defaultMinutes * 60000);
      if (titleEl) titleEl.textContent = isNap ? '仮眠を記録' : '睡眠を記録';
      if (idEl) idEl.value = '';
      if (sourceEl) sourceEl.value = isNap ? 'nap' : 'manual';
      if (startEl) startEl.value = toLocalDatetimeInputValue(defaultStart);
      if (endEl) endEl.value = toLocalDatetimeInputValue(now);
      if (awakeEl) awakeEl.value = '0';
      if (memoEl) memoEl.value = '';
      applySleepEditQualityButtons(null);
      if (delBtn) delBtn.classList.add('hidden');
    }

    updateSleepEditPreview();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
  }

  function closeSleepEditModal() {
    const modal = document.getElementById('modal-sleep-edit');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  async function saveSleepEditModal() {
    if (typeof callAPI !== 'function') return;
    const id = String((document.getElementById('sleep-edit-id') || {}).value || '').trim();
    const selectedSource = String((document.getElementById('sleep-edit-source') || {}).value || '').trim();
    const start = fromLocalDatetimeInputValue((document.getElementById('sleep-edit-start') || {}).value);
    const end = fromLocalDatetimeInputValue((document.getElementById('sleep-edit-end') || {}).value);
    const isNapSave = selectedSource === 'nap';
    const awake = isNapSave ? 0 : Math.max(0, parseInt((document.getElementById('sleep-edit-awake') || {}).value || '0', 10) || 0);
    const memo = String((document.getElementById('sleep-edit-memo') || {}).value || '').trim();
    const errEl = document.getElementById('sleep-edit-error');
    const saveBtn = document.getElementById('sleep-edit-save-btn');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    if (!start || !end) {
      showErr('就寝時刻と起床時刻を入力してください');
      return;
    }
    if (end <= start) {
      showErr('起床時刻は就寝時刻より後にしてください');
      return;
    }
    const totalMin = Math.round((end.getTime() - start.getTime()) / 60000);
    if (totalMin > 1440) {
      showErr('1回の記録は24時間以内にしてください');
      return;
    }
    if (awake >= totalMin) {
      showErr('途中覚醒が睡眠時間以上になっています');
      return;
    }

    if (saveBtn) saveBtn.disabled = true;
    try {
      const existing = id ? sleepState.records.find((r) => r.id === id) : null;
      const finalSource = selectedSource || (existing ? existing.source : 'manual');
      const res = await callAPI('upsertSleepRecord', {
        id: id || null,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        awakeMinutes: awake,
        source: finalSource,
        quality: finalSource === 'nap' ? null : sleepEditQuality,
        memo
      });
      if (!res || res.error || res.success === false || !res.record) {
        showErr('保存に失敗しました');
        return;
      }
      upsertLocalSleepRecord(res.record);
      closeSleepEditModal();
      renderSleepAll();
      setSleepSyncStatus(finalSource === 'nap' ? '仮眠記録を保存しました' : '睡眠記録を保存しました', 'ok');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function deleteSleepEditModal() {
    if (typeof callAPI !== 'function') return;
    const id = String((document.getElementById('sleep-edit-id') || {}).value || '').trim();
    if (!id) return;
    if (!confirm('この睡眠記録を削除しますか？')) return;

    const res = await callAPI('deleteSleepRecord', { id });
    if (!res || res.error || res.success === false) {
      setSleepSyncStatus('削除に失敗しました', 'error');
      return;
    }
    sleepState.records = sleepState.records.filter((r) => r.id !== id);
    writeSleepCache();
    closeSleepEditModal();
    renderSleepAll();
    setSleepSyncStatus('睡眠記録を削除しました', 'normal');
  }

  function populateSleepSettingsModal() {
    const cfg = sleepState.settings || DEFAULT_SLEEP_SETTINGS;
    const hEl = document.getElementById('sleep-setting-goal-h');
    const mEl = document.getElementById('sleep-setting-goal-m');
    const minAutoEl = document.getElementById('sleep-setting-min-auto');
    const mergeGapEl = document.getElementById('sleep-setting-merge-gap');
    const startDelayEl = document.getElementById('sleep-setting-start-delay');
    const tokenViewEl = document.getElementById('sleep-webhook-token-view');
    const urlOffEl = document.getElementById('sleep-webhook-url-off');
    const urlOnEl = document.getElementById('sleep-webhook-url-on');
    const lastEl = document.getElementById('sleep-settings-last-event');
    const testResEl = document.getElementById('sleep-webhook-test-result');

    if (hEl) hEl.value = String(Math.floor(cfg.goalMinutes / 60));
    if (mEl) mEl.value = String(cfg.goalMinutes % 60);
    if (minAutoEl) minAutoEl.value = String(cfg.minAutoMinutes);
    if (mergeGapEl) mergeGapEl.value = String(cfg.mergeGapMinutes);
    if (startDelayEl) startDelayEl.value = String(cfg.startDelayMinutes);
    if (tokenViewEl) tokenViewEl.value = cfg.webhookToken || '';
    if (urlOffEl) urlOffEl.value = buildSleepWebhookUrl('screen_off');
    if (urlOnEl) urlOnEl.value = buildSleepWebhookUrl('screen_on');
    if (lastEl) {
      if (cfg.lastEventAt) {
        lastEl.textContent = formatSleepMonthDayClock(cfg.lastEventAt) + ' / ' + (cfg.lastEventDetail || cfg.lastEventType || '');
      } else {
        lastEl.textContent = 'まだ受信履歴がありません';
      }
    }
    if (testResEl) {
      testResEl.textContent = '';
      testResEl.classList.add('hidden');
    }
    renderNativeSleepControls(nativeSleepStatus);
  }

  async function openSleepSettingsModal() {
    const modal = document.getElementById('modal-sleep-settings');
    if (!modal) return;
    const saveResEl = document.getElementById('sleep-settings-save-result');
    if (saveResEl) {
      saveResEl.textContent = '';
      saveResEl.classList.add('hidden');
    }
    populateSleepSettingsModal();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.display = 'flex';
    if (!sleepState.settings.webhookToken) {
      await syncSleepData({ force: false, render: false });
      populateSleepSettingsModal();
    }
  }

  function closeSleepSettingsModal() {
    const modal = document.getElementById('modal-sleep-settings');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.display = 'none';
  }

  function closeSleepAllModals() {
    closeSleepEditModal();
    closeSleepSettingsModal();
  }

  function setSleepGoalPreset(minutes) {
    const hEl = document.getElementById('sleep-setting-goal-h');
    const mEl = document.getElementById('sleep-setting-goal-m');
    if (hEl) hEl.value = String(Math.floor(minutes / 60));
    if (mEl) mEl.value = String(minutes % 60);
  }

  async function saveSleepSettings() {
    if (typeof callAPI !== 'function') return;
    const rawH = parseInt((document.getElementById('sleep-setting-goal-h') || {}).value || '7', 10);
    const rawM = parseInt((document.getElementById('sleep-setting-goal-m') || {}).value || '30', 10);
    const rawMinAuto = parseInt((document.getElementById('sleep-setting-min-auto') || {}).value || '120', 10);
    const rawMergeGap = parseInt((document.getElementById('sleep-setting-merge-gap') || {}).value || '30', 10);
    const rawStartDelay = parseInt((document.getElementById('sleep-setting-start-delay') || {}).value || '0', 10);

    const h = Math.max(3, Math.min(12, Number.isFinite(rawH) ? rawH : 7));
    const m = Math.max(0, Math.min(59, Number.isFinite(rawM) ? rawM : 30));
    const goalMinutes = Math.max(180, Math.min(720, h * 60 + m));
    const minAutoMinutes = Math.max(30, Math.min(480, Number.isFinite(rawMinAuto) ? rawMinAuto : 120));
    const mergeGapMinutes = Math.max(0, Math.min(120, Number.isFinite(rawMergeGap) ? rawMergeGap : 30));
    const startDelayMinutes = Math.max(0, Math.min(60, Number.isFinite(rawStartDelay) ? rawStartDelay : 0));

    const saveBtn = document.getElementById('sleep-settings-save-btn');
    const resEl = document.getElementById('sleep-settings-save-result');
    if (saveBtn) saveBtn.disabled = true;
    if (resEl) {
      resEl.textContent = '保存中...';
      resEl.className = 'text-[11px] font-bold text-center sleep-muted';
    }

    try {
      const res = await callAPI('updateSleepSettings', {
        goalMinutes,
        minAutoMinutes,
        mergeGapMinutes,
        startDelayMinutes
      });
      if (!res || res.error || res.success === false) {
        if (resEl) {
          resEl.textContent = '✕ 設定の保存に失敗しました';
          resEl.className = 'text-[11px] font-bold text-center text-rose-400';
        }
        setSleepSyncStatus('設定の保存に失敗しました', 'error');
        return;
      }
      if (res.settings) sleepState.settings = normalizeSleepSettings(res.settings);
      writeSleepCache();
      pushSleepConfigToNative(sleepState.settings);
      populateSleepSettingsModal();
      renderSleepAll();
      if (resEl) {
        resEl.textContent = isDumpNativeAndroid()
          ? '✓ 設定を保存し、内蔵睡眠センサーへ反映しました'
          : '✓ 設定を保存しました';
        resEl.className = 'text-[11px] font-bold text-center text-emerald-400';
      }
      setSleepSyncStatus('睡眠設定を保存しました', 'ok');
    } catch (_) {
      if (resEl) {
        resEl.textContent = '✕ 設定の保存に失敗しました';
        resEl.className = 'text-[11px] font-bold text-center text-rose-400';
      }
      setSleepSyncStatus('設定の保存に失敗しました', 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function copySleepWebhookUrl(eventType) {
    const url = buildSleepWebhookUrl(eventType);
    if (!url) {
      await syncSleepData({ force: true, render: false });
    }
    const finalUrl = buildSleepWebhookUrl(eventType);
    if (!finalUrl) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(finalUrl);
      } else {
        const input = document.getElementById(eventType === 'screen_off' ? 'sleep-webhook-url-off' : 'sleep-webhook-url-on');
        if (input) {
          input.select();
          document.execCommand('copy');
        }
      }
      setSleepSyncStatus('連携URLをコピーしました', 'ok');
    } catch (_) {
      setSleepSyncStatus('コピーに失敗しました（欄から選択してコピーしてください）', 'error');
    }
  }

  async function copySleepWebhookToken() {
    let token = String((sleepState.settings && sleepState.settings.webhookToken) || '').trim();
    if (!token) {
      await syncSleepData({ force: true, render: false });
      populateSleepSettingsModal();
      token = String((sleepState.settings && sleepState.settings.webhookToken) || '').trim();
    }
    if (!token) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(token);
      } else {
        const input = document.getElementById('sleep-webhook-token-view');
        if (input) {
          input.select();
          document.execCommand('copy');
        }
      }
      const resEl = document.getElementById('sleep-webhook-test-result');
      if (resEl) {
        resEl.textContent = '✓ トークンをコピーしました';
        resEl.className = 'text-[11px] font-bold text-emerald-400';
      }
      setSleepSyncStatus('トークンをコピーしました', 'ok');
    } catch (_) {
      setSleepSyncStatus('コピーに失敗しました（欄から選択してコピーしてください）', 'error');
    }
  }

  async function openSleepSensorDeepLink() {
    if (isDumpNativeAndroid()) {
      openNativeSleepSensorScreen();
      return;
    }
    openSleepSettingsModal();
  }

  async function testSleepWebhook() {
    const resEl = document.getElementById('sleep-webhook-test-result');
    const url = buildSleepWebhookUrl('ping');
    if (!url) {
      if (resEl) {
        resEl.textContent = 'トークン取得中...もう一度お試しください';
        resEl.className = 'text-[11px] font-bold text-amber-400';
      }
      await syncSleepData({ force: true, render: false });
      populateSleepSettingsModal();
      return;
    }

    if (resEl) {
      resEl.textContent = '接続テスト中...';
      resEl.className = 'text-[11px] font-bold sleep-muted';
    }
    try {
      const resp = await fetch(url, { method: 'GET' });
      const data = await resp.json();
      if (resp.ok && data && data.ok) {
        if (resEl) {
          resEl.textContent = '✓ Webhook疎通OK（データベースへ正常に到達しました）';
          resEl.className = 'text-[11px] font-bold text-emerald-400';
        }
        await syncSleepData({ force: false, render: true });
        populateSleepSettingsModal();
      } else {
        if (resEl) {
          resEl.textContent = '✕ エラー: ' + ((data && data.error) || resp.status);
          resEl.className = 'text-[11px] font-bold text-rose-400';
        }
      }
    } catch (e) {
      if (resEl) {
        resEl.textContent = '✕ 通信に失敗しました';
        resEl.className = 'text-[11px] font-bold text-rose-400';
      }
    }
  }

  async function rotateSleepWebhookTokenNow() {
    if (typeof callAPI !== 'function') return;
    if (!confirm('Webhookトークンを再発行すると、古いURLは使えなくなります。再発行しますか？')) return;
    const res = await callAPI('rotateSleepWebhookToken', {});
    if (!res || res.error || res.success === false) {
      setSleepSyncStatus('トークン再発行に失敗しました', 'error');
      return;
    }
    if (res.settings) sleepState.settings = normalizeSleepSettings(res.settings);
    writeSleepCache();
    pushSleepConfigToNative(sleepState.settings);
    populateSleepSettingsModal();
    setSleepSyncStatus('連携トークンを再発行しました', 'ok');
  }

  // Expose public handlers for inline HTML and cross-file hooks
  window.initSleepTab = initSleepTab;
  window.syncSleepData = syncSleepData;
  window.renderSleepCharts = renderSleepCharts;
  window.setSleepChartMode = setSleepChartMode;
  window.setSleepChartPeriod = setSleepChartPeriod;
  window.startSleepNow = startSleepNow;
  window.cancelSleepNow = cancelSleepNow;
  window.finishSleepNow = finishSleepNow;
  window.openSleepEditModal = openSleepEditModal;
  window.closeSleepEditModal = closeSleepEditModal;
  window.saveSleepEditModal = saveSleepEditModal;
  window.deleteSleepEditModal = deleteSleepEditModal;
  window.setSleepEditQuality = setSleepEditQuality;
  window.updateSleepEditPreview = updateSleepEditPreview;
  window.shiftSleepEditStart = shiftSleepEditStart;
  window.setSleepEditEndNow = setSleepEditEndNow;
  window.openSleepSettingsModal = openSleepSettingsModal;
  window.closeSleepSettingsModal = closeSleepSettingsModal;
  window.closeSleepAllModals = closeSleepAllModals;
  window.setSleepGoalPreset = setSleepGoalPreset;
  window.saveSleepSettings = saveSleepSettings;
  window.copySleepWebhookUrl = copySleepWebhookUrl;
  window.copySleepWebhookToken = copySleepWebhookToken;
  window.openSleepSensorDeepLink = openSleepSensorDeepLink;
  window.openSleepNapModal = openSleepNapModal;
  window.applySleepNapDurationPreset = applySleepNapDurationPreset;
  window.openNativeUsageSettings = openNativeUsageSettings;
  window.toggleNativeSleepAutoSync = toggleNativeSleepAutoSync;
  window.syncNativeSleepNow = syncNativeSleepNow;
  window.openNativeSleepSensorScreen = openNativeSleepSensorScreen;
  window.testSleepWebhook = testSleepWebhook;
  window.rotateSleepWebhookTokenNow = rotateSleepWebhookTokenNow;

  if (isDumpNativeAndroid()) {
    const cached = readSleepCache();
    if (cached && cached.settings && cached.settings.webhookToken) {
      pushSleepConfigToNative(normalizeSleepSettings(cached.settings));
    }
    window.addEventListener('dump:native-sleep-status', (ev) => {
      if (ev && ev.detail && typeof ev.detail === 'object') {
        nativeSleepStatus = ev.detail;
      }
      renderNativeSleepControls(nativeSleepStatus);
      updateSleepTimerDisplay();
    });
    window.addEventListener('dump:native-sleep-sync', (ev) => {
      const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : null;
      const syncBtn = document.getElementById('sleep-native-sync-btn');
      const resEl = document.getElementById('sleep-native-sync-result');
      if (syncBtn) {
        syncBtn.disabled = false;
        syncBtn.textContent = '🔄 今すぐ検出・送信';
      }
      const st = readNativeSleepStatus();
      renderNativeSleepControls(st);
      updateSleepTimerDisplay();
      if (detail && resEl) {
        resEl.textContent = (detail.ok ? '✓ ' : '✕ ') + (detail.message || '');
        resEl.className = 'text-[11px] font-bold ' + (detail.ok ? 'text-emerald-400' : 'text-rose-400');
        resEl.classList.remove('hidden');
      }
      if (detail && Number(detail.sentCount) > 0) {
        syncSleepData({ force: true, render: true });
      }
    });
    setTimeout(() => {
      if (!sleepState.loaded && typeof callAPI === 'function') {
        syncSleepData({ force: false, render: false });
      }
    }, 2500);
  }
})();
