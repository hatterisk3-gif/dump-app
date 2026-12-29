(function () {
  'use strict';

  const HISTORY_KEY = 'dump_wuxing_face_history_v1';
  const HISTORY_LIMIT = 20;
  const MAX_IMAGE_SIDE = 768;
  const JPEG_QUALITY = 0.85;
  const DEFAULT_WORKER_URL = 'https://dump-media.hatterisk3.workers.dev';

  // 時計回り・相生順（上: 木 → 右上: 火 → 右下: 土 → 左下: 金 → 左上: 水）
  const ELEMENT_ORDER = ['wood', 'fire', 'earth', 'metal', 'water'];

  const ELEMENT_META = {
    wood: {
      key: 'wood',
      kanji: '木',
      label: '木（もく）',
      emoji: '🌿',
      colorDark: '#34d399',
      colorLight: '#059669',
      softDark: 'rgba(16, 185, 129, 0.16)',
      softLight: 'rgba(5, 150, 105, 0.10)',
      borderDark: 'rgba(52, 211, 153, 0.38)',
      borderLight: 'rgba(5, 150, 105, 0.28)',
      mode: '前進・集中・自立モード',
      signs: '眉間にシワ、目力が強い、口元をギュッと結ぶ',
      excess: '張り詰め・イライラ・譲れない状態になりやすい',
      balanceTarget: 'fire',
      balanceBadge: '火を足す',
      resetTitle: '口角をふっと2mm上げて目尻を緩める',
      resetTip: '眉間の力を抜き、息を長く吐きながら口角を少し上げてみてください。前進の張り詰めがフッとほぐれます。',
      balancedTip: '良い集中と前進の気が出ています。ときどき眉間と奥歯を緩めて、しなやかなペースを保ちましょう。'
    },
    fire: {
      key: 'fire',
      kanji: '火',
      label: '火（か）',
      emoji: '🔥',
      colorDark: '#fb7185',
      colorLight: '#e11d48',
      softDark: 'rgba(244, 63, 94, 0.16)',
      softLight: 'rgba(225, 29, 72, 0.09)',
      borderDark: 'rgba(251, 113, 133, 0.38)',
      borderLight: 'rgba(225, 29, 72, 0.28)',
      mode: '楽しさ・発散・表現モード',
      signs: '自然な笑顔、目尻が下がる、表情の動きが豊か',
      excess: '空回り・無理な愛想笑いになりやすい',
      balanceTarget: 'earth',
      balanceBadge: '土で落ち着かせる',
      resetTitle: '一度真顔に戻して頬と口元の力をストンと抜く',
      resetTip: '人前に合わせる笑顔をいったん休み、頬の重みを感じながらゆっくり深呼吸して軸を戻しましょう。',
      balancedTip: '自然な明るさと表現の気が巡っています。今の軽やかさをそのまま楽しみながら過ごせそうです。'
    },
    earth: {
      key: 'earth',
      kanji: '土',
      label: '土（ど）',
      emoji: '⛰️',
      colorDark: '#fbbf24',
      colorLight: '#d97706',
      softDark: 'rgba(245, 158, 11, 0.16)',
      softLight: 'rgba(217, 119, 6, 0.10)',
      borderDark: 'rgba(251, 191, 36, 0.38)',
      borderLight: 'rgba(217, 119, 6, 0.28)',
      mode: '安定・受容・思考モード',
      signs: '穏やかな微笑み、力が抜けた真顔、どっしりした目元',
      excess: '考え込みすぎ・表情が重く動かない状態になりやすい',
      balanceTarget: 'fire',
      balanceBadge: '火を足す',
      resetTitle: 'あえて少し口角を上げて表情筋を動かす',
      resetTip: '重い真顔や考え込みが続いているサイン。目尻を少し緩めて口角を上げるだけで、内側の気の巡りが軽やかに切り替わります。',
      balancedTip: 'どっしりと落ち着いた安定モードです。煮詰まりを感じたら、少し表情を動かすだけで軽さが出ます。'
    },
    metal: {
      key: 'metal',
      kanji: '金',
      label: '金（きん）',
      emoji: '✨',
      colorDark: '#38bdf8',
      colorLight: '#0284c7',
      softDark: 'rgba(56, 189, 248, 0.15)',
      softLight: 'rgba(2, 132, 199, 0.09)',
      borderDark: 'rgba(56, 189, 248, 0.36)',
      borderLight: 'rgba(2, 132, 199, 0.28)',
      mode: '冷静・客観視・割り切りモード',
      signs: 'スッと引き締まった無表情、涼しげ・少し憂いのある目',
      excess: '硬直・ドライすぎ・寂しさに傾きやすい',
      balanceTarget: 'fire',
      balanceBadge: '火の温かさを足す',
      resetTitle: '目尻を緩めて柔らかな微笑みをつくる',
      resetTip: 'クールに引き締まりすぎているときは、頬を少し持ち上げて目元に柔らかさを足すと心の余白が広がります。',
      balancedTip: 'すっきりとした冷静さと客観視が活きています。必要なときに目尻を緩めるとバランスがさらに整います。'
    },
    water: {
      key: 'water',
      kanji: '水',
      label: '水（すい）',
      emoji: '💧',
      colorDark: '#818cf8',
      colorLight: '#4f46e5',
      softDark: 'rgba(129, 140, 248, 0.16)',
      softLight: 'rgba(79, 70, 229, 0.09)',
      borderDark: 'rgba(129, 140, 248, 0.38)',
      borderLight: 'rgba(79, 70, 229, 0.28)',
      mode: '慎重・内省・知性モード',
      signs: '伏し目がち、静かに観察する目、少しこわばった口元',
      excess: '警戒心・不安・疲労感が出やすい',
      balanceTarget: 'fire',
      balanceBadge: '火の明るさを足す',
      resetTitle: '視線を水平より少し上げ、口元のこわばりをほどく',
      resetTip: '下向きの目線と口元の緊張をほどき、軽く口角を上げて温かい呼吸を入れると警戒モードが和らぎます。',
      balancedTip: '静かな観察力と内省の知性が整っています。疲れを溜めないよう、ときどき視線を遠くへ逃がしましょう。'
    }
  };

  const CUE_META = [
    { key: 'cue_brow_furrow', label: '眉間のシワ・力み', element: 'wood' },
    { key: 'cue_strong_gaze', label: '目力が強い', element: 'wood' },
    { key: 'cue_tight_lips', label: '口元をギュッと結ぶ', element: 'wood' },
    { key: 'cue_natural_smile', label: '自然な笑顔・目尻下がる', element: 'fire' },
    { key: 'cue_forced_smile', label: '無理な愛想笑い傾向', element: 'fire' },
    { key: 'cue_calm_heavy', label: '脱力した真顔・重い目元', element: 'earth' },
    { key: 'cue_cool_composed', label: '引き締まった無表情・涼しげ', element: 'metal' },
    { key: 'cue_downcast_tired', label: '伏し目がち・疲労／警戒', element: 'water' }
  ];

  let wxfStream = null;
  let wxfCameraSeq = 0;
  let wxfCameraRunning = false;
  let wxfFacingMode = 'user';
  let wxfBusy = false;
  let wxfCurrentResult = null;
  let wxfCurrentPreviewUrl = '';
  let wxfHistoryCache = null;

  function isLightTheme() {
    try {
      return document.documentElement.getAttribute('data-theme-tone') === 'light';
    } catch (_) {
      return false;
    }
  }

  function elemColor(key) {
    const m = ELEMENT_META[key] || ELEMENT_META.earth;
    return isLightTheme() ? m.colorLight : m.colorDark;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isTabActive() {
    const el = document.getElementById('wuxing-face-mode');
    return !!(el && el.classList.contains('active'));
  }

  function getWorkerBaseUrl() {
    if (typeof R2_MEDIA_WORKER_URL === 'string' && R2_MEDIA_WORKER_URL.trim()) {
      return R2_MEDIA_WORKER_URL.trim().replace(/\/+$/, '');
    }
    return DEFAULT_WORKER_URL;
  }

  function setStatus(msg) {
    const el = document.getElementById('wxf-camera-status');
    if (el) el.textContent = msg;
  }

  function setBanner(msg, tone) {
    const el = document.getElementById('wxf-banner');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      el.removeAttribute('data-tone');
      return;
    }
    el.setAttribute('data-tone', tone || 'info');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function setBusy(busy) {
    wxfBusy = !!busy;
    const overlay = document.getElementById('wxf-analyzing-overlay');
    if (overlay) overlay.classList.toggle('hidden', !wxfBusy);
    const captureBtn = document.getElementById('wxf-capture-btn');
    if (captureBtn) captureBtn.disabled = wxfBusy || !wxfCameraRunning;
    const fileBtn = document.getElementById('wxf-file-btn');
    if (fileBtn) fileBtn.disabled = wxfBusy;
    const flipBtn = document.getElementById('wxf-flip-btn');
    if (flipBtn) flipBtn.disabled = wxfBusy;
    const viewport = document.getElementById('wxf-viewport');
    if (viewport) viewport.classList.toggle('is-scanning', wxfBusy);
  }

  function setPreviewImage(dataUrl) {
    wxfCurrentPreviewUrl = dataUrl || '';
    const img = document.getElementById('wxf-preview-img');
    const video = document.getElementById('wxf-video');
    const guide = document.getElementById('wxf-guide-svg');
    if (img) {
      if (wxfCurrentPreviewUrl) {
        img.src = wxfCurrentPreviewUrl;
        img.classList.remove('hidden');
      } else {
        img.removeAttribute('src');
        img.classList.add('hidden');
      }
    }
    if (video) {
      video.classList.toggle('hidden', !!wxfCurrentPreviewUrl);
    }
    if (guide) {
      guide.classList.toggle('hidden', !!wxfCurrentPreviewUrl);
    }
  }

  function updateMirrorState() {
    const video = document.getElementById('wxf-video');
    if (video) video.classList.toggle('is-mirrored', wxfFacingMode === 'user');
    const img = document.getElementById('wxf-preview-img');
    if (img) img.classList.remove('is-mirrored');
  }

  function loadHistory() {
    if (Array.isArray(wxfHistoryCache)) return wxfHistoryCache;
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) {
        wxfHistoryCache = [];
        return wxfHistoryCache;
      }
      const parsed = JSON.parse(raw);
      wxfHistoryCache = Array.isArray(parsed)
        ? parsed.filter((x) => x && typeof x === 'object' && x.dominant && ELEMENT_META[x.dominant.key]).slice(0, HISTORY_LIMIT)
        : [];
    } catch (_) {
      wxfHistoryCache = [];
    }
    return wxfHistoryCache;
  }

  function saveHistory(list) {
    wxfHistoryCache = (Array.isArray(list) ? list : []).slice(0, HISTORY_LIMIT);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(wxfHistoryCache));
    } catch (_) { }
  }

  function pushHistory(result) {
    // 顔画像は絶対に保存しない（スコア・優位五行・サイン・日時のみ）
    const entry = {
      id: 'wxf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      analyzedAt: result.analyzedAt || new Date().toISOString(),
      model: result.model || '',
      fallbackUsed: !!result.fallbackUsed,
      dominant: result.dominant,
      elements: result.elements,
      excess: result.excess,
      cues: result.cues || {}
    };
    const next = [entry, ...loadHistory()].slice(0, HISTORY_LIMIT);
    saveHistory(next);
    return entry;
  }

  function formatShortTime(iso) {
    try {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return '';
      const now = new Date();
      const sameDay = dt.getFullYear() === now.getFullYear()
        && dt.getMonth() === now.getMonth()
        && dt.getDate() === now.getDate();
      const hh = String(dt.getHours()).padStart(2, '0');
      const mm = String(dt.getMinutes()).padStart(2, '0');
      if (sameDay) return `今日 ${hh}:${mm}`;
      return `${dt.getMonth() + 1}/${dt.getDate()} ${hh}:${mm}`;
    } catch (_) {
      return '';
    }
  }

  function isExcessState(result) {
    if (!result) return false;
    const domKey = result.dominant && result.dominant.key;
    const domScore = Number(result.elements && result.elements[domKey] && result.elements[domKey].score) || 0;
    const excScore = Number(result.excess && result.excess.score) || 0;
    const forcedSmile = Number(result.cues && result.cues.cue_forced_smile && result.cues.cue_forced_smile.probability) || 0;
    return excScore >= 1.75 || domScore >= 3.2 || (domKey === 'fire' && forcedSmile >= 0.55);
  }

  function getSecondaryElement(result) {
    if (!result || !result.elements || !result.dominant) return null;
    const domKey = result.dominant.key;
    let best = null;
    for (const k of ELEMENT_ORDER) {
      if (k === domKey) continue;
      const item = result.elements[k];
      const sc = Number(item && item.score) || 0;
      if (sc >= 2.35 && (!best || sc > best.score)) {
        best = { key: k, score: sc, score100: Number(item.score100) || Math.round((sc / 4) * 100) };
      }
    }
    return best;
  }

  function updateHomeWuxingFaceBadge() {
    const subEl = document.getElementById('home-wuxing-face-sub');
    if (!subEl) return;
    const list = loadHistory();
    if (!list.length) {
      subEl.textContent = 'カメラで今の五行バランス分析';
      return;
    }
    const latest = list[0];
    const meta = ELEMENT_META[latest.dominant.key];
    if (!meta) {
      subEl.textContent = 'カメラで今の五行バランス分析';
      return;
    }
    const score100 = latest.elements && latest.elements[meta.key]
      ? Math.round(Number(latest.elements[meta.key].score100) || 0)
      : null;
    const t = formatShortTime(latest.analyzedAt);
    subEl.textContent = `前回: ${meta.emoji}${meta.kanji}${score100 != null ? ` ${score100}%` : ''}${t ? ` · ${t}` : ''}`;
  }

  function renderWuxingRadarSvg(elements) {
    const cx = 140;
    const cy = 128;
    const maxR = 80;
    const light = isLightTheme();
    const ringStroke = light ? 'rgba(15, 23, 42, 0.14)' : 'rgba(148, 163, 184, 0.22)';
    const spokeStroke = light ? 'rgba(15, 23, 42, 0.10)' : 'rgba(148, 163, 184, 0.16)';
    const textMain = light ? '#0f172a' : '#f1f5f9';
    const textSub = light ? '#475569' : '#94a3b8';

    const angleAt = (i) => (-Math.PI / 2) + (i * 2 * Math.PI) / 5;
    const pt = (i, ratio) => {
      const a = angleAt(i);
      return {
        x: cx + Math.cos(a) * maxR * ratio,
        y: cy + Math.sin(a) * maxR * ratio
      };
    };

    const ringHtml = [0.25, 0.5, 0.75, 1].map((r) => {
      const pts = ELEMENT_ORDER.map((_, i) => {
        const p = pt(i, r);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="${ringStroke}" stroke-width="1"/>`;
    }).join('');

    const spokesHtml = ELEMENT_ORDER.map((_, i) => {
      const p = pt(i, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="${spokeStroke}" stroke-width="1"/>`;
    }).join('');

    const valPts = ELEMENT_ORDER.map((k, i) => {
      const rawPct = Number(elements && elements[k] && elements[k].score100);
      const pct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 0;
      const ratio = 0.14 + (pct / 100) * 0.86;
      return pt(i, ratio);
    });
    const polyStr = valPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    const domKey = ELEMENT_ORDER.reduce((best, k) => {
      const bs = Number(elements && elements[best] && elements[best].score100) || 0;
      const cs = Number(elements && elements[k] && elements[k].score100) || 0;
      return cs > bs ? k : best;
    }, 'wood');
    const domColor = elemColor(domKey);

    const dotsHtml = ELEMENT_ORDER.map((k, i) => {
      const p = valPts[i];
      const col = elemColor(k);
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.8" fill="${col}" stroke="${light ? '#ffffff' : '#0b1021'}" stroke-width="1.8"/>`;
    }).join('');

    const labelsHtml = ELEMENT_ORDER.map((k, i) => {
      const meta = ELEMENT_META[k];
      const rawPct = Number(elements && elements[k] && elements[k].score100);
      const pct = Number.isFinite(rawPct) ? Math.round(rawPct) : 0;
      const lp = pt(i, 1.29);
      const col = elemColor(k);
      return `<g>
        <text x="${lp.x.toFixed(1)}" y="${(lp.y - 4).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="13" font-weight="900" fill="${col}">${meta.kanji}</text>
        <text x="${lp.x.toFixed(1)}" y="${(lp.y + 12).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="10.5" font-weight="800" fill="${textMain}">${pct}<tspan font-size="8.5" fill="${textSub}">%</tspan></text>
      </g>`;
    }).join('');

    return `<svg viewBox="0 0 280 256" class="wxf-radar-svg" role="img" aria-label="五行バランス五角形レーダーチャート">
      ${ringHtml}
      ${spokesHtml}
      <polygon points="${polyStr}" fill="${domColor}" fill-opacity="${light ? '0.20' : '0.26'}" stroke="${domColor}" stroke-width="2.2" stroke-linejoin="round"/>
      ${dotsHtml}
      ${labelsHtml}
    </svg>`;
  }

  function renderResult(result, opts) {
    opts = opts || {};
    const section = document.getElementById('wxf-result-section');
    const camSection = document.getElementById('wxf-camera-section');
    if (!section) return;

    if (!result || !result.dominant || !ELEMENT_META[result.dominant.key]) {
      section.classList.add('hidden');
      if (camSection) camSection.classList.remove('hidden');
      return;
    }

    wxfCurrentResult = result;
    section.classList.remove('hidden');
    if (camSection && !opts.keepCameraVisible) {
      camSection.classList.add('hidden');
    }

    const domKey = result.dominant.key;
    const domMeta = ELEMENT_META[domKey];
    const light = isLightTheme();
    const domColor = elemColor(domKey);
    const excess = isExcessState(result);
    const secondary = getSecondaryElement(result);
    const domScore100 = Math.round(Number(result.elements && result.elements[domKey] && result.elements[domKey].score100) || 0);
    const domConfPct = Math.round((Number(result.dominant.confidence) || 0) * 100);
    const excScore100 = Math.round(Number(result.excess && result.excess.score100) || 0);

    // Model badge
    const badge = document.getElementById('wxf-model-badge');
    if (badge) {
      badge.textContent = result.fallbackUsed ? 'Decision 1' : 'Decision 2';
      badge.title = result.fallbackUsed ? 'gemini-decision-1（フォールバック）' : (result.model || 'gemini-decision-2');
    }

    // Hero card
    const heroCard = document.getElementById('wxf-hero-card');
    if (heroCard) {
      heroCard.style.borderColor = light ? domMeta.borderLight : domMeta.borderDark;
      heroCard.style.background = light ? domMeta.softLight : domMeta.softDark;
    }
    const heroThumb = document.getElementById('wxf-hero-thumb');
    if (heroThumb) {
      if (wxfCurrentPreviewUrl && !opts.fromHistory) {
        heroThumb.src = wxfCurrentPreviewUrl;
        heroThumb.classList.remove('hidden');
      } else {
        heroThumb.removeAttribute('src');
        heroThumb.classList.add('hidden');
      }
    }
    const heroEmoji = document.getElementById('wxf-hero-emoji');
    if (heroEmoji) heroEmoji.textContent = domMeta.emoji;
    const heroTitle = document.getElementById('wxf-hero-title');
    if (heroTitle) {
      heroTitle.textContent = `${domMeta.kanji}の気が優勢`;
      heroTitle.style.color = domColor;
    }
    const heroMeta = document.getElementById('wxf-hero-meta');
    if (heroMeta) {
      const timeStr = formatShortTime(result.analyzedAt);
      heroMeta.textContent = `${domMeta.mode} · 強度 ${domScore100}%${domConfPct > 0 ? ` · 確信度 ${domConfPct}%` : ''}${timeStr ? ` · ${timeStr}` : ''}`;
    }
    const statePill = document.getElementById('wxf-state-pill');
    if (statePill) {
      statePill.setAttribute('data-state', excess ? 'excess' : 'balanced');
      statePill.textContent = excess ? '強すぎ・滞りサイン' : '調和・活きている状態';
    }
    const heroDesc = document.getElementById('wxf-hero-desc');
    if (heroDesc) {
      const parts = [excess ? domMeta.excess : `サイン: ${domMeta.signs}`];
      if (secondary) {
        const sMeta = ELEMENT_META[secondary.key];
        parts.push(`（${domMeta.kanji}＋${sMeta.kanji}の複合傾向: ${sMeta.kanji} ${secondary.score100}%）`);
      }
      heroDesc.textContent = parts.join(' ');
    }

    // Reverse expression balancing card
    const resetBadge = document.getElementById('wxf-reset-badge');
    const resetTitle = document.getElementById('wxf-reset-title');
    const resetTip = document.getElementById('wxf-reset-tip');
    const resetCard = document.getElementById('wxf-reset-card');
    if (resetCard) resetCard.setAttribute('data-state', excess ? 'excess' : 'balanced');
    if (resetBadge) {
      resetBadge.textContent = excess
        ? `おすすめ調整: ${domMeta.balanceBadge}`
        : `滞り度 ${excScore100}% · キープのコツ`;
    }
    if (resetTitle) {
      resetTitle.textContent = excess ? domMeta.resetTitle : `${domMeta.emoji} ${domMeta.kanji}の良さを活かしつつ軽やかに`;
    }
    if (resetTip) {
      const tipBase = excess ? domMeta.resetTip : domMeta.balancedTip;
      const excNote = (excess && excScore100 >= 65)
        ? ' 全体に力みや疲労サインが強めなので、まずは深い呼気と一緒に肩・顎・眉間を同時に緩めてください。'
        : '';
      resetTip.textContent = tipBase + excNote;
    }

    // Radar chart
    const radarWrap = document.getElementById('wxf-radar-wrap');
    if (radarWrap) {
      radarWrap.innerHTML = renderWuxingRadarSvg(result.elements || {});
    }

    // 5 element bars
    const barsEl = document.getElementById('wxf-bars');
    if (barsEl) {
      barsEl.innerHTML = ELEMENT_ORDER.map((k) => {
        const meta = ELEMENT_META[k];
        const item = (result.elements && result.elements[k]) || {};
        const pct = Math.max(0, Math.min(100, Math.round(Number(item.score100) || 0)));
        const col = elemColor(k);
        const isDom = k === domKey;
        return `<div class="wxf-bar-row${isDom ? ' is-dominant' : ''}">
          <div class="wxf-bar-head">
            <span class="wxf-bar-label" style="color:${col}">${meta.emoji} ${meta.kanji} <span class="wxf-bar-mode">${esc(meta.mode.replace('モード', ''))}</span></span>
            <span class="wxf-bar-pct" style="color:${col}">${pct}%</span>
          </div>
          <div class="wxf-bar-track">
            <div class="wxf-bar-fill" style="width:${Math.max(3, pct)}%;background:${col}"></div>
          </div>
        </div>`;
      }).join('');
    }

    // Detected facial cues
    const cuesEl = document.getElementById('wxf-cues');
    if (cuesEl) {
      const cues = result.cues || {};
      const detected = CUE_META
        .map((cm) => {
          const p = Number(cues[cm.key] && cues[cm.key].probability);
          return { ...cm, prob: Number.isFinite(p) ? p : 0 };
        })
        .filter((x) => x.prob >= 0.4)
        .sort((a, b) => b.prob - a.prob);

      if (detected.length) {
        cuesEl.innerHTML = detected.map((x) => {
          const meta = ELEMENT_META[x.element];
          const col = elemColor(x.element);
          const pct = Math.round(x.prob * 100);
          return `<span class="wxf-cue-chip" style="border-color:${light ? meta.borderLight : meta.borderDark};color:${col};background:${light ? meta.softLight : meta.softDark}">
            <span>${meta.kanji}</span>
            <span>${esc(x.label)}</span>
            <span class="wxf-cue-pct">${pct}%</span>
          </span>`;
        }).join('');
      } else {
        cuesEl.innerHTML = `<span class="wxf-cue-empty">強い偏りのある表情サインは少なめ（ニュートラル寄り）です</span>`;
      }
    }

    // Reset save button label
    const saveBtn = document.getElementById('wxf-save-inbox-btn');
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = '📥 結果をINBOXにメモ';
    }
  }

  function renderHistory() {
    const card = document.getElementById('wxf-history-card');
    const listEl = document.getElementById('wxf-history-list');
    if (!card || !listEl) return;
    const list = loadHistory();
    if (!list.length) {
      listEl.innerHTML = `<p class="wxf-history-empty">まだ分析履歴はありません（顔画像は保存されません）</p>`;
      const clearBtn = document.getElementById('wxf-history-clear-btn');
      if (clearBtn) clearBtn.classList.add('hidden');
      return;
    }
    const clearBtn = document.getElementById('wxf-history-clear-btn');
    if (clearBtn) clearBtn.classList.remove('hidden');

    listEl.innerHTML = list.map((item) => {
      const meta = ELEMENT_META[item.dominant.key] || ELEMENT_META.earth;
      const col = elemColor(meta.key);
      const score100 = Math.round(Number(item.elements && item.elements[meta.key] && item.elements[meta.key].score100) || 0);
      const excess = isExcessState(item);
      const isSel = wxfCurrentResult && wxfCurrentResult.id && wxfCurrentResult.id === item.id;
      return `<button type="button" class="wxf-history-row${isSel ? ' is-selected' : ''}" onclick="selectWuxingFaceHistoryItem('${esc(item.id)}')">
        <span class="wxf-history-elem" style="color:${col}">${meta.emoji} ${meta.kanji}</span>
        <span class="wxf-history-mid">
          <span class="wxf-history-mode">${esc(meta.mode)}</span>
          <span class="wxf-history-time">${esc(formatShortTime(item.analyzedAt))} · 強度${score100}%${excess ? ' · 滞り気味' : ''}</span>
        </span>
        <span class="wxf-history-arrow" aria-hidden="true">›</span>
      </button>`;
    }).join('');
  }

  function stopWuxingFaceCamera(opts) {
    opts = opts || {};
    wxfCameraSeq++;
    wxfCameraRunning = false;
    if (wxfStream) {
      try {
        wxfStream.getTracks().forEach((t) => t.stop());
      } catch (_) { }
      wxfStream = null;
    }
    const video = document.getElementById('wxf-video');
    if (video) {
      try { video.srcObject = null; } catch (_) { }
    }
    const captureBtn = document.getElementById('wxf-capture-btn');
    if (captureBtn) captureBtn.disabled = true;
    if (!opts.keepPreview) {
      setPreviewImage('');
    }
    if (!opts.silent) {
      setStatus('カメラ停止中');
    }
  }

  async function startWuxingFaceCamera() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setStatus('このブラウザはカメラ直接起動に非対応です。「写真・端末カメラ」を使ってください');
      return;
    }
    const seq = ++wxfCameraSeq;
    if (wxfStream) {
      try { wxfStream.getTracks().forEach((t) => t.stop()); } catch (_) { }
      wxfStream = null;
    }
    wxfCameraRunning = false;
    setPreviewImage('');
    setStatus('カメラを起動しています…');
    updateMirrorState();

    const captureBtn = document.getElementById('wxf-capture-btn');
    if (captureBtn) captureBtn.disabled = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: wxfFacingMode },
          width: { ideal: 960 },
          height: { ideal: 960 }
        }
      });
      if (seq !== wxfCameraSeq || !isTabActive()) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) { }
        return;
      }
      wxfStream = stream;
      const video = document.getElementById('wxf-video');
      if (!video) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) { }
        wxfStream = null;
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => { });
      if (seq !== wxfCameraSeq || !isTabActive()) {
        stopWuxingFaceCamera({ silent: true });
        return;
      }
      wxfCameraRunning = true;
      updateMirrorState();
      if (captureBtn) captureBtn.disabled = wxfBusy;
      setStatus('枠に顔を合わせて撮影してください');
    } catch (e) {
      if (seq !== wxfCameraSeq) return;
      wxfCameraRunning = false;
      const name = (e && e.name) || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setStatus('カメラ権限が拒否されています。設定で許可するか「写真・端末カメラ」を使ってください');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setStatus('カメラが見つかりません。「写真・端末カメラ」から選択できます');
      } else {
        setStatus('カメラ起動に失敗しました。「写真・端末カメラ」をお試しください');
      }
    }
  }

  function switchWuxingFaceFacing() {
    if (wxfBusy) return;
    wxfFacingMode = wxfFacingMode === 'user' ? 'environment' : 'user';
    updateMirrorState();
    if (!wxfCurrentPreviewUrl) {
      startWuxingFaceCamera();
    }
  }

  function drawScaledJpeg(source, srcW, srcH) {
    if (!srcW || !srcH) return '';
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(source, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  }

  async function analyzeFaceImage(dataUrl) {
    if (!dataUrl || wxfBusy) return;
    const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!m) {
      setBanner('画像データの読み込みに失敗しました。撮り直してください。', 'error');
      return;
    }
    const mimeType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
    const b64 = m[2];

    let jwt = '';
    try {
      if (window.dumpAuth && typeof window.dumpAuth.getAccessToken === 'function') {
        jwt = await window.dumpAuth.getAccessToken();
      }
    } catch (_) {
      jwt = '';
    }
    if (!jwt) {
      setBanner('認証情報を取得できませんでした。再ログインしてからお試しください。', 'error');
      return;
    }

    setBanner('');
    setPreviewImage(dataUrl);
    setBusy(true);
    setStatus('Gemini Decision で表情を分析中…');

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => {
      try { controller.abort(); } catch (_) { }
    }, 25000) : null;

    try {
      const res = await fetch(getWorkerBaseUrl() + '/wuxing/face-analyze', {
        method: 'POST',
        signal: controller ? controller.signal : undefined,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + jwt
        },
        body: JSON.stringify({
          image: {
            data: b64,
            mimeType
          }
        })
      });
      let data = null;
      try { data = await res.json(); } catch (_) { data = null; }

      if (!res.ok || !data || !data.ok) {
        if (res.status === 401) {
          setBanner('認証の有効期限が切れました。再ログイン後にお試しください。', 'error');
        } else if (res.status === 404) {
          setBanner('分析APIがまだ反映されていません（Worker未デプロイの可能性があります）。', 'error');
        } else if (res.status === 413) {
          setBanner('画像サイズが大きすぎます。撮り直してください。', 'error');
        } else {
          setBanner('表情分析に失敗しました。時間をおいてもう一度お試しください。', 'error');
        }
        setStatus('分析に失敗しました。「撮り直す」で再撮影できます');
        return;
      }

      if (data.faceVisible && data.faceVisible.visible === false) {
        setBanner('顔がはっきり写っていないようです。明るい場所で正面から撮り直してください。', 'warn');
        setStatus('顔が検出できませんでした。もう一度撮影してください');
        return;
      }

      // 結果が出た後はバッテリー節約のためカメラ停止（プレビューはメモリ上にだけ保持）
      stopWuxingFaceCamera({ silent: true, keepPreview: true });
      const entry = pushHistory(data);
      renderResult(entry, { fromHistory: false });
      renderHistory();
      updateHomeWuxingFaceBadge();
    } catch (err) {
      if (err && err.name === 'AbortError') {
        setBanner('通信がタイムアウトしました。もう一度お試しください。', 'error');
      } else {
        setBanner('通信エラーが発生しました。接続状態を確認してください。', 'error');
      }
      setStatus('分析できませんでした。もう一度お試しください');
    } finally {
      if (timer) clearTimeout(timer);
      setBusy(false);
    }
  }

  async function captureWuxingFacePhoto() {
    if (wxfBusy) return;
    const video = document.getElementById('wxf-video');
    if (!video || !wxfCameraRunning || !video.videoWidth || !video.videoHeight) {
      setBanner('カメラ映像の準備中です。少し待ってから撮影してください。', 'warn');
      return;
    }
    const dataUrl = drawScaledJpeg(video, video.videoWidth, video.videoHeight);
    if (!dataUrl) {
      setBanner('撮影画像の変換に失敗しました。', 'error');
      return;
    }
    await analyzeFaceImage(dataUrl);
  }

  function handleWuxingFaceFileInput(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (inputEl) inputEl.value = '';
    if (!file || wxfBusy) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const dataUrl = drawScaledJpeg(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (!dataUrl) {
          setBanner('画像の変換に失敗しました。別の写真をお試しください。', 'error');
          return;
        }
        const camSection = document.getElementById('wxf-camera-section');
        const resSection = document.getElementById('wxf-result-section');
        if (camSection) camSection.classList.remove('hidden');
        if (resSection) resSection.classList.add('hidden');
        analyzeFaceImage(dataUrl);
      };
      img.onerror = () => {
        setBanner('画像を読み込めませんでした。JPEG・PNG形式をお試しください。', 'error');
      };
      img.src = String(reader.result || '');
    };
    reader.onerror = () => {
      setBanner('ファイルの読み込みに失敗しました。', 'error');
    };
    reader.readAsDataURL(file);
  }

  function retakeWuxingFace() {
    if (wxfBusy) return;
    setBanner('');
    setPreviewImage('');
    const camSection = document.getElementById('wxf-camera-section');
    const resSection = document.getElementById('wxf-result-section');
    if (resSection) resSection.classList.add('hidden');
    if (camSection) camSection.classList.remove('hidden');
    startWuxingFaceCamera();
  }

  function selectWuxingFaceHistoryItem(id) {
    if (wxfBusy) return;
    const item = loadHistory().find((x) => x.id === id);
    if (!item) return;
    stopWuxingFaceCamera({ silent: true, keepPreview: false });
    setBanner('');
    renderResult(item, { fromHistory: true });
    renderHistory();
    const wrap = document.getElementById('wuxing-face-mode');
    if (wrap) wrap.scrollTop = 0;
  }

  function clearWuxingFaceHistory() {
    if (wxfBusy) return;
    if (typeof confirm === 'function' && !confirm('表情・五行分析の履歴をすべて削除しますか？')) return;
    saveHistory([]);
    renderHistory();
    updateHomeWuxingFaceBadge();
  }

  function buildInboxMemoText(result) {
    const domMeta = ELEMENT_META[result.dominant.key] || ELEMENT_META.earth;
    const dt = new Date(result.analyzedAt || Date.now());
    const dateStr = `${dt.getFullYear()}/${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    const excess = isExcessState(result);
    const scoreLine = ELEMENT_ORDER.map((k) => {
      const m = ELEMENT_META[k];
      const pct = Math.round(Number(result.elements && result.elements[k] && result.elements[k].score100) || 0);
      return `${m.kanji}:${pct}%`;
    }).join(' / ');
    const cues = CUE_META
      .map((cm) => ({ label: cm.label, p: Number(result.cues && result.cues[cm.key] && result.cues[cm.key].probability) || 0 }))
      .filter((x) => x.p >= 0.45)
      .sort((a, b) => b.p - a.p)
      .map((x) => x.label);

    const lines = [
      `【表情・五行分析】${dateStr}`,
      `優勢: ${domMeta.emoji}${domMeta.kanji}（${domMeta.mode}） / ${excess ? '強すぎ・滞りサイン' : '調和状態'}`,
      `バランス: ${scoreLine}`
    ];
    if (cues.length) lines.push(`サイン: ${cues.join('、')}`);
    lines.push(`整えるコツ: ${excess ? domMeta.resetTitle : domMeta.balancedTip}`);
    return lines.join('\n');
  }

  function saveWuxingFaceToInbox() {
    if (!wxfCurrentResult) return;
    const btn = document.getElementById('wxf-save-inbox-btn');
    const text = buildInboxMemoText(wxfCurrentResult);
    if (!text) return;

    try {
      if (typeof appendLocalInputHistory === 'function') {
        appendLocalInputHistory([text], 'INBOX', '未整理');
      }
      if (typeof rememberDumpedItems === 'function' && typeof makeTempId === 'function') {
        rememberDumpedItems([{
          id: makeTempId(),
          content: text,
          timestamp: new Date().toISOString(),
          folder: '📥 INBOX',
          file: '未整理',
          isInbox: true,
          _pending: true
        }]);
      }
      if (typeof bumpBadgeOptimistic === 'function') bumpBadgeOptimistic(1);
      const historyId = typeof logOperation === 'function'
        ? logOperation('ADD', '表情・五行分析から 1件を INBOX に追加', { folder: 'INBOX', file: '未整理', contents: [text] })
        : '';
      if (typeof addPendingInboxWrite === 'function' && typeof enqueueInboxWrite === 'function') {
        const dumpJob = {
          id: makePendingWriteId(),
          type: 'dump_add',
          addedChunks: [text],
          replaceDupChunks: [],
          destFolder: 'INBOX',
          destFile: '未整理',
          isInboxDest: true,
          directFolder: '',
          historyId,
          pendingReplaceId: ''
        };
        addPendingInboxWrite(dumpJob);
        markPendingWriteQueued(dumpJob.id);
        enqueueInboxWrite(async () => {
          pendingWriteRunningIds.add(dumpJob.id);
          try {
            await executeDumpAddJob(dumpJob);
            removePendingInboxWrite(dumpJob.id);
            if (btn) btn.textContent = '✅ INBOXに保存しました';
          } catch (err) {
            if (typeof handlePendingWriteError === 'function') {
              handlePendingWriteError(dumpJob, err);
            }
            if (btn) btn.textContent = '⚠️ 端末に記録（後で自動送信）';
          } finally {
            pendingWriteRunningIds.delete(dumpJob.id);
          }
        });
      }
      if (btn) {
        btn.disabled = true;
        btn.textContent = '✅ INBOXに保存しました';
      }
    } catch (_) {
      setBanner('INBOXへの保存に失敗しました。', 'error');
    }
  }

  function initWuxingFaceTab() {
    setBanner('');
    renderHistory();
    updateHomeWuxingFaceBadge();
    const camSection = document.getElementById('wxf-camera-section');
    const resSection = document.getElementById('wxf-result-section');
    if (resSection) resSection.classList.add('hidden');
    if (camSection) camSection.classList.remove('hidden');
    setPreviewImage('');
    startWuxingFaceCamera();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && wxfCameraRunning) {
      stopWuxingFaceCamera({ silent: true, keepPreview: !!wxfCurrentPreviewUrl });
    }
  });

  window.initWuxingFaceTab = initWuxingFaceTab;
  window.stopWuxingFaceCamera = stopWuxingFaceCamera;
  window.startWuxingFaceCamera = startWuxingFaceCamera;
  window.switchWuxingFaceFacing = switchWuxingFaceFacing;
  window.captureWuxingFacePhoto = captureWuxingFacePhoto;
  window.handleWuxingFaceFileInput = handleWuxingFaceFileInput;
  window.retakeWuxingFace = retakeWuxingFace;
  window.saveWuxingFaceToInbox = saveWuxingFaceToInbox;
  window.updateHomeWuxingFaceBadge = updateHomeWuxingFaceBadge;
  window.selectWuxingFaceHistoryItem = selectWuxingFaceHistoryItem;
  window.clearWuxingFaceHistory = clearWuxingFaceHistory;
})();
