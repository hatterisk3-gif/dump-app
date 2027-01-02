(function () {
  'use strict';

  const GEO_CACHE_KEY = 'dump_weather_geo_v1';
  const CACHE_KEY = 'dump_weather_cache_v1';
  const CACHE_TTL_MS = 30 * 60 * 1000;
  const GEO_CACHE_TTL_MS = 60 * 60 * 1000;
  const FETCH_TIMEOUT_MS = 10000;
  const GEO_TIMEOUT_MS = 20000;
  const REVERSE_GEO_TIMEOUT_MS = 6000;
  const GEO_MIN_APK_VERSION_CODE = 29;
  const GEO_APK_DOWNLOAD_URL = '/dump.apk?v=29';

  const HOURLY_STRIP_HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

  const SVG_W = 360;
  const SVG_H = 224;
  const PAD_LEFT = 36;
  const PAD_RIGHT = 12;
  const PLOT_INSET = 6;
  const TEMP_HEADER_Y = 12;
  const TEMP_TOP = 24;
  const TEMP_BOTTOM = 112;
  const DIVIDER_Y = 121;
  const PRECIP_HEADER_Y = 134;
  const PRECIP_TOP = 144;
  const PRECIP_BOTTOM = 200;
  const X_AXIS_Y = 216;

  const state = {
    inFlight: false,
    geoInFlight: false,
    placeInFlight: false,
    autoGeoTried: false,
    abortCtrl: null,
    selectedHour: null,
    chartMeta: null,
    lastData: null,
    lastCoords: null,
    lastFetchedAt: 0,
    offline: false,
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

  function normalizePlaceName(val) {
    return String(val == null ? '' : val).replace(/\s+/g, ' ').trim().slice(0, 40);
  }

  function normalizeCoords(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const lat = Number(raw.lat);
    const lon = Number(raw.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    const updatedAt = Number(raw.updatedAt);
    return {
      lat: Math.round(lat * 10000) / 10000,
      lon: Math.round(lon * 10000) / 10000,
      placeName: normalizePlaceName(raw.placeName),
      updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : 0
    };
  }

  function coordKey(coords) {
    return `${Number(coords.lat).toFixed(2)},${Number(coords.lon).toFixed(2)}`;
  }

  function readGeoCache() {
    try {
      const raw = localStorage.getItem(GEO_CACHE_KEY);
      if (!raw) return null;
      return normalizeCoords(JSON.parse(raw));
    } catch (_) {
      return null;
    }
  }

  function writeGeoCache(coords) {
    const prev = readGeoCache();
    const keepUpdated = Number(coords.updatedAt);
    const norm = normalizeCoords({
      lat: coords.lat,
      lon: coords.lon,
      placeName: coords.placeName != null
        ? coords.placeName
        : ((prev && coordKey(prev) === coordKey(coords)) ? prev.placeName : ''),
      updatedAt: Number.isFinite(keepUpdated) && keepUpdated > 0 ? keepUpdated : Date.now()
    });
    if (!norm) return null;
    try {
      localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(norm));
    } catch (_) { }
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

  function composePlaceLabel(pref, muni, fallback) {
    const p = normalizePlaceName(pref);
    const m = normalizePlaceName(muni);
    if (p && m) {
      if (m === p || m.includes(p)) return m;
      const joined = `${p} ${m}`;
      return joined.length <= 10 ? joined : m;
    }
    return m || p || normalizePlaceName(fallback);
  }

  function formatPlaceNameFromBigDataCloud(data) {
    if (!data || typeof data !== 'object') return '';
    const pref = String(data.principalSubdivision || '').trim();
    const city = String(data.city || '').trim();
    const locality = String(data.locality || '').trim();

    let muni = '';
    if (city && locality) {
      if (city === pref) muni = locality;
      else if (locality.includes(city)) muni = locality;
      else muni = city;
    } else {
      muni = city || locality;
    }

    return composePlaceLabel(pref, muni, data.countryName || '');
  }

  function formatPlaceNameFromNominatim(data) {
    if (!data || typeof data !== 'object') return '';
    const addr = data.address && typeof data.address === 'object' ? data.address : {};
    const pref = String(addr.province || addr.state || '').trim();
    const muni = String(addr.city || addr.ward || addr.town || addr.village || addr.county || '').trim();
    return composePlaceLabel(pref, muni, addr.country || '');
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timerId = null;
    if (ctrl) {
      timerId = setTimeout(() => {
        try { ctrl.abort(); } catch (_) { }
      }, timeoutMs);
    }
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res || !res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  }

  async function resolvePlaceName(lat, lon) {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=ja`;
    const bdc = await fetchJsonWithTimeout(bdcUrl, REVERSE_GEO_TIMEOUT_MS);
    const bdcName = formatPlaceNameFromBigDataCloud(bdc);
    if (bdcName) return bdcName;

    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}&accept-language=ja&zoom=12`;
    const nom = await fetchJsonWithTimeout(nomUrl, REVERSE_GEO_TIMEOUT_MS);
    const nomName = formatPlaceNameFromNominatim(nom);
    if (nomName) return nomName;

    return '';
  }

  async function ensurePlaceName(coords, opts) {
    const options = opts || {};
    if (!coords) return '';
    if (coords.placeName && !options.force) return coords.placeName;
    if (state.placeInFlight && !options.force) return coords.placeName || '';
    state.placeInFlight = true;
    const reqKey = coordKey(coords);
    try {
      const name = await resolvePlaceName(coords.lat, coords.lon);
      if (!name) return coords.placeName || '';
      const latest = readGeoCache();
      if (latest && coordKey(latest) === reqKey) {
        const updated = writeGeoCache({
          lat: latest.lat,
          lon: latest.lon,
          placeName: name,
          updatedAt: latest.updatedAt
        });
        if (state.lastCoords && coordKey(state.lastCoords) === reqKey) {
          state.lastCoords = updated || { ...state.lastCoords, placeName: name };
        }
        renderHeader(state.lastFetchedAt, state.offline, name);
      }
      return name;
    } finally {
      state.placeInFlight = false;
    }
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

  function buildForecastUrl(coords) {
    const params = new URLSearchParams({
      latitude: String(coords.lat),
      longitude: String(coords.lon),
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

    let carry = validTemps[0];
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

  function calcPrecipScaleMax(maxPrecip) {
    if (!Number.isFinite(maxPrecip) || maxPrecip <= 0) return 2;
    const target = maxPrecip * 1.18;
    const steps = [1, 2, 4, 6, 10, 15, 20, 30, 40, 50, 80, 100];
    for (let i = 0; i < steps.length; i++) {
      if (target <= steps[i]) return steps[i];
    }
    return Math.ceil(target / 20) * 20;
  }

  function formatPrecipAxisTick(val, isTop) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '0';
    const text = Number.isInteger(n) ? String(n) : n.toFixed(1);
    return isTop ? `${text}mm` : text;
  }

  function buildComboChartSvg(model, opts) {
    const options = opts || {};
    const hours = Array.isArray(model && model.hours) ? model.hours : [];
    if (!hours.length) return { svg: '', meta: null };

    const outerPlotW = SVG_W - PAD_LEFT - PAD_RIGHT;
    const dataX0 = PAD_LEFT + PLOT_INSET;
    const innerPlotW = outerPlotW - PLOT_INSET * 2;
    const tempPlotH = TEMP_BOTTOM - TEMP_TOP;
    const precipPlotH = PRECIP_BOTTOM - PRECIP_TOP;
    const n = hours.length;
    const stepX = n > 1 ? innerPlotW / (n - 1) : innerPlotW;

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
    const pScaleMax = calcPrecipScaleMax(maxPrecip);
    const totalPrecip = (model.daily && Number.isFinite(Number(model.daily.precipSum)))
      ? Math.max(0, Number(model.daily.precipSum))
      : precips.reduce((a, b) => a + b, 0);

    const xOf = (idx) => dataX0 + idx * stepX;
    const yTempOf = (t) => TEMP_TOP + ((tMax - t) / tSpan) * tempPlotH;
    const yPrecipH = (p) => Math.min(precipPlotH, (Math.max(0, p) / pScaleMax) * precipPlotH);

    const points = hours.map((h, i) => ({
      x: xOf(i),
      y: yTempOf(Number(h.temp)),
      hour: h.hour != null ? h.hour : i,
      temp: Number(h.temp),
      precip: Math.max(0, Number(h.precip) || 0),
      prob: h.prob
    }));

    const linePath = buildSmoothPath(points);
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${TEMP_BOTTOM.toFixed(1)} L ${points[0].x.toFixed(1)} ${TEMP_BOTTOM.toFixed(1)} Z`;

    const tMid = Math.round((tMin + tMax) / 2);
    const tempGridLevels = [
      { val: tMax, y: TEMP_TOP },
      { val: tMid, y: TEMP_TOP + tempPlotH / 2 },
      { val: tMin, y: TEMP_BOTTOM }
    ];

    const tempGridSvg = tempGridLevels.map((g) => (
      `<line x1="${PAD_LEFT}" y1="${g.y.toFixed(1)}" x2="${SVG_W - PAD_RIGHT}" y2="${g.y.toFixed(1)}" class="home-wx-grid-line" />`
      + `<text x="${PAD_LEFT - 5}" y="${(g.y + 3).toFixed(1)}" text-anchor="end" class="home-wx-axis-label">${Math.round(g.val)}°</text>`
    )).join('');

    const dividerSvg = `<line x1="${PAD_LEFT}" y1="${DIVIDER_Y}" x2="${SVG_W - PAD_RIGHT}" y2="${DIVIDER_Y}" class="home-wx-panel-divider" />`;

    const precipGridSvg = [
      { label: formatPrecipAxisTick(pScaleMax, true), y: PRECIP_TOP, cls: 'home-wx-grid-line' },
      { label: formatPrecipAxisTick(pScaleMax / 2, false), y: PRECIP_TOP + precipPlotH / 2, cls: 'home-wx-grid-line' },
      { label: '0', y: PRECIP_BOTTOM, cls: 'home-wx-rain-baseline' }
    ].map((g) => (
      `<line x1="${PAD_LEFT}" y1="${g.y.toFixed(1)}" x2="${SVG_W - PAD_RIGHT}" y2="${g.y.toFixed(1)}" class="${g.cls}" />`
      + `<text x="${PAD_LEFT - 5}" y="${(g.y + 3).toFixed(1)}" text-anchor="end" class="home-wx-axis-label home-wx-axis-precip">${escHtml(g.label)}</text>`
    )).join('');

    const precipBgSvg = `<rect x="${PAD_LEFT}" y="${PRECIP_TOP}" width="${outerPlotW}" height="${precipPlotH}" rx="4" class="home-wx-precip-bg" />`;

    const barW = Math.max(4.5, Math.min(9.5, stepX * 0.64));
    let peakPrecipIdx = -1;
    let peakPrecipVal = 0;
    const barsSvg = points.map((pt, i) => {
      const x = pt.x - barW / 2;
      const active = options.selectedHour === pt.hour ? ' is-active' : '';
      if (pt.precip <= 0) {
        return `<rect x="${x.toFixed(1)}" y="${(PRECIP_BOTTOM - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" class="home-wx-rain-bar-zero${active}" />`;
      }
      if (pt.precip > peakPrecipVal) {
        peakPrecipVal = pt.precip;
        peakPrecipIdx = i;
      }
      const h = Math.max(3, yPrecipH(pt.precip));
      const y = PRECIP_BOTTOM - h;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" class="home-wx-rain-bar${active}" />`;
    }).join('');

    const nowHour = Number.isFinite(model.nowHour) ? model.nowHour : new Date().getHours();
    const isUserSel = options.selectedHour != null;
    const activeHour = Number.isFinite(options.selectedHour) ? options.selectedHour : nowHour;
    const selIdx = points.findIndex((p) => p.hour === activeHour);

    const precipLabelAnchor = (idx) => (idx <= 1 ? 'start' : (idx >= n - 2 ? 'end' : 'middle'));
    const buildPrecipValueLabel = (idx, extraCls) => {
      const pt = points[idx];
      const barH = Math.max(3, yPrecipH(pt.precip));
      const barTop = PRECIP_BOTTOM - barH;
      const labelY = Math.max(PRECIP_TOP + 9, barTop - 3);
      return `<text x="${pt.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="${precipLabelAnchor(idx)}" class="home-wx-peak-rain${extraCls}">${formatPrecip(pt.precip)}mm</text>`;
    };

    const precipValueLabels = [];
    const showSelRainLabel = isUserSel && selIdx >= 0 && points[selIdx].precip > 0;
    if (peakPrecipIdx >= 0 && peakPrecipVal > 0) {
      if (!(showSelRainLabel && Math.abs(selIdx - peakPrecipIdx) <= 3)) {
        precipValueLabels.push(buildPrecipValueLabel(peakPrecipIdx, ''));
      }
    }
    if (showSelRainLabel) {
      precipValueLabels.push(buildPrecipValueLabel(selIdx, ' is-selected'));
    }
    const peakPrecipLabelSvg = precipValueLabels.join('');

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
    const maxLabelY = Math.max(TEMP_TOP + 1, maxPt.y - 7);
    const minLabelY = Math.min(TEMP_BOTTOM - 2, minPt.y + 12);

    const extLabelsSvg = maxIdx === minIdx
      ? `<circle cx="${maxPt.x.toFixed(1)}" cy="${maxPt.y.toFixed(1)}" r="3.2" class="home-wx-dot-max" />`
        + `<text x="${tempXShift(maxIdx).toFixed(1)}" y="${maxLabelY.toFixed(1)}" text-anchor="${tempAnchor(maxIdx)}" class="home-wx-label-max">${formatTemp(maxPt.temp, 0)}°</text>`
      : `<circle cx="${maxPt.x.toFixed(1)}" cy="${maxPt.y.toFixed(1)}" r="3.2" class="home-wx-dot-max" />`
        + `<text x="${tempXShift(maxIdx).toFixed(1)}" y="${maxLabelY.toFixed(1)}" text-anchor="${tempAnchor(maxIdx)}" class="home-wx-label-max">${formatTemp(maxPt.temp, 0)}°</text>`
        + `<circle cx="${minPt.x.toFixed(1)}" cy="${minPt.y.toFixed(1)}" r="3.2" class="home-wx-dot-min" />`
        + `<text x="${tempXShift(minIdx).toFixed(1)}" y="${minLabelY.toFixed(1)}" text-anchor="${tempAnchor(minIdx)}" class="home-wx-label-min">${formatTemp(minPt.temp, 0)}°</text>`;

    const xLabelsSvg = [0, 3, 6, 9, 12, 15, 18, 21].map((hr) => {
      const idx = points.findIndex((p) => p.hour === hr);
      if (idx < 0) return '';
      return `<text x="${points[idx].x.toFixed(1)}" y="${X_AXIS_Y}" text-anchor="middle" class="home-wx-axis-label">${hr}時</text>`;
    }).join('');

    const nowIdx = points.findIndex((p) => p.hour === nowHour);
    let nowGuideSvg = '';
    if (nowIdx >= 0) {
      const np = points[nowIdx];
      nowGuideSvg = `<line x1="${np.x.toFixed(1)}" y1="${TEMP_TOP}" x2="${np.x.toFixed(1)}" y2="${TEMP_BOTTOM}" class="home-wx-now-line" />`
        + `<line x1="${np.x.toFixed(1)}" y1="${PRECIP_TOP}" x2="${np.x.toFixed(1)}" y2="${PRECIP_BOTTOM}" class="home-wx-now-line" />`
        + `<circle cx="${np.x.toFixed(1)}" cy="${np.y.toFixed(1)}" r="3.5" class="home-wx-now-dot" />`;
    }

    let selGuideSvg = '';
    if (selIdx >= 0) {
      const sp = points[selIdx];
      const userCls = isUserSel ? ' is-user' : '';
      selGuideSvg = `<line x1="${sp.x.toFixed(1)}" y1="${TEMP_TOP}" x2="${sp.x.toFixed(1)}" y2="${TEMP_BOTTOM}" class="home-wx-sel-line${userCls}" />`
        + `<line x1="${sp.x.toFixed(1)}" y1="${PRECIP_TOP}" x2="${sp.x.toFixed(1)}" y2="${PRECIP_BOTTOM}" class="home-wx-sel-line${userCls}" />`
        + `<circle cx="${sp.x.toFixed(1)}" cy="${sp.y.toFixed(1)}" r="${isUserSel ? '5' : '4'}" class="home-wx-sel-dot${userCls}" />`;
    }

    const tempHeaderSvg = (
      `<g class="home-wx-legend">`
      + `<line x1="${PAD_LEFT}" y1="${TEMP_HEADER_Y - 3}" x2="${PAD_LEFT + 11}" y2="${TEMP_HEADER_Y - 3}" class="home-wx-temp-line-swatch" />`
      + `<text x="${PAD_LEFT + 15}" y="${TEMP_HEADER_Y}" class="home-wx-legend-text">気温 (°C)</text>`
      + `</g>`
    );

    const precipSummaryText = maxPrecip > 0
      ? `合計 ${formatPrecip(totalPrecip)}mm · 最大 ${formatPrecip(maxPrecip)}mm`
      : (totalPrecip > 0 ? `合計 ${formatPrecip(totalPrecip)}mm` : '合計 0mm（降水なし）');
    const precipSummaryCls = (maxPrecip > 0 || totalPrecip > 0)
      ? 'home-wx-precip-summary is-rain'
      : 'home-wx-precip-summary';

    const precipHeaderSvg = (
      `<g class="home-wx-legend">`
      + `<rect x="${PAD_LEFT}" y="${PRECIP_HEADER_Y - 7}" width="7" height="8" rx="1.5" class="home-wx-rain-swatch" />`
      + `<text x="${PAD_LEFT + 11}" y="${PRECIP_HEADER_Y}" class="home-wx-legend-text">降水量 (mm)</text>`
      + `<text x="${SVG_W - PAD_RIGHT}" y="${PRECIP_HEADER_Y}" text-anchor="end" class="${precipSummaryCls}">${escHtml(precipSummaryText)}</text>`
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
      tempHeaderSvg,
      tempGridSvg,
      `<path d="${areaPath}" fill="url(#homeWxTempGrad)" />`,
      `<path d="${linePath}" fill="none" class="home-wx-temp-line" />`,
      dividerSvg,
      precipHeaderSvg,
      precipBgSvg,
      precipGridSvg,
      barsSvg,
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
        dataX0,
        innerPlotW,
        padLeft: PAD_LEFT,
        padRight: PAD_RIGHT,
        plotW: outerPlotW,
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
    const startX = Number.isFinite(state.chartMeta.dataX0) ? state.chartMeta.dataX0 : state.chartMeta.padLeft;
    const spanW = Number.isFinite(state.chartMeta.innerPlotW) ? state.chartMeta.innerPlotW : state.chartMeta.plotW;
    const rel = (svgX - startX) / Math.max(1, spanW);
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

  function renderHeader(fetchedAt, isOffline, placeName) {
    const badgeEl = document.getElementById('home-weather-loc-badge');
    const nameEl = document.getElementById('home-weather-place-name');
    const cleanName = normalizePlaceName(placeName);
    if (badgeEl && nameEl) {
      if (cleanName) {
        nameEl.textContent = cleanName;
        badgeEl.classList.remove('hidden');
      } else {
        nameEl.textContent = '';
        badgeEl.classList.add('hidden');
      }
    }

    const updatedEl = document.getElementById('home-weather-updated');
    if (!updatedEl) return;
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
    const btnLabel = options.retryLabel || '再試行';
    const retryBtn = options.retry
      ? (options.retryHref
          ? `<a class="home-wx-retry-btn" id="home-weather-retry-btn" href="${escHtml(options.retryHref)}">${escHtml(btnLabel)}</a>`
          : `<button type="button" class="home-wx-retry-btn" id="home-weather-retry-btn">${escHtml(btnLabel)}</button>`)
      : '';
    statusEl.innerHTML = `<span class="home-wx-status-msg">${escHtml(msg)}</span>${retryBtn}`;
    if (options.retry && !options.retryHref) {
      const btn = document.getElementById('home-weather-retry-btn');
      const handler = typeof options.onRetry === 'function' ? options.onRetry : refreshHomeWeatherWidget;
      if (btn) btn.addEventListener('click', () => handler());
    }
  }

  function paintForecast(coords, model, fetchedAt, isOffline) {
    state.lastData = model;
    state.lastCoords = coords;
    state.lastFetchedAt = fetchedAt;
    state.offline = !!isOffline;
    if (state.selectedHour == null || state.selectedHour < 0 || state.selectedHour > 23) {
      state.selectedHour = null;
    }
    renderHeader(fetchedAt, isOffline, coords && coords.placeName);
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

  function isTutorialOpen() {
    return document.documentElement.classList.contains('dump-tutorial-open');
  }

  function getCurrentPositionPromise() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
        const err = new Error('unsupported');
        err.code = 0;
        reject(err);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos && pos.coords ? pos.coords.latitude : NaN;
          const lon = pos && pos.coords ? pos.coords.longitude : NaN;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            const err = new Error('invalid coords');
            err.code = 2;
            reject(err);
            return;
          }
          resolve({ lat, lon });
        },
        (err) => reject(err),
        { enableHighAccuracy: false, timeout: GEO_TIMEOUT_MS, maximumAge: 300000 }
      );
    });
  }

  function geoErrorMessage(err) {
    const code = err && typeof err.code === 'number' ? err.code : -1;
    if (code === 0) {
      return { msg: 'この環境では位置情報を取得できません。', retry: false };
    }
    if (code === 1) {
      return {
        msg: '位置情報の利用が許可されていません。端末・ブラウザの設定で位置情報を許可してください。',
        retry: true,
        retryLabel: '📍 位置情報を許可'
      };
    }
    return {
      msg: '位置情報を取得できませんでした。通信やGPSの状態を確認して再試行してください。',
      retry: true,
      retryLabel: '📍 再試行'
    };
  }

  async function fetchWeather(coords, opts) {
    const options = opts || {};
    if (state.inFlight && !options.abortPrevious) return false;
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

    const reqKey = coordKey(coords);
    try {
      const url = buildForecastUrl(coords);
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
        payload: raw
      });

      const latestGeo = readGeoCache();
      const mergedCoords = (latestGeo && coordKey(latestGeo) === reqKey)
        ? latestGeo
        : coords;
      paintForecast(mergedCoords, model, nowTs, false);
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError' && options.silentAbort) return false;
      state.lastError = err ? String(err.message || err) : 'fetch error';
      const cache = readCache();
      const cacheModel = cache && cache.key === reqKey ? extractTodayForecast(cache.payload) : null;
      if (cacheModel) {
        const latestGeo = readGeoCache();
        const mergedCoords = (latestGeo && coordKey(latestGeo) === reqKey)
          ? latestGeo
          : coords;
        paintForecast(mergedCoords, cacheModel, cache.fetchedAt, true);
      } else {
        renderHeader(0, true, coords && coords.placeName);
        showWeatherStatus('天気情報を取得できませんでした。通信環境をご確認ください。', {
          hideContent: true,
          retry: true,
          retryLabel: '再試行'
        });
      }
      return false;
    } finally {
      if (timerId) clearTimeout(timerId);
      if (state.abortCtrl === ctrl) {
        state.abortCtrl = null;
        state.inFlight = false;
        setRefreshingUi(false);
      }
    }
  }

  function getAndroidApkGeoInfo() {
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
    if (!ua.includes('DumpAndroid/')) {
      return { isAndroidApp: false, versionCode: 0, needsUpdateForGeo: false };
    }
    const m = ua.match(/DumpApk\/(\d+)(?:\/([0-9A-Za-z._-]+))?/);
    const versionCode = m ? (Number(m[1]) || 0) : 0;
    return {
      isAndroidApp: true,
      versionCode,
      needsUpdateForGeo: versionCode < GEO_MIN_APK_VERSION_CODE
    };
  }

  function queryNativeGeoStatus() {
    const info = getAndroidApkGeoInfo();
    if (!info.isAndroidApp || info.needsUpdateForGeo) return null;
    try {
      const raw = window.prompt('DUMP:geoStatus', '');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { supported: !!parsed.supported, granted: !!parsed.granted };
      }
    } catch (_) { }
    return null;
  }

  function openWeatherNativeGeoSettings() {
    const info = getAndroidApkGeoInfo();
    if (!info.isAndroidApp || info.needsUpdateForGeo) return false;
    try {
      return window.prompt('DUMP:geoOpenSettings', '') === '1';
    } catch (_) {
      return false;
    }
  }

  function showApkUpdateForGeoStatus() {
    renderHeader(0, false, '');
    showWeatherStatus('位置情報を許可するにはAndroid版 1.28 への更新が必要です。', {
      hideContent: true,
      retry: true,
      retryLabel: '⬇️ Android版 1.28 に更新',
      retryHref: GEO_APK_DOWNLOAD_URL
    });
  }

  async function resolveGeoAndFetch(opts) {
    const options = opts || {};
    if (state.geoInFlight) return { ok: false, state: 'busy' };
    const apkGeo = getAndroidApkGeoInfo();
    if (apkGeo.needsUpdateForGeo && (!options.fallbackGeo || options.strictGeo)) {
      if (!options.fallbackGeo || !state.lastData) {
        showApkUpdateForGeoStatus();
      }
      return {
        ok: false,
        state: 'apk_update_required',
        apkUrl: GEO_APK_DOWNLOAD_URL,
        message: '現在のAndroid版DUMPでは位置情報の許可画面を開けません。Android版 1.28 へ更新してからお試しください。'
      };
    }
    state.geoInFlight = true;
    setRefreshingUi(true);

    const fallbackGeo = options.fallbackGeo || null;
    if (!fallbackGeo && !state.lastData) {
      renderHeader(0, false, '');
      showWeatherStatus('位置情報を取得中…', { hideContent: true });
    }

    try {
      const pos = await getCurrentPositionPromise();
      const prev = readGeoCache();
      const sameSpot = !!(prev && coordKey(prev) === coordKey(pos));
      const savedGeo = writeGeoCache({
        lat: pos.lat,
        lon: pos.lon,
        placeName: sameSpot ? prev.placeName : '',
        updatedAt: Date.now()
      });
      state.geoInFlight = false;
      if (!savedGeo) throw new Error('invalid geo');

      const weatherTask = fetchWeather(savedGeo, { abortPrevious: true });
      const placeTask = (!savedGeo.placeName || options.force)
        ? ensurePlaceName(savedGeo, { force: !sameSpot })
        : Promise.resolve(savedGeo.placeName);

      const results = await Promise.all([weatherTask, placeTask]);
      const finalPlace = normalizePlaceName(results[1] || (readGeoCache() && readGeoCache().placeName) || '');
      return { ok: true, state: 'granted', placeName: finalPlace };
    } catch (err) {
      state.geoInFlight = false;
      setRefreshingUi(false);
      state.lastError = err ? String(err.message || err) : 'geo error';
      const info = geoErrorMessage(err);
      const code = err && typeof err.code === 'number' ? err.code : -1;
      const geoState = code === 1 ? 'denied' : (code === 0 ? 'unsupported' : 'error');

      if (fallbackGeo && !options.strictGeo) {
        await fetchWeather(fallbackGeo, { abortPrevious: !!options.force });
        if (!fallbackGeo.placeName) ensurePlaceName(fallbackGeo);
        return { ok: false, code, state: geoState, message: info.msg, usedFallback: true };
      }

      renderHeader(0, false, '');
      showWeatherStatus(info.msg, {
        hideContent: true,
        retry: info.retry,
        retryLabel: info.retryLabel
      });
      return { ok: false, code, state: geoState, message: info.msg };
    }
  }

  async function getWeatherGeoStatus() {
    const geo = readGeoCache();
    const hasCache = !!geo;
    const placeName = (geo && geo.placeName) || '';
    const hasWeather = !!state.lastData;

    const apkGeo = getAndroidApkGeoInfo();
    if (apkGeo.needsUpdateForGeo) {
      return {
        state: 'apk_update_required',
        hasCache,
        hasWeather,
        placeName,
        apkUrl: GEO_APK_DOWNLOAD_URL
      };
    }
    if (apkGeo.isAndroidApp) {
      const nativeStatus = queryNativeGeoStatus();
      if (nativeStatus && nativeStatus.supported) {
        return {
          state: nativeStatus.granted ? 'granted' : 'prompt',
          hasCache,
          hasWeather,
          placeName
        };
      }
    }

    if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
      return { state: 'unsupported', hasCache: false, hasWeather: false, placeName: '' };
    }

    let permState = '';
    try {
      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        const perm = await navigator.permissions.query({ name: 'geolocation' });
        if (perm && typeof perm.state === 'string') permState = perm.state;
      }
    } catch (_) { }

    if (permState === 'denied') {
      return { state: 'denied', hasCache, hasWeather, placeName };
    }
    if (permState === 'granted' || hasCache) {
      return { state: 'granted', hasCache, hasWeather, placeName };
    }
    return { state: 'prompt', hasCache, hasWeather, placeName };
  }

  async function requestWeatherGeolocationPermission() {
    state.autoGeoTried = true;
    const geo = readGeoCache();
    return await resolveGeoAndFetch({ force: true, strictGeo: true, fallbackGeo: geo });
  }

  function renderHomeWeatherWidget(opts) {
    const options = opts || {};
    const card = document.getElementById('home-weather-card');
    if (!card || isWidgetHidden()) return;

    const geo = readGeoCache();
    const todayStr = getTodayLocalDateStr();
    const cache = readCache();
    const hasMatchingCache = !!(geo && cache && cache.key === coordKey(geo) && cache.payload);
    const cachedModel = hasMatchingCache ? extractTodayForecast(cache.payload) : null;
    const isWeatherFresh = hasMatchingCache
      && cache.dateStr === todayStr
      && (Date.now() - Number(cache.fetchedAt || 0)) < CACHE_TTL_MS;
    const isGeoFresh = !!(geo && geo.updatedAt > 0 && (Date.now() - geo.updatedAt) < GEO_CACHE_TTL_MS);

    if (options.force) {
      state.selectedHour = null;
      if (cachedModel) paintForecast(geo, cachedModel, cache.fetchedAt, false);
      resolveGeoAndFetch({ force: true, fallbackGeo: geo });
      return;
    }

    if (geo && cachedModel) {
      paintForecast(geo, cachedModel, cache.fetchedAt, false);
      if (!geo.placeName) {
        ensurePlaceName(geo);
      }
      if (!isWeatherFresh) {
        if (isGeoFresh) {
          fetchWeather(geo);
        } else {
          resolveGeoAndFetch({ fallbackGeo: geo });
        }
      }
      return;
    }

    if (geo) {
      renderHeader(0, false, geo.placeName);
      showWeatherStatus('天気データを取得中…', { hideContent: true });
      if (!geo.placeName) ensurePlaceName(geo);
      if (isGeoFresh) {
        fetchWeather(geo);
      } else {
        resolveGeoAndFetch({ fallbackGeo: geo });
      }
      return;
    }

    if (isTutorialOpen()) {
      renderHeader(0, false, '');
      showWeatherStatus('位置情報を許可すると、今いる地域の天気を表示します。', {
        hideContent: true,
        retry: true,
        retryLabel: '📍 位置情報を許可'
      });
      return;
    }

    if (getAndroidApkGeoInfo().needsUpdateForGeo) {
      showApkUpdateForGeoStatus();
      return;
    }

    // 初回（位置情報キャッシュなし）：同一セッションで自動試行は1回のみ
    if (!state.autoGeoTried) {
      state.autoGeoTried = true;
      resolveGeoAndFetch({ fallbackGeo: null });
    } else if (!state.geoInFlight && !state.inFlight && !state.lastData) {
      renderHeader(0, false, '');
      showWeatherStatus('位置情報を許可すると、今いる地域の天気を表示します。', {
        hideContent: true,
        retry: true,
        retryLabel: '📍 位置情報を許可'
      });
    }
  }

  function refreshHomeWeatherWidget() {
    renderHomeWeatherWidget({ force: true });
  }

  window.addEventListener('dump:native-geo-status', (ev) => {
    if (ev && ev.detail && ev.detail.granted && !isWidgetHidden() && !state.geoInFlight) {
      resolveGeoAndFetch({ force: true, fallbackGeo: readGeoCache() });
    }
  });

  window.renderHomeWeatherWidget = renderHomeWeatherWidget;
  window.refreshHomeWeatherWidget = refreshHomeWeatherWidget;
  window.getWeatherGeoStatus = getWeatherGeoStatus;
  window.requestWeatherGeolocationPermission = requestWeatherGeolocationPermission;
  window.openWeatherNativeGeoSettings = openWeatherNativeGeoSettings;
  window.dumpWeather = {
    getWeatherInfo,
    extractTodayForecast,
    buildComboChartSvg,
    normalizeCoords,
    formatPlaceNameFromBigDataCloud,
    formatPlaceNameFromNominatim,
    getWeatherGeoStatus,
    requestWeatherGeolocationPermission,
    openWeatherNativeGeoSettings
  };
})();
