// Extract Japanese UI strings and generate master i18n/ja.json + i18n/legal/ja.json.
const fs = require('fs');
const path = require('path');

const JP_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&#13;&#10;|&#13;|&#10;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractFromHtml(filePath) {
  let html = fs.readFileSync(filePath, 'utf8');
  html = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  const texts = html.match(/>([^<]+)</g) || [];
  texts.forEach((t) => {
    const s = decodeHtmlEntities(t.slice(1, -1)).replace(/\s+/g, ' ').trim();
    if (s && JP_RE.test(s)) out.push(s);
  });
  const attrRe = /(?:placeholder|title|aria-label|alt)="([^"]+)"/g;
  let m;
  while ((m = attrRe.exec(html)) !== null) {
    const s = decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim();
    if (s && JP_RE.test(s)) out.push(s);
  }
  return out;
}

function isCleanJsUiString(s) {
  if (!s || !JP_RE.test(s)) return false;
  if (s.startsWith('<') || s.includes('</') || s.startsWith('//') || /^\/\^/.test(s)) return false;
  if (/class=|style=|px-\d|text-\[/.test(s)) return false;
  if (/^[」）\)]/.test(s) || (/^[（\(「]/.test(s) && !/[）」\)]$/.test(s))) return false;
  if (/[「（\(]$/.test(s)) return false;
  if (/^(種|件|個|回|日)[）\)]/.test(s)) return false;
  if (s.length <= 2 && /[をにへでがはのとも]$/.test(s)) return false;
  if (s === '・') return false;
  return true;
}

function extractFromJs(filePath, startLine = 1, endLine = Infinity) {
  if (!fs.existsSync(filePath)) return [];
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).slice(startLine - 1, endLine);
  const code = lines.join('\n');
  const out = [];
  const qRe = /(['"])((?:\\.|(?!\1)[^\\\r\n]){1,180})\1/g;
  let m;
  while ((m = qRe.exec(code)) !== null) {
    const s = m[2].replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\s+/g, ' ').trim();
    if (isCleanJsUiString(s)) out.push(s);
  }
  return out;
}

function buildMasterStrings(root) {
  const htmlCore = [
    ...extractFromHtml(path.join(root, 'index.html')),
    ...extractFromHtml(path.join(root, 'supplement.html'))
  ];
  const jsModCore = [
    ...extractFromJs(path.join(root, 'js/dump-auth.js')),
    ...extractFromJs(path.join(root, 'js/assistant.js')),
    ...extractFromJs(path.join(root, 'js/checklist.js')),
    ...extractFromJs(path.join(root, 'js/sleep.js')),
    ...extractFromJs(path.join(root, 'js/workout.js')),
    ...extractFromJs(path.join(root, 'js/supplement.js')),
    ...extractFromJs(path.join(root, 'js/dump-boot.js'))
  ];
  const appUiLines = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8')
    .split(/\r?\n/)
    .slice(24000)
    .filter((l) => /alert\(|confirm\(|textContent\s*=|placeholder\s*=|title\s*=|label:|desc:|summary:|setStatus|status\.|エラー|失敗|完了|保存|削除|同期|コピー/.test(l))
    .join('\n');
  const appExtra = [];
  const qRe = /(['"])((?:\\.|(?!\1)[^\\\r\n]){2,140})\1/g;
  let m;
  while ((m = qRe.exec(appUiLines)) !== null) {
    const s = m[2].replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\s+/g, ' ').trim();
    if (isCleanJsUiString(s)) appExtra.push(s);
  }

  const seen = new Set();
  const stringsObj = {};
  for (const s of [...htmlCore, ...jsModCore, ...appExtra]) {
    if (!seen.has(s)) {
      seen.add(s);
      stringsObj[s] = s;
    }
  }
  return stringsObj;
}

const MASTER_KEYS = {
  'lang.cardTitle': '表示言語 / Language',
  'lang.cardDesc': 'アプリ全体の表示言語を切り替えます。「自動」は端末のブラウザ言語に合わせます。設定は全端末で同期されます。',
  'lang.autoOption': '自動 (ブラウザ)',
  'auth.genericError': '認証エラーが発生しました。',
  'auth.invalidCredentials': 'メールアドレスまたはパスワードが正しくありません。',
  'auth.emailNotConfirmed': 'メールアドレスの確認が完了していません。受信メールのリンクを開いてからログインしてください。',
  'auth.alreadyRegistered': 'このメールアドレスは既に登録されています。ログインをお試しください。',
  'auth.weakPassword': 'パスワードは6文字以上で設定してください。',
  'auth.invalidEmail': '有効なメールアドレスを入力してください。',
  'auth.rateLimit': '試行回数が上限に達しました。少し時間をおいてから再度お試しください。',
  'auth.providerDisabled': 'このログイン方法（Google / LINE）はSupabase側でまだ有効化されていません。設定完了後に再度お試しください。',
  'auth.accessDenied': 'ログインがキャンセルされました。',
  'auth.networkError': '通信エラーが発生しました。ネットワーク接続を確認してください。',
  'auth.samePassword': '新しいパスワードは現在と異なるものを設定してください。',
  'auth.createAccount': 'アカウントを作成',
  'auth.emailLogin': 'メールでログイン',
  'auth.showPassword': '表示',
  'auth.hidePassword': '隠す',
  'auth.creatingAccount': '作成中…',
  'auth.signingIn': 'ログイン中…',
  'auth.sendingReset': '送信中…',
  'auth.updatingPassword': '更新中…',
  'auth.resetEmailSent': 'パスワード再設定メールを送信しました。メール内のリンクを開いて新しいパスワードを設定してください。',
  'auth.signupConfirmSent': '確認メールを送信しました。受信ボックス内のリンクを開いて登録を完了してください。',
  'auth.passwordUpdated': 'パスワードを更新しました。',
  'auth.oauthRedirecting': '認証画面へ移動しています…',
  'assistant.voiceUnsupported': '🎙️ 音声非対応',
  'assistant.voiceUnsupportedTitle': 'このブラウザはWeb音声認識に対応していません',
  'assistant.voiceStop': '⏹ 聴き取り停止',
  'assistant.voiceInput': '🎙️ 音声入力',
  'assistant.geminiBadge': '✨ Gemini AI',
  'assistant.rulesBadge': '⚡ ルール解析',
  'assistant.rulesFallbackBadge': '⚡ ルール解析 (自動切替)',
  'assistant.commitBtn': '選択した項目を保存 ({n})',
  'assistant.commitBusy': '保存中…',
  'assistant.parsing': '解析中…',
  'splash.emptyTitle': '目標・課題・制約・期限が未設定です',
  'splash.emptySub': '設定 → 起動時の演出 から入力できます',
  'splash.skipHint': 'タップでスキップ'
};

const MASTER_PATTERNS = [
  { re: '^全(\\d+)件$', flags: '', to: '全$1件' },
  { re: '^(\\d+)件$', flags: '', to: '$1件' },
  { re: '^(\\d+)件選択中$', flags: '', to: '$1件選択中' },
  { re: '^(\\d+)日$', flags: '', to: '$1日' },
  { re: '^(\\d+)日連続$', flags: '', to: '$1日連続' },
  { re: '^(\\d+)日目$', flags: '', to: '$1日目' },
  { re: '^次の目標[:：]\\s*(.+)$', flags: '', to: '次の目標: $1' },
  { re: '^残り(\\d+)日$', flags: '', to: '残り$1日' },
  { re: '^あと(\\d+)日$', flags: '', to: 'あと$1日' },
  { re: '^(\\d+)回$', flags: '', to: '$1回' },
  { re: '^(\\d+)種$', flags: '', to: '$1種' },
  { re: '^(\\d+)人登録中$', flags: '', to: '$1人登録中' },
  { re: '^(\\d+)\\s*/\\s*(\\d+)\\s*完了$', flags: '', to: '$1 / $2 完了' },
  { re: '^(\\d+)文字$', flags: '', to: '$1文字' },
  { re: '^(\\d+)秒$', flags: '', to: '$1秒' },
  { re: '^(\\d+)分$', flags: '', to: '$1分' },
  { re: '^(\\d+)時間(\\d+)分$', flags: '', to: '$1時間$2分' },
  { re: '^目標睡眠[:：]\\s*(\\d+)時間(\\d+)分$', flags: '', to: '目標睡眠: $1時間$2分' },
  { re: '^直近(\\d+)日$', flags: '', to: '直近$1日' },
  { re: '^過去(\\d+)日$', flags: '', to: '過去$1日' },
  { re: '^(\\d{4})年(\\d{1,2})月(\\d{1,2})日$', flags: '', to: '$1年$2月$3日' },
  { re: '^(\\d{4})年(\\d{1,2})月$', flags: '', to: '$1年$2月' },
  { re: '^(\\d{1,2})月(\\d{1,2})日$', flags: '', to: '$1月$2日' },
  { re: '^最終同期[:：]\\s*(.+)$', flags: '', to: '最終同期: $1' },
  { re: '^現在\\s*(.+)$', flags: '', to: '現在 $1' },
  { re: '^選択中[:：]\\s*(.+)$', flags: '', to: '選択中: $1' },
  { re: '^登録済み(\\d+)件$', flags: '', to: '登録済み$1件' },
  { re: '^全(\\d+)種$', flags: '', to: '全$1種' },
  { re: '^(\\d+)件を保存$', flags: '', to: '$1件を保存' },
  { re: '^(\\d+)件を削除しますか？$', flags: '', to: '$1件を削除しますか？' },
  { re: '^命盤の算出に失敗しました[:：]\\s*(.+)$', flags: '', to: '命盤の算出に失敗しました: $1' },
  { re: '^エラー[:：]\\s*(.+)$', flags: '', to: 'エラー: $1' },
  { re: '^失敗[:：]\\s*(.+)$', flags: '', to: '失敗: $1' },
  { re: '^一致率\\s*(\\d+)%$', flags: '', to: '一致率 $1%' }
];

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const strings = buildMasterStrings(root);
  // Ensure keys are also present in strings if standalone lookup hits
  Object.values(MASTER_KEYS).forEach((v) => {
    if (v && JP_RE.test(v) && !Object.prototype.hasOwnProperty.call(strings, v)) {
      strings[v] = v;
    }
  });
  const master = {
    lang: 'ja',
    bcp47: 'ja-JP',
    keys: MASTER_KEYS,
    strings,
    patterns: MASTER_PATTERNS
  };
  if (process.argv.includes('--write-master')) {
    const i18nDir = path.join(root, 'i18n');
    const legalDir = path.join(i18nDir, 'legal');
    fs.mkdirSync(legalDir, { recursive: true });
    fs.writeFileSync(path.join(i18nDir, 'ja.json'), JSON.stringify(master, null, 2) + '\n', 'utf8');
    console.log('Wrote i18n/ja.json:', Object.keys(MASTER_KEYS).length, 'keys,', Object.keys(strings).length, 'strings,', MASTER_PATTERNS.length, 'patterns');
  } else {
    console.log('Extracted:', Object.keys(MASTER_KEYS).length, 'keys,', Object.keys(strings).length, 'strings,', MASTER_PATTERNS.length, 'patterns');
  }
}

module.exports = { extractFromHtml, extractFromJs, buildMasterStrings };
