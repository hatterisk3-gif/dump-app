// ============================================================
// DUMP App Authentication & Per-Account Isolation Module
// ============================================================
(function () {
  const SUPABASE_URL = 'https://nxtrrqkxcmkfjblbwleo.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im54dHJycWt4Y21rZmpibGJ3bGVvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NjEwMjAsImV4cCI6MjExMTAzNzAyMH0.Az8EYMaf1_3-AYqe7kf-lXU4UFswpcokD_J8kzL489o';
  const AUTH_STORAGE_KEY = 'dump_sb_auth_v1';
  const ACTIVE_USER_KEY = 'dump_active_user_id';
  const PRESERVED_DEVICE_KEYS = new Set([
    'setting_language',
    'setting_color_theme',
    'setting_ui_style',
    'setting_frame_style',
    'setting_lightweight_mode',
    'dump_boot_splash_style'
  ]);
  function tr(text) {
    return (window.dumpI18n && typeof window.dumpI18n.translateText === 'function')
      ? window.dumpI18n.translateText(text)
      : text;
  }
  const SW_USER_CACHES = ['dump-pending-writes-v1', 'dump-input-draft-v1'];

  let supabaseClient = null;
  let currentSession = null;
  let initPromise = null;
  let recoveryMode = false;
  let authMode = 'login'; // 'login' | 'signup' | 'reset' | 'recovery'
  let authBusy = false;
  let onAuthenticatedCallback = null;
  let authenticatedFiredForBoot = false;
  let legacyClaimStatusCache = null;
  let legacyPromptDismissedThisSession = false;
  let lastAuthMsg = { text: '', tone: '' };

  // WebView: keep Supabase's session outside the app's localStorage cache.
  // Only import on database creation, never fall back to a stale session after logout.
  function createAndroidAuthStorage() {
    const storeName = 'auth';
    let opening;
    function open() {
      if (!opening) opening = new Promise((resolve, reject) => {
        const request = indexedDB.open('dump-android-auth', 1);
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore(storeName);
          try {
            const previous = localStorage.getItem(AUTH_STORAGE_KEY);
            if (previous) store.put(previous, AUTH_STORAGE_KEY);
          } catch (_) { }
        };
        request.onerror = () => { opening = null; reject(request.error); };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => db.close();
          db.onclose = () => { opening = null; };
          try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (_) { }
          resolve(db);
        };
      });
      return opening;
    }
    async function transact(mode, operation) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode, { durability: 'strict' });
        const request = operation(tx.objectStore(storeName));
        tx.oncomplete = () => resolve(request.result ?? null);
        tx.onabort = () => reject(tx.error || new Error('認証情報を保存できませんでした'));
      });
    }
    return {
      getItem: key => transact('readonly', store => store.get(key)),
      setItem: (key, value) => transact('readwrite', store => store.put(value, key)),
      removeItem: key => transact('readwrite', store => store.delete(key)),
      clear: () => transact('readwrite', store => store.clear())
    };
  }

  const androidAuthStorage = navigator.userAgent.includes('DumpAndroid/') && window.indexedDB
    ? createAndroidAuthStorage() : null;

  function getAuthRedirectUrl() {
    try {
      const origin = String(window.location.origin || '');
      const pathname = String(window.location.pathname || '/');
      if (!origin || origin === 'null') return undefined;
      return origin + pathname;
    } catch (_) {
      return undefined;
    }
  }

  function ensureClient() {
    if (supabaseClient) return supabaseClient;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      return null;
    }
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        ...(androidAuthStorage ? { storage: androidAuthStorage } : {}),
        storageKey: AUTH_STORAGE_KEY
      }
    });
    window.dumpSupabase = supabaseClient;
    return supabaseClient;
  }

  function clearSwUserCaches() {
    if (typeof caches === 'undefined' || typeof caches.delete !== 'function') return;
    SW_USER_CACHES.forEach((name) => {
      try { caches.delete(name).catch(() => { }); } catch (_) { }
    });
  }

  function clearUserLocalCaches(options) {
    const opts = options || {};
    const keepAuth = !!opts.keepAuth;
    try {
      const toRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (PRESERVED_DEVICE_KEYS.has(key)) continue;
        if (keepAuth && (key === ACTIVE_USER_KEY || key.indexOf(AUTH_STORAGE_KEY) === 0)) {
          continue;
        }
        toRemove.push(key);
      }
      toRemove.forEach((k) => {
        try { localStorage.removeItem(k); } catch (_) { }
      });
    } catch (e) {
      console.warn('clearUserLocalCaches failed:', e);
    }
    clearSwUserCaches();
  }

  function ensureLocalStorageMatchesUser(userId) {
    if (!userId) return false;
    const uid = String(userId);
    let prev = '';
    try {
      prev = String(localStorage.getItem(ACTIVE_USER_KEY) || '');
    } catch (_) {
      prev = '';
    }
    if (prev !== uid) {
      clearUserLocalCaches({ keepAuth: true });
      try {
        localStorage.setItem(ACTIVE_USER_KEY, uid);
      } catch (_) { }
      return true;
    }
    return false;
  }

  function parseAuthParamsFromUrl() {
    const result = {
      hasOAuthParams: false,
      error: '',
      errorDescription: '',
      type: ''
    };
    try {
      const searchParams = new URLSearchParams(window.location.search || '');
      const hashRaw = String(window.location.hash || '').replace(/^#/, '');
      const hashParams = new URLSearchParams(hashRaw.includes('=') ? hashRaw : '');

      const err = searchParams.get('error') || hashParams.get('error') || '';
      const errDesc = searchParams.get('error_description') || hashParams.get('error_description') || '';
      const type = searchParams.get('type') || hashParams.get('type') || '';
      const hasCode = searchParams.has('code');
      const hasAccessToken = hashParams.has('access_token');

      if (err || errDesc || hasCode || hasAccessToken || searchParams.has('state')) {
        result.hasOAuthParams = true;
      }
      result.error = err;
      result.errorDescription = errDesc;
      result.type = type;
    } catch (_) { }
    return result;
  }

  function stripOAuthParamsFromUrl() {
    try {
      const url = new URL(window.location.href);
      const authQueryKeys = ['code', 'state', 'error', 'error_code', 'error_description', 'type', 'token_hash'];
      let changed = false;
      authQueryKeys.forEach((k) => {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k);
          changed = true;
        }
      });
      const hashRaw = String(url.hash || '').replace(/^#/, '');
      if (hashRaw && (
        hashRaw.indexOf('access_token=') >= 0
        || hashRaw.indexOf('refresh_token=') >= 0
        || hashRaw.indexOf('error=') >= 0
        || hashRaw.indexOf('type=recovery') >= 0
      )) {
        url.hash = '';
        changed = true;
      }
      if (changed && window.history && typeof window.history.replaceState === 'function') {
        const clean = url.pathname + (url.search ? url.search : '') + (url.hash ? url.hash : '');
        window.history.replaceState(null, '', clean || './');
      }
    } catch (_) { }
  }

  function translateAuthError(err) {
    if (!err) return '認証エラーが発生しました。';
    const raw = typeof err === 'string'
      ? err
      : String(err.message || err.error_description || err.msg || err.code || '');
    const lower = raw.toLowerCase();

    if (!raw) return '認証エラーが発生しました。';
    if (lower.includes('invalid login credentials')) {
      return 'メールアドレスまたはパスワードが正しくありません。';
    }
    if (lower.includes('email not confirmed')) {
      return 'メールアドレスの確認が完了していません。受信メールのリンクを開いてからログインしてください。';
    }
    if (lower.includes('user already registered') || lower.includes('already been registered')) {
      return 'このメールアドレスは既に登録されています。ログインをお試しください。';
    }
    if (lower.includes('password should be at least') || lower.includes('weak password')) {
      return 'パスワードは6文字以上で設定してください。';
    }
    if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
      return '有効なメールアドレスを入力してください。';
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return '試行回数が上限に達しました。少し時間をおいてから再度お試しください。';
    }
    if (lower.includes('unsupported provider') || lower.includes('provider is not enabled') || lower.includes('validation_failed')) {
      return 'このログイン方法（Google / LINE）はSupabase側でまだ有効化されていません。設定完了後に再度お試しください。';
    }
    if (lower.includes('access_denied') || lower.includes('user cancelled') || lower.includes('user canceled')) {
      return 'ログインがキャンセルされました。';
    }
    if (lower.includes('network') || lower.includes('failed to fetch')) {
      return '通信エラーが発生しました。ネットワーク接続を確認してください。';
    }
    if (lower.includes('same_password') || lower.includes('different from the old password')) {
      return '新しいパスワードは現在と異なるものを設定してください。';
    }
    return raw;
  }

  function setAuthMessage(text, tone) {
    lastAuthMsg = { text: text || '', tone: tone || '' };
    const el = document.getElementById('auth-message');
    if (!el) return;
    if (!text) {
      el.textContent = '';
      el.className = 'hidden rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed';
      return;
    }
    el.textContent = tr(text);
    if (tone === 'ok') {
      el.className = 'rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed bg-emerald-950/70 border border-emerald-500/40 text-emerald-200';
    } else if (tone === 'info') {
      el.className = 'rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed bg-cyan-950/70 border border-cyan-500/40 text-cyan-200';
    } else {
      el.className = 'rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed bg-rose-950/75 border border-rose-500/45 text-rose-200';
    }
  }

  function setAuthLoading(busy, label) {
    authBusy = !!busy;
    const screen = document.getElementById('auth-screen');
    if (!screen) return;
    const controls = screen.querySelectorAll('button, input');
    controls.forEach((el) => {
      if (busy) {
        el.setAttribute('data-prev-disabled', el.disabled ? '1' : '0');
        el.disabled = true;
      } else {
        if (el.getAttribute('data-prev-disabled') !== '1') {
          el.disabled = false;
        }
        el.removeAttribute('data-prev-disabled');
      }
    });
    const submitBtn = document.getElementById('auth-email-submit-btn');
    if (submitBtn && label) {
      submitBtn.textContent = tr(label);
    } else if (submitBtn && !busy) {
      submitBtn.textContent = tr(authMode === 'signup' ? 'アカウントを作成' : 'メールでログイン');
    }
  }

  function setAuthTab(mode) {
    authMode = (mode === 'signup' || mode === 'reset' || mode === 'recovery') ? mode : 'login';
    const tabLogin = document.getElementById('auth-tab-login');
    const tabSignup = document.getElementById('auth-tab-signup');
    const oauthSection = document.getElementById('auth-oauth-section');
    const tabBar = document.getElementById('auth-mode-tabs');
    const emailForm = document.getElementById('auth-email-form');
    const resetForm = document.getElementById('auth-reset-form');
    const recoveryForm = document.getElementById('auth-recovery-form');
    const displayNameWrap = document.getElementById('auth-display-name-wrap');
    const profileFieldsWrap = document.getElementById('auth-profile-fields-wrap');
    const forgotLink = document.getElementById('auth-forgot-btn');
    const submitBtn = document.getElementById('auth-email-submit-btn');
    const passwordInput = document.getElementById('auth-password');

    setAuthMessage('');

    const activeCls = 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 shadow-sm';
    const inactiveCls = 'text-slate-400 border border-transparent hover:text-slate-200';

    if (tabLogin) {
      tabLogin.className = 'flex-1 h-10 rounded-xl text-xs font-extrabold transition ' + (authMode === 'login' ? activeCls : inactiveCls);
    }
    if (tabSignup) {
      tabSignup.className = 'flex-1 h-10 rounded-xl text-xs font-extrabold transition ' + (authMode === 'signup' ? activeCls : inactiveCls);
    }

    const isOAuthVisible = authMode === 'login' || authMode === 'signup';
    if (oauthSection) oauthSection.classList.toggle('hidden', !isOAuthVisible);
    if (tabBar) tabBar.classList.toggle('hidden', !isOAuthVisible);
    if (emailForm) emailForm.classList.toggle('hidden', !isOAuthVisible);
    if (resetForm) resetForm.classList.toggle('hidden', authMode !== 'reset');
    if (recoveryForm) recoveryForm.classList.toggle('hidden', authMode !== 'recovery');

    if (displayNameWrap) displayNameWrap.classList.toggle('hidden', authMode !== 'signup');
    if (profileFieldsWrap) profileFieldsWrap.classList.toggle('hidden', authMode !== 'signup');
    if (forgotLink) forgotLink.classList.toggle('hidden', authMode !== 'login');
    if (submitBtn) {
      submitBtn.textContent = tr(authMode === 'signup' ? 'アカウントを作成' : 'メールでログイン');
    }
    if (passwordInput) {
      passwordInput.setAttribute('autocomplete', authMode === 'signup' ? 'new-password' : 'current-password');
    }
  }

  function togglePasswordVisibility(inputId, btnEl) {
    const id = inputId || 'auth-password';
    const input = document.getElementById(id);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    if (btnEl) {
      btnEl.textContent = tr(show ? '隠す' : '表示');
    }
  }

  function showAuthGate(message, tone) {
    try {
      document.documentElement.setAttribute('data-auth-gate', '1');
    } catch (_) { }
    const screen = document.getElementById('auth-screen');
    if (screen) {
      screen.classList.remove('hidden');
      screen.removeAttribute('aria-hidden');
      screen.removeAttribute('inert');
    }
    if (recoveryMode) {
      setAuthTab('recovery');
    }
    const androidUpdate = document.getElementById('auth-android-update');
    if (androidUpdate) androidUpdate.hidden = !/DumpAndroid\/1(\D|$)/.test(navigator.userAgent);
    if (message) {
      setAuthMessage(message, tone || 'error');
    }
  }

  function hideAuthGate() {
    try {
      document.documentElement.removeAttribute('data-auth-gate');
    } catch (_) { }
    const screen = document.getElementById('auth-screen');
    if (screen) {
      screen.classList.add('hidden');
      screen.setAttribute('aria-hidden', 'true');
      screen.setAttribute('inert', '');
    }
    setAuthMessage('');
  }

  function triggerOnAuthenticated() {
    try { window.dispatchEvent(new CustomEvent('dump:auth-ready')); } catch (_) { }
    if (authenticatedFiredForBoot) return;
    if (typeof onAuthenticatedCallback === 'function') {
      authenticatedFiredForBoot = true;
      const cb = onAuthenticatedCallback;
      try {
        cb(currentSession);
      } catch (e) {
        console.error('onAuthenticated callback failed:', e);
      }
    }
  }

  function setOnAuthenticated(cb) {
    onAuthenticatedCallback = typeof cb === 'function' ? cb : null;
  }

  async function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const urlInfo = parseAuthParamsFromUrl();
      if (urlInfo.type === 'recovery') {
        recoveryMode = true;
      }

      const client = ensureClient();
      if (!client) {
        return {
          session: null,
          error: '認証ライブラリを読み込めませんでした。ネットワークを確認して再読み込みしてください。',
          recoveryMode: false
        };
      }

      client.auth.onAuthStateChange((event, session) => {
        currentSession = session || null;
        if (event === 'PASSWORD_RECOVERY') {
          recoveryMode = true;
          showAuthGate('新しいパスワードを設定してください。', 'info');
          setAuthTab('recovery');
          return;
        }
        if (event === 'SIGNED_OUT') {
          currentSession = null;
          recoveryMode = false;
          authenticatedFiredForBoot = false;
          return;
        }
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          if (currentSession && currentSession.user && !recoveryMode) {
            ensureLocalStorageMatchesUser(currentSession.user.id);
            hideAuthGate();
            renderAccountCard();
            triggerOnAuthenticated();
          }
        }
      });

      let session = null;
      let initError = '';
      try {
        let res = await client.auth.getSession();
        if (androidAuthStorage && res.error?.name === 'AuthRetryableFetchError') {
          // Android can resume the WebView before its network is ready.
          await new Promise(resolve => setTimeout(resolve, 1200));
          res = await client.auth.getSession();
        }
        if (res && res.error) {
          initError = translateAuthError(res.error);
        } else if (res && res.data && res.data.session) {
          session = res.data.session;
        }
      } catch (e) {
        initError = translateAuthError(e);
      }

      if (urlInfo.error || urlInfo.errorDescription) {
        initError = translateAuthError(urlInfo.errorDescription || urlInfo.error);
      }

      if (urlInfo.hasOAuthParams) {
        stripOAuthParamsFromUrl();
      }

      currentSession = session;
      if (session && session.user && !recoveryMode) {
        ensureLocalStorageMatchesUser(session.user.id);
      }

      return {
        session,
        error: initError,
        recoveryMode
      };
    })();
    return initPromise;
  }

  function getAccessTokenSync() {
    return (currentSession && currentSession.access_token) ? String(currentSession.access_token) : '';
  }

  async function getAccessToken() {
    const client = ensureClient();
    if (!client) return getAccessTokenSync();
    const nowSec = Math.floor(Date.now() / 1000);
    if (currentSession && currentSession.access_token) {
      const exp = Number(currentSession.expires_at || 0);
      if (!exp || exp - nowSec > 60) {
        return String(currentSession.access_token);
      }
    }
    try {
      const { data, error } = await client.auth.getSession();
      if (!error && data && data.session && data.session.access_token) {
        currentSession = data.session;
        return String(data.session.access_token);
      }
      if (currentSession && currentSession.refresh_token) {
        const refreshed = await client.auth.refreshSession();
        if (refreshed && refreshed.data && refreshed.data.session && refreshed.data.session.access_token) {
          currentSession = refreshed.data.session;
          return String(refreshed.data.session.access_token);
        }
      }
    } catch (_) { }
    currentSession = null;
    return '';
  }

  function getSession() {
    return currentSession;
  }

  function getUser() {
    return currentSession && currentSession.user ? currentSession.user : null;
  }

  function isRecoveryMode() {
    return recoveryMode;
  }

  function formatProviderLabel(rawProvider) {
    const p = String(rawProvider || '').toLowerCase();
    if (p === 'google') return 'Google';
    if (p === 'custom:line' || p === 'line') return 'LINE';
    if (p === 'email') return 'メール';
    return p || 'アカウント';
  }

  function normalizeGender(raw) {
    const g = String(raw || '').trim().toLowerCase();
    if (g === 'male' || g === 'female' || g === 'other') return g;
    return '';
  }

  function normalizeBirthDate(raw) {
    const s = String(raw || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    return s;
  }

  function getUserProfile() {
    const user = getUser();
    if (!user) return { gender: '', birthDate: '' };
    const meta = user.user_metadata || {};
    return {
      gender: normalizeGender(meta.gender),
      birthDate: normalizeBirthDate(meta.birth_date || meta.birthDate)
    };
  }

  function shouldShowAbstinenceTab() {
    return getUserProfile().gender === 'male';
  }

  function getUserDisplayInfo() {
    const user = getUser();
    if (!user) return null;
    const meta = user.user_metadata || {};
    const appMeta = user.app_metadata || {};
    const rawProvider = appMeta.provider
      || (Array.isArray(user.identities) && user.identities[0] && user.identities[0].provider)
      || 'email';
    const name = String(
      meta.full_name
      || meta.name
      || meta.display_name
      || meta.preferred_username
      || (user.email ? String(user.email).split('@')[0] : '')
      || 'DUMPユーザー'
    ).trim();
    const email = String(user.email || '').trim();
    const avatarUrl = String(meta.avatar_url || meta.picture || '').trim();
    const userId = String(user.id || '');
    const gender = normalizeGender(meta.gender);
    const birthDate = normalizeBirthDate(meta.birth_date || meta.birthDate);
    return {
      userId,
      shortId: userId ? userId.slice(0, 8) : '',
      name,
      email,
      avatarUrl,
      gender,
      birthDate,
      provider: rawProvider,
      providerLabel: formatProviderLabel(rawProvider)
    };
  }

  async function signInWithOAuthProvider(provider) {
    const client = ensureClient();
    if (!client) {
      setAuthMessage('認証ライブラリが読み込まれていません。再読み込みしてください。', 'error');
      return;
    }
    if (authBusy) return;
    setAuthMessage('');
    setAuthLoading(true);
    try {
      const androidApp = navigator.userAgent.includes('DumpAndroid/2');
      const options = {
        redirectTo: androidApp ? 'https://dump-app.pages.dev/android-login' : getAuthRedirectUrl()
      };
      if (provider === 'google') {
        options.queryParams = { prompt: 'select_account' };
      }
      const { error } = await client.auth.signInWithOAuth({
        provider,
        options
      });
      if (error) {
        setAuthLoading(false);
        setAuthMessage(translateAuthError(error), 'error');
      } else if (androidApp) {
        // If the user cancels in the external browser, the WebView never navigates.
        setAuthLoading(false);
      }
    } catch (e) {
      setAuthLoading(false);
      setAuthMessage(translateAuthError(e), 'error');
    }
  }

  function signInWithGoogle() {
    return signInWithOAuthProvider('google');
  }

  function signInWithLine() {
    return signInWithOAuthProvider('custom:line');
  }

  async function signInWithEmail(email, password) {
    const client = ensureClient();
    if (!client) {
      setAuthMessage('認証ライブラリが読み込まれていません。再読み込みしてください。', 'error');
      return;
    }
    const cleanEmail = String(email || '').trim();
    const pw = String(password || '');
    if (!cleanEmail || !pw) {
      setAuthMessage('メールアドレスとパスワードを入力してください。', 'error');
      return;
    }
    setAuthMessage('');
    setAuthLoading(true, 'ログイン中...');
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: cleanEmail,
        password: pw
      });
      if (error) {
        setAuthLoading(false);
        setAuthMessage(translateAuthError(error), 'error');
        return;
      }
      currentSession = (data && data.session) || null;
      recoveryMode = false;
      setAuthLoading(false);
      if (currentSession && currentSession.user) {
        ensureLocalStorageMatchesUser(currentSession.user.id);
        hideAuthGate();
        renderAccountCard();
        triggerOnAuthenticated();
      }
    } catch (e) {
      setAuthLoading(false);
      setAuthMessage(translateAuthError(e), 'error');
    }
  }

  async function signUpWithEmail(email, password, displayName, profile) {
    const client = ensureClient();
    if (!client) {
      setAuthMessage('認証ライブラリが読み込まれていません。再読み込みしてください。', 'error');
      return;
    }
    const cleanEmail = String(email || '').trim();
    const pw = String(password || '');
    const cleanName = String(displayName || '').trim();
    const cleanGender = normalizeGender(profile && profile.gender);
    const cleanBirthDate = normalizeBirthDate(profile && profile.birthDate);
    if (!cleanEmail || !pw) {
      setAuthMessage('メールアドレスとパスワードを入力してください。', 'error');
      return;
    }
    if (pw.length < 6) {
      setAuthMessage('パスワードは6文字以上で入力してください。', 'error');
      return;
    }
    const userData = {};
    if (cleanName) userData.full_name = cleanName;
    if (cleanGender) userData.gender = cleanGender;
    if (cleanBirthDate) userData.birth_date = cleanBirthDate;

    setAuthMessage('');
    setAuthLoading(true, '作成中...');
    try {
      const { data, error } = await client.auth.signUp({
        email: cleanEmail,
        password: pw,
        options: {
          emailRedirectTo: getAuthRedirectUrl(),
          data: userData
        }
      });
      setAuthLoading(false);
      if (error) {
        setAuthMessage(translateAuthError(error), 'error');
        return;
      }
      if (data && data.session && data.session.user) {
        currentSession = data.session;
        recoveryMode = false;
        ensureLocalStorageMatchesUser(data.session.user.id);
        hideAuthGate();
        renderAccountCard();
        triggerOnAuthenticated();
      } else {
        setAuthMessage('確認メールを送信しました。メール内のリンクを開いて登録を完了してください。', 'ok');
        setAuthTab('login');
        const msg = document.getElementById('auth-message');
        if (msg) {
          setAuthMessage('確認メールを送信しました。メール内のリンクを開いて登録を完了してください。', 'ok');
        }
      }
    } catch (e) {
      setAuthLoading(false);
      setAuthMessage(translateAuthError(e), 'error');
    }
  }

  async function sendPasswordReset(email) {
    const client = ensureClient();
    if (!client) {
      setAuthMessage('認証ライブラリが読み込まれていません。', 'error');
      return;
    }
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) {
      setAuthMessage('登録済みのメールアドレスを入力してください。', 'error');
      return;
    }
    setAuthMessage('');
    setAuthLoading(true);
    try {
      const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: getAuthRedirectUrl()
      });
      setAuthLoading(false);
      if (error) {
        setAuthMessage(translateAuthError(error), 'error');
        return;
      }
      setAuthMessage('パスワード再設定用のメールを送信しました。メール内のリンクから新しいパスワードを設定してください。', 'ok');
    } catch (e) {
      setAuthLoading(false);
      setAuthMessage(translateAuthError(e), 'error');
    }
  }

  async function updatePassword(newPassword) {
    const client = ensureClient();
    if (!client) {
      setAuthMessage('認証ライブラリが読み込まれていません。', 'error');
      return;
    }
    const pw = String(newPassword || '');
    if (pw.length < 6) {
      setAuthMessage('新しいパスワードは6文字以上で入力してください。', 'error');
      return;
    }
    setAuthMessage('');
    setAuthLoading(true);
    try {
      const { data, error } = await client.auth.updateUser({ password: pw });
      setAuthLoading(false);
      if (error) {
        setAuthMessage(translateAuthError(error), 'error');
        return;
      }
      recoveryMode = false;
      if (data && data.user) {
        const sessRes = await client.auth.getSession();
        currentSession = (sessRes && sessRes.data && sessRes.data.session) || currentSession;
        if (currentSession && currentSession.user) {
          ensureLocalStorageMatchesUser(currentSession.user.id);
          hideAuthGate();
          renderAccountCard();
          triggerOnAuthenticated();
          return;
        }
      }
      setAuthTab('login');
      setAuthMessage('パスワードを更新しました。新しいパスワードでログインしてください。', 'ok');
    } catch (e) {
      setAuthLoading(false);
      setAuthMessage(translateAuthError(e), 'error');
    }
  }

  function submitEmailAuthForm(event) {
    if (event) event.preventDefault();
    if (authBusy) return;
    const emailEl = document.getElementById('auth-email');
    const pwEl = document.getElementById('auth-password');
    const nameEl = document.getElementById('auth-display-name');
    const genderEl = document.getElementById('auth-gender');
    const birthDateEl = document.getElementById('auth-birth-date');
    const email = emailEl ? emailEl.value : '';
    const pw = pwEl ? pwEl.value : '';
    const name = nameEl ? nameEl.value : '';
    const gender = genderEl ? genderEl.value : '';
    const birthDate = birthDateEl ? birthDateEl.value : '';
    if (authMode === 'signup') {
      signUpWithEmail(email, pw, name, { gender, birthDate });
    } else {
      signInWithEmail(email, pw);
    }
  }

  async function saveAccountProfile() {
    const client = ensureClient();
    const genderEl = document.getElementById('settings-account-gender');
    const birthEl = document.getElementById('settings-account-birth-date');
    const statusEl = document.getElementById('settings-account-profile-status');
    const saveBtn = document.getElementById('settings-account-profile-save-btn');
    const gender = normalizeGender(genderEl ? genderEl.value : '');
    const birthDate = normalizeBirthDate(birthEl ? birthEl.value : '');

    if (!client || !getUser()) {
      if (statusEl) {
        statusEl.className = 'text-[10px] font-bold text-rose-300 leading-relaxed';
        statusEl.textContent = tr('ログイン状態を確認できませんでした');
      }
      return false;
    }

    if (saveBtn) saveBtn.disabled = true;
    if (statusEl) {
      statusEl.className = 'text-[10px] font-bold text-cyan-300 leading-relaxed';
      statusEl.textContent = tr('保存中...');
    }

    try {
      const { data, error } = await client.auth.updateUser({
        data: {
          gender,
          birth_date: birthDate
        }
      });
      if (error) {
        if (statusEl) {
          statusEl.className = 'text-[10px] font-bold text-rose-300 leading-relaxed';
          statusEl.textContent = translateAuthError(error);
        }
        return false;
      }
      if (data && data.user) {
        if (currentSession) {
          currentSession = { ...currentSession, user: data.user };
        }
      }
      renderAccountCard();
      if (statusEl) {
        statusEl.className = 'text-[10px] font-bold text-emerald-300 leading-relaxed';
        statusEl.textContent = tr(gender === 'male'
          ? '保存しました（禁欲タイマータブを表示中）'
          : '保存しました');
      }
      try {
        window.dispatchEvent(new CustomEvent('dump:profile-updated', {
          detail: { gender, birthDate }
        }));
      } catch (_) { }
      return true;
    } catch (e) {
      if (statusEl) {
        statusEl.className = 'text-[10px] font-bold text-rose-300 leading-relaxed';
        statusEl.textContent = translateAuthError(e);
      }
      return false;
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function submitResetForm(event) {
    if (event) event.preventDefault();
    if (authBusy) return;
    const emailEl = document.getElementById('auth-reset-email');
    sendPasswordReset(emailEl ? emailEl.value : '');
  }

  function submitRecoveryForm(event) {
    if (event) event.preventDefault();
    if (authBusy) return;
    const pwEl = document.getElementById('auth-recovery-password');
    updatePassword(pwEl ? pwEl.value : '');
  }

  async function signOut() {
    if (!confirm('ログアウトしますか？\n（この端末のアカウント用キャッシュをクリアしてログイン画面に戻ります）')) {
      return;
    }
    const client = ensureClient();
    if (typeof showLoader === 'function') showLoader('ログアウト中...');
    try {
      if (client) {
        await client.auth.signOut().catch(() => { });
      }
    } catch (_) { }
    if (androidAuthStorage) {
      try {
        await androidAuthStorage.clear();
      } catch (_) {
        if (typeof hideLoader === 'function') hideLoader();
        alert('端末のログイン情報を消去できませんでした。もう一度ログアウトしてください。');
        return;
      }
    }
    currentSession = null;
    recoveryMode = false;
    authenticatedFiredForBoot = false;
    clearUserLocalCaches({ keepAuth: false });
    if (typeof navigator !== 'undefined' && String(navigator.userAgent || '').includes('DumpNative/')) {
      try { window.prompt('DUMP:clearNativeSession', ''); } catch (_) { }
    }
    try {
      localStorage.removeItem(ACTIVE_USER_KEY);
    } catch (_) { }
    try {
      window.location.replace(window.location.pathname || './index.html');
    } catch (_) {
      window.location.reload();
    }
  }

  function escapeText(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderAccountCard() {
    const info = getUserDisplayInfo();
    const avatarEl = document.getElementById('settings-account-avatar');
    const nameEl = document.getElementById('settings-account-name');
    const emailEl = document.getElementById('settings-account-email');
    const providerEl = document.getElementById('settings-account-provider');
    const idEl = document.getElementById('settings-account-id');
    const claimWrap = document.getElementById('settings-legacy-claim-wrap');
    const genderEl = document.getElementById('settings-account-gender');
    const birthDateEl = document.getElementById('settings-account-birth-date');

    const topbarAvatarEl = document.getElementById('app-topbar-account-avatar');
    const modalAvatarEl = document.getElementById('app-account-modal-avatar');
    const modalNameEl = document.getElementById('app-account-modal-name');
    const modalEmailEl = document.getElementById('app-account-modal-email');
    const modalProviderEl = document.getElementById('app-account-modal-provider');
    const modalIdEl = document.getElementById('app-account-modal-id');
    const fallbackPersonSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>';

    if (!info) {
      if (nameEl) {
        nameEl.removeAttribute('data-no-i18n');
        nameEl.textContent = tr('未ログイン');
      }
      if (emailEl) emailEl.textContent = '';
      if (providerEl) providerEl.textContent = '—';
      if (idEl) idEl.textContent = '';
      if (genderEl) genderEl.value = '';
      if (birthDateEl) birthDateEl.value = '';
      if (claimWrap) claimWrap.classList.add('hidden');
      if (topbarAvatarEl) topbarAvatarEl.innerHTML = fallbackPersonSvg;
      if (modalAvatarEl) modalAvatarEl.innerHTML = fallbackPersonSvg;
      if (modalNameEl) {
        modalNameEl.removeAttribute('data-no-i18n');
        modalNameEl.textContent = tr('未ログイン');
      }
      if (modalEmailEl) modalEmailEl.textContent = '';
      if (modalProviderEl) modalProviderEl.textContent = '—';
      if (modalIdEl) modalIdEl.textContent = '';
      return;
    }

    if (genderEl && document.activeElement !== genderEl) {
      genderEl.value = info.gender || '';
    }
    if (birthDateEl && document.activeElement !== birthDateEl) {
      birthDateEl.value = info.birthDate || '';
    }

    if (nameEl) {
      nameEl.setAttribute('data-no-i18n', '1');
      nameEl.textContent = info.name;
    }
    if (emailEl) {
      emailEl.textContent = info.email || tr('メール未設定（SNSアカウント）');
    }
    if (providerEl) providerEl.textContent = info.providerLabel;
    if (idEl) idEl.textContent = `ID: ${info.shortId}`;
    if (avatarEl) {
      if (info.avatarUrl && /^https?:\/\//i.test(info.avatarUrl)) {
        avatarEl.innerHTML = `<img src="${escapeText(info.avatarUrl)}" alt="" class="w-full h-full object-cover rounded-2xl" referrerpolicy="no-referrer">`;
      } else {
        const initial = (info.name || 'D').slice(0, 1).toUpperCase();
        avatarEl.textContent = initial;
      }
    }
    if (topbarAvatarEl) {
      if (info.avatarUrl && /^https?:\/\//i.test(info.avatarUrl)) {
        topbarAvatarEl.innerHTML = `<img src="${escapeText(info.avatarUrl)}" alt="" class="w-full h-full object-cover rounded-full" referrerpolicy="no-referrer">`;
      } else {
        topbarAvatarEl.textContent = (info.name || 'D').slice(0, 1).toUpperCase();
      }
    }
    if (modalAvatarEl) {
      if (info.avatarUrl && /^https?:\/\//i.test(info.avatarUrl)) {
        modalAvatarEl.innerHTML = `<img src="${escapeText(info.avatarUrl)}" alt="" class="w-full h-full object-cover rounded-full" referrerpolicy="no-referrer">`;
      } else {
        modalAvatarEl.textContent = (info.name || 'D').slice(0, 1).toUpperCase();
      }
    }
    if (modalNameEl) {
      modalNameEl.setAttribute('data-no-i18n', '1');
      modalNameEl.textContent = info.name;
    }
    if (modalEmailEl) {
      modalEmailEl.textContent = info.email || tr('メール未設定（SNSアカウント）');
    }
    if (modalProviderEl) modalProviderEl.textContent = info.providerLabel;
    if (modalIdEl) modalIdEl.textContent = `ID: ${info.shortId}`;
    if (claimWrap) {
      const canClaim = !!(legacyClaimStatusCache && legacyClaimStatusCache.hasUnclaimed && legacyClaimStatusCache.canClaim);
      claimWrap.classList.toggle('hidden', !canClaim);
    }
  }

  function hasPendingLegacyClaim() {
    return !!(legacyClaimStatusCache && legacyClaimStatusCache.hasUnclaimed && legacyClaimStatusCache.canClaim);
  }

  function notifyLegacyClaimStatusChanged() {
    if (typeof window.updateAppTopbarNotifDot === 'function') {
      try { window.updateAppTopbarNotifDot(); } catch (_) { }
    }
  }

  function openLegacyClaimModal(status) {
    const st = status || legacyClaimStatusCache;
    if (!st || !st.hasUnclaimed || !st.canClaim) return;
    const modal = document.getElementById('legacy-claim-modal');
    if (!modal) return;
    const countsEl = document.getElementById('legacy-claim-counts');
    if (countsEl) {
      countsEl.innerHTML =
        `<div class="rounded-xl bg-black/40 border border-cyan-800/40 p-2.5 text-center">` +
        `<div class="text-[10px] text-slate-400 font-bold">INBOX</div>` +
        `<div class="text-base font-black text-cyan-300 mt-0.5">${Number(st.inboxCount || 0).toLocaleString()}件</div>` +
        `</div>` +
        `<div class="rounded-xl bg-black/40 border border-cyan-800/40 p-2.5 text-center">` +
        `<div class="text-[10px] text-slate-400 font-bold">メモ・データ</div>` +
        `<div class="text-base font-black text-emerald-300 mt-0.5">${Number(st.dataCount || 0).toLocaleString()}件</div>` +
        `</div>` +
        `<div class="rounded-xl bg-black/40 border border-cyan-800/40 p-2.5 text-center">` +
        `<div class="text-[10px] text-slate-400 font-bold">フォルダ設定</div>` +
        `<div class="text-base font-black text-amber-300 mt-0.5">${Number(st.configCount || 0).toLocaleString()}件</div>` +
        `</div>`;
    }
    const statusTextEl = document.getElementById('legacy-claim-status-text');
    if (statusTextEl) statusTextEl.textContent = '';
    modal.classList.remove('opacity-0', 'pointer-events-none', 'scale-[0.98]');
    modal.setAttribute('aria-hidden', 'false');
    modal.removeAttribute('inert');
  }

  function closeLegacyClaimModal() {
    legacyPromptDismissedThisSession = true;
    const modal = document.getElementById('legacy-claim-modal');
    if (!modal) return;
    modal.classList.add('opacity-0', 'pointer-events-none', 'scale-[0.98]');
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('inert', '');
  }

  async function checkAndPromptLegacyClaim() {
    if (typeof callAPI !== 'function' || !getAccessTokenSync()) return null;
    try {
      const res = await callAPI('getLegacyClaimStatus', {}, { silent: true });
      if (!res || res.error) return null;
      legacyClaimStatusCache = res;
      renderAccountCard();
      notifyLegacyClaimStatusChanged();
      if (res.hasUnclaimed && res.canClaim && !legacyPromptDismissedThisSession) {
        openLegacyClaimModal(res);
      }
      return res;
    } catch (_) {
      return null;
    }
  }

  async function claimLegacyDataNow() {
    if (typeof callAPI !== 'function') return;
    const btn = document.getElementById('legacy-claim-confirm-btn');
    const cancelBtn = document.getElementById('legacy-claim-cancel-btn');
    const statusTextEl = document.getElementById('legacy-claim-status-text');
    if (btn) btn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;
    if (statusTextEl) {
      statusTextEl.className = 'text-xs font-bold text-cyan-300 text-center min-h-[1rem]';
      statusTextEl.textContent = '既存データを引き継いでいます...';
    }
    try {
      const res = await callAPI('claimLegacyData', {}, { silent: true, timeoutMs: 30000 });
      if (!res || res.error || res.success === false) {
        const code = (res && res.error) || 'error';
        const msg = code === 'already_claimed'
          ? 'すでに引き継ぎ済みです。'
          : (code === 'forbidden' ? '最初のオーナーアカウントのみ引き継ぎできます。' : '引き継ぎに失敗しました。再度お試しください。');
        if (statusTextEl) {
          statusTextEl.className = 'text-xs font-bold text-rose-300 text-center min-h-[1rem]';
          statusTextEl.textContent = msg;
        }
        if (btn) btn.disabled = false;
        if (cancelBtn) cancelBtn.disabled = false;
        return;
      }

      legacyClaimStatusCache = { hasUnclaimed: false, canClaim: false, claimed: true };
      notifyLegacyClaimStatusChanged();
      renderAccountCard();
      if (statusTextEl) {
        statusTextEl.className = 'text-xs font-bold text-emerald-300 text-center min-h-[1rem]';
        statusTextEl.textContent = '引き継ぎ完了！データを同期して再読み込みします...';
      }
      if (typeof requestCrossDeviceSync === 'function') {
        await Promise.resolve(requestCrossDeviceSync({ force: true, light: false, reason: 'legacy_claim' })).catch(() => { });
      }
      setTimeout(() => {
        window.location.reload();
      }, 450);
    } catch (_) {
      if (statusTextEl) {
        statusTextEl.className = 'text-xs font-bold text-rose-300 text-center min-h-[1rem]';
        statusTextEl.textContent = '通信エラーが発生しました。';
      }
      if (btn) btn.disabled = false;
      if (cancelBtn) cancelBtn.disabled = false;
    }
  }

  window.dumpAuth = {
    init,
    getSession,
    getUser,
    getUserDisplayInfo,
    getUserProfile,
    shouldShowAbstinenceTab,
    getAccessToken,
    getAccessTokenSync,
    isRecoveryMode,
    ensureLocalStorageMatchesUser,
    clearUserLocalCaches,
    setOnAuthenticated,
    showAuthGate,
    hideAuthGate,
    setAuthTab,
    togglePasswordVisibility,
    signInWithGoogle,
    signInWithLine,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    updatePassword,
    submitEmailAuthForm,
    submitResetForm,
    submitRecoveryForm,
    saveAccountProfile,
    signOut,
    renderAccountCard,
    checkAndPromptLegacyClaim,
    hasPendingLegacyClaim,
    openLegacyClaimModal,
    closeLegacyClaimModal,
    claimLegacyDataNow,
    translateAuthError
  };

  window.addEventListener('dump:language-changed', () => {
    if (lastAuthMsg && lastAuthMsg.text) {
      setAuthMessage(lastAuthMsg.text, lastAuthMsg.tone);
    }
    setAuthLoading(authBusy);
    renderAccountCard();
  });
})();
