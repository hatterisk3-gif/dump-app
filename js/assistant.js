// ============================================================
// DUMP Voice & Natural-Language Assistant Modal + Settings
// ============================================================
(function () {
  const ASSISTANT_ROUTINE_URL = 'https://dump-app.pages.dev/?assistant=1&autoMic=1';

  const TYPE_META = {
    supple: { label: 'サプリ', emoji: '💊', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' },
    meal: { label: '食事・飲料', emoji: '🍽️', badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
    inbox: { label: 'DUMPメモ', emoji: '📥', badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40' },
    checklist: { label: 'チェックリスト', emoji: '✅', badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40' },
    workout: { label: '筋トレ', emoji: '💪', badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40' },
    housework: { label: '家事', emoji: '🧹', badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/40' },
    sleep: { label: '睡眠', emoji: '🌙', badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40' }
  };

  const DEFAULT_HW_CATEGORIES = [
    { name: '掃除', emoji: '🧹' },
    { name: '洗濯', emoji: '🧺' },
    { name: '料理', emoji: '🍳' },
    { name: '片付け', emoji: '📦' },
    { name: '買い物', emoji: '🛒' },
    { name: 'ゴミ出し', emoji: '🗑️' },
    { name: 'その他', emoji: '✨' }
  ];

  const CONTEXT_CACHE_TTL_MS = 3 * 60 * 1000;

  let state = {
    actions: [],
    context: {
      suppleMasters: [],
      recentMealItems: [],
      checklists: [],
      workoutExercises: [],
      houseworkTasks: [],
      houseworkCategories: []
    },
    contextFetchedAt: 0,
    contextPrefetchPromise: null,
    engine: '',
    fallbackReason: null,
    busy: false,
    saving: false,
    listening: false,
    listeningWanted: false,
    recognition: null,
    micRestartTimer: null,
    micCommittedText: ''
  };

  function getWorkerBaseUrl() {
    const base = (typeof R2_MEDIA_WORKER_URL === 'string' && R2_MEDIA_WORKER_URL)
      ? R2_MEDIA_WORKER_URL.replace(/\/+$/, '')
      : 'https://dump-media.hatterisk3.workers.dev';
    return base;
  }

  async function getSupabaseJwt() {
    if (window.dumpAuth) {
      if (typeof window.dumpAuth.getAccessToken === 'function') {
        try {
          const tok = await window.dumpAuth.getAccessToken();
          if (tok) return tok;
        } catch (_) { }
      }
      if (typeof window.dumpAuth.getAccessTokenSync === 'function') {
        const tok = window.dumpAuth.getAccessTokenSync();
        if (tok) return tok;
      }
    }
    return '';
  }

  function esc(str) {
    if (str == null) return '';
    if (typeof escapeHtmlText === 'function') return escapeHtmlText(str);
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function tr(text) {
    return (window.dumpI18n && typeof window.dumpI18n.translateText === 'function')
      ? window.dumpI18n.translateText(text)
      : text;
  }

  function formatAssistantTodayLabel(now = new Date()) {
    const lang = (window.dumpI18n && typeof window.dumpI18n.getLang === 'function')
      ? window.dumpI18n.getLang()
      : 'ja';
    if (lang === 'ja') {
      const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
      return `📅 今日: ${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 (${weekdays[now.getDay()]})`;
    }
    const bcp47 = (window.dumpI18n && typeof window.dumpI18n.getBcp47 === 'function')
      ? window.dumpI18n.getBcp47()
      : lang;
    try {
      const formatted = new Intl.DateTimeFormat(bcp47, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        weekday: 'short'
      }).format(now);
      return `📅 ${formatted}`;
    } catch (_) {
      return `📅 ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
  }

  function updateAssistantTodayUI() {
    const el = document.getElementById('dump-assistant-today');
    if (!el) return;
    el.textContent = formatAssistantTodayLabel(new Date());
  }

  function resetDumpAssistantState() {
    const inputEl = document.getElementById('dump-assistant-input');
    if (inputEl) inputEl.value = '';
    state.actions = [];
    state.engine = '';
    state.fallbackReason = null;
    setEngineBadge('', null);
    renderPreviewList();
  }

  function setStatus(text, tone = 'normal', opts = {}) {
    const el = document.getElementById('dump-assistant-status');
    if (!el) return;
    const busy = !!(opts && opts.busy);
    const spinner = document.getElementById('dump-assistant-status-spinner');
    const textEl = document.getElementById('dump-assistant-status-text');
    const label = tr(text || '');
    if (textEl) textEl.textContent = label;
    else el.textContent = label;
    if (spinner) spinner.classList.toggle('hidden', !busy);
    el.setAttribute('aria-busy', busy ? 'true' : 'false');
    el.className = 'text-[11px] font-bold min-h-[16px] flex items-center gap-1.5 '
      + (tone === 'error'
        ? 'text-rose-400'
        : tone === 'ok'
          ? 'text-emerald-400'
          : tone === 'active'
            ? 'text-cyan-300'
            : 'text-slate-400');
  }

  function setEngineBadge(engine, fallbackReason) {
    const el = document.getElementById('dump-assistant-engine-badge');
    if (!el) return;
    if (engine === 'gemini') {
      el.textContent = '✨ Gemini AI';
      el.className = 'px-2 py-0.5 rounded-full text-[10px] font-extrabold border border-indigo-400/50 bg-indigo-500/20 text-indigo-200';
      el.classList.remove('hidden');
    } else if (engine === 'rules') {
      el.textContent = tr(fallbackReason ? '⚡ ルール解析 (自動切替)' : '⚡ ルール解析');
      el.className = 'px-2 py-0.5 rounded-full text-[10px] font-extrabold border border-cyan-500/40 bg-cyan-500/15 text-cyan-200';
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  function isDumpNativeAndroid() {
    return typeof navigator !== 'undefined' && String(navigator.userAgent || '').includes('DumpNative/');
  }

  function openNativeVoiceAssistant(opts = {}) {
    if (!isDumpNativeAndroid()) return false;
    try {
      const payload = JSON.stringify({
        text: typeof opts.text === 'string' ? opts.text : '',
        autoMic: opts.autoMic !== false
      });
      window.prompt('DUMP:openVoiceAssistant', payload);
      return true;
    } catch (_) {
      return false;
    }
  }

  function updateMicButtonUI() {
    const btn = document.getElementById('dump-assistant-mic-btn');
    if (!btn) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR && !isDumpNativeAndroid()) {
      btn.disabled = true;
      btn.textContent = tr('🎙️ 音声非対応');
      btn.title = tr('このブラウザはWeb音声認識に対応していません');
      return;
    }
    btn.disabled = false;
    if (state.listening || state.listeningWanted) {
      btn.textContent = tr('⏹ 聴き取り停止');
      btn.className = 'h-10 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold active:scale-95 transition flex items-center justify-center gap-1.5 shadow-[0_0_14px_rgba(244,63,94,0.4)]';
    } else {
      btn.textContent = tr('🎙️ 音声入力');
      btn.className = 'h-10 px-3.5 rounded-xl bg-indigo-600/90 hover:bg-indigo-500 text-white text-xs font-extrabold active:scale-95 transition flex items-center justify-center gap-1.5';
    }
  }

  function updateParseButtonUI(parsing) {
    const btn = document.getElementById('dump-assistant-parse-btn');
    if (!btn) return;
    const isParsing = parsing === true || (parsing == null && state.busy && !state.saving);
    btn.disabled = !!isParsing;
    if (isParsing) {
      btn.innerHTML = '<span class="dump-assistant-spinner dump-assistant-spinner--on-btn" aria-hidden="true"></span><span>'
        + esc(tr('解析中…')) + '</span>';
    } else {
      btn.textContent = tr('✨ 解析する');
    }
  }

  function updateCommitButtonUI() {
    const btn = document.getElementById('dump-assistant-commit-btn');
    if (!btn) return;
    const selectedCount = state.actions.filter((a) => a && a.selected !== false).length;
    btn.disabled = state.busy || selectedCount === 0;
    btn.textContent = state.saving
      ? tr('保存中…')
      : selectedCount > 0
        ? ((window.dumpI18n && typeof window.dumpI18n.t === 'function' && window.dumpI18n.getLang() !== 'ja')
          ? '💾 ' + window.dumpI18n.t('assistant.commitBtn', { n: selectedCount }, `選択した ${selectedCount} 件を保存`)
          : `💾 選択した ${selectedCount} 件を保存`)
        : tr('💾 保存する項目がありません');
  }

  function appendTranscript(base, extra) {
    const a = String(base || '').replace(/\s+$/g, '');
    const b = String(extra || '').trim();
    if (!a) return b;
    if (!b) return a;
    if (/[\s。．.!?！？、,]$/.test(a) || /^[\s。．.!?！？、,]/.test(b)) return a + b;
    if (/[\u3040-\u30FF\u4E00-\u9FFF]$/.test(a) || /^[\u3040-\u30FF\u4E00-\u9FFF]/.test(b)) return a + b;
    return a + ' ' + b;
  }

  function clearMicRestartTimer() {
    if (state.micRestartTimer) {
      clearTimeout(state.micRestartTimer);
      state.micRestartTimer = null;
    }
  }

  function currentAssistantInputText() {
    const inputEl = document.getElementById('dump-assistant-input');
    return inputEl ? String(inputEl.value || '').trim() : '';
  }

  function setAssistantInputText(text) {
    const inputEl = document.getElementById('dump-assistant-input');
    if (inputEl) inputEl.value = text;
  }

  function promptParseAfterMic() {
    if (currentAssistantInputText()) {
      setStatus('内容を確認して「解析する」を押してください。', 'normal');
    } else {
      setStatus('話した内容を入力欄に文字起こしできます。', 'normal');
    }
  }

  function stopMic(opts = {}) {
    state.listeningWanted = false;
    clearMicRestartTimer();
    if (state.recognition) {
      try { state.recognition.onend = null; } catch (_) { }
      try { state.recognition.onerror = null; } catch (_) { }
      try { state.recognition.abort(); } catch (_) { }
      state.recognition = null;
    }
    state.listening = false;
    updateMicButtonUI();
    if (opts.promptParse) promptParseAfterMic();
  }

  function scheduleMicRestart() {
    if (!state.listeningWanted) return;
    clearMicRestartTimer();
    state.listening = true;
    updateMicButtonUI();
    state.micRestartTimer = setTimeout(() => {
      state.micRestartTimer = null;
      if (!state.listeningWanted) return;
      beginMicRecognition();
    }, 180);
  }

  function beginMicRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || !state.listeningWanted) return;

    const rec = new SR();
    rec.lang = (window.dumpI18n && typeof window.dumpI18n.getBcp47 === 'function') ? window.dumpI18n.getBcp47() : 'ja-JP';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;

    let sessionFinal = '';

    rec.onstart = () => {
      if (!state.listeningWanted) {
        try { rec.abort(); } catch (_) { }
        return;
      }
      state.listening = true;
      updateMicButtonUI();
      setStatus('🎙️ 聴き取り中… そのまま話してください', 'active');
    };

    rec.onresult = (event) => {
      let interim = '';
      let finals = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const t = (res && res[0] && res[0].transcript) ? String(res[0].transcript) : '';
        if (res.isFinal) finals += t;
        else interim += t;
      }
      sessionFinal = finals.trim();
      const committed = appendTranscript(state.micCommittedText, sessionFinal);
      const combined = appendTranscript(committed, interim);
      if (combined) setAssistantInputText(combined);
    };

    rec.onerror = (ev) => {
      const err = ev && ev.error ? String(ev.error) : 'error';
      if (err === 'aborted') return;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        state.listeningWanted = false;
        state.listening = false;
        state.recognition = null;
        updateMicButtonUI();
        setStatus('マイク権限が拒否されました。ブラウザの設定で許可してください。', 'error');
        return;
      }
      if (err === 'no-speech') {
        return;
      }
      if (state.listeningWanted) {
        return;
      }
      state.listening = false;
      state.recognition = null;
      updateMicButtonUI();
      setStatus(`音声認識エラー (${err})。テキスト入力も利用できます。`, 'error');
    };

    rec.onend = () => {
      const displayed = currentAssistantInputText();
      if (sessionFinal) {
        state.micCommittedText = appendTranscript(state.micCommittedText, sessionFinal);
      } else if (displayed) {
        state.micCommittedText = displayed;
      }
      if (state.micCommittedText) setAssistantInputText(state.micCommittedText);
      state.recognition = null;
      if (state.listeningWanted) {
        scheduleMicRestart();
        return;
      }
      state.listening = false;
      updateMicButtonUI();
      promptParseAfterMic();
    };

    state.recognition = rec;
    try {
      rec.start();
    } catch (err) {
      state.recognition = null;
      if (state.listeningWanted) {
        scheduleMicRestart();
        return;
      }
      state.listening = false;
      updateMicButtonUI();
      setStatus('音声認識を開始できませんでした。', 'error');
    }
  }

  function startMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      if (isDumpNativeAndroid()) {
        const inputEl = document.getElementById('dump-assistant-input');
        const currentText = inputEl ? inputEl.value.trim() : '';
        closeDumpAssistantModal();
        openNativeVoiceAssistant({ text: currentText, autoMic: true });
        return;
      }
      setStatus('このブラウザでは音声認識を利用できません。テキストを入力してください。', 'error');
      return;
    }
    stopMic();
    state.micCommittedText = currentAssistantInputText();
    state.listeningWanted = true;
    state.listening = true;
    updateMicButtonUI();
    beginMicRecognition();
  }

  function renderPreviewList() {
    const listEl = document.getElementById('dump-assistant-preview-list');
    const emptyEl = document.getElementById('dump-assistant-preview-empty');
    if (!listEl || !emptyEl) return;

    if (!state.actions.length) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      updateCommitButtonUI();
      return;
    }

    emptyEl.classList.add('hidden');
    const masters = Array.isArray(state.context.suppleMasters) ? state.context.suppleMasters : [];
    const checklists = Array.isArray(state.context.checklists) ? state.context.checklists : [];
    const hwTasks = Array.isArray(state.context.houseworkTasks) ? state.context.houseworkTasks : [];
    const hwCats = (Array.isArray(state.context.houseworkCategories) && state.context.houseworkCategories.length)
      ? state.context.houseworkCategories
      : DEFAULT_HW_CATEGORIES;

    listEl.innerHTML = state.actions.map((act, idx) => {
      const meta = TYPE_META[act.type] || TYPE_META.inbox;
      const checked = act.selected !== false ? 'checked' : '';
      const dimCls = act.selected !== false ? '' : 'opacity-50';

      let editorHtml = '';
      if (act.type === 'supple') {
        const masterOpts = masters.map((m) => {
          const sel = (act.suppleId && m.id === act.suppleId) || (!act.suppleId && m.name === act.name) ? 'selected' : '';
          return `<option value="${esc(m.id)}" ${sel}>${esc(m.name)}</option>`;
        }).join('');
        const isCustom = !act.suppleId || !masters.some((m) => m.id === act.suppleId);
        const timingOpts = ['朝', '昼', '夕', '就寝前', '随時'].map((t) =>
          `<option value="${t}" ${act.timing === t ? 'selected' : ''}>${t}</option>`
        ).join('');
        editorHtml = `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
            <select onchange="updateDumpAssistantField(${idx}, 'suppleMaster', this.value)"
              class="h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              ${masterOpts}
              <option value="__custom__" ${isCustom ? 'selected' : ''}>＋ カスタム名 (${esc(act.name)})</option>
            </select>
            <div class="grid grid-cols-3 gap-1.5">
              <input type="number" min="1" max="99" value="${esc(act.qty || 1)}"
                onchange="updateDumpAssistantField(${idx}, 'qty', this.value)"
                class="h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100" title="数量">
              <input type="time" value="${esc(act.time || '')}"
                onchange="updateDumpAssistantField(${idx}, 'time', this.value)"
                class="h-8 px-1.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              <select onchange="updateDumpAssistantField(${idx}, 'timing', this.value)"
                class="h-8 px-1.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
                ${timingOpts}
              </select>
            </div>
          </div>
          ${isCustom ? `
            <input type="text" value="${esc(act.name || '')}" placeholder="サプリ名"
              onchange="updateDumpAssistantField(${idx}, 'name', this.value)"
              class="mt-1.5 w-full h-8 px-2.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
          ` : ''}
        `;
      } else if (act.type === 'meal') {
        editorHtml = `
          <div class="mt-2">
            <input type="time" value="${esc(act.time || '')}"
              onchange="updateDumpAssistantField(${idx}, 'time', this.value)"
              class="h-8 w-full px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
          </div>
          <div class="space-y-1.5 mt-1.5">
            <input type="text" value="${esc((act.foodItems || []).join('、'))}" placeholder="食事内容（読点・カンマ区切り）"
              onchange="updateDumpAssistantField(${idx}, 'foodItems', this.value)"
              class="w-full h-8 px-2.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
            <input type="text" value="${esc((act.drinkItems || []).join('、'))}" placeholder="飲料内容（読点・カンマ区切り）"
              onchange="updateDumpAssistantField(${idx}, 'drinkItems', this.value)"
              class="w-full h-8 px-2.5 rounded-lg bg-black/30 border border-sky-500/40 text-xs font-bold text-sky-100">
            <input type="text" value="${esc((act.dessertItems || []).join('、'))}" placeholder="デザート内容（読点・カンマ区切り）"
              onchange="updateDumpAssistantField(${idx}, 'dessertItems', this.value)"
              class="w-full h-8 px-2.5 rounded-lg bg-black/30 border border-pink-500/40 text-xs font-bold text-pink-100">
          </div>
        `;
      } else if (act.type === 'inbox') {
        const laneOpts = [
          { v: 'inbox', l: 'INBOX' },
          { v: 'todo', l: 'やることリスト' },
          { v: 'log', l: 'ログ' }
        ].map((o) => `<option value="${o.v}" ${act.lane === o.v ? 'selected' : ''}>${o.l}</option>`).join('');
        editorHtml = `
          <div class="flex gap-2 mt-2">
            <select onchange="updateDumpAssistantField(${idx}, 'lane', this.value)"
              class="w-36 shrink-0 h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              ${laneOpts}
            </select>
            <input type="text" value="${esc(act.content || '')}" placeholder="メモ内容"
              onchange="updateDumpAssistantField(${idx}, 'content', this.value)"
              class="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
          </div>
        `;
      } else if (act.type === 'checklist') {
        const listOpts = checklists.map((l) => {
          const sel = (act.listId && l.id === act.listId) || (!act.listId && l.title === act.listTitle) ? 'selected' : '';
          return `<option value="${esc(l.id)}" ${sel}>${esc(l.title)}</option>`;
        }).join('');
        const opOpts = [
          { v: 'add', l: '追加' },
          { v: 'check', l: 'チェック済' }
        ].map((o) => `<option value="${o.v}" ${act.op === o.v ? 'selected' : ''}>${o.l}</option>`).join('');
        editorHtml = `
          <div class="grid grid-cols-3 gap-2 mt-2">
            <select onchange="updateDumpAssistantField(${idx}, 'checklistTarget', this.value)"
              class="col-span-2 h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              ${listOpts || `<option value="">${esc(act.listTitle || 'メモリスト')}</option>`}
            </select>
            <select onchange="updateDumpAssistantField(${idx}, 'op', this.value)"
              class="h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              ${opOpts}
            </select>
          </div>
          <input type="text" value="${esc((act.items || []).join('、'))}" placeholder="項目（読点・カンマ区切り）"
            onchange="updateDumpAssistantField(${idx}, 'items', this.value)"
            class="mt-1.5 w-full h-8 px-2.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
        `;
      } else if (act.type === 'workout') {
        const unitOpts = ['回', '秒', '分', 'm'].map((u) =>
          `<option value="${u}" ${act.unit === u ? 'selected' : ''}>${u}</option>`
        ).join('');
        editorHtml = `
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5 mt-2">
            <input type="text" value="${esc(act.exerciseName || '')}" placeholder="種目名"
              onchange="updateDumpAssistantField(${idx}, 'exerciseName', this.value)"
              class="col-span-2 h-8 px-2.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
            <div class="flex gap-1">
              <input type="number" min="1" max="9999" value="${esc(act.reps || 10)}"
                onchange="updateDumpAssistantField(${idx}, 'reps', this.value)"
                class="w-full h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100" title="回数/時間">
              <select onchange="updateDumpAssistantField(${idx}, 'unit', this.value)"
                class="h-8 px-1 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
                ${unitOpts}
              </select>
            </div>
            <input type="number" min="1" max="99" value="${esc(act.sets || 1)}"
              onchange="updateDumpAssistantField(${idx}, 'sets', this.value)"
              class="h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100" title="セット数" placeholder="セット">
            <input type="number" step="0.5" min="0" value="${act.weight != null ? esc(act.weight) : ''}"
              onchange="updateDumpAssistantField(${idx}, 'weight', this.value)"
              class="h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100" title="重量(kg)" placeholder="kg">
          </div>
        `;
      } else if (act.type === 'housework') {
        const taskOpts = hwTasks.map((t) => {
          const sel = (!act.isCustom && act.taskId && t.id === act.taskId) ? 'selected' : '';
          const priceLabel = Number(t.unitPrice) > 0 ? ` (${t.unitPrice}P)` : '';
          return `<option value="${esc(t.id)}" ${sel}>${esc((t.emoji || '🧹') + ' ' + t.name + priceLabel)}</option>`;
        }).join('');
        const isCustom = !act.taskId || act.isCustom === true || !hwTasks.some((t) => t.id === act.taskId);
        const catOpts = hwCats.map((c) => {
          const sel = act.category === c.name ? 'selected' : '';
          return `<option value="${esc(c.name)}" ${sel}>${esc((c.emoji || '✨') + ' ' + c.name)}</option>`;
        }).join('');
        const hasCat = !act.category || hwCats.some((c) => c.name === act.category);
        editorHtml = `
          <div class="grid grid-cols-1 gap-2 mt-2">
            <select onchange="updateDumpAssistantField(${idx}, 'houseworkTask', this.value)"
              class="h-8 px-2 rounded-lg bg-black/30 border border-teal-500/40 text-xs font-bold text-slate-100">
              ${taskOpts}
              <option value="__custom__" ${isCustom ? 'selected' : ''}>＋ 新規家事 (${esc(act.taskName || '')})</option>
            </select>
            <div class="grid grid-cols-3 gap-1.5">
              <input type="number" min="1" max="99" value="${esc(act.count || 1)}"
                onchange="updateDumpAssistantField(${idx}, 'count', this.value)"
                class="h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100" title="回数" placeholder="回数">
              <input type="date" value="${esc(act.date || '')}"
                onchange="updateDumpAssistantField(${idx}, 'date', this.value)"
                class="h-8 px-1.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              <input type="number" min="0" max="9999999" value="${esc(act.unitPrice != null ? act.unitPrice : 0)}"
                onchange="updateDumpAssistantField(${idx}, 'unitPrice', this.value)"
                class="h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100" title="単価(P)" placeholder="P">
            </div>
          </div>
          ${isCustom ? `
            <div class="grid grid-cols-3 gap-1.5 mt-1.5">
              <input type="text" value="${esc(act.taskName || '')}" placeholder="家事名"
                onchange="updateDumpAssistantField(${idx}, 'taskName', this.value)"
                class="col-span-2 h-8 px-2.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              <select onchange="updateDumpAssistantField(${idx}, 'category', this.value)"
                class="h-8 px-1.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
                ${catOpts}
                ${!hasCat ? `<option value="${esc(act.category)}" selected>${esc(act.category)}</option>` : ''}
                <option value="" ${!act.category ? 'selected' : ''}>未分類</option>
              </select>
            </div>
          ` : ''}
        `;
      } else if (act.type === 'sleep') {
        const modeOpts = [
          { v: 'start', l: '就寝開始' },
          { v: 'end', l: '起床終了' },
          { v: 'record', l: '睡眠範囲記録' }
        ].map((o) => `<option value="${o.v}" ${act.mode === o.v ? 'selected' : ''}>${o.l}</option>`).join('');
        editorHtml = `
          <div class="flex gap-2 mt-2">
            <select onchange="updateDumpAssistantField(${idx}, 'sleepMode', this.value)"
              class="w-36 shrink-0 h-8 px-2 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
              ${modeOpts}
            </select>
            <input type="text" value="${esc(act.memo || '')}" placeholder="睡眠メモ（任意）"
              onchange="updateDumpAssistantField(${idx}, 'memo', this.value)"
              class="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-black/30 border border-slate-600/50 text-xs font-bold text-slate-100">
          </div>
        `;
      }

      return `
        <div class="rounded-2xl border border-slate-600/40 bg-black/30 p-3 ${dimCls} transition">
          <div class="flex items-start justify-between gap-2">
            <label class="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
              <input type="checkbox" ${checked} onchange="toggleDumpAssistantAction(${idx}, this.checked)"
                class="w-4 h-4 rounded accent-emerald-500 shrink-0">
              <span class="px-2 py-0.5 rounded-md border text-[10px] font-extrabold shrink-0 ${meta.badgeClass}">${meta.emoji} ${meta.label}</span>
              <span class="text-xs font-extrabold text-slate-100 truncate">${esc(act.summary || '')}</span>
            </label>
            <button type="button" onclick="removeDumpAssistantAction(${idx})" aria-label="削除"
              class="w-7 h-7 rounded-lg border border-slate-600/40 text-slate-400 hover:text-rose-300 text-xs font-black shrink-0">✕</button>
          </div>
          <div class="text-[10px] font-bold text-slate-400 mt-1 pl-6">${esc(act.detail || '')}</div>
          <div class="pl-6">${editorHtml}</div>
        </div>
      `;
    }).join('');

    updateCommitButtonUI();
  }

  window.toggleDumpAssistantAction = function (idx, checked) {
    if (!state.actions[idx]) return;
    state.actions[idx].selected = !!checked;
    renderPreviewList();
  };

  window.removeDumpAssistantAction = function (idx) {
    state.actions.splice(idx, 1);
    renderPreviewList();
  };

  window.updateDumpAssistantField = function (idx, field, value) {
    const act = state.actions[idx];
    if (!act) return;
    const val = String(value || '').trim();
    if (act.type === 'supple') {
      if (field === 'suppleMaster') {
        if (val === '__custom__') {
          act.suppleId = '';
        } else {
          const m = (state.context.suppleMasters || []).find((x) => x.id === val);
          if (m) {
            act.suppleId = m.id;
            act.name = m.name;
          }
        }
      } else if (field === 'name') {
        act.name = val;
      } else if (field === 'qty') {
        act.qty = Math.max(1, Math.min(99, parseInt(val, 10) || 1));
      } else if (field === 'time') {
        if (/^\d{2}:\d{2}$/.test(val)) act.time = val;
      } else if (field === 'timing') {
        act.timing = val;
      }
      act.summary = `${act.name} ×${act.qty}`;
      act.detail = `${act.date} ${act.time} · ${act.timing}`;
    } else if (act.type === 'meal') {
      if (field === 'time' && /^\d{2}:\d{2}$/.test(val)) act.time = val;
      else if (field === 'foodItems') act.foodItems = val.split(/[、,・\n]+/).map((s) => s.trim()).filter(Boolean);
      else if (field === 'drinkItems') act.drinkItems = val.split(/[、,・\n]+/).map((s) => s.trim()).filter(Boolean);
      else if (field === 'dessertItems') act.dessertItems = val.split(/[、,・\n]+/).map((s) => s.trim()).filter(Boolean);
      const parts = [];
      if (act.foodItems && act.foodItems.length) parts.push(act.foodItems.join('・'));
      if (act.drinkItems && act.drinkItems.length) parts.push(`🥤${act.drinkItems.join('・')}`);
      if (act.dessertItems && act.dessertItems.length) parts.push(`🍰${act.dessertItems.join('・')}`);
      const kindLabel = [
        (act.foodItems && act.foodItems.length) ? '食事' : '',
        (act.drinkItems && act.drinkItems.length) ? '飲料' : '',
        (act.dessertItems && act.dessertItems.length) ? 'デザート' : ''
      ].filter(Boolean).join('・') || '食事';
      act.mealType = kindLabel;
      act.summary = parts.join(' / ') || '食事記録';
      act.detail = `${act.date} ${act.time} · ${kindLabel}`;
    } else if (act.type === 'inbox') {
      if (field === 'lane') act.lane = val;
      else if (field === 'content') act.content = val;
      const laneLabel = act.lane === 'todo' ? 'やることリスト' : (act.lane === 'log' ? 'ログ' : 'INBOX');
      act.summary = act.content;
      act.detail = `DUMP保存先: ${laneLabel}`;
    } else if (act.type === 'checklist') {
      if (field === 'checklistTarget') {
        const l = (state.context.checklists || []).find((x) => x.id === val);
        if (l) {
          act.listId = l.id;
          act.listTitle = l.title;
        }
      } else if (field === 'op') {
        act.op = val === 'check' ? 'check' : 'add';
      } else if (field === 'items') {
        act.items = val.split(/[、,・\n]+/).map((s) => s.trim()).filter(Boolean);
      }
      act.summary = `${act.listTitle}: ${(act.items || []).join('、')}`;
      act.detail = act.op === 'check' ? '項目をチェック済みにする' : 'チェックリストへ追加';
    } else if (act.type === 'workout') {
      if (field === 'exerciseName') {
        act.exerciseName = val;
        act.exerciseId = '';
      } else if (field === 'reps') {
        act.reps = Math.max(1, Math.min(9999, parseInt(val, 10) || 10));
      } else if (field === 'unit') {
        act.unit = val;
      } else if (field === 'sets') {
        act.sets = Math.max(1, Math.min(99, parseInt(val, 10) || 1));
      } else if (field === 'weight') {
        const num = parseFloat(val);
        act.weight = Number.isFinite(num) && num > 0 ? Math.round(num * 10) / 10 : null;
      }
      act.summary = `${act.exerciseName} ${act.reps}${act.unit} × ${act.sets}セット${act.weight ? ` (${act.weight}kg)` : ''}`;
    } else if (act.type === 'housework') {
      const hwTasks = Array.isArray(state.context.houseworkTasks) ? state.context.houseworkTasks : [];
      const hwCats = (Array.isArray(state.context.houseworkCategories) && state.context.houseworkCategories.length)
        ? state.context.houseworkCategories
        : DEFAULT_HW_CATEGORIES;
      if (field === 'houseworkTask') {
        if (val === '__custom__') {
          act.taskId = '';
          act.isCustom = true;
        } else {
          const t = hwTasks.find((x) => x.id === val);
          if (t) {
            act.taskId = t.id;
            act.taskName = t.name;
            act.category = t.category || '';
            act.emoji = t.emoji || '🧹';
            act.unitPrice = Math.max(0, Math.min(9999999, Math.round(Number(t.unitPrice) || 0)));
            act.isCustom = false;
          }
        }
      } else if (field === 'taskName') {
        act.taskName = val.slice(0, 60);
      } else if (field === 'category') {
        act.category = val;
        const c = hwCats.find((x) => x.name === val);
        if (c && c.emoji) act.emoji = c.emoji;
      } else if (field === 'count') {
        act.count = Math.max(1, Math.min(99, parseInt(val, 10) || 1));
      } else if (field === 'date') {
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) act.date = val;
      } else if (field === 'unitPrice') {
        const num = Math.round(Number(val));
        act.unitPrice = Number.isFinite(num) && num >= 0 ? Math.min(9999999, num) : 0;
      } else if (field === 'memo') {
        act.memo = val.slice(0, 120);
      }
      act.amount = (Number(act.unitPrice) || 0) * (Number(act.count) || 1);
      act.summary = `${act.taskName || '家事'}${act.count > 1 ? ` ×${act.count}` : ''}`;
      const detailParts = [act.date || ''];
      if (act.category) detailParts.push(act.category);
      if (act.amount > 0) detailParts.push(`+${act.amount}P`);
      detailParts.push(act.isCustom || !act.taskId ? '家事タブ（新規登録・未承認）' : '家事タブ（未承認）');
      act.detail = detailParts.filter(Boolean).join(' · ');
    } else if (act.type === 'sleep') {
      if (field === 'sleepMode') act.mode = val;
      else if (field === 'memo') act.memo = val;
      act.summary = act.mode === 'start' ? '就寝開始を記録' : (act.mode === 'end' ? '起床（就寝終了）を記録' : act.summary);
    }
    renderPreviewList();
  };

  async function prefetchAssistantContext({ force = false } = {}) {
    if (!force && state.contextFetchedAt && (Date.now() - state.contextFetchedAt < CONTEXT_CACHE_TTL_MS)) {
      return state.context;
    }
    if (state.contextPrefetchPromise) return state.contextPrefetchPromise;
    const jwt = await getSupabaseJwt();
    if (!jwt) return null;
    const url = `${getWorkerBaseUrl()}/assistant/context${force ? '?refresh=1' : ''}`;
    const p = (async () => {
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: { 'Authorization': `Bearer ${jwt}` }
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && data.ok && data.context && typeof data.context === 'object') {
          state.context = data.context;
          state.contextFetchedAt = Date.now();
          return state.context;
        }
      } catch (_) {
      } finally {
        state.contextPrefetchPromise = null;
      }
      return null;
    })();
    state.contextPrefetchPromise = p;
    return p;
  }

  async function runDumpAssistantParse() {
    if (state.busy) return;
    if (state.listening || state.listeningWanted) stopMic();
    const inputEl = document.getElementById('dump-assistant-input');
    const text = inputEl ? String(inputEl.value || '').trim() : '';
    if (!text) {
      setStatus('話しかけるか、記録したい内容を入力してください。', 'error');
      return;
    }
    const jwt = await getSupabaseJwt();
    if (!jwt) {
      setStatus('ログインが必要です。ログイン後に再度お試しください。', 'error');
      return;
    }
    state.busy = true;
    updateParseButtonUI(true);
    updateCommitButtonUI();
    setStatus('記録内容を解析しています…', 'active', { busy: true });

    try {
      if (state.contextPrefetchPromise) {
        await Promise.race([
          state.contextPrefetchPromise,
          new Promise((resolve) => setTimeout(resolve, 500))
        ]);
      }
      const reqBody = {
        text,
        lang: (window.dumpI18n && typeof window.dumpI18n.getLang === 'function') ? window.dumpI18n.getLang() : 'ja',
        nowIso: new Date().toISOString()
      };
      if (state.contextFetchedAt > 0 && state.context && typeof state.context === 'object') {
        reqBody.context = state.context;
      }
      const res = await fetch(`${getWorkerBaseUrl()}/assistant/parse`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${jwt}`
        },
        body: JSON.stringify(reqBody)
      });
      const data = await res.json();
      if (!res.ok || !data || !data.ok) {
        setStatus(`✕ 解析に失敗しました (${(data && data.error) || res.status})`, 'error');
        return;
      }
      state.engine = String(data.engine || 'rules');
      state.fallbackReason = data.fallbackReason || null;
      if (data.context && typeof data.context === 'object') {
        state.context = data.context;
        state.contextFetchedAt = Date.now();
      }
      state.actions = Array.isArray(data.actions) ? data.actions : [];
      setEngineBadge(state.engine, state.fallbackReason);
      renderPreviewList();
      if (state.actions.length) {
        setStatus(`✓ ${state.actions.length}件の記録候補を作成しました。内容を確認して保存してください。`, 'ok');
      } else {
        setStatus('記録候補を作成できませんでした。表現を変えてお試しください。', 'error');
      }
    } catch (err) {
      setStatus('✕ 通信に失敗しました。接続を確認してください。', 'error');
    } finally {
      state.busy = false;
      updateParseButtonUI(false);
      updateCommitButtonUI();
    }
  }

  async function syncAffectedModulesAfterCommit(committedTypes) {
    const tasks = [];
    if (committedTypes.has('supple') || committedTypes.has('meal')) {
      try { localStorage.removeItem('dump_supple_dirty'); } catch (_) { }
      if (typeof syncSuppleData === 'function') {
        tasks.push(syncSuppleData({ render: true }).catch(() => { }));
      }
    }
    if (committedTypes.has('workout')) {
      try { localStorage.removeItem('dump_workout_dirty'); } catch (_) { }
      if (typeof window.syncWorkoutData === 'function') {
        tasks.push(window.syncWorkoutData({ render: true }).catch(() => { }));
      }
    }
    if (committedTypes.has('housework')) {
      try { localStorage.removeItem('dump_housework_dirty'); } catch (_) { }
      if (typeof window.syncHouseworkData === 'function') {
        tasks.push(window.syncHouseworkData({ render: true, forceCloud: true }).catch(() => { }));
      }
    }
    if (committedTypes.has('checklist')) {
      try { localStorage.removeItem('dump_checklist_dirty'); } catch (_) { }
      if (typeof window.syncChecklistData === 'function') {
        tasks.push(window.syncChecklistData({ render: true }).catch(() => { }));
      }
    }
    if (committedTypes.has('sleep')) {
      if (typeof window.syncSleepData === 'function') {
        tasks.push(window.syncSleepData({ force: true, render: true }).catch(() => { }));
      }
    }
    if (committedTypes.has('inbox')) {
      if (typeof syncInputTabHistoryFromCloud === 'function') {
        tasks.push(syncInputTabHistoryFromCloud({ force: true }).catch(() => { }));
      }
      if (typeof requestCrossDeviceSync === 'function') {
        requestCrossDeviceSync({ force: true, light: false, reason: 'assistant' });
      }
    }
    if (tasks.length) {
      await Promise.allSettled(tasks);
    }
  }

  async function commitDumpAssistantActions() {
    const selected = state.actions.filter((a) => a && a.selected !== false);
    if (!selected.length) return;
    const jwt = await getSupabaseJwt();
    if (!jwt) {
      setStatus('ログインが必要です。', 'error');
      return;
    }

    state.busy = true;
    state.saving = true;
    updateCommitButtonUI();
    setStatus('DUMPへ保存しています…', 'active', { busy: true });

    try {
      const res = await fetch(`${getWorkerBaseUrl()}/assistant/commit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${jwt}`
        },
        body: JSON.stringify({ actions: selected })
      });
      const data = await res.json();
      if (!res.ok || !data || !data.ok) {
        setStatus(`✕ 保存に失敗しました (${(data && data.error) || res.status})`, 'error');
        return;
      }

      state.contextFetchedAt = 0;
      const types = new Set(selected.map((a) => a.type));
      const count = Number(data.savedCount) || selected.length;
      if (typeof showToast === 'function') {
        showToast(`✓ ${count}件をDUMPに記録しました`);
      }
      resetDumpAssistantState();
      closeDumpAssistantModal();
      syncAffectedModulesAfterCommit(types)
        .then(() => {
          if (document.getElementById('home-mode')?.classList.contains('active') && typeof window.renderHomeTab === 'function') {
            window.renderHomeTab();
          }
        })
        .catch(() => { });
    } catch (_) {
      setStatus('✕ 保存通信に失敗しました。', 'error');
    } finally {
      state.busy = false;
      state.saving = false;
      updateCommitButtonUI();
    }
  }

  function openDumpAssistantModal(opts = {}) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (opts.autoMic && !SR && isDumpNativeAndroid()) {
      openNativeVoiceAssistant({ text: typeof opts.initialText === 'string' ? opts.initialText : '', autoMic: true });
      return;
    }
    const modal = document.getElementById('dump-assistant-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    updateAssistantTodayUI();

    const inputEl = document.getElementById('dump-assistant-input');
    if (!opts.keepPreview) {
      resetDumpAssistantState();
    }
    prefetchAssistantContext();
    if (typeof opts.initialText === 'string' && inputEl) {
      inputEl.value = opts.initialText;
    }
    updateMicButtonUI();
    updateParseButtonUI(false);
    updateCommitButtonUI();
    setStatus('例: 「プロテイン飲んだ。昼にパスタ。洗濯物を干した。買い物リストに卵追加」', 'normal');

    if (opts.autoMic) {
      setTimeout(() => startMic(), 180);
    } else if (inputEl) {
      setTimeout(() => {
        try { inputEl.focus(); } catch (_) { }
      }, 80);
    }
  }

  function closeDumpAssistantModal() {
    stopMic();
    const modal = document.getElementById('dump-assistant-modal');
    if (modal) modal.classList.add('hidden');
    resetDumpAssistantState();
  }

  function toggleDumpAssistantMic() {
    if (state.listening || state.listeningWanted) stopMic({ promptParse: true });
    else startMic();
  }

  async function refreshDumpAssistantSettingsCard() {
    const badge = document.getElementById('assistant-settings-engine-badge');
    const routineInput = document.getElementById('assistant-routine-url-input');
    const nativeBtn = document.getElementById('assistant-android-native-btn');
    const apkLink = document.getElementById('assistant-android-apk-link');
    const isNative = isDumpNativeAndroid();
    if (nativeBtn) nativeBtn.classList.toggle('hidden', !isNative);
    if (apkLink) apkLink.classList.toggle('hidden', isNative);
    if (routineInput) routineInput.value = ASSISTANT_ROUTINE_URL;
    refreshDumpTasksBridgeStatus();
    if (!badge) return;
    const jwt = await getSupabaseJwt();
    if (!jwt) {
      badge.textContent = '未ログイン';
      return;
    }
    try {
      const res = await fetch(`${getWorkerBaseUrl()}/assistant/status`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${jwt}` }
      });
      const data = await res.json();
      if (res.ok && data && data.ok) {
        if (data.geminiConfigured) {
          badge.textContent = `Gemini AI (${data.model || 'gemini-3.5-flash-lite'})`;
          badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-indigo-500/45 bg-indigo-950/40 text-indigo-200';
        } else {
          badge.textContent = 'ルール解析 (APIキー未設定)';
          badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-cyan-600/45 bg-cyan-950/40 text-cyan-200';
        }
      }
    } catch (_) { }
  }

  function renderDumpTasksBridgeUI(data) {
    const badge = document.getElementById('assistant-tasks-status-badge');
    const authBanner = document.getElementById('assistant-tasks-auth-banner');
    const editorLink = document.getElementById('assistant-tasks-editor-link');
    const listInput = document.getElementById('assistant-tasks-list-name');
    const watchCb = document.getElementById('assistant-tasks-watch-default');
    const disableBtn = document.getElementById('assistant-tasks-disable-btn');
    const lastSyncEl = document.getElementById('assistant-tasks-last-sync');
    const logsEl = document.getElementById('assistant-tasks-recent-logs');
    if (!badge) return;

    if (!data || !data.ok) {
      badge.textContent = '取得エラー';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-rose-500/45 bg-rose-950/40 text-rose-200';
      return;
    }

    if (editorLink && data.scriptEditorUrl) editorLink.href = data.scriptEditorUrl;
    if (listInput && data.listName && document.activeElement !== listInput) listInput.value = data.listName;
    if (watchCb) watchCb.checked = data.watchDefaultPrefix !== false;
    if (authBanner) authBanner.classList.toggle('hidden', !data.authRequired);
    if (disableBtn) disableBtn.classList.toggle('hidden', !data.triggerActive);

    if (data.authRequired) {
      badge.textContent = '初回権限許可が必要';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-amber-500/50 bg-amber-950/50 text-amber-200';
    } else if (data.triggerActive && data.tokenConfigured) {
      badge.textContent = '稼働中（1分おき）';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-emerald-500/50 bg-emerald-950/50 text-emerald-200';
    } else {
      badge.textContent = '未有効化';
      badge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-slate-600/60 bg-slate-900/60 text-slate-300';
    }

    if (lastSyncEl) {
      const parts = [];
      if (data.lastSyncAt) parts.push(`最終確認: ${data.lastSyncAt}`);
      if (data.lastStatus) parts.push(data.lastStatus);
      if (data.targetListExists) parts.push(`対象リスト「${data.listName}」検出済`);
      lastSyncEl.textContent = parts.join(' · ') || '「自動取り込みを有効化」を押すと1分おきに自動同期します';
    }

    if (logsEl) {
      const logs = Array.isArray(data.recentLogs) ? data.recentLogs : [];
      if (!logs.length) {
        logsEl.innerHTML = '';
      } else {
        logsEl.innerHTML = logs.slice(0, 5).map((l) => {
          const sums = Array.isArray(l.summaries) ? l.summaries.join(' / ') : '';
          return `
            <div class="rounded-lg border border-slate-700/60 bg-black/30 px-2.5 py-1.5 text-[10px]">
              <div class="flex items-center justify-between gap-2 text-slate-400 font-bold">
                <span>${esc(l.at || '')}</span>
                <span>${l.engine === 'gemini' ? '✨ Gemini' : '⚡ ルール'} · ${esc(l.savedCount || 0)}件</span>
              </div>
              <div class="text-slate-200 font-bold truncate mt-0.5">「${esc(l.text || '')}」</div>
              ${sums ? `<div class="text-emerald-300/90 font-bold truncate">→ ${esc(sums)}</div>` : ''}
            </div>
          `;
        }).join('');
      }
    }
  }

  async function refreshDumpTasksBridgeStatus() {
    if (typeof callAPI !== 'function') return null;
    try {
      const res = await callAPI('getAssistantTasksBridgeStatus', {}, { silent: true });
      renderDumpTasksBridgeUI(res);
      return res;
    } catch (_) {
      return null;
    }
  }

  async function configureDumpTasksBridge(enabled) {
    if (typeof callAPI !== 'function') return;
    const enableBtn = document.getElementById('assistant-tasks-enable-btn');
    const disableBtn = document.getElementById('assistant-tasks-disable-btn');
    const listInput = document.getElementById('assistant-tasks-list-name');
    const watchCb = document.getElementById('assistant-tasks-watch-default');
    const listName = (listInput && listInput.value.trim()) || 'DUMP';
    const watchDefaultPrefix = watchCb ? watchCb.checked : true;

    if (enableBtn) enableBtn.disabled = true;
    if (disableBtn) disableBtn.disabled = true;
    try {
      let token = '';
      if (enabled) {
        const sleepStateRes = await callAPI('getSleepState', {}, { silent: true });
        token = String(sleepStateRes && sleepStateRes.settings && sleepStateRes.settings.webhookToken || '').trim();
        if (!token) {
          if (typeof showToast === 'function') showToast('連携トークンの取得に失敗しました');
          return;
        }
      }
      const res = await callAPI('configureAssistantTasksBridge', {
        enabled: !!enabled,
        token,
        listName,
        watchDefaultPrefix
      }, { silent: true });
      if (!res || !res.ok) {
        if (typeof showToast === 'function') showToast('設定に失敗しました: ' + ((res && res.error) || 'unknown'));
        return;
      }
      renderDumpTasksBridgeUI(res);
      if (typeof showToast === 'function') {
        showToast(enabled ? 'Google ToDoリスト自動取り込みを有効化しました' : '自動取り込みを停止しました');
      }
    } finally {
      if (enableBtn) enableBtn.disabled = false;
      if (disableBtn) disableBtn.disabled = false;
    }
  }

  async function runDumpTasksBridgeNow() {
    if (typeof callAPI !== 'function') return;
    const syncBtn = document.getElementById('assistant-tasks-sync-btn');
    if (syncBtn) syncBtn.disabled = true;
    try {
      const res = await callAPI('runAssistantTasksBridgeNow', {}, { silent: true });
      renderDumpTasksBridgeUI(res);
      const count = Number(res && res.processedCount) || 0;
      if (count > 0) {
        await syncAffectedModulesAfterCommit(new Set(['supple', 'meal', 'workout', 'housework', 'checklist', 'sleep', 'inbox']));
        if (typeof showToast === 'function') showToast(`✓ Google ToDoから ${count}件を取り込みました`);
      } else if (res && res.authRequired) {
        if (typeof showToast === 'function') showToast('初回のみ Apps Script 側で Google Tasks 権限を許可してください');
      } else if (res && res.runError) {
        if (typeof showToast === 'function') showToast('取り込みエラー: ' + res.runError);
      } else {
        if (typeof showToast === 'function') showToast('新しいDUMPタスクはありませんでした');
      }
    } finally {
      if (syncBtn) syncBtn.disabled = false;
    }
  }

  async function copyDumpAssistantRoutineUrl() {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(ASSISTANT_ROUTINE_URL);
      } else {
        const el = document.getElementById('assistant-routine-url-input');
        if (el) {
          el.select();
          document.execCommand('copy');
        }
      }
      if (typeof showToast === 'function') showToast('音声起動URLをコピーしました');
    } catch (_) {
      if (typeof showToast === 'function') showToast('URLをコピーできませんでした');
    }
  }

  async function copyDumpMcpUrl() {
    const mcpUrl = `${getWorkerBaseUrl()}/mcp`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(mcpUrl);
      } else {
        const el = document.getElementById('assistant-mcp-url-input');
        if (el) {
          el.select();
          document.execCommand('copy');
        }
      }
      if (typeof showToast === 'function') showToast('MCPサーバーURLをコピーしました');
    } catch (_) {
      if (typeof showToast === 'function') showToast('URLをコピーできませんでした');
    }
  }

  window.openDumpAssistantModal = openDumpAssistantModal;
  window.closeDumpAssistantModal = closeDumpAssistantModal;
  window.toggleDumpAssistantMic = toggleDumpAssistantMic;
  window.runDumpAssistantParse = runDumpAssistantParse;
  window.commitDumpAssistantActions = commitDumpAssistantActions;
  window.refreshDumpAssistantSettingsCard = refreshDumpAssistantSettingsCard;
  window.refreshDumpTasksBridgeStatus = refreshDumpTasksBridgeStatus;
  window.configureDumpTasksBridge = configureDumpTasksBridge;
  window.runDumpTasksBridgeNow = runDumpTasksBridgeNow;
  window.copyDumpAssistantRoutineUrl = copyDumpAssistantRoutineUrl;
  window.copyDumpMcpUrl = copyDumpMcpUrl;
  window.openNativeVoiceAssistant = openNativeVoiceAssistant;

  window.addEventListener('dump:native-voice-committed', () => {
    syncAffectedModulesAfterCommit(new Set(['supple', 'meal', 'workout', 'housework', 'checklist', 'sleep', 'inbox']));
    if (document.getElementById('home-mode')?.classList.contains('active') && typeof window.renderHomeTab === 'function') {
      window.renderHomeTab();
    }
  });

  window.addEventListener('dump:language-changed', () => {
    updateMicButtonUI();
    updateParseButtonUI();
    updateCommitButtonUI();
    updateAssistantTodayUI();
    if (state.engine) setEngineBadge(state.engine, state.fallbackReason);
  });
})();
