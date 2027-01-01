(function () {
  'use strict';

  const LOCATION_PREF_KEY = 'setting_weather_location';
  const CACHE_KEY = 'dump_weather_cache_v1';
  const CACHE_TTL_MS = 30 * 60 * 1000;
  const FETCH_TIMEOUT_MS = 10000;
  const GEO_TIMEOUT_MS = 8000;

  const DEFAULT_LOCATION = { name: '東京', lat: 35.6762, lon: 139.6503 };

  const PREFECTURE_PRESETS = [
    { name: '北海道（札幌）', shortName: '札幌', lat: 43.0618, lon: 141.3545 },
    { name: '青森県（青森）', shortName: '青森', lat: 40.8244, lon: 140.74 },
    { name: '岩手県（盛岡）', shortName: '盛岡', lat: 39.7036, lon: 141.1527 },
    { name: '宮城県（仙台）', shortName: '仙台', lat: 38.2682, lon: 140.8694 },
    { name: '秋田県（秋田）', shortName: '秋田', lat: 39.7186, lon: 140.1024 },
    { name: '山形県（山形）', shortName: '山形', lat: 38.2404, lon: 140.3633 },
    { name: '福島県（福島）', shortName: '福島', lat: 37.75, lon: 140.4676 },
    { name: '茨城県（水戸）', shortName: '水戸', lat: 36.3418, lon: 140.4468 },
    { name: '栃木県（宇都宮）', shortName: '宇都宮', lat: 36.5658, lon: 139.8836 },
    { name: '群馬県（前橋）', shortName: '前橋', lat: 36.3911, lon: 139.0608 },
    { name: '埼玉県（さいたま）', shortName: 'さいたま', lat: 35.8617, lon: 139.6455 },
    { name: '千葉県（千葉）', shortName: '千葉', lat: 35.6074, lon: 140.1065 },
    { name: '東京都（東京）', shortName: '東京', lat: 35.6762, lon: 139.6503 },
    { name: '神奈川県（横浜）', shortName: '横浜', lat: 35.4437, lon: 139.638 },
    { name: '新潟県（新潟）', shortName: '新潟', lat: 37.9162, lon: 139.0364 },
    { name: '富山県（富山）', shortName: '富山', lat: 36.6953, lon: 137.2113 },
    { name: '石川県（金沢）', shortName: '金沢', lat: 36.5947, lon: 136.6256 },
    { name: '福井県（福井）', shortName: '福井', lat: 36.0652, lon: 136.2216 },
    { name: '山梨県（甲府）', shortName: '甲府', lat: 35.6642, lon: 138.5684 },
    { name: '長野県（長野）', shortName: '長野', lat: 36.6513, lon: 138.181 },
    { name: '岐阜県（岐阜）', shortName: '岐阜', lat: 35.3912, lon: 136.7223 },
    { name: '静岡県（静岡）', shortName: '静岡', lat: 34.9756, lon: 138.3828 },
    { name: '愛知県（名古屋）', shortName: '名古屋', lat: 35.1815, lon: 136.9066 },
    { name: '三重県（津）', shortName: '津', lat: 34.7303, lon: 136.5086 },
    { name: '滋賀県（大津）', shortName: '大津', lat: 35.0045, lon: 135.8686 },
    { name: '京都府（京都）', shortName: '京都', lat: 35.0116, lon: 135.7681 },
    { name: '大阪府（大阪）', shortName: '大阪', lat: 34.6937, lon: 135.5023 },
    { name: '兵庫県（神戸）', shortName: '神戸', lat: 34.6901, lon: 135.1955 },
    { name: '奈良県（奈良）', shortName: '奈良', lat: 34.6851, lon: 135.8048 },
    { name: '和歌山県（和歌山）', shortName: '和歌山', lat: 34.226, lon: 135.1675 },
    { name: '鳥取県（鳥取）', shortName: '鳥取', lat: 35.5039, lon: 134.2383 },
    { name: '島根県（松江）', shortName: '松江', lat: 35.4723, lon: 133.0505 },
    { name: '岡山県（岡山）', shortName: '岡山', lat: 34.6618, lon: 133.9344 },
    { name: '広島県（広島）', shortName: '広島', lat: 34.3853, lon: 132.4553 },
    { name: '山口県（山口）', shortName: '山口', lat: 34.1859, lon: 131.4714 },
    { name: '徳島県（徳島）', shortName: '徳島', lat: 34.0658, lon: 134.5593 },
    { name: '香川県（高松）', shortName: '高松', lat: 34.3401, lon: 134.0434 },
    { name: '愛媛県（松山）', shortName: '松山', lat: 33.8416, lon: 132.7657 },
    { name: '高知県（高知）', shortName: '高知', lat: 33.5597, lon: 133.5311 },
    { name: '福岡県（福岡）', shortName: '福岡', lat: 33.5902, lon: 130.4017 },
    { name: '佐賀県（佐賀）', shortName: '佐賀', lat: 33.2494, lon: 130.2988 },
    { name: '長崎県（長崎）', shortName: '長崎', lat: 32.7503, lon: 129.8777 },
    { name: '熊本県（熊本）', shortName: '熊本', lat: 32.8031, lon: 130.7079 },
    { name: '大分県（大分）', shortName: '大分', lat: 33.2382, lon: 131.6126 },
    { name: '宮崎県（宮崎）', shortName: '宮崎', lat: 31.9077, lon: 131.4202 },
    { name: '鹿児島県（鹿児島）', shortName: '鹿児島', lat: 31.5966, lon: 130.5571 },
    { name: '沖縄県（那覇）', shortName: '那覇', lat: 26.2124, lon: 127.6809 }
  ];

  const MAJOR_CITY_NAMES = [
    '札幌', '仙台', '東京', '横浜', '新潟', '金沢', '名古屋',
    '京都', '大阪', '神戸', '広島', '高松', '福岡', '鹿児島', '那覇'
  ];

  const HOURLY_STRIP_HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

  const SVG_W = 360;
  const SVG_H = 156;
  const PAD_LEFT = 30;
  const PAD_RIGHT = 28;
  const PAD_TOP = 22;
  const PAD_BOTTOM = 22;

  const state = {
    inFlight: false,
    abortCtrl: null,
    selectedHour: null,
    chartMeta: null,
    lastData: null,
    lastLocation: null,
    lastFetchedAt: 0,
    offline: false,
    modalInitialized: false,
    searchAbortCtrl: null,
    chartBound: false,
    dragging: false,
    lastError: ''
  };

  function escHtml(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getTodayLocalDateStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function formatTimeHHMM(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '';
    const d = new Date(n);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatTemp(val, digits) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '--';
    const d = digits != null ? digits : 0;
    const fixed = d > 0 ? n.toFixed(d) : String(Math.round(n));
    return fixed === '-0' || fixed === '-0.0' ? (d > 0 ? '0.0' : '0') : fixed;
  }

  function formatPrecip(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return '0.0';
    if (n === 0) return '0';
    return n < 10 ? n.toFixed(1) : String(Math.round(n));
  }

  function coordKey(loc) {
    return `${Number(loc.lat).toFixed(2)},${Number(loc.lon).toFixed(2)}`;
  }

  function normalizeLocation(raw) {
    if (!raw) return null;
    let obj = raw;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      try {
        obj = JSON.parse(trimmed);
      } catch (_) {
        return null;
      }
    }
    if (!obj || typeof obj !== 'object') return null;
    const name = String(obj.name || '').trim().slice(0, 40);
    const lat = Number(obj.lat);
    const lon = Number(obj.lon);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return {
      name,
      lat: Math.round(lat * 10000) / 10000,
      lon: Math.round(lon * 10000) / 10000
    };
  }

  function getSavedLocation() {
    try {
      const raw = localStorage.getItem(LOCATION_PREF_KEY);
      const parsed = normalizeLocation(raw);
      if (parsed) return parsed;
    } catch (_) { }
    return { ...DEFAULT_LOCATION };
  }

  function saveLocation(loc) {
    const norm = normalizeLocation(loc);
    if (!norm) return null;
    try {
      localStorage.setItem(LOCATION_PREF_KEY, JSON.stringify(norm));
    } catch (_) { }
    if (typeof window.touchAppPrefKey === 'function') {
      try { window.touchAppPrefKey(LOCATION_PREF_KEY); } catch (_) { }
    }
    return norm;
  }

  function readCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object' || !obj.payload) return null;
      return obj;
    } catch (_) {
      return null;
    }
  }

  function writeCache(entry) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
    } catch (_) { }
  }

  function getWeatherInfo(code, isDay) {
    const c = Number(code);
    const night = isDay === 0 || isDay === false;
    if (c === 0) return { label: '快晴', icon: night ? '🌙' : '☀️' };
    if (c === 1) return { label: '晴れ', icon: night ? '🌙' : '🌤️' };
    if (c === 2) return { label: '薄曇り', icon: '⛅' };
    if (c === 3) return { label: 'くもり', icon: '☁️' };
    if (c === 45 || c === 48) return { label: '霧', icon: '🌫️' };
    if (c === 51 || c === 53) return { label: '霧雨', icon: '🌦️' };
    if (c === 55 || c === 56 || c === 57) return { label: '強い霧雨', icon: '🌦️' };
    if (c === 61) return { label: '小雨', icon: '🌦️' };
    if (c === 63) return { label: '雨', icon: '🌧️' };
    if (c === 65) return { label: '大雨', icon: '🌧️' };
    if (c === 66 || c === 67) return { label: 'みぞれ', icon: '🌨️' };
    if (c === 71) return { label: '小雪', icon: '🌨️' };
    if (c === 73) return { label: '雪', icon: '❄️' };
    if (c === 75 || c === 77) return { label: '大雪', icon: '❄️' };
    if (c === 80 || c === 81) return { label: 'にわか雨', icon: '🌦️' };
    if (c === 82) return { label: '激しい雨', icon: '🌧️' };
    if (c === 85 || c === 86) return { label: 'にわか雪', icon: '🌨️' };
    if (c === 95 || c === 96 || c === 99) return { label: '雷雨', icon: '⛈️' };
    return { label: '晴れ', icon: night ? '🌙' : '🌤️' };
  }

  function buildForecastUrl(loc) {
    const params = new URLSearchParams({
      latitude: String(loc.lat),
      longitude: String(loc.lon),
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day',
      hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
      timezone: 'auto',
      forecast_days: '2'
    });
    return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  }

  function extractTodayForecast(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const daily = raw.daily || {};
    const hourly = raw.hourly || {};
    const current = raw.current || {};
    const dateStr = (Array.isArray(daily.time) && daily.time[0])
      ? String(daily.time[0]).slice(0, 10)
      : getTodayLocalDateStr();

    const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
    const hTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
    const hPrecips = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
    const hProbs = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
    const hCodes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];

    const byHour = new Map();
    for (let i = 0; i < hTimes.length; i++) {
      const t = String(hTimes[i] || '');
      if (!t.startsWith(dateStr + 'T')) continue;
      const hr = parseInt(t.slice(11, 13), 10);
      if (!Number.isFinite(hr) || hr < 0 || hr > 23) continue;
      byHour.set(hr, {
        hour: hr,
        time: t,
        temp: Number.isFinite(Number(hTemps[i])) ? Number(hTemps[i]) : null,
        precip: Number.isFinite(Number(hPrecips[i])) ? Math.max(0, Number(hPrecips[i])) : 0,
        prob: Number.isFinite(Number(hProbs[i])) ? Math.max(0, Math.min(100, Math.round(Number(hProbs[i])))) : null,
        code: Number.isFinite(Number(hCodes[i])) ? Number(hCodes[i]) : 0
      });
    }

    let hours = [];
    if (byHour.size >= 12) {
      let lastKnownTemp = null;
      for (let hr = 0; hr < 24; hr++) {
        const hit = byHour.get(hr);
        if (hit && hit.temp != null) lastKnownTemp = hit.temp;
        hours.push(hit || {
          hour: hr,
          time: `${dateStr}T${pad2(hr)}:00`,
          temp: lastKnownTemp,
          precip: 0,
          prob: null,
          code: 0
        });
      }
    } else if (hTimes.length > 0) {
      const take = Math.min(24, hTimes.length);
      for (let i = 0; i < take; i++) {
        const t = String(hTimes[i] || '');
        const hr = parseInt(t.slice(11, 13), 10);
        hours.push({
          hour: Number.isFinite(hr) ? hr : i,
          time: t,
          temp: Number.isFinite(Number(hTemps[i])) ? Number(hTemps[i]) : null,
          precip: Number.isFinite(Number(hPrecips[i])) ? Math.max(0, Number(hPrecips[i])) : 0,
          prob: Number.isFinite(Number(hProbs[i])) ? Math.max(0, Math.min(100, Math.round(Number(hProbs[i])))) : null,
          code: Number.isFinite(Number(hCodes[i])) ? Number(hCodes[i]) : 0
        });
      }
    }

    const validTemps = hours.map((h) => h.temp).filter((v) => Number.isFinite(v));
    if (!validTemps.length) return null;

    // 欠損気温を直近値で補間
    const firstValidTemp = validTemps[0];
    let carry = firstValidTemp;
    hours = hours.map((h) => {
      if (Number.isFinite(h.temp)) {
        carry = h.temp;
        return h;
      }
      return { ...h, temp: carry };
    });

    const dailyMax = Array.isArray(daily.temperature_2m_max) && Number.isFinite(Number(daily.temperature_2m_max[0]))
      ? Number(daily.temperature_2m_max[0])
      : Math.max(...validTemps);
    const dailyMin = Array.isArray(daily.temperature_2m_min) && Number.isFinite(Number(daily.temperature_2m_min[0]))
      ? Number(daily.temperature_2m_min[0])
      : Math.min(...validTemps);
    const precipSum = Array.isArray(daily.precipitation_sum) && Number.isFinite(Number(daily.precipitation_sum[0]))
      ? Math.max(0, Number(daily.precipitation_sum[0]))
      : hours.reduce((acc, h) => acc + (h.precip || 0), 0);
    const probMaxHourly = hours.reduce((acc, h) => (h.prob != null && h.prob > acc ? h.prob : acc), 0);
    const probMax = Array.isArray(daily.precipitation_probability_max) && Number.isFinite(Number(daily.precipitation_probability_max[0]))
      ? Math.max(0, Math.min(100, Math.round(Number(daily.precipitation_probability_max[0]))))
      : probMaxHourly;

    const currentTimeStr = String(current.time || '');
    const parsedCurHour = parseInt(currentTimeStr.slice(11, 13), 10);
    const nowHour = (Number.isFinite(parsedCurHour) && parsedCurHour >= 0 && parsedCurHour <= 23)
      ? parsedCurHour
      : new Date().getHours();

    return {
      dateStr,
      nowHour,
      current: {
        temp: Number.isFinite(Number(current.temperature_2m)) ? Number(current.temperature_2m) : hours[Math.min(nowHour, hours.length - 1)].temp,
        apparent: Number.isFinite(Number(current.apparent_temperature)) ? Number(current.apparent_temperature) : null,
        humidity: Number.isFinite(Number(current.relative_humidity_2m)) ? Math.round(Number(current.relative_humidity_2m)) : null,
        precip: Number.isFinite(Number(current.precipitation)) ? Math.max(0, Number(current.precipitation)) : 0,
        wind: Number.isFinite(Number(current.wind_speed_10m)) ? Number(current.wind_speed_10m) : null,
        code: Number.isFinite(Number(current.weather_code)) ? Number(current.weather_code) : hours[Math.min(nowHour, hours.length - 1)].code,
        isDay: current.is_day != null ? Number(current.is_day) : 1
      },
      daily: {
        maxTemp: dailyMax,
        minTemp: dailyMin,
        precipSum,
        probMax,
        code: Array.isArray(daily.weather_code) && Number.isFinite(Number(daily.weather_code[0]))
          ? Number(daily.weather_code[0])
          : (hours[12] ? hours[12].code : 0)
      },
      hours
    };
  }

  function buildSmoothPath(points) {
    if (!points.length) return '';
    if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }

  function buildComboChartSvg(model, opts) {
    const options = opts || {};
    const hours = Array.isArray(model && model.hours) ? model.hours : [];
    if (!hours.length) return { svg: '', meta: null };

    const plotW = SVG_W - PAD_LEFT - PAD_RIGHT;
    const plotH = SVG_H - PAD_TOP - PAD_BOTTOM;
    const baseBottom = PAD_TOP + plotH;
    const n = hours.length;
    const stepX = n > 1 ? plotW / (n - 1) : plotW;

    const temps = hours.map((h) => Number(h.temp));
    let rawMin = Math.min(...temps);
    let rawMax = Math.max(...temps);
    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
      rawMin = 0;
      rawMax = 10;
    }
    const rawSpan = rawMax - rawMin;
    let tMin = Math.floor(rawMin - Math.max(1, rawSpan * 0.16));
    let tMax = Math.ceil(rawMax + Math.max(1, rawSpan * 0.22));
    if (tMax - tMin < 4) {
      const mid = (tMax + tMin) / 2;
      tMin = Math.floor(mid - 2);
      tMax = Math.ceil(mid + 2);
    }
    const tSpan = Math.max(1, tMax - tMin);

    const precips = hours.map((h) => Math.max(0, Number(h.precip) || 0));
    const maxPrecip = Math.max(...precips);
    const pScaleMax = Math.max(2, Math.ceil(maxPrecip * 1.25));
    const pMaxBarH = plotH * 0.55;

    const xOf = (idx) => PAD_LEFT + idx * stepX;
    const yTempOf = (t) => PAD_TOP + ((tMax - t) / tSpan) * plotH;
    const yPrecipH = (p) => Math.min(pMaxBarH, (Math.max(0, p) / pScaleMax) * pMaxBarH);

    const points = hours.map((h, i) => ({
      x: xOf(i),
      y: yTempOf(Number(h.temp)),
      hour: h.hour != null ? h.hour : i,
      temp: Number(h.temp),
      precip: Math.max(0, Number(h.precip) || 0),
      prob: h.prob
    }));

    const linePath = buildSmoothPath(points);
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${baseBottom.toFixed(1)} L ${points[0].x.toFixed(1)} ${baseBottom.toFixed(1)} Z`;

    // グリッド（上限・中央・下限）
    const tMid = Math.round((tMin + tMax) / 2);
    const gridLevels = [
      { val: tMax, y: PAD_TOP },
      { val: tMid, y: PAD_TOP + plotH / 2 },
      { val: tMin, y: baseBottom }
    ];

    const gridSvg = gridLevels.map((g) => (
      `<line x1="${PAD_LEFT}" y1="${g.y.toFixed(1)}" x2="${SVG_W - PAD_RIGHT}" y2="${g.y.toFixed(1)}" class="home-wx-grid-line" />`
      + `<text x="${PAD_LEFT - 5}" y="${(g.y + 3.5).toFixed(1)}" text-anchor="end" class="home-wx-axis-label">${Math.round(g.val)}°</text>`
    )).join('');

    // 右軸（降水量目安）
    const rightAxisSvg = [
      { label: `${pScaleMax}mm`, y: baseBottom - pMaxBarH },
      { label: '0', y: baseBottom }
    ].map((g) => (
      `<text x="${SVG_W - PAD_RIGHT + 4}" y="${(g.y + 3).toFixed(1)}" text-anchor="start" class="home-wx-axis-label home-wx-axis-precip">${escHtml(g.label)}</text>`
    )).join('');

    // 降水量バー（下層）
    const barW = Math.max(4, Math.min(10, stepX * 0.62));
    let peakPrecipIdx = -1;
    let peakPrecipVal = 0;
    const barsSvg = points.map((pt, i) => {
      if (pt.precip <= 0) return '';
      if (pt.precip > peakPrecipVal) {
        peakPrecipVal = pt.precip;
        peakPrecipIdx = i;
      }
      const h = Math.max(2.5, yPrecipH(pt.precip));
      const x = pt.x - barW / 2;
      const y = baseBottom - h;
      const active = options.selectedHour === pt.hour ? ' is-active' : '';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" class="home-wx-rain-bar${active}" />`;
    }).join('');

    let peakPrecipLabelSvg = '';
    if (peakPrecipIdx >= 0 && peakPrecipVal > 0) {
      const pp = points[peakPrecipIdx];
      const barH = Math.max(2.5, yPrecipH(pp.precip));
      const labelY = Math.max(PAD_TOP + 8, baseBottom - barH - 4);
      const anchor = peakPrecipIdx <= 1 ? 'start' : (peakPrecipIdx >= n - 2 ? 'end' : 'middle');
      peakPrecipLabelSvg = `<text x="${pp.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="${anchor}" class="home-wx-peak-rain">${formatPrecip(peakPrecipVal)}mm</text>`;
    }

    // 最高 / 最低気温インデックス
    let maxIdx = 0;
    let minIdx = 0;
    for (let i = 1; i < points.length; i++) {
      if (points[i].temp > points[maxIdx].temp) maxIdx = i;
      if (points[i].temp < points[minIdx].temp) minIdx = i;
    }

    const tempAnchor = (idx) => (idx <= 1 ? 'start' : (idx >= n - 2 ? 'end' : 'middle'));
    const tempXShift = (idx) => {
      if (idx <= 1) return points[idx].x - 2;
      if (idx >= n - 2) return points[idx].x + 2;
      return points[idx].x;
    };

    const maxPt = points[maxIdx];
    const minPt = points[minIdx];
    const maxLabelY = Math.max(PAD_TOP - 6, maxPt.y - 8);
    const minLabelY = Math.min(baseBottom - 3, minPt.y + 13);

    const extLabelsSvg = maxIdx === minIdx
      ? `<circle cx="${maxPt.x.toFixed(1)}" cy="${maxPt.y.toFixed(1)}" r="3.2" class="home-wx-dot-max" />`
        + `<text x="${tempXShift(maxIdx).toFixed(1)}" y="${maxLabelY.toFixed(1)}" text-anchor="${tempAnchor(maxIdx)}" class="home-wx-label-max">${formatTemp(maxPt.temp, 0)}°</text>`
      : `<circle cx="${maxPt.x.toFixed(1)}" cy="${maxPt.y.toFixed(1)}" r="3.2" class="home-wx-dot-max" />`
        + `<text x="${tempXShift(maxIdx).toFixed(1)}" y="${maxLabelY.toFixed(1)}" text-anchor="${tempAnchor(maxIdx)}" class="home-wx-label-max">${formatTemp(maxPt.temp, 0)}°</text>`
        + `<circle cx="${minPt.x.toFixed(1)}" cy="${minPt.y.toFixed(1)}" r="3.2" class="home-wx-dot-min" />`
        + `<text x="${tempXShift(minIdx).toFixed(1)}" y="${minLabelY.toFixed(1)}" text-anchor="${tempAnchor(minIdx)}" class="home-wx-label-min">${formatTemp(minPt.temp, 0)}°</text>`;

    // X軸時刻ラベル
    const xLabelsSvg = [0, 3, 6, 9, 12, 15, 18, 21].map((hr) => {
      const idx = points.findIndex((p) => p.hour === hr);
      if (idx < 0) return '';
      const anchor = hr === 0 ? 'start' : 'middle';
      return `<text x="${points[idx].x.toFixed(1)}" y="${SVG_H - 5}" text-anchor="${anchor}" class="home-wx-axis-label">${hr}</text>`;
    }).join('');

    // 現在時刻ライン & 選択ライン
    const nowHour = Number.isFinite(model.nowHour) ? model.nowHour : new Date().getHours();
    const nowIdx = points.findIndex((p) => p.hour === nowHour);
    let nowGuideSvg = '';
    if (nowIdx >= 0) {
      const np = points[nowIdx];
      nowGuideSvg = `<line x1="${np.x.toFixed(1)}" y1="${PAD_TOP}" x2="${np.x.toFixed(1)}" y2="${baseBottom}" class="home-wx-now-line" />`
        + `<circle cx="${np.x.toFixed(1)}" cy="${np.y.toFixed(1)}" r="3.5" class="home-wx-now-dot" />`;
    }

    const activeHour = Number.isFinite(options.selectedHour) ? options.selectedHour : nowHour;
    const selIdx = points.findIndex((p) => p.hour === activeHour);
    let selGuideSvg = '';
    if (selIdx >= 0) {
      const sp = points[selIdx];
      const isUserSel = options.selectedHour != null;
      selGuideSvg = `<line x1="${sp.x.toFixed(1)}" y1="${PAD_TOP}" x2="${sp.x.toFixed(1)}" y2="${baseBottom}" class="home-wx-sel-line${isUserSel ? ' is-user' : ''}" />`
        + `<circle cx="${sp.x.toFixed(1)}" cy="${sp.y.toFixed(1)}" r="${isUserSel ? '5' : '4'}" class="home-wx-sel-dot${isUserSel ? ' is-user' : ''}" />`;
    }

    // 凡例
    const legendSvg = (
      `<g class="home-wx-legend">`
      + `<line x1="${PAD_LEFT}" y1="9" x2="${PAD_LEFT + 11}" y2="9" class="home-wx-temp-line-swatch" />`
      + `<text x="${PAD_LEFT + 15}" y="12" class="home-wx-legend-text">気温 (°C)</text>`
      + `<rect x="${PAD_LEFT + 62}" y="5" width="7" height="8" rx="1.5" class="home-wx-rain-swatch" />`
      + `<text x="${PAD_LEFT + 73}" y="12" class="home-wx-legend-text">降水量 (mm)</text>`
      + `</g>`
    );

    const svg = [
      `<svg viewBox="0 0 ${SVG_W} ${SVG_H}" class="home-wx-svg" role="img" aria-label="今日の気温と降水量の推移グラフ">`,
      '<defs>',
      '<linearGradient id="homeWxTempGrad" x1="0" y1="0" x2="0" y2="1">',
      '<stop offset="0%" class="home-wx-grad-top" />',
      '<stop offset="100%" class="home-wx-grad-bottom" />',
      '</linearGradient>',
      '</defs>',
      legendSvg,
      gridSvg,
      rightAxisSvg,
      barsSvg,
      `<path d="${areaPath}" fill="url(#homeWxTempGrad)" />`,
      `<path d="${linePath}" fill="none" class="home-wx-temp-line" />`,
      nowGuideSvg,
      extLabelsSvg,
      peakPrecipLabelSvg,
      selGuideSvg,
      xLabelsSvg,
      '</svg>'
    ].join('');

    return {
      svg,
      meta: {
        hours,
        points,
        stepX,
        padLeft: PAD_LEFT,
        padRight: PAD_RIGHT,
        plotW,
        svgW: SVG_W
      }
    };
  }

  function updateInspector(model) {
    const el = document.getElementById('home-weather-inspector');
    if (!el || !model || !Array.isArray(model.hours) || !model.hours.length) return;
    const activeHour = Number.isFinite(state.selectedHour) ? state.selectedHour : model.nowHour;
    const item = model.hours.find((h) => h.hour === activeHour) || model.hours[0];
    const isNow = activeHour === model.nowHour;
    const isDay = item.hour >= 6 && item.hour < 18 ? 1 : 0;
    const info = getWeatherInfo(item.code, isDay);
    const probText = item.prob != null ? `${item.prob}%` : '--';
    const precipVal = Number(item.precip) || 0;
    const precipClass = precipVal > 0 ? ' is-rain' : '';

    el.innerHTML = [
      `<span class="home-wx-insp-time">${pad2(item.hour)}:00${isNow ? ' <em class="home-wx-insp-now">現在</em>' : ''}</span>`,
      `<span class="home-wx-insp-cond">${escHtml(info.icon)} ${escHtml(info.label)}</span>`,
      `<span class="home-wx-insp-temp">${formatTemp(item.temp, 1)}°</span>`,
      `<span class="home-wx-insp-rain${precipClass}">💧 ${formatPrecip(precipVal)}mm · ${escHtml(probText)}</span>`
    ].join('');
  }

  function renderHourlyStrip(model) {
    const strip = document.getElementById('home-weather-hourly-strip');
    if (!strip || !model || !Array.isArray(model.hours) || !model.hours.length) return;
    const activeHour = Number.isFinite(state.selectedHour) ? state.selectedHour : model.nowHour;

    strip.innerHTML = HOURLY_STRIP_HOURS.map((hr) => {
      const item = model.hours.find((h) => h.hour === hr) || model.hours[Math.min(hr, model.hours.length - 1)];
      if (!item) return '';
      const isDay = hr >= 6 && hr < 18 ? 1 : 0;
      const info = getWeatherInfo(item.code, isDay);
      const isNow = hr === model.nowHour;
      const isActive = hr === activeHour;
      const probNum = item.prob != null ? item.prob : null;
      const probHigh = probNum != null && probNum >= 30;
      const precipVal = Number(item.precip) || 0;
      const cls = [
        'home-wx-hour-cell',
        isActive ? 'is-active' : '',
        isNow ? 'is-now' : ''
      ].filter(Boolean).join(' ');
      return [
        `<button type="button" class="${cls}" data-wx-hour="${hr}" aria-label="${hr}時の天気 ${escHtml(info.label)} ${formatTemp(item.temp, 0)}度 降水確率${probNum != null ? probNum + '%' : '不明'}">`,
        `<span class="home-wx-hour-t">${hr}時</span>`,
        `<span class="home-wx-hour-icon" aria-hidden="true">${escHtml(info.icon)}</span>`,
        `<span class="home-wx-hour-temp">${formatTemp(item.temp, 0)}°</span>`,
        `<span class="home-wx-hour-prob${probHigh ? ' is-wet' : ''}">${probNum != null ? probNum + '%' : '--'}</span>`,
        precipVal > 0 ? `<span class="home-wx-hour-mm">${formatPrecip(precipVal)}</span>` : '<span class="home-wx-hour-mm is-zero">·</span>',
        '</button>'
      ].join('');
    }).join('');

    strip.querySelectorAll('[data-wx-hour]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hr = parseInt(btn.getAttribute('data-wx-hour'), 10);
        if (!Number.isFinite(hr)) return;
        selectHour(hr);
      });
    });
  }

  function renderChartOnly(model) {
    const chartWrap = document.getElementById('home-weather-chart');
    if (!chartWrap || !model) return;
    const built = buildComboChartSvg(model, { selectedHour: state.selectedHour });
    chartWrap.innerHTML = built.svg;
    state.chartMeta = built.meta;
  }

  function selectHour(hr) {
    if (!state.lastData || !Number.isFinite(hr)) return;
    const clamped = Math.max(0, Math.min(23, Math.round(hr)));
    if (state.selectedHour === clamped) return;
    state.selectedHour = clamped;
    updateInspector(state.lastData);
    renderChartOnly(state.lastData);
    renderHourlyStrip(state.lastData);
  }

  function pickHourFromClientX(clientX) {
    const chartWrap = document.getElementById('home-weather-chart');
    if (!chartWrap || !state.chartMeta) return null;
    const svg = chartWrap.querySelector('svg');
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect || rect.width <= 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * state.chartMeta.svgW;
    const rel = (svgX - state.chartMeta.padLeft) / Math.max(1, state.chartMeta.plotW);
    const n = state.chartMeta.hours.length;
    const idx = Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1))));
    const item = state.chartMeta.hours[idx];
    return item && Number.isFinite(item.hour) ? item.hour : idx;
  }

  function bindChartPointerEvents() {
    if (state.chartBound) return;
    const chartWrap = document.getElementById('home-weather-chart');
    if (!chartWrap) return;
    state.chartBound = true;

    chartWrap.addEventListener('pointerdown', (e) => {
      if (!state.lastData) return;
      state.dragging = true;
      const hr = pickHourFromClientX(e.clientX);
      if (hr != null) selectHour(hr);
      try { chartWrap.setPointerCapture(e.pointerId); } catch (_) { }
    });
    chartWrap.addEventListener('pointermove', (e) => {
      if (!state.dragging || !state.lastData) return;
      const hr = pickHourFromClientX(e.clientX);
      if (hr != null) selectHour(hr);
    });
    const endDrag = () => { state.dragging = false; };
    chartWrap.addEventListener('pointerup', endDrag);
    chartWrap.addEventListener('pointercancel', endDrag);
    chartWrap.addEventListener('pointerleave', endDrag);
  }

  function setRefreshingUi(active) {
    const btn = document.getElementById('home-weather-refresh-btn');
    if (btn) {
      btn.classList.toggle('is-spinning', !!active);
      btn.disabled = !!active;
    }
  }

  function renderHeader(loc, fetchedAt, isOffline) {
    const locBtn = document.getElementById('home-weather-loc-btn');
    if (locBtn) {
      const nameSpan = locBtn.querySelector('.home-wx-loc-name');
      if (nameSpan) nameSpan.textContent = loc ? loc.name : DEFAULT_LOCATION.name;
      else locBtn.textContent = `📍 ${loc ? loc.name : DEFAULT_LOCATION.name} ▾`;
    }
    const updatedEl = document.getElementById('home-weather-updated');
    if (updatedEl) {
      const t = formatTimeHHMM(fetchedAt);
      if (isOffline && t) {
        updatedEl.textContent = `オフライン (${t})`;
        updatedEl.classList.add('is-offline');
      } else if (t) {
        updatedEl.textContent = `${t}更新`;
        updatedEl.classList.remove('is-offline');
      } else {
        updatedEl.textContent = '';
        updatedEl.classList.remove('is-offline');
      }
    }
  }

  function renderSummary(model) {
    const el = document.getElementById('home-weather-summary');
    if (!el || !model) return;
    const cur = model.current || {};
    const daily = model.daily || {};
    const info = getWeatherInfo(cur.code, cur.isDay);
    const apparentText = cur.apparent != null ? `体感 ${formatTemp(cur.apparent, 0)}°` : '';
    const humidityText = cur.humidity != null ? `湿度 ${cur.humidity}%` : '';
    const metaSub = [apparentText, humidityText].filter(Boolean).join(' · ');

    el.innerHTML = [
      '<div class="home-wx-cur">',
      `<span class="home-wx-cur-icon" aria-hidden="true">${escHtml(info.icon)}</span>`,
      '<div class="home-wx-cur-text">',
      `<span class="home-wx-cur-temp">${formatTemp(cur.temp, 1)}<span class="home-wx-deg">°</span></span>`,
      `<span class="home-wx-cur-label">${escHtml(info.label)}</span>`,
      '</div>',
      '</div>',
      '<div class="home-wx-badges">',
      `<div class="home-wx-badge-row"><span class="home-wx-hi">最高 ${formatTemp(daily.maxTemp, 0)}°</span><span class="home-wx-sep">/</span><span class="home-wx-lo">最低 ${formatTemp(daily.minTemp, 0)}°</span></div>`,
      `<div class="home-wx-badge-row"><span class="home-wx-rain-meta">降水 ${formatPrecip(daily.precipSum)}mm</span><span class="home-wx-sep">/</span><span class="home-wx-prob-meta">確率 ${daily.probMax}%</span></div>`,
      metaSub ? `<div class="home-wx-badge-sub">${escHtml(metaSub)}</div>` : '',
      '</div>'
    ].join('');
  }

  function showWeatherStatus(msg, opts) {
    const statusEl = document.getElementById('home-weather-status');
    const contentEl = document.getElementById('home-weather-content');
    const options = opts || {};
    if (contentEl && options.hideContent) {
      contentEl.classList.add('hidden');
    } else if (contentEl) {
      contentEl.classList.remove('hidden');
    }
    if (!statusEl) return;
    if (!msg) {
      statusEl.classList.add('hidden');
      statusEl.innerHTML = '';
      return;
    }
    statusEl.classList.remove('hidden');
    const retryBtn = options.retry
      ? '<button type="button" class="home-wx-retry-btn" id="home-weather-retry-btn">再試行</button>'
      : '';
    statusEl.innerHTML = `<span class="home-wx-status-msg">${escHtml(msg)}</span>${retryBtn}`;
    if (options.retry) {
      const btn = document.getElementById('home-weather-retry-btn');
      if (btn) btn.addEventListener('click', () => refreshHomeWeatherWidget());
    }
  }

  function paintForecast(loc, model, fetchedAt, isOffline) {
    state.lastData = model;
    state.lastLocation = loc;
    state.lastFetchedAt = fetchedAt;
    state.offline = !!isOffline;
    if (state.selectedHour == null || state.selectedHour < 0 || state.selectedHour > 23) {
      state.selectedHour = null;
    }
    renderHeader(loc, fetchedAt, isOffline);
    renderSummary(model);
    updateInspector(model);
    renderChartOnly(model);
    renderHourlyStrip(model);
    bindChartPointerEvents();
    showWeatherStatus('', { hideContent: false });
  }

  function isWidgetHidden() {
    if (document.documentElement.classList.contains('hide-tool-weather')) return true;
    const card = document.getElementById('home-weather-card');
    if (!card) return true;
    if (card.classList.contains('hidden')) return true;
    return false;
  }

  async function fetchWeather(loc, opts) {
    const options = opts || {};
    if (state.inFlight && !options.abortPrevious) return;
    if (state.abortCtrl) {
      try { state.abortCtrl.abort(); } catch (_) { }
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    state.abortCtrl = ctrl;
    state.inFlight = true;
    setRefreshingUi(true);

    let timerId = null;
    if (ctrl) {
      timerId = setTimeout(() => {
        try { ctrl.abort(); } catch (_) { }
      }, FETCH_TIMEOUT_MS);
    }

    const reqKey = coordKey(loc);
    try {
      const url = buildForecastUrl(loc);
      const res = await fetch(url, {
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'error'));
      const raw = await res.json();
      const model = extractTodayForecast(raw);
      if (!model) throw new Error('天気データの解析に失敗しました');

      const nowTs = Date.now();
      state.lastError = '';
      writeCache({
        key: reqKey,
        dateStr: model.dateStr,
        fetchedAt: nowTs,
        location: loc,
        payload: raw
      });

      // リクエスト中に地域が変わっていなければ描画
      const currentKey = coordKey(getSavedLocation());
      if (currentKey === reqKey) {
        paintForecast(loc, model, nowTs, false);
      }
    } catch (err) {
      if (err && err.name === 'AbortError' && options.silentAbort) return;
      state.lastError = err ? String(err.message || err) : 'fetch error';
      const currentKey = coordKey(getSavedLocation());
      if (currentKey !== reqKey) return;

      const cache = readCache();
      const cacheModel = cache && cache.key === reqKey ? extractTodayForecast(cache.payload) : null;
      if (cacheModel) {
        paintForecast(loc, cacheModel, cache.fetchedAt, true);
      } else {
        renderHeader(loc, 0, true);
        showWeatherStatus('天気情報を取得できませんでした。通信環境をご確認ください。', {
          hideContent: true,
          retry: true
        });
      }
    } finally {
      if (timerId) clearTimeout(timerId);
      if (state.abortCtrl === ctrl) {
        state.abortCtrl = null;
        state.inFlight = false;
        setRefreshingUi(false);
      }
    }
  }

  function renderHomeWeatherWidget(opts) {
    const options = opts || {};
    const card = document.getElementById('home-weather-card');
    if (!card || isWidgetHidden()) return;

    const loc = getSavedLocation();
    const locKey = coordKey(loc);
    const todayStr = getTodayLocalDateStr();
    const cache = readCache();
    const hasMatchingCache = !!(cache && cache.key === locKey && cache.payload);
    const cachedModel = hasMatchingCache ? extractTodayForecast(cache.payload) : null;
    const isFresh = hasMatchingCache
      && cache.dateStr === todayStr
      && (Date.now() - Number(cache.fetchedAt || 0)) < CACHE_TTL_MS;

    if (options.force) {
      state.selectedHour = null;
      if (cachedModel) paintForecast(loc, cachedModel, cache.fetchedAt, false);
      else renderHeader(loc, 0, false);
      fetchWeather(loc, { abortPrevious: true });
      return;
    }

    if (cachedModel) {
      if (options.fromSync && state.lastLocation && coordKey(state.lastLocation) !== locKey) {
        state.selectedHour = null;
      }
      paintForecast(loc, cachedModel, cache.fetchedAt, false);
      if (!isFresh) {
        fetchWeather(loc);
      }
      return;
    }

    renderHeader(loc, 0, false);
    showWeatherStatus('天気データを取得中…', { hideContent: true });
    fetchWeather(loc, { abortPrevious: !!options.fromSync });
  }

  function refreshHomeWeatherWidget() {
    renderHomeWeatherWidget({ force: true });
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function findNearestPrefecture(lat, lon) {
    let best = PREFECTURE_PRESETS[12]; // 東京
    let bestDist = Infinity;
    for (let i = 0; i < PREFECTURE_PRESETS.length; i++) {
      const p = PREFECTURE_PRESETS[i];
      const d = haversineKm(lat, lon, p.lat, p.lon);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  function applyLocationChoice(loc) {
    const saved = saveLocation(loc);
    if (!saved) return;
    state.selectedHour = null;
    closeWeatherLocationModal();
    renderHomeWeatherWidget({ force: true });
  }

  function setModalMsg(msg, isError) {
    const el = document.getElementById('home-weather-loc-msg');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      el.classList.remove('is-error');
      return;
    }
    el.classList.remove('hidden');
    el.textContent = msg;
    el.classList.toggle('is-error', !!isError);
  }

  function initLocationModalOnce() {
    if (state.modalInitialized) return;
    state.modalInitialized = true;

    const citiesWrap = document.getElementById('home-weather-quick-cities');
    if (citiesWrap) {
      const cities = MAJOR_CITY_NAMES
        .map((name) => PREFECTURE_PRESETS.find((p) => p.shortName === name))
        .filter(Boolean);
      citiesWrap.innerHTML = cities.map((c) => (
        `<button type="button" class="home-wx-city-chip" data-lat="${c.lat}" data-lon="${c.lon}" data-name="${escHtml(c.shortName)}">${escHtml(c.shortName)}</button>`
      )).join('');
      citiesWrap.querySelectorAll('.home-wx-city-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          applyLocationChoice({
            name: btn.getAttribute('data-name'),
            lat: Number(btn.getAttribute('data-lat')),
            lon: Number(btn.getAttribute('data-lon'))
          });
        });
      });
    }

    const prefSelect = document.getElementById('home-weather-pref-select');
    if (prefSelect) {
      prefSelect.innerHTML = '<option value="">都道府県から選択…</option>'
        + PREFECTURE_PRESETS.map((p, idx) => `<option value="${idx}">${escHtml(p.name)}</option>`).join('');
      prefSelect.addEventListener('change', () => {
        const idx = parseInt(prefSelect.value, 10);
        if (!Number.isFinite(idx) || !PREFECTURE_PRESETS[idx]) return;
        const p = PREFECTURE_PRESETS[idx];
        prefSelect.value = '';
        applyLocationChoice({ name: p.shortName, lat: p.lat, lon: p.lon });
      });
    }

    const geoBtn = document.getElementById('home-weather-geo-btn');
    if (geoBtn) {
      geoBtn.addEventListener('click', () => {
        if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
          setModalMsg('この環境では現在地取得に対応していません。地名検索または一覧からお選びください。', true);
          return;
        }
        geoBtn.disabled = true;
        setModalMsg('現在地を取得中…', false);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            geoBtn.disabled = false;
            const lat = pos && pos.coords ? pos.coords.latitude : NaN;
            const lon = pos && pos.coords ? pos.coords.longitude : NaN;
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
              setModalMsg('位置情報を読み取れませんでした。地名検索または一覧からお選びください。', true);
              return;
            }
            const nearest = findNearestPrefecture(lat, lon);
            applyLocationChoice({
              name: `現在地（${nearest.shortName}付近）`,
              lat,
              lon
            });
          },
          (err) => {
            geoBtn.disabled = false;
            if (err && err.code === 1) {
              setModalMsg('位置情報の利用が許可されていません。地名検索または一覧からお選びください。', true);
            } else if (err && err.code === 3) {
              setModalMsg('現在地取得がタイムアウトしました。地名検索または一覧からお選びください。', true);
            } else {
              setModalMsg('現在地を取得できませんでした。地名検索または一覧からお選びください。', true);
            }
          },
          { enableHighAccuracy: false, timeout: GEO_TIMEOUT_MS, maximumAge: 300000 }
        );
      });
    }

    const searchForm = document.getElementById('home-weather-search-form');
    const searchInput = document.getElementById('home-weather-search-input');
    const resultsWrap = document.getElementById('home-weather-search-results');
    if (searchForm && searchInput && resultsWrap) {
      searchForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = String(searchInput.value || '').trim();
        if (!q) {
          setModalMsg('都市名や市区町村名を入力してください。', true);
          return;
        }
        if (state.searchAbortCtrl) {
          try { state.searchAbortCtrl.abort(); } catch (_) { }
        }
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        state.searchAbortCtrl = ctrl;
        setModalMsg('検索中…', false);
        resultsWrap.innerHTML = '';
        resultsWrap.classList.add('hidden');
        try {
          const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=ja&format=json`;
          const res = await fetch(url, {
            cache: 'no-store',
            signal: ctrl ? ctrl.signal : undefined
          });
          if (!res || !res.ok) throw new Error('search failed');
          const data = await res.json();
          const list = Array.isArray(data && data.results) ? data.results : [];
          if (!list.length) {
            setModalMsg(`「${q}」に一致する地域が見つかりませんでした。`, true);
            return;
          }
          setModalMsg('', false);
          resultsWrap.classList.remove('hidden');
          resultsWrap.innerHTML = list.map((item, i) => {
            const name = String(item.name || '');
            const sub = [item.admin1, item.country].filter(Boolean).join(' · ');
            return `<button type="button" class="home-wx-search-item" data-idx="${i}">`
              + `<span class="home-wx-search-name">${escHtml(name)}</span>`
              + (sub ? `<span class="home-wx-search-sub">${escHtml(sub)}</span>` : '')
              + `</button>`;
          }).join('');
          resultsWrap.querySelectorAll('.home-wx-search-item').forEach((btn) => {
            btn.addEventListener('click', () => {
              const item = list[parseInt(btn.getAttribute('data-idx'), 10)];
              if (!item) return;
              applyLocationChoice({
                name: String(item.name || '').slice(0, 40),
                lat: Number(item.latitude),
                lon: Number(item.longitude)
              });
            });
          });
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          setModalMsg('地域検索に失敗しました。通信環境をご確認ください。', true);
        } finally {
          if (state.searchAbortCtrl === ctrl) state.searchAbortCtrl = null;
        }
      });
    }
  }

  function highlightActiveQuickCity() {
    const loc = getSavedLocation();
    const citiesWrap = document.getElementById('home-weather-quick-cities');
    if (!citiesWrap) return;
    citiesWrap.querySelectorAll('.home-wx-city-chip').forEach((btn) => {
      const lat = Number(btn.getAttribute('data-lat'));
      const lon = Number(btn.getAttribute('data-lon'));
      const same = Math.abs(lat - loc.lat) < 0.05 && Math.abs(lon - loc.lon) < 0.05;
      btn.classList.toggle('is-active', same);
    });
  }

  function openWeatherLocationModal() {
    const modal = document.getElementById('home-weather-location-modal');
    if (!modal) return;
    initLocationModalOnce();
    setModalMsg('', false);
    const curEl = document.getElementById('home-weather-loc-current');
    if (curEl) curEl.textContent = getSavedLocation().name;
    highlightActiveQuickCity();
    const resultsWrap = document.getElementById('home-weather-search-results');
    if (resultsWrap) {
      resultsWrap.innerHTML = '';
      resultsWrap.classList.add('hidden');
    }
    const searchInput = document.getElementById('home-weather-search-input');
    if (searchInput) searchInput.value = '';
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeWeatherLocationModal() {
    const modal = document.getElementById('home-weather-location-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
  }

  window.renderHomeWeatherWidget = renderHomeWeatherWidget;
  window.refreshHomeWeatherWidget = refreshHomeWeatherWidget;
  window.openWeatherLocationModal = openWeatherLocationModal;
  window.closeWeatherLocationModal = closeWeatherLocationModal;
  window.dumpWeather = {
    getWeatherInfo,
    extractTodayForecast,
    buildComboChartSvg,
    normalizeLocation,
    findNearestPrefecture,
    PREFECTURE_PRESETS,
    DEFAULT_LOCATION
  };
})();
