// ==========================================
// サプリ管理アプリ (SuppleLog) 機能モジュール (完全版)
// ==========================================
const SUPPLE_MASTERS_KEY = 'dump_supple_masters_v1';
const SUPPLE_INTAKES_KEY = 'dump_supple_intakes_v1';
const SUPPLE_MEALS_KEY = 'dump_supple_meals_v1';
const SUPPLE_ROUTINES_KEY = 'dump_supple_routines_v1';
const SUPPLE_DISMISSED_AUTO_KEY = 'dump_supple_dismissed_auto_routines_v1';
const SUPPLE_UPDATED_AT_KEY = 'dump_supple_updated_at';
const SUPPLE_DIRTY_KEY = 'dump_supple_dirty';
const SUPPLE_CLOUD_FOLDER = '__SYSTEM__';
const SUPPLE_CLOUD_FILE = 'supple_data';

const MEAL_ITEM_KIND_META = {
  food: { key: 'food', name: '食事', emoji: '🍽️', badge: 'bg-amber-950/80 text-amber-200 border-amber-600/50' },
  drink: { key: 'drink', name: '飲料', emoji: '🥤', badge: 'bg-sky-950/80 text-sky-200 border-sky-500/50' },
  dessert: { key: 'dessert', name: 'デザート', emoji: '🍰', badge: 'bg-pink-950/80 text-pink-200 border-pink-500/50' }
};
const MEAL_FOOD_BADGE = MEAL_ITEM_KIND_META.food;
const MEAL_DRINK_BADGE = MEAL_ITEM_KIND_META.drink;
const MEAL_DESSERT_BADGE = MEAL_ITEM_KIND_META.dessert;
// 旧データの mealType（朝食など）互換用。UI選択は廃止済み
const MEAL_TYPES = [
  { name: '朝食', emoji: '🌅', badge: 'bg-amber-950/80 text-amber-200 border-amber-600/50' },
  { name: '昼食', emoji: '☀️', badge: 'bg-orange-950/80 text-orange-200 border-orange-600/50' },
  { name: '夕食', emoji: '🌙', badge: 'bg-sky-950/80 text-sky-200 border-sky-600/50' },
  { name: '間食', emoji: '🍪', badge: 'bg-pink-950/80 text-pink-200 border-pink-600/50' },
  { name: '夜食', emoji: '🌃', badge: 'bg-indigo-950/80 text-indigo-200 border-indigo-600/50' }
];

// HTMLエスケープ関数（未定義エラーを完全防止）
function escapeHtml(str) {
  if (str == null) return '';
  if (typeof escapeHtmlText === 'function') return escapeHtmlText(str);
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// 摂取選択リスト用: メーカー名を分離して製品名を優先表示（行高は増やさない）
const SUPPLE_BRAND_PREFIX_RES = [
  /^life\s*extension\b/i,
  /^california\s*gold(?:\s*nutrition)?\b/i,
  /^nature\s*made\b/i,
  /^ネイチャーメイド\b/i,
  /^doctor'?s?\s*best\b/i,
  /^jarrow(?:\s*formulas?)?\b/i,
  /^garden\s*of\s*life\b/i,
  /^pure\s*encapsulations?\b/i,
  /^source\s*naturals?\b/i,
  /^optimum\s*nutrition\b/i,
  /^sports\s*research\b/i,
  /^bulk\s*supplements?\b/i,
  /^double\s*wood(?:\s*supplements?)?\b/i,
  /^natural\s*factors\b/i,
  /^puritan'?s?\s*pride\b/i,
  /^country\s*life\b/i,
  /^now\s*foods?\b/i,
  /^now\b/i,
  /^solgar\b/i,
  /^thorne\b/i,
  /^nutricost\b/i,
  /^swanson\b/i,
  /^kirkland\b/i,
  /^myprotein\b/i,
  /^gnc\b/i,
  /^dhc\b/i,
  /^ファンケル\b/i,
  /^小林製薬\b/i,
  /^サントリー\b/i,
  /^アサヒ\b/i,
  /^大塚製薬\b/i
];

function splitSuppleNameForDisplay(rawName) {
  const name = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!name) return { brand: '', product: '' };
  for (let i = 0; i < SUPPLE_BRAND_PREFIX_RES.length; i++) {
    const m = name.match(SUPPLE_BRAND_PREFIX_RES[i]);
    if (!m) continue;
    let end = m[0].length;
    while (end < name.length && /[\s\-–—:：・]/.test(name.charAt(end))) end += 1;
    const product = name.slice(end).trim();
    if (!product) continue;
    return { brand: m[0].replace(/\s+/g, ' ').trim(), product };
  }
  return { brand: '', product: name };
}

const SUPPLE_PRESET_ICONS = [
  { id: 'preset_vitamin', label: 'ビタミン', emoji: '🍋', bg: '#451a03', color: '#fde047' },
  { id: 'preset_capsule', label: 'カプセル', emoji: '💊', bg: '#082f49', color: '#38bdf8' },
  { id: 'preset_tablet', label: 'タブレット', emoji: '⚪', bg: '#1e293b', color: '#cbd5e1' },
  { id: 'preset_protein', label: 'プロテイン', emoji: '🥛', bg: '#500724', color: '#f472b6' },
  { id: 'preset_fishoil', label: 'オメガ3', emoji: '🐟', bg: '#022c22', color: '#34d399' },
  { id: 'preset_herb', label: 'ハーブ', emoji: '🌿', bg: '#064e3b', color: '#6ee7b7' }
];

const SUPPLE_CATEGORIES = [
  { name: 'ビタミン', color: 'bg-amber-950/70 text-amber-300 border-amber-600/40', dot: '#f59e0b' },
  { name: 'ミネラル', color: 'bg-blue-950/70 text-blue-300 border-blue-600/40', dot: '#3b82f6' },
  { name: 'プロテイン', color: 'bg-pink-950/70 text-pink-300 border-pink-600/40', dot: '#ec4899' },
  { name: 'オメガ・脂肪酸', color: 'bg-emerald-950/70 text-emerald-300 border-emerald-600/40', dot: '#10b981' },
  { name: 'アミノ酸', color: 'bg-purple-950/70 text-purple-300 border-purple-600/40', dot: '#a855f7' },
  { name: 'その他', color: 'bg-slate-900 text-slate-300 border-slate-700', dot: '#94a3b8' }
];

const SUPPLE_DEFAULT_MASTERS = [
  { id: 'supple_1', name: 'ビタミンC 1000mg', barcode: '4987035265313', category: 'ビタミン', photo: 'preset_vitamin', dose: '1日2回 1カプセル', createdAt: new Date().toISOString() },
  { id: 'supple_2', name: 'マルチミネラル＆鉄', barcode: '4903301206132', category: 'ミネラル', photo: 'preset_tablet', dose: '1日1回 2粒', createdAt: new Date().toISOString() },
  { id: 'supple_3', name: 'オメガ3 DHA/EPA', barcode: '4987072016350', category: 'オメガ・脂肪酸', photo: 'preset_fishoil', dose: '食後 1カプセル', createdAt: new Date().toISOString() },
  { id: 'supple_4', name: 'ホエイプロテイン', barcode: '4902777323176', category: 'プロテイン', photo: 'preset_protein', dose: 'スプーン1杯（30g）', createdAt: new Date().toISOString() }
];

function getSuppleTodayStr(offsetDays = 0) {
  const d = new Date();
  if (offsetDays !== 0) d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function getSuppleNowTimeStr() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function normalizeSuppleTime(value) {
  const raw = String(value || '').trim();
  const m = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return '';
  const hh = Math.max(0, Math.min(23, parseInt(m[1], 10)));
  const mm = Math.max(0, Math.min(59, parseInt(m[2], 10)));
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return '';
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

function intakeTimeOf(item) {
  const direct = normalizeSuppleTime(item && item.time);
  if (direct) return direct;
  const created = item && item.createdAt ? new Date(item.createdAt) : null;
  if (created && !Number.isNaN(created.getTime())) {
    return String(created.getHours()).padStart(2, '0') + ':' + String(created.getMinutes()).padStart(2, '0');
  }
  return '';
}

function mealTimeStartOf(meal) {
  return normalizeSuppleTime(meal && meal.timeStart) || '';
}

function mealDateStartOf(meal) {
  const ds = String((meal && meal.dateStart) || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(ds)) return ds;
  return String((meal && meal.date) || '').trim();
}

function formatSuppleTimeLabel(timeStr) {
  const t = normalizeSuppleTime(timeStr);
  return t || '';
}

function formatMealTimeRangeLabel(meal) {
  const endTime = formatSuppleTimeLabel(intakeTimeOf(meal));
  const startTime = formatSuppleTimeLabel(mealTimeStartOf(meal));
  if (!startTime || !endTime) return endTime || startTime || '--:--';
  const endDate = String((meal && meal.date) || '').trim();
  const startDate = mealDateStartOf(meal);
  if (startDate && endDate && startDate !== endDate) {
    return startDate.slice(5).replace('-', '/') + ' ' + startTime + '〜' + endTime;
  }
  return startTime + '〜' + endTime;
}

// 指定日時より前の「食事・飲料」（食事または飲料項目あり）を優先して探す。なければ直前の記録へフォールバック。
function findPreviousMealForTimeSpan(beforeDate, beforeTime, excludeId) {
  const beforeMs = parseSuppleEventTimestampMs(beforeDate, beforeTime);
  if (!Number.isFinite(beforeMs)) return null;
  const exclude = String(excludeId || '');
  let bestMealOrDrink = null;
  let bestMealOrDrinkMs = -Infinity;
  let bestAny = null;
  let bestAnyMs = -Infinity;
  (Array.isArray(suppleMeals) ? suppleMeals : []).forEach((meal) => {
    if (!meal || !meal.date) return;
    if (exclude && String(meal.id || '') === exclude) return;
    const t = intakeTimeOf(meal);
    const ms = parseSuppleEventTimestampMs(meal.date, t);
    if (!Number.isFinite(ms) || ms >= beforeMs) return;
    if (ms > bestAnyMs) {
      bestAnyMs = ms;
      bestAny = meal;
    }
    if ((mealHasFood(meal) || mealHasDrink(meal)) && ms > bestMealOrDrinkMs) {
      bestMealOrDrinkMs = ms;
      bestMealOrDrink = meal;
    }
  });
  return bestMealOrDrink || bestAny;
}

function suppleIntakeSortKey(item) {
  const date = String((item && item.date) || '');
  const time = intakeTimeOf(item) || '00:00';
  const created = String((item && item.createdAt) || '');
  return date + 'T' + time + '|' + created;
}

function setSuppleSyncStatus(text, tone = 'normal') {
  const el = document.getElementById('supple-sync-status');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'text-[10px] font-bold mt-0.5 min-h-[14px] '
    + (tone === 'error' ? 'text-rose-400' : tone === 'ok' ? 'text-emerald-400' : 'text-cyan-500/80');
}

function handleSuppleStorageError(e) {
  console.warn('Supple localStorage write failed:', e);
  if (e && (e.name === 'QuotaExceededError' || String(e.message || '').toLowerCase().includes('quota'))) {
    setSuppleSyncStatus('端末容量上限: 画像が大きいか履歴が多いです', 'error');
  }
}

let suppleStoreReady = false;
let suppleCloudTimer = null;
let suppleSyncPromise = null;
let suppleLocalEditGen = 0;
let suppleDirty = false;
try { suppleDirty = localStorage.getItem(SUPPLE_DIRTY_KEY) === '1'; } catch (_) { }

function touchSuppleUpdatedAt(queueCloud = true) {
  suppleLocalEditGen++;
  suppleDirty = true;
  try {
    localStorage.setItem(SUPPLE_UPDATED_AT_KEY, new Date().toISOString());
    localStorage.setItem(SUPPLE_DIRTY_KEY, '1');
  } catch (_) { }
  if (queueCloud) queueSuppleCloudSync();
}

function clearSuppleDirty() {
  suppleDirty = false;
  try { localStorage.removeItem(SUPPLE_DIRTY_KEY); } catch (_) { }
}

function suppleLocalUpdatedAtMs() {
  try {
    const raw = localStorage.getItem(SUPPLE_UPDATED_AT_KEY);
    if (!raw) return 0;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
  } catch (_) {
    return 0;
  }
}

// 摂取履歴のロード：初期ダミーデータは一切入れず、ユーザーが登録したもののみ管理
function loadSuppleIntakes() {
  try {
    const d = localStorage.getItem(SUPPLE_INTAKES_KEY);
    if (d) {
      const list = JSON.parse(d);
      if (Array.isArray(list)) {
        // 過去のダミー初期データ（intake_1 〜 intake_9）があれば自動パージして消去
        return list.filter(item => item && !/^intake_[1-9]$/.test(item.id));
      }
    }
  } catch (e) { }
  return []; // 初期状態は完全に空
}

function saveSuppleIntakes(intakes, opts = {}) {
  try {
    localStorage.setItem(SUPPLE_INTAKES_KEY, JSON.stringify(intakes));
  } catch (e) {
    handleSuppleStorageError(e);
  }
  if (opts.touch !== false) touchSuppleUpdatedAt(opts.queueCloud !== false);
}

function normalizeSuppleMaster(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const stockNum = raw.stock !== '' && raw.stock != null ? Number(raw.stock) : null;
  const dailyNum = raw.dailyDose !== '' && raw.dailyDose != null ? Number(raw.dailyDose) : null;
  return {
    id: String(raw.id || ('supple_' + Date.now())),
    name: String(raw.name || '').trim(),
    barcode: String(raw.barcode || '').trim(),
    category: String(raw.category || 'その他'),
    photo: String(raw.photo || 'preset_capsule'),
    dose: String(raw.dose || ''),
    stock: (stockNum != null && Number.isFinite(stockNum) && stockNum >= 0) ? Math.round(stockNum * 100) / 100 : null,
    dailyDose: (dailyNum != null && Number.isFinite(dailyNum) && dailyNum > 0) ? Math.round(dailyNum * 100) / 100 : null,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || ''
  };
}

function loadSuppleMasters() {
  try {
    const d = localStorage.getItem(SUPPLE_MASTERS_KEY);
    if (d) {
      const list = JSON.parse(d);
      if (Array.isArray(list)) return list.map(normalizeSuppleMaster).filter((m) => m && m.name);
    }
  } catch (e) { }
  return SUPPLE_DEFAULT_MASTERS.map(normalizeSuppleMaster);
}

function saveSuppleMasters(masters, opts = {}) {
  try {
    localStorage.setItem(SUPPLE_MASTERS_KEY, JSON.stringify(masters));
  } catch (e) {
    handleSuppleStorageError(e);
  }
  if (opts.touch !== false) touchSuppleUpdatedAt(opts.queueCloud !== false);
}

function loadSuppleRoutines() {
  try {
    const d = localStorage.getItem(SUPPLE_ROUTINES_KEY);
    if (d) {
      const list = JSON.parse(d);
      if (Array.isArray(list)) {
        return list.filter(isStoredSuppleRoutine);
      }
    }
  } catch (_) { }
  return [];
}

function saveSuppleRoutines(routines, opts = {}) {
  try {
    localStorage.setItem(SUPPLE_ROUTINES_KEY, JSON.stringify(routines));
  } catch (e) {
    handleSuppleStorageError(e);
  }
  if (opts.touch !== false) touchSuppleUpdatedAt(opts.queueCloud !== false);
}

function loadSuppleDismissedAutoRoutines() {
  try {
    const d = localStorage.getItem(SUPPLE_DISMISSED_AUTO_KEY);
    if (d) {
      const list = JSON.parse(d);
      if (Array.isArray(list)) {
        return Array.from(new Set(list.map((s) => String(s || '').trim()).filter(Boolean)));
      }
    }
  } catch (_) { }
  return [];
}

function saveSuppleDismissedAutoRoutines(sigs, opts = {}) {
  const clean = Array.from(new Set((Array.isArray(sigs) ? sigs : []).map((s) => String(s || '').trim()).filter(Boolean)));
  suppleDismissedAutoRoutines = clean;
  try {
    localStorage.setItem(SUPPLE_DISMISSED_AUTO_KEY, JSON.stringify(clean));
  } catch (e) {
    handleSuppleStorageError(e);
  }
  if (opts.touch !== false) touchSuppleUpdatedAt(opts.queueCloud !== false);
}

function deriveMealTypeFromItems(foodItems, drinkItems, dessertItems) {
  const hasFood = (Array.isArray(foodItems) ? foodItems : []).length > 0;
  const hasDrink = (Array.isArray(drinkItems) ? drinkItems : []).length > 0;
  const hasDessert = (Array.isArray(dessertItems) ? dessertItems : []).length > 0;
  const parts = [];
  if (hasFood) parts.push('食事');
  if (hasDrink) parts.push('飲料');
  if (hasDessert) parts.push('デザート');
  return parts.join('・') || '食事';
}

function normalizeMealTypeOption(mealType) {
  const raw = String(mealType || '').trim();
  if (!raw) return '食事';
  if (raw === '飲料' || raw === 'デザート' || raw === '食事') return raw;
  if (raw.indexOf('・') !== -1) return raw;
  // 旧: 朝食/昼食などは時刻で分かるため汎用ラベルへ寄せる
  if (MEAL_TYPES.some((t) => t.name === raw)) return '食事';
  return '食事';
}

function splitMealContentItems(content, items) {
  if (Array.isArray(items)) {
    const cleaned = items.map((s) => String(s || '').trim()).filter(Boolean);
    if (cleaned.length) return cleaned;
  }
  return String(content || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isLegacyDrinkTypedMeal(meal) {
  if (!meal) return false;
  if (String(meal.mealType || '').trim() !== '飲料') return false;
  const drinks = splitMealContentItems(meal.drinkContent, meal.drinkItems);
  return drinks.length === 0;
}

function mealFoodItemsOf(meal) {
  if (!meal) return [];
  // 旧データ: mealType=飲料 なのに content/items 側へ入っているものは食事扱いしない
  if (isLegacyDrinkTypedMeal(meal)) return [];
  if (Array.isArray(meal.foodItems)) {
    return meal.foodItems.map((s) => String(s || '').trim()).filter(Boolean);
  }
  return splitMealContentItems(meal.content, meal.items);
}

function mealDrinkItemsOf(meal) {
  if (!meal) return [];
  const drinks = splitMealContentItems(meal.drinkContent, meal.drinkItems);
  if (drinks.length) return drinks;
  // 旧データ互換: 飲料区分なのに food 側へ保存されていた記録を飲料として読む
  if (isLegacyDrinkTypedMeal(meal)) {
    if (Array.isArray(meal.foodItems)) {
      const fromFood = meal.foodItems.map((s) => String(s || '').trim()).filter(Boolean);
      if (fromFood.length) return fromFood;
    }
    return splitMealContentItems(meal.content, meal.items);
  }
  return [];
}

function mealDessertItemsOf(meal) {
  if (!meal) return [];
  if (Array.isArray(meal.dessertItems)) {
    return meal.dessertItems.map((s) => String(s || '').trim()).filter(Boolean);
  }
  return splitMealContentItems(meal.dessertContent, null);
}

function mealHasFood(meal) {
  return mealFoodItemsOf(meal).length > 0;
}

function mealHasDrink(meal) {
  return mealDrinkItemsOf(meal).length > 0;
}

function mealHasDessert(meal) {
  return mealDessertItemsOf(meal).length > 0;
}

function mealFoodLabel(meal, sep) {
  return mealFoodItemsOf(meal).join(sep == null ? '、' : sep);
}

function mealDrinkLabel(meal, sep) {
  return mealDrinkItemsOf(meal).join(sep == null ? '、' : sep);
}

function mealDessertLabel(meal, sep) {
  return mealDessertItemsOf(meal).join(sep == null ? '、' : sep);
}

function mealContentItemsOf(meal) {
  if (!meal) return [];
  return mealFoodItemsOf(meal).concat(mealDrinkItemsOf(meal)).concat(mealDessertItemsOf(meal));
}

function mealContentLabel(meal, sep) {
  return mealContentItemsOf(meal).join(sep == null ? '、' : sep);
}

function normalizeSuppleMeal(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const date = String(raw.date || '').trim();
  let foodItems = Array.isArray(raw.foodItems)
    ? raw.foodItems.map((s) => String(s || '').trim()).filter(Boolean)
    : splitMealContentItems(raw.content, raw.items);
  let drinkItems = splitMealContentItems(raw.drinkContent, raw.drinkItems);
  let dessertItems = Array.isArray(raw.dessertItems)
    ? raw.dessertItems.map((s) => String(s || '').trim()).filter(Boolean)
    : splitMealContentItems(raw.dessertContent, null);
  const mealTypeRaw = String(raw.mealType || '').trim();
  // 旧データ: mealType=飲料 なのに food 側だけ埋まっている場合は飲料へ寄せる
  if (mealTypeRaw === '飲料' && !drinkItems.length && foodItems.length && !dessertItems.length) {
    drinkItems = foodItems.slice();
    foodItems = [];
  }
  // 旧データ: mealType=デザート で food 側だけならデザートへ寄せる
  if ((mealTypeRaw === 'デザート' || mealTypeRaw === '間食') && !dessertItems.length && foodItems.length && !drinkItems.length) {
    dessertItems = foodItems.slice();
    foodItems = [];
  }
  const content = foodItems.join('\n');
  const drinkContent = drinkItems.join('\n');
  const dessertContent = dessertItems.join('\n');
  if (!date || (!foodItems.length && !drinkItems.length && !dessertItems.length)) return null;
  const time = normalizeSuppleTime(raw.time) || intakeTimeOf(raw) || '';
  const mealType = deriveMealTypeFromItems(foodItems, drinkItems, dessertItems);
  let timeStart = normalizeSuppleTime(raw.timeStart) || '';
  let dateStart = String(raw.dateStart || '').trim();
  if (timeStart) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStart)) dateStart = date;
    const startMs = parseSuppleEventTimestampMs(dateStart, timeStart);
    const endMs = parseSuppleEventTimestampMs(date, time);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
      timeStart = '';
      dateStart = '';
    } else if (dateStart === date) {
      dateStart = '';
    }
  } else {
    dateStart = '';
  }
  return {
    id: String(raw.id || ('meal_' + Date.now())),
    date,
    time,
    timeStart,
    dateStart,
    mealType,
    content,
    items: foodItems,
    foodItems,
    drinkContent,
    drinkItems,
    dessertContent,
    dessertItems,
    note: String(raw.note || '').trim(),
    photo: String(raw.photo || '').trim(),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || ''
  };
}

// 同一名称の食事/飲料マスタキー（空白差は同一扱い: 「コーヒー ミルク」=「コーヒーミルク」）
function mealItemNameKey(name) {
  return String(name || '').trim().replace(/\s+/g, '');
}

function mealItemsArraysEqual(a, b) {
  const left = Array.isArray(a) ? a : [];
  const right = Array.isArray(b) ? b : [];
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (String(left[i] || '') !== String(right[i] || '')) return false;
  }
  return true;
}

// 項目の区分（食事/飲料/デザート）。1項目につき複数区分を同時に持てる
const MEAL_ITEM_KIND_ORDER = ['food', 'drink', 'dessert'];

function normalizeMealItemKinds(raw) {
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw instanceof Set) list = Array.from(raw);
  else if (typeof raw === 'string' && raw) list = raw.split(',');
  const set = new Set(list.map((s) => String(s || '').trim()));
  const out = MEAL_ITEM_KIND_ORDER.filter((k) => set.has(k));
  return out.length ? out : ['food'];
}

// 1記録内の 名称キー → 区分配列
function collectMealItemKindsByKey(meal) {
  const perMeal = new Map();
  const add = (text, kind) => {
    const key = mealItemNameKey(text);
    if (!key) return;
    if (!perMeal.has(key)) perMeal.set(key, new Set());
    perMeal.get(key).add(kind);
  };
  mealFoodItemsOf(meal).forEach((text) => add(text, 'food'));
  mealDrinkItemsOf(meal).forEach((text) => add(text, 'drink'));
  mealDessertItemsOf(meal).forEach((text) => add(text, 'dessert'));
  const out = new Map();
  perMeal.forEach((set, key) => out.set(key, normalizeMealItemKinds(set)));
  return out;
}

// 最新記録を優先して名称→区分配列（食事/飲料/デザートの複数可）のマスタを構築
function buildMealItemKindMasterFromMeals(meals) {
  const map = new Map();
  const list = Array.isArray(meals) ? meals.slice() : [];
  list.sort((a, b) => {
    const ka = suppleIntakeSortKey(a);
    const kb = suppleIntakeSortKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  list.forEach((meal) => {
    collectMealItemKindsByKey(meal).forEach((kinds, key) => map.set(key, kinds));
  });
  return map;
}

function resolveMealTypeAfterItemSync(meal, foodItems, drinkItems, dessertItems) {
  return deriveMealTypeFromItems(foodItems, drinkItems, dessertItems);
}

function applyMealItemKindMasterToMeal(meal, kindByKey) {
  if (!meal || !kindByKey || !kindByKey.size) return meal;
  const foods = mealFoodItemsOf(meal);
  const drinks = mealDrinkItemsOf(meal);
  const desserts = mealDessertItemsOf(meal);
  // 名称ごとの最終区分（マスタがあればそれを優先、なければこの記録内の区分）
  const order = [];
  const info = new Map();
  const collect = (items, kind) => {
    items.forEach((text) => {
      const trimmed = String(text || '').trim();
      const key = mealItemNameKey(trimmed);
      if (!trimmed || !key) return;
      if (!info.has(key)) {
        info.set(key, { text: trimmed, kinds: new Set() });
        order.push(key);
      }
      info.get(key).kinds.add(kind);
    });
  };
  collect(foods, 'food');
  collect(drinks, 'drink');
  collect(desserts, 'dessert');
  const finalKinds = new Map();
  info.forEach((entry, key) => {
    finalKinds.set(key, normalizeMealItemKinds(kindByKey.has(key) ? kindByKey.get(key) : entry.kinds));
  });
  const buildKindItems = (orig, kind) => {
    const out = [];
    const seen = new Set();
    orig.forEach((text) => {
      const trimmed = String(text || '').trim();
      const key = mealItemNameKey(trimmed);
      if (!trimmed || !key || seen.has(key)) return;
      seen.add(key);
      if (finalKinds.get(key).indexOf(kind) !== -1) out.push(trimmed);
    });
    order.forEach((key) => {
      if (seen.has(key)) return;
      if (finalKinds.get(key).indexOf(kind) !== -1) {
        seen.add(key);
        out.push(info.get(key).text);
      }
    });
    return out;
  };
  const nextFood = buildKindItems(foods, 'food');
  const nextDrink = buildKindItems(drinks, 'drink');
  const nextDessert = buildKindItems(desserts, 'dessert');

  if (
    mealItemsArraysEqual(foods, nextFood)
    && mealItemsArraysEqual(drinks, nextDrink)
    && mealItemsArraysEqual(desserts, nextDessert)
  ) {
    return meal;
  }

  const nextType = resolveMealTypeAfterItemSync(meal, nextFood, nextDrink, nextDessert);
  const next = normalizeSuppleMeal({
    ...meal,
    mealType: nextType,
    content: nextFood.join('\n'),
    items: nextFood,
    foodItems: nextFood,
    drinkContent: nextDrink.join('\n'),
    drinkItems: nextDrink,
    dessertContent: nextDessert.join('\n'),
    dessertItems: nextDessert,
    updatedAt: new Date().toISOString()
  });
  return next || meal;
}

function applyMealItemKindOverridesToMeals(meals, kindByKey) {
  if (!Array.isArray(meals) || !meals.length || !kindByKey || !kindByKey.size) return false;
  let changed = false;
  for (let i = 0; i < meals.length; i++) {
    const before = meals[i];
    const after = applyMealItemKindMasterToMeal(before, kindByKey);
    if (after !== before) {
      meals[i] = after;
      changed = true;
    }
  }
  return changed;
}

// 最新記録を優先して全記録の食事/飲料区分を揃える（起動時・クラウド取込時の整合用）
function syncAllMealItemKindsFromLatest(meals) {
  return applyMealItemKindOverridesToMeals(meals, buildMealItemKindMasterFromMeals(meals));
}

// 今回保存した記録の分類をマスタとして全記録へ反映（日時が古くても今回の指定を優先）
function syncMealItemKindsFromMeal(meals, sourceMeal) {
  if (!sourceMeal) return false;
  const overrides = collectMealItemKindsByKey(sourceMeal);
  return applyMealItemKindOverridesToMeals(meals, overrides);
}

function loadSuppleMeals() {
  try {
    const d = localStorage.getItem(SUPPLE_MEALS_KEY);
    if (d) {
      const list = JSON.parse(d);
      if (Array.isArray(list)) {
        const meals = list.map(normalizeSuppleMeal).filter(Boolean);
        if (syncAllMealItemKindsFromLatest(meals)) {
          try { localStorage.setItem(SUPPLE_MEALS_KEY, JSON.stringify(meals)); } catch (_) { }
        }
        return meals;
      }
    }
  } catch (e) { }
  return [];
}

function saveSuppleMeals(meals, opts = {}) {
  try {
    localStorage.setItem(SUPPLE_MEALS_KEY, JSON.stringify(meals));
  } catch (e) {
    handleSuppleStorageError(e);
  }
  if (opts.touch !== false) touchSuppleUpdatedAt(opts.queueCloud !== false);
}

var suppleMasters = loadSuppleMasters();
var suppleIntakes = loadSuppleIntakes();
var suppleMeals = loadSuppleMeals();
var suppleRoutines = loadSuppleRoutines();
var suppleDismissedAutoRoutines = loadSuppleDismissedAutoRoutines();
var suppleIntakePicks = [];
var suppleHistorySelectedIds = new Set();
var SUPPLE_CONTENT_VIEWS = ['all', 'food', 'drink', 'dessert', 'supple'];
var suppleContentView = 'all';
var suppleChartPeriod = 7;
var suppleChartInstance = null;
var suppleHtml5QrScanner = null;
var suppleCurrentScannerTarget = 'intake';
var suppleTabInitialized = false;

async function ensureSuppleStore() {
  if (suppleStoreReady || typeof callAPI !== 'function') return;
  await callAPI('addConfigRecord', {
    folder: SUPPLE_CLOUD_FOLDER,
    file: SUPPLE_CLOUD_FILE
  }, { silent: true });
  suppleStoreReady = true;
}

function parseCloudSuppleSnapshot(row) {
  if (!row || row.content == null) return null;
  try {
    const payload = JSON.parse(row.content);
    if (!payload || !Array.isArray(payload.masters) || !Array.isArray(payload.intakes)) return null;
    const updatedAt = new Date(payload.updatedAt || 0).getTime();
    if (!Number.isFinite(updatedAt)) return null;
    return {
      cloudId: row.id != null ? String(row.id) : '',
      masters: payload.masters.map(normalizeSuppleMaster).filter((m) => m && m.name),
      intakes: payload.intakes.filter((i) => i && i.id && i.suppleId && i.date),
      meals: Array.isArray(payload.meals)
        ? payload.meals.map(normalizeSuppleMeal).filter(Boolean)
        : [],
      routines: Array.isArray(payload.routines)
        ? payload.routines.filter(isStoredSuppleRoutine)
        : [],
      dismissedAutoRoutines: Array.isArray(payload.dismissedAutoRoutines)
        ? Array.from(new Set(payload.dismissedAutoRoutines.map((s) => String(s || '').trim()).filter(Boolean)))
        : [],
      updatedAt,
      updatedAtIso: new Date(updatedAt).toISOString()
    };
  } catch (_) {
    return null;
  }
}

async function fetchCloudSuppleSnapshot() {
  if (typeof callAPI !== 'function') return null;
  const items = await callAPI('getFolderFileItems', {
    folder: SUPPLE_CLOUD_FOLDER,
    file: SUPPLE_CLOUD_FILE
  }, { silent: true });
  if (!Array.isArray(items) || !items.length) return null;
  const parsed = items.map(parseCloudSuppleSnapshot).filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  if (!parsed.length) return null;
  parsed[0].extraIds = parsed.slice(1).map((p) => p.cloudId).filter(Boolean);
  return parsed[0];
}

function applySuppleDataFromCloud(snap) {
  if (!snap) return false;
  suppleMasters = snap.masters;
  suppleIntakes = snap.intakes;
  suppleMeals = Array.isArray(snap.meals) ? snap.meals : [];
  syncAllMealItemKindsFromLatest(suppleMeals);
  suppleRoutines = snap.routines || [];
  suppleDismissedAutoRoutines = Array.isArray(snap.dismissedAutoRoutines) ? snap.dismissedAutoRoutines : [];
  saveSuppleMasters(suppleMasters, { touch: false, queueCloud: false });
  saveSuppleIntakes(suppleIntakes, { touch: false, queueCloud: false });
  saveSuppleMeals(suppleMeals, { touch: false, queueCloud: false });
  saveSuppleRoutines(suppleRoutines, { touch: false, queueCloud: false });
  saveSuppleDismissedAutoRoutines(suppleDismissedAutoRoutines, { touch: false, queueCloud: false });
  try {
    if (snap.updatedAtIso) localStorage.setItem(SUPPLE_UPDATED_AT_KEY, snap.updatedAtIso);
  } catch (_) { }
  clearSuppleDirty();
  return true;
}

async function publishSuppleData(prefetched) {
  if (typeof callAPI !== 'function') return;
  await ensureSuppleStore();
  let localUpdatedAt = suppleLocalUpdatedAtMs();
  if (!localUpdatedAt) {
    const nowIso = new Date().toISOString();
    try { localStorage.setItem(SUPPLE_UPDATED_AT_KEY, nowIso); } catch (_) { }
    localUpdatedAt = new Date(nowIso).getTime();
  }
  const existing = prefetched === undefined ? await fetchCloudSuppleSnapshot() : prefetched;
  if (existing && existing.updatedAt > localUpdatedAt && !suppleDirty) {
    if (applySuppleDataFromCloud(existing)) renderSuppleAll();
    return;
  }
  const updatedAt = new Date(Math.max(localUpdatedAt, Date.now())).toISOString();
  try { localStorage.setItem(SUPPLE_UPDATED_AT_KEY, updatedAt); } catch (_) { }
  const payload = JSON.stringify({
    v: 1,
    updatedAt,
    masters: suppleMasters,
    intakes: suppleIntakes,
    meals: suppleMeals,
    routines: suppleRoutines,
    dismissedAutoRoutines: suppleDismissedAutoRoutines
  });
  if (typeof upsertSystemSnapshotRecord === 'function') {
    await upsertSystemSnapshotRecord({
      cloudId: existing && existing.cloudId,
      extraIds: existing && existing.extraIds,
      folder: SUPPLE_CLOUD_FOLDER,
      file: SUPPLE_CLOUD_FILE,
      content: payload
    });
  } else {
    const res = await callAPI('addDataRecord', {
      folder: SUPPLE_CLOUD_FOLDER,
      file: SUPPLE_CLOUD_FILE,
      content: payload
    }, { silent: true });
    if (!res || !res.success) throw new Error('supple_sync_failed');
  }
  clearSuppleDirty();
}

function queueSuppleCloudSync() {
  if (suppleCloudTimer) clearTimeout(suppleCloudTimer);
  setSuppleSyncStatus('保存中…');
  suppleCloudTimer = setTimeout(() => {
    publishSuppleData()
      .then(() => {
        const t = new Date().toLocaleTimeString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { hour: '2-digit', minute: '2-digit' });
        setSuppleSyncStatus('同期済み ' + t, 'ok');
      })
      .catch(() => {
        setSuppleSyncStatus('オフライン（端末に保存済み）', 'error');
      });
  }, 350);
}

async function syncSuppleData(options = {}) {
  if (typeof callAPI !== 'function') return null;
  const wantRender = options.render !== false;
  if (suppleSyncPromise) {
    try { await suppleSyncPromise; } catch (_) { }
    if (wantRender) renderSuppleAll();
    return;
  }
  if (wantRender) setSuppleSyncStatus('同期中…');
  suppleSyncPromise = (async () => {
    const startGen = suppleLocalEditGen;
    let cloud = null;
    try { cloud = await fetchCloudSuppleSnapshot(); } catch (_) { cloud = null; }
    const editedDuringFetch = suppleLocalEditGen !== startGen;
    const localUpdatedAt = suppleLocalUpdatedAtMs();
    if (suppleDirty || editedDuringFetch) {
      await publishSuppleData(cloud);
    } else if (cloud && (!localUpdatedAt || cloud.updatedAt > localUpdatedAt)) {
      if (applySuppleDataFromCloud(cloud) && wantRender) {
        renderSuppleAll();
        if (isSuppleTabActive()) scheduleSuppleNutritionAutoEval('cloud_sync', 300);
      }
    } else if (!cloud && (suppleIntakes.length || suppleMeals.length || suppleRoutines.length || localUpdatedAt > 0)) {
      await publishSuppleData(null);
    }
    const t = new Date().toLocaleTimeString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { hour: '2-digit', minute: '2-digit' });
    setSuppleSyncStatus('同期済み ' + t, 'ok');
  })();
  try {
    await suppleSyncPromise;
  } catch (e) {
    setSuppleSyncStatus('オフライン（端末のみ）', 'error');
  } finally {
    suppleSyncPromise = null;
  }
}

async function uploadMealPhotoToDrive(mealId, dataUrl) {
  if (!mealId || !dataUrl || !dataUrl.startsWith('data:image/')) return;
  if (typeof uploadDumpImagePayload !== 'function') return;
  try {
    const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!m) return;
    const mime = m[1] || 'image/jpeg';
    const rawB64 = m[2];
    const url = await uploadDumpImagePayload(rawB64, mime, null, 1, 1);
    if (!url || !url.startsWith('http')) return;
    const target = suppleMeals.find((item) => item.id === mealId);
    if (!target || target.photo !== dataUrl) return;
    target.photo = url;
    saveSuppleMeals(suppleMeals);
    renderSuppleAll();
  } catch (e) {
    console.warn('Meal photo Drive upload skipped/failed:', e);
  }
}

async function uploadSuppleMasterPhotoToDrive(masterId, dataUrl) {
  if (!masterId || !dataUrl || !dataUrl.startsWith('data:image/')) return;
  if (typeof uploadDumpImagePayload !== 'function') return;
  try {
    const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!m) return;
    const mime = m[1] || 'image/jpeg';
    const rawB64 = m[2];
    const url = await uploadDumpImagePayload(rawB64, mime, null, 1, 1);
    if (!url || !url.startsWith('http')) return;
    const target = suppleMasters.find((item) => item.id === masterId);
    if (!target || target.photo !== dataUrl) return;
    target.photo = url;
    saveSuppleMasters(suppleMasters);
    renderSuppleAll();
  } catch (e) {
    console.warn('Supple photo Drive upload skipped/failed:', e);
  }
}

function makeSuppleMealItemSelectionKey(mealId, kind, index) {
  const k = kind === 'drink' ? 'drink' : (kind === 'dessert' ? 'dessert' : 'food');
  return 'mitem|' + String(mealId || '') + '|' + k + '|' + String(index);
}

function parseSuppleMealItemSelectionKey(key) {
  const raw = String(key || '');
  if (!raw.startsWith('mitem|')) return null;
  const parts = raw.split('|');
  if (parts.length !== 4) return null;
  const kind = parts[2] === 'drink' ? 'drink' : (parts[2] === 'dessert' ? 'dessert' : (parts[2] === 'food' ? 'food' : ''));
  const index = parseInt(parts[3], 10);
  if (!kind || !Number.isFinite(index) || index < 0 || !parts[1]) return null;
  return { mealId: parts[1], kind, index };
}

function isSuppleMealItemSelectionKey(key) {
  return !!parseSuppleMealItemSelectionKey(key);
}

function listSuppleMealItemSelectionKeys(meal, visibility) {
  if (!meal || !meal.id) return [];
  const mealId = String(meal.id);
  const vis = visibility || getSuppleHistoryVisibility();
  const keys = [];
  if (vis.food) mealFoodItemsOf(meal).forEach((_, idx) => keys.push(makeSuppleMealItemSelectionKey(mealId, 'food', idx)));
  if (vis.drink) mealDrinkItemsOf(meal).forEach((_, idx) => keys.push(makeSuppleMealItemSelectionKey(mealId, 'drink', idx)));
  if (vis.dessert) mealDessertItemsOf(meal).forEach((_, idx) => keys.push(makeSuppleMealItemSelectionKey(mealId, 'dessert', idx)));
  return keys;
}

function resolveSuppleMealItemSelection(key) {
  const parsed = parseSuppleMealItemSelectionKey(key);
  if (!parsed) return null;
  const meal = (Array.isArray(suppleMeals) ? suppleMeals : []).find((m) => m && String(m.id) === parsed.mealId);
  if (!meal) return null;
  const lines = parsed.kind === 'drink'
    ? mealDrinkItemsOf(meal)
    : (parsed.kind === 'dessert' ? mealDessertItemsOf(meal) : mealFoodItemsOf(meal));
  const text = String(lines[parsed.index] || '').trim();
  if (!text) return null;
  return { meal, kind: parsed.kind, index: parsed.index, text };
}

function getSuppleHistorySelectionParts() {
  pruneSuppleHistorySelection();
  const intakeIds = new Set((Array.isArray(suppleIntakes) ? suppleIntakes : []).map((it) => it && it.id).filter(Boolean));
  const selectedIntakes = [];
  const selectedMealItems = [];
  Array.from(suppleHistorySelectedIds).forEach((id) => {
    if (intakeIds.has(id)) selectedIntakes.push(id);
    else if (isSuppleMealItemSelectionKey(id)) selectedMealItems.push(id);
  });
  return { selectedIntakes, selectedMealItems };
}

function getSuppleHistorySelectionKind() {
  const parts = getSuppleHistorySelectionParts();
  if (parts.selectedMealItems.length) return 'meal';
  if (parts.selectedIntakes.length) return 'supple';
  return 'none';
}

function hasSuppleHistorySelection() {
  return getSuppleHistorySelectionKind() !== 'none';
}

function clearSuppleHistorySelectionOfKind(kind) {
  if (kind === 'meal') {
    Array.from(suppleHistorySelectedIds).forEach((id) => {
      if (isSuppleMealItemSelectionKey(id)) suppleHistorySelectedIds.delete(id);
    });
    return;
  }
  if (kind === 'supple') {
    const intakeIds = new Set((Array.isArray(suppleIntakes) ? suppleIntakes : []).map((it) => it && it.id).filter(Boolean));
    Array.from(suppleHistorySelectedIds).forEach((id) => {
      if (intakeIds.has(id)) suppleHistorySelectedIds.delete(id);
    });
  }
}

function syncSuppleFabMainState() {
  const fab = document.getElementById('supple-fab-add');
  const mainBtn = document.getElementById('supple-fab-main');
  const iconEl = document.getElementById('supple-fab-main-icon');
  const selectionKind = getSuppleHistorySelectionKind();
  const hasSelection = selectionKind !== 'none';
  if (hasSelection && fab) {
    fab.classList.remove('supple-fab-open');
  }
  if (!mainBtn) return;
  if (hasSelection) {
    const isMeal = selectionKind === 'meal';
    mainBtn.setAttribute('aria-expanded', 'false');
    mainBtn.setAttribute('aria-label', isMeal ? '選択した食事を記録' : '選択したサプリを摂取記録');
    mainBtn.setAttribute('title', isMeal ? '選択した食事を記録' : '選択したサプリを摂取記録');
    mainBtn.dataset.mode = isMeal ? 'history-meal-record' : 'history-record';
    mainBtn.className = isMeal
      ? 'w-14 h-14 rounded-full bg-gradient-to-tr from-amber-500 to-orange-400 text-white shadow-[0_10px_25px_rgba(245,158,11,0.5)] flex items-center justify-center hover:scale-105 active:scale-95 transition-all duration-200 focus:outline-hidden'
      : 'w-14 h-14 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-400 text-white shadow-[0_10px_25px_rgba(16,185,129,0.5)] flex items-center justify-center hover:scale-105 active:scale-95 transition-all duration-200 focus:outline-hidden';
    if (iconEl) iconEl.textContent = '✓';
  } else {
    const isOpen = !!(fab && fab.classList.contains('supple-fab-open'));
    mainBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    mainBtn.setAttribute('aria-label', isOpen ? 'サプリ・食事メニューを閉じる' : 'サプリ・食事メニューを開く');
    mainBtn.setAttribute('title', isOpen ? 'サプリ・食事メニューを閉じる' : 'サプリ・食事メニューを開く');
    mainBtn.dataset.mode = 'menu';
    mainBtn.className = 'w-14 h-14 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-400 text-white shadow-[0_10px_25px_rgba(16,185,129,0.5)] flex items-center justify-center hover:scale-105 active:scale-95 transition-all duration-200 focus:outline-hidden';
    if (iconEl) iconEl.textContent = '＋';
  }
}

function closeSuppleFabMenu() {
  const fab = document.getElementById('supple-fab-add');
  if (fab) fab.classList.remove('supple-fab-open');
  syncSuppleFabMainState();
}

function handleSuppleHistoryRecordAction() {
  const kind = getSuppleHistorySelectionKind();
  if (kind === 'meal') {
    recordMealFromHistorySelection();
    return;
  }
  if (kind === 'supple') {
    recordSuppleIntakeFromHistorySelection();
  }
}

function handleSuppleFabMainClick() {
  if (hasSuppleHistorySelection()) {
    closeSuppleFabMenu();
    handleSuppleHistoryRecordAction();
    return;
  }
  toggleSuppleFabMenu();
}

function toggleSuppleFabMenu() {
  if (hasSuppleHistorySelection()) {
    closeSuppleFabMenu();
    handleSuppleHistoryRecordAction();
    return;
  }
  const fab = document.getElementById('supple-fab-add');
  if (!fab) return;
  const willOpen = !fab.classList.contains('supple-fab-open');
  fab.classList.toggle('supple-fab-open', willOpen);
  syncSuppleFabMainState();
}

function showSuppleSheetModal(id) {
  closeSuppleFabMenu();
  const modal = document.getElementById(id);
  if (!modal) return;
  if (modal.parentElement !== document.body) document.body.appendChild(modal);
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  modal.style.setProperty('display', 'flex', 'important');
  syncSuppleFabVisibility();
}

function hideSuppleSheetModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  modal.style.setProperty('display', 'none', 'important');
  syncSuppleFabVisibility();
}

function normalizeSuppleTimingOption(timing) {
  const t = String(timing || '').trim();
  const allowed = ['朝', '昼', '夜', '運動前後', '随時'];
  return allowed.includes(t) ? t : '夜';
}

function inferSuppleDominantTiming(items) {
  const counts = new Map();
  (Array.isArray(items) ? items : []).forEach((it) => {
    const raw = String(it && it.timing || '').trim();
    if (!raw) return;
    const norm = normalizeSuppleTimingOption(raw);
    counts.set(norm, (counts.get(norm) || 0) + 1);
  });
  let best = '夜';
  let bestCount = -1;
  counts.forEach((cnt, key) => {
    if (cnt > bestCount) {
      bestCount = cnt;
      best = key;
    }
  });
  return best;
}

function openSuppleStockModal() {
  // 登録サプリ・在庫確認 UI は廃止
  return;
}

function closeSuppleStockModal() {
  closeSuppleStockAdjustModal();
  hideSuppleSheetModal('modal-supple-stock');
}

var suppleStockAdjustMode = 'add';

function syncSuppleFabVisibility() {
  const fab = document.getElementById('supple-fab-add');
  const suppleTab = document.getElementById('supplement-mode');
  const isSuppleActive = !!(suppleTab && suppleTab.classList.contains('active'));
  const anyModalOpen = [
    'modal-supple-intake',
    'modal-supple-meal',
    'modal-supple-master',
    'modal-supple-scanner',
    'modal-supple-stock',
    'modal-supple-stock-adjust',
    'modal-supple-intake-confirm'
  ].some((id) => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
  document.documentElement.classList.toggle('supple-modal-open', anyModalOpen);
  document.body.classList.toggle('supple-modal-open', anyModalOpen);
  if (!isSuppleActive || anyModalOpen) closeSuppleFabMenu();
  if (fab) {
    fab.style.setProperty('display', (isSuppleActive && !anyModalOpen) ? 'flex' : 'none', 'important');
  }
  syncSuppleFabMainState();
}

function initSupplementTab() {
  syncSuppleFabVisibility();
  const _syncBtn = document.getElementById('cross-device-sync-btn');
  if (_syncBtn) _syncBtn.style.setProperty('display', 'none', 'important');

  if (!suppleTabInitialized) {
    initSuppleCategorySelector();
    initSupplePresetIcons();
    initMealTypeSelector();
    suppleTabInitialized = true;
  }
  const today = new Date();
  const badge = document.getElementById('supple-today-badge');
  if (badge) {
    badge.setAttribute('data-no-i18n', '1');
    badge.textContent = today.toLocaleDateString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { month: 'short', day: 'numeric', weekday: 'short' });
  }
  syncSuppleContentViewControls();
  syncSuppleChartControls();
  renderSuppleAll();
  Promise.resolve(syncSuppleData({ render: true })).catch(() => { }).finally(() => {
    scheduleSuppleNutritionAutoEval('tab_open', 200);
  });
}

function renderSuppleAll() {
  try { renderSuppleSummary(); } catch (e) { console.error('renderSuppleSummary failed', e); }
  try { renderSuppleChart(); } catch (e) { console.error('renderSuppleChart failed', e); }
  try { renderSuppleNutritionSection(); } catch (e) { console.error('renderSuppleNutritionSection failed', e); }
  try { renderSuppleHistory(); } catch (e) { console.error('renderSuppleHistory failed', e); }
  try { renderSuppleDropdownList(); } catch (e) { console.error('renderSuppleDropdownList failed', e); }
  try {
    if (typeof isSuppleIntakeConfirmModalOpen === 'function' && isSuppleIntakeConfirmModalOpen()) {
      renderSuppleIntakeConfirmList();
    }
  } catch (e) { console.error('renderSuppleIntakeConfirmList failed', e); }
}

function normalizeSuppleChartMode(mode) {
  if (mode === 'supple' || mode === 'all') return mode;
  return 'meal';
}

function normalizeSuppleContentView(view) {
  const key = String(view || '');
  if (key === 'meal') return 'food';
  return SUPPLE_CONTENT_VIEWS.indexOf(key) >= 0 ? key : 'all';
}

function getSuppleContentVisibility(view = suppleContentView) {
  const v = normalizeSuppleContentView(view);
  if (v === 'food') return { food: true, drink: false, dessert: false, supple: false };
  if (v === 'drink') return { food: false, drink: true, dessert: false, supple: false };
  if (v === 'dessert') return { food: false, drink: false, dessert: true, supple: false };
  if (v === 'supple') return { food: false, drink: false, dessert: false, supple: true };
  return { food: true, drink: true, dessert: true, supple: true };
}

function getSuppleChartVisibility() {
  return getSuppleContentVisibility();
}

function getSuppleHistoryVisibility(view = suppleContentView) {
  return getSuppleContentVisibility(view);
}

function updateSuppleChartSubtitle() {
  const subtitleEl = document.getElementById('supple-chart-subtitle');
  if (!subtitleEl) return;
  const vis = getSuppleContentVisibility();
  const pal = getSuppleChartPalette('all');
  const bits = ['<span>0〜24時の記録</span>'];
  if (vis.food) {
    bits.push('<span class="inline-flex items-center gap-1"><span class="inline-block w-2 h-2 rounded-full" style="background:' + pal.pointBg + '"></span>食事</span>');
  }
  if (vis.drink) {
    bits.push('<span class="inline-flex items-center gap-1"><span class="inline-block w-2 h-2 rounded-full" style="background:' + pal.drinkPointBg + '"></span>飲料</span>');
  }
  if (vis.dessert) {
    bits.push('<span class="inline-flex items-center gap-1"><span class="inline-block w-2 h-2 rounded-full" style="background:' + (pal.dessertPointBg || '#ec4899') + '"></span>デザート</span>');
  }
  if (vis.supple) {
    bits.push('<span class="inline-flex items-center gap-1"><span class="inline-block w-2 h-2 rounded-full" style="background:' + (pal.supplePointBg || '#34d399') + '"></span>サプリ</span>');
  }
  if (vis.food || vis.drink || vis.dessert) {
    bits.push('<span class="inline-flex items-center gap-1"><span class="inline-block w-3 h-1.5 rounded-sm" style="background:rgba(56,189,248,0.45)"></span>時間帯</span>');
  }
  subtitleEl.innerHTML = bits.join('');
}

function syncSuppleContentViewControls() {
  const view = normalizeSuppleContentView(suppleContentView);
  const inactiveBtn = 'supple-seg-btn flex-1 min-w-[3.2rem] px-2 py-2.5 rounded-xl text-slate-400 hover:text-slate-200 transition-all';
  const specs = [
    { id: 'all', el: 'supple-content-view-all', on: 'supple-seg-btn is-active-all flex-1 min-w-[3.2rem] px-2 py-2.5 rounded-xl bg-cyan-900/70 text-cyan-100 shadow-xs transition-all' },
    { id: 'food', el: 'supple-content-view-food', on: 'supple-seg-btn is-active-meal flex-1 min-w-[3.2rem] px-2 py-2.5 rounded-xl bg-amber-600/85 text-white shadow-xs transition-all' },
    { id: 'drink', el: 'supple-content-view-drink', on: 'supple-seg-btn is-active-drink flex-1 min-w-[3.2rem] px-2 py-2.5 rounded-xl bg-sky-500/90 text-white shadow-xs transition-all' },
    { id: 'dessert', el: 'supple-content-view-dessert', on: 'supple-seg-btn is-active-dessert flex-1 min-w-[3.2rem] px-2 py-2.5 rounded-xl bg-pink-500/90 text-white shadow-xs transition-all' },
    { id: 'supple', el: 'supple-content-view-supple', on: 'supple-seg-btn is-active-supple flex-1 min-w-[3.2rem] px-2 py-2.5 rounded-xl bg-emerald-600 text-white shadow-xs transition-all' }
  ];
  specs.forEach((spec) => {
    const btn = document.getElementById(spec.el);
    if (!btn) return;
    const on = spec.id === view;
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.className = on ? spec.on : inactiveBtn;
  });
}

function setSuppleContentView(view) {
  const next = normalizeSuppleContentView(view);
  suppleContentView = next;
  const vis = getSuppleContentVisibility(next);
  if (!vis.food) clearSuppleHistorySelectionOfMealKind('food');
  if (!vis.drink) clearSuppleHistorySelectionOfMealKind('drink');
  if (!vis.dessert) clearSuppleHistorySelectionOfMealKind('dessert');
  if (!vis.supple) clearSuppleHistorySelectionOfKind('supple');
  syncSuppleContentViewControls();
  syncSuppleChartControls();
  syncSuppleHistorySelectionBar();
  renderSuppleSummary();
  renderSuppleChart();
  renderSuppleHistory();
  scheduleSuppleNutritionAutoEval('view_change', 200);
}

function syncSuppleChartControls() {
  updateSuppleChartSubtitle();
  [1, 7, 30].forEach((d) => {
    const btn = document.getElementById('supple-btn-period-' + d);
    if (!btn) return;
    btn.className = suppleChartPeriod === d
      ? 'px-2.5 py-1 rounded-lg bg-cyan-900/60 text-cyan-200 shadow-xs transition-all'
      : 'px-2.5 py-1 rounded-lg text-slate-400 hover:text-slate-200 transition-all';
  });
}

function setSuppleChartPeriod(days) {
  const parsed = parseInt(days, 10);
  suppleChartPeriod = (parsed === 1 || parsed === 30) ? parsed : 7;
  syncSuppleChartControls();
  renderSuppleSummary();
  renderSuppleChart();
}

function toggleSuppleChartCategory(category) {
  // 互換: 旧トグルは共通ビュー切替へ
  setSuppleContentView(category);
}

function setSuppleMainView() {
  // 互換: タブ切替は廃止（上下並び固定）
}

function parseSuppleEventTimestampMs(dateStr, timeStr) {
  const dm = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const normTime = normalizeSuppleTime(timeStr);
  if (!dm || !normTime) return NaN;
  const tm = normTime.match(/^(\d{2}):(\d{2})$/);
  if (!tm) return NaN;
  const y = parseInt(dm[1], 10);
  const mo = parseInt(dm[2], 10) - 1;
  const da = parseInt(dm[3], 10);
  const hh = parseInt(tm[1], 10);
  const mm = parseInt(tm[2], 10);
  const dt = new Date(y, mo, da, hh, mm, 0, 0);
  return Number.isNaN(dt.getTime()) ? NaN : dt.getTime();
}

function formatIntervalDurationJa(minutes) {
  if (minutes == null || !Number.isFinite(minutes) || minutes < 0) return '—';
  const totalMin = Math.round(minutes);
  if (totalMin < 60) return totalMin + '分';
  if (totalMin < 24 * 60) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m === 0 ? (h + '時間') : (h + '時間' + m + '分');
  }
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  return h === 0 ? (d + '日') : (d + '日' + h + '時間');
}

function formatIntervalDurationShort(minutes) {
  if (minutes == null || !Number.isFinite(minutes) || minutes < 0) return '';
  const totalMin = Math.round(minutes);
  if (totalMin < 60) return totalMin + 'm';
  if (totalMin < 24 * 60) {
    const h = Math.round((totalMin / 60) * 10) / 10;
    return (h % 1 === 0 ? h.toFixed(0) : h.toFixed(1)) + 'h';
  }
  const d = Math.round((totalMin / 1440) * 10) / 10;
  return (d % 1 === 0 ? d.toFixed(0) : d.toFixed(1)) + 'd';
}

function assignSequentialIntervals(list, prefix = '') {
  const prevDiffKey = prefix ? (prefix + 'PrevDiffMin') : 'prevDiffMin';
  const prevDateKey = prefix ? (prefix + 'PrevDate') : 'prevDate';
  const prevTimeKey = prefix ? (prefix + 'PrevTime') : 'prevTime';
  const prev2DiffKey = prefix ? (prefix + 'Prev2DiffMin') : 'prev2DiffMin';
  const prev2DateKey = prefix ? (prefix + 'Prev2Date') : 'prev2Date';
  const prev2TimeKey = prefix ? (prefix + 'Prev2Time') : 'prev2Time';
  const nextDiffKey = prefix ? (prefix + 'NextDiffMin') : 'nextDiffMin';
  const nextDateKey = prefix ? (prefix + 'NextDate') : 'nextDate';
  const nextTimeKey = prefix ? (prefix + 'NextTime') : 'nextTime';

  for (let i = 0; i < list.length; i++) {
    if (i > 0) {
      const prev = list[i - 1];
      list[i][prevDiffKey] = Math.max(0, Math.round((list[i].ms - prev.ms) / 60000));
      list[i][prevDateKey] = prev.date;
      list[i][prevTimeKey] = prev.time;
      list[i][prev2DiffKey] = prev[prevDiffKey] != null ? prev[prevDiffKey] : null;
      list[i][prev2DateKey] = prev[prevDateKey] || '';
      list[i][prev2TimeKey] = prev[prevTimeKey] || '';
    } else {
      list[i][prevDiffKey] = null;
      list[i][prevDateKey] = '';
      list[i][prevTimeKey] = '';
      list[i][prev2DiffKey] = null;
      list[i][prev2DateKey] = '';
      list[i][prev2TimeKey] = '';
    }
    if (i < list.length - 1) {
      const next = list[i + 1];
      list[i][nextDiffKey] = Math.max(0, Math.round((next.ms - list[i].ms) / 60000));
      list[i][nextDateKey] = next.date;
      list[i][nextTimeKey] = next.time;
    } else {
      list[i][nextDiffKey] = null;
      list[i][nextDateKey] = '';
      list[i][nextTimeKey] = '';
    }
  }
}

function collectSuppleTimelineEvents(mode = 'meal') {
  const normalized = normalizeSuppleChartMode(mode);
  if (normalized === 'all') {
    const mealEvents = collectSuppleTimelineEvents('meal');
    const suppleEvents = collectSuppleTimelineEvents('supple').map((ev) => Object.assign({}, ev, {
      isSupple: true,
      hasSupple: true,
      hasFood: false,
      hasDrink: false,
      hasDessert: false,
      category: 'supple'
    }));
    const combined = mealEvents.concat(suppleEvents);
    combined.sort((a, b) => a.ms - b.ms || a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    // 食事(食品)とサプリを横断した摂取間隔を再計算（飲料・デザート間隔は食事側のまま）
    assignSequentialIntervals(combined.filter((e) => e.hasFood || e.isSupple), '');
    return combined;
  }

  const events = [];
  if (normalized === 'supple') {
    const mastersMap = new Map((Array.isArray(suppleMasters) ? suppleMasters : []).map((m) => [m.id, m]));
    const groups = new Map();
    (Array.isArray(suppleIntakes) ? suppleIntakes : []).forEach((item) => {
      if (!item || !item.date) return;
      const time = intakeTimeOf(item);
      const ms = parseSuppleEventTimestampMs(item.date, time);
      if (!Number.isFinite(ms)) return;
      const key = item.date + '|' + time;
      if (!groups.has(key)) {
        const hh = parseInt(time.slice(0, 2), 10);
        const mm = parseInt(time.slice(3, 5), 10);
        groups.set(key, {
          date: item.date,
          time,
          hourFloat: hh + mm / 60,
          ms,
          count: 0,
          names: []
        });
      }
      const g = groups.get(key);
      g.count += 1;
      const m = mastersMap.get(item.suppleId);
      const name = (m && m.name) ? m.name : 'サプリ';
      if (!g.names.includes(name)) g.names.push(name);
    });
    groups.forEach((g) => {
      events.push({
        date: g.date,
        time: g.time,
        hourFloat: g.hourFloat,
        ms: g.ms,
        count: g.count,
        names: g.names,
        label: 'サプリ ' + g.count + '種',
        detail: g.names.slice(0, 4).join('・') + (g.names.length > 4 ? ' 他' : '')
      });
    });
    events.sort((a, b) => a.ms - b.ms || a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    assignSequentialIntervals(events, '');
    return events;
  }

  const mealGroups = new Map();
  (Array.isArray(suppleMeals) ? suppleMeals : []).forEach((meal) => {
    if (!meal || !meal.date) return;
    const time = intakeTimeOf(meal);
    const ms = parseSuppleEventTimestampMs(meal.date, time);
    if (!Number.isFinite(ms)) return;
    const key = meal.date + '|' + time;
    if (!mealGroups.has(key)) {
      const hh = parseInt(time.slice(0, 2), 10);
      const mm = parseInt(time.slice(3, 5), 10);
      mealGroups.set(key, {
        ids: [],
        date: meal.date,
        time,
        hourFloat: hh + mm / 60,
        ms,
        foodItems: [],
        drinkItems: [],
        dessertItems: [],
        timeStart: '',
        dateStart: '',
        rangeStartMs: NaN
      });
    }
    const g = mealGroups.get(key);
    if (meal.id) g.ids.push(meal.id);
    mealFoodItemsOf(meal).forEach((item) => {
      if (item) g.foodItems.push(item);
    });
    mealDrinkItemsOf(meal).forEach((item) => {
      if (item) g.drinkItems.push(item);
    });
    mealDessertItemsOf(meal).forEach((item) => {
      if (item) g.dessertItems.push(item);
    });
    const spanStart = mealTimeStartOf(meal);
    if (spanStart) {
      const spanDate = mealDateStartOf(meal) || meal.date;
      const startMs = parseSuppleEventTimestampMs(spanDate, spanStart);
      if (Number.isFinite(startMs) && startMs < ms && (!Number.isFinite(g.rangeStartMs) || startMs < g.rangeStartMs)) {
        g.rangeStartMs = startMs;
        g.timeStart = spanStart;
        g.dateStart = spanDate;
      }
    }
  });

  mealGroups.forEach((g) => {
    const hasFood = g.foodItems.length > 0;
    const hasDrink = g.drinkItems.length > 0;
    const hasDessert = g.dessertItems.length > 0;
    if (!hasFood && !hasDrink && !hasDessert) return;
    const foodDetail = g.foodItems.join('・');
    const drinkDetail = g.drinkItems.join('・');
    const dessertDetail = g.dessertItems.join('・');
    const detail = [foodDetail, drinkDetail, dessertDetail].filter(Boolean).join(' / ');
    const label = deriveMealTypeFromItems(g.foodItems, g.drinkItems, g.dessertItems);
    let startHourFloat = null;
    if (g.timeStart) {
      const sh = parseInt(g.timeStart.slice(0, 2), 10);
      const sm = parseInt(g.timeStart.slice(3, 5), 10);
      if (Number.isFinite(sh) && Number.isFinite(sm)) startHourFloat = sh + sm / 60;
    }
    events.push({
      id: g.ids[0] || '',
      date: g.date,
      time: g.time,
      timeStart: g.timeStart || '',
      dateStart: g.dateStart || '',
      startHourFloat,
      hourFloat: g.hourFloat,
      ms: g.ms,
      mealType: label,
      hasFood,
      hasDrink,
      hasDessert,
      category: hasFood ? 'food' : (hasDrink ? 'drink' : 'dessert'),
      foodDetail,
      drinkDetail,
      dessertDetail,
      label,
      detail,
      prevDiffMin: null,
      prevDate: '',
      prevTime: '',
      prev2DiffMin: null,
      prev2Date: '',
      prev2Time: '',
      nextDiffMin: null,
      nextDate: '',
      nextTime: '',
      drinkPrevDiffMin: null,
      drinkPrevDate: '',
      drinkPrevTime: '',
      drinkPrev2DiffMin: null,
      drinkPrev2Date: '',
      drinkPrev2Time: '',
      drinkNextDiffMin: null,
      drinkNextDate: '',
      drinkNextTime: '',
      dessertPrevDiffMin: null,
      dessertPrevDate: '',
      dessertPrevTime: '',
      dessertNextDiffMin: null,
      dessertNextDate: '',
      dessertNextTime: ''
    });
  });

  events.sort((a, b) => a.ms - b.ms || a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  assignSequentialIntervals(events.filter((e) => e.hasFood), '');
  assignSequentialIntervals(events.filter((e) => e.hasDrink), 'drink');
  assignSequentialIntervals(events.filter((e) => e.hasDessert), 'dessert');
  return events;
}

function formatSuppleDateYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

function shiftSuppleDateStr(dateStr, deltaDays) {
  const dm = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm) return '';
  const dt = new Date(parseInt(dm[1], 10), parseInt(dm[2], 10) - 1, parseInt(dm[3], 10) + (parseInt(deltaDays, 10) || 0));
  return Number.isNaN(dt.getTime()) ? '' : formatSuppleDateYmd(dt);
}

function buildSuppleIntervalChartData(periodDays, nowMs) {
  const now = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
  const days = Math.max(1, parseInt(periodDays, 10) || 7);
  const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
  const todayStr = formatSuppleDateYmd(now);
  const yesterdayStr = shiftSuppleDateStr(todayStr, -1);
  const dateKeys = [];
  const dateLabels = [];
  const dateIndexMap = new Map();
  const vis = getSuppleChartVisibility();

  for (let i = days - 1; i >= 0; i--) {
    const dateStr = shiftSuppleDateStr(todayStr, -i);
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const idx = dateKeys.length;
    dateKeys.push(dateStr);
    dateIndexMap.set(dateStr, idx);
    if (dateStr === todayStr) {
      dateLabels.push('今日');
    } else if (dateStr === yesterdayStr && days <= 7) {
      dateLabels.push('昨日');
    } else if (days <= 7) {
      dateLabels.push((d.getMonth() + 1) + '/' + d.getDate() + '(' + dayNames[d.getDay()] + ')');
    } else {
      dateLabels.push((d.getMonth() + 1) + '/' + d.getDate());
    }
  }

  const allEvents = collectSuppleTimelineEvents('all');
  const foodEvents = vis.food ? allEvents.filter((ev) => ev.hasFood) : [];
  const drinkEvents = vis.drink ? allEvents.filter((ev) => ev.hasDrink) : [];
  const dessertEvents = vis.dessert ? allEvents.filter((ev) => ev.hasDessert) : [];
  const suppleOnlyEvents = vis.supple ? allEvents.filter((ev) => ev.isSupple) : [];

  const intervalKeyOf = (ev) => String(ev.date || '') + '|' + String(ev.time || '') + '|' + String(ev.ms || '');
  const intervalMap = new Map();
  const addIntervalEv = (ev) => {
    if (!ev || !dateIndexMap.has(ev.date)) return;
    const key = intervalKeyOf(ev);
    if (!intervalMap.has(key)) intervalMap.set(key, ev);
  };
  foodEvents.forEach(addIntervalEv);
  drinkEvents.forEach(addIntervalEv);
  dessertEvents.forEach(addIntervalEv);
  suppleOnlyEvents.forEach(addIntervalEv);

  const intervalEvents = Array.from(intervalMap.values())
    .map((ev) => Object.assign({}, ev))
    .sort((a, b) => a.ms - b.ms || a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  assignSequentialIntervals(intervalEvents, '');
  const intervalByKey = new Map(intervalEvents.map((ev) => [intervalKeyOf(ev), ev]));

  const toPoint = (ev, enriched) => ({
    x: ev.hourFloat,
    y: dateIndexMap.get(ev.date),
    ev: enriched || ev
  });

  const points = intervalEvents.map((ev) => toPoint(ev));
  const foodPoints = foodEvents.map((ev) => toPoint(ev, intervalByKey.get(intervalKeyOf(ev)) || ev));
  const drinkPoints = drinkEvents.map((ev) => toPoint(ev));
  const dessertPoints = dessertEvents.map((ev) => toPoint(ev));
  const supplePoints = suppleOnlyEvents.map((ev) => toPoint(ev, intervalByKey.get(intervalKeyOf(ev)) || ev));

  // 前回〜今の時間帯バー（ちびちび飲んだ区間など）※選択中カテゴリのみ
  const rangeBands = [];
  allEvents.forEach((ev) => {
    if (!ev || !ev.timeStart || ev.startHourFloat == null) return;
    const endDate = String(ev.date || '');
    const startDate = String(ev.dateStart || ev.date || '');
    if (!dateIndexMap.has(endDate) && !dateIndexMap.has(startDate)) return;
    const kind = ev.hasDrink && !ev.hasFood && !ev.hasDessert
      ? 'drink'
      : (ev.hasDessert && !ev.hasFood && !ev.hasDrink ? 'dessert' : (ev.hasDrink ? 'drink' : 'food'));
    if ((kind === 'food' && !vis.food) || (kind === 'drink' && !vis.drink) || (kind === 'dessert' && !vis.dessert)) return;
    if (startDate === endDate) {
      if (!dateIndexMap.has(endDate)) return;
      rangeBands.push({
        y: dateIndexMap.get(endDate),
        x1: ev.startHourFloat,
        x2: ev.hourFloat,
        kind,
        ev
      });
      return;
    }
    if (dateIndexMap.has(startDate)) {
      rangeBands.push({
        y: dateIndexMap.get(startDate),
        x1: ev.startHourFloat,
        x2: 24,
        kind,
        ev
      });
    }
    if (dateIndexMap.has(endDate)) {
      rangeBands.push({
        y: dateIndexMap.get(endDate),
        x1: 0,
        x2: ev.hourFloat,
        kind,
        ev
      });
    }
  });

  const nowTimeMs = now.getTime();
  const nowHour = now.getHours() + now.getMinutes() / 60;
  const pastEvents = intervalEvents.filter((ev) => ev.ms <= nowTimeMs);
  const latestEv = pastEvents.length ? pastEvents[pastEvents.length - 1] : null;
  const elapsedSinceLastMin = latestEv ? Math.max(0, Math.round((nowTimeMs - latestEv.ms) / 60000)) : null;
  let latestEvFromLabel = '';
  let priorGapLabel = '';
  let priorGapTitle = '';
  if (latestEv) {
    if (latestEv.date === todayStr) latestEvFromLabel = '今日 ' + latestEv.time + '〜';
    else if (latestEv.date === yesterdayStr) latestEvFromLabel = '昨日 ' + latestEv.time + '〜';
    else latestEvFromLabel = latestEv.date.slice(5).replace('-', '/') + ' ' + latestEv.time + '〜';
    if (latestEv.prevDiffMin != null && latestEv.prevTime) {
      const prevWhen = latestEv.prevDate === latestEv.date
        ? latestEv.prevTime
        : ((latestEv.prevDate === yesterdayStr ? '昨日 ' : latestEv.prevDate.slice(5).replace('-', '/') + ' ') + latestEv.prevTime);
      priorGapLabel = 'その前から ' + formatIntervalDurationJa(latestEv.prevDiffMin);
      priorGapTitle = prevWhen + ' → ' + latestEv.time;
    }
  }

  const todayPastEvents = pastEvents.filter((ev) => ev.date === todayStr);
  const latestTodayEv = todayPastEvents.length ? todayPastEvents[todayPastEvents.length - 1] : null;
  const hasTodayElapsedFromPrevDay = !!(!latestTodayEv && latestEv && latestEv.date === yesterdayStr && nowHour > 0);

  const periodIntervals = [];
  points.forEach((p) => {
    const ev = p.ev;
    if (
      ev.prevDate &&
      ev.prevDiffMin != null &&
      ev.prevDiffMin > 0 &&
      (dateIndexMap.has(ev.prevDate) || ev.prevDate === shiftSuppleDateStr(ev.date, -1))
    ) {
      periodIntervals.push(ev.prevDiffMin);
    }
  });
  if (days === 1 && periodIntervals.length === 0 && points.length === 1) {
    const singlePrev = points[0].ev.prevDiffMin;
    if (singlePrev != null && singlePrev > 0 && singlePrev <= 48 * 60) {
      periodIntervals.push(singlePrev);
    }
  }
  const avgIntervalMin = periodIntervals.length
    ? Math.round(periodIntervals.reduce((a, b) => a + b, 0) / periodIntervals.length)
    : null;
  const todayCount = points.filter((p) => p.ev.date === todayStr).length;
  const todayFoodCount = vis.food ? foodEvents.filter((ev) => ev.date === todayStr).length : 0;
  const todayDrinkCount = vis.drink ? drinkEvents.filter((ev) => ev.date === todayStr).length : 0;
  const todayDessertCount = vis.dessert ? dessertEvents.filter((ev) => ev.date === todayStr).length : 0;
  const todaySuppleCount = vis.supple ? suppleOnlyEvents.filter((ev) => ev.date === todayStr).length : 0;

  return {
    dateKeys,
    dateLabels,
    dateIndexMap,
    points,
    foodPoints,
    drinkPoints,
    dessertPoints,
    supplePoints,
    rangeBands,
    visibility: vis,
    todayStr,
    yesterdayStr,
    todayIdx: dateIndexMap.has(todayStr) ? dateIndexMap.get(todayStr) : -1,
    nowHour,
    latestEv,
    latestEvFromLabel,
    latestTodayEv,
    hasTodayElapsedFromPrevDay,
    stats: {
      elapsedSinceLastMin,
      latestEvFromLabel,
      priorGapLabel,
      priorGapTitle,
      avgIntervalMin,
      todayCount,
      todayFoodCount,
      todayDrinkCount,
      todayDessertCount,
      todaySuppleCount
    }
  };
}

function renderSuppleSummary() {
  const vis = getSuppleChartVisibility();
  const stats = buildSuppleIntervalChartData(suppleChartPeriod).stats;

  const lbl1 = document.getElementById('supple-stat-label-1');
  const lbl2 = document.getElementById('supple-stat-label-2');
  const lbl3 = document.getElementById('supple-stat-label-3');
  const elToday = document.getElementById('supple-stat-today');
  const elSinceFrom = document.getElementById('supple-stat-since-from');
  const elPriorGap = document.getElementById('supple-stat-prior-gap');
  const elWeek = document.getElementById('supple-stat-week');
  const elCount = document.getElementById('supple-stat-count');
  const elHistCount = document.getElementById('supple-history-count');

  const elapsedText = formatIntervalDurationJa(stats.elapsedSinceLastMin);
  const avgText = formatIntervalDurationJa(stats.avgIntervalMin);

  if (lbl1) lbl1.textContent = '前回から';
  if (lbl2) lbl2.textContent = '平均間隔';
  if (lbl3) lbl3.textContent = '今日の摂取';

  if (elToday) {
    elToday.className = 'text-sm sm:text-base font-black text-cyan-300';
    elToday.textContent = elapsedText;
  }
  if (elSinceFrom) {
    elSinceFrom.textContent = stats.latestEvFromLabel || '';
    elSinceFrom.classList.toggle('hidden', !stats.latestEvFromLabel);
  }
  if (elPriorGap) {
    elPriorGap.textContent = stats.priorGapLabel || '';
    elPriorGap.title = stats.priorGapTitle || '';
    elPriorGap.classList.toggle('hidden', !stats.priorGapLabel);
  }
  if (elWeek) {
    elWeek.className = 'text-sm sm:text-base font-black text-sky-300';
    elWeek.textContent = avgText;
  }
  if (elCount) {
    elCount.className = 'text-sm sm:text-base font-black text-cyan-200';
    elCount.innerHTML = stats.todayCount + '<span class="text-[10px] font-normal text-slate-400 ml-0.5">回</span>';
  }
  const elDrinkToday = document.getElementById('supple-stat-drink-today');
  if (elDrinkToday) {
    const bits = [];
    if (vis.food && stats.todayFoodCount > 0) bits.push('食事 ' + stats.todayFoodCount + '回');
    if (vis.drink && stats.todayDrinkCount > 0) bits.push('飲料 ' + stats.todayDrinkCount + '回');
    if (vis.dessert && stats.todayDessertCount > 0) bits.push('デザート ' + stats.todayDessertCount + '回');
    if (vis.supple && stats.todaySuppleCount > 0) bits.push('サプリ ' + stats.todaySuppleCount + '回');
    elDrinkToday.textContent = bits.join('・');
    elDrinkToday.classList.toggle('hidden', !bits.length);
  }

  if (elHistCount) elHistCount.textContent = '';
}

function getSuppleChartPalette(mode = 'meal') {
  const chartMode = normalizeSuppleChartMode(mode);
  const isMeal = chartMode !== 'supple';
  const root = document.documentElement;
  const theme = (root && root.dataset && root.dataset.theme) || 'dark';
  const isLight = !!(root && root.dataset && root.dataset.themeTone === 'light');
  let cssAccent = '';
  let cssAccentStrong = '';
  let cssMuted = '';
  let cssBg = '';
  let cssText = '';
  try {
    const cs = getComputedStyle(root);
    cssAccent = (cs.getPropertyValue('--t-accent') || '').trim();
    cssAccentStrong = (cs.getPropertyValue('--t-accent-strong') || '').trim();
    cssMuted = (cs.getPropertyValue('--t-text-muted') || '').trim();
    cssBg = (cs.getPropertyValue('--t-bg') || '').trim();
    cssText = (cs.getPropertyValue('--t-text') || '').trim();
  } catch (_) { }
  const palettes = {
    light: isMeal ? {
      pointBg: '#ea580c',
      drinkPointBg: '#0ea5e9',
      pointBorder: '#ffffff',
      lineColor: 'rgba(234, 88, 12, 0.72)',
      dashedLine: 'rgba(234, 88, 12, 0.40)',
      nowLine: 'rgba(15, 23, 42, 0.35)',
      intervalText: '#9a3412',
      barBg: 'rgba(234, 88, 12, 0.72)',
      barBorder: '#c2410c',
      tick: '#334155',
      grid: 'rgba(15, 23, 42, 0.12)',
      tooltipBg: '#0f172a',
      tooltipText: '#f8fafc'
    } : {
      pointBg: '#1d4ed8',
      pointBorder: '#ffffff',
      lineColor: 'rgba(29, 78, 216, 0.72)',
      dashedLine: 'rgba(29, 78, 216, 0.40)',
      nowLine: 'rgba(15, 23, 42, 0.35)',
      intervalText: '#1e3a8a',
      barBg: 'rgba(29, 78, 216, 0.72)',
      barBorder: '#1d4ed8',
      tick: '#334155',
      grid: 'rgba(15, 23, 42, 0.12)',
      tooltipBg: '#0f172a',
      tooltipText: '#f8fafc'
    },
    soft: isMeal ? {
      pointBg: '#f97316',
      drinkPointBg: '#38bdf8',
      pointBorder: '#231d17',
      lineColor: 'rgba(249, 115, 22, 0.72)',
      dashedLine: 'rgba(249, 115, 22, 0.38)',
      nowLine: 'rgba(243, 207, 141, 0.35)',
      intervalText: '#fdba74',
      barBg: 'rgba(249, 115, 22, 0.72)',
      barBorder: '#fb923c',
      tick: '#b8a792',
      grid: 'rgba(229, 181, 103, 0.16)',
      tooltipBg: '#151210',
      tooltipText: '#f2e8da'
    } : {
      pointBg: '#34d399',
      pointBorder: '#231d17',
      lineColor: 'rgba(52, 211, 153, 0.68)',
      dashedLine: 'rgba(52, 211, 153, 0.35)',
      nowLine: 'rgba(243, 207, 141, 0.35)',
      intervalText: '#6ee7b7',
      barBg: 'rgba(52, 211, 153, 0.65)',
      barBorder: '#6ee7b7',
      tick: '#b8a792',
      grid: 'rgba(229, 181, 103, 0.16)',
      tooltipBg: '#151210',
      tooltipText: '#f2e8da'
    },
    'soft-light': isMeal ? {
      pointBg: '#ea580c',
      drinkPointBg: '#0284c7',
      pointBorder: '#fffdf8',
      lineColor: 'rgba(234, 88, 12, 0.76)',
      dashedLine: 'rgba(234, 88, 12, 0.42)',
      nowLine: 'rgba(75, 61, 46, 0.38)',
      intervalText: '#9a3412',
      barBg: 'rgba(234, 88, 12, 0.74)',
      barBorder: '#c2410c',
      tick: '#4b3d2e',
      grid: 'rgba(87, 65, 42, 0.16)',
      tooltipBg: '#231b12',
      tooltipText: '#fffdf8'
    } : {
      pointBg: '#0f766e',
      pointBorder: '#fffdf8',
      lineColor: 'rgba(15, 118, 110, 0.76)',
      dashedLine: 'rgba(15, 118, 110, 0.42)',
      nowLine: 'rgba(75, 61, 46, 0.38)',
      intervalText: '#115e59',
      barBg: 'rgba(15, 118, 110, 0.74)',
      barBorder: '#115e59',
      tick: '#4b3d2e',
      grid: 'rgba(87, 65, 42, 0.16)',
      tooltipBg: '#231b12',
      tooltipText: '#fffdf8'
    },
    emerald: isMeal ? {
      pointBg: '#fb923c',
      drinkPointBg: '#38bdf8',
      pointBorder: '#091110',
      lineColor: 'rgba(251, 146, 60, 0.75)',
      dashedLine: 'rgba(251, 146, 60, 0.40)',
      nowLine: 'rgba(150, 181, 172, 0.35)',
      intervalText: '#fed7aa',
      barBg: 'rgba(251, 146, 60, 0.72)',
      barBorder: '#fb923c',
      tick: '#96b5ac',
      grid: 'rgba(52, 211, 153, 0.16)',
      tooltipBg: '#091110',
      tooltipText: '#ecf7f3'
    } : {
      pointBg: '#34d399',
      pointBorder: '#091110',
      lineColor: 'rgba(52, 211, 153, 0.75)',
      dashedLine: 'rgba(52, 211, 153, 0.40)',
      nowLine: 'rgba(150, 181, 172, 0.35)',
      intervalText: '#a7f3d0',
      barBg: 'rgba(52, 211, 153, 0.75)',
      barBorder: '#6ee7b7',
      tick: '#96b5ac',
      grid: 'rgba(52, 211, 153, 0.16)',
      tooltipBg: '#091110',
      tooltipText: '#ecf7f3'
    },
    sage: isMeal ? {
      pointBg: '#ea580c',
      drinkPointBg: '#0284c7',
      pointBorder: '#fcfefd',
      lineColor: 'rgba(234, 88, 12, 0.76)',
      dashedLine: 'rgba(234, 88, 12, 0.42)',
      nowLine: 'rgba(45, 76, 69, 0.38)',
      intervalText: '#9a3412',
      barBg: 'rgba(234, 88, 12, 0.74)',
      barBorder: '#c2410c',
      tick: '#2d4c45',
      grid: 'rgba(15, 76, 68, 0.16)',
      tooltipBg: '#0f241f',
      tooltipText: '#fcfefd'
    } : {
      pointBg: '#0f766e',
      pointBorder: '#fcfefd',
      lineColor: 'rgba(15, 118, 110, 0.78)',
      dashedLine: 'rgba(15, 118, 110, 0.42)',
      nowLine: 'rgba(45, 76, 69, 0.38)',
      intervalText: '#115e59',
      barBg: 'rgba(15, 118, 110, 0.78)',
      barBorder: '#115e59',
      tick: '#2d4c45',
      grid: 'rgba(15, 76, 68, 0.16)',
      tooltipBg: '#0f241f',
      tooltipText: '#fcfefd'
    },
    dark: isMeal ? {
      pointBg: '#fb923c',
      drinkPointBg: '#38bdf8',
      pointBorder: '#0b1021',
      lineColor: 'rgba(251, 146, 60, 0.78)',
      dashedLine: 'rgba(251, 146, 60, 0.42)',
      nowLine: 'rgba(148, 163, 184, 0.38)',
      intervalText: '#fed7aa',
      barBg: 'rgba(251, 146, 60, 0.74)',
      barBorder: '#fb923c',
      tick: '#9aa7bc',
      grid: 'rgba(148, 163, 184, 0.18)',
      tooltipBg: '#0b0e14',
      tooltipText: '#eef2f7'
    } : {
      pointBg: '#34d399',
      pointBorder: '#0b1021',
      lineColor: 'rgba(52, 211, 153, 0.78)',
      dashedLine: 'rgba(52, 211, 153, 0.42)',
      nowLine: 'rgba(148, 163, 184, 0.38)',
      intervalText: '#a7f3d0',
      barBg: 'rgba(110, 168, 254, 0.74)',
      barBorder: '#93c5fd',
      tick: '#9aa7bc',
      grid: 'rgba(148, 163, 184, 0.18)',
      tooltipBg: '#0b0e14',
      tooltipText: '#eef2f7'
    }
  };
  const withDessert = (pal) => {
    if (!isMeal || !pal) return pal;
    return Object.assign({}, pal, {
      dessertPointBg: pal.dessertPointBg || '#ec4899',
      dessertRangeBg: pal.dessertRangeBg || 'rgba(236, 72, 153, 0.26)'
    });
  };
  const withAllExtras = (pal) => {
    const base = withDessert(pal);
    if (chartMode !== 'all' || !base) return base;
    return Object.assign({}, base, {
      supplePointBg: base.supplePointBg || (isLight ? '#0f766e' : '#34d399'),
      lineColor: isLight ? 'rgba(8, 145, 178, 0.72)' : 'rgba(34, 211, 238, 0.72)',
      dashedLine: isLight ? 'rgba(8, 145, 178, 0.40)' : 'rgba(34, 211, 238, 0.40)',
      intervalText: isLight ? '#0e7490' : '#a5f3fc'
    });
  };
  if (palettes[theme]) return withAllExtras(palettes[theme]);
  if (isLight) {
    return withAllExtras(isMeal ? {
      pointBg: '#ea580c',
      drinkPointBg: '#0284c7',
      pointBorder: '#ffffff',
      lineColor: 'rgba(234, 88, 12, 0.76)',
      dashedLine: 'rgba(234, 88, 12, 0.42)',
      nowLine: 'rgba(15, 23, 42, 0.35)',
      intervalText: '#9a3412',
      barBg: 'rgba(234, 88, 12, 0.74)',
      barBorder: '#c2410c',
      tick: cssMuted || '#334155',
      grid: 'rgba(15, 23, 42, 0.12)',
      tooltipBg: cssText || '#0f172a',
      tooltipText: '#ffffff'
    } : {
      pointBg: cssAccent || '#1d4ed8',
      pointBorder: '#ffffff',
      lineColor: cssAccent || 'rgba(29, 78, 216, 0.76)',
      dashedLine: cssAccentBorderFallback(cssAccentStrong || '#1e40af'),
      nowLine: 'rgba(15, 23, 42, 0.35)',
      intervalText: cssAccentStrong || '#1e3a8a',
      barBg: cssAccent || '#1d4ed8',
      barBorder: cssAccentStrong || '#1e3a8a',
      tick: cssMuted || '#334155',
      grid: 'rgba(15, 23, 42, 0.12)',
      tooltipBg: cssText || '#0f172a',
      tooltipText: '#ffffff'
    });
  }
  return withAllExtras(isMeal ? {
    pointBg: '#fb923c',
    drinkPointBg: '#38bdf8',
    pointBorder: cssBg || '#0b0e14',
    lineColor: 'rgba(251, 146, 60, 0.78)',
    dashedLine: 'rgba(251, 146, 60, 0.42)',
    nowLine: 'rgba(148, 163, 184, 0.38)',
    intervalText: '#fed7aa',
    barBg: 'rgba(251, 146, 60, 0.74)',
    barBorder: '#fb923c',
    tick: cssMuted || '#9aa7bc',
    grid: 'rgba(148, 163, 184, 0.18)',
    tooltipBg: cssBg || '#0b0e14',
    tooltipText: cssText || '#eef2f7'
  } : {
    pointBg: cssAccent || '#34d399',
    pointBorder: cssBg || '#0b0e14',
    lineColor: cssAccent || 'rgba(52, 211, 153, 0.78)',
    dashedLine: cssAccentStrong || 'rgba(52, 211, 153, 0.42)',
    nowLine: 'rgba(148, 163, 184, 0.38)',
    intervalText: cssAccentStrong || '#a7f3d0',
    barBg: cssAccent || 'rgba(110, 168, 254, 0.74)',
    barBorder: cssAccentStrong || '#93c5fd',
    tick: cssMuted || '#9aa7bc',
    grid: 'rgba(148, 163, 184, 0.18)',
    tooltipBg: cssBg || '#0b0e14',
    tooltipText: cssText || '#eef2f7'
  });
}
function cssAccentBorderFallback(color) {
  return color || 'rgba(29, 78, 216, 0.42)';
}

function renderSuppleChart() {
  const canvas = document.getElementById('suppleIntakeChart');
  if (!canvas) return;
  if (typeof Chart === 'undefined') {
    if (typeof window.__ensureExternalScript === 'function') {
      window.__ensureExternalScript('https://cdn.jsdelivr.net/npm/chart.js', () => typeof Chart !== 'undefined')
        .then((ok) => { if (ok) renderSuppleChart(); });
    }
    return;
  }
  const days = Math.max(1, parseInt(suppleChartPeriod, 10) || 7);
  const ctx = canvas.getContext('2d');
  const palette = getSuppleChartPalette('all');
  const chartData = buildSuppleIntervalChartData(days);
  const vis = chartData.visibility || getSuppleChartVisibility();
  updateSuppleChartSubtitle();

  if (suppleChartInstance) {
    suppleChartInstance.destroy();
  }
  if (typeof Chart.getChart === 'function') {
    const existing = Chart.getChart(canvas);
    if (existing && existing !== suppleChartInstance) existing.destroy();
  }

  const rowGroups = new Map();
  chartData.points.forEach((p) => {
    if (!rowGroups.has(p.y)) rowGroups.set(p.y, []);
    rowGroups.get(p.y).push(p);
  });
  rowGroups.forEach((arr) => arr.sort((a, b) => a.x - b.x));

  const intervalLinesPlugin = {
    id: 'suppleIntervalLines',
    beforeDatasetsDraw(chart) {
      const xScale = chart.scales && chart.scales.x;
      const yScale = chart.scales && chart.scales.y;
      const area = chart.chartArea;
      if (!xScale || !yScale || !area) return;
      const c = chart.ctx;
      c.save();
      c.beginPath();
      c.rect(area.left - 2, area.top - 2, area.right - area.left + 4, area.bottom - area.top + 4);
      c.clip();

      // 現在時刻の垂直ガイドライン
      const nowX = xScale.getPixelForValue(chartData.nowHour);
      if (Number.isFinite(nowX)) {
        c.save();
        c.strokeStyle = palette.nowLine;
        c.lineWidth = 1;
        c.setLineDash([3, 3]);
        c.beginPath();
        c.moveTo(nowX, area.top);
        c.lineTo(nowX, area.bottom);
        c.stroke();
        c.setLineDash([]);
        c.fillStyle = palette.tick;
        c.font = '700 9px sans-serif';
        c.textAlign = chartData.nowHour > 22 ? 'right' : 'center';
        c.textBaseline = 'top';
        c.fillText('今', nowX, area.top + 2);
        c.restore();
      }

      // 前回の食事〜終了の時間帯バー（ちびちび補給など）
      if (Array.isArray(chartData.rangeBands) && chartData.rangeBands.length) {
        const bandH = days === 1 ? 10 : (days <= 7 ? 8 : 5);
        chartData.rangeBands.forEach((band) => {
          if (!band || band.y == null) return;
          const yPx = yScale.getPixelForValue(band.y);
          const x1 = xScale.getPixelForValue(Math.max(0, Math.min(24, band.x1)));
          const x2 = xScale.getPixelForValue(Math.max(0, Math.min(24, band.x2)));
          if (!Number.isFinite(yPx) || !Number.isFinite(x1) || !Number.isFinite(x2)) return;
          const left = Math.min(x1, x2);
          const width = Math.max(2, Math.abs(x2 - x1));
          c.save();
          c.fillStyle = band.kind === 'drink'
            ? (palette.drinkRangeBg || 'rgba(56, 189, 248, 0.28)')
            : (band.kind === 'dessert'
              ? (palette.dessertRangeBg || 'rgba(236, 72, 153, 0.26)')
              : (palette.foodRangeBg || 'rgba(251, 146, 60, 0.22)'));
          c.strokeStyle = band.kind === 'drink'
            ? (palette.drinkPointBg || 'rgba(56, 189, 248, 0.7)')
            : (band.kind === 'dessert'
              ? (palette.dessertPointBg || 'rgba(236, 72, 153, 0.75)')
              : (palette.pointBg || 'rgba(251, 146, 60, 0.7)'));
          c.lineWidth = 1;
          const top = yPx - bandH / 2;
          const r = Math.min(4, bandH / 2, width / 2);
          c.beginPath();
          if (typeof c.roundRect === 'function') {
            c.roundRect(left, top, width, bandH, r);
          } else {
            c.rect(left, top, width, bandH);
          }
          c.fill();
          c.stroke();
          c.restore();
        });
      }

      rowGroups.forEach((rowPts, yIdx) => {
        const yPx = yScale.getPixelForValue(yIdx);
        if (!Number.isFinite(yPx) || !rowPts.length) return;

        // 前日からの継続線（0時〜初回摂取 ＋ 前日行の最終摂取〜24時）
        const first = rowPts[0];
        const prevCalDay = shiftSuppleDateStr(chartData.dateKeys[yIdx], -1);
        if (prevCalDay && first.ev.prevDate === prevCalDay) {
          const zeroX = xScale.getPixelForValue(0);
          const firstX = xScale.getPixelForValue(first.x);
          c.save();
          c.strokeStyle = palette.dashedLine;
          c.lineWidth = 1.5;
          c.setLineDash([2, 4]);
          c.beginPath();
          c.moveTo(zeroX, yPx);
          c.lineTo(firstX, yPx);
          c.stroke();
          c.restore();

          if (yIdx > 0 && rowGroups.has(yIdx - 1)) {
            const prevRowPts = rowGroups.get(yIdx - 1);
            const prevLast = prevRowPts[prevRowPts.length - 1];
            const prevYPx = yScale.getPixelForValue(yIdx - 1);
            if (prevLast && Number.isFinite(prevYPx)) {
              const prevLastX = xScale.getPixelForValue(prevLast.x);
              const endDayX = xScale.getPixelForValue(24);
              c.save();
              c.strokeStyle = palette.dashedLine;
              c.lineWidth = 1.5;
              c.setLineDash([2, 4]);
              c.beginPath();
              c.moveTo(prevLastX, prevYPx);
              c.lineTo(endDayX, prevYPx);
              c.stroke();
              c.restore();
            }
          }
        }

        // 同日の連続摂取同士を実線で結ぶ
        for (let i = 1; i < rowPts.length; i++) {
          const x1 = xScale.getPixelForValue(rowPts[i - 1].x);
          const x2 = xScale.getPixelForValue(rowPts[i].x);
          c.save();
          c.strokeStyle = palette.lineColor;
          c.lineWidth = days <= 7 ? 2.5 : 1.8;
          c.beginPath();
          c.moveTo(x1, yPx);
          c.lineTo(x2, yPx);
          c.stroke();
          c.restore();
        }

        // 今日の最終摂取から現在時刻までの経過線
        if (yIdx === chartData.todayIdx && chartData.latestTodayEv && chartData.nowHour > chartData.latestTodayEv.hourFloat) {
          const lastX = xScale.getPixelForValue(chartData.latestTodayEv.hourFloat);
          c.save();
          c.strokeStyle = palette.dashedLine;
          c.lineWidth = 2;
          c.setLineDash([4, 4]);
          c.beginPath();
          c.moveTo(lastX, yPx);
          c.lineTo(nowX, yPx);
          c.stroke();
          c.restore();
        }
      });

      // 今日まだ記録がない場合でも、前日最終摂取からの経過線を前日末尾〜24時 & 今日0時〜今 で描画
      if (chartData.hasTodayElapsedFromPrevDay && chartData.todayIdx >= 0 && Number.isFinite(nowX)) {
        const zeroX = xScale.getPixelForValue(0);
        const todayYPx = yScale.getPixelForValue(chartData.todayIdx);
        if (Number.isFinite(todayYPx)) {
          c.save();
          c.strokeStyle = palette.dashedLine;
          c.lineWidth = 2;
          c.setLineDash([4, 4]);
          c.beginPath();
          c.moveTo(zeroX, todayYPx);
          c.lineTo(nowX, todayYPx);
          c.stroke();
          c.restore();
        }
        const yestIdx = chartData.dateIndexMap.get(chartData.yesterdayStr);
        if (yestIdx != null && chartData.latestEv) {
          const yestYPx = yScale.getPixelForValue(yestIdx);
          const yestLastX = xScale.getPixelForValue(chartData.latestEv.hourFloat);
          const endDayX = xScale.getPixelForValue(24);
          if (Number.isFinite(yestYPx) && Number.isFinite(yestLastX)) {
            c.save();
            c.strokeStyle = palette.dashedLine;
            c.lineWidth = 2;
            c.setLineDash([4, 4]);
            c.beginPath();
            c.moveTo(yestLastX, yestYPx);
            c.lineTo(endDayX, yestYPx);
            c.stroke();
            c.restore();
          }
        }
      }
      c.restore();
    },
    afterDatasetsDraw(chart) {
      const xScale = chart.scales && chart.scales.x;
      const yScale = chart.scales && chart.scales.y;
      const area = chart.chartArea;
      if (!xScale || !yScale || !area) return;
      const c = chart.ctx;

      const hasAnySelected = !!(vis.food || vis.drink || vis.dessert || vis.supple);
      if (!chartData.points.length && !(chartData.drinkPoints && chartData.drinkPoints.length) && !(chartData.dessertPoints && chartData.dessertPoints.length) && !(chartData.supplePoints && chartData.supplePoints.length) && !chartData.hasTodayElapsedFromPrevDay) {
        c.save();
        c.fillStyle = palette.tick;
        c.font = '700 11px sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(
          hasAnySelected ? 'この期間の表示対象の記録がありません' : '表示する項目を選択してください',
          (area.left + area.right) / 2,
          (area.top + area.bottom) / 2
        );
        c.restore();
        return;
      }

      if (days > 7) return;
      c.save();
      c.font = '700 9.5px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'bottom';

      rowGroups.forEach((rowPts, yIdx) => {
        const yPx = yScale.getPixelForValue(yIdx);
        if (!Number.isFinite(yPx) || !rowPts.length) return;

        const first = rowPts[0];
        const prevCalDay = shiftSuppleDateStr(chartData.dateKeys[yIdx], -1);
        if (prevCalDay && first.ev.prevDate === prevCalDay && first.ev.prevDiffMin != null) {
          const zeroX = xScale.getPixelForValue(0);
          const firstX = xScale.getPixelForValue(first.x);
          if (firstX - zeroX >= 32) {
            const lbl = formatIntervalDurationShort(first.ev.prevDiffMin);
            if (lbl) {
              c.fillStyle = palette.tick;
              c.fillText(lbl, (zeroX + firstX) / 2, yPx - 8);
            }
          }
        }

        for (let i = 1; i < rowPts.length; i++) {
          const x1 = xScale.getPixelForValue(rowPts[i - 1].x);
          const x2 = xScale.getPixelForValue(rowPts[i].x);
          if (x2 - x1 < 34) continue;
          const diffMin = Math.max(0, Math.round((rowPts[i].ev.ms - rowPts[i - 1].ev.ms) / 60000));
          const lbl = formatIntervalDurationShort(diffMin);
          if (!lbl) continue;
          c.fillStyle = palette.intervalText;
          c.fillText(lbl, (x1 + x2) / 2, yPx - 8);
        }

        if (yIdx === chartData.todayIdx && chartData.latestTodayEv && chartData.nowHour > chartData.latestTodayEv.hourFloat) {
          const lastX = xScale.getPixelForValue(chartData.latestTodayEv.hourFloat);
          const nowX = xScale.getPixelForValue(chartData.nowHour);
          if (nowX - lastX >= 36 && chartData.stats.elapsedSinceLastMin != null) {
            const lbl = formatIntervalDurationShort(chartData.stats.elapsedSinceLastMin);
            if (lbl) {
              c.fillStyle = palette.tick;
              c.fillText(lbl, (lastX + nowX) / 2, yPx - 8);
            }
          }
        }
      });

      if (chartData.hasTodayElapsedFromPrevDay && chartData.stats.elapsedSinceLastMin != null && chartData.todayIdx >= 0) {
        const todayYPx = yScale.getPixelForValue(chartData.todayIdx);
        const zeroX = xScale.getPixelForValue(0);
        const nowX = xScale.getPixelForValue(chartData.nowHour);
        const lbl = formatIntervalDurationShort(chartData.stats.elapsedSinceLastMin);
        if (lbl && Number.isFinite(todayYPx) && Number.isFinite(zeroX) && Number.isFinite(nowX)) {
          const labelX = (nowX - zeroX >= 30) ? ((zeroX + nowX) / 2) : (zeroX + 18);
          c.fillStyle = palette.tick;
          c.fillText(lbl, labelX, todayYPx - 8);
        }
      }
      c.restore();
    }
  };

  const pointRadiusMain = days === 1 ? 6.5 : (days <= 7 ? 5 : 3.5);
  const pointRadiusSub = days === 1 ? 6 : (days <= 7 ? 4.8 : 3.4);
  const datasets = [
    {
      label: '食事',
      data: chartData.foodPoints || [],
      backgroundColor: palette.pointBg,
      borderColor: palette.pointBorder,
      borderWidth: 2,
      pointRadius: pointRadiusMain,
      pointHoverRadius: 7,
      pointHitRadius: 14,
      order: 1,
      clip: false
    },
    {
      label: '飲料',
      data: chartData.drinkPoints || [],
      backgroundColor: palette.drinkPointBg,
      borderColor: palette.pointBorder,
      borderWidth: 2,
      pointRadius: pointRadiusSub,
      pointHoverRadius: 7,
      pointHitRadius: 12,
      order: 2,
      clip: false
    },
    {
      label: 'デザート',
      data: chartData.dessertPoints || [],
      backgroundColor: palette.dessertPointBg || '#ec4899',
      borderColor: palette.pointBorder,
      borderWidth: 2,
      pointRadius: pointRadiusSub,
      pointHoverRadius: 7,
      pointHitRadius: 12,
      order: 3,
      clip: false
    },
    {
      label: 'サプリ',
      data: chartData.supplePoints || [],
      backgroundColor: palette.supplePointBg || '#34d399',
      borderColor: palette.pointBorder,
      borderWidth: 2,
      pointRadius: pointRadiusMain,
      pointHoverRadius: 7,
      pointHitRadius: 14,
      order: 4,
      clip: false
    }
  ];

  suppleChartInstance = new Chart(ctx, {
    type: 'scatter',
    data: {
      datasets
    },
    plugins: [intervalLinesPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: { top: 10, right: 8, left: 2, bottom: 0 }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: palette.tooltipBg,
          titleColor: palette.tooltipText,
          bodyColor: palette.tooltipText,
          titleFont: { size: 11, weight: 'bold' },
          bodyFont: { size: 11 },
          padding: 9,
          cornerRadius: 10,
          displayColors: false,
          callbacks: {
            title: (items) => {
              const raw = items && items[0] && items[0].raw;
              if (!raw || !raw.ev) return '';
              const ev = raw.ev;
              const dayLbl = chartData.dateLabels[raw.y] || ev.date;
              const timeLbl = ev.timeStart
                ? formatMealTimeRangeLabel({ date: ev.date, time: ev.time, timeStart: ev.timeStart, dateStart: ev.dateStart })
                : ev.time;
              return dayLbl + ' ' + timeLbl + '（' + ev.label + '）';
            },
            label: (c) => {
              const ev = c.raw && c.raw.ev;
              if (!ev) return [];
              const lines = [];
              const showAsSupple = ev.isSupple || c.datasetIndex === 3;
              if (!showAsSupple) {
                const showAsDrink = (c.datasetIndex === 1) || (!ev.hasFood && !ev.hasDessert && ev.hasDrink);
                const showAsDessert = (c.datasetIndex === 2) || (!ev.hasFood && !ev.hasDrink && ev.hasDessert);
                if (showAsDessert) {
                  if (ev.dessertDetail) {
                    lines.push('🍰 ' + (ev.dessertDetail.length > 34 ? ev.dessertDetail.slice(0, 34) + '…' : ev.dessertDetail));
                  }
                  if (ev.timeStart) {
                    lines.push('時間帯: ' + formatMealTimeRangeLabel({ date: ev.date, time: ev.time, timeStart: ev.timeStart, dateStart: ev.dateStart }));
                  }
                  if (ev.dessertPrevDiffMin != null) {
                    const prevPrefix = ev.dessertPrevDate === ev.date ? '' : (ev.dessertPrevDate.slice(5).replace('-', '/') + ' ');
                    lines.push('前回デザートから: ' + formatIntervalDurationJa(ev.dessertPrevDiffMin) + '（' + prevPrefix + ev.dessertPrevTime + ' → ' + ev.time + '）');
                  } else {
                    lines.push('前回デザートから: 初回記録');
                  }
                  if (ev.dessertNextDiffMin != null) {
                    lines.push('次回デザートまで: ' + formatIntervalDurationJa(ev.dessertNextDiffMin));
                  }
                } else if (!showAsDrink) {
                  if (ev.foodDetail) {
                    lines.push('🍽️ ' + (ev.foodDetail.length > 34 ? ev.foodDetail.slice(0, 34) + '…' : ev.foodDetail));
                  }
                  if (ev.drinkDetail) {
                    lines.push('🥤 ' + (ev.drinkDetail.length > 34 ? ev.drinkDetail.slice(0, 34) + '…' : ev.drinkDetail));
                  }
                  if (ev.dessertDetail) {
                    lines.push('🍰 ' + (ev.dessertDetail.length > 34 ? ev.dessertDetail.slice(0, 34) + '…' : ev.dessertDetail));
                  }
                  if (ev.timeStart) {
                    lines.push('時間帯: ' + formatMealTimeRangeLabel({ date: ev.date, time: ev.time, timeStart: ev.timeStart, dateStart: ev.dateStart }));
                  }
                  if (ev.prevDiffMin != null) {
                    const prevPrefix = ev.prevDate === ev.date ? '' : (ev.prevDate.slice(5).replace('-', '/') + ' ');
                    lines.push('前回から: ' + formatIntervalDurationJa(ev.prevDiffMin) + '（' + prevPrefix + ev.prevTime + ' → ' + ev.time + '）');
                  } else {
                    lines.push('前回から: 初回記録');
                  }
                  if (ev.prev2DiffMin != null && ev.prev2Time) {
                    const prev2Prefix = ev.prev2Date === ev.prevDate ? '' : (ev.prev2Date.slice(5).replace('-', '/') + ' ');
                    lines.push('その前から: ' + formatIntervalDurationJa(ev.prev2DiffMin) + '（' + prev2Prefix + ev.prev2Time + ' → ' + ev.prevTime + '）');
                  }
                  if (ev.nextDiffMin != null) {
                    lines.push('次回まで: ' + formatIntervalDurationJa(ev.nextDiffMin));
                  }
                } else {
                  if (ev.drinkDetail) {
                    lines.push('🥤 ' + (ev.drinkDetail.length > 34 ? ev.drinkDetail.slice(0, 34) + '…' : ev.drinkDetail));
                  }
                  if (ev.timeStart) {
                    lines.push('時間帯: ' + formatMealTimeRangeLabel({ date: ev.date, time: ev.time, timeStart: ev.timeStart, dateStart: ev.dateStart }));
                  }
                  if (ev.drinkPrevDiffMin != null) {
                    const prevPrefix = ev.drinkPrevDate === ev.date ? '' : (ev.drinkPrevDate.slice(5).replace('-', '/') + ' ');
                    lines.push('前回飲料から: ' + formatIntervalDurationJa(ev.drinkPrevDiffMin) + '（' + prevPrefix + ev.drinkPrevTime + ' → ' + ev.time + '）');
                  } else {
                    lines.push('前回飲料から: 初回記録');
                  }
                  if (ev.drinkNextDiffMin != null) {
                    lines.push('次回飲料まで: ' + formatIntervalDurationJa(ev.drinkNextDiffMin));
                  }
                }
                return lines;
              }
              if (ev.detail) {
                lines.push(ev.detail.length > 34 ? ev.detail.slice(0, 34) + '…' : ev.detail);
              }
              if (ev.prevDiffMin != null) {
                const prevPrefix = ev.prevDate === ev.date ? '' : (ev.prevDate.slice(5).replace('-', '/') + ' ');
                lines.push('前回から: ' + formatIntervalDurationJa(ev.prevDiffMin) + '（' + prevPrefix + ev.prevTime + ' → ' + ev.time + '）');
              } else {
                lines.push('前回から: 初回記録');
              }
              if (ev.prev2DiffMin != null && ev.prev2Time) {
                const prev2Prefix = ev.prev2Date === ev.prevDate ? '' : (ev.prev2Date.slice(5).replace('-', '/') + ' ');
                lines.push('その前から: ' + formatIntervalDurationJa(ev.prev2DiffMin) + '（' + prev2Prefix + ev.prev2Time + ' → ' + ev.prevTime + '）');
              }
              if (ev.nextDiffMin != null) {
                lines.push('次回まで: ' + formatIntervalDurationJa(ev.nextDiffMin));
              }
              return lines;
            }
          }
        }
      },
      scales: {
        x: {
          type: 'linear',
          min: 0,
          max: 24,
          grid: { color: palette.grid, borderDash: [3, 3] },
          ticks: {
            stepSize: 3,
            font: { size: 9, weight: '600' },
            color: palette.tick,
            maxRotation: 0,
            callback: (v) => v + '時'
          }
        },
        y: {
          type: 'linear',
          min: -0.5,
          max: Math.max(0.5, chartData.dateKeys.length - 0.5),
          grid: { color: palette.grid },
          ticks: {
            stepSize: 1,
            autoSkip: days > 10,
            maxTicksLimit: days > 10 ? 7 : undefined,
            font: { size: 9, weight: '700' },
            color: palette.tick,
            callback: (v) => (Number.isInteger(v) && chartData.dateLabels[v]) ? chartData.dateLabels[v] : ''
          }
        }
      }
    }
  });
}

function adjustSuppleStock(suppleId, delta) {
  const m = suppleMasters.find((item) => item.id === suppleId);
  if (!m || typeof m.stock !== 'number' || !Number.isFinite(m.stock)) return false;
  m.stock = Math.max(0, Math.round((m.stock + delta) * 100) / 100);
  m.updatedAt = new Date().toISOString();
  return true;
}

function getSuppleLowStockAlerts() {
  const alerts = [];
  suppleMasters.forEach((m) => {
    if (typeof m.stock !== 'number' || !Number.isFinite(m.stock)) return;
    const daily = typeof m.dailyDose === 'number' && m.dailyDose > 0 ? m.dailyDose : 0;
    const daysLeft = daily > 0 ? Math.floor(m.stock / daily) : null;
    if (m.stock <= 0 || (daysLeft !== null ? daysLeft <= 7 : m.stock <= 5)) {
      alerts.push({ master: m, stock: m.stock, daysLeft });
    }
  });
  return alerts;
}

function renderSuppleLowStockBanner() {
  const banner = document.getElementById('supple-low-stock-banner');
  const list = document.getElementById('supple-low-stock-list');
  if (!banner || !list) return;
  const alerts = getSuppleLowStockAlerts();
  if (!alerts.length) {
    banner.classList.add('hidden');
    list.innerHTML = '';
    return;
  }
  banner.classList.remove('hidden');
  list.innerHTML = alerts.map((a) => {
    const detail = a.stock <= 0
      ? '在庫切れ（残 0）'
      : (a.daysLeft != null ? `残り約 ${a.daysLeft} 日分（残 ${a.stock}）` : `残 ${a.stock}`);
    return `<div class="flex items-center justify-between gap-2">
      <span class="truncate">• ${escapeHtml(a.master.name)}: ${escapeHtml(detail)}</span>
      <button type="button" onclick="openSuppleMasterModal('${escapeHtml(a.master.id)}')"
        class="shrink-0 text-[10px] font-extrabold text-amber-200 underline">編集/補充</button>
    </div>`;
  }).join('');
}

function getSuppleStockValue(m) {
  return (m && typeof m.stock === 'number' && Number.isFinite(m.stock)) ? m.stock : null;
}

function formatSuppleStockLabel(stock) {
  return (typeof stock === 'number' && Number.isFinite(stock)) ? String(stock) : '未設定';
}

function calcSuppleStockAfterAdjust(current, mode, amount) {
  const cur = (typeof current === 'number' && Number.isFinite(current)) ? current : 0;
  const amt = Math.max(0, Number(amount) || 0);
  let next = cur;
  if (mode === 'add') next = cur + amt;
  else if (mode === 'use') next = cur - amt;
  else if (mode === 'count') next = amt;
  return Math.max(0, Math.round(next * 100) / 100);
}

function closeSuppleStockAdjustModal() {
  hideSuppleSheetModal('modal-supple-stock-adjust');
}

function setSuppleStockAdjustAmount(value, ev) {
  if (ev) ev.stopPropagation();
  const amountEl = document.getElementById('supple-stock-adjust-amount');
  if (!amountEl) return;
  amountEl.value = String(Math.max(0, Number(value) || 0));
  updateSuppleStockAdjustPreview();
}

function updateSuppleStockAdjustPreview() {
  const idEl = document.getElementById('supple-stock-adjust-id');
  const amountEl = document.getElementById('supple-stock-adjust-amount');
  const previewEl = document.getElementById('supple-stock-adjust-preview');
  if (!previewEl) return;
  const m = idEl ? suppleMasters.find((item) => item.id === idEl.value) : null;
  const amount = amountEl ? Number(amountEl.value) : 0;
  if (!m) {
    previewEl.textContent = '—';
    return;
  }
  previewEl.textContent = String(calcSuppleStockAfterAdjust(getSuppleStockValue(m), suppleStockAdjustMode, amount));
}

function setSuppleStockAdjustMode(mode) {
  const next = (mode === 'use' || mode === 'count') ? mode : 'add';
  suppleStockAdjustMode = next;
  const modes = [
    { id: 'add', el: 'supple-stock-mode-add', on: 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/25', off: 'text-slate-400 hover:text-emerald-200' },
    { id: 'use', el: 'supple-stock-mode-use', on: 'bg-rose-600 text-white shadow-sm shadow-rose-500/25', off: 'text-slate-400 hover:text-rose-200' },
    { id: 'count', el: 'supple-stock-mode-count', on: 'bg-cyan-600 text-white shadow-sm shadow-cyan-500/25', off: 'text-slate-400 hover:text-cyan-200' }
  ];
  modes.forEach((item) => {
    const btn = document.getElementById(item.el);
    if (!btn) return;
    btn.className = 'px-2 py-2 rounded-xl text-[11px] font-extrabold transition '
      + (item.id === next ? item.on : item.off);
  });
  const hint = document.getElementById('supple-stock-adjust-hint');
  const label = document.getElementById('supple-stock-adjust-amount-label');
  const submitBtn = document.getElementById('supple-btn-submit-stock-adjust');
  if (next === 'add') {
    if (hint) hint.textContent = '買い足した分などを残数に足します（摂取記録は付きません）';
    if (label) label.textContent = '補充する数量';
    if (submitBtn) submitBtn.textContent = '＋ 補充する';
  } else if (next === 'use') {
    if (hint) hint.textContent = 'こぼした・捨てたなど、摂取以外で減った分を引きます';
    if (label) label.textContent = '使う（減らす）数量';
    if (submitBtn) submitBtn.textContent = '− 使う';
  } else {
    if (hint) hint.textContent = '実際に数えた個数で残数を上書きします';
    if (label) label.textContent = '数えた個数（残数にする）';
    if (submitBtn) submitBtn.textContent = '＝ 数える';
  }
  const presets = document.getElementById('supple-stock-adjust-presets');
  if (presets) {
    const values = next === 'count' ? [0, 10, 30, 60, 90, 120] : [1, 5, 10, 30, 60, 90];
    presets.innerHTML = values.map((n) => (
      '<button type="button" onclick="setSuppleStockAdjustAmount(' + n + ', event)"'
      + ' class="px-2.5 py-1 rounded-lg bg-slate-800/90 border border-slate-600/50 text-slate-200 text-[10px] font-extrabold hover:bg-slate-700 active:scale-95">'
      + (next === 'add' ? '+' : (next === 'use' ? '−' : '')) + n
      + '</button>'
    )).join('');
  }
  updateSuppleStockAdjustPreview();
}

function openSuppleStockAdjustModal(suppleId, ev) {
  if (ev) ev.stopPropagation();
  const m = suppleMasters.find((item) => item.id === String(suppleId || ''));
  if (!m) return;
  const idEl = document.getElementById('supple-stock-adjust-id');
  const nameEl = document.getElementById('supple-stock-adjust-name');
  const currentEl = document.getElementById('supple-stock-adjust-current');
  const amountEl = document.getElementById('supple-stock-adjust-amount');
  if (idEl) idEl.value = m.id;
  if (nameEl) nameEl.textContent = m.name;
  if (currentEl) currentEl.textContent = formatSuppleStockLabel(getSuppleStockValue(m));
  if (amountEl) {
    amountEl.value = '30';
    amountEl.oninput = updateSuppleStockAdjustPreview;
  }
  setSuppleStockAdjustMode('add');
  showSuppleSheetModal('modal-supple-stock-adjust');
}

function submitSuppleStockAdjust() {
  const idEl = document.getElementById('supple-stock-adjust-id');
  const amountEl = document.getElementById('supple-stock-adjust-amount');
  const m = idEl ? suppleMasters.find((item) => item.id === idEl.value) : null;
  if (!m) return;
  const amount = Math.max(0, Number(amountEl && amountEl.value));
  if (!Number.isFinite(amount)) {
    alert('数量を入力してください');
    return;
  }
  if ((suppleStockAdjustMode === 'add' || suppleStockAdjustMode === 'use') && amount <= 0) {
    alert('1以上の数量を入力してください');
    return;
  }
  const before = getSuppleStockValue(m);
  const next = calcSuppleStockAfterAdjust(before, suppleStockAdjustMode, amount);
  m.stock = next;
  m.updatedAt = new Date().toISOString();
  saveSuppleMasters(suppleMasters);
  closeSuppleStockAdjustModal();
  renderSuppleAll();
  const modeLabel = suppleStockAdjustMode === 'add' ? '補充' : (suppleStockAdjustMode === 'use' ? '使う' : '数える');
  setSuppleSyncStatus('📦 「' + m.name + '」を' + modeLabel + ' → 残 ' + next, 'ok');
}

function guessSuppleTimingByHour(hour) {
  const h = Number.isFinite(hour) ? hour : new Date().getHours();
  if (h >= 5 && h < 11) return '朝';
  if (h >= 11 && h < 15) return '昼';
  if (h >= 15 && h < 23) return '夜';
  return '随時';
}

function renderSuppleMasterList() {
  const container = document.getElementById('supple-master-list-container');
  const badge = document.getElementById('supple-master-list-badge');
  if (badge) badge.textContent = suppleMasters.length + '種';
  if (!container) return;
  if (!suppleMasters.length) {
    container.innerHTML = '<div class="text-xs text-slate-500 text-center py-3">登録されたサプリはまだありません</div>';
    return;
  }
  container.innerHTML = suppleMasters.map((m) => {
    const thumb = getSupplePhotoThumbHtml(m.photo, 28);
    const cat = SUPPLE_CATEGORIES.find(c => c.name === m.category) || SUPPLE_CATEGORIES[5];
    const hasStock = typeof m.stock === 'number' && Number.isFinite(m.stock);
    const daysLeft = hasStock && m.dailyDose > 0 ? Math.floor(m.stock / m.dailyDose) : null;
    const stockBadge = hasStock
      ? `<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md border ${m.stock <= 0 || (daysLeft != null && daysLeft <= 7) ? 'bg-amber-950/60 border-amber-600/50 text-amber-200' : 'bg-slate-800/80 border-slate-700 text-cyan-200'}">残 ${m.stock}${daysLeft != null ? ` (約${daysLeft}日)` : ''}</span>`
      : '<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md border bg-slate-900 border-slate-700 text-slate-400">残 未設定</span>';
    return `
      <div class="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-black/30 border border-cyan-900/40">
        <div class="flex items-center gap-2.5 min-w-0">
          ${thumb}
          <div class="min-w-0">
            <div class="text-xs font-extrabold text-slate-100 truncate">${escapeHtml(m.name)}</div>
            <div class="flex flex-wrap items-center gap-1 mt-0.5">
              <span class="text-[9px] font-semibold px-1.5 py-0.2 rounded-md ${cat.color}">${escapeHtml(m.category)}</span>
              ${stockBadge}
              ${m.dose ? `<span class="text-[9px] text-slate-400 truncate">${escapeHtml(m.dose)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="openSuppleStockAdjustModal('${escapeHtml(m.id)}', event)"
            class="px-2 py-1 rounded-lg bg-cyan-950/60 border border-cyan-600/50 text-cyan-200 text-[10px] font-extrabold hover:bg-cyan-900/50"
            title="補充・使う・数える">在庫</button>
          <button type="button" onclick="openSuppleMasterModal('${escapeHtml(m.id)}')"
            class="w-7 h-7 rounded-lg bg-slate-800/80 text-cyan-300 hover:bg-slate-700 text-xs font-bold"
            title="編集">✎</button>
          <button type="button" onclick="deleteSuppleMasterFromPicker('${escapeHtml(m.id)}', event)"
            class="w-7 h-7 rounded-lg text-rose-400 hover:text-rose-200 hover:bg-rose-950/50 text-xs"
            title="削除">🗑</button>
        </div>
      </div>
    `;
  }).join('');
}

function normalizeSuppleRoutineItems(items) {
  const merged = new Map();
  (Array.isArray(items) ? items : []).forEach((it) => {
    if (!it || !it.suppleId) return;
    const id = String(it.suppleId);
    if (!suppleMasters.some((m) => m.id === id)) return;
    const qty = Math.max(1, Math.min(99, parseInt(it.qty, 10) || 1));
    merged.set(id, Math.min(99, (merged.get(id) || 0) + qty));
  });
  const masterOrder = new Map(suppleMasters.map((m, idx) => [m.id, idx]));
  return Array.from(merged.entries())
    .map(([suppleId, qty]) => ({ suppleId, qty }))
    .sort((a, b) => {
      const oa = masterOrder.has(a.suppleId) ? masterOrder.get(a.suppleId) : 9999;
      const ob = masterOrder.has(b.suppleId) ? masterOrder.get(b.suppleId) : 9999;
      return oa - ob || a.suppleId.localeCompare(b.suppleId);
    });
}

function isStoredSuppleRoutine(r) {
  return !!(r && r.id && Array.isArray(r.items));
}

function pruneSuppleHistorySelection() {
  const existingIds = new Set();
  (Array.isArray(suppleIntakes) ? suppleIntakes : []).forEach((it) => {
    if (it && it.id) existingIds.add(it.id);
  });
  (Array.isArray(suppleMeals) ? suppleMeals : []).forEach((meal) => {
    listSuppleMealItemSelectionKeys(meal).forEach((key) => existingIds.add(key));
  });
  Array.from(suppleHistorySelectedIds).forEach((id) => {
    if (!existingIds.has(id)) suppleHistorySelectedIds.delete(id);
  });
}

function syncSuppleHistorySelectionBar() {
  syncSuppleFabMainState();
  const bar = document.getElementById('supple-history-select-bar');
  const summary = document.getElementById('supple-history-select-summary');
  const actionBtn = document.getElementById('supple-history-select-action');
  if (!bar) return;
  const parts = getSuppleHistorySelectionParts();
  const selectionKind = parts.selectedMealItems.length ? 'meal' : (parts.selectedIntakes.length ? 'supple' : 'none');
  const count = selectionKind === 'meal' ? parts.selectedMealItems.length : parts.selectedIntakes.length;
  bar.classList.toggle('hidden', selectionKind === 'none');
  if (selectionKind === 'meal') {
    bar.className = 'sticky top-2 z-20 flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#070a14]/95 border border-amber-500/55 shadow-lg shadow-black/40 backdrop-blur-md';
  } else if (selectionKind === 'supple') {
    bar.className = 'sticky top-2 z-20 flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#070a14]/95 border border-emerald-500/55 shadow-lg shadow-black/40 backdrop-blur-md';
  } else {
    bar.className = 'hidden sticky top-2 z-20 flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#070a14]/95 border border-emerald-500/55 shadow-lg shadow-black/40 backdrop-blur-md';
  }
  if (actionBtn) {
    if (selectionKind === 'meal') {
      actionBtn.textContent = '✓ 食事記録';
      actionBtn.className = 'px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold shadow-md shadow-amber-500/25 active:scale-95 transition';
    } else {
      actionBtn.textContent = '✓ 摂取記録';
      actionBtn.className = 'px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold shadow-md shadow-emerald-500/25 active:scale-95 transition';
    }
  }
  if (!summary) return;
  if (selectionKind === 'none') {
    summary.className = 'text-[11px] font-extrabold text-emerald-200 truncate';
    summary.textContent = '0件選択中';
    return;
  }
  if (selectionKind === 'meal') {
    const uniqueFood = new Set();
    const uniqueDrink = new Set();
    const uniqueDessert = new Set();
    parts.selectedMealItems.forEach((key) => {
      const hit = resolveSuppleMealItemSelection(key);
      if (!hit) return;
      if (hit.kind === 'drink') uniqueDrink.add(mealItemNameKey(hit.text));
      else if (hit.kind === 'dessert') uniqueDessert.add(mealItemNameKey(hit.text));
      else uniqueFood.add(mealItemNameKey(hit.text));
    });
    const itemBits = [];
    if (uniqueFood.size) itemBits.push('食事' + uniqueFood.size);
    if (uniqueDrink.size) itemBits.push('飲料' + uniqueDrink.size);
    if (uniqueDessert.size) itemBits.push('デザート' + uniqueDessert.size);
    summary.className = 'text-[11px] font-extrabold text-amber-200 truncate';
    summary.textContent = '✓ ' + count + '項目選択中' + (itemBits.length ? '（' + itemBits.join('・') + '）' : '');
    return;
  }
  const uniqueSupples = new Set();
  (Array.isArray(suppleIntakes) ? suppleIntakes : []).forEach((it) => {
    if (it && suppleHistorySelectedIds.has(it.id) && it.suppleId) {
      uniqueSupples.add(it.suppleId);
    }
  });
  summary.className = 'text-[11px] font-extrabold text-emerald-200 truncate';
  summary.textContent = '✓ ' + count + '件選択中' + (uniqueSupples.size ? '（' + uniqueSupples.size + '種）' : '');
}

function toggleSuppleHistoryItemSelection(intakeId) {
  const id = String(intakeId || '');
  if (!id) return;
  if (suppleHistorySelectedIds.has(id)) {
    suppleHistorySelectedIds.delete(id);
  } else {
    clearSuppleHistorySelectionOfKind('meal');
    suppleHistorySelectedIds.add(id);
  }
  renderSuppleHistory();
}

function toggleSuppleMealItemHistorySelection(mealId, kind, index) {
  const key = makeSuppleMealItemSelectionKey(mealId, kind, index);
  if (!resolveSuppleMealItemSelection(key) && !suppleHistorySelectedIds.has(key)) return;
  if (suppleHistorySelectedIds.has(key)) {
    suppleHistorySelectedIds.delete(key);
  } else {
    clearSuppleHistorySelectionOfKind('supple');
    suppleHistorySelectedIds.add(key);
  }
  renderSuppleHistory();
}

function toggleSuppleMealHistorySelection(mealId) {
  const meal = (Array.isArray(suppleMeals) ? suppleMeals : []).find((m) => m && String(m.id) === String(mealId || ''));
  if (!meal) return;
  const keys = listSuppleMealItemSelectionKeys(meal);
  if (!keys.length) return;
  const allSelected = keys.every((key) => suppleHistorySelectedIds.has(key));
  if (allSelected) {
    keys.forEach((key) => suppleHistorySelectedIds.delete(key));
  } else {
    clearSuppleHistorySelectionOfKind('supple');
    keys.forEach((key) => suppleHistorySelectedIds.add(key));
  }
  renderSuppleHistory();
}

function toggleSuppleHistorySessionSelection(dateStr, timeLabel) {
  const d = String(dateStr || '');
  const t = String(timeLabel || '--:--');
  const matchingIds = (Array.isArray(suppleIntakes) ? suppleIntakes : [])
    .filter((it) => it && String(it.date || '') === d && (formatSuppleTimeLabel(intakeTimeOf(it)) || '--:--') === t)
    .map((it) => it.id)
    .filter(Boolean);
  if (!matchingIds.length) return;
  const allSelected = matchingIds.every((id) => suppleHistorySelectedIds.has(id));
  if (!allSelected) clearSuppleHistorySelectionOfKind('meal');
  matchingIds.forEach((id) => {
    if (allSelected) suppleHistorySelectedIds.delete(id);
    else suppleHistorySelectedIds.add(id);
  });
  renderSuppleHistory();
}

function clearSuppleHistorySelection() {
  suppleHistorySelectedIds.clear();
  renderSuppleHistory();
}

function uniqueSuppleItemsFromHistorySelection(selected) {
  // 同じサプリが複数選択されても 1 種・初期個数 1 として扱う
  const ordered = [];
  const seen = new Set();
  (Array.isArray(selected) ? selected : []).forEach((it) => {
    if (!it || !it.suppleId) return;
    const id = String(it.suppleId);
    if (seen.has(id)) return;
    if (!suppleMasters.some((m) => m.id === id)) return;
    seen.add(id);
    ordered.push({ suppleId: id, qty: 1 });
  });
  return ordered;
}

function collectSuppleItemsFromHistorySelection() {
  const selected = (Array.isArray(suppleIntakes) ? suppleIntakes : [])
    .filter((it) => it && suppleHistorySelectedIds.has(it.id));
  if (!selected.length) return null;
  const items = uniqueSuppleItemsFromHistorySelection(selected);
  if (!items.length) {
    alert('選択した履歴に含まれる登録済みサプリが見つかりませんでした');
    return null;
  }
  return {
    selected,
    items,
    timing: inferSuppleDominantTiming(selected)
  };
}

var suppleIntakeConfirmPicks = [];
var suppleIntakeConfirmTiming = '随時';
var suppleIntakeConfirmAddOpen = false;

function isSuppleIntakeConfirmModalOpen() {
  const modal = document.getElementById('modal-supple-intake-confirm');
  return !!(modal && !modal.classList.contains('hidden') && modal.style.display !== 'none');
}

function syncSuppleIntakeConfirmAddToggleUI() {
  const wrap = document.getElementById('supple-intake-confirm-add-wrap');
  const toggleBtn = document.getElementById('supple-intake-confirm-add-toggle');
  if (wrap) wrap.classList.toggle('hidden', !suppleIntakeConfirmAddOpen);
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', suppleIntakeConfirmAddOpen ? 'true' : 'false');
    toggleBtn.textContent = suppleIntakeConfirmAddOpen ? '▲ 追加リストを閉じる' : '＋ サプリを追加';
  }
}

function toggleSuppleIntakeConfirmAddPicker(forceState) {
  suppleIntakeConfirmAddOpen = typeof forceState === 'boolean' ? forceState : !suppleIntakeConfirmAddOpen;
  syncSuppleIntakeConfirmAddToggleUI();
  if (suppleIntakeConfirmAddOpen) renderSuppleIntakeConfirmAddList();
}

function renderSuppleIntakeConfirmAddList() {
  const list = document.getElementById('supple-intake-confirm-add-list');
  const countEl = document.getElementById('supple-intake-confirm-add-count');
  if (!list) return;
  const pickedIds = new Set((Array.isArray(suppleIntakeConfirmPicks) ? suppleIntakeConfirmPicks : []).map((p) => String(p.id || p.suppleId || '')));
  const available = (Array.isArray(suppleMasters) ? suppleMasters : []).filter((m) => m && m.id && !pickedIds.has(String(m.id)));
  if (countEl) {
    countEl.textContent = available.length ? ('追加できるサプリ（' + available.length + '種）') : '追加できるサプリはありません';
  }
  if (!available.length) {
    list.innerHTML = `
      <div class="py-3 px-2 text-center space-y-2">
        <p class="text-[11px] text-slate-400 font-bold">${suppleMasters.length ? '登録済みのサプリはすべて追加済みです' : '登録されたサプリがまだありません'}</p>
        <button type="button" onclick="openSuppleMasterModal()"
          class="px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-dashed border-emerald-500/60 text-emerald-300 text-[11px] font-extrabold hover:bg-emerald-900/50 transition">
          ✨ 新規登録する
        </button>
      </div>
    `;
    return;
  }
  list.innerHTML = available.map((m) => {
    const thumb = getSupplePhotoThumbHtml(m.photo, 26);
    const cat = SUPPLE_CATEGORIES.find((c) => c.name === m.category) || SUPPLE_CATEGORIES[5];
    const hasStock = typeof m.stock === 'number' && Number.isFinite(m.stock);
    return `
      <button type="button" onclick="addSuppleToIntakeConfirm('${escapeHtml(m.id)}', event)"
        class="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/80 hover:bg-cyan-950/60 border border-cyan-900/40 hover:border-cyan-500/50 text-left transition active:scale-[0.99]">
        ${thumb}
        <div class="min-w-0 flex-1">
          <div class="text-xs font-bold text-slate-100 truncate">${escapeHtml(m.name)}</div>
          <div class="flex items-center gap-1 mt-0.5">
            <span class="text-[9px] font-semibold px-1.5 py-0.2 rounded-md ${cat.color}">${escapeHtml(m.category || 'その他')}</span>
            ${hasStock ? `<span class="text-[9px] font-bold text-cyan-300/80">残${m.stock}</span>` : ''}
          </div>
        </div>
        <span class="shrink-0 px-2 py-1 rounded-lg bg-cyan-900/70 border border-cyan-600/40 text-cyan-200 text-[10px] font-extrabold">＋ 追加</span>
      </button>
    `;
  }).join('');
}

function addSuppleToIntakeConfirm(suppleId, ev) {
  if (ev) ev.stopPropagation();
  const id = String(suppleId || '');
  if (!id || !suppleMasters.some((m) => m.id === id)) return;
  if (!Array.isArray(suppleIntakeConfirmPicks)) suppleIntakeConfirmPicks = [];
  if (!suppleIntakeConfirmPicks.some((p) => String(p.id || p.suppleId || '') === id)) {
    suppleIntakeConfirmPicks.push({ id, qty: 1 });
  }
  renderSuppleIntakeConfirmList();
}

function closeSuppleIntakeConfirmModal() {
  suppleIntakeConfirmAddOpen = false;
  syncSuppleIntakeConfirmAddToggleUI();
  hideSuppleSheetModal('modal-supple-intake-confirm');
}

function renderSuppleIntakeConfirmList() {
  const list = document.getElementById('supple-intake-confirm-list');
  const submitBtn = document.getElementById('supple-btn-submit-intake-confirm');
  const subEl = document.getElementById('supple-intake-confirm-subtitle');
  if (!list) return;
  suppleIntakeConfirmPicks = sanitizeSupplePicks(
    (Array.isArray(suppleIntakeConfirmPicks) ? suppleIntakeConfirmPicks : [])
      .map((p) => ({ id: p.id || p.suppleId, qty: p.qty }))
  );
  if (!suppleIntakeConfirmPicks.length) {
    list.innerHTML = '<div class="text-xs text-slate-500 text-center py-4">記録するサプリがありません</div>';
    if (subEl) subEl.textContent = 'サプリを追加してください';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '✓ 記録する';
    }
    renderSuppleIntakeConfirmAddList();
    return;
  }
  if (subEl) subEl.textContent = suppleIntakeConfirmPicks.length + '種を記録します';
  if (submitBtn) submitBtn.disabled = false;
  list.innerHTML = suppleIntakeConfirmPicks.map((p) => {
    const m = suppleMasters.find((x) => x.id === p.id) || { name: '削除されたサプリ', photo: 'preset_capsule', category: 'その他' };
    const thumb = getSupplePhotoThumbHtml(m.photo, 28);
    const cat = SUPPLE_CATEGORIES.find((c) => c.name === m.category) || SUPPLE_CATEGORIES[5];
    return `
      <div class="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-900/90 border border-cyan-900/40">
        ${thumb}
        <div class="min-w-0 flex-1">
          <div class="text-xs font-extrabold text-slate-100 truncate">${escapeHtml(m.name)}</div>
          <span class="text-[9px] font-semibold px-1.5 py-0.2 rounded-md ${cat.color}">${escapeHtml(m.category || 'その他')}</span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="changeSuppleIntakeConfirmQty('${escapeHtml(p.id)}', -1, event)"
            class="w-7 h-7 rounded-lg bg-slate-800 border border-slate-600 text-slate-100 text-sm font-black" aria-label="個数を減らす">−</button>
          <span class="w-7 text-center text-sm font-black text-emerald-200 tabular-nums">${p.qty}</span>
          <button type="button" onclick="changeSuppleIntakeConfirmQty('${escapeHtml(p.id)}', 1, event)"
            class="w-7 h-7 rounded-lg bg-slate-800 border border-slate-600 text-slate-100 text-sm font-black" aria-label="個数を増やす">＋</button>
        </div>
        <button type="button" onclick="removeSuppleIntakeConfirmPick('${escapeHtml(p.id)}', event)"
          class="w-7 h-7 rounded-lg text-rose-400 hover:text-rose-200 hover:bg-rose-950/50 text-xs shrink-0" title="このサプリを外す">✕</button>
      </div>
    `;
  }).join('');
  if (submitBtn) {
    const total = suppleIntakeConfirmPicks.reduce((sum, p) => sum + p.qty, 0);
    submitBtn.textContent = '✓ ' + suppleIntakeConfirmPicks.length + '種（' + total + '個）を記録';
  }
  renderSuppleIntakeConfirmAddList();
}

function changeSuppleIntakeConfirmQty(suppleId, delta, ev) {
  if (ev) ev.stopPropagation();
  const pick = suppleIntakeConfirmPicks.find((p) => p.id === String(suppleId || ''));
  if (!pick) return;
  pick.qty = Math.max(1, Math.min(99, (parseInt(pick.qty, 10) || 1) + delta));
  renderSuppleIntakeConfirmList();
}

function removeSuppleIntakeConfirmPick(suppleId, ev) {
  if (ev) ev.stopPropagation();
  const id = String(suppleId || '');
  suppleIntakeConfirmPicks = suppleIntakeConfirmPicks.filter((p) => p.id !== id);
  renderSuppleIntakeConfirmList();
}

function recordSuppleIntakeFromHistorySelection() {
  const packed = collectSuppleItemsFromHistorySelection();
  if (!packed) return;
  const nowTime = getSuppleNowTimeStr();
  const today = getSuppleTodayStr(0);
  const selectedCount = packed.selected.length;
  const uniqueCount = packed.items.length;
  suppleIntakeConfirmAddOpen = false;
  syncSuppleIntakeConfirmAddToggleUI();
  suppleIntakeConfirmPicks = packed.items.map((it) => ({ id: it.suppleId, qty: 1 }));
  const whenEl = document.getElementById('supple-intake-confirm-when');
  const subEl = document.getElementById('supple-intake-confirm-subtitle');
  if (whenEl) whenEl.textContent = today.replace(/(\d{4})-(\d{2})-(\d{2})/, '$2/$3') + ' ' + nowTime;
  renderSuppleIntakeConfirmList();
  if (subEl) {
    subEl.textContent = selectedCount > uniqueCount
      ? ('選択 ' + selectedCount + '件 → 重複除外で ' + uniqueCount + '種')
      : (uniqueCount + '種を記録します');
  }
  showSuppleSheetModal('modal-supple-intake-confirm');
}

function submitSuppleIntakeConfirm() {
  const picks = sanitizeSupplePicks(suppleIntakeConfirmPicks);
  if (!picks.length) {
    alert('記録するサプリを1つ以上残してください');
    return;
  }
  const today = getSuppleTodayStr(0);
  const nowTime = getSuppleNowTimeStr();
  const now = Date.now();
  let stockUpdated = false;
  picks.forEach((p, i) => {
    const qty = Math.max(1, parseInt(p.qty, 10) || 1);
    suppleIntakes.push({
      id: 'intake_' + now + '_' + i,
      date: today,
      time: nowTime,
      suppleId: p.id,
      qty,
      timing: '',
      note: '',
      createdAt: new Date().toISOString()
    });
    if (adjustSuppleStock(p.id, -qty)) stockUpdated = true;
  });
  if (stockUpdated) saveSuppleMasters(suppleMasters, { queueCloud: false });
  saveSuppleIntakes(suppleIntakes);
  suppleHistorySelectedIds.clear();
  suppleIntakeConfirmPicks = [];
  closeSuppleIntakeConfirmModal();
  renderSuppleAll();
  setSuppleSyncStatus('✓ ' + picks.length + '種を ' + nowTime + ' に摂取記録しました', 'ok');
  scheduleSuppleNutritionAutoEval('record_added', SUPPLE_NUTRITION_REGISTER_DEBOUNCE_MS);
}

function clearSuppleHistorySelectionOfMealKind(kind) {
  const target = (kind === 'drink' || kind === 'dessert') ? kind : 'food';
  Array.from(suppleHistorySelectedIds).forEach((id) => {
    const parsed = parseSuppleMealItemSelectionKey(id);
    if (parsed && parsed.kind === target) suppleHistorySelectedIds.delete(id);
  });
}

function syncSuppleHistoryFilterControls() {
  syncSuppleContentViewControls();
}

function setSuppleHistoryView(view) {
  setSuppleContentView(view);
}

function setSuppleHistoryFilter(filter) {
  setSuppleContentView(filter === 'meal' ? 'food' : filter);
}

function toggleSuppleHistoryCategory(category) {
  setSuppleContentView(category);
}

function formatMealHistorySelectableLinesHtml(mealId, kind, lines, textClass) {
  if (!lines.length) return '';
  const id = String(mealId || '');
  const itemKind = kind === 'drink' ? 'drink' : (kind === 'dessert' ? 'dessert' : 'food');
  const selectedBorder = itemKind === 'drink'
    ? 'border-sky-400/70 bg-sky-950/35 ring-1 ring-sky-400/25'
    : (itemKind === 'dessert'
      ? 'border-pink-400/70 bg-pink-950/35 ring-1 ring-pink-400/25'
      : 'border-amber-400/70 bg-amber-950/35 ring-1 ring-amber-400/25');
  const idleBorder = itemKind === 'drink'
    ? 'border-sky-900/40 bg-black/20 hover:border-sky-500/50'
    : (itemKind === 'dessert'
      ? 'border-pink-900/40 bg-black/20 hover:border-pink-500/50'
      : 'border-amber-900/40 bg-black/20 hover:border-amber-500/50');
  return '<ul class="space-y-1">' + lines.map((line, idx) => {
    const key = makeSuppleMealItemSelectionKey(id, itemKind, idx);
    const isSelected = suppleHistorySelectedIds.has(key);
    const checkBoxClass = isSelected
      ? (itemKind === 'drink'
        ? 'bg-sky-400 border-sky-300 text-slate-950'
        : (itemKind === 'dessert' ? 'bg-pink-400 border-pink-300 text-slate-950' : 'bg-amber-400 border-amber-300 text-slate-950'))
      : 'border-slate-500 bg-black/30 text-transparent';
    return (
      '<li>'
      + '<button type="button" onclick="toggleSuppleMealItemHistorySelection(\'' + escapeHtml(id) + '\', \'' + itemKind + '\', ' + idx + ')"'
      + ' aria-pressed="' + (isSelected ? 'true' : 'false') + '"'
      + ' title="この項目を選択（再記録用）"'
      + ' class="w-full flex items-start gap-2 px-2 py-1.5 rounded-lg border text-left transition active:scale-[0.99] '
      + (isSelected ? selectedBorder : idleBorder) + '">'
      + '<span class="w-4 h-4 mt-0.5 rounded border ' + checkBoxClass + ' flex items-center justify-center text-[10px] font-black shrink-0">'
      + (isSelected ? '✓' : '') + '</span>'
      + '<span class="min-w-0 flex-1 text-xs font-bold ' + textClass + ' whitespace-pre-wrap break-words leading-relaxed">'
      + escapeHtml(line) + '</span>'
      + '</button>'
      + '</li>'
    );
  }).join('') + '</ul>';
}

function buildSuppleMealHistoryCard(meal, visibility) {
  const vis = visibility || getSuppleHistoryVisibility();
  const foodLines = vis.food ? mealFoodItemsOf(meal) : [];
  const drinkLines = vis.drink ? mealDrinkItemsOf(meal) : [];
  const dessertLines = vis.dessert ? mealDessertItemsOf(meal) : [];
  const hasFood = foodLines.length > 0;
  const hasDrink = drinkLines.length > 0;
  const hasDessert = dessertLines.length > 0;
  if (!hasFood && !hasDrink && !hasDessert) return null;
  const isDrinkOnly = !hasFood && !hasDessert && hasDrink;
  const isDessertOnly = !hasFood && !hasDrink && hasDessert;
  const kindCount = (hasFood ? 1 : 0) + (hasDrink ? 1 : 0) + (hasDessert ? 1 : 0);
  const showSectionHeaders = kindCount > 1;
  const hasTimeSpan = !!mealTimeStartOf(meal);
  const timeLabel = hasTimeSpan
    ? formatMealTimeRangeLabel(meal)
    : (formatSuppleTimeLabel(intakeTimeOf(meal)) || '--:--');
  const mealId = String(meal.id || '');
  const itemKeys = [];
  if (hasFood) foodLines.forEach((_, idx) => itemKeys.push(makeSuppleMealItemSelectionKey(mealId, 'food', idx)));
  if (hasDrink) drinkLines.forEach((_, idx) => itemKeys.push(makeSuppleMealItemSelectionKey(mealId, 'drink', idx)));
  if (hasDessert) dessertLines.forEach((_, idx) => itemKeys.push(makeSuppleMealItemSelectionKey(mealId, 'dessert', idx)));
  const selectedCount = itemKeys.filter((key) => suppleHistorySelectedIds.has(key)).length;
  const allSelected = itemKeys.length > 0 && selectedCount === itemKeys.length;
  const someSelected = selectedCount > 0 && !allSelected;
  const card = document.createElement('div');
  card.dataset.mealId = mealId;
  card.dataset.historySelected = selectedCount > 0 ? '1' : '0';
  if (allSelected) {
    card.className = 'rounded-xl border border-amber-400/75 bg-amber-950/25 ring-1 ring-amber-400/35 overflow-hidden transition-colors';
  } else if (someSelected) {
    card.className = 'rounded-xl border border-amber-500/55 bg-amber-950/20 overflow-hidden transition-colors';
  } else if (isDrinkOnly) {
    card.className = 'rounded-xl border border-sky-700/55 bg-sky-950/20 overflow-hidden transition-colors';
  } else if (isDessertOnly) {
    card.className = 'rounded-xl border border-pink-700/55 bg-pink-950/20 overflow-hidden transition-colors';
  } else {
    card.className = 'rounded-xl border border-amber-800/50 bg-amber-950/15 overflow-hidden transition-colors';
  }

  const foodBlock = hasFood
    ? ((showSectionHeaders ? '<div class="space-y-1"><div class="text-[10px] font-extrabold text-orange-300/90 px-0.5">🍽️ 食事</div>' : '<div class="space-y-1">')
      + formatMealHistorySelectableLinesHtml(mealId, 'food', foodLines, 'text-amber-50') + '</div>')
    : '';
  const drinkBlock = hasDrink
    ? ((showSectionHeaders ? '<div class="space-y-1' + (hasFood ? ' pt-1 border-t border-sky-900/35' : '') + '"><div class="text-[10px] font-extrabold text-sky-300 px-0.5">🥤 飲料</div>' : '<div class="space-y-1">')
      + formatMealHistorySelectableLinesHtml(mealId, 'drink', drinkLines, 'text-sky-100') + '</div>')
    : '';
  const dessertBlock = hasDessert
    ? ((showSectionHeaders ? '<div class="space-y-1' + ((hasFood || hasDrink) ? ' pt-1 border-t border-pink-900/35' : '') + '"><div class="text-[10px] font-extrabold text-pink-300 px-0.5">🍰 デザート</div>' : '<div class="space-y-1">')
      + formatMealHistorySelectableLinesHtml(mealId, 'dessert', dessertLines, 'text-pink-100') + '</div>')
    : '';
  const photoBorderClass = isDrinkOnly ? 'border-sky-700/50' : (isDessertOnly ? 'border-pink-700/50' : 'border-amber-700/50');
  const photoHtml = meal.photo
    ? `<button type="button" onclick="openSuppleMealPhotoPreview('${escapeHtml(mealId)}', event)" class="shrink-0 rounded-xl overflow-hidden border ${photoBorderClass} bg-black/40 w-12 h-12 active:scale-95 transition" title="写真を拡大表示">
         <img src="${escapeHtml(meal.photo)}" alt="記録写真" class="w-full h-full object-cover" />
       </button>`
    : '';
  const headerBorderBg = selectedCount > 0
    ? 'border-amber-700/50 bg-amber-950/40'
    : (isDrinkOnly
      ? 'border-sky-900/40 bg-sky-950/35'
      : (isDessertOnly ? 'border-pink-900/40 bg-pink-950/35' : 'border-amber-900/40 bg-amber-950/25'));
  const timePillClass = isDrinkOnly
    ? 'bg-sky-950/80 border border-sky-500/45 text-sky-100'
    : (isDessertOnly
      ? 'bg-pink-950/80 border border-pink-500/45 text-pink-100'
      : 'bg-amber-900/70 border border-amber-600/40 text-amber-100');
  const timePillMinClass = hasTimeSpan ? 'min-w-0' : 'min-w-[3.2rem]';
  const editHoverClass = isDrinkOnly ? 'hover:text-sky-200' : (isDessertOnly ? 'hover:text-pink-200' : 'hover:text-amber-200');
  const noteColorClass = isDrinkOnly ? 'text-sky-200/70' : (isDessertOnly ? 'text-pink-200/70' : 'text-amber-200/70');
  const headerCheckBoxClass = allSelected
    ? 'bg-amber-400 border-amber-300 text-slate-950'
    : (someSelected
      ? 'bg-amber-900/80 border-amber-400/80 text-amber-200'
      : 'border-slate-500 bg-black/30 text-transparent');
  const headerCheckMark = allSelected ? '✓' : (someSelected ? '−' : '');
  const badges = [];
  if (hasFood) badges.push(`<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md border ${MEAL_FOOD_BADGE.badge} shrink-0">${MEAL_FOOD_BADGE.emoji} 食事</span>`);
  if (hasDrink) badges.push(`<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md border ${MEAL_DRINK_BADGE.badge} shrink-0">${MEAL_DRINK_BADGE.emoji} 飲料</span>`);
  if (hasDessert) badges.push(`<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md border ${MEAL_DESSERT_BADGE.badge} shrink-0">${MEAL_DESSERT_BADGE.emoji} デザート</span>`);

  card.innerHTML = `
    <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b ${headerBorderBg}">
      <button type="button" onclick="toggleSuppleMealHistorySelection('${escapeHtml(mealId)}')"
        aria-pressed="${allSelected ? 'true' : 'false'}"
        title="この回の項目をまとめて選択"
        class="flex items-center gap-1.5 min-w-0 flex-wrap text-left rounded-lg -ml-0.5 px-0.5 py-0.5 hover:bg-black/20 transition-colors">
        <span class="w-4 h-4 rounded border ${headerCheckBoxClass} flex items-center justify-center text-[10px] font-black shrink-0">${headerCheckMark}</span>
        <span class="shrink-0 inline-flex items-center justify-center ${timePillMinClass} px-1.5 py-0.5 rounded-lg ${timePillClass} text-[12px] font-extrabold tabular-nums" title="${hasTimeSpan ? '前回の食事から終了までの時間帯' : ''}">${escapeHtml(timeLabel)}</span>
        ${badges.join('')}
        ${selectedCount > 0 ? `<span class="text-[10px] font-semibold text-amber-300 shrink-0">${selectedCount}/${itemKeys.length}</span>` : ''}
      </button>
      <div class="flex items-center gap-0.5 shrink-0">
        <button type="button" onclick="openMealEditModal('${escapeHtml(mealId)}', event)" class="p-1 rounded-lg text-slate-400 ${editHoverClass} hover:bg-slate-800 text-xs transition" title="この記録を編集">✎</button>
        <button type="button" onclick="deleteMealRecord('${escapeHtml(mealId)}', event)" class="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 text-xs transition" title="この記録を削除">✕</button>
      </div>
    </div>
    <div class="flex items-start gap-2.5 px-3 py-2.5">
      ${photoHtml}
      <div class="min-w-0 flex-1 space-y-1.5">
        ${foodBlock}
        ${drinkBlock}
        ${dessertBlock}
        ${meal.note ? `<p class="text-[10px] ${noteColorClass} font-medium break-words px-0.5" data-no-i18n="1">${escapeHtml(meal.note)}</p>` : ''}
      </div>
    </div>
  `;
  return card;
}

function mealMatchesHistoryVisibility(meal, visibility) {
  const vis = visibility || getSuppleHistoryVisibility();
  if (vis.food && mealHasFood(meal)) return true;
  if (vis.drink && mealHasDrink(meal)) return true;
  if (vis.dessert && mealHasDessert(meal)) return true;
  return false;
}

// 記録履歴の描画（日付 → 時間順で食事カード・サプリセッションを統合表示）
function renderSuppleHistory() {
  const container = document.getElementById('supple-history-container');
  pruneSuppleHistorySelection();
  syncSuppleHistoryFilterControls();
  if (!container) {
    syncSuppleHistorySelectionBar();
    return;
  }
  container.innerHTML = '';

  const vis = getSuppleHistoryVisibility();
  const showMealKinds = !!(vis.food || vis.drink || vis.dessert);
  const showSupples = !!vis.supple;
  const visibleMeals = showMealKinds
    ? (Array.isArray(suppleMeals) ? suppleMeals : []).filter((m) => m && m.date && mealMatchesHistoryVisibility(m, vis))
    : [];
  const visibleIntakes = showSupples
    ? (Array.isArray(suppleIntakes) ? suppleIntakes : []).filter((i) => i && i.date)
    : [];

  if (!vis.food) clearSuppleHistorySelectionOfMealKind('food');
  if (!vis.drink) clearSuppleHistorySelectionOfMealKind('drink');
  if (!vis.dessert) clearSuppleHistorySelectionOfMealKind('dessert');
  if (!showSupples) clearSuppleHistorySelectionOfKind('supple');

  if (!visibleMeals.length && !visibleIntakes.length) {
    syncSuppleHistorySelectionBar();
    const view = normalizeSuppleContentView(suppleContentView);
    const emptyTitle = view === 'food' ? 'まだ食事記録がありません'
      : (view === 'drink' ? 'まだ飲料記録がありません'
        : (view === 'dessert' ? 'まだデザート記録がありません'
          : (view === 'supple' ? 'まだサプリ記録がありません' : 'まだ記録がありません')));
    container.innerHTML = `
      <div class="bg-[#0b1021]/60 rounded-3xl p-6 text-center border border-cyan-900/30 space-y-3">
        <div>
          <p class="text-xs font-bold text-slate-300">${emptyTitle}</p>
          <p class="text-[11px] text-slate-500 mt-1">右下の「＋」ボタンまたは下のボタンから記録できます</p>
        </div>
        <div class="flex items-center justify-center gap-2">
          ${showMealKinds ? '<button type="button" onclick="openMealModal()" class="px-3 py-1.5 rounded-xl bg-amber-600/80 hover:bg-amber-500 text-white text-[11px] font-extrabold transition">🍽️ 食事・飲料を記録</button>' : ''}
          ${showSupples ? '<button type="button" onclick="openSuppleIntakeModal()" class="px-3 py-1.5 rounded-xl bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-extrabold transition">💊 サプリを記録</button>' : ''}
        </div>
      </div>
    `;
    return;
  }

  const datesMap = {};
  visibleMeals.forEach((m) => {
    if (!datesMap[m.date]) datesMap[m.date] = { meals: [], intakes: [] };
    datesMap[m.date].meals.push(m);
  });
  visibleIntakes.forEach((it) => {
    if (!datesMap[it.date]) datesMap[it.date] = { meals: [], intakes: [] };
    datesMap[it.date].intakes.push(it);
  });

  const sortedDates = Object.keys(datesMap).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const todayStr = getSuppleTodayStr(0);
  const yesterdayStr = getSuppleTodayStr(-1);
  const dayNames = ['日', '月', '火', '水', '木', '金', '土'];

  sortedDates.forEach((dateStr) => {
    const dayBucket = datesMap[dateStr];
    const dateObj = new Date(dateStr + 'T00:00:00');
    const dayOfWeek = Number.isNaN(dateObj.getTime()) ? '' : dayNames[dateObj.getDay()];
    const dateLabel = Number.isNaN(dateObj.getTime())
      ? dateStr
      : ((dateObj.getMonth() + 1) + '月' + dateObj.getDate() + '日 (' + dayOfWeek + ')');

    let badgeHtml = '';
    if (dateStr === todayStr) {
      badgeHtml = '<span class="text-[9px] font-extrabold px-1.5 py-0.2 rounded-sm bg-emerald-500 text-white">今日</span>';
    } else if (dateStr === yesterdayStr) {
      badgeHtml = '<span class="text-[9px] font-semibold px-1.5 py-0.2 rounded-sm bg-slate-800 text-slate-300">昨日</span>';
    }

    const byTime = {};
    const timeOrder = [];
    const sortedIntakes = [...dayBucket.intakes].sort((a, b) => {
      const ka = suppleIntakeSortKey(a);
      const kb = suppleIntakeSortKey(b);
      return ka < kb ? 1 : ka > kb ? -1 : 0;
    });
    sortedIntakes.forEach((item) => {
      const t = formatSuppleTimeLabel(intakeTimeOf(item)) || '--:--';
      if (!byTime[t]) {
        byTime[t] = [];
        timeOrder.push(t);
      }
      byTime[t].push(item);
    });

    const dateGroupEl = document.createElement('div');
    dateGroupEl.className = 'bg-[#0b1021]/80 rounded-2xl p-3 sm:p-4 border border-cyan-900/40 space-y-2.5';
    dateGroupEl.innerHTML = `
      <div class="flex items-center justify-between pb-1.5 border-b border-cyan-950">
        <div class="flex items-center gap-2">
          <span class="font-extrabold text-cyan-50 text-xs sm:text-sm">${escapeHtml(dateLabel)}</span>
          ${badgeHtml}
        </div>
      </div>
      <div class="space-y-2.5 pt-0.5" data-supple-time-sessions="1"></div>
    `;

    container.appendChild(dateGroupEl);
    const sessionsContainer = dateGroupEl.querySelector('[data-supple-time-sessions]');

    const timelineBlocks = [];
    dayBucket.meals.forEach((meal) => {
      const t = formatSuppleTimeLabel(intakeTimeOf(meal)) || '00:00';
      timelineBlocks.push({
        kind: 'meal',
        sortKey: t + '|1|' + String(meal.createdAt || ''),
        meal
      });
    });
    timeOrder.forEach((timeLabel) => {
      const sessionItems = byTime[timeLabel];
      const latestCreated = sessionItems.reduce((mx, it) => {
        const c = String((it && it.createdAt) || '');
        return c > mx ? c : mx;
      }, '');
      const t = timeLabel === '--:--' ? '00:00' : timeLabel;
      timelineBlocks.push({
        kind: 'supple',
        sortKey: t + '|0|' + latestCreated,
        timeLabel,
        sessionItems
      });
    });

    timelineBlocks.sort((a, b) => (a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : 0));

    timelineBlocks.forEach((block) => {
      if (block.kind === 'meal') {
        const mealCard = buildSuppleMealHistoryCard(block.meal, vis);
        if (mealCard) sessionsContainer.appendChild(mealCard);
        return;
      }
      const timeLabel = block.timeLabel;
      const sessionItems = block.sessionItems;
      const timingSet = [];
      sessionItems.forEach((it) => {
        const tm = String(it.timing || '').trim();
        if (tm && !timingSet.includes(tm)) timingSet.push(tm);
      });
      const selectedInSession = sessionItems.filter((it) => suppleHistorySelectedIds.has(it.id)).length;
      const allSessionSelected = sessionItems.length > 0 && selectedInSession === sessionItems.length;
      const someSessionSelected = selectedInSession > 0 && !allSessionSelected;
      const sessionCheckBoxClass = allSessionSelected
        ? 'bg-amber-400 border-amber-300 text-slate-950'
        : (someSessionSelected
          ? 'bg-amber-900/80 border-amber-400/80 text-amber-200'
          : 'border-cyan-700/60 bg-black/30 text-transparent');
      const sessionCheckMark = allSessionSelected ? '✓' : (someSessionSelected ? '−' : '');

      const sessionEl = document.createElement('div');
      sessionEl.className = allSessionSelected
        ? 'rounded-xl border border-amber-400/70 bg-amber-950/15 overflow-hidden transition-colors'
        : 'rounded-xl border border-cyan-900/40 bg-black/25 overflow-hidden transition-colors';
      sessionEl.innerHTML = `
        <button type="button" onclick="toggleSuppleHistorySessionSelection('${escapeHtml(dateStr)}', '${escapeHtml(timeLabel)}')"
          aria-pressed="${allSessionSelected ? 'true' : 'false'}"
          title="この回のサプリをまとめて選択"
          class="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 border-b ${allSessionSelected ? 'border-amber-700/50 bg-amber-950/35' : 'border-cyan-950/80 bg-cyan-950/30 hover:bg-cyan-950/50'} text-left transition-colors">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-4 h-4 rounded border ${sessionCheckBoxClass} flex items-center justify-center text-[10px] font-black shrink-0">${sessionCheckMark}</span>
            <span class="shrink-0 inline-flex items-center justify-center min-w-[3.2rem] px-1.5 py-0.5 rounded-lg bg-cyan-900/70 border border-cyan-600/40 text-[12px] font-extrabold text-cyan-200 tabular-nums">${escapeHtml(timeLabel)}</span>
            ${timingSet.length ? '<span class="text-[10px] font-bold text-slate-400 truncate">' + timingSet.map(escapeHtml).join('・') + '</span>' : ''}
          </div>
          <span class="text-[10px] font-semibold ${selectedInSession > 0 ? 'text-amber-300' : 'text-slate-500'} shrink-0">${selectedInSession > 0 ? selectedInSession + '/' : ''}${sessionItems.length} 種</span>
        </button>
        <div class="flex flex-col gap-1 p-1.5" data-supple-chips="1"></div>
      `;
      sessionsContainer.appendChild(sessionEl);
      const chipsContainer = sessionEl.querySelector('[data-supple-chips]');

      sessionItems.forEach((item) => {
        const s = suppleMasters.find(m => m.id === item.suppleId) || { name: '削除されたサプリ', category: 'その他', photo: 'preset_capsule' };
        const isSelected = suppleHistorySelectedIds.has(item.id);
        const chip = document.createElement('div');
        chip.dataset.historyId = String(item.id || '');
        chip.dataset.historySelected = isSelected ? '1' : '0';
        chip.className = isSelected
          ? 'group flex items-center gap-2 w-full pl-2 pr-1.5 py-1.5 rounded-lg bg-amber-950/35 border border-amber-400/75 ring-1 ring-amber-400/35 transition-all text-xs'
          : 'group flex items-center gap-2 w-full pl-2 pr-1.5 py-1.5 rounded-lg bg-slate-900/90 border border-cyan-900/40 hover:border-amber-500/60 transition-all text-xs';

        const thumb = getSupplePhotoThumbHtml(s.photo, 22);
        const cat = SUPPLE_CATEGORIES.find(c => c.name === s.category) || SUPPLE_CATEGORIES[5];
        const metaParts = [];
        metaParts.push(intakeQtyOf(item) + '個');
        if (item.note) metaParts.push(escapeHtml(item.note));

        chip.innerHTML = `
          <div class="flex items-center gap-2 min-w-0 flex-1 cursor-pointer select-none"
            role="button" tabindex="0" aria-pressed="${isSelected ? 'true' : 'false'}"
            onclick="toggleSuppleHistoryItemSelection('${escapeHtml(item.id)}')"
            onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleSuppleHistoryItemSelection('${escapeHtml(item.id)}');}"
            title="タップで選択（摂取再記録用）">
            <span class="w-4 h-4 rounded border ${isSelected ? 'bg-amber-400 border-amber-300 text-slate-950' : 'border-slate-500 bg-black/30 text-transparent'} flex items-center justify-center text-[10px] font-black shrink-0">${isSelected ? '✓' : ''}</span>
            ${thumb}
            <div class="flex flex-col text-left min-w-0">
              <div class="flex items-center gap-1 min-w-0">
                <span class="font-bold ${isSelected ? 'text-amber-100' : 'text-slate-100'} transition-colors truncate">${escapeHtml(s.name)}</span>
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background-color: ${cat.dot};"></span>
              </div>
              <span class="text-[9px] ${isSelected ? 'text-amber-200/80' : 'text-slate-400'} truncate">${metaParts.join('・')}</span>
            </div>
          </div>
          <div class="flex items-center gap-0.5 ml-1 pl-1 border-l border-slate-800 shrink-0">
            <button type="button" onclick="openSuppleEditModal('${escapeHtml(item.id)}', event)" class="p-1 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800 text-xs transition" title="この記録を編集">✎</button>
            <button type="button" onclick="deleteSuppleIntake('${escapeHtml(item.id)}', event)" class="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 text-xs transition" title="この記録を削除">✕</button>
          </div>
        `;
        chipsContainer.appendChild(chip);
      });
    });
  });

  syncSuppleHistorySelectionBar();
}

function getSupplePhotoThumbHtml(photoRef, size = 26) {
  const ref = typeof photoRef === 'string' ? photoRef : '';
  if (!ref) {
    return '<div class="rounded-lg bg-slate-800 flex items-center justify-center text-xs" style="width:' + size + 'px;height:' + size + 'px;">💊</div>';
  }
  if (ref.startsWith('data:image') || ref.startsWith('http://') || ref.startsWith('https://')) {
    return '<img src="' + escapeHtml(ref) + '" class="rounded-lg object-cover border border-cyan-800 shrink-0" style="width:' + size + 'px;height:' + size + 'px;" />';
  }
  const preset = SUPPLE_PRESET_ICONS.find(p => p.id === ref) || SUPPLE_PRESET_ICONS[1];
  return '<div class="rounded-lg flex items-center justify-center shrink-0 text-xs border border-white/10" style="width:' + size + 'px;height:' + size + 'px;background-color:' + preset.bg + ';color:' + preset.color + ';">' + preset.emoji + '</div>';
}

// ◯ 摂取記録の削除
function deleteSuppleIntake(id, ev) {
  if (ev) ev.stopPropagation();
  const target = suppleIntakes.find(i => i.id === id);
  const s = target ? suppleMasters.find(m => m.id === target.suppleId) : null;
  const label = s ? '「' + s.name + '」の' : '';
  if (!confirm(label + '摂取記録を削除しますか？')) return false;
  if (target && adjustSuppleStock(target.suppleId, intakeQtyOf(target))) {
    saveSuppleMasters(suppleMasters, { queueCloud: false });
  }
  suppleHistorySelectedIds.delete(id);
  suppleIntakes = suppleIntakes.filter(i => i.id !== id);
  saveSuppleIntakes(suppleIntakes);
  renderSuppleAll();
  return true;
}

// ◯ 摂取したサプリ 新規登録モーダルを開く
function intakeQtyOf(item) {
  const n = parseInt(item && item.qty, 10);
  return n > 0 ? n : 1;
}

function setSuppleSubmitLabel(label) {
  const el = document.getElementById('supple-btn-submit-intake');
  if (el) el.textContent = label;
}

function openSuppleIntakeModal(opts = {}) {
  closeSuppleFabMenu();
  document.getElementById('supple-edit-intake-id').value = '';
  document.getElementById('supple-modal-title').textContent = '摂取したサプリの記録';
  document.getElementById('supple-modal-subtitle').textContent = '日時とサプリを選んで登録します';
  setSuppleSubmitLabel('✓ 登録する');
  document.getElementById('supple-btn-delete-record').classList.add('hidden');

  const dateEl = document.getElementById('supple-input-date');
  const timeEl = document.getElementById('supple-input-time');
  const noteEl = document.getElementById('supple-input-note');
  if (dateEl) dateEl.value = getSuppleTodayStr(0);
  if (timeEl) timeEl.value = getSuppleNowTimeStr();
  if (noteEl) noteEl.value = '';

  const preselectId = opts && opts.preselectId ? String(opts.preselectId) : '';
  const qty = Math.max(1, Math.min(99, parseInt(opts && opts.qty, 10) || 1));
  if (preselectId && suppleMasters.some((m) => m.id === preselectId)) {
    suppleIntakePicks = [{ id: preselectId, qty }];
  } else {
    suppleIntakePicks = [];
  }
  renderSuppleDropdownList();
  const modal = document.getElementById('modal-supple-intake');
  if (modal) {
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.setProperty('display', 'flex', 'important');
  }
  syncSuppleFabVisibility();
}

// ◯ 摂取記録の編集モーダルを開く
function openSuppleEditModal(intakeId, ev) {
  if (ev) ev.stopPropagation();
  const item = suppleIntakes.find(i => i.id === intakeId);
  if (!item) return;

  document.getElementById('supple-edit-intake-id').value = item.id;
  document.getElementById('supple-modal-title').textContent = '摂取記録の編集';
  document.getElementById('supple-modal-subtitle').textContent = '日時・サプリ・メモを変更できます';
  setSuppleSubmitLabel('✓ 更新する');
  document.getElementById('supple-btn-delete-record').classList.remove('hidden');

  const dateEl = document.getElementById('supple-input-date');
  const timeEl = document.getElementById('supple-input-time');
  const noteEl = document.getElementById('supple-input-note');

  if (dateEl) dateEl.value = item.date;
  if (timeEl) timeEl.value = intakeTimeOf(item) || getSuppleNowTimeStr();
  if (noteEl) noteEl.value = item.note || '';

  suppleIntakePicks = [{ id: item.suppleId, qty: intakeQtyOf(item) }];
  renderSuppleDropdownList();

  const modal = document.getElementById('modal-supple-intake');
  if (modal) {
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.setProperty('display', 'flex', 'important');
  }
  syncSuppleFabVisibility();
}

// サプリ関連の全モーダルを一括で閉じる
function closeSuppleAllModals() {
  closeSuppleFabMenu();
  closeSuppleIntakeModal();
  closeMealModal();
  closeSuppleMasterModal();
  closeSupplementBarcodeScanner();
  closeSuppleStockModal();
  closeSuppleStockAdjustModal();
  closeSuppleIntakeConfirmModal();
  [
    'modal-supple-intake',
    'modal-supple-meal',
    'modal-supple-master',
    'modal-supple-scanner',
    'modal-supple-stock',
    'modal-supple-stock-adjust',
    'modal-supple-intake-confirm'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.add('hidden');
      el.classList.remove('flex');
      el.style.setProperty('display', 'none', 'important');
    }
  });
  syncSuppleFabVisibility();
}

function closeSuppleIntakeModal() {
  const modal = document.getElementById('modal-supple-intake');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.setProperty('display', 'none', 'important');
  }
  syncSuppleFabVisibility();
}

// 編集モーダル内の「🗑️ 削除」ボタン
function deleteCurrentEditingIntake() {
  const editId = document.getElementById('supple-edit-intake-id').value;
  if (!editId) return;
  if (deleteSuppleIntake(editId)) {
    closeSuppleIntakeModal();
  }
}

// 登録または更新の送信
function sanitizeSupplePicks(picks) {
  return (Array.isArray(picks) ? picks : [])
    .map((p) => ({ id: p.id, qty: Math.max(1, Math.min(99, parseInt(p.qty, 10) || 1)) }))
    .filter((p) => suppleMasters.some((m) => m.id === p.id));
}

function currentSuppleIntakePicks() {
  return sanitizeSupplePicks(suppleIntakePicks);
}

function submitSuppleIntake() {
  const editId = document.getElementById('supple-edit-intake-id').value;
  const date = document.getElementById('supple-input-date').value;
  const timeEl = document.getElementById('supple-input-time');
  const time = normalizeSuppleTime(timeEl && timeEl.value) || getSuppleNowTimeStr();
  const note = document.getElementById('supple-input-note').value.trim();
  const picks = currentSuppleIntakePicks();

  if (!date || !picks.length) {
    alert('日付と、1つ以上のサプリを選択してください');
    return;
  }

  let stockUpdated = false;
  if (editId) {
    const idx = suppleIntakes.findIndex(i => i.id === editId);
    const first = picks[0];
    if (idx !== -1) {
      const oldItem = suppleIntakes[idx];
      if (adjustSuppleStock(oldItem.suppleId, intakeQtyOf(oldItem))) stockUpdated = true;
      suppleIntakes[idx].date = date;
      suppleIntakes[idx].time = time;
      suppleIntakes[idx].suppleId = first.id;
      suppleIntakes[idx].qty = first.qty;
      suppleIntakes[idx].timing = '';
      suppleIntakes[idx].note = note;
      suppleIntakes[idx].updatedAt = new Date().toISOString();
      if (adjustSuppleStock(first.id, -first.qty)) stockUpdated = true;
    }
    const now = Date.now();
    picks.slice(1).forEach((p, i) => {
      suppleIntakes.push({
        id: 'intake_' + now + '_' + i,
        date: date,
        time: time,
        suppleId: p.id,
        qty: p.qty,
        timing: '',
        note: note,
        createdAt: new Date().toISOString()
      });
      if (adjustSuppleStock(p.id, -p.qty)) stockUpdated = true;
    });
  } else {
    const now = Date.now();
    picks.forEach((p, i) => {
      suppleIntakes.push({
        id: 'intake_' + now + '_' + i,
        date: date,
        time: time,
        suppleId: p.id,
        qty: p.qty,
        timing: '',
        note: note,
        createdAt: new Date().toISOString()
      });
      if (adjustSuppleStock(p.id, -p.qty)) stockUpdated = true;
    });
  }

  if (stockUpdated) saveSuppleMasters(suppleMasters, { queueCloud: false });
  saveSuppleIntakes(suppleIntakes);
  closeSuppleIntakeModal();
  renderSuppleAll();
  if (!editId || picks.length > 1) {
    scheduleSuppleNutritionAutoEval('record_added', SUPPLE_NUTRITION_REGISTER_DEBOUNCE_MS);
  }
}

function syncSupplePickScrollHint(menu) {
  if (!menu) return;
  const wrap = menu.closest('.supple-pick-scroll-wrap')
    || document.querySelector('[data-supple-pick-wrap="' + menu.id + '"]');
  if (!wrap) return;
  const update = () => {
    const maxScroll = Math.max(0, menu.scrollHeight - menu.clientHeight);
    const canDown = maxScroll > 4 && menu.scrollTop < maxScroll - 4;
    const canUp = maxScroll > 4 && menu.scrollTop > 4;
    wrap.classList.toggle('can-scroll-down', canDown);
    wrap.classList.toggle('can-scroll-up', canUp);
    const hint = wrap.querySelector('.supple-pick-scroll-hint');
    if (hint) {
      const rest = Math.max(0, suppleMasters.length - Math.max(1, Math.floor(menu.clientHeight / 44)));
      hint.textContent = canDown
        ? ('↓ スクロールで他のサプリも表示' + (suppleMasters.length > 4 ? '（全' + suppleMasters.length + '種）' : ''))
        : '';
      if (!canDown && rest <= 0) hint.textContent = '';
    }
  };
  if (!menu._suppleScrollHintBound) {
    menu._suppleScrollHintBound = true;
    menu.addEventListener('scroll', update, { passive: true });
  }
  requestAnimationFrame(update);
}

function renderSuppleMultiPicker({ menuId, summaryId, picks, toggleFn, qtyFn }) {
  const menu = document.getElementById(menuId);
  const summary = document.getElementById(summaryId);
  if (!menu) return;

  const countEl = menuId === 'supple-pick-list'
    ? document.getElementById('supple-pick-count')
    : null;
  if (countEl) {
    countEl.textContent = suppleMasters.length ? ('（全' + suppleMasters.length + '種）') : '';
  }

  if (!suppleMasters.length) {
    menu.innerHTML = '<div class="text-xs text-slate-500 text-center py-4">登録されたサプリはまだありません</div>';
    if (summary) summary.textContent = '';
    syncSupplePickScrollHint(menu);
    return;
  }

  menu.innerHTML = suppleMasters.map((s) => {
    const pick = picks.find((p) => p.id === s.id);
    const on = !!pick;
    const qty = pick ? pick.qty : 1;
    const thumb = getSupplePhotoThumbHtml(s.photo, 28);
    const cat = SUPPLE_CATEGORIES.find(c => c.name === s.category) || SUPPLE_CATEGORIES[5];
    const hasStock = typeof s.stock === 'number' && Number.isFinite(s.stock);
    const nameParts = splitSuppleNameForDisplay(s.name);
    const titleName = escapeHtml(s.name);
    return `
      <div class="flex items-center gap-1.5 px-2 py-2 rounded-xl ${on ? 'bg-emerald-950/40 border border-emerald-600/40' : 'hover:bg-slate-800/70 border border-transparent'}">
        <button type="button" onclick="${toggleFn}('${escapeHtml(s.id)}')" class="flex-1 min-w-0 flex items-center gap-2 text-left" title="${titleName}">
          <span class="w-4 h-4 rounded border ${on ? 'bg-emerald-500 border-emerald-400 text-white' : 'border-slate-500 text-transparent'} flex items-center justify-center text-[10px] font-black shrink-0">${on ? '✓' : ''}</span>
          ${thumb}
          <span class="min-w-0">
            <span class="block text-xs font-bold text-slate-100 truncate">${escapeHtml(nameParts.product)}</span>
            <span class="inline-flex items-center gap-1 min-w-0">
              <span class="text-[9px] font-semibold px-1.5 py-0.2 rounded-md ${cat.color} shrink-0">${escapeHtml(s.category)}</span>
              ${nameParts.brand ? `<span class="text-[9px] text-slate-500 truncate">${escapeHtml(nameParts.brand)}</span>` : ''}
              ${hasStock ? `<span class="text-[9px] font-bold text-cyan-300/80 shrink-0">残${s.stock}</span>` : ''}
            </span>
          </span>
        </button>
        <div class="flex items-center gap-1 shrink-0 ${on ? '' : 'opacity-40 pointer-events-none'}">
          <button type="button" onclick="${qtyFn}('${escapeHtml(s.id)}', -1, event)" class="w-6 h-6 rounded-lg bg-slate-800 border border-slate-600 text-slate-100 text-sm font-black" aria-label="個数を減らす">−</button>
          <span class="w-6 text-center text-xs font-black text-cyan-100">${qty}</span>
          <button type="button" onclick="${qtyFn}('${escapeHtml(s.id)}', 1, event)" class="w-6 h-6 rounded-lg bg-slate-800 border border-slate-600 text-slate-100 text-sm font-black" aria-label="個数を増やす">＋</button>
        </div>
        <button type="button" onclick="event.stopPropagation(); openSuppleMasterModal('${escapeHtml(s.id)}')" class="w-7 h-7 rounded-lg text-cyan-300 hover:bg-slate-800 text-xs shrink-0" title="このサプリを編集" aria-label="このサプリを編集">✎</button>
        <button type="button" onclick="deleteSuppleMasterFromPicker('${escapeHtml(s.id)}', event)" class="w-7 h-7 rounded-lg text-rose-400 hover:text-rose-200 hover:bg-rose-950/50 text-xs shrink-0" title="このサプリを削除" aria-label="このサプリを削除">🗑</button>
      </div>
    `;
  }).join('');

  if (summary) {
    if (!picks.length) {
      summary.textContent = 'サプリをタップして選び、個数を指定できます'
        + (suppleMasters.length > 4 ? '（一覧はスクロール可）' : '');
    } else {
      const total = picks.reduce((sum, p) => sum + p.qty, 0);
      summary.textContent = picks.length + '種を選択（合計 ' + total + '個）';
    }
  }
  syncSupplePickScrollHint(menu);
}

function toggleSupplePickInList(picks, suppleId) {
  const idx = picks.findIndex((p) => p.id === suppleId);
  if (idx >= 0) picks.splice(idx, 1);
  else picks.push({ id: suppleId, qty: 1 });
}

function changeSuppleQtyInList(picks, suppleId, delta, ev) {
  if (ev) ev.stopPropagation();
  const pick = picks.find((p) => p.id === suppleId);
  if (!pick) return;
  pick.qty = Math.max(1, Math.min(99, (parseInt(pick.qty, 10) || 1) + delta));
}

function renderSuppleDropdownList() {
  suppleIntakePicks = currentSuppleIntakePicks();
  const idInput = document.getElementById('supple-selected-id');
  if (idInput) idInput.value = suppleIntakePicks.length ? suppleIntakePicks[0].id : '';
  renderSuppleMultiPicker({
    menuId: 'supple-pick-list',
    summaryId: 'supple-pick-summary',
    picks: suppleIntakePicks,
    toggleFn: 'toggleSuppleIntakePick',
    qtyFn: 'changeSuppleIntakeQty'
  });
}

function toggleSuppleIntakePick(suppleId) {
  toggleSupplePickInList(suppleIntakePicks, suppleId);
  renderSuppleDropdownList();
}

function changeSuppleIntakeQty(suppleId, delta, ev) {
  changeSuppleQtyInList(suppleIntakePicks, suppleId, delta, ev);
  renderSuppleDropdownList();
}

function deleteSuppleMasterFromPicker(suppleId, ev) {
  if (ev) ev.stopPropagation();
  const s = suppleMasters.find((m) => m.id === suppleId);
  if (!s) return;
  if (!confirm('「' + s.name + '」をサプリ一覧から削除しますか？\n過去の摂取記録は残ります。')) return;
  suppleMasters = suppleMasters.filter((m) => m.id !== suppleId);
  saveSuppleMasters(suppleMasters);
  suppleIntakePicks = suppleIntakePicks.filter((p) => p.id !== suppleId);
  renderSuppleAll();
}

function selectSuppleForIntake(suppleId) {
  const s = suppleMasters.find(m => m.id === suppleId);
  if (!s) return;
  if (!suppleIntakePicks.some((p) => p.id === s.id)) {
    suppleIntakePicks.push({ id: s.id, qty: 1 });
  }
  renderSuppleDropdownList();
}

function toggleSuppleDropdown() { }

function closeSuppleDropdown() { }

var suppleCategoryManuallyPicked = false;

function setSuppleCategoryAutoBadge(isAuto) {
  const badge = document.getElementById('supple-category-auto-badge');
  if (badge) badge.classList.toggle('hidden', !isAuto);
}

function inferSuppleCategoryFromName(rawName) {
  const norm = String(rawName || '').normalize('NFKC').toLowerCase().trim();
  if (!norm) return '';

  const rules = [
    {
      cat: 'プロテイン',
      re: /プロテイン|ホエイ|カゼイン|ソイプロテイン|ピープロテイン|\bprotein\b|\bwhey\b|\bcasein\b/
    },
    {
      cat: 'オメガ・脂肪酸',
      re: /オメガ|\bdha\b|\bepa\b|フィッシュオイル|クリルオイル|脂肪酸|\bmct\b|\bcla\b|亜麻仁|アマニ|えごま|エゴマ|月見草|レシチン|肝油|omega|fish\s*oil|krill|fatty\s*acid|flax|lecithin|cod\s*liver/
    },
    {
      cat: 'ビタミン',
      re: /マルチビタミン|multivitamin/
    },
    {
      cat: 'ミネラル',
      re: /ミネラル|亜鉛|マグネシウム|ヘム鉄|鉄分|鉄サプリ|(?:^|[\s・＆&+（(])鉄(?:$|[\s・＆&+）)0-9mg粒])|カルシウム|セレン|カリウム|マンガン|クロム|ヨウ素|ボロン|モリブデン|(?:^|[\s・＆&+（(])銅(?:$|[\s・＆&+）)0-9mg粒])|ケイ素|シリカ|mineral|\bzinc\b|\bmagnesium\b|\biron\b|\bcalcium\b|\bselenium\b|\bpotassium\b|\bmanganese\b|\bchromium\b|\biodine\b|\bboron\b|\bmolybdenum\b|\bcopper\b|\bsilica\b/
    },
    {
      cat: 'ビタミン',
      re: /ビタミン|葉酸|ナイアシン|ビオチン|パントテン酸|リボフラビン|チアミン|ピリドキシン|コバラミン|トコフェロール|アスコルビン酸|カロテン|レチノール|vitamin|\bfolic\b|\bfolate\b|\bniacin\b|\bbiotin\b|\bpantothenic\b|\briboflavin\b|\bthiamin\b|\bpyridoxine\b|\bcobalamin\b|\btocopherol\b|\bascorbic\b|\bcarotene\b|\bretinol\b|\bb[\s-]?complex\b|\bb[\s-]?(?:1|2|3|5|6|7|9|12)\b|\bd[\s-]?3\b|\bk[\s-]?2\b/
    },
    {
      cat: 'アミノ酸',
      re: /アミノ酸|オルニチン|チロシン|テアニン|グルタミン|アルギニン|シトルリン|リジン|グリシン|トリプトファン|タウリン|クレアチン|カルニチン|システイン|ギャバ|アラニン|バリン|ロイシン|イソロイシン|プロリン|メチオニン|フェニルアラニン|アスパラギン|ヒスチジン|セリン|トレオニン|\bbcaa\b|\beaa\b|\bhmb\b|\bgaba\b|\bnac\b|amino|ornithine|tyrosine|theanine|glutamine|arginine|citrulline|lysine|glycine|tryptophan|taurine|creatine|carnitine|cysteine|\balanine\b|\bvaline\b|\bleucine\b|\bisoleucine\b|\bproline\b|\bmethionine\b|\bphenylalanine\b|\bhistidine\b|\bserine\b|\bthreonine\b/
    },
    {
      cat: 'その他',
      re: /アシュワガンダ|\bマカ\b|乳酸菌|ビフィズス菌|整腸|メラトニン|コエンザイム|ルテイン|ブルーベリー|ビルベリー|ウコン|クルクミン|イチョウ葉|ロディオラ|バコパ|カフェイン|食物繊維|イヌリン|酵素|ポリフェノール|レスベラトロール|グルコサミン|コンドロイチン|ヒアルロン酸|コラーゲン|プラセンタ|ノコギリヤシ|高麗人参|トンカットアリ|シラジット|アスタキサンチン|クエン酸|\bnmn\b|ashwagandha|\bmaca\b|probiotic|melatonin|coq10|ubiquinol|lutein|bilberry|curcumin|turmeric|ginkgo|rhodiola|bacopa|caffeine|fiber|inulin|enzyme|resveratrol|glucosamine|chondroitin|hyaluronic|collagen|saw\s*palmetto|ginseng|tongkat|shilajit|astaxanthin|berberine|quercetin|elderberry|echinacea|garlic|ginger/
    }
  ];

  for (const rule of rules) {
    if (rule.re.test(norm)) return rule.cat;
  }
  return '';
}

function autoSelectSuppleCategoryFromName(rawName, opts = {}) {
  if (suppleCategoryManuallyPicked && !opts.force) return '';
  const inferred = inferSuppleCategoryFromName(rawName);
  if (!inferred) return '';
  selectSuppleCategory(inferred, { manual: false, auto: true });
  return inferred;
}

function onSuppleMasterNameInput() {
  const editId = (document.getElementById('supple-master-edit-id')?.value || '').trim();
  if (editId || suppleCategoryManuallyPicked) return;
  const name = document.getElementById('supple-master-name')?.value || '';
  autoSelectSuppleCategoryFromName(name);
}

function initSuppleCategorySelector() {
  const c = document.getElementById('supple-category-container');
  if (!c) return;
  c.innerHTML = '';
  SUPPLE_CATEGORIES.forEach((cat, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `supple-cat-btn py-1.5 px-2 rounded-xl text-xs font-bold border transition-all text-center flex items-center justify-center gap-1 ${idx === 0 ? 'bg-cyan-600 text-white border-cyan-500 shadow-sm' : 'bg-black/30 text-slate-400 border-cyan-900/40 hover:bg-slate-800'}`;
    btn.dataset.category = cat.name;
    btn.innerHTML = '<span class="w-1.5 h-1.5 rounded-full" style="background-color:' + cat.dot + '"></span> ' + cat.name;
    btn.onclick = () => selectSuppleCategory(cat.name, { manual: true });
    c.appendChild(btn);
  });
}

function selectSuppleCategory(catName, opts = {}) {
  if (opts && opts.manual === true) {
    suppleCategoryManuallyPicked = true;
    setSuppleCategoryAutoBadge(false);
  } else if (opts && opts.auto === true) {
    setSuppleCategoryAutoBadge(true);
  } else {
    setSuppleCategoryAutoBadge(false);
  }
  const hidden = document.getElementById('supple-master-category');
  if (hidden) hidden.value = catName;
  document.querySelectorAll('.supple-cat-btn').forEach(btn => {
    if (btn.dataset.category === catName) {
      btn.className = 'supple-cat-btn py-1.5 px-2 rounded-xl text-xs font-bold border transition-all text-center flex items-center justify-center gap-1 bg-cyan-600 text-white border-cyan-500 shadow-sm';
    } else {
      btn.className = 'supple-cat-btn py-1.5 px-2 rounded-xl text-xs font-bold border transition-all text-center flex items-center justify-center gap-1 bg-black/30 text-slate-400 border-cyan-900/40 hover:bg-slate-800';
    }
  });
}

function initSupplePresetIcons() {
  const c = document.getElementById('supple-preset-container');
  if (!c) return;
  c.innerHTML = '';
  SUPPLE_PRESET_ICONS.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'supple-preset-btn w-8 h-8 rounded-xl flex items-center justify-center text-sm border-2 transition-all hover:scale-105 active:scale-95';
    btn.style.backgroundColor = p.bg;
    btn.style.borderColor = idx === 0 ? '#06b6d4' : 'transparent';
    btn.title = p.label;
    btn.innerHTML = p.emoji;
    btn.onclick = () => selectSupplePresetIcon(p.id);
    c.appendChild(btn);
  });
}

function selectSupplePresetIcon(presetId) {
  document.getElementById('supple-master-photo-data').value = presetId;
  const preview = document.getElementById('supple-master-preview');
  const placeholder = document.getElementById('supple-master-placeholder');
  const clearBtn = document.getElementById('supple-btn-clear-photo');

  if (preview) { preview.classList.add('hidden'); preview.src = ''; }
  if (placeholder) {
    placeholder.classList.remove('hidden');
    const p = SUPPLE_PRESET_ICONS.find(item => item.id === presetId);
    if (p) placeholder.innerHTML = '<span class="text-xl">' + p.emoji + '</span>';
  }
  if (clearBtn) clearBtn.classList.remove('hidden');

  document.querySelectorAll('.supple-preset-btn').forEach((btn, idx) => {
    btn.style.borderColor = (SUPPLE_PRESET_ICONS[idx].id === presetId) ? '#06b6d4' : 'transparent';
  });
}

const SUPPLE_MAX_IMAGE_DIM = 200;
const SUPPLE_MAX_B64_LENGTH = 45000;

function applySupplePhotoDataUrl(b64, statusMsg) {
  document.getElementById('supple-master-photo-data').value = b64;
  const preview = document.getElementById('supple-master-preview');
  const placeholder = document.getElementById('supple-master-placeholder');
  const clearBtn = document.getElementById('supple-btn-clear-photo');

  if (preview) { preview.src = b64; preview.classList.remove('hidden'); }
  if (placeholder) placeholder.classList.add('hidden');
  if (clearBtn) clearBtn.classList.remove('hidden');
  document.querySelectorAll('.supple-preset-btn').forEach(btn => btn.style.borderColor = 'transparent');

  if (statusMsg) setSupplePasteStatus(statusMsg, 'success');
  else setSupplePasteStatus('', 'info');
}

function setSupplePasteStatus(msg, type = 'info') {
  const el = document.getElementById('supple-paste-status');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.classList.remove('hidden', 'text-cyan-300', 'text-emerald-300', 'text-rose-400');
  if (type === 'success') el.classList.add('text-emerald-300');
  else if (type === 'error') el.classList.add('text-rose-400');
  else el.classList.add('text-cyan-300');
}

function resizeAndApplySuppleImage(img) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) return false;

  let maxDim = SUPPLE_MAX_IMAGE_DIM;
  let quality = 0.85;
  let b64 = '';
  let outW = origW;
  let outH = origH;

  for (let attempt = 0; attempt < 6; attempt++) {
    if (origW >= origH) {
      outW = maxDim;
      outH = Math.max(1, Math.round((origH * maxDim) / origW));
    } else {
      outH = maxDim;
      outW = Math.max(1, Math.round((origW * maxDim) / origH));
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);
    b64 = canvas.toDataURL('image/jpeg', quality);

    if (b64.length <= SUPPLE_MAX_B64_LENGTH) break;
    if (quality > 0.55) {
      quality = Math.max(0.5, quality - 0.15);
    } else {
      maxDim = Math.max(96, Math.round(maxDim * 0.8));
    }
  }

  applySupplePhotoDataUrl(b64, '');
  return true;
}

function loadSuppleImageBlob(blob) {
  if (!blob) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    loadSuppleImageSrc(e.target.result, false);
  };
  reader.readAsDataURL(blob);
}

function loadSuppleImageSrc(src, allowUrlFallback = true, statusMsg = '') {
  if (!src) return;
  const img = new Image();
  if (!src.startsWith('data:')) {
    img.crossOrigin = 'anonymous';
  }
  const isRemote = src.startsWith('http://') || src.startsWith('https://');
  img.onload = function () {
    try {
      if (resizeAndApplySuppleImage(img)) {
        if (statusMsg) setSupplePasteStatus(statusMsg, 'success');
        return;
      }
    } catch (err) { }
    if (allowUrlFallback && isRemote) {
      applySupplePhotoDataUrl(src, statusMsg);
    } else {
      setSupplePasteStatus('画像の変換に失敗しました。別の画像を試してください。', 'error');
    }
  };
  img.onerror = function () {
    if (allowUrlFallback && isRemote) {
      applySupplePhotoDataUrl(src, statusMsg);
    } else {
      setSupplePasteStatus('画像の読み込みに失敗しました。画像そのものをコピーして貼り付けてください。', 'error');
    }
  };
  img.src = src;
}

function handleSupplePhotoUpload(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  loadSuppleImageBlob(file);
}

function clearSupplePhoto() {
  document.getElementById('supple-master-photo-data').value = '';
  const fCam = document.getElementById('supple-master-file-camera');
  if (fCam) fCam.value = '';
  const fGal = document.getElementById('supple-master-file-gallery');
  if (fGal) fGal.value = '';
  const pasteZone = document.getElementById('supple-paste-zone');
  if (pasteZone) pasteZone.innerHTML = '';
  setSupplePasteStatus('');
  const preview = document.getElementById('supple-master-preview');
  const placeholder = document.getElementById('supple-master-placeholder');
  const clearBtn = document.getElementById('supple-btn-clear-photo');

  if (preview) { preview.classList.add('hidden'); preview.src = ''; }
  if (placeholder) { placeholder.classList.remove('hidden'); placeholder.innerHTML = '<span class="text-lg">🖼️</span>'; }
  if (clearBtn) clearBtn.classList.add('hidden');
  document.querySelectorAll('.supple-preset-btn').forEach(btn => btn.style.borderColor = 'transparent');
}

function openSuppleMasterModal(editId = '') {
  const editTarget = editId ? suppleMasters.find((m) => m.id === editId) : null;
  const editIdEl = document.getElementById('supple-master-edit-id');
  if (editIdEl) editIdEl.value = editTarget ? editTarget.id : '';

  const titleEl = document.getElementById('supple-master-modal-title');
  const subtitleEl = document.getElementById('supple-master-modal-subtitle');
  const submitBtn = document.getElementById('supple-master-submit-btn');
  if (editTarget) {
    if (titleEl) titleEl.textContent = 'サプリを編集';
    if (subtitleEl) subtitleEl.textContent = '名前・バーコード・写真・残数を変更';
    if (submitBtn) submitBtn.textContent = '💾 変更を保存';
  } else {
    if (titleEl) titleEl.textContent = '新しいサプリを登録';
    if (subtitleEl) subtitleEl.textContent = 'バーコード・写真・名前・カテゴリを設定';
    if (submitBtn) submitBtn.textContent = '💾 サプリを登録';
  }

  document.getElementById('supple-master-name').value = editTarget ? (editTarget.name || '') : '';
  document.getElementById('supple-master-barcode').value = editTarget ? (editTarget.barcode || '') : '';
  document.getElementById('supple-master-dose').value = editTarget ? (editTarget.dose || '') : '';
  const stockEl = document.getElementById('supple-master-stock');
  if (stockEl) stockEl.value = (editTarget && typeof editTarget.stock === 'number') ? String(editTarget.stock) : '';
  const dailyEl = document.getElementById('supple-master-daily-dose');
  if (dailyEl) dailyEl.value = (editTarget && typeof editTarget.dailyDose === 'number') ? String(editTarget.dailyDose) : '';

  suppleCategoryManuallyPicked = !!editTarget;
  selectSuppleCategory((editTarget && editTarget.category) || 'ビタミン', { manual: false, auto: false });
  clearSupplePhoto();
  if (editTarget && editTarget.photo) {
    if (editTarget.photo.startsWith('data:image') || editTarget.photo.startsWith('http://') || editTarget.photo.startsWith('https://')) {
      applySupplePhotoDataUrl(editTarget.photo, '');
    } else if (editTarget.photo.startsWith('preset_')) {
      selectSupplePresetIcon(editTarget.photo);
    }
  }
  const pasteZone = document.getElementById('supple-paste-zone');
  if (pasteZone) pasteZone.innerHTML = '';
  setSupplePasteStatus('');
  hideSuppleImageResults();
  if (typeof setSuppleBarcodeLookupStatus === 'function') setSuppleBarcodeLookupStatus('');
  const modal = document.getElementById('modal-supple-master');
  if (modal) {
    if (modal.parentElement !== document.body) {
      document.body.appendChild(modal);
    }
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.setProperty('display', 'flex', 'important');
  }
  const scrollBody = document.getElementById('supple-master-scroll-body');
  if (scrollBody) scrollBody.scrollTop = 0;
  syncSuppleFabVisibility();
}

// バーコード比較用に記号・空白を除去して正規化
function normalizeSuppleBarcode(code) {
  return String(code || '').replace(/[^\dA-Za-z]/g, '').trim();
}

// 登録済みマスタから同じバーコードを探す（なければ null、excludeId は除外）
function findSuppleMasterByBarcode(code, excludeId = '') {
  const target = normalizeSuppleBarcode(code);
  if (!target) return null;
  return suppleMasters.find(s => (!excludeId || s.id !== excludeId) && normalizeSuppleBarcode(s.barcode) === target) || null;
}

// バーコード入力欄のリアルタイム重複チェック
function checkSuppleMasterBarcodeDuplicate() {
  const input = document.getElementById('supple-master-barcode');
  if (!input) return null;
  const editId = (document.getElementById('supple-master-edit-id')?.value || '').trim();
  const val = input.value.trim();
  const dup = findSuppleMasterByBarcode(val, editId);
  if (dup) {
    if (typeof setSuppleBarcodeLookupStatus === 'function') {
      setSuppleBarcodeLookupStatus('⚠️ このバーコードは「' + dup.name + '」で登録済みのため、登録できません', 'warn');
    }
    return dup;
  }
  const statusEl = document.getElementById('supple-barcode-lookup-status');
  if (statusEl && (!val || statusEl.textContent.indexOf('登録済み') !== -1)) {
    if (typeof setSuppleBarcodeLookupStatus === 'function') setSuppleBarcodeLookupStatus('');
  }
  return null;
}

function closeSuppleMasterModal() {
  hideSuppleImageResults();
  const modal = document.getElementById('modal-supple-master');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.setProperty('display', 'none', 'important');
  }
  syncSuppleFabVisibility();
}

function submitSuppleMaster() {
  const editId = (document.getElementById('supple-master-edit-id')?.value || '').trim();
  const name = document.getElementById('supple-master-name').value.trim();
  const barcode = document.getElementById('supple-master-barcode').value.trim();
  const category = document.getElementById('supple-master-category').value;
  const photo = document.getElementById('supple-master-photo-data').value || 'preset_capsule';
  const dose = document.getElementById('supple-master-dose').value.trim();
  const stockRaw = (document.getElementById('supple-master-stock')?.value || '').trim();
  const dailyRaw = (document.getElementById('supple-master-daily-dose')?.value || '').trim();
  const stock = stockRaw !== '' && Number.isFinite(Number(stockRaw)) && Number(stockRaw) >= 0 ? Math.round(Number(stockRaw) * 100) / 100 : null;
  const dailyDose = dailyRaw !== '' && Number.isFinite(Number(dailyRaw)) && Number(dailyRaw) > 0 ? Math.round(Number(dailyRaw) * 100) / 100 : null;

  if (!name) {
    alert('サプリ名を入力してください');
    return;
  }

  if (barcode) {
    const exist = findSuppleMasterByBarcode(barcode, editId);
    if (exist) {
      // 重複バーコードは登録不可
      alert('バーコード「' + barcode + '」は既に「' + exist.name + '」に登録されているため、登録できません。');
      if (typeof setSuppleBarcodeLookupStatus === 'function') {
        setSuppleBarcodeLookupStatus('⚠️ このバーコードは「' + exist.name + '」で登録済みです', 'warn');
      }
      const input = document.getElementById('supple-master-barcode');
      if (input) input.focus();
      return;
    }
  }

  let savedId = editId;
  if (editId) {
    const idx = suppleMasters.findIndex((m) => m.id === editId);
    if (idx !== -1) {
      suppleMasters[idx] = {
        ...suppleMasters[idx],
        name,
        barcode,
        category,
        photo,
        dose,
        stock,
        dailyDose,
        updatedAt: new Date().toISOString()
      };
    } else {
      savedId = '';
    }
  }

  if (!savedId) {
    savedId = 'supple_' + Date.now();
    const newM = {
      id: savedId,
      name,
      barcode,
      category,
      photo,
      dose,
      stock,
      dailyDose,
      createdAt: new Date().toISOString()
    };
    suppleMasters.push(newM);
    selectSuppleForIntake(savedId);
    if (isSuppleIntakeConfirmModalOpen()) {
      addSuppleToIntakeConfirm(savedId);
    }
  }

  saveSuppleMasters(suppleMasters);
  if (photo && photo.startsWith('data:image/')) {
    uploadSuppleMasterPhotoToDrive(savedId, photo);
  }

  closeSuppleMasterModal();
  renderSuppleAll();
}

let suppleAudioCtx = null;
let suppleScannerBusy = false;
let suppleScannerOpenSeq = 0;

function playSuppleBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!suppleAudioCtx || suppleAudioCtx.state === 'closed') {
      suppleAudioCtx = new AudioCtx();
    }
    if (suppleAudioCtx.state === 'suspended') {
      suppleAudioCtx.resume().catch(() => { });
    }
    const osc = suppleAudioCtx.createOscillator();
    const gain = suppleAudioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1760, suppleAudioCtx.currentTime);
    gain.gain.setValueAtTime(0.2, suppleAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, suppleAudioCtx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(suppleAudioCtx.destination);
    osc.start();
    osc.stop(suppleAudioCtx.currentTime + 0.12);
    if (navigator.vibrate) navigator.vibrate(80);
  } catch (e) { }
}

async function openSuppleBarcodeScanner(target = 'intake') {
  suppleCurrentScannerTarget = target;
  suppleScannerBusy = false;
  const seq = ++suppleScannerOpenSeq;
  const modal = document.getElementById('modal-supple-scanner');
  const title = document.getElementById('supple-scanner-title');
  const subtitle = document.getElementById('supple-scanner-subtitle');
  document.getElementById('supple-scanner-manual-input').value = '';

  if (target === 'master') {
    title.textContent = 'サプリのバーコードを登録';
    subtitle.textContent = 'パッケージのバーコードを枠に合わせてください';
  } else {
    title.textContent = 'バーコードでサプリを選択';
    subtitle.textContent = '飲むサプリのバーコードをスキャンしてください';
  }

  if (modal) {
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.style.setProperty('display', 'flex', 'important');
  }
  syncSuppleFabVisibility();

  try {
    if (typeof Html5Qrcode === 'undefined' && typeof window.__ensureExternalScript === 'function') {
      await window.__ensureExternalScript('https://unpkg.com/html5-qrcode', () => typeof Html5Qrcode !== 'undefined');
    }
    if (seq !== suppleScannerOpenSeq) return;
    if (!suppleHtml5QrScanner && typeof Html5Qrcode !== 'undefined') {
      suppleHtml5QrScanner = new Html5Qrcode("supple-barcode-reader");
    }
    if (suppleHtml5QrScanner) {
      try { await suppleHtml5QrScanner.stop(); } catch (_) { }
      if (seq !== suppleScannerOpenSeq) return;
      const config = {
        fps: 15,
        qrbox: { width: 250, height: 150 },
        aspectRatio: 1.0,
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.QR_CODE
        ]
      };
      await suppleHtml5QrScanner.start(
        { facingMode: "environment" },
        config,
        (decodedText) => onSuppleBarcodeScanned(decodedText),
        () => { }
      );
      if (seq !== suppleScannerOpenSeq) {
        try { await suppleHtml5QrScanner.stop(); } catch (_) { }
      }
    }
  } catch (err) {
    if (seq === suppleScannerOpenSeq && subtitle) {
      subtitle.textContent = 'カメラ未検出：下の入力欄から番号を入力できます';
    }
  }
}

async function closeSupplementBarcodeScanner() {
  suppleScannerOpenSeq++;
  suppleScannerBusy = false;
  const modal = document.getElementById('modal-supple-scanner');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    modal.style.setProperty('display', 'none', 'important');
  }
  if (suppleHtml5QrScanner) {
    try { await suppleHtml5QrScanner.stop(); } catch (e) { }
  }
  syncSuppleFabVisibility();
}

let suppleBarcodeLookupSeq = 0;

function setSuppleBarcodeLookupStatus(msg, type = 'info') {
  const el = document.getElementById('supple-barcode-lookup-status');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.classList.remove('hidden', 'text-cyan-300', 'text-emerald-300', 'text-amber-300', 'text-rose-400');
  if (type === 'success') el.classList.add('text-emerald-300');
  else if (type === 'warn') el.classList.add('text-amber-300');
  else if (type === 'error') el.classList.add('text-rose-400');
  else el.classList.add('text-cyan-300');
}

async function lookupSuppleOpenFoodFactsDirect(code) {
  const empty = { name: '', images: [] };
  const candidates = [code];
  if (code.length === 13 && code.startsWith('0')) candidates.push(code.slice(1));
  for (const c of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(
        'https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(c) + '.json?fields=product_name,product_name_ja,brands,image_front_url,image_front_small_url,image_url,image_small_url,image_packaging_url,image_packaging_small_url',
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (!resp.ok) continue;
      const json = await resp.json();
      if (json && json.status === 1 && json.product) {
        const p = json.product;
        const baseName = (p.product_name_ja || p.product_name || '').trim();
        const brand = (p.brands || '').split(',')[0].trim();
        let fullName = baseName;
        if (brand && baseName && !baseName.toLowerCase().includes(brand.toLowerCase())) {
          fullName = brand + ' ' + baseName;
        }
        const cleaned = (fullName || brand || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        const images = [
          p.image_front_small_url,
          p.image_small_url,
          p.image_front_url,
          p.image_url,
          p.image_packaging_small_url,
          p.image_packaging_url
        ].filter(Boolean);
        if (cleaned || images.length) return { name: cleaned, images };
      }
    } catch (_) { }
  }
  return empty;
}

const SUPPLE_MEDIA_WORKER_URL = 'https://dump-media.hatterisk3.workers.dev';
let suppleImageSearchSeq = 0;
let suppleImageCandidates = [];
let suppleImageImporting = false;

function isWeakSuppleProductName(name, code) {
  const s = String(name || '').replace(/\s+/g, '').trim();
  if (!s || s.length < 2) return true;
  if (code && s === code) return true;
  if (/^\d+$/.test(s)) return true;
  return false;
}

function normalizeSuppleRemoteImageUrl(url) {
  let u = String(url || '').trim();
  if (u.startsWith('//')) u = 'https:' + u;
  if (!/^https:\/\//i.test(u)) return '';
  u = u.replace('/i/j/', '/i/n/').replace(/\?resolution=2x$/i, '');
  if (u.length > 500) return '';
  return u;
}

function pushSuppleImageCandidate(list, seen, url, title) {
  const normalized = normalizeSuppleRemoteImageUrl(url);
  if (!normalized || seen.has(normalized) || list.length >= 8) return;
  seen.add(normalized);
  list.push({ url: normalized, title: String(title || '').replace(/\s+/g, ' ').trim() });
}

function hideSuppleImageResults() {
  suppleImageSearchSeq++;
  suppleImageCandidates = [];
  suppleImageImporting = false;
  const wrap = document.getElementById('supple-image-results');
  const grid = document.getElementById('supple-image-results-grid');
  if (grid) grid.innerHTML = '';
  if (wrap) wrap.classList.add('hidden');
}

function setSuppleImageResultsStatus(msg) {
  const el = document.getElementById('supple-image-results-status');
  if (el) el.textContent = msg || '';
}

function beginSuppleImageSearch() {
  const seq = ++suppleImageSearchSeq;
  suppleImageCandidates = [];
  suppleImageImporting = false;
  const wrap = document.getElementById('supple-image-results');
  const grid = document.getElementById('supple-image-results-grid');
  if (wrap) wrap.classList.remove('hidden');
  if (grid) grid.innerHTML = '';
  setSuppleImageResultsStatus('商品画像を検索しています...');
  return seq;
}

function renderSuppleImageCandidateGrid(images, seq) {
  if (seq != null && seq !== suppleImageSearchSeq) return;
  const wrap = document.getElementById('supple-image-results');
  const grid = document.getElementById('supple-image-results-grid');
  if (!wrap || !grid) return;
  suppleImageCandidates = Array.isArray(images) ? images.slice(0, 8) : [];
  wrap.classList.remove('hidden');
  if (!suppleImageCandidates.length) {
    grid.innerHTML = '';
    setSuppleImageResultsStatus('画像が見つかりませんでした。Google検索も使えます。');
    return;
  }
  grid.innerHTML = suppleImageCandidates.map((item, i) => {
    const title = escapeHtml(item.title || '商品画像');
    const src = escapeHtml(item.url);
    return '<button type="button" data-supple-img-idx="' + i + '" onclick="selectSuppleImageCandidate(' + i + ')" title="' + title + '" class="supple-img-candidate relative aspect-square rounded-xl overflow-hidden border-2 border-cyan-900/50 bg-white hover:border-cyan-300 active:scale-95 transition">'
      + '<img src="' + src + '" alt="' + title + '" class="w-full h-full object-contain" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentElement.remove()" />'
      + '<span class="supple-img-check hidden absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-emerald-500 text-white text-[10px] font-black items-center justify-center">✓</span>'
      + '</button>';
  }).join('');
  setSuppleImageResultsStatus('タップで写真に取り込みます（' + suppleImageCandidates.length + '件）');
  if (typeof wrap.scrollIntoView === 'function') {
    wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

async function fetchSuppleProductLookup(code, query) {
  let name = '';
  const images = [];
  const seen = new Set();
  if (typeof callAPI === 'function' && (code || query)) {
    try {
      const res = await callAPI('lookupJanProduct', {
        barcode: code,
        query: query,
        includeImages: true
      }, { silent: true, timeoutMs: 28000 });
      if (res && res.name && !isWeakSuppleProductName(res.name, code)) name = String(res.name).trim();
      const remote = res && Array.isArray(res.images) ? res.images : [];
      remote.forEach((item) => {
        if (!item) return;
        if (typeof item === 'string') pushSuppleImageCandidate(images, seen, item, name);
        else pushSuppleImageCandidate(images, seen, item.url || item.imageUrl, item.title || item.name || name);
      });
    } catch (_) { }
  }
  if (code && (!name || images.length === 0)) {
    const off = await lookupSuppleOpenFoodFactsDirect(code);
    if (!name && off.name && !isWeakSuppleProductName(off.name, code)) name = off.name;
    (off.images || []).forEach((url) => pushSuppleImageCandidate(images, seen, url, name));
  }
  return { name, images };
}

function applySuppleLookupName(foundName, opts) {
  if (!foundName) {
    setSuppleBarcodeLookupStatus('⚠️ 商品名が見つかりませんでした（画像があれば選択できます）', 'warn');
    return;
  }
  const nameEl = document.getElementById('supple-master-name');
  if (!nameEl) return;
  if (!nameEl.value.trim() || opts.overwrite) {
    nameEl.value = foundName;
    autoSelectSuppleCategoryFromName(foundName);
    setSuppleBarcodeLookupStatus('✅ 商品名を自動入力しました: ' + foundName, 'success');
  } else {
    setSuppleBarcodeLookupStatus('ℹ️ 取得候補: ' + foundName, 'info');
  }
}

async function lookupSuppleNameByBarcode(barcode, opts = {}) {
  const code = String(barcode || '').replace(/[^\dA-Za-z]/g, '').trim();
  if (!code) {
    if (opts.overwrite) setSuppleBarcodeLookupStatus('先にバーコード番号を入力してください', 'warn');
    return '';
  }
  const editId = (document.getElementById('supple-master-edit-id')?.value || '').trim();
  const dup = findSuppleMasterByBarcode(code, editId);
  if (dup) {
    setSuppleBarcodeLookupStatus('⚠️ このバーコードは「' + dup.name + '」で登録済みのため、登録できません', 'warn');
    return '';
  }
  const seq = ++suppleBarcodeLookupSeq;
  const imageSeq = beginSuppleImageSearch();
  setSuppleBarcodeLookupStatus('🔍 バーコードから商品を検索中...', 'info');

  const found = await fetchSuppleProductLookup(code, '');
  if (seq !== suppleBarcodeLookupSeq) return '';

  const currentCode = (document.getElementById('supple-master-barcode')?.value || '').replace(/[^\dA-Za-z]/g, '').trim();
  if (currentCode && currentCode !== code) return '';

  applySuppleLookupName(found.name, opts);
  renderSuppleImageCandidateGrid(found.images, imageSeq);
  return found.name || '';
}

async function searchSuppleProductImages() {
  const code = (document.getElementById('supple-master-barcode')?.value || '').replace(/[^\dA-Za-z]/g, '').trim();
  const name = (document.getElementById('supple-master-name')?.value || '').trim();
  if (code) {
    await lookupSuppleNameByBarcode(code, { overwrite: false });
    return;
  }
  if (!name) {
    alert('先にバーコード(JANコード)またはサプリ名を入力してください');
    return;
  }
  const imageSeq = beginSuppleImageSearch();
  const found = await fetchSuppleProductLookup('', name);
  renderSuppleImageCandidateGrid(found.images, imageSeq);
}

async function tryImportSuppleImageViaProxy(url) {
  const statusMsg = '選択した画像を写真に設定しました。登録ボタンで保存できます';
  if (SUPPLE_MEDIA_WORKER_URL) {
    const endpoint = SUPPLE_MEDIA_WORKER_URL.replace(/\/$/, '') + '/fetch-image?url=' + encodeURIComponent(url);
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
      const resp = await fetch(endpoint, controller ? { signal: controller.signal } : undefined);
      if (timer) clearTimeout(timer);
      if (resp.ok) {
        const blob = await resp.blob();
        if (blob && blob.size && blob.type && blob.type.indexOf('image/') === 0) {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('read'));
            reader.readAsDataURL(blob);
          });
          if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
            loadSuppleImageSrc(dataUrl, false, statusMsg);
            return true;
          }
        }
      }
    } catch (_) { }
  }
  if (typeof callAPI === 'function') {
    try {
      const res = await callAPI('fetchJanImage', { url: url }, { silent: true, timeoutMs: 20000 });
      if (res && res.success && typeof res.dataUrl === 'string' && res.dataUrl.startsWith('data:image/')) {
        loadSuppleImageSrc(res.dataUrl, false, statusMsg);
        return true;
      }
    } catch (_) { }
  }
  return false;
}

async function selectSuppleImageCandidate(index) {
  const item = suppleImageCandidates[index];
  if (!item || !item.url || suppleImageImporting) return;
  suppleImageImporting = true;
  document.querySelectorAll('.supple-img-candidate').forEach((btn) => {
    const on = Number(btn.getAttribute('data-supple-img-idx')) === index;
    btn.classList.toggle('border-emerald-400', on);
    btn.classList.toggle('ring-2', on);
    btn.classList.toggle('ring-emerald-400/70', on);
    btn.classList.toggle('border-cyan-900/50', !on);
    const mark = btn.querySelector('.supple-img-check');
    if (mark) {
      mark.classList.toggle('hidden', !on);
      mark.classList.toggle('flex', on);
    }
  });
  setSupplePasteStatus('選択した画像を取り込んでいます...', 'info');
  const imported = await tryImportSuppleImageViaProxy(item.url);
  if (!imported) {
    loadSuppleImageSrc(item.url, true, '選択した画像を写真に設定しました。登録ボタンで保存できます');
  }
  suppleImageImporting = false;
}

function onSuppleBarcodeScanned(barcode) {
  if (suppleScannerBusy) return;
  suppleScannerBusy = true;
  playSuppleBeep();
  closeSupplementBarcodeScanner();

  if (suppleCurrentScannerTarget === 'master') {
    document.getElementById('supple-master-barcode').value = barcode;
    const editId = (document.getElementById('supple-master-edit-id')?.value || '').trim();
    const dup = findSuppleMasterByBarcode(barcode, editId);
    if (dup) {
      setSuppleBarcodeLookupStatus('⚠️ このバーコードは「' + dup.name + '」で登録済みのため、登録できません', 'warn');
    } else {
      lookupSuppleNameByBarcode(barcode, { overwrite: false });
    }
  } else {
    const matched = findSuppleMasterByBarcode(barcode);
    if (matched) {
      selectSuppleForIntake(matched.id);
    } else {
      if (confirm('バーコード「' + barcode + '」に一致するサプリは未登録です。新しくサプリを登録しますか？')) {
        openSuppleMasterModal();
        document.getElementById('supple-master-barcode').value = barcode;
        lookupSuppleNameByBarcode(barcode, { overwrite: false });
      }
    }
  }
}

function submitSuppleManualBarcode() {
  const val = document.getElementById('supple-scanner-manual-input').value.trim();
  if (!val) { alert('バーコード番号を入力してください'); return; }
  onSuppleBarcodeScanned(val);
}

function openSuppleJanGoogleImageSearch() {
  const code = (document.getElementById('supple-master-barcode').value || '').trim();
  const name = (document.getElementById('supple-master-name').value || '').trim();
  const query = code || name;
  if (!query) {
    alert('先にバーコード(JANコード)またはサプリ名を入力してください');
    return;
  }
  const url = 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(query);
  window.open(url, '_blank', 'noopener,noreferrer');
}

function extractSuppleImageFromClipboardData(cd) {
  if (!cd) return false;
  if (cd.items) {
    for (const item of cd.items) {
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          loadSuppleImageBlob(file);
          return true;
        }
      }
    }
  }
  if (cd.files && cd.files.length > 0) {
    for (const file of cd.files) {
      if (file.type && file.type.startsWith('image/')) {
        loadSuppleImageBlob(file);
        return true;
      }
    }
  }
  const html = cd.getData ? cd.getData('text/html') : '';
  if (html) {
    const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (m && m[1]) {
      loadSuppleImageSrc(m[1], true);
      return true;
    }
  }
  const text = (cd.getData ? cd.getData('text/plain') : '').trim();
  if (text && (text.startsWith('data:image/') || /^https?:\/\/.+\.(png|jpe?g|webp|gif|bmp|avif)(\?.*)?$/i.test(text) || /^https?:\/\//i.test(text))) {
    loadSuppleImageSrc(text, true);
    return true;
  }
  return false;
}

function handleSuppleImagePaste(ev) {
  const cd = ev.clipboardData || window.clipboardData;
  const handled = extractSuppleImageFromClipboardData(cd);
  if (handled) {
    ev.preventDefault();
    const pasteZone = document.getElementById('supple-paste-zone');
    if (pasteZone) pasteZone.innerHTML = '';
    return;
  }
  ev.preventDefault();
  const pasteZone = document.getElementById('supple-paste-zone');
  if (pasteZone) pasteZone.innerHTML = '';
  setSupplePasteStatus('クリップボードに画像が見つかりませんでした。画像をコピーしてから貼り付けてください。', 'error');
}

function handleSupplePasteZoneInput(el) {
  if (!el) return;
  const img = el.querySelector('img');
  if (img && img.src) {
    loadSuppleImageSrc(img.src, true);
  }
  el.innerHTML = '';
}

async function pasteSuppleImageFromClipboard() {
  if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
    setSupplePasteStatus('このブラウザはボタン貼付に未対応です。Ctrl+V またはギャラリーをご利用ください。', 'info');
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find(t => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        loadSuppleImageBlob(blob);
        return;
      }
    }
    if (typeof navigator.clipboard.readText === 'function') {
      const txt = (await navigator.clipboard.readText() || '').trim();
      if (txt && (txt.startsWith('data:image/') || txt.startsWith('http://') || txt.startsWith('https://'))) {
        loadSuppleImageSrc(txt, true);
        return;
      }
    }
    setSupplePasteStatus('クリップボードに画像がありません。画像検索で画像をコピーしてください。', 'error');
  } catch (err) {
    setSupplePasteStatus('クリップボードの読み取りが許可されませんでした。', 'error');
  }
}

(function initSuppleModalPasteShortcut() {
  const modal = document.getElementById('modal-supple-master');
  if (!modal) return;
  modal.addEventListener('paste', function (ev) {
    if (ev.target && ev.target.id === 'supple-paste-zone') return;
    const cd = ev.clipboardData || window.clipboardData;
    if (!cd || !cd.items) return;
    for (const item of cd.items) {
      if (item.type && item.type.startsWith('image/')) {
        ev.preventDefault();
        const file = item.getAsFile();
        if (file) loadSuppleImageBlob(file);
        return;
      }
    }
  });
})();

// ==========================================
// 食事記録モーダル & 写真処理
// ==========================================
const MEAL_MAX_IMAGE_DIM = 640;
const MEAL_MAX_B64_LENGTH = 65000;
function initMealTypeSelector() {
  // 食事区分（朝食/昼食など）は廃止。時刻で判別できるため UI も生成しない
  const c = document.getElementById('meal-type-container');
  if (c) {
    c.innerHTML = '';
    const wrap = c.closest('div');
    if (wrap && wrap.querySelector && wrap.querySelector('#meal-type-container')) {
      const section = c.parentElement;
      if (section) section.classList.add('hidden');
    }
  }
  const hidden = document.getElementById('meal-input-type');
  if (hidden) hidden.value = '';
}

function selectMealType() { /* no-op: 食事区分廃止 */ }

function onMealTimeInputChange() {
  // 食事区分の自動切替は廃止
}

function onMealDateOrTimeChange() {
  onMealTimeInputChange();
  syncMealTimeSpanUi();
  renderMealRecentChips();
}

// 開始時刻を手動指定したか（true の間は終了時刻を動かしても開始を前回の食事へ戻さない）
var mealSpanStartManual = false;

function setMealEndDateTime(dateObj) {
  const dateEl = document.getElementById('meal-input-date');
  const timeEl = document.getElementById('meal-input-time');
  if (!dateObj || Number.isNaN(dateObj.getTime())) return;
  if (dateEl) dateEl.value = formatSuppleDateYmd(dateObj);
  if (timeEl) timeEl.value = String(dateObj.getHours()).padStart(2, '0') + ':' + String(dateObj.getMinutes()).padStart(2, '0');
  onMealDateOrTimeChange();
}

function setMealEndTimeNow() {
  setMealEndDateTime(new Date());
}

// 記録時刻（スパン有効時は終了時刻）を ±分ずらす
function shiftMealEndTime(deltaMin) {
  const date = String(document.getElementById('meal-input-date')?.value || '').trim() || getSuppleTodayStr(0);
  const time = normalizeSuppleTime(document.getElementById('meal-input-time')?.value) || getSuppleNowTimeStr();
  const baseMs = parseSuppleEventTimestampMs(date, time);
  const base = Number.isFinite(baseMs) ? baseMs : Date.now();
  setMealEndDateTime(new Date(base + (parseInt(deltaMin, 10) || 0) * 60000));
}

function onMealSpanStartChange() {
  const startTimeEl = document.getElementById('meal-input-time-start');
  const startDateEl = document.getElementById('meal-input-date-start');
  const dateEl = document.getElementById('meal-input-date');
  mealSpanStartManual = true;
  if (startDateEl && !String(startDateEl.value || '').trim() && startTimeEl && String(startTimeEl.value || '').trim()) {
    startDateEl.value = String((dateEl && dateEl.value) || '').trim() || getSuppleTodayStr(0);
  }
  syncMealTimeSpanUi();
}

// 'prev' = 前回の食事から / 数値 = 終了時刻の何分前から
function setMealSpanStartPreset(preset) {
  const startTimeEl = document.getElementById('meal-input-time-start');
  const startDateEl = document.getElementById('meal-input-date-start');
  if (preset === 'prev') {
    mealSpanStartManual = false;
    clearMealTimeSpanFields();
    syncMealTimeSpanUi({ forceResolve: true });
    return;
  }
  const min = parseInt(preset, 10);
  if (!Number.isFinite(min) || min <= 0) return;
  const date = String(document.getElementById('meal-input-date')?.value || '').trim() || getSuppleTodayStr(0);
  const time = normalizeSuppleTime(document.getElementById('meal-input-time')?.value) || getSuppleNowTimeStr();
  const endMs = parseSuppleEventTimestampMs(date, time);
  if (!Number.isFinite(endMs)) return;
  const st = new Date(endMs - min * 60000);
  mealSpanStartManual = true;
  if (startDateEl) startDateEl.value = formatSuppleDateYmd(st);
  if (startTimeEl) startTimeEl.value = String(st.getHours()).padStart(2, '0') + ':' + String(st.getMinutes()).padStart(2, '0');
  syncMealTimeSpanUi();
}

function setMealTimeSpanChecked(checked) {
  const spanEl = document.getElementById('meal-input-time-span');
  if (spanEl) spanEl.checked = !!checked;
}

function clearMealTimeSpanFields() {
  const startTimeEl = document.getElementById('meal-input-time-start');
  const startDateEl = document.getElementById('meal-input-date-start');
  if (startTimeEl) startTimeEl.value = '';
  if (startDateEl) startDateEl.value = '';
}

function onMealTimeSpanToggle() {
  const spanEl = document.getElementById('meal-input-time-span');
  if (spanEl && spanEl.checked) {
    const dateEl = document.getElementById('meal-input-date');
    const timeEl = document.getElementById('meal-input-time');
    // 入力済みの日時は上書きしない（空のときだけ現在値を入れる）
    if (dateEl && !String(dateEl.value || '').trim()) dateEl.value = getSuppleTodayStr(0);
    if (timeEl && !normalizeSuppleTime(timeEl.value)) timeEl.value = getSuppleNowTimeStr();
    mealSpanStartManual = false;
    clearMealTimeSpanFields();
    syncMealTimeSpanUi({ forceResolve: true });
    onMealTimeInputChange();
    return;
  }
  mealSpanStartManual = false;
  clearMealTimeSpanFields();
  syncMealTimeSpanUi();
}

function syncMealTimeSpanUi(opts) {
  const options = opts && typeof opts === 'object' ? opts : {};
  const spanEl = document.getElementById('meal-input-time-span');
  const hintEl = document.getElementById('meal-time-span-hint');
  const labelEl = document.getElementById('meal-time-field-label');
  const startTimeEl = document.getElementById('meal-input-time-start');
  const startDateEl = document.getElementById('meal-input-date-start');
  const dateEl = document.getElementById('meal-input-date');
  const timeEl = document.getElementById('meal-input-time');
  const editId = (document.getElementById('meal-edit-id')?.value || '').trim();
  const panelEl = document.getElementById('meal-span-panel');
  const checked = !!(spanEl && spanEl.checked);
  const setHint = (text, isError) => {
    if (!hintEl) return;
    hintEl.textContent = text;
    hintEl.classList.toggle('text-rose-300', !!isError);
    hintEl.classList.toggle('text-slate-400', !isError);
  };

  if (panelEl) panelEl.classList.toggle('hidden', !checked);
  if (labelEl) labelEl.textContent = checked ? '🕐 終了時刻' : '🕐 時刻';
  if (!checked) {
    mealSpanStartManual = false;
    clearMealTimeSpanFields();
    setHint('少しずつ摂取した時間帯として記録します', false);
    return null;
  }

  const date = String((dateEl && dateEl.value) || '').trim() || getSuppleTodayStr(0);
  const time = normalizeSuppleTime(timeEl && timeEl.value) || getSuppleNowTimeStr();
  let startTime = normalizeSuppleTime(startTimeEl && startTimeEl.value);
  let startDate = String((startDateEl && startDateEl.value) || '').trim();
  const endMs = parseSuppleEventTimestampMs(date, time);

  // 手動指定がない間は、終了時刻に合わせて「前回の食事・飲料」を開始に自動設定する
  const needAutoStart = !!options.forceResolve || !startTime || !mealSpanStartManual;
  if (needAutoStart) {
    const prev = findPreviousMealForTimeSpan(date, time, editId);
    if (prev) {
      startTime = intakeTimeOf(prev);
      startDate = String(prev.date || date);
    } else if (!startTime) {
      clearMealTimeSpanFields();
      setHint('前回の食事・飲料記録がありません。開始日時を入力してください', true);
      return null;
    }
  }
  if (!startDate) startDate = date;

  if (startTimeEl) startTimeEl.value = startTime;
  if (startDateEl) startDateEl.value = startDate;

  const startMs = parseSuppleEventTimestampMs(startDate, startTime);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    setHint('開始日時を正しく入力してください', true);
    return null;
  }
  if (startMs >= endMs) {
    setHint('開始は終了より前の時刻にしてください', true);
    return null;
  }

  const durMin = Math.max(0, Math.round((endMs - startMs) / 60000));
  const startLbl = (startDate !== date)
    ? (startDate.slice(5).replace('-', '/') + ' ' + startTime)
    : startTime;
  setHint(startLbl + ' 〜 ' + time + '（' + formatIntervalDurationJa(durMin) + '）' + (mealSpanStartManual ? '' : '・開始は前回の食事・飲料'), false);
  return { dateStart: startDate, timeStart: startTime, date, time, durationMin: durMin };
}

const MEAL_CONTENT_SLOT_MAX = 20;
const MEAL_RECENT_CHIP_LIMIT = 12;
const MEAL_TIME_RECOMMEND_SIGMA_MIN = 90;
const MEAL_TIME_RECOMMEND_NEAR_WINDOW_MIN = 120;
const MEAL_TIME_RECOMMEND_HALF_LIFE_DAYS = 30;
const MEAL_TIME_RECOMMEND_RECENCY_FLOOR = 0.15;
const MEAL_TIME_RECOMMEND_MIN_SCORE = 0.12;
var mealItemActiveSlotIndex = 0;
var mealRecentItemPresets = [];
var mealRecentChipMode = 'time';
var mealItemSlotComposing = false;
var mealItemSlotCompositionEndedAt = 0;

function normalizeMealItemKind(kind) {
  if (kind === 'drink') return 'drink';
  if (kind === 'dessert') return 'dessert';
  return 'food';
}

// 入力枠の区分。未選択（空配列）を許可する（記録時に選択必須）
function normalizeMealSlotKinds(raw) {
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw instanceof Set) list = Array.from(raw);
  else if (typeof raw === 'string' && raw) list = raw.split(',');
  const set = new Set(list.map((s) => String(s || '').trim()));
  return MEAL_ITEM_KIND_ORDER.filter((k) => set.has(k));
}

function normalizeMealItemSlot(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return {
      text: String(raw.text != null ? raw.text : (raw.value != null ? raw.value : '')),
      kinds: normalizeMealSlotKinds(raw.kinds != null ? raw.kinds : raw.kind)
    };
  }
  return { text: String(raw == null ? '' : raw), kinds: [] };
}

function readMealItemSlots() {
  const host = document.getElementById('meal-item-slots');
  if (!host) return [{ text: '', kinds: [] }];
  const rows = Array.from(host.querySelectorAll('[data-meal-item-row]'));
  if (!rows.length) return [{ text: '', kinds: [] }];
  return rows.map((row) => {
    const input = row.querySelector('.meal-item-slot-input');
    return {
      text: input ? input.value : '',
      kinds: normalizeMealSlotKinds(row.getAttribute('data-item-kinds'))
    };
  });
}

function setMealItemActiveSlot(index) {
  const n = Number(index);
  mealItemActiveSlotIndex = Number.isFinite(n) && n >= 0 ? n : 0;
}

function mealItemKindToggleHtml(index, kinds) {
  const ks = normalizeMealSlotKinds(kinds);
  const on = (k) => ks.indexOf(k) !== -1;
  const foodCls = on('food')
    ? 'bg-amber-600/90 text-white border-amber-400'
    : 'bg-black/30 text-slate-400 border-amber-900/40 hover:bg-amber-950/40 hover:text-amber-100';
  const drinkCls = on('drink')
    ? 'bg-sky-600/90 text-white border-sky-400'
    : 'bg-black/30 text-slate-400 border-sky-900/40 hover:bg-sky-950/40 hover:text-sky-100';
  const dessertCls = on('dessert')
    ? 'bg-pink-600/90 text-white border-pink-400'
    : 'bg-black/30 text-slate-400 border-pink-900/40 hover:bg-pink-950/40 hover:text-pink-100';
  return (
    '<div class="flex items-center shrink-0 rounded-xl overflow-hidden border border-slate-700/60" role="group" aria-label="項目の種類（複数選択可）">'
    + '<button type="button" onclick="setMealItemSlotKind(' + index + ', \'food\')" title="食事（複数選択可）"'
    + ' aria-pressed="' + (on('food') ? 'true' : 'false') + '"'
    + ' class="px-1.5 py-1.5 text-[10px] font-extrabold border-r border-slate-700/60 transition ' + foodCls + '">食事</button>'
    + '<button type="button" onclick="setMealItemSlotKind(' + index + ', \'drink\')" title="飲料（複数選択可）"'
    + ' aria-pressed="' + (on('drink') ? 'true' : 'false') + '"'
    + ' class="px-1.5 py-1.5 text-[10px] font-extrabold border-r border-slate-700/60 transition ' + drinkCls + '">飲料</button>'
    + '<button type="button" onclick="setMealItemSlotKind(' + index + ', \'dessert\')" title="デザート（複数選択可）"'
    + ' aria-pressed="' + (on('dessert') ? 'true' : 'false') + '"'
    + ' class="px-1.5 py-1.5 text-[10px] font-extrabold transition ' + dessertCls + '">デザート</button>'
    + '</div>'
  );
}

function renderMealItemSlots(slots, focusIndex = -1) {
  const host = document.getElementById('meal-item-slots');
  if (!host) return;
  const list = (Array.isArray(slots) && slots.length)
    ? slots.slice(0, MEAL_CONTENT_SLOT_MAX).map(normalizeMealItemSlot)
    : [{ text: '', kinds: [] }];
  const canRemove = list.length > 1;
  host.innerHTML = list.map((slot, i) => {
    const kinds = normalizeMealSlotKinds(slot.kinds);
    const kind = kinds[0] || '';
    const borderClass = kind === 'drink'
      ? 'border-sky-700/60 focus:border-sky-400'
      : (kind === 'dessert'
        ? 'border-pink-700/60 focus:border-pink-400'
        : (kind === 'food' ? 'border-amber-800/60 focus:border-amber-400' : 'border-slate-600/60 focus:border-amber-400'));
    const numClass = kind === 'drink' ? 'text-sky-400/80' : (kind === 'dessert' ? 'text-pink-400/80' : (kind === 'food' ? 'text-amber-400/80' : 'text-slate-400/80'));
    const placeholder = kind === 'drink'
      ? (i === 0 ? '例: 水' : '例: ブラックコーヒー')
      : (kind === 'dessert'
        ? (i === 0 ? '例: ヨーグルト' : '例: チョコ')
        : (i === 0 ? '例: 鶏むね肉' : '例: 味噌汁'));
    return (
      '<div class="flex items-center gap-1.5" data-meal-item-row data-item-kinds="' + kinds.join(',') + '">'
      + '<span class="w-5 text-center text-[10px] font-black ' + numClass + ' shrink-0">' + (i + 1) + '</span>'
      + '<input type="text" data-slot-index="' + i + '" value="' + escapeHtml(slot.text) + '"'
      + ' placeholder="' + placeholder + '"'
      + ' enterkeyhint="next" autocomplete="off"'
      + ' class="meal-item-slot-input flex-1 min-w-0 px-3 py-2.5 rounded-2xl bg-black/40 border ' + borderClass + ' text-sm text-white placeholder-slate-500 focus:outline-hidden transition-all"'
      + ' onfocus="setMealItemActiveSlot(' + i + ')"'
      + ' oncompositionstart="onMealItemSlotCompositionStart()"'
      + ' oncompositionend="onMealItemSlotCompositionEnd()"'
      + ' onkeydown="onMealItemSlotKeydown(event, ' + i + ')" />'
      + mealItemKindToggleHtml(i, kinds)
      + '<button type="button" onclick="removeMealItemSlot(' + i + ')" title="この枠を削除"'
      + ' class="' + (canRemove ? '' : 'invisible') + ' w-8 h-8 rounded-xl text-slate-400 hover:text-rose-300 hover:bg-rose-950/50 shrink-0">✕</button>'
      + '</div>'
    );
  }).join('');
  const addBtn = document.getElementById('meal-btn-add-slot');
  if (addBtn) addBtn.classList.toggle('hidden', list.length >= MEAL_CONTENT_SLOT_MAX);
  if (focusIndex >= 0) {
    setMealItemActiveSlot(focusIndex);
    const input = host.querySelector('[data-slot-index="' + focusIndex + '"]');
    if (input) {
      try { input.focus({ preventScroll: false }); } catch (_) { try { input.focus(); } catch (__) { } }
    }
  }
}

function setMealItemSlotKind(index, kind) {
  const slots = readMealItemSlots();
  if (!slots[index]) return;
  // 複数選択トグル: 押した区分をON/OFF（全部OFF=未選択も可）
  const target = normalizeMealItemKind(kind);
  const set = new Set(normalizeMealSlotKinds(slots[index].kinds));
  if (set.has(target)) set.delete(target);
  else set.add(target);
  slots[index].kinds = normalizeMealSlotKinds(set);
  const current = document.querySelector('#meal-item-slots [data-slot-index="' + index + '"]');
  if (current) slots[index].text = current.value;
  setMealAiClassifyStatus('');
  renderMealItemSlots(slots, index);
}

function addMealItemSlot(focusNew = true) {
  const slots = readMealItemSlots();
  if (slots.length >= MEAL_CONTENT_SLOT_MAX) return -1;
  slots.push({ text: '', kinds: [] });
  const nextIndex = slots.length - 1;
  renderMealItemSlots(slots, focusNew ? nextIndex : -1);
  return nextIndex;
}

function removeMealItemSlot(index) {
  const slots = readMealItemSlots();
  if (slots.length <= 1) {
    renderMealItemSlots([{ text: '', kinds: slots[0] ? slots[0].kinds : [] }], 0);
    return;
  }
  slots.splice(index, 1);
  renderMealItemSlots(slots, Math.min(index, slots.length - 1));
}

function onMealItemSlotCompositionStart() { mealItemSlotComposing = true; }
function onMealItemSlotCompositionEnd() { mealItemSlotComposing = false; mealItemSlotCompositionEndedAt = Date.now(); }

function onMealItemSlotKeydown(ev, index) {
  if (!ev) return;
  // 変換中の確定Enterは無視。Android日本語IMEは非compositionでも keyCode=229 の Enter が来るため、
  // keyCode=229 だけでは弾かず、composition 状態と compositionend 直後だけを除外する。
  if (ev.isComposing || mealItemSlotComposing) return;
  const isEnter = ev.key === 'Enter' || ev.keyCode === 13;
  if (!isEnter) return;
  if (Date.now() - mealItemSlotCompositionEndedAt < 80) return;
  ev.preventDefault();
  ev.stopPropagation();

  const slots = readMealItemSlots();
  const current = document.querySelector('#meal-item-slots [data-slot-index="' + index + '"]');
  if (current && slots[index]) slots[index].text = current.value;
  const currentText = String((slots[index] && slots[index].text) || '').trim();

  if (!currentText) {
    focusMealNoteInput();
    return;
  }
  if (index >= slots.length - 1) {
    if (slots.length >= MEAL_CONTENT_SLOT_MAX) {
      focusMealNoteInput();
      return;
    }
    // 改行で増える枠も未選択から開始（直前の種類は引き継がない）
    slots.push({ text: '', kinds: [] });
    renderMealItemSlots(slots, index + 1);
    return;
  }
  setMealItemActiveSlot(index + 1);
  const next = document.querySelector('#meal-item-slots [data-slot-index="' + (index + 1) + '"]');
  if (next) {
    try { next.focus(); } catch (_) { }
  } else {
    focusMealNoteInput();
  }
}

function collectMealItemsByKind() {
  const foodItems = [];
  const drinkItems = [];
  const dessertItems = [];
  const unassignedItems = [];
  readMealItemSlots().forEach((slot) => {
    const text = String(slot.text || '').trim();
    if (!text) return;
    const kinds = normalizeMealSlotKinds(slot.kinds);
    if (!kinds.length) unassignedItems.push(text);
    if (kinds.indexOf('food') !== -1) foodItems.push(text);
    if (kinds.indexOf('drink') !== -1) drinkItems.push(text);
    if (kinds.indexOf('dessert') !== -1) dessertItems.push(text);
  });
  return { foodItems, drinkItems, dessertItems, unassignedItems };
}

function collectMealContentItems() { return collectMealItemsByKind().foodItems; }
function collectMealDrinkItems() { return collectMealItemsByKind().drinkItems; }
function collectMealDessertItems() { return collectMealItemsByKind().dessertItems; }

function buildMealItemSlotsFromParts(foodItems, drinkItems, dessertItems) {
  // 同一名称が複数区分にある場合は1枠にまとめ、区分を複数ONにする
  const slots = [];
  const byKey = new Map();
  const add = (list, kind) => {
    (Array.isArray(list) ? list : []).forEach((text) => {
      const t = String(text || '').trim();
      if (!t) return;
      const key = mealItemNameKey(t);
      const hit = key ? byKey.get(key) : null;
      if (hit) {
        if (hit.kinds.indexOf(kind) === -1) hit.kinds = normalizeMealItemKinds(hit.kinds.concat(kind));
        return;
      }
      const slot = { text: t, kinds: [kind] };
      slots.push(slot);
      if (key) byKey.set(key, slot);
    });
  };
  add(foodItems, 'food');
  add(drinkItems, 'drink');
  add(dessertItems, 'dessert');
  return slots.length ? slots : [{ text: '', kinds: [] }];
}

// 互換ラッパー（旧呼び出しがあっても統一枠へ）
function renderMealContentSlots(values, focusIndex = -1) {
  const slots = (Array.isArray(values) ? values : ['']).map((v) => normalizeMealItemSlot(
    (v && typeof v === 'object') ? v : { text: v, kind: 'food' }
  ));
  renderMealItemSlots(slots, focusIndex);
}
function renderMealDrinkSlots() { /* 統一枠へ移行済み */ }
function addMealContentSlot(focusNew = true) { return addMealItemSlot(focusNew); }
function addMealDrinkSlot(focusNew = true) { return addMealItemSlot(focusNew); }

function focusMealNoteInput() {
  const note = document.getElementById('meal-input-note');
  if (!note) return;
  try { note.focus(); } catch (_) { }
  try {
    const len = String(note.value || '').length;
    note.setSelectionRange(len, len);
  } catch (_) { }
}

function resolveMealHistoryTargetIndex(slots, activeIndex) {
  const list = Array.isArray(slots) ? slots : [];
  let target = activeIndex;
  if (!Number.isFinite(target) || target < 0 || target >= Math.max(list.length, 1)) target = 0;
  if (list.length && String((list[target] && list[target].text) || '').trim()) {
    const emptyFromActive = list.findIndex((v, i) => i >= target && !String((v && v.text) || '').trim());
    if (emptyFromActive >= 0) return emptyFromActive;
    const emptyAny = list.findIndex((v) => !String((v && v.text) || '').trim());
    if (emptyAny >= 0) return emptyAny;
    return list.length; // append new slot
  }
  return target;
}

function parseSuppleTimeToMinutes(timeStr) {
  const norm = normalizeSuppleTime(timeStr);
  if (!norm) return NaN;
  const parts = norm.split(':');
  return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
}

function circularMinutesDiff(minA, minB) {
  if (!Number.isFinite(minA) || !Number.isFinite(minB)) return NaN;
  const d = ((minA - minB) % 1440 + 1440) % 1440;
  return d > 720 ? 1440 - d : d;
}

function mealCircularDistanceToTargetMinutes(meal, targetMin) {
  if (!Number.isFinite(targetMin)) return NaN;
  const endTime = intakeTimeOf(meal);
  const endMin = parseSuppleTimeToMinutes(endTime);
  if (!Number.isFinite(endMin)) return NaN;
  const startTime = mealTimeStartOf(meal);
  if (startTime) {
    const startMin = parseSuppleTimeToMinutes(startTime);
    const startMs = parseSuppleEventTimestampMs(mealDateStartOf(meal), startTime);
    const endMs = parseSuppleEventTimestampMs(meal && meal.date, endTime);
    if (Number.isFinite(startMin) && Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      const durMin = (endMs - startMs) / 60000;
      if (durMin <= 720) {
        const offset = ((targetMin - startMin) % 1440 + 1440) % 1440;
        if (offset <= durMin) return 0;
        return Math.min(circularMinutesDiff(targetMin, startMin), circularMinutesDiff(targetMin, endMin));
      }
    }
  }
  return circularMinutesDiff(targetMin, endMin);
}

function getMealModalTargetTimeStr() {
  return normalizeSuppleTime(document.getElementById('meal-input-time')?.value) || getSuppleNowTimeStr();
}

function buildMealRecentItemPresets(meals, opts) {
  const options = opts && typeof opts === 'object' ? opts : {};
  const mode = options.mode === 'recent' ? 'recent' : 'time';
  const targetTime = normalizeSuppleTime(options.targetTime) || getSuppleNowTimeStr();
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const limit = Math.max(1, parseInt(options.limit, 10) || MEAL_RECENT_CHIP_LIMIT);
  const list = Array.isArray(meals) ? meals : [];
  const kindMaster = buildMealItemKindMasterFromMeals(list);
  const targetMin = parseSuppleTimeToMinutes(targetTime);
  const stats = new Map();

  for (const m of list) {
    if (!m) continue;
    const sortKey = suppleIntakeSortKey(m);
    let eventMs = parseSuppleEventTimestampMs(m.date, intakeTimeOf(m) || '12:00');
    if (!Number.isFinite(eventMs) && m.createdAt) {
      const parsed = Date.parse(m.createdAt);
      if (Number.isFinite(parsed)) eventMs = parsed;
    }
    const daysAgo = Number.isFinite(eventMs) ? Math.max(0, (nowMs - eventMs) / 86400000) : NaN;
    const recencyWeight = Number.isFinite(daysAgo)
      ? (MEAL_TIME_RECOMMEND_RECENCY_FLOOR + (1 - MEAL_TIME_RECOMMEND_RECENCY_FLOOR) * Math.pow(0.5, daysAgo / MEAL_TIME_RECOMMEND_HALF_LIFE_DAYS))
      : 0.5;
    const diffMin = Number.isFinite(targetMin) ? mealCircularDistanceToTargetMinutes(m, targetMin) : NaN;
    const timeWeight = Number.isFinite(diffMin)
      ? Math.exp(-0.5 * Math.pow(diffMin / MEAL_TIME_RECOMMEND_SIGMA_MIN, 2))
      : 0;

    const mealSeen = new Map();
    const collectParts = (parts, fallbackKind) => {
      for (const part of parts) {
        const text = String(part || '').trim();
        const key = mealItemNameKey(text);
        if (!text || !key || mealSeen.has(key)) continue;
        mealSeen.set(key, { text, fallbackKind });
      }
    };
    collectParts(mealFoodItemsOf(m), 'food');
    collectParts(mealDrinkItemsOf(m), 'drink');
    collectParts(mealDessertItemsOf(m), 'dessert');

    mealSeen.forEach(({ text, fallbackKind }, key) => {
      let entry = stats.get(key);
      if (!entry) {
        const kinds = kindMaster.has(key) ? kindMaster.get(key) : [fallbackKind];
        entry = {
          key,
          text,
          kinds: normalizeMealItemKinds(kinds),
          latestSortKey: '',
          totalCount: 0,
          nearCount: 0,
          timeScore: 0,
          recentScore: 0
        };
        stats.set(key, entry);
      }
      entry.totalCount += 1;
      entry.recentScore += recencyWeight;
      entry.timeScore += timeWeight * recencyWeight;
      if (Number.isFinite(diffMin) && diffMin <= MEAL_TIME_RECOMMEND_NEAR_WINDOW_MIN) {
        entry.nearCount += 1;
      }
      if (!entry.latestSortKey || sortKey > entry.latestSortKey) {
        entry.latestSortKey = sortKey;
        entry.text = text;
      }
    });
  }

  const compareRecentDesc = (a, b) => (a.latestSortKey < b.latestSortKey ? 1 : a.latestSortKey > b.latestSortKey ? -1 : 0);
  const allEntries = Array.from(stats.values());

  if (mode === 'recent' || !Number.isFinite(targetMin)) {
    allEntries.sort(compareRecentDesc);
    const presets = allEntries.slice(0, limit).map((e) => ({
      text: e.text,
      kinds: e.kinds,
      nearCount: e.nearCount,
      totalCount: e.totalCount,
      timeScore: e.timeScore,
      matchedTime: false
    }));
    return { presets, matchedCount: 0, mode: 'recent', targetTime };
  }

  const timeMatched = [];
  const fallbackRecent = [];
  for (const e of allEntries) {
    if (e.nearCount > 0 || e.timeScore >= MEAL_TIME_RECOMMEND_MIN_SCORE) {
      timeMatched.push(e);
    } else {
      fallbackRecent.push(e);
    }
  }

  timeMatched.sort((a, b) => {
    const scoreDiff = b.timeScore - a.timeScore;
    if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
    if (b.nearCount !== a.nearCount) return b.nearCount - a.nearCount;
    const recentDiff = b.recentScore - a.recentScore;
    if (Math.abs(recentDiff) > 1e-9) return recentDiff;
    return compareRecentDesc(a, b);
  });
  fallbackRecent.sort(compareRecentDesc);

  const presets = timeMatched.slice(0, limit).map((e) => ({
    text: e.text,
    kinds: e.kinds,
    nearCount: e.nearCount,
    totalCount: e.totalCount,
    timeScore: e.timeScore,
    matchedTime: true
  }));
  const matchedCount = presets.length;
  if (presets.length < limit) {
    for (const e of fallbackRecent.slice(0, limit - presets.length)) {
      presets.push({
        text: e.text,
        kinds: e.kinds,
        nearCount: e.nearCount,
        totalCount: e.totalCount,
        timeScore: e.timeScore,
        matchedTime: false
      });
    }
  }
  return { presets, matchedCount, mode: 'time', targetTime };
}

function setMealRecentChipMode(mode) {
  mealRecentChipMode = (mode === 'recent') ? 'recent' : 'time';
  renderMealRecentChips();
}

function renderMealRecentChips() {
  const wrap = document.getElementById('meal-recent-wrap');
  const chips = document.getElementById('meal-recent-chips');
  if (!wrap || !chips) return;
  const result = buildMealRecentItemPresets(suppleMeals, {
    mode: mealRecentChipMode,
    targetTime: getMealModalTargetTimeStr(),
    nowMs: Date.now(),
    limit: MEAL_RECENT_CHIP_LIMIT
  });
  const presets = result.presets;
  mealRecentItemPresets = presets;

  const labelEl = document.getElementById('meal-recent-label');
  if (labelEl) {
    if (mealRecentChipMode === 'time' && result.matchedCount > 0) {
      labelEl.textContent = result.targetTime + '頃によく食べる項目（空いている枠へ）';
    } else if (mealRecentChipMode === 'time') {
      labelEl.textContent = result.targetTime + '頃の履歴がないため最近の項目を表示';
    } else {
      labelEl.textContent = '最近の項目から入力（空いている枠へ）';
    }
  }

  const timeBtn = document.getElementById('meal-recent-mode-time');
  const recentBtn = document.getElementById('meal-recent-mode-recent');
  const activeCls = 'px-2 py-0.5 text-[10px] font-extrabold bg-amber-600/85 text-white transition';
  const inactiveCls = 'px-2 py-0.5 text-[10px] font-bold bg-black/30 text-slate-400 hover:text-slate-200 transition';
  if (timeBtn) {
    timeBtn.className = (mealRecentChipMode === 'time' ? activeCls : inactiveCls) + ' border-r border-slate-700/60';
    timeBtn.setAttribute('aria-pressed', mealRecentChipMode === 'time' ? 'true' : 'false');
  }
  if (recentBtn) {
    recentBtn.className = mealRecentChipMode === 'recent' ? activeCls : inactiveCls;
    recentBtn.setAttribute('aria-pressed', mealRecentChipMode === 'recent' ? 'true' : 'false');
  }

  if (!presets.length) {
    wrap.classList.add('hidden');
    chips.innerHTML = '';
    return;
  }
  wrap.classList.remove('hidden');
  chips.innerHTML = presets.map((preset, idx) => {
    const kind = normalizeMealItemKinds(preset.kinds)[0];
    const colorCls = kind === 'drink'
      ? 'bg-sky-950/70 hover:bg-sky-900/80 border-sky-600/55 text-sky-50'
      : (kind === 'dessert'
        ? 'bg-pink-950/70 hover:bg-pink-900/80 border-pink-600/55 text-pink-50'
        : 'bg-amber-950/70 hover:bg-amber-900/80 border-amber-700/55 text-amber-50');
    const dimCls = (mealRecentChipMode === 'time' && !preset.matchedTime) ? ' opacity-75 hover:opacity-100' : '';
    const countBadge = (mealRecentChipMode === 'time' && preset.matchedTime && preset.nearCount >= 2)
      ? '<span class="opacity-65 text-[10px] shrink-0">×' + preset.nearCount + '</span>'
      : '';
    const titleText = (mealRecentChipMode === 'time' && preset.matchedTime)
      ? (result.targetTime + '頃の記録 ' + preset.nearCount + '回（全体 ' + preset.totalCount + '回）')
      : ((mealRecentChipMode === 'time')
        ? ('最近の記録から補完（全体 ' + preset.totalCount + '回）')
        : ('最近の記録（全体 ' + preset.totalCount + '回）'));
    return (
      '<button type="button" onclick="applyRecentMealItem(' + idx + ')" title="' + escapeHtml(titleText) + '"'
      + ' class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold max-w-[12rem] active:scale-95 transition ' + colorCls + dimCls + '">'
      + '<span class="truncate">' + escapeHtml(preset.text) + '</span>'
      + countBadge
      + '</button>'
    );
  }).join('');
}

function renderMealRecentDrinkChips() { renderMealRecentChips(); }

function applyRecentMealItem(idx) {
  const preset = mealRecentItemPresets[idx];
  if (!preset || !preset.text) return;
  const slots = readMealItemSlots();
  let target = resolveMealHistoryTargetIndex(slots, mealItemActiveSlotIndex);
  if (target >= slots.length) {
    if (slots.length >= MEAL_CONTENT_SLOT_MAX) {
      target = slots.length - 1;
    } else {
      slots.push({ text: '', kinds: normalizeMealItemKinds(preset.kinds) });
      target = slots.length - 1;
    }
  }
  slots[target] = { text: preset.text, kinds: normalizeMealItemKinds(preset.kinds) };
  renderMealItemSlots(slots, target);
}

function applyRecentDrinkItem(idx) { applyRecentMealItem(idx); }

function applyRecentMealPreset(idx) {
  // 互換: 旧呼び出しがあっても品目チップとして扱う
  applyRecentMealItem(idx);
}

function setMealPhotoStatus(msg, type = 'info') {
  const el = document.getElementById('meal-photo-status');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.classList.remove('hidden', 'text-amber-300', 'text-emerald-300', 'text-rose-400');
  if (type === 'success') el.classList.add('text-emerald-300');
  else if (type === 'error') el.classList.add('text-rose-400');
  else el.classList.add('text-amber-300');
}

function applyMealPhotoDataUrl(src, statusMsg = '') {
  const hidden = document.getElementById('meal-photo-data');
  const preview = document.getElementById('meal-photo-preview');
  const placeholder = document.getElementById('meal-photo-placeholder');
  const clearBtn = document.getElementById('meal-btn-clear-photo');
  if (hidden) hidden.value = src || '';
  if (preview) {
    preview.src = src || '';
    preview.classList.toggle('hidden', !src);
  }
  if (placeholder) placeholder.classList.toggle('hidden', !!src);
  if (clearBtn) clearBtn.classList.toggle('hidden', !src);
  setMealPhotoStatus(statusMsg, statusMsg ? 'success' : 'info');
}

function clearMealPhoto() {
  const cam = document.getElementById('meal-photo-camera');
  const gal = document.getElementById('meal-photo-gallery');
  if (cam) cam.value = '';
  if (gal) gal.value = '';
  applyMealPhotoDataUrl('', '');
}

function resizeAndApplyMealImage(img) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) return false;
  let maxDim = MEAL_MAX_IMAGE_DIM;
  let quality = 0.82;
  let b64 = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    let outW = origW;
    let outH = origH;
    if (origW >= origH && origW > maxDim) {
      outW = maxDim;
      outH = Math.max(1, Math.round((origH * maxDim) / origW));
    } else if (origH > origW && origH > maxDim) {
      outH = maxDim;
      outW = Math.max(1, Math.round((origW * maxDim) / origH));
    }
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);
    b64 = canvas.toDataURL('image/jpeg', quality);
    if (b64.length <= MEAL_MAX_B64_LENGTH) break;
    if (quality > 0.5) quality = Math.max(0.45, quality - 0.15);
    else maxDim = Math.max(240, Math.round(maxDim * 0.8));
  }
  applyMealPhotoDataUrl(b64, '写真を設定しました');
  return true;
}

function loadMealImageBlob(blob) {
  if (!blob) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    loadMealImageSrc(e.target.result, false);
  };
  reader.readAsDataURL(blob);
}

function loadMealImageSrc(src, allowUrlFallback = true) {
  if (!src) return;
  const img = new Image();
  if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
  const isRemote = src.startsWith('http://') || src.startsWith('https://');
  img.onload = function () {
    try {
      if (resizeAndApplyMealImage(img)) return;
    } catch (_) { }
    if (allowUrlFallback && isRemote) applyMealPhotoDataUrl(src, '写真を設定しました');
    else setMealPhotoStatus('画像の変換に失敗しました', 'error');
  };
  img.onerror = function () {
    if (allowUrlFallback && isRemote) applyMealPhotoDataUrl(src, '写真を設定しました');
    else setMealPhotoStatus('画像の読み込みに失敗しました', 'error');
  };
  img.src = src;
}

function handleMealPhotoUpload(ev) {
  const file = ev && ev.target && ev.target.files && ev.target.files[0];
  if (!file) return;
  loadMealImageBlob(file);
}

async function pasteMealImageFromClipboard() {
  if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
    setMealPhotoStatus('このブラウザはボタン貼付に未対応です。Ctrl+V または画像選択をご利用ください。', 'info');
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        loadMealImageBlob(blob);
        return;
      }
    }
    if (typeof navigator.clipboard.readText === 'function') {
      const txt = (await navigator.clipboard.readText() || '').trim();
      if (txt && (txt.startsWith('data:image/') || txt.startsWith('http://') || txt.startsWith('https://'))) {
        loadMealImageSrc(txt, true);
        return;
      }
    }
    setMealPhotoStatus('クリップボードに画像が見つかりませんでした。', 'error');
  } catch (_) {
    setMealPhotoStatus('クリップボードの読み取りが許可されませんでした。', 'error');
  }
}

function openSuppleMealPhotoPreview(mealId, ev) {
  if (ev) ev.stopPropagation();
  const meal = suppleMeals.find((m) => m.id === String(mealId || ''));
  if (!meal || !meal.photo) return;
  if (typeof openDumpImageModal === 'function') {
    openDumpImageModal(meal.photo);
  } else {
    window.open(meal.photo, '_blank', 'noopener,noreferrer');
  }
}

function collectMealItemsFromHistorySelection() {
  const selectedKeys = Array.from(suppleHistorySelectedIds).filter(isSuppleMealItemSelectionKey);
  if (!selectedKeys.length) return null;
  const resolved = selectedKeys.map(resolveSuppleMealItemSelection).filter(Boolean);
  if (!resolved.length) return null;
  resolved.sort((a, b) => {
    const ka = String(a.meal.date || '') + '|' + (intakeTimeOf(a.meal) || '') + '|' + String(a.meal.createdAt || '') + '|' + a.kind + '|' + a.index;
    const kb = String(b.meal.date || '') + '|' + (intakeTimeOf(b.meal) || '') + '|' + String(b.meal.createdAt || '') + '|' + b.kind + '|' + b.index;
    return ka < kb ? 1 : ka > kb ? -1 : 0;
  });
  const foodItems = [];
  const drinkItems = [];
  const dessertItems = [];
  const seen = new Set();
  resolved.forEach((hit) => {
    const prefix = hit.kind === 'drink' ? 'd:' : (hit.kind === 'dessert' ? 's:' : 'f:');
    const dedupeKey = prefix + mealItemNameKey(hit.text);
    if (!hit.text || seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    if (hit.kind === 'drink') drinkItems.push(hit.text);
    else if (hit.kind === 'dessert') dessertItems.push(hit.text);
    else foodItems.push(hit.text);
  });
  return {
    selectedCount: selectedKeys.length,
    uniqueCount: foodItems.length + drinkItems.length + dessertItems.length,
    foodItems,
    drinkItems,
    dessertItems
  };
}

function recordMealFromHistorySelection() {
  const packed = collectMealItemsFromHistorySelection();
  if (!packed) return;
  if (!packed.foodItems.length && !packed.drinkItems.length && !packed.dessertItems.length) {
    alert('選択した履歴に食事・飲料・デザートの内容がありません');
    return;
  }
  openMealModal({
    foodItems: packed.foodItems,
    drinkItems: packed.drinkItems,
    dessertItems: packed.dessertItems,
    selectedCount: packed.selectedCount,
    fromHistory: true
  });
}

function openMealModal(opts) {
  const options = opts && typeof opts === 'object' ? opts : {};
  closeSuppleFabMenu();
  initMealTypeSelector();
  const editEl = document.getElementById('meal-edit-id');
  const titleEl = document.getElementById('meal-modal-title');
  const subEl = document.getElementById('meal-modal-subtitle');
  const submitBtn = document.getElementById('meal-btn-submit');
  const delBtn = document.getElementById('meal-btn-delete-record');
  const dateEl = document.getElementById('meal-input-date');
  const timeEl = document.getElementById('meal-input-time');
  const noteEl = document.getElementById('meal-input-note');

  const foodItems = Array.isArray(options.foodItems)
    ? options.foodItems.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const drinkItems = Array.isArray(options.drinkItems)
    ? options.drinkItems.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const dessertItems = Array.isArray(options.dessertItems)
    ? options.dessertItems.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const fromHistory = !!options.fromHistory;
  const selectedCount = Math.max(0, parseInt(options.selectedCount, 10) || 0);
  const uniqueCount = foodItems.length + drinkItems.length + dessertItems.length;

  if (editEl) editEl.value = '';
  if (titleEl) titleEl.textContent = fromHistory ? '食事・飲料の再記録' : '食事・飲料の記録';
  if (subEl) {
    if (fromHistory) {
      subEl.textContent = selectedCount > uniqueCount
        ? ('選択 ' + selectedCount + '項目 → 重複除外で ' + uniqueCount + '項目（日時は現在）')
        : (uniqueCount + '項目を現在時刻で記録します');
    } else {
      subEl.textContent = '日時・項目・メモを入力（Enterで次枠）';
    }
  }
  if (submitBtn) submitBtn.textContent = '✓ 記録する';
  if (delBtn) delBtn.classList.add('hidden');
  if (dateEl) dateEl.value = getSuppleTodayStr(0);
  if (timeEl) timeEl.value = getSuppleNowTimeStr();
  setMealTimeSpanChecked(false);
  clearMealTimeSpanFields();
  syncMealTimeSpanUi();
  renderMealItemSlots(buildMealItemSlotsFromParts(foodItems, drinkItems, dessertItems));
  if (noteEl) noteEl.value = '';
  clearMealPhoto();
  setMealAiClassifyStatus('');
  setMealSubmitBusy(false);
  mealRecentChipMode = 'time';
  renderMealRecentChips();
  showSuppleSheetModal('modal-supple-meal');
}

function openMealEditModal(mealId, ev) {
  if (ev) ev.stopPropagation();
  const meal = suppleMeals.find((m) => m.id === String(mealId || ''));
  if (!meal) return;
  initMealTypeSelector();

  const editEl = document.getElementById('meal-edit-id');
  const titleEl = document.getElementById('meal-modal-title');
  const subEl = document.getElementById('meal-modal-subtitle');
  const submitBtn = document.getElementById('meal-btn-submit');
  const delBtn = document.getElementById('meal-btn-delete-record');
  const dateEl = document.getElementById('meal-input-date');
  const timeEl = document.getElementById('meal-input-time');
  const noteEl = document.getElementById('meal-input-note');

  if (editEl) editEl.value = meal.id;
  if (titleEl) titleEl.textContent = '食事・飲料の編集';
  if (subEl) subEl.textContent = '日時・項目・メモを変更できます';
  if (submitBtn) submitBtn.textContent = '✓ 更新する';
  if (delBtn) delBtn.classList.remove('hidden');
  if (dateEl) dateEl.value = meal.date || getSuppleTodayStr(0);
  if (timeEl) timeEl.value = intakeTimeOf(meal) || getSuppleNowTimeStr();
  // normalize 経由で旧飲料データを drinkItems 側へ寄せてから枠を作る
  const editMeal = normalizeSuppleMeal(meal) || meal;
  const editStart = mealTimeStartOf(editMeal);
  if (editStart) {
    setMealTimeSpanChecked(true);
    mealSpanStartManual = true; // 保存済みの開始時刻を勝手に前回の食事へ戻さない
    const startTimeEl = document.getElementById('meal-input-time-start');
    const startDateEl = document.getElementById('meal-input-date-start');
    if (startTimeEl) startTimeEl.value = editStart;
    if (startDateEl) startDateEl.value = mealDateStartOf(editMeal);
    syncMealTimeSpanUi();
  } else {
    setMealTimeSpanChecked(false);
    clearMealTimeSpanFields();
    syncMealTimeSpanUi();
  }
  renderMealItemSlots(buildMealItemSlotsFromParts(
    mealFoodItemsOf(editMeal),
    mealDrinkItemsOf(editMeal),
    mealDessertItemsOf(editMeal)
  ));
  if (noteEl) noteEl.value = editMeal.note || meal.note || '';
  clearMealPhoto();
  if (meal.photo) applyMealPhotoDataUrl(meal.photo, '');
  setMealAiClassifyStatus('');
  setMealSubmitBusy(false);
  mealRecentChipMode = 'time';
  renderMealRecentChips();
  showSuppleSheetModal('modal-supple-meal');
}

function closeMealModal() {
  setMealAiClassifyStatus('');
  setMealSubmitBusy(false);
  hideSuppleSheetModal('modal-supple-meal');
}

var mealClassifySubmitting = false;

function mealKindShortLabelJa(kind) {
  if (kind === 'drink') return '飲料';
  if (kind === 'dessert') return 'デザート';
  return '食事';
}

function setMealAiClassifyStatus(msg, tone = 'info') {
  const el = document.getElementById('meal-ai-classify-status');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  const isLight = document.documentElement.dataset.themeTone === 'light';
  let cls = '';
  if (tone === 'warn') {
    cls = isLight
      ? 'bg-amber-50 text-amber-800 border border-amber-200'
      : 'bg-amber-950/60 text-amber-200 border border-amber-500/45';
  } else if (tone === 'error') {
    cls = isLight
      ? 'bg-rose-50 text-rose-700 border border-rose-200'
      : 'bg-rose-950/60 text-rose-200 border border-rose-500/45';
  } else if (tone === 'ok') {
    cls = isLight
      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
      : 'bg-emerald-950/60 text-emerald-200 border border-emerald-500/45';
  } else {
    cls = isLight
      ? 'bg-cyan-50 text-cyan-800 border border-cyan-200'
      : 'bg-cyan-950/60 text-cyan-200 border border-cyan-500/45';
  }
  el.className = 'mt-2 rounded-xl px-3 py-2 text-[11px] font-bold leading-snug ' + cls;
  el.textContent = msg;
}

function setMealSubmitBusy(busy, label) {
  mealClassifySubmitting = !!busy;
  const btn = document.getElementById('meal-btn-submit');
  if (!btn) return;
  btn.disabled = !!busy;
  if (busy) {
    btn.textContent = label || '✨ 振り分け中…';
  } else {
    const editId = (document.getElementById('meal-edit-id')?.value || '').trim();
    btn.textContent = editId ? '✓ 更新する' : '✓ 記録する';
  }
}

function collectMealKindExamplesForAi(meals) {
  const examples = { food: [], drink: [], dessert: [] };
  const list = Array.isArray(meals) ? meals.slice() : [];
  if (!list.length) return examples;
  const kindMaster = buildMealItemKindMasterFromMeals(list);
  list.sort((a, b) => {
    const ka = suppleIntakeSortKey(a);
    const kb = suppleIntakeSortKey(b);
    return ka < kb ? 1 : ka > kb ? -1 : 0;
  });
  const seen = { food: new Set(), drink: new Set(), dessert: new Set() };
  for (const m of list) {
    const allTexts = mealFoodItemsOf(m).concat(mealDrinkItemsOf(m)).concat(mealDessertItemsOf(m));
    for (const rawText of allTexts) {
      const text = String(rawText || '').trim();
      const key = mealItemNameKey(text);
      if (!text || !key) continue;
      const kinds = kindMaster.has(key) ? kindMaster.get(key) : ['food'];
      for (const k of kinds) {
        if (!examples[k] || examples[k].length >= 12 || seen[k].has(key)) continue;
        seen[k].add(key);
        examples[k].push(text);
      }
    }
    if (examples.food.length >= 12 && examples.drink.length >= 12 && examples.dessert.length >= 12) break;
  }
  return examples;
}

async function classifyUnassignedMealItemsWithDecision(unassignedEntries, note) {
  if (!Array.isArray(unassignedEntries) || !unassignedEntries.length) {
    return { ok: false, error: 'empty_items' };
  }
  if (typeof R2_MEDIA_WORKER_URL !== 'string' || !R2_MEDIA_WORKER_URL) {
    return { ok: false, error: 'no_worker_url' };
  }
  let jwt = '';
  try {
    if (window.dumpAuth && typeof window.dumpAuth.getAccessToken === 'function') {
      jwt = await window.dumpAuth.getAccessToken();
    }
  } catch (_) {
    jwt = '';
  }
  if (!jwt) {
    return { ok: false, error: 'unauthorized' };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => {
    try { controller.abort(); } catch (_) { }
  }, 12000) : null;

  try {
    const workerBase = R2_MEDIA_WORKER_URL.replace(/\/+$/, '');
    const res = await fetch(workerBase + '/meal/classify-kind', {
      method: 'POST',
      signal: controller ? controller.signal : undefined,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + jwt
      },
      body: JSON.stringify({
        items: unassignedEntries.map((e) => ({ index: e.index, text: e.text })),
        examples: collectMealKindExamplesForAi(suppleMeals),
        note: String(note || '').trim().slice(0, 120)
      })
    });
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok || !data || !data.ok || !Array.isArray(data.results)) {
      return { ok: false, error: (data && data.error) || ('http_' + res.status) };
    }
    return data;
  } catch (err) {
    return { ok: false, error: (err && err.name === 'AbortError') ? 'timeout' : 'network_error' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function submitMealRecord() {
  if (mealClassifySubmitting) return;
  const editId = (document.getElementById('meal-edit-id')?.value || '').trim();
  const date = (document.getElementById('meal-input-date')?.value || '').trim();
  const time = normalizeSuppleTime(document.getElementById('meal-input-time')?.value) || getSuppleNowTimeStr();
  const slots = readMealItemSlots();
  const note = (document.getElementById('meal-input-note')?.value || '').trim();
  const photo = (document.getElementById('meal-photo-data')?.value || '').trim();
  const spanChecked = !!(document.getElementById('meal-input-time-span')?.checked);
  const spanState = spanChecked ? syncMealTimeSpanUi() : null;

  let hasAnyText = false;
  const unassignedEntries = [];
  slots.forEach((slot, idx) => {
    const text = String(slot.text || '').trim();
    if (!text) return;
    hasAnyText = true;
    const kinds = normalizeMealSlotKinds(slot.kinds);
    if (!kinds.length) unassignedEntries.push({ index: idx, text });
  });

  if (!date || !hasAnyText) {
    alert('日付と、食事・飲料・デザートのいずれかの内容を入力してください');
    return;
  }
  if (spanChecked && (!spanState || !spanState.timeStart)) {
    alert('時間帯の開始・終了を確認してください（開始は終了より前の日時にします）');
    return;
  }

  let aiAssignedNote = '';
  if (unassignedEntries.length) {
    const modal = document.getElementById('modal-supple-meal');
    setMealSubmitBusy(true, '✨ 振り分け中…');
    setMealAiClassifyStatus('✨ Gemini Decision で食事・飲料・デザートを判定しています…', 'info');
    let res = null;
    try {
      res = await classifyUnassignedMealItemsWithDecision(unassignedEntries, note);
    } finally {
      setMealSubmitBusy(false);
    }
    if (modal && modal.classList.contains('hidden')) return;

    if (res && res.ok && Array.isArray(res.results)) {
      const resultByIndex = new Map();
      res.results.forEach((r) => {
        if (r && Number.isInteger(r.index) && r.choice) resultByIndex.set(r.index, r);
      });
      const allMatched = unassignedEntries.every((e) => resultByIndex.has(e.index));
      if (allMatched) {
        const modelShort = res.fallbackUsed ? 'Decision 1' : 'Decision 2';
        const suggestParts = [];
        const autoParts = [];
        unassignedEntries.forEach((e) => {
          const r = resultByIndex.get(e.index);
          if (!slots[e.index]) return;
          slots[e.index].kinds = normalizeMealSlotKinds([r.choice]);
          const label = mealKindShortLabelJa(r.choice);
          autoParts.push(e.text + '→' + label);
          if (r.mode !== 'auto') {
            const cands = Array.isArray(r.candidates) ? r.candidates.slice(0, 2) : [];
            const probText = cands.length
              ? cands.map((c) => mealKindShortLabelJa(c.key) + ' ' + Math.round((Number(c.probability) || 0) * 100) + '%').join(' / ')
              : (label + ' ' + Math.round((Number(r.confidence) || 0) * 100) + '%');
            suggestParts.push('「' + e.text + '」(' + probText + ')');
          }
        });
        renderMealItemSlots(slots);
        if (suggestParts.length) {
          setMealAiClassifyStatus(
            '✨ ' + modelShort + ' で仮振り分けしました（要確認: ' + suggestParts.slice(0, 3).join('、') + '）。必要に応じて修正し、もう一度「記録する」を押してください',
            'warn'
          );
          return;
        }
        setMealAiClassifyStatus('');
        aiAssignedNote = '・AI振り分け(' + modelShort + '): ' + autoParts.slice(0, 3).join(' / ') + (autoParts.length > 3 ? ' 他' : '');
      }
    }

    // API失敗または一部未返却時のフォールバック（過去履歴マスタ）
    if (!aiAssignedNote) {
      const kindMaster = buildMealItemKindMasterFromMeals(suppleMeals);
      const stillMissing = [];
      unassignedEntries.forEach((e) => {
        if (!slots[e.index]) return;
        const already = normalizeMealSlotKinds(slots[e.index].kinds);
        if (already.length) return;
        const key = mealItemNameKey(e.text);
        if (key && kindMaster.has(key)) {
          slots[e.index].kinds = normalizeMealSlotKinds(kindMaster.get(key));
        } else {
          stillMissing.push(e.text);
        }
      });
      renderMealItemSlots(slots);
      if (!stillMissing.length) {
        setMealAiClassifyStatus('⚠️ AI振り分けに接続できなかったため、過去履歴から仮設定しました。確認して「記録する」を押してください', 'warn');
        return;
      }
      setMealAiClassifyStatus('⚠️ AI振り分けに失敗しました。未選択の項目（' + stillMissing.slice(0, 5).join('、') + '）の右ボタンで種類を選んでください', 'error');
      return;
    }
  }

  const split = collectMealItemsByKind();
  const foodItems = split.foodItems;
  const drinkItems = split.drinkItems;
  const dessertItems = split.dessertItems;

  if (!foodItems.length && !drinkItems.length && !dessertItems.length) {
    alert('日付と、食事・飲料・デザートのいずれかの内容を入力してください');
    return;
  }

  const mealType = deriveMealTypeFromItems(foodItems, drinkItems, dessertItems);

  const base = {
    date,
    time,
    timeStart: spanState ? spanState.timeStart : '',
    dateStart: spanState && spanState.dateStart !== date ? spanState.dateStart : '',
    mealType,
    content: foodItems.join('\n'),
    items: foodItems,
    foodItems,
    drinkContent: drinkItems.join('\n'),
    drinkItems,
    dessertContent: dessertItems.join('\n'),
    dessertItems,
    note,
    photo
  };

  let saved = null;
  if (editId) {
    const idx = suppleMeals.findIndex((m) => String(m.id) === String(editId));
    if (idx !== -1) {
      saved = normalizeSuppleMeal({
        ...suppleMeals[idx],
        ...base,
        id: String(suppleMeals[idx].id || editId),
        createdAt: suppleMeals[idx].createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      if (saved) suppleMeals[idx] = saved;
    }
  }
  if (!saved) {
    saved = normalizeSuppleMeal({
      ...base,
      id: 'meal_' + Date.now(),
      createdAt: new Date().toISOString()
    });
    if (!saved) return;
    suppleMeals.push(saved);
  }

  // 今回の分類をマスタとして、同一名称の過去記録も食事/飲料を同期
  const kindSynced = syncMealItemKindsFromMeal(suppleMeals, saved);
  if (kindSynced && saved && saved.id) {
    const refreshed = suppleMeals.find((m) => String(m.id) === String(saved.id));
    if (refreshed) saved = refreshed;
  }

  saveSuppleMeals(suppleMeals);
  const _hasMealPhotoUpload = !!(photo && photo.startsWith('data:image/'));
  const _mealPhotoPromise = _hasMealPhotoUpload ? uploadMealPhotoToDrive(saved.id, photo) : null;
  if (!editId) clearSuppleHistorySelectionOfKind('meal');
  closeMealModal();
  renderSuppleAll();
  if (!editId) {
    if (_mealPhotoPromise) {
      Promise.resolve(_mealPhotoPromise).catch(() => { }).finally(() => {
        scheduleSuppleNutritionAutoEval('record_added', 500);
      });
    } else {
      scheduleSuppleNutritionAutoEval('record_added', SUPPLE_NUTRITION_REGISTER_DEBOUNCE_MS);
    }
  }
  const savedFood = mealFoodItemsOf(saved);
  const savedDrink = mealDrinkItemsOf(saved);
  const savedDessert = mealDessertItemsOf(saved);
  const statusIcon = savedFood.length ? '🍽️' : (savedDessert.length ? '🍰' : '🥤');
  const statusKind = deriveMealTypeFromItems(savedFood, savedDrink, savedDessert);
  const syncNote = (kindSynced ? '・同一名称の区分を同期' : '') + aiAssignedNote;
  const timeShown = mealTimeStartOf(saved) ? formatMealTimeRangeLabel(saved) : time;
  setSuppleSyncStatus(statusIcon + ' ' + statusKind + '（' + timeShown + '）を記録しました' + syncNote, 'ok');
}

function deleteMealRecord(id, ev) {
  if (ev) ev.stopPropagation();
  const target = suppleMeals.find((m) => m.id === String(id || ''));
  const label = target ? ('「' + mealContentLabel(target) + '」の') : '';
  const kindLabel = (target && !mealHasFood(target) && !mealHasDrink(target) && mealHasDessert(target))
    ? 'デザート記録'
    : ((target && !mealHasFood(target) && !mealHasDessert(target) && mealHasDrink(target)) ? '飲料記録' : '食事記録');
  if (!confirm(label + kindLabel + 'を削除しますか？')) return false;
  const mealId = String(id || '');
  if (target) {
    listSuppleMealItemSelectionKeys(target).forEach((key) => suppleHistorySelectedIds.delete(key));
  } else {
    Array.from(suppleHistorySelectedIds).forEach((key) => {
      const parsed = parseSuppleMealItemSelectionKey(key);
      if (parsed && parsed.mealId === mealId) suppleHistorySelectedIds.delete(key);
    });
  }
  suppleMeals = suppleMeals.filter((m) => m.id !== mealId);
  saveSuppleMeals(suppleMeals);
  renderSuppleAll();
  return true;
}

function deleteCurrentEditingMeal() {
  const editId = (document.getElementById('meal-edit-id')?.value || '').trim();
  if (!editId) return;
  if (deleteMealRecord(editId)) {
    closeMealModal();
  }
}

(function initMealModalPasteShortcut() {
  const modal = document.getElementById('modal-supple-meal');
  if (!modal) return;
  modal.addEventListener('paste', function (ev) {
    const cd = ev.clipboardData || window.clipboardData;
    if (!cd || !cd.items) return;
    for (const item of cd.items) {
      if (item.type && item.type.startsWith('image/')) {
        ev.preventDefault();
        const file = item.getAsFile();
        if (file) loadMealImageBlob(file);
        return;
      }
    }
  });
})();

// ==========================================
// Gemini Decision 栄養バランス分析
// ==========================================
const SUPPLE_NUTRITION_CACHE_KEY = 'dump_supple_nutrition_eval_v1';

const SUPPLE_NUTRITION_AXES = [
  { key: 'protein', label: 'たんぱく質', shortLabel: 'たんぱく', emoji: '🥩', mode: 'adequacy' },
  { key: 'carbs', label: '糖質・エネルギー', shortLabel: '糖質', emoji: '🍚', mode: 'balance' },
  { key: 'fat', label: '脂質', shortLabel: '脂質', emoji: '🥑', mode: 'balance' },
  { key: 'fiber', label: '食物繊維', shortLabel: '繊維', emoji: '🥦', mode: 'adequacy' },
  { key: 'vitamins', label: 'ビタミン', shortLabel: 'ビタミン', emoji: '🍋', mode: 'adequacy' },
  { key: 'minerals', label: 'ミネラル', shortLabel: 'ミネラル', emoji: '🧂', mode: 'adequacy' },
  { key: 'hydration', label: '水分', shortLabel: '水分', emoji: '💧', mode: 'adequacy' }
];

const SUPPLE_NUTRITION_CONDITIONS = {
  well_balanced: {
    emoji: '🟢',
    label: 'バランス良好',
    desc: '全体がバランスよく整っています'
  },
  energy_low: {
    emoji: '🔋',
    label: 'エネルギー不足気味',
    desc: '主食・たんぱく質や食事回数が控えめ'
  },
  carb_sugar_heavy: {
    emoji: '📈',
    label: '糖質・甘味やや多め',
    desc: '主食の重なりや甘い飲料・間食が多め'
  },
  fat_salt_heavy: {
    emoji: '🧈',
    label: '脂質・塩分やや多め',
    desc: '揚げ物・外食・濃い味付けが多め'
  },
  micronutrient_low: {
    emoji: '🥗',
    label: '微量栄養素不足気味',
    desc: '野菜・ビタミン・ミネラルが少なめ'
  },
  dehydrated_tendency: {
    emoji: '💧',
    label: '水分不足傾向',
    desc: '水分少なめ・カフェイン/酒が多め'
  }
};

const SUPPLE_NUTRITION_PRIORITIES = {
  add_protein: {
    emoji: '🥚',
    label: 'たんぱく質を補給',
    tip: '卵・鶏肉・魚・大豆・プロテイン'
  },
  add_veggies_fiber: {
    emoji: '🥦',
    label: '野菜・食物繊維をプラス',
    tip: '野菜・海藻・きのこ・豆類・果物'
  },
  hydrate_water: {
    emoji: '💧',
    label: 'こまめに水分補給',
    tip: '水・白湯・麦茶（ノンカフェイン）'
  },
  add_balanced_energy: {
    emoji: '🍱',
    label: '主食＋おかずで補給',
    tip: '主食・主菜・副菜を揃えて'
  },
  lighten_fat_salt: {
    emoji: '🍵',
    label: '次は脂質・塩分軽めに',
    tip: '蒸し物・汁物控えめの和食など'
  },
  cut_sugar: {
    emoji: '🚫',
    label: '糖質・甘味を控えめに',
    tip: '甘い飲料・菓子を減らし野菜中心に'
  },
  keep_current: {
    emoji: '✨',
    label: '今のペースを維持',
    tip: '規則的な食事と水分補給を継続'
  }
};

const SUPPLE_NUTRITION_FLAGS = {
  salt_excess: { emoji: '🧂', label: '塩分過多傾向' },
  sugar_spike: { emoji: '📈', label: '糖質スパイク注意' },
  caffeine_alcohol: { emoji: '☕', label: 'カフェイン/アルコール偏り' },
  protein_gap: { emoji: '🥩', label: 'たんぱく質間隔空き' },
  veggie_gap: { emoji: '🥬', label: '野菜不足傾向' }
};

const SUPPLE_NUTRITION_DISEASE_RISKS = {
  diabetes: { emoji: '🩸', label: '糖尿病・血糖', note: '糖質過多｜甘味控えめ・野菜から' },
  dental_caries: { emoji: '🦷', label: '虫歯', note: '甘味・間食多め｜食後のケアを意識' },
  hypertension: { emoji: '💓', label: '高血圧', note: '塩分過多｜減塩・野菜や海藻を追加' },
  dyslipidemia: { emoji: '🫀', label: '脂質異常症', note: '脂質過多｜揚げ物控えめ・魚や繊維' },
  anemia: { emoji: '🩹', label: '貧血', note: '鉄・たんぱく不足｜赤身肉・卵・葉物' },
  fatty_liver: { emoji: '🫧', label: '脂肪肝・肥満', note: '糖質＋脂質/酒多め｜間食・酒控えめ' },
  gout_uric_acid: { emoji: '🦶', label: '痛風・高尿酸', note: '酒・肉偏重/水分不足｜水分と野菜' }
};

const SUPPLE_NUTRITION_SYMPTOMS = {
  canker_sore: { emoji: '👄', label: '口内炎', note: 'ビタミンB/C不足｜豚肉・卵・野菜' },
  acne_skin: { emoji: '🧴', label: 'ニキビ・肌荒れ', note: '糖質・脂質過多｜ビタミンB/Cと水分' },
  fatigue: { emoji: '😮‍💨', label: '疲労感・だるさ', note: 'エネルギー/B群不足｜主食＋主菜' },
  sleepiness_focus: { emoji: '🥱', label: '眠気・集中低下', note: '血糖急変動｜食物繊維・主菜と一緒に' },
  constipation: { emoji: '🌀', label: '便秘・腸不調', note: '繊維・水分不足｜海藻・きのこ・水' },
  headache_dehydration: { emoji: '🤕', label: '頭痛・むくみ', note: '水分不足/塩分過多｜こまめに水補給' },
  stomach_heaviness: { emoji: '🫃', label: '胃もたれ', note: '高脂質・酒多め｜消化の良い軽食に' }
};

function deriveSuppleNutritionHealthFallback(resultData) {
  const n = (resultData && resultData.nutrients) || {};
  const f = (resultData && resultData.flags) || {};
  const scoreOf = (k) => {
    const v = Number(n[k] && n[k].score);
    return Number.isFinite(v) ? Math.max(0, Math.min(4, v)) : 2;
  };
  const flagOf = (k) => {
    const v = Number(f[k] && f[k].probability);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  };
  const clamp = (v) => Math.round(Math.max(0, Math.min(0.95, v)) * 1000) / 1000;

  const carbs = scoreOf('carbs');
  const fat = scoreOf('fat');
  const protein = scoreOf('protein');
  const fiber = scoreOf('fiber');
  const vitamins = scoreOf('vitamins');
  const minerals = scoreOf('minerals');
  const hydration = scoreOf('hydration');

  const highCarbs = Math.max(0, (carbs - 2) / 2);
  const lowCarbs = Math.max(0, (2 - carbs) / 2);
  const highFat = Math.max(0, (fat - 2) / 2);
  const lowProtein = Math.max(0, (2 - protein) / 2);
  const lowFiber = Math.max(0, (2 - fiber) / 2);
  const lowVitamins = Math.max(0, (2 - vitamins) / 2);
  const lowMinerals = Math.max(0, (2 - minerals) / 2);
  const lowHydration = Math.max(0, (2 - hydration) / 2);

  const salt = flagOf('salt_excess');
  const sugarSpike = flagOf('sugar_spike');
  const caffAlc = flagOf('caffeine_alcohol');
  const proteinGap = flagOf('protein_gap');
  const veggieGap = flagOf('veggie_gap');

  return {
    diseaseRisks: {
      diabetes: { probability: clamp(highCarbs * 0.45 + sugarSpike * 0.50 + lowFiber * 0.25) },
      dental_caries: { probability: clamp(highCarbs * 0.42 + sugarSpike * 0.48 + lowHydration * 0.22) },
      hypertension: { probability: clamp(salt * 0.72 + veggieGap * 0.22 + caffAlc * 0.14) },
      dyslipidemia: { probability: clamp(highFat * 0.62 + lowFiber * 0.26 + highCarbs * 0.15) },
      anemia: { probability: clamp(lowMinerals * 0.40 + lowProtein * 0.30 + lowVitamins * 0.22 + proteinGap * 0.16) },
      fatty_liver: { probability: clamp(highCarbs * 0.38 + highFat * 0.38 + sugarSpike * 0.24 + caffAlc * 0.18) },
      gout_uric_acid: { probability: clamp(caffAlc * 0.45 + lowHydration * 0.35 + highCarbs * 0.18 + salt * 0.15) }
    },
    symptoms: {
      canker_sore: { probability: clamp(lowVitamins * 0.48 + lowMinerals * 0.28 + veggieGap * 0.26 + (highCarbs + highFat) * 0.12) },
      acne_skin: { probability: clamp(highFat * 0.34 + highCarbs * 0.26 + sugarSpike * 0.24 + lowVitamins * 0.24 + lowHydration * 0.12) },
      fatigue: { probability: clamp(lowCarbs * 0.28 + lowProtein * 0.26 + lowVitamins * 0.25 + lowMinerals * 0.22 + proteinGap * 0.20) },
      sleepiness_focus: { probability: clamp(sugarSpike * 0.62 + highCarbs * 0.30 + lowCarbs * 0.25) },
      constipation: { probability: clamp(lowFiber * 0.55 + veggieGap * 0.32 + lowHydration * 0.28) },
      headache_dehydration: { probability: clamp(lowHydration * 0.58 + salt * 0.25 + caffAlc * 0.24) },
      stomach_heaviness: { probability: clamp(highFat * 0.62 + salt * 0.22 + caffAlc * 0.18) }
    }
  };
}

function renderSuppleNutritionHealthList(containerEl, countEl, rawMap, metaMap, emptyText, isLight) {
  const active = Object.keys(metaMap)
    .map((key) => {
      const meta = metaMap[key];
      const prob = Number(rawMap && rawMap[key] && rawMap[key].probability);
      return { key, meta, prob: Number.isFinite(prob) ? Math.max(0, Math.min(1, prob)) : 0 };
    })
    .filter((x) => x.prob >= 0.45)
    .sort((a, b) => b.prob - a.prob)
    .slice(0, 4);

  if (!containerEl) return active;

  if (countEl) {
    countEl.textContent = active.length ? (active.length + '件') : '0件';
    countEl.style.color = active.length
      ? (isLight ? '#b45309' : '#fcd34d')
      : (isLight ? '#059669' : '#6ee7b7');
  }

  if (!active.length) {
    const okCls = isLight
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-emerald-950/45 text-emerald-200 border-emerald-500/35';
    containerEl.innerHTML = '<div class="rounded-xl px-2.5 py-1.5 border text-[10px] font-extrabold ' + okCls + '">✨ ' + escapeHtml(emptyText) + '</div>';
    return active;
  }

  const labelColor = isLight ? '#0f172a' : '#f1f5f9';
  const noteColor = isLight ? '#475569' : '#cbd5e1';

  containerEl.innerHTML = active.map((x) => {
    const pct = Math.round(x.prob * 100);
    let levelText = 'やや注意';
    let badgeCls = isLight
      ? 'bg-sky-50 text-sky-700 border-sky-200'
      : 'bg-sky-950/60 text-sky-200 border-sky-500/40';
    if (x.prob >= 0.72) {
      levelText = '要注意';
      badgeCls = isLight
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-rose-950/60 text-rose-200 border-rose-500/40';
    } else if (x.prob >= 0.55) {
      levelText = '注意';
      badgeCls = isLight
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-amber-950/55 text-amber-200 border-amber-500/40';
    }
    return '<div class="supple-nutri-risk-item rounded-xl px-2.5 py-1.5 space-y-0.5">'
      + '<div class="flex items-center justify-between gap-2">'
      + '<span class="text-[11px] font-extrabold truncate" style="color:' + labelColor + '">' + x.meta.emoji + ' ' + escapeHtml(x.meta.label) + '</span>'
      + '<span class="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full border text-[9px] font-black ' + badgeCls + '">' + levelText + ' ' + pct + '%</span>'
      + '</div>'
      + '<p class="text-[10px] font-medium leading-snug" style="color:' + noteColor + '">' + escapeHtml(x.meta.note) + '</p>'
      + '</div>';
  }).join('');
  return active;
}

function loadSuppleNutritionCache() {
  try {
    const raw = localStorage.getItem(SUPPLE_NUTRITION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveSuppleNutritionCache() {
  try {
    localStorage.setItem(SUPPLE_NUTRITION_CACHE_KEY, JSON.stringify(suppleNutritionCache || {}));
  } catch (_) { }
}

const SUPPLE_NUTRITION_AUTO_COOLDOWN_MS = 30 * 1000;
const SUPPLE_NUTRITION_ERROR_BACKOFF_MS = 2 * 60 * 1000;
const SUPPLE_NUTRITION_GLOBAL_ERROR_BACKOFF_MS = 60 * 1000;
const SUPPLE_NUTRITION_REGISTER_DEBOUNCE_MS = 2500;

var suppleNutritionWindowDays = 3;
var suppleNutritionBusy = false;
var suppleNutritionRadarInstance = null;
var suppleNutritionError = '';
var suppleNutritionHealthOpen = false;
var suppleNutritionCache = loadSuppleNutritionCache();
var suppleNutritionAutoTimer = null;
var suppleNutritionLastAttemptByKey = {};
var suppleNutritionLastErrorAt = 0;

function syncSuppleNutritionHealthToggle() {
  const detailEl = document.getElementById('supple-nutri-health-detail');
  const btnEl = document.getElementById('supple-nutri-health-toggle-btn');
  const labelEl = document.getElementById('supple-nutri-health-toggle-label');
  const arrowEl = document.getElementById('supple-nutri-health-toggle-arrow');
  if (detailEl) detailEl.classList.toggle('hidden', !suppleNutritionHealthOpen);
  if (btnEl) btnEl.setAttribute('aria-expanded', suppleNutritionHealthOpen ? 'true' : 'false');
  if (labelEl) labelEl.textContent = suppleNutritionHealthOpen ? '閉じる' : '詳細';
  if (arrowEl) arrowEl.textContent = suppleNutritionHealthOpen ? '▴' : '▾';
}

function toggleSuppleNutritionHealthDetail() {
  suppleNutritionHealthOpen = !suppleNutritionHealthOpen;
  syncSuppleNutritionHealthToggle();
}

function getSuppleNutritionCacheKey(windowDays = suppleNutritionWindowDays) {
  return String(windowDays) + '_1';
}

function isSuppleTabActive() {
  const el = document.getElementById('supplement-mode');
  return !!(el && el.classList.contains('active'));
}

function getSuppleRecordRegisteredMs(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  const createdMs = rec.createdAt ? Date.parse(rec.createdAt) : NaN;
  if (Number.isFinite(createdMs) && createdMs > 0) return createdMs;
  const idMatch = String(rec.id || '').match(/^(?:meal|intake)_(\d{12,15})(?:_|$)/);
  if (idMatch) {
    const idMs = Number(idMatch[1]);
    if (Number.isFinite(idMs) && idMs > 0) return idMs;
  }
  const updatedMs = rec.updatedAt ? Date.parse(rec.updatedAt) : NaN;
  if (Number.isFinite(updatedMs) && updatedMs > 0) return updatedMs;
  return 0;
}

function hasNewSuppleRecordsSinceCache(cached, payload) {
  if (!payload || payload.totalCount === 0) return false;
  if (!cached || !cached.result) return true;
  if (Array.isArray(cached.analyzedRecordIds)) {
    const seen = new Set(cached.analyzedRecordIds);
    return Array.isArray(payload.recordIds) && payload.recordIds.some((id) => id && !seen.has(id));
  }
  const baselineMs = Number(cached.savedAt) || (cached.result.evaluatedAt ? Date.parse(cached.result.evaluatedAt) : 0) || 0;
  return baselineMs > 0 && Number(payload.latestRegisteredMs) > baselineMs;
}

function scheduleSuppleNutritionAutoEval(reason, delayMs = 0) {
  if (suppleNutritionAutoTimer) {
    clearTimeout(suppleNutritionAutoTimer);
    suppleNutritionAutoTimer = null;
  }
  if (!isSuppleTabActive()) return;
  if (delayMs > 0) {
    suppleNutritionAutoTimer = setTimeout(() => {
      suppleNutritionAutoTimer = null;
      maybeAutoEvaluateSuppleNutrition(reason);
    }, delayMs);
  } else {
    maybeAutoEvaluateSuppleNutrition(reason);
  }
}

function maybeAutoEvaluateSuppleNutrition(reason) {
  if (!isSuppleTabActive()) return;
  if (suppleNutritionBusy) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  if (suppleNutritionLastErrorAt && (now - suppleNutritionLastErrorAt) < SUPPLE_NUTRITION_GLOBAL_ERROR_BACKOFF_MS) return;

  const targetWindowDays = suppleNutritionWindowDays;
  const payload = collectSuppleNutritionPayload(targetWindowDays);
  const cacheKey = getSuppleNutritionCacheKey(targetWindowDays);
  const cached = suppleNutritionCache[cacheKey];
  if (!hasNewSuppleRecordsSinceCache(cached, payload)) return;

  const lastAttempt = suppleNutritionLastAttemptByKey[cacheKey];
  if (lastAttempt) {
    const minGap = lastAttempt.failed ? SUPPLE_NUTRITION_ERROR_BACKOFF_MS : SUPPLE_NUTRITION_AUTO_COOLDOWN_MS;
    if ((now - lastAttempt.at) < minGap) return;
  }

  evaluateSuppleNutrition(false, { auto: true, reason: reason || 'auto' });
}

function collectSuppleNutritionPayload(windowDays = suppleNutritionWindowDays) {
  const nowMs = Date.now();
  const maxAllowedMs = nowMs + 5 * 60 * 1000;
  const fetchCutoffMs = nowMs - Math.max(7, windowDays) * 24 * 3600 * 1000;
  const windowCutoffMs = nowMs - windowDays * 24 * 3600 * 1000;

  const masterById = new Map();
  (Array.isArray(suppleMasters) ? suppleMasters : []).forEach((m) => {
    if (m && m.id) masterById.set(String(m.id), m);
  });

  const meals = [];
  let windowMealCount = 0;
  (Array.isArray(suppleMeals) ? suppleMeals : []).forEach((meal) => {
    if (!meal || !meal.date) return;
    const t = intakeTimeOf(meal) || '12:00';
    const ms = parseSuppleEventTimestampMs(meal.date, t);
    if (!Number.isFinite(ms) || ms < fetchCutoffMs || ms > maxAllowedMs) return;
    if (ms >= windowCutoffMs) windowMealCount++;
    const foodItems = mealFoodItemsOf(meal);
    const drinkItems = mealDrinkItemsOf(meal);
    const dessertItems = mealDessertItemsOf(meal);
    const note = String(meal.note || '').trim();
    if (!foodItems.length && !drinkItems.length && !dessertItems.length && !note) return;
    meals.push({
      id: meal.id ? ('m:' + String(meal.id)) : '',
      regMs: getSuppleRecordRegisteredMs(meal),
      ms,
      date: String(meal.date),
      time: intakeTimeOf(meal) || '',
      timeStart: mealTimeStartOf(meal) || '',
      foodItems,
      drinkItems,
      dessertItems,
      note,
      photo: (typeof meal.photo === 'string' && meal.photo.startsWith('http')) ? meal.photo : ''
    });
  });
  meals.sort((a, b) => b.ms - a.ms);
  const slicedMeals = meals.slice(0, 80);
  const trimmedMeals = slicedMeals.map((m) => ({
    date: m.date,
    time: m.time,
    timeStart: m.timeStart,
    foodItems: m.foodItems,
    drinkItems: m.drinkItems,
    dessertItems: m.dessertItems,
    note: m.note,
    photo: m.photo
  }));

  const intakes = [];
  let windowIntakeCount = 0;
  (Array.isArray(suppleIntakes) ? suppleIntakes : []).forEach((it) => {
    if (!it || !it.date) return;
    const t = intakeTimeOf(it) || '12:00';
    const ms = parseSuppleEventTimestampMs(it.date, t);
    if (!Number.isFinite(ms) || ms < fetchCutoffMs || ms > maxAllowedMs) return;
    if (ms >= windowCutoffMs) windowIntakeCount++;
    const master = masterById.get(String(it.suppleId || ''));
    const name = (master && master.name) ? String(master.name) : String(it.name || '').trim();
    if (!name) return;
    intakes.push({
      id: it.id ? ('i:' + String(it.id)) : '',
      regMs: getSuppleRecordRegisteredMs(it),
      ms,
      date: String(it.date),
      time: intakeTimeOf(it) || '',
      name,
      category: master ? String(master.category || '') : '',
      dose: master ? String(master.dose || '') : '',
      qty: (typeof intakeQtyOf === 'function' ? intakeQtyOf(it) : Number(it.qty)) || 1,
      note: String(it.note || '').trim()
    });
  });
  intakes.sort((a, b) => b.ms - a.ms);
  const slicedIntakes = intakes.slice(0, 120);
  const trimmedIntakes = slicedIntakes.map((it) => ({
    date: it.date,
    time: it.time,
    name: it.name,
    category: it.category,
    dose: it.dose,
    qty: it.qty,
    note: it.note
  }));

  const recordIds = [];
  let latestRegisteredMs = 0;
  slicedMeals.forEach((m) => {
    if (m.id) recordIds.push(m.id);
    if (m.regMs > latestRegisteredMs) latestRegisteredMs = m.regMs;
  });
  slicedIntakes.forEach((it) => {
    if (it.id) recordIds.push(it.id);
    if (it.regMs > latestRegisteredMs) latestRegisteredMs = it.regMs;
  });

  const mealDigest = trimmedMeals.slice(0, 12)
    .map((m) => m.date + m.time + m.foodItems.join(',') + m.drinkItems.join(',') + m.dessertItems.join(','))
    .join('|');
  const intakeDigest = trimmedIntakes.slice(0, 12)
    .map((it) => it.date + it.time + it.name + 'x' + it.qty)
    .join('|');
  const fingerprint = [
    'w' + windowDays,
    's1',
    'm' + trimmedMeals.length + ':' + mealDigest.length,
    'i' + trimmedIntakes.length + ':' + intakeDigest.length,
    (trimmedMeals[0] ? (trimmedMeals[0].date + '_' + trimmedMeals[0].time) : ''),
    (trimmedIntakes[0] ? (trimmedIntakes[0].date + '_' + trimmedIntakes[0].time) : ''),
    mealDigest.slice(0, 160),
    intakeDigest.slice(0, 120)
  ].join('#');

  return {
    windowDays,
    includeSupplements: true,
    meals: trimmedMeals,
    intakes: trimmedIntakes,
    windowMealCount,
    windowIntakeCount,
    totalCount: trimmedMeals.length + trimmedIntakes.length,
    recordIds,
    latestRegisteredMs,
    fingerprint
  };
}

function setSuppleNutritionWindow(days) {
  const n = parseInt(days, 10);
  suppleNutritionWindowDays = (n === 1 || n === 7) ? n : 3;
  suppleNutritionError = '';
  renderSuppleNutritionSection();
  scheduleSuppleNutritionAutoEval('window_change', 300);
}

function formatSuppleNutritionMeasuredLabel(cached, resultData) {
  const raw = (resultData && resultData.evaluatedAt) || (cached && cached.savedAt);
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  const measuredStr = formatSuppleDateYmd(dt);
  const todayStr = getSuppleTodayStr(0);
  if (measuredStr === todayStr) return '計測日 本日';
  const todayParts = String(todayStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const measuredParts = String(measuredStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!todayParts || !measuredParts) return '計測日 ' + measuredStr;
  const todayMs = new Date(parseInt(todayParts[1], 10), parseInt(todayParts[2], 10) - 1, parseInt(todayParts[3], 10)).getTime();
  const measuredMs = new Date(parseInt(measuredParts[1], 10), parseInt(measuredParts[2], 10) - 1, parseInt(measuredParts[3], 10)).getTime();
  const days = Math.round((todayMs - measuredMs) / 86400000);
  if (!Number.isFinite(days) || days <= 0) return '計測日 本日';
  return '計測日 ' + days + '日前';
}

function syncSuppleNutritionMeasuredAt(cached, resultData) {
  const el = document.getElementById('supple-nutri-measured-at');
  if (!el) return;
  const label = resultData ? formatSuppleNutritionMeasuredLabel(cached, resultData) : '';
  if (label) {
    el.textContent = label;
    el.classList.remove('hidden');
  } else {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

function syncSuppleNutritionControls() {
  [1, 3, 7].forEach((d) => {
    const btn = document.getElementById('supple-nutri-window-' + d);
    if (!btn) return;
    const on = suppleNutritionWindowDays === d;
    btn.className = 'supple-nutri-pill px-2.5 py-1 rounded-lg transition-all ' + (on ? 'is-active' : 'border-transparent');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const statusBadge = document.getElementById('supple-nutri-status-badge');
  const hasCache = !!(suppleNutritionCache[getSuppleNutritionCacheKey()] && suppleNutritionCache[getSuppleNutritionCacheKey()].result);
  if (statusBadge) {
    statusBadge.classList.toggle('hidden', !(suppleNutritionBusy && hasCache));
  }
}

function formatSuppleNutrientStatus(score, mode, isLight) {
  if (mode === 'balance') {
    if (score < 0.85) return { text: '不足', shortText: '不足', color: isLight ? '#dc2626' : '#fb7185', bar: '#f43f5e' };
    if (score < 1.5) return { text: 'やや少なめ', shortText: 'やや少なめ', color: isLight ? '#d97706' : '#fbbf24', bar: '#f59e0b' };
    if (score <= 2.5) return { text: '適正', shortText: '適正', color: isLight ? '#059669' : '#34d399', bar: '#10b981' };
    if (score <= 3.15) return { text: 'やや多め', shortText: 'やや多め', color: isLight ? '#d97706' : '#fbbf24', bar: '#f59e0b' };
    return { text: '過多', shortText: '過多', color: isLight ? '#dc2626' : '#fb7185', bar: '#f43f5e' };
  }
  if (score < 1.0) return { text: '不足', shortText: '不足', color: isLight ? '#dc2626' : '#fb7185', bar: '#f43f5e' };
  if (score < 1.75) return { text: 'やや不足', shortText: 'やや不足', color: isLight ? '#d97706' : '#fbbf24', bar: '#f59e0b' };
  if (score < 2.6) return { text: '適正', shortText: '適正', color: isLight ? '#059669' : '#34d399', bar: '#10b981' };
  if (score < 3.4) return { text: '十分', shortText: '十分', color: isLight ? '#059669' : '#34d399', bar: '#10b981' };
  return { text: '豊富', shortText: '豊富', color: isLight ? '#0d9488' : '#2dd4bf', bar: '#14b8a6' };
}

function formatSuppleOverallLabel(score100) {
  if (score100 >= 80) return '非常に良好';
  if (score100 >= 65) return '良好';
  if (score100 >= 48) return 'まずまず';
  if (score100 >= 30) return 'やや偏りあり';
  return '大きく偏りあり';
}

function renderSuppleNutritionChart(result) {
  const canvas = document.getElementById('suppleNutritionRadarChart');
  if (!canvas) return;
  const cacheEntry = result ? { result } : suppleNutritionCache[getSuppleNutritionCacheKey()];
  const evalData = cacheEntry && cacheEntry.result;
  if (!evalData || !evalData.nutrients) return;

  if (typeof Chart === 'undefined') {
    if (typeof window.__ensureExternalScript === 'function') {
      window.__ensureExternalScript('https://cdn.jsdelivr.net/npm/chart.js', () => typeof Chart !== 'undefined')
        .then((ok) => { if (ok) renderSuppleNutritionChart(); });
    }
    return;
  }

  if (suppleNutritionRadarInstance) {
    suppleNutritionRadarInstance.destroy();
    suppleNutritionRadarInstance = null;
  }
  if (typeof Chart.getChart === 'function') {
    const existing = Chart.getChart(canvas);
    if (existing) existing.destroy();
  }

  const isLight = document.documentElement.dataset.themeTone === 'light';
  const rawScores = SUPPLE_NUTRITION_AXES.map((a) => {
    const item = evalData.nutrients[a.key];
    const s = item && Number.isFinite(Number(item.score)) ? Number(item.score) : 2;
    return Math.max(0, Math.min(4, s));
  });
  const statuses = SUPPLE_NUTRITION_AXES.map((a, i) => formatSuppleNutrientStatus(rawScores[i], a.mode, isLight));
  const labels = SUPPLE_NUTRITION_AXES.map((a, i) => [a.emoji + ' ' + a.shortLabel, statuses[i].shortText]);
  const idealLine = SUPPLE_NUTRITION_AXES.map(() => 2);

  const mainStroke = isLight ? '#0284c7' : '#38bdf8';
  const mainFill = isLight ? 'rgba(2, 132, 199, 0.16)' : 'rgba(56, 189, 248, 0.15)';
  const refStroke = isLight ? '#059669' : '#10b981';
  const gridColor = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 163, 184, 0.18)';
  const labelColor = isLight ? '#1e293b' : '#cbd5e1';
  const zoneFill = isLight ? 'rgba(5, 150, 105, 0.11)' : 'rgba(16, 185, 129, 0.13)';
  const zoneInnerText = isLight ? 'rgba(190, 18, 60, 0.72)' : 'rgba(251, 113, 133, 0.72)';
  const zoneMidText = isLight ? '#047857' : '#34d399';
  const zoneOuterText = isLight ? 'rgba(180, 83, 9, 0.76)' : 'rgba(251, 191, 36, 0.76)';
  const zonePillBg = isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(11, 16, 33, 0.82)';

  const zoneGuidePlugin = {
    id: 'suppleNutritionZoneGuide',
    beforeDatasetsDraw(chart) {
      const rScale = chart.scales && chart.scales.r;
      if (!rScale || typeof rScale.getPointPositionForValue !== 'function') return;
      const count = SUPPLE_NUTRITION_AXES.length;
      const c = chart.ctx;
      c.save();
      c.beginPath();
      for (let i = 0; i < count; i++) {
        const pt = rScale.getPointPositionForValue(i, 2.35);
        if (i === 0) c.moveTo(pt.x, pt.y);
        else c.lineTo(pt.x, pt.y);
      }
      c.closePath();
      for (let i = 0; i < count; i++) {
        const pt = rScale.getPointPositionForValue(i, 1.65);
        if (i === 0) c.moveTo(pt.x, pt.y);
        else c.lineTo(pt.x, pt.y);
      }
      c.closePath();
      c.fillStyle = zoneFill;
      c.fill('evenodd');
      c.restore();
    },
    afterDatasetsDraw(chart) {
      const rScale = chart.scales && chart.scales.r;
      if (!rScale || typeof rScale.getPointPositionForValue !== 'function') return;
      const c = chart.ctx;
      const guides = [
        { val: 0.85, text: '不足', color: zoneInnerText, bold: false },
        { val: 2.0, text: '適正', color: zoneMidText, bold: true },
        { val: 3.55, text: '多め', color: zoneOuterText, bold: false }
      ];
      c.save();
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      guides.forEach((g) => {
        const pt = rScale.getPointPositionForValue(0, g.val);
        const x = rScale.xCenter + 6;
        const y = pt.y;
        c.font = (g.bold ? '800 ' : '700 ') + '9px sans-serif';
        const tw = c.measureText(g.text).width;
        c.fillStyle = zonePillBg;
        c.beginPath();
        if (typeof c.roundRect === 'function') {
          c.roundRect(x - 3, y - 6.5, tw + 6, 13, 4);
        } else {
          c.rect(x - 3, y - 6.5, tw + 6, 13);
        }
        c.fill();
        c.fillStyle = g.color;
        c.fillText(g.text, x, y + 0.5);
      });
      c.restore();
    }
  };

  const ctx = canvas.getContext('2d');
  suppleNutritionRadarInstance = new Chart(ctx, {
    type: 'radar',
    plugins: [zoneGuidePlugin],
    data: {
      labels,
      datasets: [
        {
          label: '分析レベル',
          data: rawScores,
          borderColor: mainStroke,
          backgroundColor: mainFill,
          borderWidth: 2.2,
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBackgroundColor: statuses.map((s) => s.bar),
          pointBorderColor: isLight ? '#ffffff' : '#0b1021',
          pointBorderWidth: 2
        },
        {
          label: '適正ライン',
          data: idealLine,
          borderColor: refStroke,
          backgroundColor: 'transparent',
          borderWidth: 2,
          borderDash: [5, 4],
          pointRadius: 0,
          pointHoverRadius: 0,
          pointHitRadius: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 280 },
      layout: {
        padding: { top: 6, bottom: 6, left: 10, right: 10 }
      },
      scales: {
        r: {
          min: 0,
          max: 4,
          angleLines: { color: gridColor },
          grid: { color: gridColor },
          ticks: {
            stepSize: 1,
            display: false
          },
          pointLabels: {
            color: (ctx) => (statuses[ctx.index] ? statuses[ctx.index].color : labelColor),
            font: { size: 10.5, weight: '800', lineHeight: 1.25 },
            padding: 6
          }
        }
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: isLight ? '#0f172a' : '#020617',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          filter(tooltipItem) {
            return tooltipItem.datasetIndex === 0;
          },
          callbacks: {
            title(items) {
              if (!items || !items.length) return '';
              const axis = SUPPLE_NUTRITION_AXES[items[0].dataIndex];
              return axis ? (axis.emoji + ' ' + axis.label) : '';
            },
            label(context) {
              const axis = SUPPLE_NUTRITION_AXES[context.dataIndex];
              const score = Number.isFinite(Number(context.parsed.r)) ? Number(context.parsed.r) : 2;
              if (!axis) return score.toFixed(1) + ' / 4.0';
              const st = formatSuppleNutrientStatus(score, axis.mode, false);
              return st.text + '（' + score.toFixed(1) + ' / 4.0・適正 2.0）';
            }
          }
        }
      }
    }
  });
}

function renderSuppleNutritionSection() {
  const section = document.getElementById('supple-nutri-section');
  if (!section) return;

  syncSuppleNutritionControls();

  const payload = collectSuppleNutritionPayload();
  const cacheKey = getSuppleNutritionCacheKey();
  const cached = suppleNutritionCache[cacheKey];
  const resultData = cached && cached.result ? cached.result : null;
  const isLight = document.documentElement.dataset.themeTone === 'light';

  const bannerEl = document.getElementById('supple-nutri-banner');
  const emptyEl = document.getElementById('supple-nutri-empty');
  const emptySummaryEl = document.getElementById('supple-nutri-empty-summary');
  const loadingEl = document.getElementById('supple-nutri-loading');
  const resultEl = document.getElementById('supple-nutri-result');
  const badgeEl = document.getElementById('supple-nutri-model-badge');

  if (badgeEl) {
    if (resultData && resultData.model) {
      badgeEl.classList.remove('hidden');
      badgeEl.textContent = resultData.fallbackUsed ? 'Decision 1' : 'Decision 2';
    } else {
      badgeEl.classList.add('hidden');
    }
  }

  syncSuppleNutritionMeasuredAt(cached, resultData);

  // Banner (error only)
  if (bannerEl) {
    if (suppleNutritionError) {
      bannerEl.className = isLight
        ? 'rounded-2xl px-3 py-2 text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200'
        : 'rounded-2xl px-3 py-2 text-[11px] font-bold bg-rose-950/60 text-rose-200 border border-rose-500/40';
      bannerEl.textContent = suppleNutritionError;
      bannerEl.classList.remove('hidden');
    } else {
      bannerEl.classList.add('hidden');
      bannerEl.innerHTML = '';
    }
  }

  if (suppleNutritionBusy && !resultData) {
    if (emptyEl) emptyEl.classList.add('hidden');
    if (resultEl) resultEl.classList.add('hidden');
    if (loadingEl) loadingEl.classList.remove('hidden');
    return;
  }

  if (loadingEl) loadingEl.classList.toggle('hidden', !(suppleNutritionBusy && !resultData));

  if (!resultData) {
    if (resultEl) resultEl.classList.add('hidden');
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (emptySummaryEl) {
      if (payload.totalCount === 0) {
        emptySummaryEl.textContent = '直近7日の食事・サプリ記録がありません。食事やサプリを記録すると自動で分析します。';
      } else {
        const parts = ['食事 ' + payload.windowMealCount + '件', 'サプリ ' + payload.windowIntakeCount + '件'];
        emptySummaryEl.textContent = '直近' + suppleNutritionWindowDays + '日（' + parts.join('・') + '）の栄養バランスを自動で分析します。';
      }
    }
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');
  if (resultEl) resultEl.classList.remove('hidden');

  // Overall score
  const overall = resultData.overall || {};
  const score100 = Number.isFinite(Number(overall.score100)) ? Math.max(0, Math.min(100, Math.round(Number(overall.score100)))) : 50;
  const overallScoreEl = document.getElementById('supple-nutri-overall-score');
  const overallLabelEl = document.getElementById('supple-nutri-overall-label');
  if (overallScoreEl) {
    const scoreColor = score100 >= 70
      ? (isLight ? '#059669' : '#34d399')
      : (score100 >= 48 ? (isLight ? '#0284c7' : '#38bdf8') : (isLight ? '#d97706' : '#fbbf24'));
    overallScoreEl.style.color = scoreColor;
    overallScoreEl.innerHTML = String(score100) + '<span class="text-[11px] font-bold opacity-70 ml-0.5">/100</span>';
  }
  if (overallLabelEl) {
    overallLabelEl.textContent = formatSuppleOverallLabel(score100);
    overallLabelEl.style.color = isLight ? '#334155' : '#cbd5e1';
  }

  // Body condition
  const condKey = resultData.bodyCondition && resultData.bodyCondition.choice;
  const condMeta = SUPPLE_NUTRITION_CONDITIONS[condKey] || { emoji: '🧬', label: '分析済み', desc: '' };
  const condTitleEl = document.getElementById('supple-nutri-cond-title');
  const condDescEl = document.getElementById('supple-nutri-cond-desc');
  const condConfEl = document.getElementById('supple-nutri-cond-conf');
  if (condTitleEl) {
    condTitleEl.textContent = condMeta.emoji + ' ' + condMeta.label;
    condTitleEl.style.color = isLight ? '#0f172a' : '#e0f2fe';
  }
  if (condDescEl) {
    condDescEl.textContent = condMeta.desc;
    condDescEl.style.color = isLight ? '#475569' : '#cbd5e1';
  }
  if (condConfEl) {
    const conf = Number(resultData.bodyCondition && resultData.bodyCondition.confidence);
    condConfEl.textContent = Number.isFinite(conf) && conf > 0 ? ('確信度 ' + Math.round(conf * 100) + '%') : '';
  }

  // Priority next action
  const priKey = resultData.priorityNext && resultData.priorityNext.choice;
  const priMeta = SUPPLE_NUTRITION_PRIORITIES[priKey] || { emoji: '💡', label: 'バランスを意識して補給', tip: '' };
  const nextEmojiEl = document.getElementById('supple-nutri-next-emoji');
  const nextTextEl = document.getElementById('supple-nutri-next-text');
  const nextTipEl = document.getElementById('supple-nutri-next-tip');
  if (nextEmojiEl) nextEmojiEl.textContent = priMeta.emoji;
  if (nextTextEl) {
    nextTextEl.textContent = priMeta.label;
    nextTextEl.style.color = isLight ? '#92400e' : '#fde68a';
  }
  if (nextTipEl) {
    nextTipEl.textContent = priMeta.tip;
    nextTipEl.style.color = isLight ? '#475569' : '#cbd5e1';
  }

  // 7 Nutrient bars
  const barsEl = document.getElementById('supple-nutri-bars');
  if (barsEl) {
    const nutrients = resultData.nutrients || {};
    const html = SUPPLE_NUTRITION_AXES.map((axis) => {
      const item = nutrients[axis.key];
      const score = item && Number.isFinite(Number(item.score)) ? Math.max(0, Math.min(4, Number(item.score))) : 2;
      const pct = Math.max(0, Math.min(100, (score / 4) * 100));
      const st = formatSuppleNutrientStatus(score, axis.mode, isLight);
      const nameColor = isLight ? '#0f172a' : '#e2e8f0';
      const confPct = (item && Number.isFinite(Number(item.confidence))) ? Math.round(Number(item.confidence) * 100) : null;
      const confTitle = confPct != null ? (' title="確信度 ' + confPct + '%"') : '';

      let trackHtml = '';
      if (axis.mode === 'balance') {
        const dotLeft = Math.max(4, Math.min(96, pct));
        const segLeft = Math.min(50, dotLeft);
        const segWidth = Math.abs(dotLeft - 50);
        trackHtml = '<div class="supple-nutri-bar-track">'
          + '<div class="supple-nutri-center-tick"></div>'
          + '<div style="position:absolute;top:0;bottom:0;left:' + segLeft.toFixed(1) + '%;width:' + segWidth.toFixed(1) + '%;background:' + st.bar + ';opacity:0.65;border-radius:9999px;"></div>'
          + '<div style="position:absolute;top:50%;left:' + dotLeft.toFixed(1) + '%;width:12px;height:12px;transform:translate(-50%,-50%);background:' + st.bar + ';border:2px solid ' + (isLight ? '#ffffff' : '#0b1021') + ';border-radius:9999px;box-shadow:0 0 0 1px rgba(15,23,42,0.18);"></div>'
          + '</div>';
      } else {
        trackHtml = '<div class="supple-nutri-bar-track">'
          + '<div style="height:100%;width:' + Math.max(4, pct).toFixed(1) + '%;background:' + st.bar + ';border-radius:9999px;"></div>'
          + '<div class="supple-nutri-center-tick"></div>'
          + '</div>';
      }

      return '<div class="supple-nutri-subcard rounded-2xl px-2.5 py-1.5 space-y-1"' + confTitle + '>'
        + '<div class="flex items-center justify-between gap-2 text-[11px]">'
        + '<span class="font-extrabold truncate" style="color:' + nameColor + '">' + axis.emoji + ' ' + escapeHtml(axis.label) + '</span>'
        + '<span class="font-black shrink-0" style="color:' + st.color + '">' + escapeHtml(st.text) + '</span>'
        + '</div>'
        + trackHtml
        + '</div>';
    }).join('');
    barsEl.innerHTML = html;
  }

  // Bias / Risk flag chips
  const flagsEl = document.getElementById('supple-nutri-flags');
  if (flagsEl) {
    const flags = resultData.flags || {};
    const active = Object.keys(SUPPLE_NUTRITION_FLAGS)
      .map((key) => {
        const meta = SUPPLE_NUTRITION_FLAGS[key];
        const prob = Number(flags[key] && flags[key].probability);
        return { key, meta, prob: Number.isFinite(prob) ? prob : 0 };
      })
      .filter((x) => x.prob >= 0.5)
      .sort((a, b) => b.prob - a.prob);

    if (active.length) {
      flagsEl.innerHTML = active.map((x) => {
        const pct = Math.round(x.prob * 100);
        const cls = x.prob >= 0.72
          ? (isLight ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-rose-950/60 text-rose-200 border-rose-500/40')
          : (isLight ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-amber-950/55 text-amber-200 border-amber-500/40');
        return '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-extrabold ' + cls + '">'
          + x.meta.emoji + ' ' + escapeHtml(x.meta.label) + ' <span class="opacity-75">' + pct + '%</span></span>';
      }).join('');
    } else {
      const okCls = isLight
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : 'bg-emerald-950/55 text-emerald-200 border-emerald-500/40';
      flagsEl.innerHTML = '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-extrabold ' + okCls + '">✨ 目立つ偏りシグナルなし</span>';
    }
  }

  // Disease risks & likely symptoms (collapsible via 詳細 button)
  const healthNoteEl = document.getElementById('supple-nutri-health-note');
  const healthPreviewEl = document.getElementById('supple-nutri-health-preview');
  const diseasesEl = document.getElementById('supple-nutri-diseases');
  const diseasesCountEl = document.getElementById('supple-nutri-diseases-count');
  const symptomsEl = document.getElementById('supple-nutri-symptoms');
  const symptomsCountEl = document.getElementById('supple-nutri-symptoms-count');
  const hasServerDiseases = !!(resultData.diseaseRisks && Object.keys(resultData.diseaseRisks).length);
  const hasServerSymptoms = !!(resultData.symptoms && Object.keys(resultData.symptoms).length);
  const healthFallback = (!hasServerDiseases || !hasServerSymptoms)
    ? deriveSuppleNutritionHealthFallback(resultData)
    : null;
  if (healthNoteEl) {
    if (healthFallback) {
      healthNoteEl.textContent = '簡易推定（次回の記録追加時にAI詳細判定）';
      healthNoteEl.classList.remove('hidden');
    } else {
      healthNoteEl.textContent = '';
      healthNoteEl.classList.add('hidden');
    }
  }
  const activeDiseases = renderSuppleNutritionHealthList(
    diseasesEl,
    diseasesCountEl,
    hasServerDiseases ? resultData.diseaseRisks : healthFallback.diseaseRisks,
    SUPPLE_NUTRITION_DISEASE_RISKS,
    '目立つ疾患リスクなし',
    isLight
  );
  const activeSymptoms = renderSuppleNutritionHealthList(
    symptomsEl,
    symptomsCountEl,
    hasServerSymptoms ? resultData.symptoms : healthFallback.symptoms,
    SUPPLE_NUTRITION_SYMPTOMS,
    '目立つ不調シグナルなし',
    isLight
  );
  if (healthPreviewEl) {
    const merged = [...activeDiseases, ...activeSymptoms].sort((a, b) => b.prob - a.prob);
    if (!merged.length) {
      healthPreviewEl.textContent = '目立つリスクなし';
      healthPreviewEl.style.color = isLight ? '#059669' : '#6ee7b7';
    } else {
      const topLabels = merged.slice(0, 3).map((x) => x.meta.label).join('・');
      healthPreviewEl.textContent = merged.length > 3
        ? (topLabels + ' など ' + merged.length + '件')
        : (topLabels + '（' + merged.length + '件）');
      const hasHigh = merged.some((x) => x.prob >= 0.72);
      healthPreviewEl.style.color = hasHigh
        ? (isLight ? '#dc2626' : '#fda4af')
        : (isLight ? '#b45309' : '#fcd34d');
    }
  }
  syncSuppleNutritionHealthToggle();

  // Meta footer
  const metaEl = document.getElementById('supple-nutri-meta');
  if (metaEl) {
    let timeStr = '';
    try {
      const dt = new Date(resultData.evaluatedAt || cached.savedAt || Date.now());
      if (!Number.isNaN(dt.getTime())) {
        timeStr = dt.toLocaleTimeString((window.dumpI18n && window.dumpI18n.getBcp47()) || 'ja-JP', { hour: '2-digit', minute: '2-digit' });
      }
    } catch (_) { }
    const countBits = ['食事' + (resultData.mealCount || 0) + '件', 'サプリ' + (resultData.intakeCount || 0) + '件'];
    if (Number(resultData.photoCount) > 0) countBits.push('写真' + resultData.photoCount + '枚');
    metaEl.innerHTML = '<span>' + escapeHtml((timeStr ? timeStr + ' 分析 / ' : '') + countBits.join('・')) + '</span>'
      + '<span class="opacity-80">※AI目安（医療診断ではありません）</span>';
  }

  renderSuppleNutritionChart(resultData);
}

async function evaluateSuppleNutrition(forceRefresh = false, opts = {}) {
  if (suppleNutritionBusy) return;
  const isAuto = !!(opts && opts.auto);
  const targetWindowDays = suppleNutritionWindowDays;
  const payload = collectSuppleNutritionPayload(targetWindowDays);
  const cacheKey = getSuppleNutritionCacheKey(targetWindowDays);
  const existing = suppleNutritionCache[cacheKey];

  if (!forceRefresh && !hasNewSuppleRecordsSinceCache(existing, payload)) {
    renderSuppleNutritionSection();
    return;
  }

  if (payload.totalCount === 0) {
    if (!isAuto) {
      suppleNutritionError = '直近7日間の食事・サプリ記録がありません。先に記録を追加してください。';
      renderSuppleNutritionSection();
    }
    return;
  }

  if (typeof R2_MEDIA_WORKER_URL !== 'string' || !R2_MEDIA_WORKER_URL) {
    if (!isAuto) {
      suppleNutritionError = 'AIサーバーのURL設定が見つかりませんでした。';
      renderSuppleNutritionSection();
    }
    return;
  }

  let jwt = '';
  try {
    if (window.dumpAuth && typeof window.dumpAuth.getAccessToken === 'function') {
      jwt = await window.dumpAuth.getAccessToken();
    }
  } catch (_) {
    jwt = '';
  }
  if (!jwt) {
    if (!isAuto) {
      suppleNutritionError = '認証情報を取得できませんでした。再ログインしてからお試しください。';
      renderSuppleNutritionSection();
    }
    return;
  }

  suppleNutritionBusy = true;
  suppleNutritionError = '';
  suppleNutritionLastAttemptByKey[cacheKey] = { at: Date.now(), failed: false };
  renderSuppleNutritionSection();

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => {
    try { controller.abort(); } catch (_) { }
  }, 25000) : null;
  let succeeded = false;

  try {
    const workerBase = R2_MEDIA_WORKER_URL.replace(/\/+$/, '');
    const res = await fetch(workerBase + '/nutrition/evaluate', {
      method: 'POST',
      signal: controller ? controller.signal : undefined,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + jwt
      },
      body: JSON.stringify({
        windowDays: payload.windowDays,
        includeSupplements: payload.includeSupplements,
        nowIso: new Date().toISOString(),
        meals: payload.meals,
        intakes: payload.intakes
      })
    });
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok || !data || !data.ok) {
      suppleNutritionLastErrorAt = Date.now();
      suppleNutritionLastAttemptByKey[cacheKey] = { at: Date.now(), failed: true };
      if (data && data.error === 'empty_history') {
        suppleNutritionError = '分析できる食事・サプリ履歴が見つかりませんでした。';
      } else if (res.status === 401) {
        suppleNutritionError = '認証の有効期限が切れました。再ログイン後にお試しください。';
      } else {
        suppleNutritionError = '栄養バランスの分析に失敗しました。時間をおいて再試行してください。';
      }
      return;
    }
    suppleNutritionCache[cacheKey] = {
      fingerprint: payload.fingerprint,
      analyzedRecordIds: payload.recordIds,
      latestRegisteredMs: payload.latestRegisteredMs,
      result: data,
      savedAt: Date.now()
    };
    saveSuppleNutritionCache();
    suppleNutritionLastAttemptByKey[cacheKey] = { at: Date.now(), failed: false };
    succeeded = true;
  } catch (err) {
    suppleNutritionLastErrorAt = Date.now();
    suppleNutritionLastAttemptByKey[cacheKey] = { at: Date.now(), failed: true };
    suppleNutritionError = (err && err.name === 'AbortError')
      ? '通信がタイムアウトしました。もう一度お試しください。'
      : '通信エラーが発生しました。接続状態を確認してください。';
  } finally {
    if (timer) clearTimeout(timer);
    suppleNutritionBusy = false;
    renderSuppleNutritionSection();
    if (succeeded && suppleNutritionWindowDays !== targetWindowDays && isSuppleTabActive()) {
      scheduleSuppleNutritionAutoEval('window_change', 300);
    }
  }
}
