// Validate all 11 non-Japanese translation dictionaries and legal translations against i18n/ja.json.
const fs = require('fs');
const path = require('path');

const TARGET_LANGS = ['en', 'zh-CN', 'zh-TW', 'ko', 'es', 'fr', 'id', 'vi', 'fil', 'ms', 'th'];
const root = path.resolve(__dirname, '..');
const i18nDir = path.join(root, 'i18n');
const legalDir = path.join(i18nDir, 'legal');

function extractPlaceholders(str) {
  const m = String(str || '').match(/\{[a-zA-Z0-9_]+\}/g);
  return m ? Array.from(new Set(m)).sort() : [];
}

function readJson(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

let errors = 0;
function fail(msg) {
  console.error('ERROR:', msg);
  errors++;
}

const jaPath = path.join(i18nDir, 'ja.json');
if (!fs.existsSync(jaPath)) {
  fail('Missing master dictionary: ' + jaPath);
  process.exit(1);
}

const ja = readJson(jaPath);
const jaKeys = Object.keys(ja.keys || {});
const jaStrings = Object.keys(ja.strings || {});
const jaPatternsCount = Array.isArray(ja.patterns) ? ja.patterns.length : 0;

console.log(`Master i18n/ja.json: ${jaKeys.length} keys, ${jaStrings.length} strings, ${jaPatternsCount} patterns`);

let legalJaKeys = null;
const enLegalPath = path.join(legalDir, 'en.json');
if (fs.existsSync(enLegalPath)) {
  legalJaKeys = Object.keys(readJson(enLegalPath));
  console.log(`Legal reference keys (en): ${legalJaKeys.length}`);
}

for (const lang of TARGET_LANGS) {
  const dictPath = path.join(i18nDir, `${lang}.json`);
  if (!fs.existsSync(dictPath)) {
    fail(`Missing dictionary: ${dictPath}`);
    continue;
  }
  let dict;
  try {
    dict = readJson(dictPath);
  } catch (e) {
    fail(`Invalid JSON in ${dictPath}: ${e.message}`);
    continue;
  }

  if (dict.lang !== lang) {
    fail(`${lang}.json: dict.lang is "${dict.lang}" (expected "${lang}")`);
  }

  const keys = dict.keys || {};
  for (const k of jaKeys) {
    if (!Object.prototype.hasOwnProperty.call(keys, k)) {
      fail(`${lang}.json: missing key "${k}"`);
    } else if (typeof keys[k] !== 'string' || !keys[k].trim()) {
      fail(`${lang}.json: empty value for key "${k}"`);
    } else {
      const pJa = extractPlaceholders(ja.keys[k]);
      const pTr = extractPlaceholders(keys[k]);
      if (JSON.stringify(pJa) !== JSON.stringify(pTr)) {
        fail(`${lang}.json: placeholder mismatch on key "${k}": expected ${JSON.stringify(pJa)}, got ${JSON.stringify(pTr)}`);
      }
    }
  }

  const strings = dict.strings || {};
  for (const s of jaStrings) {
    if (!Object.prototype.hasOwnProperty.call(strings, s)) {
      fail(`${lang}.json: missing string "${s}"`);
    } else if (typeof strings[s] !== 'string' || !strings[s].trim()) {
      fail(`${lang}.json: empty value for string "${s}"`);
    } else {
      const pJa = extractPlaceholders(s);
      const pTr = extractPlaceholders(strings[s]);
      if (JSON.stringify(pJa) !== JSON.stringify(pTr)) {
        fail(`${lang}.json: placeholder mismatch on string "${s}": expected ${JSON.stringify(pJa)}, got ${JSON.stringify(pTr)}`);
      }
    }
  }

  const patterns = Array.isArray(dict.patterns) ? dict.patterns : [];
  if (patterns.length !== jaPatternsCount) {
    fail(`${lang}.json: pattern count mismatch (${patterns.length} vs ${jaPatternsCount})`);
  } else {
    patterns.forEach((p, idx) => {
      if (!p || typeof p.re !== 'string' || typeof p.to !== 'string' || !p.to.trim()) {
        fail(`${lang}.json: invalid pattern at index ${idx}`);
        return;
      }
      try {
        new RegExp(p.re, p.flags || '');
      } catch (e) {
        fail(`${lang}.json: invalid regex at pattern ${idx}: ${e.message}`);
      }
    });
  }

  // Validate legal translation file
  const legalPath = path.join(legalDir, `${lang}.json`);
  if (!fs.existsSync(legalPath)) {
    fail(`Missing legal file: ${legalPath}`);
  } else {
    try {
      const legal = readJson(legalPath);
      if (legalJaKeys) {
        for (const lk of legalJaKeys) {
          if (!Object.prototype.hasOwnProperty.call(legal, lk) || typeof legal[lk] !== 'string' || !legal[lk].trim()) {
            fail(`legal/${lang}.json: missing or empty key "${lk}"`);
          }
        }
      }
    } catch (e) {
      fail(`Invalid JSON in legal/${lang}.json: ${e.message}`);
    }
  }
}

if (errors > 0) {
  console.error(`\nValidation FAILED with ${errors} error(s).`);
  process.exit(1);
}
console.log(`\nValidation PASSED: all ${TARGET_LANGS.length} languages and legal files verified.`);
