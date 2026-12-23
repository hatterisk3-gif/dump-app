/**
 * 【重要：移行済み構成メモ】
 * - メインDB (INBOX / DATA / CONFIG): Supabase (nxtrrqkxcmkfjblbwleo / supabase/schema.sql -> public.dump_api) へ移行済み。
 * - 画像アップロード (uploadDumpImage): Cloudflare R2 Worker (dump-media / cloudflare/dump-media-worker.js) へ移行済み。
 * - 本ファイル (GAS) は現在、Googleカレンダー連携 (syncGanttCalendarEvent / deleteGanttCalendarEvent / syncAllGanttToCalendar)、
 *   Google ToDoリスト経由アシスタント自動取り込み (getAssistantTasksBridgeStatus / configureAssistantTasksBridge / runAssistantTasksBridgeNow / pollDumpGoogleTasks)、
 *   Amazon・楽天市場注文メール自動支出取り込み (getShoppingEmailSyncStatus / configureShoppingEmailSync / runShoppingEmailSyncNow / pollShoppingOrderEmails)、
 *   JANコード検索 (lookupJanProduct)、および旧画像取得・分割アップロードフォールバック (getDumpImageById / uploadDumpImageBegin/Chunk/Finish) のみに使用されています。
 *   ※ DB仕様や通常の画像保存を変更する場合は、このファイルではなく supabase/schema.sql・cloudflare/dump-media-worker.js・js/dump-boot.js を編集してください。
 */
const WRITE_ACTIONS = {
  addInbox: true,
  addManyInbox: true,
  moveInboxItem: true,
  moveInboxItems: true,
  addConfigRecord: true,
  deleteConfigRecord: true,
  updateConfigRecord: true,
  deleteDataRecord: true,
  deleteDataRecords: true,
  addDataRecord: true,
  addManyDataRecords: true,
  moveDataRecord: true,
  moveDataRecords: true,
  purgeInboxExactDuplicates: true,
  purgeSystemTrash: true,
  updateInbox: true,
  updateDataRecord: true,
  // 画像アップロードはシートを触らない。巨大POST＋Lockで他書き込みを塞がないよう WRITE 対象外
  batch: true
};

function withScriptLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function doPost(e) {
  let result = {};
  try {
    const params = JSON.parse(e.postData.contents);
    const run = function () {
      if (params.action === 'batch') {
        return runBatch(params.ops || []);
      }
      return dispatchAction(params);
    };
    // 同時書き込みで getLastRow() が衝突し、後着が上書き消失するのを防ぐ
    if (WRITE_ACTIONS[params.action]) {
      result = withScriptLock_(run);
    } else {
      result = run();
    }
  } catch (err) {
    result = { error: err.toString() };
  }

  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({ status: "DUMP API is active" }))
    .setMimeType(ContentService.MimeType.JSON);
}

function dispatchAction(params) {
  const action = params.action;

  if (action === 'addInbox') {
    return { success: addInbox(params.content) };
  } else if (action === 'addManyInbox') {
    return addManyInbox(params.contents || []);
  } else if (action === 'getOrganizerData') {
    return getOrganizerData(!!params.fresh);
  } else if (action === 'getReviewOverview') {
    return getReviewOverview();
  } else if (action === 'moveInboxItem') {
    return moveInboxItem(params.id, params.folder, params.file);
  } else if (action === 'moveInboxItems') {
    return moveInboxItems(params.items || []);
  } else if (action === 'searchItems') {
    return searchItems(params.keyword);
  } else if (action === 'searchData') {
    return searchData(params.keyword);
  } else if (action === 'getConfigList') {
    return getConfigList();
  } else if (action === 'addConfigRecord') {
    return { success: addConfigRecord(params.folder, params.file) };
  } else if (action === 'deleteConfigRecord') {
    return { success: deleteConfigRecord(params.folder, params.file) };
  } else if (action === 'updateConfigRecord') {
    return { success: updateConfigRecord(params.oldFolder, params.oldFile, params.newFolder, params.newFile) };
  } else if (action === 'getFolderFileItems') {
    return getFolderFileItems(params.folder, params.file);
  } else if (action === 'getAllDataGrouped') {
    return getAllDataGrouped({
      includeSystem: !!params.includeSystem,
      includeTrash: !!params.includeTrash
    });
  } else if (action === 'getSyncStamp') {
    return getSyncStamp();
  } else if (action === 'deleteDataRecord') {
    return deleteDataRecords(params.id != null ? [params.id] : []);
  } else if (action === 'deleteDataRecords') {
    return deleteDataRecords(params.ids || []);
  } else if (action === 'addDataRecord') {
    return addDataRecord(params.folder, params.file, params.content);
  } else if (action === 'addManyDataRecords') {
    return addManyDataRecords(params.items || []);
  } else if (action === 'updateInbox') {
    return updateInbox(params.id, params.content);
  } else if (action === 'updateDataRecord') {
    return updateDataRecordContent(params.id, params.content, params.folder, params.file);
  } else if (action === 'moveDataRecord') {
    return { success: moveDataRecord(params.id, params.folder, params.file) };
  } else if (action === 'moveDataRecords') {
    return moveDataRecords(params.items || []);
  } else if (action === 'purgeInboxExactDuplicates') {
    return purgeInboxExactDuplicates();
  } else if (action === 'purgeSystemTrash') {
    return purgeSystemTrash();
  } else if (action === 'findExactContentsInData') {
    return findExactContentsInData(params.contents || []);
  } else if (action === 'uploadDumpImage') {
    return uploadDumpImage(params.data || params.dataUrl || '', params.mimeType, params.fileName);
  } else if (action === 'uploadDumpImageBegin') {
    return uploadDumpImageBegin(params.uploadId, params.total, params.mimeType, params.fileName, params.length);
  } else if (action === 'uploadDumpImageChunk') {
    return uploadDumpImageChunk(params.uploadId, params.index, params.total, params.chunk);
  } else if (action === 'uploadDumpImageFinish') {
    return uploadDumpImageFinish(params.uploadId);
  } else if (action === 'getDumpImageById') {
    return getDumpImageById(params.id || params.fileId);
  } else if (action === 'syncGanttCalendarEvent') {
    return syncGanttCalendarEvent(params.task);
  } else if (action === 'deleteGanttCalendarEvent') {
    return deleteGanttCalendarEvent(params.googleEventId);
  } else if (action === 'syncAllGanttToCalendar') {
    return syncAllGanttToCalendar(params.tasks || []);
  } else if (action === 'getTodayCalendarEvents') {
    return getTodayCalendarEvents();
  } else if (action === 'lookupJanProduct') {
    return lookupJanProduct(params.barcode || params.code || '', {
      includeImages: params.includeImages === true || params.includeImages === 'true' || params.includeImages === 1,
      query: params.query || params.name || '',
      debug: params.debug === true || params.debug === 'true'
    });
  } else if (action === 'fetchJanImage') {
    return fetchJanImage(params.url || '');
  } else if (action === 'getAssistantTasksBridgeStatus') {
    return getAssistantTasksBridgeStatus();
  } else if (action === 'configureAssistantTasksBridge') {
    return configureAssistantTasksBridge(params);
  } else if (action === 'runAssistantTasksBridgeNow') {
    return runAssistantTasksBridgeNow();
  } else if (action === 'getShoppingEmailSyncStatus') {
    return getShoppingEmailSyncStatus();
  } else if (action === 'configureShoppingEmailSync') {
    return configureShoppingEmailSync(params);
  } else if (action === 'runShoppingEmailSyncNow') {
    return runShoppingEmailSyncNow();
  } else if (action === 'keepWarm') {
    return keepWarm();
  }

  return { error: 'Unknown action: ' + action };
}

function runBatch(ops) {
  const results = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i] || {};
    try {
      results.push(dispatchAction(op));
    } catch (err) {
      results.push({ error: err.toString() });
    }
  }
  const hasError = results.some(function (r) { return r && r.error; });
  return { success: !hasError, results: results };
}

const CACHE_KEY_ORG = 'organizer_data_v1';
const CACHE_KEY_STAMP = 'sync_stamp_v1';
const CACHE_CHUNK_SIZE = 85000;
const CACHE_TTL_SEC = 600; // 45秒 -> 600秒 (10分)。書き込み時は invalidateCache() で即座に破棄されるため安全かつ高速
const CACHE_STAMP_TTL_SEC = 21600;
const DATA_TRASH_FOLDER = '🗑️ ゴミ箱';
const DATA_TRASH_FILE = '削除履歴';

function putChunkedCache_(cache, baseKey, str, ttlSec) {
  if (!cache || !baseKey || str == null) return;
  try {
    if (str.length <= CACHE_CHUNK_SIZE) {
      cache.remove(baseKey + '__meta');
      cache.put(baseKey, str, ttlSec);
      return;
    }
    const count = Math.ceil(str.length / CACHE_CHUNK_SIZE);
    if (count > 16) return;
    const batch = {};
    for (let i = 0; i < count; i++) {
      batch[baseKey + '__' + i] = str.slice(i * CACHE_CHUNK_SIZE, (i + 1) * CACHE_CHUNK_SIZE);
    }
    batch[baseKey + '__meta'] = JSON.stringify({ count: count });
    cache.putAll(batch, ttlSec);
    cache.remove(baseKey);
  } catch (e) {}
}

function getChunkedCache_(cache, baseKey) {
  if (!cache || !baseKey) return null;
  try {
    const metaRaw = cache.get(baseKey + '__meta');
    if (metaRaw) {
      const meta = JSON.parse(metaRaw);
      const count = parseInt(meta && meta.count, 10) || 0;
      if (count > 0 && count <= 16) {
        const keys = [];
        for (let i = 0; i < count; i++) keys.push(baseKey + '__' + i);
        const map = cache.getAll(keys);
        const parts = [];
        for (let i = 0; i < count; i++) {
          const part = map[keys[i]];
          if (part == null) return null;
          parts.push(part);
        }
        return parts.join('');
      }
    }
    return cache.get(baseKey);
  } catch (e) {
    return null;
  }
}

function removeChunkedCache_(cache, baseKey) {
  if (!cache || !baseKey) return;
  try {
    const keys = [baseKey, baseKey + '__meta'];
    for (let i = 0; i < 16; i++) keys.push(baseKey + '__' + i);
    cache.removeAll(keys);
  } catch (e) {
    try { cache.remove(baseKey); } catch (_) {}
  }
}

/**
 * 高速な JST 日付フォーマット関数
 * Utilities.formatDate は Java ネイティブ RPC のためループ内で呼ぶと極めて遅い。
 * 純粋な JS で整形することで 100〜500件でも一瞬で完了する。
 */
function formatJstDate_(d) {
  if (!d) return '';
  const date = (d instanceof Date) ? d : new Date(d);
  if (isNaN(date.getTime())) return '';
  // JST は UTC+9
  const jst = new Date(date.getTime() + (9 * 60 + date.getTimezoneOffset()) * 60000);
  const Y = jst.getFullYear();
  const M = ('0' + (jst.getMonth() + 1)).slice(-2);
  const D = ('0' + jst.getDate()).slice(-2);
  const h = ('0' + jst.getHours()).slice(-2);
  const m = ('0' + jst.getMinutes()).slice(-2);
  return Y + '/' + M + '/' + D + ' ' + h + ':' + m;
}

/**
 * コールドスタート防止用ウォームアップ関数
 * GASエディタのトリガー（時間主導型: 5分ごと）に設定すると
 * インスタンス休止を防ぎ、リクエスト時の起動遅延（2〜3秒）を解消できます。
 */
function keepWarm() {
  const stamp = getSyncStamp();
  return { success: true, warm: true, stamp: stamp.stamp };
}

function invalidateCache() {
  try {
    const cache = CacheService.getScriptCache();
    removeChunkedCache_(cache, CACHE_KEY_ORG);
    cache.put(CACHE_KEY_STAMP, String(Date.now()), CACHE_STAMP_TTL_SEC);
  } catch (e) {}
}

function getSyncStamp() {
  const cache = CacheService.getScriptCache();
  try {
    let stamp = cache.get(CACHE_KEY_STAMP);
    if (!stamp) {
      stamp = String(Date.now());
      cache.put(CACHE_KEY_STAMP, stamp, CACHE_STAMP_TTL_SEC);
    }
    // imageApi: クライアントが画像エンドポイントの有無を判別するため
    return { stamp: stamp, imageApi: 3 };
  } catch (e) {
    return { stamp: '0', imageApi: 3 };
  }
}

/** エディタから1回実行して Drive 権限を承認する */
function authorizeDumpDrive() {
  DriveApp.getRootFolder().getName();
  const folder = getDumpImagesFolder();
  return 'Drive OK: ' + folder.getName();
}

function getDumpImagesFolder() {
  const ssFile = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
  let parent = null;
  const parents = ssFile.getParents();
  if (parents.hasNext()) parent = parents.next();
  else parent = DriveApp.getRootFolder();
  const name = 'DUMP_IMAGES';
  const folders = parent.getFoldersByName(name);
  if (folders.hasNext()) return folders.next();
  return parent.createFolder(name);
}

/** 分割アップロードの一時置き場（CacheService は大容量でチャンクが消える） */
function getDumpImageUploadTempFolder() {
  const parent = getDumpImagesFolder();
  const name = '_upload_tmp';
  const folders = parent.getFoldersByName(name);
  if (folders.hasNext()) return folders.next();
  return parent.createFolder(name);
}

function dumpImageUploadSafeId_(uploadId) {
  return String(uploadId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
}

function dumpImageUploadPartName_(id, index) {
  return id + '__' + index + '.part';
}

function dumpImageUploadMetaName_(id) {
  return id + '__meta.json';
}

function findNamedFileInFolder_(folder, fileName) {
  const files = folder.getFilesByName(fileName);
  if (files.hasNext()) return files.next();
  return null;
}

function removeNamedFileInFolder_(folder, fileName) {
  const files = folder.getFilesByName(fileName);
  while (files.hasNext()) {
    try { files.next().setTrashed(true); } catch (e) {}
  }
}

function cleanupDumpImageUpload_(folder, id, total) {
  try { removeNamedFileInFolder_(folder, dumpImageUploadMetaName_(id)); } catch (e) {}
  const n = parseInt(total, 10) || 0;
  for (let i = 0; i < n; i++) {
    try { removeNamedFileInFolder_(folder, dumpImageUploadPartName_(id, i)); } catch (e) {}
  }
}

function cleanupStaleUploadTemp_(folder) {
  try {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    const files = folder.getFiles();
    let count = 0;
    while (files.hasNext() && count < 30) {
      const f = files.next();
      const name = String(f.getName() || '');
      if (name.indexOf('__meta.json') === -1 && !name.endsWith('.part')) continue;
      const updated = f.getLastUpdated();
      if (updated && updated.getTime() < cutoff) {
        try { f.setTrashed(true); count++; } catch (_) {}
      }
    }
  } catch (e) {}
}

/**
 * ブラウザ→GAS Webアプリはリダイレクトがあり、大きい1本POSTだと本文が欠ける。
 * 分割は Drive 一時ファイルへ保存（Cache 追い出し対策）。
 */
function uploadDumpImageBegin(uploadId, total, mimeType, fileName, length) {
  const id = dumpImageUploadSafeId_(uploadId);
  const t = parseInt(total, 10);
  if (!id) return { success: false, error: 'no_id' };
  if (!(t > 0) || t > 64) return { success: false, error: 'bad_total' };
  try {
    const folder = getDumpImageUploadTempFolder();
    cleanupStaleUploadTemp_(folder);
    const meta = JSON.stringify({
      total: t,
      mimeType: mimeType || 'image/jpeg',
      fileName: fileName || 'dump.jpg',
      length: parseInt(length, 10) || 0,
      createdAt: Date.now()
    });
    folder.createFile(dumpImageUploadMetaName_(id), meta, MimeType.PLAIN_TEXT);
  } catch (e) {
    return { success: false, error: 'drive_write', message: String(e && e.message ? e.message : e) };
  }
  return { success: true, uploadId: id, chunked: true, storage: 'drive' };
}

function uploadDumpImageChunk(uploadId, index, total, chunk) {
  const id = dumpImageUploadSafeId_(uploadId);
  const i = parseInt(index, 10);
  const c = String(chunk || '');
  if (!id || !(i >= 0) || !c) return { success: false, error: 'bad_chunk' };
  // 古いクライアント(80KB)も通す。Drive一時ファイルなので Cache 上限は関係ない
  if (c.length > 100000) return { success: false, error: 'chunk_too_large' };
  try {
    const folder = getDumpImageUploadTempFolder();
    const partName = dumpImageUploadPartName_(id, i);
    folder.createFile(partName, c, MimeType.PLAIN_TEXT);
  } catch (e) {
    return { success: false, error: 'drive_write', message: String(e && e.message ? e.message : e) };
  }
  return { success: true, index: i, storage: 'drive' };
}

function uploadDumpImageFinish(uploadId) {
  const id = dumpImageUploadSafeId_(uploadId);
  if (!id) return { success: false, error: 'no_id' };
  const folder = getDumpImageUploadTempFolder();
  const prefix = id + '__';
  const metaName = dumpImageUploadMetaName_(id);
  const foundFiles = [];
  let metaFile = null;
  const partMap = {};

  const iter = folder.searchFiles("title contains '" + prefix + "' and trashed = false");
  while (iter.hasNext()) {
    const f = iter.next();
    const name = f.getName();
    if (name.indexOf(prefix) !== 0) continue;
    foundFiles.push(f);
    if (name === metaName) {
      metaFile = f;
    } else if (name.endsWith('.part')) {
      const idxStr = name.slice(prefix.length, -5);
      const idx = parseInt(idxStr, 10);
      if (idx >= 0 && String(idx) === idxStr) {
        partMap[idx] = f;
      }
    }
  }

  const trashAll = function () {
    for (let k = 0; k < foundFiles.length; k++) {
      try { foundFiles[k].setTrashed(true); } catch (e) {}
    }
  };

  if (!metaFile) {
    trashAll();
    return { success: false, error: 'expired' };
  }
  let meta;
  try {
    meta = JSON.parse(metaFile.getBlob().getDataAsString());
  } catch (e) {
    trashAll();
    return { success: false, error: 'bad_meta' };
  }
  const total = parseInt(meta.total, 10) || 0;
  if (!(total > 0)) {
    trashAll();
    return { success: false, error: 'bad_total' };
  }
  const b64Parts = [];
  for (let i = 0; i < total; i++) {
    const partFile = partMap[i];
    if (!partFile) {
      trashAll();
      return { success: false, error: 'missing_chunk', index: i };
    }
    b64Parts.push(partFile.getBlob().getDataAsString());
  }
  let result;
  try {
    result = uploadDumpImage(b64Parts.join(''), meta.mimeType, meta.fileName);
  } finally {
    trashAll();
  }
  return result;
}

/** コピー用: Drive 画像を base64 で返す（ブラウザ CORS を避ける） */
function isFileInDumpImagesFolder_(file) {
  try {
    const targetFolderId = getDumpImagesFolder().getId();
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === targetFolderId) return true;
    }
  } catch (e) {}
  return false;
}

function getDumpImageById(fileId) {
  const id = String(fileId || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!id) return { success: false, error: 'no_id' };
  try {
    const file = DriveApp.getFileById(id);
    if (!isFileInDumpImagesFolder_(file)) {
      return { success: false, error: 'forbidden' };
    }
    try {
      const thumb = UrlFetchApp.fetch(
        'https://drive.google.com/thumbnail?id=' + id + '&sz=w1200',
        { muteHttpExceptions: true, followRedirects: true }
      );
      if (thumb.getResponseCode() === 200) {
        const blob = thumb.getBlob();
        const bytes = blob.getBytes();
        if (bytes && bytes.length > 80) {
          return {
            success: true,
            id: id,
            mimeType: blob.getContentType() || 'image/jpeg',
            data: Utilities.base64Encode(bytes),
            via: 'thumb'
          };
        }
      }
    } catch (e0) {}
    const blob = file.getBlob();
    const bytes = blob.getBytes();
    if (!bytes || !bytes.length) return { success: false, error: 'empty' };
    if (bytes.length > 1400000) return { success: false, error: 'too_large' };
    return {
      success: true,
      id: id,
      mimeType: blob.getContentType() || 'image/jpeg',
      data: Utilities.base64Encode(bytes),
      via: 'file'
    };
  } catch (e) {
    return { success: false, error: 'drive_read', message: String(e && e.message ? e.message : e) };
  }
}

/** 入力タブの写真。base64 を Drive に保存し、閲覧用 URL を返す */
function uploadDumpImage(dataUrlOrBase64, mimeType, fileName) {
  const raw = String(dataUrlOrBase64 || '');
  if (!raw) return { success: false, error: 'empty' };
  let mime = mimeType || 'image/jpeg';
  let b64 = raw;
  const m = raw.match(/^data:([^;]+);base64,(.+)$/i);
  if (m) {
    mime = m[1] || mime;
    b64 = m[2];
  }
  b64 = String(b64 || '').replace(/\s+/g, '');
  if (!b64) return { success: false, error: 'empty' };
  // 分割後の結合想定。単発POST向けの上限よりやや広め
  if (b64.length > 2200000) return { success: false, error: 'too_large' };
  let bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    return { success: false, error: 'bad_base64' };
  }
  if (!bytes || !bytes.length) return { success: false, error: 'empty' };
  const safeName = String(fileName || ('dump-' + Date.now() + '.jpg'))
    .replace(/[\\\/:\*\?"<>\|]+/g, '_')
    .slice(0, 80);
  let file;
  try {
    const blob = Utilities.newBlob(bytes, mime, safeName);
    file = getDumpImagesFolder().createFile(blob);
  } catch (e) {
    return { success: false, error: 'drive_write', message: String(e && e.message ? e.message : e) };
  }
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    // 共有設定失敗でも閲覧 URL は返す（ドメイン制限など）
  }
  const id = file.getId();
  // thumbnail の方が <img> 埋め込みで安定（uc?export=view はブラウザで壊れやすい）
  return {
    success: true,
    id: id,
    url: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000',
    viewUrl: 'https://drive.google.com/file/d/' + id + '/view',
    thumb: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000'
  };
}

let _activeSpreadsheet = null;
const _sheetCache = {};

function getActiveSpreadsheet_() {
  if (!_activeSpreadsheet) {
    _activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  }
  return _activeSpreadsheet;
}

function getSheet(sheetName) {
  if (_sheetCache[sheetName]) return _sheetCache[sheetName];
  const ss = getActiveSpreadsheet_();
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    if (sheetName === 'INBOX') sheet.getRange(1, 1, 1, 3).setValues([['ID', 'Timestamp', 'Content']]);
    else if (sheetName === 'DATA') sheet.getRange(1, 1, 1, 5).setValues([['ID', 'Timestamp', 'Folder', 'File', 'Content']]);
    else if (sheetName === 'CONFIG') {
      sheet.getRange(1, 1, 4, 2).setValues([
        ['Folder', 'File'],
        ['Inbox', 'タスク'],
        ['Inbox', '栽培自動化'],
        ['knowledge', '出荷先拡大戦略']
      ]);
    }
  }
  _sheetCache[sheetName] = sheet;
  return sheet;
}

function addInbox(content) {
  if (!content || !String(content).trim()) return false;
  const sheet = getSheet('INBOX');
  const id = Utilities.getUuid();
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 3).setValues([[id, new Date(), content]]);
  invalidateCache();
  return true;
}

function addManyInbox(contents) {
  const rows = (contents || [])
    .filter(c => c && String(c).trim())
    .map(c => [Utilities.getUuid(), new Date(), c]);
  if (rows.length === 0) return { success: true, count: 0, ids: [] };
  const sheet = getSheet('INBOX');
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
  invalidateCache();
  return { success: true, count: rows.length, ids: rows.map(function (r) { return String(r[0]); }) };
}

function getOrganizerData(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    try {
      const cached = getChunkedCache_(cache, CACHE_KEY_ORG);
      if (cached) return JSON.parse(cached);
    } catch (e) {}
  }

  const inboxSheet = getSheet('INBOX');
  const configSheet = getSheet('CONFIG');
  const inboxRows = inboxSheet.getDataRange().getValues();
  const count = Math.max(inboxRows.length - 1, 0);
  const nextItem = count > 0 ? { id: inboxRows[1][0], content: inboxRows[1][2] } : null;

  const allInboxItems = [];
  for (let i = 1; i < inboxRows.length; i++) {
    if (inboxRows[i][0]) {
      allInboxItems.push({
        id: inboxRows[i][0],
        timestamp: inboxRows[i][1] || "",
        content: inboxRows[i][2]
      });
    }
  }

  const configRows = configSheet.getDataRange().getValues();
  const configMap = {};
  for (let i = 1; i < configRows.length; i++) {
    const folder = configRows[i][0];
    const file = configRows[i][1];
    if (folder) {
      if (!configMap[folder]) configMap[folder] = [];
      if (file && !configMap[folder].includes(file)) configMap[folder].push(file);
    }
  }

  const result = {
    count: count,
    nextItem: nextItem,
    config: configMap,
    inbox: allInboxItems
  };

  try {
    putChunkedCache_(cache, CACHE_KEY_ORG, JSON.stringify(result), CACHE_TTL_SEC);
  } catch (e) {}

  return result;
}

function getReviewOverview() {
  const organizer = getOrganizerData();
  const pendingByFolder = {};
  const dataSheet = getSheet('DATA');
  const rows = dataSheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    const folder = rows[i][2];
    const file = rows[i][3];
    if (!folder || file !== '未整理') continue;
    if (!pendingByFolder[folder]) pendingByFolder[folder] = [];
    pendingByFolder[folder].push({
      id: rows[i][0],
      timestamp: formatJstDate_(rows[i][1]),
      content: rows[i][4]
    });
  }

  return {
    organizer: organizer,
    pendingByFolder: pendingByFolder
  };
}

function moveInboxItem(id, folder, file) {
  const moved = moveInboxItems([{ id: id, folder: folder, file: file }]);
  if (!moved.success || moved.count === 0) throw new Error('Item not found');
  // 全件再取得はタイムアウトしやすく、編集保存が失敗したように見えるため返さない
  return { success: true, count: moved.count };
}

function updateInbox(id, content) {
  if (!id || content == null || !String(content).trim()) return { success: false, error: 'invalid' };
  const sheet = getSheet('INBOX');
  const rows = sheet.getDataRange().getValues();
  const target = String(id);
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === target) {
      sheet.getRange(i + 1, 2, 1, 2).setValues([[new Date(), content]]);
      invalidateCache();
      return { success: true, id: target };
    }
  }
  return { success: false, error: 'not_found' };
}

function updateDataRecordContent(id, content, folder, file) {
  if (!id || content == null || !String(content).trim()) return { success: false, error: 'invalid' };
  const sheet = getSheet('DATA');
  const rows = sheet.getDataRange().getValues();
  const target = String(id);
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === target) {
      const nextFolder = folder || rows[i][2];
      const nextFile = file || rows[i][3];
      sheet.getRange(i + 1, 2, 1, 4).setValues([[new Date(), nextFolder, nextFile, content]]);
      invalidateCache();
      return { success: true, id: target };
    }
  }
  return { success: false, error: 'not_found' };
}

function moveInboxItems(items) {
  if (!items || items.length === 0) return { success: true, count: 0 };

  const byId = {};
  items.forEach(function (item) {
    if (item && item.id != null && item.id !== '') byId[String(item.id)] = item;
  });

  const inboxSheet = getSheet('INBOX');
  const dataSheet = getSheet('DATA');
  const inboxRows = inboxSheet.getDataRange().getValues();
  const toAppend = [];
  const keepRows = [];

  for (let i = 1; i < inboxRows.length; i++) {
    const rowId = inboxRows[i][0];
    const target = byId[String(rowId)];
    if (target) {
      toAppend.push([rowId, new Date(), target.folder, target.file, inboxRows[i][2]]);
    } else {
      keepRows.push([inboxRows[i][0], inboxRows[i][1], inboxRows[i][2]]);
    }
  }

  if (toAppend.length === 0) return { success: true, count: 0 };

  dataSheet.getRange(dataSheet.getLastRow() + 1, 1, toAppend.length, 5).setValues(toAppend);

  // deleteRow の連打はタイムアウトしやすいので、残行を一括書き戻す
  const lastRow = inboxSheet.getLastRow();
  if (lastRow > 1) {
    inboxSheet.getRange(2, 1, lastRow - 1, 3).clearContent();
  }
  if (keepRows.length > 0) {
    inboxSheet.getRange(2, 1, keepRows.length, 3).setValues(keepRows);
  }
  const excess = inboxSheet.getLastRow() - (1 + keepRows.length);
  if (excess > 0) {
    inboxSheet.deleteRows(2 + keepRows.length, excess);
  }

  invalidateCache();
  return { success: true, count: toAppend.length };
}

function isExcludedDataLocation(folder) {
  if (!folder) return true;
  const name = String(folder);
  return name === '__SYSTEM__' || name === '🗑️ ゴミ箱' || name.indexOf('ゴミ箱') !== -1;
}

function buildDataContentSet() {
  const dataSheet = getSheet('DATA');
  const rows = dataSheet.getDataRange().getValues();
  const contentSet = {};
  for (let i = 1; i < rows.length; i++) {
    const folder = rows[i][2];
    const content = rows[i][4];
    if (isExcludedDataLocation(folder)) continue;
    if (content == null || content === '') continue;
    contentSet[String(content).trim()] = true;
  }
  return contentSet;
}

function findExactContentsInData(contents) {
  if (!contents || contents.length === 0) return { matches: [] };
  const contentSet = buildDataContentSet();
  const matches = [];
  const seen = {};
  contents.forEach(function (content) {
    const key = String(content || '').trim();
    if (!key || seen[key]) return;
    if (contentSet[key]) {
      seen[key] = true;
      matches.push(key);
    }
  });
  return { matches: matches };
}

function purgeInboxExactDuplicates() {
  const contentSet = buildDataContentSet();
  const inboxSheet = getSheet('INBOX');
  const inboxRows = inboxSheet.getDataRange().getValues();
  const toTrash = [];
  const purgedContents = [];

  for (let i = 1; i < inboxRows.length; i++) {
    const id = inboxRows[i][0];
    const content = inboxRows[i][2];
    if (!id || content == null || content === '') continue;
    const key = String(content).trim();
    if (contentSet[key]) {
      toTrash.push({ id: id, folder: '🗑️ ゴミ箱', file: '削除履歴' });
      purgedContents.push(key);
    }
  }

  if (toTrash.length === 0) {
    return { success: true, count: 0, purgedContents: [] };
  }

  const moved = moveInboxItems(toTrash);
  return {
    success: !!moved.success,
    count: moved.count || 0,
    purgedContents: purgedContents
  };
}

function searchItems(keyword) {
  if (!keyword || !String(keyword).trim()) return [];
  const kw = String(keyword).trim().toLowerCase();
  const dataSheet = getSheet('DATA');
  const rows = dataSheet.getDataRange().getValues();
  const results = [];
  for (let i = 1; i < rows.length; i++) {
    const folder = rows[i][2];
    const file = rows[i][3];
    if (isExcludedDataLocation(folder)) continue;
    if (file && String(file) === '削除履歴') continue;
    const content = rows[i][4];
    if ((folder && String(folder).toLowerCase().includes(kw)) ||
        (file && String(file).toLowerCase().includes(kw)) ||
        (content && String(content).toLowerCase().includes(kw))) {
      const rawTs = rows[i][1];
      results.push({
        id: rows[i][0],
        timestamp: formatJstDate_(rawTs),
        sortKey: rawTs ? new Date(rawTs).getTime() : 0,
        folder: folder,
        file: file,
        content: content,
        isInbox: false
      });
    }
  }
  results.sort(function (a, b) { return (b.sortKey || 0) - (a.sortKey || 0); });
  return results.map(function (r) {
    delete r.sortKey;
    return r;
  });
}

function searchData(keyword) {
  if (!keyword || !String(keyword).trim()) return [];
  const kw = String(keyword).trim().toLowerCase();
  const results = [];

  const inboxSheet = getSheet('INBOX');
  const inboxRows = inboxSheet.getDataRange().getValues();
  for (let i = 1; i < inboxRows.length; i++) {
    const content = inboxRows[i][2];
    if (content && String(content).toLowerCase().includes(kw)) {
      const ts = inboxRows[i][1];
      results.push({
        id: inboxRows[i][0],
        timestamp: formatJstDate_(ts),
        sortKey: ts ? new Date(ts).getTime() : 0,
        folder: 'INBOX',
        file: '未整理',
        content: content,
        isInbox: true
      });
    }
  }

  const dataSheet = getSheet('DATA');
  const rows = dataSheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const folder = rows[i][2];
    const file = rows[i][3];
    // ゴミ箱・システムは検索対象外（削除済みの再表示を防ぐ）
    if (isExcludedDataLocation(folder)) continue;
    if (file && String(file) === '削除履歴') continue;
    const content = rows[i][4];
    if ((folder && String(folder).toLowerCase().includes(kw)) ||
        (file && String(file).toLowerCase().includes(kw)) ||
        (content && String(content).toLowerCase().includes(kw))) {
      const rawTs = rows[i][1];
      results.push({
        id: rows[i][0],
        timestamp: formatJstDate_(rawTs),
        sortKey: rawTs ? new Date(rawTs).getTime() : 0,
        folder: folder,
        file: file,
        content: content,
        isInbox: false
      });
    }
  }
  results.sort(function (a, b) { return (b.sortKey || 0) - (a.sortKey || 0); });
  return results.map(function (r) {
    delete r.sortKey;
    return r;
  });
}

function getConfigList() {
  const sheet = getSheet('CONFIG');
  const rows = sheet.getDataRange().getValues();
  const list = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] || rows[i][1]) list.push({ folder: rows[i][0], file: rows[i][1] });
  }
  return list;
}

function addConfigRecord(folder, file) {
  if (!folder || !String(folder).trim()) return false;
  const folderValue = String(folder).trim();
  const fileValue = file == null ? '' : String(file).trim();
  const sheet = getSheet('CONFIG');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === folderValue && String(rows[i][1] == null ? '' : rows[i][1]) === fileValue) {
      return true;
    }
  }
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 2).setValues([[folderValue, fileValue]]);
  invalidateCache();
  return true;
}

function deleteConfigRecord(folder, file) {
  const sheet = getSheet('CONFIG');
  const rows = sheet.getDataRange().getValues();
  const fileValue = file == null ? '' : file;
  const keepRows = [];
  let changed = false;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] === folder && rows[i][1] === fileValue) {
      changed = true;
    } else {
      keepRows.push([rows[i][0], rows[i][1]]);
    }
  }
  if (!changed) return true;
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 2).clearContent();
  }
  if (keepRows.length > 0) {
    sheet.getRange(2, 1, keepRows.length, 2).setValues(keepRows);
  }
  const excess = lastRow - (1 + keepRows.length);
  if (excess > 0) {
    sheet.deleteRows(2 + keepRows.length, excess);
  }
  invalidateCache();
  return true;
}

function updateConfigRecord(oldFolder, oldFile, newFolder, newFile) {
  if (!newFolder || !String(newFolder).trim()) return false;

  const oldFileValue = oldFile == null ? '' : oldFile;
  const newFolderValue = String(newFolder).trim();
  const newFileValue = newFile == null ? '' : String(newFile).trim();

  // ファイル指定ありのときは新ファイル名も必須
  if (oldFileValue !== '' && newFileValue === '') return false;

  const configSheet = getSheet('CONFIG');
  const configRows = configSheet.getDataRange().getValues();
  let configChanged = false;
  let stopped = false;
  const nextConfigRows = [];

  for (let i = 1; i < configRows.length; i++) {
    const curFolder = configRows[i][0];
    const curFile = configRows[i][1];
    if (!stopped && curFolder === oldFolder && (oldFileValue === '' || curFile === oldFileValue)) {
      const nextFile = oldFileValue === '' && newFileValue === '' ? curFile : newFileValue;
      nextConfigRows.push([newFolderValue, nextFile]);
      configChanged = true;
      if (oldFileValue !== '') stopped = true;
    } else {
      nextConfigRows.push([curFolder, curFile]);
    }
  }
  if (configChanged && nextConfigRows.length > 0) {
    configSheet.getRange(2, 1, nextConfigRows.length, 2).setValues(nextConfigRows);
  }

  const dataSheet = getSheet('DATA');
  const dataRows = dataSheet.getDataRange().getValues();
  let dataChanged = false;
  const colCD = [];
  for (let i = 1; i < dataRows.length; i++) {
    const curFolder = dataRows[i][2];
    const curFile = dataRows[i][3];
    if (curFolder === oldFolder && (oldFileValue === '' || curFile === oldFileValue)) {
      const nextFile = oldFileValue === '' && newFileValue === '' ? curFile : newFileValue;
      colCD.push([newFolderValue, nextFile]);
      dataChanged = true;
    } else {
      colCD.push([curFolder, curFile]);
    }
  }
  if (dataChanged && colCD.length > 0) {
    dataSheet.getRange(2, 3, colCD.length, 2).setValues(colCD);
  }

  if (configChanged || dataChanged) invalidateCache();
  return true;
}

function getFolderFileItems(folder, file) {
  const dataSheet = getSheet('DATA');
  const rows = dataSheet.getDataRange().getValues();
  const results = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][2] === folder && rows[i][3] === file) {
      results.push({
        id: rows[i][0],
        timestamp: formatJstDate_(rows[i][1]),
        content: rows[i][4]
      });
    }
  }
  return results;
}

/** DATA を1回読んで folder→file→items にまとめる（N回 getFolderFileItems の代替） */
function getAllDataGrouped(opts) {
  opts = opts || {};
  const includeSystem = !!opts.includeSystem;
  const includeTrash = !!opts.includeTrash;
  const dataSheet = getSheet('DATA');
  const rows = dataSheet.getDataRange().getValues();
  const grouped = {};
  const items = [];

  for (let i = 1; i < rows.length; i++) {
    const folder = rows[i][2];
    const file = rows[i][3];
    if (!folder) continue;
    const folderName = String(folder);
    if (!includeTrash && folderName.indexOf('ゴミ箱') !== -1) continue;
    if (!includeSystem && folderName === '__SYSTEM__') continue;

    const entry = {
      id: rows[i][0],
      timestamp: formatJstDate_(rows[i][1]),
      content: rows[i][4]
    };
    if (!grouped[folderName]) grouped[folderName] = {};
    if (!grouped[folderName][file]) grouped[folderName][file] = [];
    grouped[folderName][file].push(entry);
    items.push({
      id: entry.id,
      timestamp: entry.timestamp,
      content: entry.content,
      folder: folderName,
      file: file
    });
  }

  return { grouped: grouped, items: items };
}

function deleteDataRecord(id) {
  return deleteDataRecords([id]);
}

/** 物理削除（全件書き戻し）ではなくゴミ箱へ論理移動 */
function deleteDataRecords(ids) {
  if (!ids || ids.length === 0) return { success: true, count: 0 };
  const moves = [];
  ids.forEach(function (id) {
    if (id != null && id !== '') {
      moves.push({ id: id, folder: DATA_TRASH_FOLDER, file: DATA_TRASH_FILE });
    }
  });
  return moveDataRecords(moves);
}

function isSystemSnapshotTrashRow_(folder, file, content) {
  if (String(folder || '') !== DATA_TRASH_FOLDER || String(file || '') !== DATA_TRASH_FILE) {
    return false;
  }
  const text = String(content == null ? '' : content).trim();
  if (!text || text.charAt(0) !== '{' || text.charAt(text.length - 1) !== '}') return false;
  try {
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    if ('content' in obj || 'folder' in obj || 'file' in obj) return false;
    if (typeof obj.v !== 'number' || typeof obj.updatedAt !== 'string') return false;
    return !!(
      'library' in obj ||
      'tasks' in obj ||
      'favorites' in obj ||
      'profiles' in obj ||
      'startAt' in obj ||
      'masters' in obj ||
      'intakes' in obj ||
      'routines' in obj
    );
  } catch (e) {
    return false;
  }
}

/** ゴミ箱内の古いシステム同期スナップショットJSONのみ物理削除（ユーザーメモは保護） */
function purgeSystemTrash() {
  const sheet = getSheet('DATA');
  const rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return { success: true, count: 0 };
  const keepRows = [];
  let purged = 0;
  for (let i = 1; i < rows.length; i++) {
    if (isSystemSnapshotTrashRow_(rows[i][2], rows[i][3], rows[i][4])) {
      purged++;
    } else {
      keepRows.push([rows[i][0], rows[i][1], rows[i][2], rows[i][3], rows[i][4]]);
    }
  }
  if (purged === 0) return { success: true, count: 0 };
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 5).clearContent();
  }
  if (keepRows.length > 0) {
    sheet.getRange(2, 1, keepRows.length, 5).setValues(keepRows);
  }
  const excess = lastRow - (1 + keepRows.length);
  if (excess > 0) {
    sheet.deleteRows(2 + keepRows.length, excess);
  }
  invalidateCache();
  return { success: true, count: purged };
}

function addDataRecord(folder, file, content) {
  if (!content || !String(content).trim()) return { success: false };
  const sheet = getSheet('DATA');
  const id = Utilities.getUuid();
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 5).setValues([[id, new Date(), folder, file, content]]);
  invalidateCache();
  return { success: true, id: id };
}

function addManyDataRecords(items) {
  const rows = (items || [])
    .filter(function (item) { return item && item.content && String(item.content).trim(); })
    .map(function (item) {
      return [Utilities.getUuid(), new Date(), item.folder, item.file, item.content];
    });
  if (rows.length === 0) return { success: true, count: 0, ids: [] };
  const sheet = getSheet('DATA');
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
  invalidateCache();
  return { success: true, count: rows.length, ids: rows.map(function (r) { return String(r[0]); }) };
}

function moveDataRecord(id, folder, file) {
  return moveDataRecords([{ id: id, folder: folder, file: file }]).count > 0;
}

/** Folder/File 列を1回の setValues で更新（行ごとの API 連打を避ける） */
function moveDataRecords(items) {
  if (!items || items.length === 0) return { success: true, count: 0 };
  const byId = {};
  items.forEach(function (item) {
    if (item && item.id != null && item.id !== '') byId[String(item.id)] = item;
  });

  const dataSheet = getSheet('DATA');
  const rows = dataSheet.getDataRange().getValues();
  if (rows.length <= 1) return { success: true, count: 0 };

  const colCD = [];
  let count = 0;
  for (let i = 1; i < rows.length; i++) {
    const target = byId[String(rows[i][0])];
    if (target) {
      colCD.push([target.folder, target.file]);
      count++;
    } else {
      colCD.push([rows[i][2], rows[i][3]]);
    }
  }
  if (count === 0) return { success: true, count: 0 };

  dataSheet.getRange(2, 3, colCD.length, 2).setValues(colCD);
  invalidateCache();
  return { success: true, count: count };
}

/**
 * ===== ガント × Googleカレンダー連携 =====
 * 初回のみ: エディタで authorizeGanttCalendar を実行し、カレンダー権限を許可する。
 */
function authorizeGanttCalendar() {
  const cal = CalendarApp.getDefaultCalendar();
  const name = cal ? cal.getName() : '';
  return { success: !!cal, calendar: name };
}

function formatGanttCalendarError_(err) {
  const msg = err ? String(err.message || err) : 'unknown';
  if (/does not have permission|Required permissions|Authorization is required|認可|権限/i.test(msg)) {
    return 'カレンダー権限が未許可です。Apps Script で authorizeGanttCalendar を実行して許可してください';
  }
  return msg;
}

function parseGanttDateForCalendar_(str, addDays) {
  if (!str) return new Date();
  const parts = String(str).split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10) + (addDays || 0);
  return new Date(y, m, d);
}

function syncGanttCalendarEvent(task) {
  if (!task || !task.title) {
    return { success: false, error: 'task or title missing' };
  }
  try {
    const cal = CalendarApp.getDefaultCalendar();
    if (!cal) {
      return { success: false, error: 'デフォルトのGoogleカレンダーが見つかりません' };
    }
    const title = (task.done ? '【完了】' : '') + String(task.title).trim();
    const startDate = parseGanttDateForCalendar_(task.start, 0);
    const endDate = parseGanttDateForCalendar_(task.end || task.start, 1);
    const desc = '[DUMPガント連携]\nタスクID: ' + (task.id || '') + '\n期間: ' + (task.start || '') + ' 〜 ' + (task.end || '') + (task.done ? '\nステータス: 完了' : '');

    let event = null;
    if (task.googleEventId) {
      try {
        event = cal.getEventById(task.googleEventId);
      } catch (_) {
        event = null;
      }
    }

    if (event) {
      event.setTitle(title);
      event.setAllDayDates(startDate, endDate);
      event.setDescription(desc);
      return { success: true, googleEventId: event.getId(), updated: true };
    } else {
      const created = cal.createAllDayEvent(title, startDate, endDate, {
        description: desc
      });
      return { success: true, googleEventId: created.getId(), created: true };
    }
  } catch (err) {
    return { success: false, error: formatGanttCalendarError_(err) };
  }
}

function deleteGanttCalendarEvent(googleEventId) {
  if (!googleEventId) return { success: true };
  try {
    const cal = CalendarApp.getDefaultCalendar();
    if (!cal) return { success: false, error: 'カレンダーが見つかりません' };
    const event = cal.getEventById(googleEventId);
    if (event) {
      event.deleteEvent();
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: formatGanttCalendarError_(err) };
  }
}

function syncAllGanttToCalendar(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  const results = [];
  let ok = 0;
  let fail = 0;
  let firstError = '';
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t && t.title) {
      const res = syncGanttCalendarEvent(t);
      const succeeded = !!(res && res.success && res.googleEventId);
      if (succeeded) ok++;
      else {
        fail++;
        if (!firstError && res && res.error) firstError = String(res.error);
      }
      results.push({
        id: t.id,
        success: succeeded,
        googleEventId: succeeded ? res.googleEventId : '',
        error: res && res.error
      });
    }
  }
  return {
    success: fail === 0 && ok > 0,
    ok: ok,
    fail: fail,
    error: fail ? (firstError || 'カレンダー同期に失敗しました') : undefined,
    results: results
  };
}

function getTodayCalendarEvents() {
  try {
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const nowMs = now.getTime();
    const events = [];
    const calendars = [];
    const seen = {};
    const defaultCal = CalendarApp.getDefaultCalendar();
    const defaultCalId = defaultCal ? defaultCal.getId() : '';
    CalendarApp.getAllCalendars().forEach(function (cal) {
      if (!cal || cal.isHidden()) return;
      const calId = String(cal.getId() || '');
      const calName = String(cal.getName() || '').trim() || calId;
      const calColor = String(cal.getColor() || '');
      calendars.push({
        id: calId,
        name: calName,
        color: calColor,
        isPrimary: !!defaultCalId && calId === defaultCalId
      });
      cal.getEvents(dayStart, dayEnd).forEach(function (ev) {
        const start = ev.getStartTime().getTime();
        const end = ev.getEndTime().getTime();
        if (end <= nowMs) return;
        const title = String(ev.getTitle() || '').trim() || '(タイトルなし)';
        const allDay = ev.isAllDayEvent();
        const dedupeKey = calId + '|' + title + '|' + start + '|' + end;
        if (seen[dedupeKey]) return;
        seen[dedupeKey] = true;
        events.push({ title: title, start: start, end: end, allDay: allDay, calendar: calName, calendarId: calId });
      });
    });
    events.sort(function (a, b) {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.start - b.start || a.end - b.end;
    });
    return {
      success: true,
      date: Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd'),
      fetchedAt: nowMs,
      calendars: calendars,
      events: events.slice(0, 40)
    };
  } catch (err) {
    return { success: false, error: formatGanttCalendarError_(err) };
  }
}

function cleanJanProductName_(raw) {
  let s = String(raw || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  s = s.replace(/【[^】]*】/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > 80) s = s.slice(0, 80).trim();
  return s;
}

function findYahooProductName_(root) {
  let visited = 0;
  function isValidCandidate(s) {
    const cleaned = cleanJanProductName_(s);
    if (!cleaned || cleaned.length < 4) return false;
    if (cleaned.indexOf('Yahoo') !== -1 || cleaned.indexOf('ショッピング') !== -1) return false;
    return cleaned;
  }
  function scan(node, depth, insideProductList) {
    if (!node || depth > 10 || visited > 1500) return '';
    visited++;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length && i < 20; i++) {
        const hit = scan(node[i], depth + 1, insideProductList);
        if (hit) return hit;
      }
      return '';
    }
    if (typeof node !== 'object') return '';
    if (insideProductList && (typeof node.name === 'string' || typeof node.title === 'string') && (node.price != null || node.janCode != null || node.code != null || node.url != null || node.image != null)) {
      const cand = isValidCandidate(node.name || node.title);
      if (cand) return cand;
    }
    const keys = Object.keys(node);
    const priorityKeys = ['hits', 'items', 'products', 'searchResult', 'searchResults', 'props', 'pageProps'];
    for (let i = 0; i < priorityKeys.length; i++) {
      const pk = priorityKeys[i];
      if (node[pk] != null) {
        const markList = insideProductList || pk === 'hits' || pk === 'items' || pk === 'products';
        const hit = scan(node[pk], depth + 1, markList);
        if (hit) return hit;
      }
    }
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (priorityKeys.indexOf(k) !== -1) continue;
      if (typeof node[k] === 'object' && node[k] !== null) {
        const hit = scan(node[k], depth + 1, insideProductList);
        if (hit) return hit;
      }
    }
    return '';
  }
  return scan(root, 0, false);
}

function isWeakJanName_(name, code) {
  const s = String(name || '').replace(/\s+/g, '').trim();
  if (!s || s.length < 2) return true;
  if (code && s === String(code || '')) return true;
  if (/^\d+$/.test(s)) return true;
  return false;
}

function normalizeJanImageUrl_(url) {
  let u = String(url || '').trim();
  if (u.indexOf('//') === 0) u = 'https:' + u;
  if (!/^https:\/\//i.test(u)) return '';
  u = u.replace(/\/i\/j\//, '/i/n/').replace(/\?resolution=2x$/i, '');
  if (u.length > 500) return '';
  return u;
}

function collectOffProductImages_(product) {
  const urls = [];
  if (!product || typeof product !== 'object') return urls;
  const keys = ['image_front_small_url', 'image_small_url', 'image_front_url', 'image_url', 'image_packaging_small_url', 'image_packaging_url'];
  for (let i = 0; i < keys.length; i++) {
    if (product[keys[i]]) urls.push(String(product[keys[i]]));
  }
  return urls;
}

function decodeHtmlEntities_(raw) {
  return String(raw || '')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function collectRakutenHits_(html) {
  const hits = [];
  const seen = {};
  const re = /<img\b[^>]*>/gi;
  let match;
  while ((match = re.exec(html)) && hits.length < 24) {
    const tag = match[0];
    const srcMatch = tag.match(/\bsrc="(https:\/\/tshop\.r10s\.jp\/[^"]+)"/i);
    if (!srcMatch) continue;
    const base = srcMatch[1].replace(/\?.*$/, '');
    if (seen[base]) continue;
    seen[base] = true;
    const altMatch = tag.match(/\balt="([^"]*)"/i);
    const name = cleanJanProductName_(decodeHtmlEntities_(altMatch ? altMatch[1] : ''));
    hits.push({ name: name, imageUrl: srcMatch[1], jan: '' });
  }
  return hits;
}

function isAllowedJanImageHost_(url) {
  const match = String(url || '').match(/^https:\/\/([^\/?#]+)/i);
  if (!match) return false;
  const host = match[1].toLowerCase();
  return host === 'yimg.jp' || host.endsWith('.yimg.jp')
    || host === 'openfoodfacts.org' || host.endsWith('.openfoodfacts.org')
    || host === 'r10s.jp' || host.endsWith('.r10s.jp')
    || host === 'rakuten.co.jp' || host.endsWith('.rakuten.co.jp');
}

function fetchJanImage(url) {
  const normalized = normalizeJanImageUrl_(url);
  if (!normalized || !isAllowedJanImageHost_(normalized)) {
    return { success: false, error: 'bad_url' };
  }
  try {
    const res = UrlFetchApp.fetch(normalized, {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DumpApp/1.0)', 'Accept': 'image/*,*/*;q=0.8' }
    });
    if (res.getResponseCode() !== 200) return { success: false, error: 'upstream' };
    const blob = res.getBlob();
    const mime = String(blob.getContentType() || '').toLowerCase();
    if (mime.indexOf('image/') !== 0) return { success: false, error: 'not_image' };
    const bytes = blob.getBytes();
    if (!bytes || !bytes.length || bytes.length > 1500000) return { success: false, error: 'too_large' };
    return { success: true, dataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(bytes) };
  } catch (e) {
    return { success: false, error: 'upstream' };
  }
}

function collectYahooShoppingHits_(root) {
  const hits = [];
  let groups = null;
  try {
    groups = root.props.initialState.bff.searchResults.items;
  } catch (e) {
    groups = null;
  }
  if (!groups || typeof groups !== 'object') return hits;
  const groupKeys = Object.keys(groups);
  for (let g = 0; g < groupKeys.length; g++) {
    const blocks = groups[groupKeys[g]];
    if (!Array.isArray(blocks)) continue;
    for (let b = 0; b < blocks.length; b++) {
      const block = blocks[b];
      if (!block || block.type !== 'RESULT' || !block.content || !Array.isArray(block.content.items)) continue;
      const items = block.content.items;
      for (let i = 0; i < items.length; i++) {
        const it = items[i] || {};
        const image = it.image || {};
        const imageUrl = typeof image === 'string' ? image : (image.imageUrl || '');
        const name = cleanJanProductName_(it.name || it.title || '');
        const jan = String(it.janCode || it.jan || '').replace(/[^\dA-Za-z]/g, '');
        if (!name && !imageUrl) continue;
        hits.push({ name: name, imageUrl: String(imageUrl || ''), jan: jan });
        if (hits.length >= 30) return hits;
      }
    }
  }
  return hits;
}

function lookupJanProduct(barcode, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const includeImages = !!opts.includeImages;
  const wantDebug = !!opts.debug;
  const extraQuery = String(opts.query || '').replace(/\s+/g, ' ').trim();
  const code = String(barcode || '').replace(/[^\dA-Za-z]/g, '').trim();
  const searchTerm = code || extraQuery;
  if (!searchTerm) return { success: false, name: '', source: '', images: [] };

  const images = [];
  const seenImages = {};
  function addImage(url, title) {
    if (!includeImages || images.length >= 8) return;
    const normalized = normalizeJanImageUrl_(url);
    if (!normalized || seenImages[normalized]) return;
    seenImages[normalized] = true;
    images.push({ url: normalized, title: cleanJanProductName_(title || '') });
  }

  let foundName = '';
  let foundSource = '';
  const offImageUrls = [];
  const candidates = [];
  if (code) {
    candidates.push(code);
    if (code.length === 13 && code.charAt(0) === '0') candidates.push(code.slice(1));
  }

  // 1. OpenFoodFacts API
  for (let i = 0; i < candidates.length; i++) {
    try {
      const url = 'https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(candidates[i]) + '.json?fields=product_name,product_name_ja,brands,image_front_url,image_front_small_url,image_url,image_small_url,image_packaging_url,image_packaging_small_url';
      const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        const json = JSON.parse(res.getContentText() || '{}');
        if (json && json.status === 1 && json.product) {
          const p = json.product;
          const baseName = (p.product_name_ja || p.product_name || '').trim();
          const brand = (p.brands || '').split(',')[0].trim();
          let fullName = baseName;
          if (brand && baseName && baseName.toLowerCase().indexOf(brand.toLowerCase()) === -1) {
            fullName = brand + ' ' + baseName;
          }
          const cleaned = cleanJanProductName_(fullName || brand);
          if (cleaned && !isWeakJanName_(cleaned, code) && !foundName) {
            foundName = cleaned;
            foundSource = 'openfoodfacts';
          }
          if (includeImages) {
            const offImages = collectOffProductImages_(p);
            for (let k = 0; k < offImages.length; k++) offImageUrls.push({ url: offImages[k], title: cleaned || foundName });
          }
          if (foundName && !includeImages) {
            return { success: true, name: foundName, source: foundSource, images: [] };
          }
        }
      }
    } catch (e) {}
  }

  // 2. UPCitemdb Trial API（商品名がまだ無いとき）
  if (!foundName) {
    for (let i = 0; i < candidates.length; i++) {
      try {
        const url = 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(candidates[i]);
        const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
        if (res.getResponseCode() === 200) {
          const json = JSON.parse(res.getContentText() || '{}');
          if (json && json.items && json.items.length > 0 && json.items[0].title) {
            const item = json.items[0];
            const cleaned = cleanJanProductName_(item.title);
            if (cleaned && !isWeakJanName_(cleaned, code)) {
              foundName = cleaned;
              foundSource = 'upcitemdb';
            }
            if (includeImages && item.images && item.images.length) {
              for (let k = 0; k < item.images.length && k < 4; k++) addImage(item.images[k], cleaned || item.title);
            }
            if (foundName && !includeImages) {
              return { success: true, name: foundName, source: foundSource, images: [] };
            }
            if (foundName) break;
          }
        }
      } catch (e) {}
    }
  }

  // 3. 楽天市場（GASから取得できる商品画像）。取れなければ Yahoo!ショッピング
  let shopDebug = null;
  if (!foundName || includeImages) {
    try {
      const url = 'https://search.rakuten.co.jp/search/mall/' + encodeURIComponent(searchTerm) + '/';
      const res = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        followRedirects: true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Accept-Language': 'ja,en;q=0.8',
          'Accept': 'text/html,application/xhtml+xml'
        }
      });
      const html = res.getContentText() || '';
      if (wantDebug) shopDebug = { rakutenStatus: res.getResponseCode(), rakutenLen: html.length };
      if (res.getResponseCode() === 200) {
        const hits = collectRakutenHits_(html);
        if (wantDebug && shopDebug) shopDebug.rakutenHits = hits.length;
        if (!foundName) {
          for (let i = 0; i < hits.length; i++) {
            if (hits[i].name && !isWeakJanName_(hits[i].name, code)) {
              foundName = hits[i].name;
              foundSource = 'rakuten';
              break;
            }
          }
        }
        if (includeImages) {
          for (let i = 0; i < hits.length; i++) addImage(hits[i].imageUrl, hits[i].name || foundName);
        }
      }
    } catch (e) {
      if (wantDebug) shopDebug = { rakutenError: String(e) };
    }
  }

  // 4. Yahoo!ショッピング検索（楽天で名前も画像も取れなかったとき）
  if (!foundName || (includeImages && images.length === 0)) {
    try {
      const url = 'https://shopping.yahoo.co.jp/search?p=' + encodeURIComponent(searchTerm);
      const res = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        followRedirects: true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Accept-Language': 'ja,en;q=0.8',
          'Accept': 'text/html,application/xhtml+xml'
        }
      });
      if (wantDebug) {
        const raw = res.getContentText() || '';
        shopDebug = shopDebug || {};
        shopDebug.yahooStatus = res.getResponseCode();
        shopDebug.yahooLen = raw.length;
      }
      if (res.getResponseCode() === 200) {
        const html = res.getContentText() || '';
        const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (nextMatch && nextMatch[1]) {
          const data = JSON.parse(nextMatch[1]);
          const hits = collectYahooShoppingHits_(data);
          let pool = hits;
          if (code) {
            const matched = [];
            for (let i = 0; i < hits.length; i++) {
              if (hits[i].jan === code) matched.push(hits[i]);
            }
            if (matched.length) pool = matched;
          }
          if (!foundName) {
            for (let i = 0; i < pool.length; i++) {
              if (pool[i].name && !isWeakJanName_(pool[i].name, code)) {
                foundName = pool[i].name;
                foundSource = 'yahoo_shopping';
                break;
              }
            }
          }
          if (!foundName) {
            const structuredName = findYahooProductName_(data);
            if (structuredName) {
              foundName = structuredName;
              foundSource = 'yahoo_shopping';
            } else {
              const str = JSON.stringify(data);
              const nameMatch = str.match(/"name":"([^"]{4,120})"/);
              if (nameMatch && nameMatch[1]) {
                const cleaned = cleanJanProductName_(nameMatch[1]);
                if (cleaned && !isWeakJanName_(cleaned, code) && cleaned.indexOf('Yahoo') === -1) {
                  foundName = cleaned;
                  foundSource = 'yahoo_shopping';
                }
              }
            }
          }
          if (includeImages) {
            for (let i = 0; i < pool.length; i++) addImage(pool[i].imageUrl, pool[i].name || foundName);
          }
          if (wantDebug && shopDebug) {
            shopDebug.yahooHits = hits.length;
            shopDebug.yahooPooled = pool.length;
          }
        }
      }
    } catch (e) {
      if (wantDebug) {
        shopDebug = shopDebug || {};
        shopDebug.yahooError = String(e);
      }
    }
  }

  if (includeImages) {
    for (let i = 0; i < offImageUrls.length; i++) addImage(offImageUrls[i].url, offImageUrls[i].title || foundName);
  }

  if (!foundName && images.length === 0) {
    const empty = { success: false, name: '', source: '', images: [] };
    if (wantDebug) empty.shop = shopDebug;
    return empty;
  }
  const result = { success: true, name: foundName, source: foundSource, images: images };
  if (wantDebug) result.shop = shopDebug;
  return result;
}

// ============================================================
// Gemini / Google ToDoリスト (Google Tasks) 自動取り込みブリッジ
// ============================================================
const DUMP_TASKS_PROP_TOKEN = 'DUMP_TASKS_WEBHOOK_TOKEN';
const DUMP_TASKS_PROP_LIST_NAME = 'DUMP_TASKS_LIST_NAME';
const DUMP_TASKS_PROP_WATCH_DEFAULT = 'DUMP_TASKS_WATCH_DEFAULT_PREFIX';
const DUMP_TASKS_PROP_WORKER_URL = 'DUMP_TASKS_WORKER_URL';
const DUMP_TASKS_PROP_LAST_SYNC = 'DUMP_TASKS_LAST_SYNC_AT';
const DUMP_TASKS_PROP_LAST_STATUS = 'DUMP_TASKS_LAST_STATUS';
const DUMP_TASKS_PROP_LOGS = 'DUMP_TASKS_RECENT_LOGS';
const DUMP_TASKS_PROP_FAILS = 'DUMP_TASKS_FAIL_COUNTS';
const DUMP_TASKS_DEFAULT_LIST_NAME = 'DUMP';
const DUMP_TASKS_DEFAULT_WORKER_URL = 'https://dump-media.hatterisk3.workers.dev';
const DUMP_TASKS_SCRIPT_EDITOR_URL = 'https://script.google.com/home/projects/18LfPuKqF7xKt_ab8uP6dEpdg9hKK9tLimh_jYrgVvfTnDOrau5xcvfRV/edit';

function getDumpTasksConfig_() {
  const props = PropertiesService.getScriptProperties();
  const listName = String(props.getProperty(DUMP_TASKS_PROP_LIST_NAME) || DUMP_TASKS_DEFAULT_LIST_NAME).trim() || DUMP_TASKS_DEFAULT_LIST_NAME;
  const watchRaw = props.getProperty(DUMP_TASKS_PROP_WATCH_DEFAULT);
  const watchDefaultPrefix = watchRaw === null ? true : String(watchRaw) !== '0';
  const workerUrl = String(props.getProperty(DUMP_TASKS_PROP_WORKER_URL) || DUMP_TASKS_DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const token = String(props.getProperty(DUMP_TASKS_PROP_TOKEN) || '').trim();
  const lastSyncAt = String(props.getProperty(DUMP_TASKS_PROP_LAST_SYNC) || '');
  const lastStatus = String(props.getProperty(DUMP_TASKS_PROP_LAST_STATUS) || '');
  let recentLogs = [];
  try {
    const rawLogs = props.getProperty(DUMP_TASKS_PROP_LOGS);
    const parsed = rawLogs ? JSON.parse(rawLogs) : [];
    if (Array.isArray(parsed)) recentLogs = parsed;
  } catch (_) { }
  return {
    token,
    listName,
    watchDefaultPrefix,
    workerUrl,
    lastSyncAt,
    lastStatus,
    recentLogs
  };
}

function listGoogleTaskListsSafe_() {
  try {
    if (typeof Tasks === 'undefined' || !Tasks || !Tasks.Tasklists) {
      return { ok: false, authRequired: true, items: [], error: 'Google Tasks Advanced Service is not enabled' };
    }
    const res = Tasks.Tasklists.list({ maxResults: 50 });
    const items = (res && Array.isArray(res.items)) ? res.items : [];
    return { ok: true, authRequired: false, items: items, error: '' };
  } catch (e) {
    return { ok: false, authRequired: true, items: [], error: String(e) };
  }
}

function findOrCreateDumpTaskList_(listName, allowCreate) {
  const listed = listGoogleTaskListsSafe_();
  if (!listed.ok) return { ok: false, authRequired: true, list: null, lists: [], error: listed.error };
  const targetKey = String(listName || DUMP_TASKS_DEFAULT_LIST_NAME).trim().toLowerCase();
  let found = null;
  for (let i = 0; i < listed.items.length; i++) {
    const it = listed.items[i];
    if (it && String(it.title || '').trim().toLowerCase() === targetKey) {
      found = it;
      break;
    }
  }
  if (!found && allowCreate) {
    try {
      found = Tasks.Tasklists.insert({ title: String(listName || DUMP_TASKS_DEFAULT_LIST_NAME).trim() });
      if (found) listed.items.push(found);
    } catch (e) {
      return { ok: false, authRequired: true, list: null, lists: listed.items, error: String(e) };
    }
  }
  return { ok: true, authRequired: false, list: found, lists: listed.items, error: '' };
}

function hasDumpTasksTrigger_() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    for (let i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === 'pollDumpGoogleTasks') {
        return true;
      }
    }
  } catch (_) { }
  return false;
}

function ensureDumpTasksTrigger_(enabled) {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'pollDumpGoogleTasks') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  if (enabled) {
    ScriptApp.newTrigger('pollDumpGoogleTasks').timeBased().everyMinutes(1).create();
  }
}

function verifyWorkerTokenForTasks_(workerUrl, token) {
  if (!token || token.length < 32) return false;
  try {
    const res = UrlFetchApp.fetch(workerUrl + '/assistant/status', {
      method: 'get',
      headers: { 'X-Dump-Token': token },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return false;
    const data = JSON.parse(res.getContentText() || '{}');
    return Boolean(data && data.ok === true);
  } catch (_) {
    return false;
  }
}

function setupDumpTasksBridge() {
  const cfg = getDumpTasksConfig_();
  const listRes = findOrCreateDumpTaskList_(cfg.listName, true);
  ensureDumpTasksTrigger_(true);
  return {
    ok: listRes.ok,
    listTitle: listRes.list ? listRes.list.title : cfg.listName,
    triggerActive: hasDumpTasksTrigger_(),
    error: listRes.error || ''
  };
}

function getAssistantTasksBridgeStatus() {
  const cfg = getDumpTasksConfig_();
  const triggerActive = hasDumpTasksTrigger_();
  const listed = listGoogleTaskListsSafe_();
  const targetKey = cfg.listName.toLowerCase();
  const availableLists = listed.items.map(function (it) {
    return { id: String(it.id || ''), title: String(it.title || '') };
  });
  const targetListExists = availableLists.some(function (it) {
    return it.title.trim().toLowerCase() === targetKey;
  });
  return {
    ok: true,
    tokenConfigured: Boolean(cfg.token),
    triggerActive: triggerActive,
    listName: cfg.listName,
    watchDefaultPrefix: cfg.watchDefaultPrefix,
    availableLists: availableLists,
    targetListExists: targetListExists,
    authRequired: listed.authRequired,
    authError: listed.error,
    lastSyncAt: cfg.lastSyncAt,
    lastStatus: cfg.lastStatus,
    recentLogs: cfg.recentLogs,
    scriptEditorUrl: DUMP_TASKS_SCRIPT_EDITOR_URL
  };
}

function configureAssistantTasksBridge(params) {
  const p = params || {};
  const props = PropertiesService.getScriptProperties();
  const cfg = getDumpTasksConfig_();
  const enabled = p.enabled !== false && p.enabled !== 'false';
  const incomingToken = String(p.token || '').trim();
  const nextListName = String(p.listName || cfg.listName || DUMP_TASKS_DEFAULT_LIST_NAME).trim().slice(0, 40) || DUMP_TASKS_DEFAULT_LIST_NAME;
  const watchDefaultPrefix = p.watchDefaultPrefix === false || p.watchDefaultPrefix === 'false' || p.watchDefaultPrefix === '0' ? false : true;

  let activeToken = cfg.token;
  if (incomingToken) {
    if (!verifyWorkerTokenForTasks_(cfg.workerUrl, incomingToken)) {
      return { ok: false, error: 'invalid_token' };
    }
    props.setProperty(DUMP_TASKS_PROP_TOKEN, incomingToken);
    activeToken = incomingToken;
  }

  if (enabled && !activeToken) {
    return { ok: false, error: 'missing_token' };
  }

  props.setProperty(DUMP_TASKS_PROP_LIST_NAME, nextListName);
  props.setProperty(DUMP_TASKS_PROP_WATCH_DEFAULT, watchDefaultPrefix ? '1' : '0');

  ensureDumpTasksTrigger_(enabled);
  if (enabled) {
    findOrCreateDumpTaskList_(nextListName, true);
  }
  props.setProperty(DUMP_TASKS_PROP_LAST_STATUS, enabled ? '有効化しました（1分おきに自動確認）' : '自動取り込みを停止しました');
  return getAssistantTasksBridgeStatus();
}

function appendDumpTasksRecentLog_(entry) {
  const props = PropertiesService.getScriptProperties();
  let logs = [];
  try {
    const raw = props.getProperty(DUMP_TASKS_PROP_LOGS);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) logs = parsed;
  } catch (_) { }
  logs.unshift(entry);
  if (logs.length > 10) logs = logs.slice(0, 10);
  props.setProperty(DUMP_TASKS_PROP_LOGS, JSON.stringify(logs));
}

function completeGoogleTaskWithNote_(taskListId, task, noteText) {
  const patchBody = {
    status: 'completed',
    notes: noteText
  };
  try {
    Tasks.Tasks.patch(patchBody, taskListId, task.id);
    return true;
  } catch (_) {
    try {
      const updated = Object.assign({}, task, patchBody);
      Tasks.Tasks.update(updated, taskListId, task.id);
      return true;
    } catch (_) {
      return false;
    }
  }
}

function escapeRegExpForTasks_(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function unwrapQuotesForTasks_(str) {
  let s = String(str || '').trim();
  const pairs = [
    ['「', '」'],
    ['『', '』'],
    ['"', '"'],
    ["'", "'"],
    ['（', '）'],
    ['(', ')']
  ];
  for (let i = 0; i < pairs.length; i++) {
    const open = pairs[i][0];
    const close = pairs[i][1];
    if (s.length >= 2 && s.charAt(0) === open && s.charAt(s.length - 1) === close) {
      const inner = s.slice(1, -1).trim();
      if (inner) {
        s = inner;
        break;
      }
    }
  }
  return s;
}

function stripDumpPrefixTrailingVerb_(str) {
  let s = String(str || '').trim();
  if (!s) return '';
  // Preserve checklist commands like "買い物リストに卵を追加して"
  if (/リストに/.test(s) && /追加(?:して(?:おいて|くれ|ください|ね)?|する|しといて|お願い(?:します)?|ください)?[。！!]*$/.test(s)) {
    return unwrapQuotesForTasks_(s);
  }
  const patterns = [
    // Explicit "を" + action verb (e.g. "牛乳買うをメモ", "牛乳買うをメモして", "牛乳買うを追加して")
    /^(.+?)を(?:(?:メモ|記録|追加|登録|保存|入力)(?:して(?:おいて|くれ|ください|ね)?|する|しといて|お願い(?:します)?|ください)?|入れて(?:おいて|くれ|ください|ね)?|入れる)[。！!]*$/,
    // Action verb conjugated with して/する/入れて (e.g. "牛乳買うメモして", "「牛乳買う」メモして")
    /^(.+?)(?:[\s　]*)(?:(?:メモ|記録|追加|登録|保存|入力)(?:して(?:おいて|くれ|ください|ね)?|する|しといて|お願い(?:します)?|ください)|入れて(?:おいて|くれ|ください|ね)?|入れる)[。！!]*$/,
    // Quoted body + bare noun verb (e.g. "「牛乳買う」メモ")
    /^([「『"'(（].+[」』"')）])[\s　]*(?:メモ|記録|追加|登録|保存|入力)[。！!]*$/
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = s.match(patterns[i]);
    if (m && m[1] && m[1].trim()) {
      return unwrapQuotesForTasks_(m[1].trim());
    }
  }
  return unwrapQuotesForTasks_(s);
}

function extractDumpTaskBody_(title, listName) {
  const raw = String(title || '').trim();
  if (!raw) return '';

  const kwList = ['dump', 'ダンプ'];
  const custom = String(listName || '').trim();
  if (custom && custom.toLowerCase() !== 'dump' && custom !== 'ダンプ') {
    kwList.push(escapeRegExpForTasks_(custom));
  }
  const dumpKw = '(?:' + kwList.join('|') + ')';
  const bareVerbOnlyRe = /^(?:(?:を)?(?:メモ|記録|追加|登録|保存|入力)(?:して(?:おいて|くれ|ください|ね)?|する|しといて|お願い(?:します)?|ください)?|(?:を)?(?:入れて(?:おいて|くれ|ください|ね)?|入れる))[。！!]*$/;

  // 1. Prefix with explicit action label + delimiter: "ダンプにメモ：〇〇", "ダンプメモ 〇〇", "DUMPに記録: 〇〇"
  const p1 = new RegExp('^' + dumpKw + '(?:の?リスト)?(?:に|へ)?(?:メモ|記録|追加|登録|保存)[\\s　:：、,]+(.+)$', 'i');
  let m = raw.match(p1);
  if (m && m[1]) {
    const body = unwrapQuotesForTasks_(m[1]);
    return (body && !bareVerbOnlyRe.test(body)) ? body : '';
  }

  // 2. Prefix with に/へ: "ダンプに〇〇をメモして", "ダンプに〇〇をメモ", "ダンプに〇〇", "DUMPリストに〇〇を追加して"
  const p2 = new RegExp('^' + dumpKw + '(?:の?リスト)?(?:に|へ)[\\s　:：、,]*(.+)$', 'i');
  m = raw.match(p2);
  if (m && m[1]) {
    const rest = m[1].trim();
    if (!rest || bareVerbOnlyRe.test(rest)) return '';
    const body = stripDumpPrefixTrailingVerb_(rest);
    return (body && !bareVerbOnlyRe.test(body)) ? body : '';
  }

  // 3. Suffix forms: "〇〇をダンプにメモして", "〇〇をダンプにメモ", "〇〇をダンプに記録", "〇〇をダンプに追加",
  //    "〇〇をダンプに", "〇〇をダンプ", "〇〇 ダンプにメモして", "〇〇ダンプにメモして"
  const p3a = new RegExp('^(.+?)(?:を|[\\s　、,]*)?' + dumpKw + '(?:の?リスト)?(?:に|へ)(?:(?:メモ|記録|追加|登録|保存|入力)(?:して(?:おいて|くれ|ください|ね)?|する|しといて|お願い(?:します)?|ください)?|入れて(?:おいて|くれ|ください|ね)?|入れる)[。！!]*$', 'i');
  m = raw.match(p3a);
  if (m && m[1]) {
    const body = unwrapQuotesForTasks_(m[1].replace(/[を、,\s　]+$/, ''));
    return (body && !bareVerbOnlyRe.test(body)) ? body : '';
  }
  const p3b = new RegExp('^(.+?)(?:を|[\\s　、,]+)' + dumpKw + '(?:の?リスト)?(?:(?:に|へ)|(?:メモ|記録)(?:して(?:おいて|くれ|ください|ね)?|する|しといて)?)[。！!]*$', 'i');
  m = raw.match(p3b);
  if (m && m[1]) {
    const body = unwrapQuotesForTasks_(m[1]);
    return (body && !bareVerbOnlyRe.test(body)) ? body : '';
  }
  const p3c = new RegExp('^(.+?)を' + dumpKw + '(?:の?リスト)?[。！!]*$', 'i');
  m = raw.match(p3c);
  if (m && m[1]) {
    const body = unwrapQuotesForTasks_(m[1]);
    return (body && !bareVerbOnlyRe.test(body)) ? body : '';
  }

  // 4. Original prefix with delimiter or quote: "ダンプ、〇〇", "DUMP: 〇〇", "記録 〇〇", "ダンプ「〇〇」"
  const p4 = new RegExp('^(?:' + dumpKw + '|記録)(?:[\\s　:：、,]+(.+)|([「『].+[」』]))$', 'i');
  m = raw.match(p4);
  if (m && (m[1] || m[2])) {
    const body = unwrapQuotesForTasks_(m[1] || m[2]);
    return (body && !bareVerbOnlyRe.test(body)) ? body : '';
  }

  return '';
}

function pollDumpGoogleTasks() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { ok: false, error: 'busy', processedCount: 0, failedCount: 0 };
  }
  const props = PropertiesService.getScriptProperties();
  try {
    const cfg = getDumpTasksConfig_();
    const nowLabel = formatJstDate_(new Date());
    if (!cfg.token) {
      props.setProperty(DUMP_TASKS_PROP_LAST_SYNC, nowLabel);
      props.setProperty(DUMP_TASKS_PROP_LAST_STATUS, 'トークン未設定のためスキップ');
      return { ok: false, error: 'missing_token', processedCount: 0, failedCount: 0 };
    }

    const listRes = findOrCreateDumpTaskList_(cfg.listName, true);
    if (!listRes.ok) {
      props.setProperty(DUMP_TASKS_PROP_LAST_SYNC, nowLabel);
      props.setProperty(DUMP_TASKS_PROP_LAST_STATUS, 'Google Tasks の初回権限許可が必要です');
      return { ok: false, authRequired: true, error: listRes.error, processedCount: 0, failedCount: 0 };
    }

    const candidates = [];
    const seenIds = {};

    // 1. Dedicated list (e.g. "DUMP")
    if (listRes.list && listRes.list.id) {
      const tRes = Tasks.Tasks.list(listRes.list.id, {
        showCompleted: false,
        showHidden: false,
        maxResults: 50
      });
      const items = (tRes && Array.isArray(tRes.items)) ? tRes.items : [];
      for (let i = 0; i < items.length; i++) {
        const t = items[i];
        if (!t || !t.id || t.status === 'completed') continue;
        const notes = String(t.notes || '');
        if (notes.indexOf('[DUMP済]') >= 0 || notes.indexOf('[DUMPエラー]') >= 0) continue;
        const title = String(t.title || '').trim();
        if (!title) continue;
        const cleanedTitle = extractDumpTaskBody_(title, cfg.listName) || title;
        const fullText = notes.trim() ? (cleanedTitle + '\n' + notes.trim()) : cleanedTitle;
        seenIds[t.id] = true;
        candidates.push({ listId: listRes.list.id, task: t, text: fullText });
      }
    }

    // 2. Default/first list prefix watch ("ダンプ〜" / "DUMP〜" / "記録〜")
    if (cfg.watchDefaultPrefix && listRes.lists.length > 0) {
      const defaultList = listRes.lists[0];
      if (defaultList && defaultList.id && (!listRes.list || defaultList.id !== listRes.list.id)) {
        const dRes = Tasks.Tasks.list(defaultList.id, {
          showCompleted: false,
          showHidden: false,
          maxResults: 50
        });
        const dItems = (dRes && Array.isArray(dRes.items)) ? dRes.items : [];
        for (let i = 0; i < dItems.length; i++) {
          const t = dItems[i];
          if (!t || !t.id || seenIds[t.id] || t.status === 'completed') continue;
          const notes = String(t.notes || '');
          if (notes.indexOf('[DUMP済]') >= 0 || notes.indexOf('[DUMPエラー]') >= 0) continue;
          const title = String(t.title || '').trim();
          const body = extractDumpTaskBody_(title, cfg.listName);
          if (!body) continue;
          const fullText = notes.trim() ? (body + '\n' + notes.trim()) : body;
          candidates.push({ listId: defaultList.id, task: t, text: fullText });
        }
      }
    }

    let failCounts = {};
    try {
      const rawFails = props.getProperty(DUMP_TASKS_PROP_FAILS);
      if (rawFails) failCounts = JSON.parse(rawFails) || {};
    } catch (_) { failCounts = {}; }

    let processedCount = 0;
    let failedCount = 0;
    const limit = Math.min(candidates.length, 15);

    for (let i = 0; i < limit; i++) {
      const item = candidates[i];
      const nowIso = item.task.updated || new Date().toISOString();
      try {
        const parseResp = UrlFetchApp.fetch(cfg.workerUrl + '/assistant/parse', {
          method: 'post',
          contentType: 'application/json',
          headers: { 'X-Dump-Token': cfg.token },
          payload: JSON.stringify({
            token: cfg.token,
            text: item.text,
            nowIso: nowIso
          }),
          muteHttpExceptions: true
        });
        const parseData = JSON.parse(parseResp.getContentText() || '{}');
        if (parseResp.getResponseCode() !== 200 || !parseData.ok || !Array.isArray(parseData.actions) || !parseData.actions.length) {
          throw new Error((parseData && parseData.error) || ('parse_http_' + parseResp.getResponseCode()));
        }

        const commitResp = UrlFetchApp.fetch(cfg.workerUrl + '/assistant/commit', {
          method: 'post',
          contentType: 'application/json',
          headers: { 'X-Dump-Token': cfg.token },
          payload: JSON.stringify({
            token: cfg.token,
            actions: parseData.actions
          }),
          muteHttpExceptions: true
        });
        const commitData = JSON.parse(commitResp.getContentText() || '{}');
        if (commitResp.getResponseCode() !== 200 || !commitData.ok || !(Number(commitData.savedCount) > 0)) {
          throw new Error((commitData && commitData.error) || ('commit_http_' + commitResp.getResponseCode()));
        }

        const summaries = parseData.actions.map(function (a) {
          return String((a && a.summary) || '');
        }).filter(Boolean);
        const origNotes = String(item.task.notes || '').trim();
        const doneNote = '[DUMP済] ' + nowLabel + '\n' + summaries.join('\n') + (origNotes ? ('\n---\n' + origNotes) : '');
        completeGoogleTaskWithNote_(item.listId, item.task, doneNote);

        delete failCounts[item.task.id];
        processedCount += 1;
        appendDumpTasksRecentLog_({
          at: nowLabel,
          text: item.text.slice(0, 120),
          engine: String(parseData.engine || 'rules'),
          savedCount: Number(commitData.savedCount) || parseData.actions.length,
          summaries: summaries.slice(0, 5)
        });
      } catch (err) {
        failedCount += 1;
        const cnt = (Number(failCounts[item.task.id]) || 0) + 1;
        failCounts[item.task.id] = cnt;
        if (cnt >= 3) {
          try {
            const errNote = '[DUMPエラー] ' + nowLabel + ' (' + String(err) + ')';
            Tasks.Tasks.patch({ notes: errNote }, item.listId, item.task.id);
          } catch (_) { }
          delete failCounts[item.task.id];
        }
      }
    }

    props.setProperty(DUMP_TASKS_PROP_FAILS, JSON.stringify(failCounts));
    props.setProperty(DUMP_TASKS_PROP_LAST_SYNC, nowLabel);
    if (processedCount > 0) {
      props.setProperty(DUMP_TASKS_PROP_LAST_STATUS, processedCount + '件を取り込みました');
    } else if (failedCount > 0) {
      props.setProperty(DUMP_TASKS_PROP_LAST_STATUS, '取り込み失敗 ' + failedCount + '件');
    } else {
      props.setProperty(DUMP_TASKS_PROP_LAST_STATUS, '新着タスクなし（正常稼働中）');
    }
    return { ok: true, processedCount: processedCount, failedCount: failedCount };
  } finally {
    try { lock.releaseLock(); } catch (_) { }
  }
}

function runAssistantTasksBridgeNow() {
  const pollRes = pollDumpGoogleTasks();
  const statusRes = getAssistantTasksBridgeStatus();
  statusRes.processedCount = pollRes.processedCount || 0;
  statusRes.failedCount = pollRes.failedCount || 0;
  if (!pollRes.ok && pollRes.error) {
    statusRes.runError = pollRes.error;
  }
  return statusRes;
}

// ============================================================
// Amazon・楽天市場 注文確認メール 自動支出取り込み (Gmail -> DUMP)
// ============================================================
const DUMP_SHOPPING_PROP_TOKEN = 'DUMP_SHOPPING_WEBHOOK_TOKEN';
const DUMP_SHOPPING_PROP_AMAZON = 'DUMP_SHOPPING_ENABLE_AMAZON';
const DUMP_SHOPPING_PROP_RAKUTEN = 'DUMP_SHOPPING_ENABLE_RAKUTEN';
const DUMP_SHOPPING_PROP_LOOKBACK_DAYS = 'DUMP_SHOPPING_LOOKBACK_DAYS';
const DUMP_SHOPPING_PROP_PROCESSED = 'DUMP_SHOPPING_PROCESSED_KEYS';
const DUMP_SHOPPING_PROP_LAST_SYNC = 'DUMP_SHOPPING_LAST_SYNC_AT';
const DUMP_SHOPPING_PROP_LAST_STATUS = 'DUMP_SHOPPING_LAST_STATUS';
const DUMP_SHOPPING_PROP_LOGS = 'DUMP_SHOPPING_RECENT_LOGS';
const DUMP_SHOPPING_PROP_FORWARD_SENDERS = 'DUMP_SHOPPING_FORWARD_SENDERS';
const DUMP_SHOPPING_PROP_GMAIL_LABEL = 'DUMP_SHOPPING_GMAIL_LABEL';
const DUMP_SHOPPING_PROP_PARSER_VER = 'DUMP_SHOPPING_PARSER_VER';
const DUMP_SHOPPING_PARSER_VERSION = '2';
const DUMP_SHOPPING_DEFAULT_LOOKBACK_DAYS = 14;
const DUMP_SHOPPING_MAX_PROCESSED_KEYS = 180;

function normalizeForwardSenders_(raw) {
  let parts = [];
  if (Array.isArray(raw)) {
    parts = raw;
  } else if (raw != null) {
    parts = String(raw).split(/[\s,、;]+/);
  }
  const out = [];
  const seen = {};
  const emailRe = /^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/;
  for (let i = 0; i < parts.length; i++) {
    const addr = String(parts[i] || '').trim().toLowerCase();
    if (!addr || addr.length > 120 || !emailRe.test(addr) || seen[addr]) continue;
    seen[addr] = true;
    out.push(addr);
    if (out.length >= 10) break;
  }
  return out;
}

function normalizeGmailLabel_(raw) {
  return String(raw || '').replace(/[\r\n"]/g, '').trim().slice(0, 50);
}

function getShoppingEmailConfig_() {
  const props = PropertiesService.getScriptProperties();
  const shoppingToken = String(props.getProperty(DUMP_SHOPPING_PROP_TOKEN) || '').trim();
  const fallbackToken = String(props.getProperty(DUMP_TASKS_PROP_TOKEN) || '').trim();
  const token = shoppingToken || fallbackToken;
  const workerUrl = String(props.getProperty(DUMP_TASKS_PROP_WORKER_URL) || DUMP_TASKS_DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const amazonRaw = props.getProperty(DUMP_SHOPPING_PROP_AMAZON);
  const rakutenRaw = props.getProperty(DUMP_SHOPPING_PROP_RAKUTEN);
  const enableAmazon = amazonRaw === null ? true : String(amazonRaw) !== '0';
  const enableRakuten = rakutenRaw === null ? true : String(rakutenRaw) !== '0';
  const lookbackRaw = parseInt(props.getProperty(DUMP_SHOPPING_PROP_LOOKBACK_DAYS) || String(DUMP_SHOPPING_DEFAULT_LOOKBACK_DAYS), 10);
  const lookbackDays = (isFinite(lookbackRaw) && lookbackRaw >= 7 && lookbackRaw <= 60)
    ? lookbackRaw
    : DUMP_SHOPPING_DEFAULT_LOOKBACK_DAYS;
  let forwardSenders = [];
  try {
    const rawSenders = props.getProperty(DUMP_SHOPPING_PROP_FORWARD_SENDERS);
    forwardSenders = rawSenders ? normalizeForwardSenders_(JSON.parse(rawSenders)) : [];
  } catch (_) {
    forwardSenders = [];
  }
  const gmailLabel = normalizeGmailLabel_(props.getProperty(DUMP_SHOPPING_PROP_GMAIL_LABEL) || '');
  const lastSyncAt = String(props.getProperty(DUMP_SHOPPING_PROP_LAST_SYNC) || '');
  const lastStatus = String(props.getProperty(DUMP_SHOPPING_PROP_LAST_STATUS) || '');
  let recentLogs = [];
  try {
    const rawLogs = props.getProperty(DUMP_SHOPPING_PROP_LOGS);
    const parsed = rawLogs ? JSON.parse(rawLogs) : [];
    if (Array.isArray(parsed)) recentLogs = parsed;
  } catch (_) { }
  return {
    token,
    workerUrl,
    enableAmazon,
    enableRakuten,
    lookbackDays,
    forwardSenders,
    gmailLabel,
    lastSyncAt,
    lastStatus,
    recentLogs
  };
}

function checkGmailAccessSafe_() {
  try {
    if (typeof GmailApp === 'undefined' || !GmailApp || typeof GmailApp.search !== 'function') {
      return { ok: false, authRequired: true, error: 'GmailApp service is unavailable' };
    }
    GmailApp.search('in:inbox', 0, 1);
    return { ok: true, authRequired: false, error: '' };
  } catch (e) {
    return { ok: false, authRequired: true, error: String(e) };
  }
}

function hasShoppingEmailTrigger_() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    for (let i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === 'pollShoppingOrderEmails') {
        return true;
      }
    }
  } catch (_) { }
  return false;
}

function ensureShoppingEmailTrigger_(enabled) {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'pollShoppingOrderEmails') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  if (enabled) {
    ScriptApp.newTrigger('pollShoppingOrderEmails').timeBased().everyHours(1).create();
  }
}

function setupShoppingEmailSync() {
  const access = checkGmailAccessSafe_();
  ensureShoppingEmailTrigger_(true);
  return {
    ok: access.ok,
    authRequired: access.authRequired,
    triggerActive: hasShoppingEmailTrigger_(),
    error: access.error || ''
  };
}

function formatJstYmd_(d) {
  const date = (d instanceof Date) ? d : new Date(d || Date.now());
  if (isNaN(date.getTime())) return '';
  const jst = new Date(date.getTime() + (9 * 60 + date.getTimezoneOffset()) * 60000);
  const Y = jst.getFullYear();
  const M = ('0' + (jst.getMonth() + 1)).slice(-2);
  const D = ('0' + jst.getDate()).slice(-2);
  return Y + '-' + M + '-' + D;
}

function normalizeShoppingEmailText_(str) {
  if (!str) return '';
  return String(str)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\uFF01-\uFF5E]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    })
    .replace(/\u3000/g, ' ')
    .replace(/\u00A0/g, ' ')
    .replace(/[￥]/g, '¥');
}

function decodeHtmlEntitiesBasic_(str) {
  return String(str || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&yen;|&#165;|&#x0*A5;/gi, '¥')
    .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
      const code = parseInt(hex, 16);
      return (code >= 32 && code <= 65535) ? String.fromCharCode(code) : '';
    })
    .replace(/&#(\d+);/g, function (_, n) {
      const code = parseInt(n, 10);
      return (code >= 32 && code <= 65535) ? String.fromCharCode(code) : '';
    });
}

function extractEmailBodyText_(msg) {
  let plain = '';
  try {
    plain = String(msg.getPlainBody() || '');
  } catch (_) { }
  const plainNorm = normalizeShoppingEmailText_(plain);
  const yenSigRe = /(?:¥|JPY|\d\s*円)/i;
  if (plainNorm.trim().length >= 40 && yenSigRe.test(plainNorm)) {
    return plainNorm;
  }
  let html = '';
  try {
    html = String(msg.getBody() || '');
  } catch (_) { }
  if (!html) return plainNorm;
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<td\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  const decoded = decodeHtmlEntitiesBasic_(stripped)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  const htmlNorm = normalizeShoppingEmailText_(decoded)
    .replace(/¥\s*\n+\s*([\d,]+)/g, '¥$1')
    .replace(/¥[ \t]+([\d,]+)/g, '¥$1')
    .trim();
  if (htmlNorm && (yenSigRe.test(htmlNorm) || htmlNorm.length > plainNorm.trim().length)) {
    return htmlNorm;
  }
  return plainNorm || htmlNorm;
}

function parseYenDigits_(raw) {
  const num = parseInt(String(raw || '').replace(/[^\d]/g, ''), 10);
  if (!isFinite(num) || num <= 0 || num > 9999999) return 0;
  return num;
}

function isDiscountLinePrefix_(linePrefix) {
  const s = String(linePrefix || '');
  if (/[-−▲△]\s*(?:JPY|¥)?\s*$/i.test(s)) return true;
  if (/(?:割引|値引き|クーポン|ポイント|ギフト券|Amazonポイント|楽天ポイント|期間限定ポイント|キャンペーン)/.test(s)) return true;
  return false;
}

function extractPositiveYenByPatterns_(text, patterns, preferLast) {
  const src = String(text || '');
  for (let p = 0; p < patterns.length; p++) {
    const baseRe = patterns[p];
    const flags = baseRe.flags.indexOf('g') >= 0 ? baseRe.flags : (baseRe.flags + 'g');
    const re = new RegExp(baseRe.source, flags);
    const hits = [];
    let m;
    while ((m = re.exec(src)) !== null) {
      const idx = m.index;
      const lineStart = src.lastIndexOf('\n', idx);
      const linePrefix = src.slice(lineStart + 1, idx);
      const fullBeforeNum = src.slice(Math.max(0, idx), idx + m[0].length);
      if (isDiscountLinePrefix_(linePrefix) || /[-−▲△]\s*(?:JPY|¥)?\s*[\d,]+/.test(fullBeforeNum)) {
        continue;
      }
      const val = parseYenDigits_(m[1]);
      if (val > 0) hits.push({ amount: val, index: idx, matchText: m[0] });
    }
    if (hits.length > 0) {
      return preferLast ? hits[hits.length - 1] : hits[0];
    }
  }
  return null;
}

function cleanOrderItemName_(raw) {
  let s = normalizeShoppingEmailText_(raw || '')
    .replace(/【[^】]{1,25}】/g, ' ')
    .replace(/\[[^\]]{1,25}\]/g, ' ')
    .replace(/★[^★]{1,20}★/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  if (s.length > 80) s = s.slice(0, 77).trim() + '…';
  return s;
}

function inferExpenseCategoryFromItem_(name, shopName) {
  const text = (String(name || '') + ' ' + String(shopName || '')).toLowerCase();
  if (/(サプリ|プロテイン|ビタミン|ミネラル|亜鉛|マグネシウム|クレアチン|医薬品|薬|目薬|湿布|コンタクト|歯ブラシ|歯磨き|デンタル|ドラッグ)/.test(text)) {
    return '医療・健康';
  }
  if (/(水|お茶|生茶|緑茶|麦茶|烏龍茶|ほうじ茶|コーヒー|紅茶|飲料|ドリンク|ペットボトル|食品|食料|米|パン|麺|パスタ|菓子|チョコ|ナッツ|プロテインバー|冷凍|肉|魚|野菜|果物|醤油|味噌|オイル|調味料|グルメ|お酒|ビール|\d+\s*ml)/.test(text)) {
    return '食費';
  }
  if (/(洗剤|柔軟剤|シャンプー|リンス|ボディソープ|石鹸|ティッシュ|トイレットペーパー|タオル|ゴミ袋|スポンジ|ラップ|電池|電球|掃除|洗濯|消臭|日用品|マスク|オムツ)/.test(text)) {
    return '日用品';
  }
  if (/(ゲーム|switch|ps5|playstation|単行本|文庫本|参考書|教科書|絵本|書籍|ブック|小説|雑誌|コミック|漫画|マンガ|kindle|dvd|blu-ray|cd|音楽|映画|アニメ|フィギュア|プラモデル|おもちゃ|キャンプ|アウトドア|ブックス)/.test(text)) {
    return '趣味・娯楽';
  }
  if (/(suica|pasmo|etc|切符|乗車券|特急券|航空券|新幹線|電車|バス|交通)/.test(text)) {
    return '交通';
  }
  return 'その他';
}

function extractOrderDateYmd_(text, fallbackDate, patterns) {
  const src = String(text || '');
  for (let i = 0; i < patterns.length; i++) {
    const m = src.match(patterns[i]);
    if (m) {
      const y = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10);
      const d = parseInt(m[3], 10);
      if (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return String(y) + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
      }
    }
  }
  return formatJstYmd_(fallbackDate);
}

function stripForwardSubjectPrefix_(subject) {
  let s = normalizeShoppingEmailText_(subject || '').trim();
  s = s.replace(/^(?:(?:fwd?|re|転送|返信)\s*[:：]\s*)+/i, '').trim();
  return s;
}

function cleanForwardedBody_(text) {
  const normalized = normalizeShoppingEmailText_(text || '');
  return normalized
    .split('\n')
    .map(function (line) {
      return line.replace(/^[ \t]*(?:>[ \t]*)+/, '');
    })
    .join('\n');
}

function isForwardHeaderLine_(line) {
  const s = String(line || '').trim();
  if (!s) return false;
  if (/^(?:from|to|cc|bcc|date|subject|sent|reply-to|差出人|送信者|宛先|日時|送信日時|件名|forwarded message|original message|転送されたメッセージ)\s*[:：]?/i.test(s)) {
    return true;
  }
  if (/^-{3,}.*(?:forwarded|original message|転送)/i.test(s)) return true;
  return false;
}

function detectShoppingSourceKind_(fromAddr, subject, body) {
  const from = normalizeShoppingEmailText_(fromAddr || '').toLowerCase();
  const subj = stripForwardSubjectPrefix_(subject || '');
  const bodyClean = cleanForwardedBody_(body || '');
  const combined = (subj + '\n' + bodyClean).toLowerCase();

  if (from.indexOf('amazon.co.jp') >= 0) return 'amazon';
  if (from.indexOf('rakuten.co.jp') >= 0) return 'rakuten';

  if (/(?:auto-confirm|order-update|digital-no-reply)@amazon\.co\.jp/.test(combined)) {
    return 'amazon';
  }
  if (/(?:order|books)@(?:books\.)?rakuten\.co\.jp/.test(combined)) {
    return 'rakuten';
  }

  const hasAmazonBrand = /amazon\.co\.jp|amazonデジタル注文|kindle/.test(combined);
  const hasAmazonOrder = /ご注文|注文済み|注文確認|注文の確認|注文番号|order confirmation/.test(combined);
  if (hasAmazonBrand && hasAmazonOrder) {
    return 'amazon';
  }

  const hasRakutenBrand = /楽天市場|楽天ブックス|rakuten\.co\.jp/.test(combined);
  const hasRakutenOrder = /注文内容ご確認|受注番号|注文確認|ご注文ありがとう/.test(combined);
  if (hasRakutenBrand && hasRakutenOrder) {
    return 'rakuten';
  }

  return '';
}

function extractAmazonOrderSection_(text) {
  const src = String(text || '');
  const cutoffMatch = src.match(/(?:もう一度買う|おすすめ商品|こちらもおすすめ|閲覧履歴に基づくおすすめ|Buy it again|Customers who bought)/i);
  if (cutoffMatch && cutoffMatch.index > 0) {
    return src.slice(0, cutoffMatch.index);
  }
  return src;
}

function extractAmazonOrderItemsTotal_(orderSection) {
  const src = String(orderSection || '');
  const totalStop = src.match(/^[ \t]*(?:合計|注文の?合計|合計金額|ご請求額|お支払い合計|Grand Total|Order Total)\b/im);
  const itemsArea = (totalStop && totalStop.index > 0) ? src.slice(0, totalStop.index) : src;
  const lines = itemsArea.split('\n');
  const usedPriceLines = {};
  let sum = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const qtyMatch = line.match(/(?:数量|Qty)\s*[:：]?\s*(\d+)/i);
    if (!qtyMatch) continue;
    const qty = Math.max(1, Math.min(99, parseInt(qtyMatch[1], 10) || 1));

    const offsets = [0, 1, 2, 3, -1];
    for (let k = 0; k < offsets.length; k++) {
      const idx = i + offsets[k];
      if (idx < 0 || idx >= lines.length || usedPriceLines[idx]) continue;
      let candidateLine = lines[idx].trim();
      if (!candidateLine) continue;
      if (offsets[k] === 0) {
        candidateLine = candidateLine.slice(qtyMatch.index + qtyMatch[0].length);
      }
      if (isDiscountLinePrefix_(candidateLine)) continue;
      if (/(?:配送料|手数料|請求|支払|合計|ポイント|ギフト券)/.test(candidateLine)) continue;
      const pm = candidateLine.match(/(?:価格\s*[:：]?\s*|^\s*)(?:JPY|¥)\s*([\d,]+)\s*円?(?:\s|$)/i);
      if (pm) {
        const unitPrice = parseYenDigits_(pm[1]);
        if (unitPrice > 0) {
          usedPriceLines[idx] = true;
          sum += unitPrice * qty;
          break;
        }
      }
    }
  }

  return (sum > 0 && sum <= 9999999) ? sum : 0;
}

function parseAmazonOrderEmail_(subject, body, msgDate, msgId) {
  const subj = stripForwardSubjectPrefix_(subject || '');
  const text = cleanForwardedBody_(body || '');
  const excludeRe = /発送|配達|お届け予定|配送状況|キャンセル|返金|返品|支払い方法の確認|問題が発生|定期おトク便のご案内|shipped|delivered|cancel|refund/i;
  if (excludeRe.test(subj)) {
    return { ignore: true };
  }
  const includeRe = /ご注文|注文済み|注文確認|注文の確認|デジタル注文|Kindle|Ordered:|Order Confirmation|Your Amazon\.co\.jp order/i;
  if (!includeRe.test(subj)) {
    return { ignore: true };
  }

  let orderId = '';
  const idMatch = (subj + '\n' + text).match(/\b([A-Z]?\d{2,3}-\d{7}-\d{7})\b/);
  if (idMatch) orderId = idMatch[1];
  const sourceKey = orderId ? ('amazon:' + orderId) : ('amazon:msg:' + String(msgId || ''));

  const date = extractOrderDateYmd_(text, msgDate, [
    /注文日\s*[:：]?\s*(\d{4})[年/\-](\d{1,2})[月/\-](\d{1,2})/,
    /Order Date\s*[:：]?\s*(\d{4})[年/\-](\d{1,2})[月/\-](\d{1,2})/i
  ]);

  // 商品名抽出
  let itemName = '';
  const subjQuote = subj.match(/「([^」]{2,120})」/) || subj.match(/"([^"]{2,120})"/) || subj.match(/ご注文\s*[:：]\s*(.+)$/);
  if (subjQuote && subjQuote[1]) {
    const candidate = cleanOrderItemName_(subjQuote[1]);
    if (candidate && !/^amazon/i.test(candidate) && !/注文/.test(candidate)) {
      const moreMatch = subj.match(/とさらに(\d+)点の商品/);
      if (moreMatch) {
        const suffix = ' 他' + moreMatch[1] + '点';
        itemName = candidate.slice(0, Math.max(10, 80 - suffix.length)) + suffix;
      } else {
        itemName = candidate;
      }
    }
  }
  if (!itemName) {
    const lines = text.split('\n').map(function (l) { return l.trim(); });
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l || isForwardHeaderLine_(l)) continue;
      if (/^(?:注文内容|ご注文商品|注文商品|商品の明細)/.test(l)) {
        for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) {
          const next = lines[j];
          if (!next || /^[-=＝＿_]+$/.test(next) || isForwardHeaderLine_(next)) continue;
          if (/^(?:注文番号|お届け|配送|数量|販売|価格|小計|合計)/.test(next)) continue;
          const cleaned = cleanOrderItemName_(next);
          if (cleaned && cleaned.length >= 2) {
            itemName = cleaned;
            break;
          }
        }
        if (itemName) break;
      }
      if (/^商品名\s*[:：]\s*(.+)$/.test(l)) {
        itemName = cleanOrderItemName_(RegExp.$1);
        if (itemName) break;
      }
    }
  }
  if (!itemName) {
    const lines = text.split('\n').map(function (l) { return l.trim(); });
    for (let i = 1; i < lines.length; i++) {
      if (/^(?:販売|出荷元|数量)\s*[:：]/.test(lines[i])) {
        if (isForwardHeaderLine_(lines[i - 1])) continue;
        const prev = cleanOrderItemName_(lines[i - 1]);
        if (prev && prev.length >= 3 && !/^(?:注文|お届け|住所|支払い|小計|合計|¥)/.test(prev)) {
          itemName = prev;
          break;
        }
      }
    }
  }
  if (!itemName) itemName = 'Amazon購入';

  // 金額抽出（商品代金優先・ポイント値引き前。「もう一度買う」以降のおすすめは除外）
  const orderSection = extractAmazonOrderSection_(text);
  let amount = 0;
  const hitSubtotal = extractPositiveYenByPatterns_(orderSection, [
    /(?:商品の?小計|商品小計|商品合計|商品代金)\s*[:：]?\s*(?:JPY|¥)?\s*([\d,]+)\s*円?/i,
    /(?:Item\(?s\)?\s*Subtotal)\s*[:：]?\s*(?:JPY|¥)?\s*([\d,]+)\s*円?/i
  ], false);

  if (hitSubtotal) {
    amount = hitSubtotal.amount;
  }

  if (amount <= 0) {
    amount = extractAmazonOrderItemsTotal_(orderSection);
  }

  if (amount <= 0) {
    const hitOrderTotal = extractPositiveYenByPatterns_(orderSection, [
      /(?:注文の?合計|注文合計|合計金額)\s*[:：]?\s*(?:JPY|¥)?\s*([\d,]+)\s*円?/i,
      /(?:^|\n)[ \t]*小計\s*[:：]?\s*(?:JPY|¥)?\s*([\d,]+)\s*円?/i,
      /(?:^|\n)[ \t]*合計\s*[:：]?\s*(?:JPY|¥)?\s*([\d,]+)\s*円?/i
    ], false);
    if (hitOrderTotal) {
      amount = hitOrderTotal.amount;
    }
  }

  if (amount <= 0) {
    // 商品明細行の価格合計（割引・ポイント・配送料・合計行を除く）
    const lines = orderSection.split('\n');
    let lineSum = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (isDiscountLinePrefix_(line)) continue;
      if (/(?:配送料|手数料|請求|支払|合計|ポイント|ギフト券)/.test(line)) continue;
      const pm = line.match(/(?:価格\s*[:：]?\s*|^\s*)(?:JPY|¥)\s*([\d,]+)\s*円?(?:\s|$)/i);
      if (pm) {
        const v = parseYenDigits_(pm[1]);
        if (v > 0) lineSum += v;
      }
    }
    if (lineSum > 0 && lineSum <= 9999999) {
      amount = lineSum;
    }
  }

  if (amount <= 0) {
    const hitFallback = extractPositiveYenByPatterns_(orderSection, [
      /(?:ご請求額|お支払い合計|Grand Total|Order Total|Total)\s*[:：]?\s*(?:JPY|¥)?\s*([\d,]+)\s*円?/i
    ], false);
    if (hitFallback) amount = hitFallback.amount;
  }

  if (amount <= 0) {
    return {
      ignore: false,
      skipReason: 'メール本文に金額の記載がありません',
      source: 'amazon',
      sourceKey,
      orderId,
      date,
      name: itemName
    };
  }

  return {
    ignore: false,
    source: 'amazon',
    sourceKey,
    orderId,
    name: itemName,
    amount,
    date,
    category: inferExpenseCategoryFromItem_(itemName, 'Amazon'),
    memo: orderId ? ('Amazon 注文番号: ' + orderId) : 'Amazon 自動取得'
  };
}

function parseRakutenOrderEmail_(subject, body, msgDate, msgId) {
  const subj = stripForwardSubjectPrefix_(subject || '');
  const text = cleanForwardedBody_(body || '');
  const excludeRe = /発送|配送|お届け|キャンセル|返品|返金|ポイント付与|ポイント獲得|レビュー|メルマガ|お知らせ|shipped|cancel|refund/i;
  if (excludeRe.test(subj)) {
    return { ignore: true };
  }
  const includeRe = /注文内容ご確認|ご注文ありがとう|注文確認|楽天市場|楽天ブックス/i;
  if (!includeRe.test(subj)) {
    return { ignore: true };
  }

  let orderId = '';
  const idMatch = (subj + '\n' + text).match(/(?:受注番号|注文番号)\]?\s*[:：]?\s*([0-9]{6}-[0-9]{8}-[0-9]{6,12}|[0-9A-Za-z\-]{8,30})/);
  if (idMatch) orderId = idMatch[1];
  const sourceKey = orderId ? ('rakuten:' + orderId) : ('rakuten:msg:' + String(msgId || ''));

  const date = extractOrderDateYmd_(text, msgDate, [
    /(?:注文日時|注文日|\[日時\])\s*[:：]?\s*(\d{4})[年/\-](\d{1,2})[月/\-](\d{1,2})/
  ]);

  let shopName = '';
  const shopMatch = text.match(/\[ショップ名\]\s*([^\n]+)/) || text.match(/ショップ名\s*[:：]\s*([^\n]+)/) || text.match(/販売店舗\s*[:：]\s*([^\n]+)/);
  if (shopMatch && shopMatch[1]) {
    shopName = cleanOrderItemName_(shopMatch[1]);
  }

  // 商品名抽出
  const itemNames = [];
  const lines = text.split('\n').map(function (l) { return l.trim(); });
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (isForwardHeaderLine_(l)) continue;
    if (/^(?:\[商品\]|■注文商品|■商品明細)/.test(l)) {
      for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) {
        const next = lines[j];
        if (!next || /^[=\-＊*■□]+$/.test(next) || isForwardHeaderLine_(next)) continue;
        if (/^(?:価格|単価|数量|小計|商品番号|オプション|\[)/.test(next)) break;
        const cleaned = cleanOrderItemName_(next);
        if (cleaned) {
          itemNames.push(cleaned);
          break;
        }
      }
    } else if (/^商品名\s*[:：]\s*(.+)$/.test(l)) {
      const cleaned = cleanOrderItemName_(RegExp.$1);
      if (cleaned) itemNames.push(cleaned);
    }
  }
  let itemName = '';
  if (itemNames.length === 1) {
    itemName = itemNames[0];
  } else if (itemNames.length > 1) {
    const suffix = ' 他' + (itemNames.length - 1) + '点';
    const base = itemNames[0].slice(0, Math.max(10, 80 - suffix.length));
    itemName = base + suffix;
  } else if (shopName) {
    itemName = ('楽天: ' + shopName).slice(0, 80);
  } else {
    itemName = '楽天市場購入';
  }

  // 金額抽出（商品代金優先・ポイント/クーポン値引き前）
  let amount = 0;
  const hitMerch = extractPositiveYenByPatterns_(text, [
    /(?:商品(?:代金|金額)?合計|商品の?小計|商品代金)\s*(?:\(税込\)|\(税別\))?\s*[:：]?\s*(?:¥)?\s*([\d,]+)\s*(?:\(?円\)?)?/
  ], true);
  if (hitMerch) {
    amount = hitMerch.amount;
  }

  if (amount <= 0) {
    const hitSub = extractPositiveYenByPatterns_(text, [
      /(?:^|\n)[ \t]*小計\s*(?:\(税込\)|\(税別\))?\s*[:：]?\s*(?:¥)?\s*([\d,]+)\s*(?:\(?円\)?)?/
    ], true);
    if (hitSub) {
      amount = hitSub.amount;
      const tail = text.slice(hitSub.index, hitSub.index + 240);
      if (!/内消費税/.test(tail) && !/小計\s*\(税込\)/.test(hitSub.matchText)) {
        const taxMatch = tail.match(/\n[ \t]*消費税\s*[:：]?\s*(?:¥)?\s*([\d,]+)\s*(?:\(?円\)?)?/);
        if (taxMatch) {
          const taxVal = parseYenDigits_(taxMatch[1]);
          if (taxVal > 0 && taxVal < amount) {
            amount += taxVal;
          }
        }
      }
    }
  }

  if (amount <= 0) {
    let lineSum = 0;
    const eqRe = /=\s*([\d,]+)\s*\(?円\)?/g;
    let m;
    while ((m = eqRe.exec(text)) !== null) {
      const lineStart = text.lastIndexOf('\n', m.index);
      const linePrefix = text.slice(lineStart + 1, m.index);
      if (isDiscountLinePrefix_(linePrefix)) continue;
      const v = parseYenDigits_(m[1]);
      if (v > 0) lineSum += v;
    }
    if (lineSum > 0 && lineSum <= 9999999) amount = lineSum;
  }

  if (amount <= 0) {
    const hitFallback = extractPositiveYenByPatterns_(text, [
      /(?:合計金額|お支払い金額|請求金額|総合計)\s*(?:\(税込\))?\s*[:：]?\s*(?:¥)?\s*([\d,]+)\s*(?:\(?円\)?)?/,
      /(?:^|\n)[ \t]*合計\s*(?:\(税込\))?\s*[:：]?\s*(?:¥)?\s*([\d,]+)\s*(?:\(?円\)?)?/
    ], true);
    if (hitFallback) amount = hitFallback.amount;
  }

  if (amount <= 0) {
    return {
      ignore: false,
      skipReason: 'メール本文に金額の記載がありません',
      source: 'rakuten',
      sourceKey,
      orderId,
      date,
      name: itemName
    };
  }

  return {
    ignore: false,
    source: 'rakuten',
    sourceKey,
    orderId,
    name: itemName,
    amount,
    date,
    category: inferExpenseCategoryFromItem_(itemName, shopName),
    memo: orderId ? ('楽天 注文番号: ' + orderId) : '楽天 自動取得'
  };
}

function getProcessedShoppingKeys_() {
  const props = PropertiesService.getScriptProperties();
  try {
    const raw = props.getProperty(DUMP_SHOPPING_PROP_PROCESSED);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveProcessedShoppingKeys_(keysList) {
  const props = PropertiesService.getScriptProperties();
  const deduped = [];
  const seen = {};
  for (let i = 0; i < keysList.length; i++) {
    const k = String(keysList[i] || '').trim();
    if (!k || seen[k]) continue;
    seen[k] = true;
    deduped.push(k);
  }
  const trimmed = deduped.length > DUMP_SHOPPING_MAX_PROCESSED_KEYS
    ? deduped.slice(deduped.length - DUMP_SHOPPING_MAX_PROCESSED_KEYS)
    : deduped;
  props.setProperty(DUMP_SHOPPING_PROP_PROCESSED, JSON.stringify(trimmed));
}

function appendShoppingRecentLog_(entry) {
  const props = PropertiesService.getScriptProperties();
  let logs = [];
  try {
    const raw = props.getProperty(DUMP_SHOPPING_PROP_LOGS);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) logs = parsed;
  } catch (_) { }
  logs.unshift(entry);
  if (logs.length > 10) logs = logs.slice(0, 10);
  props.setProperty(DUMP_SHOPPING_PROP_LOGS, JSON.stringify(logs));
}

function getShoppingEmailSyncStatus() {
  const cfg = getShoppingEmailConfig_();
  const triggerActive = hasShoppingEmailTrigger_();
  const access = checkGmailAccessSafe_();
  return {
    ok: true,
    tokenConfigured: Boolean(cfg.token),
    triggerActive: triggerActive,
    enableAmazon: cfg.enableAmazon,
    enableRakuten: cfg.enableRakuten,
    lookbackDays: cfg.lookbackDays,
    forwardSenders: cfg.forwardSenders,
    gmailLabel: cfg.gmailLabel,
    authRequired: access.authRequired,
    authError: access.error,
    lastSyncAt: cfg.lastSyncAt,
    lastStatus: cfg.lastStatus,
    recentLogs: cfg.recentLogs,
    scriptEditorUrl: DUMP_TASKS_SCRIPT_EDITOR_URL
  };
}

function configureShoppingEmailSync(params) {
  const p = params || {};
  const props = PropertiesService.getScriptProperties();
  const cfg = getShoppingEmailConfig_();
  const enabled = p.enabled !== false && p.enabled !== 'false';
  const incomingToken = String(p.token || '').trim();
  const enableAmazon = p.enableAmazon === false || p.enableAmazon === 'false' || p.enableAmazon === '0' ? false : true;
  const enableRakuten = p.enableRakuten === false || p.enableRakuten === 'false' || p.enableRakuten === '0' ? false : true;
  const rawDays = parseInt(p.lookbackDays != null ? p.lookbackDays : cfg.lookbackDays, 10);
  const lookbackDays = (isFinite(rawDays) && rawDays >= 7 && rawDays <= 60) ? rawDays : cfg.lookbackDays;
  const forwardSenders = p.forwardSenders !== undefined ? normalizeForwardSenders_(p.forwardSenders) : cfg.forwardSenders;
  const gmailLabel = p.gmailLabel !== undefined ? normalizeGmailLabel_(p.gmailLabel) : cfg.gmailLabel;

  let activeToken = cfg.token;
  if (incomingToken) {
    if (!verifyWorkerTokenForTasks_(cfg.workerUrl, incomingToken)) {
      return { ok: false, error: 'invalid_token' };
    }
    props.setProperty(DUMP_SHOPPING_PROP_TOKEN, incomingToken);
    activeToken = incomingToken;
  }

  if (enabled && !activeToken) {
    return { ok: false, error: 'missing_token' };
  }

  props.setProperty(DUMP_SHOPPING_PROP_AMAZON, enableAmazon ? '1' : '0');
  props.setProperty(DUMP_SHOPPING_PROP_RAKUTEN, enableRakuten ? '1' : '0');
  props.setProperty(DUMP_SHOPPING_PROP_LOOKBACK_DAYS, String(lookbackDays));
  props.setProperty(DUMP_SHOPPING_PROP_FORWARD_SENDERS, JSON.stringify(forwardSenders));
  props.setProperty(DUMP_SHOPPING_PROP_GMAIL_LABEL, gmailLabel);

  ensureShoppingEmailTrigger_(enabled);
  props.setProperty(DUMP_SHOPPING_PROP_LAST_STATUS, enabled ? '有効化しました（1時間おきに自動確認）' : '自動取得を停止しました');
  return getShoppingEmailSyncStatus();
}

function pollShoppingOrderEmails() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { ok: false, error: 'busy', importedCount: 0, skippedNoAmountCount: 0, duplicateCount: 0, failedCount: 0 };
  }
  const props = PropertiesService.getScriptProperties();
  try {
    const cfg = getShoppingEmailConfig_();
    const nowLabel = formatJstDate_(new Date());
    if (!cfg.token) {
      props.setProperty(DUMP_SHOPPING_PROP_LAST_SYNC, nowLabel);
      props.setProperty(DUMP_SHOPPING_PROP_LAST_STATUS, 'トークン未設定のためスキップ');
      return { ok: false, error: 'missing_token', importedCount: 0, skippedNoAmountCount: 0, duplicateCount: 0, failedCount: 0 };
    }

    const access = checkGmailAccessSafe_();
    if (!access.ok) {
      props.setProperty(DUMP_SHOPPING_PROP_LAST_SYNC, nowLabel);
      props.setProperty(DUMP_SHOPPING_PROP_LAST_STATUS, 'Gmail の初回権限許可が必要です');
      return { ok: false, authRequired: true, error: access.error, importedCount: 0, skippedNoAmountCount: 0, duplicateCount: 0, failedCount: 0 };
    }

    let processedList = getProcessedShoppingKeys_();
    const savedParserVer = String(props.getProperty(DUMP_SHOPPING_PROP_PARSER_VER) || '');
    if (savedParserVer !== DUMP_SHOPPING_PARSER_VERSION) {
      processedList = processedList.filter(function (k) {
        const s = String(k || '');
        return s.indexOf('msg:') !== 0 && s.indexOf('amazon:msg:') !== 0 && s.indexOf('rakuten:msg:') !== 0;
      });
      props.setProperty(DUMP_SHOPPING_PROP_PARSER_VER, DUMP_SHOPPING_PARSER_VERSION);
    }
    const processedSet = {};
    for (let i = 0; i < processedList.length; i++) {
      processedSet[processedList[i]] = true;
    }

    const candidates = [];
    const seenBatchKeys = {};
    const seenMsgIds = {};
    let skippedNoAmountCount = 0;

    const queries = [];
    if (cfg.enableAmazon) {
      queries.push({
        hintKind: 'amazon',
        query: '((from:(auto-confirm@amazon.co.jp OR order-update@amazon.co.jp OR digital-no-reply@amazon.co.jp)) OR ("auto-confirm@amazon.co.jp" OR "order-update@amazon.co.jp" OR "digital-no-reply@amazon.co.jp")) newer_than:' + cfg.lookbackDays + 'd'
      });
    }
    if (cfg.enableRakuten) {
      queries.push({
        hintKind: 'rakuten',
        query: '((from:(order@rakuten.co.jp OR order@books.rakuten.co.jp OR books@rakuten.co.jp)) OR ("order@rakuten.co.jp" OR "order@books.rakuten.co.jp" OR "books@rakuten.co.jp")) newer_than:' + cfg.lookbackDays + 'd'
      });
    }
    if (cfg.forwardSenders.length > 0) {
      queries.push({
        hintKind: '',
        query: 'from:(' + cfg.forwardSenders.join(' OR ') + ') ("Amazon.co.jp" OR "amazon.co.jp" OR "楽天市場" OR "楽天ブックス" OR "注文内容ご確認" OR "ご注文" OR "注文済み") newer_than:' + cfg.lookbackDays + 'd'
      });
    }
    if (cfg.gmailLabel) {
      queries.push({
        hintKind: '',
        query: 'label:"' + cfg.gmailLabel + '" newer_than:' + cfg.lookbackDays + 'd'
      });
    }

    for (let s = 0; s < queries.length; s++) {
      const q = queries[s];
      const threads = GmailApp.search(q.query, 0, 30);
      for (let t = 0; t < threads.length; t++) {
        const msgs = threads[t].getMessages();
        for (let m = 0; m < msgs.length; m++) {
          const msg = msgs[m];
          const msgId = String(msg.getId() || '');
          if (!msgId || seenMsgIds[msgId]) continue;
          seenMsgIds[msgId] = true;

          const msgKey = 'msg:' + msgId;
          if (processedSet[msgKey] || processedSet['amazon:msg:' + msgId] || processedSet['rakuten:msg:' + msgId]) continue;

          const fromAddr = String(msg.getFrom() || '');
          const subject = String(msg.getSubject() || '');
          const body = extractEmailBodyText_(msg);
          const kind = detectShoppingSourceKind_(fromAddr, subject, body) || q.hintKind;

          if (!kind) {
            processedSet[msgKey] = true;
            processedList.push(msgKey);
            continue;
          }
          if ((kind === 'amazon' && !cfg.enableAmazon) || (kind === 'rakuten' && !cfg.enableRakuten)) {
            continue;
          }

          const msgDate = msg.getDate();
          const parsed = kind === 'amazon'
            ? parseAmazonOrderEmail_(subject, body, msgDate, msgId)
            : parseRakutenOrderEmail_(subject, body, msgDate, msgId);

          if (!parsed || parsed.ignore) {
            processedSet[msgKey] = true;
            processedList.push(msgKey);
            continue;
          }

          if (processedSet[parsed.sourceKey] || seenBatchKeys[parsed.sourceKey]) {
            processedSet[msgKey] = true;
            processedList.push(msgKey);
            continue;
          }

          if (parsed.skipReason) {
            skippedNoAmountCount += 1;
            processedSet[msgKey] = true;
            processedSet[parsed.sourceKey] = true;
            processedList.push(msgKey);
            processedList.push(parsed.sourceKey);
            appendShoppingRecentLog_({
              at: nowLabel,
              source: parsed.source,
              name: parsed.name,
              amount: 0,
              date: parsed.date,
              status: 'skipped',
              reason: parsed.skipReason
            });
            continue;
          }

          seenBatchKeys[parsed.sourceKey] = true;
          candidates.push({
            msgKey: msgKey,
            parsed: parsed
          });
          if (candidates.length >= 30) break;
        }
        if (candidates.length >= 30) break;
      }
      if (candidates.length >= 30) break;
    }

    let importedCount = 0;
    let duplicateCount = 0;
    let failedCount = 0;
    let lastErr = '';

    for (let i = 0; i < candidates.length; i += 15) {
      const chunk = candidates.slice(i, i + 15);
      const actions = chunk.map(function (c) {
        return {
          type: 'expense',
          name: c.parsed.name,
          amount: c.parsed.amount,
          category: c.parsed.category,
          date: c.parsed.date,
          memo: c.parsed.memo,
          source: c.parsed.source,
          sourceKey: c.parsed.sourceKey
        };
      });
      try {
        const resp = UrlFetchApp.fetch(cfg.workerUrl + '/assistant/commit', {
          method: 'post',
          contentType: 'application/json',
          headers: { 'X-Dump-Token': cfg.token },
          payload: JSON.stringify({
            token: cfg.token,
            actions: actions
          }),
          muteHttpExceptions: true
        });
        const data = JSON.parse(resp.getContentText() || '{}');
        if (resp.getResponseCode() !== 200 || !data || !data.ok || !Array.isArray(data.results)) {
          throw new Error((data && data.error) || ('commit_http_' + resp.getResponseCode()));
        }
        for (let r = 0; r < chunk.length; r++) {
          const cand = chunk[r];
          const resItem = data.results[r];
          if (resItem && resItem.ok) {
            processedSet[cand.msgKey] = true;
            processedSet[cand.parsed.sourceKey] = true;
            processedList.push(cand.msgKey);
            processedList.push(cand.parsed.sourceKey);
            if (resItem.skipped) {
              duplicateCount += 1;
            } else {
              importedCount += 1;
              appendShoppingRecentLog_({
                at: nowLabel,
                source: cand.parsed.source,
                name: cand.parsed.name,
                amount: cand.parsed.amount,
                date: cand.parsed.date,
                status: 'imported'
              });
            }
          } else {
            failedCount += 1;
            lastErr = (resItem && resItem.error) || 'commit_item_failed';
          }
        }
      } catch (err) {
        failedCount += chunk.length;
        lastErr = String(err);
      }
    }

    saveProcessedShoppingKeys_(processedList);
    props.setProperty(DUMP_SHOPPING_PROP_LAST_SYNC, nowLabel);

    if (importedCount > 0) {
      props.setProperty(DUMP_SHOPPING_PROP_LAST_STATUS, importedCount + '件の購入を取り込みました');
    } else if (failedCount > 0) {
      props.setProperty(DUMP_SHOPPING_PROP_LAST_STATUS, '取り込み失敗 ' + failedCount + '件');
    } else if (skippedNoAmountCount > 0) {
      props.setProperty(DUMP_SHOPPING_PROP_LAST_STATUS, '金額記載なしのメール ' + skippedNoAmountCount + '件をスキップ');
    } else {
      props.setProperty(DUMP_SHOPPING_PROP_LAST_STATUS, '新着の注文メールなし（正常稼働中）');
    }

    return {
      ok: failedCount === 0,
      error: lastErr,
      importedCount: importedCount,
      skippedNoAmountCount: skippedNoAmountCount,
      duplicateCount: duplicateCount,
      failedCount: failedCount
    };
  } finally {
    try { lock.releaseLock(); } catch (_) { }
  }
}

function runShoppingEmailSyncNow() {
  const pollRes = pollShoppingOrderEmails();
  const statusRes = getShoppingEmailSyncStatus();
  statusRes.importedCount = pollRes.importedCount || 0;
  statusRes.skippedNoAmountCount = pollRes.skippedNoAmountCount || 0;
  statusRes.duplicateCount = pollRes.duplicateCount || 0;
  statusRes.failedCount = pollRes.failedCount || 0;
  if (!pollRes.ok && pollRes.error) {
    statusRes.runError = pollRes.error;
  }
  return statusRes;
}
