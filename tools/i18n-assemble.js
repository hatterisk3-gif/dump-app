// Helper to assemble i18n/<lang>.json and i18n/legal/<lang>.json from indexed translation arrays.
// Usage: node tools/i18n-assemble.js <lang> <bcp47> <inputJsonPath>
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const [,, lang, bcp47, inputPath] = process.argv;

if (!lang || !bcp47 || !inputPath) {
  console.error('Usage: node tools/i18n-assemble.js <lang> <bcp47> <inputJsonPath>');
  process.exit(1);
}

const ja = JSON.parse(fs.readFileSync(path.join(root, 'i18n/ja.json'), 'utf8'));
const jaLegal = JSON.parse(fs.readFileSync(path.join(root, 'i18n/legal/ja.json'), 'utf8'));
const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));

const jaKeyNames = Object.keys(ja.keys);
const jaStringNames = Object.keys(ja.strings);
const jaPatterns = ja.patterns;
const jaLegalNames = Object.keys(jaLegal);

function resolveMap(names, src) {
  const out = {};
  if (Array.isArray(src)) {
    if (src.length !== names.length) {
      throw new Error(`Array length mismatch: got ${src.length}, expected ${names.length}`);
    }
    names.forEach((name, idx) => { out[name] = String(src[idx] || ''); });
  } else if (src && typeof src === 'object') {
    names.forEach((name, idx) => {
      if (Object.prototype.hasOwnProperty.call(src, name)) {
        out[name] = String(src[name] || '');
      } else if (Object.prototype.hasOwnProperty.call(src, String(idx))) {
        out[name] = String(src[String(idx)] || '');
      } else {
        throw new Error(`Missing translation for index ${idx} ("${name}")`);
      }
    });
  } else {
    throw new Error('Input section must be array or object');
  }
  return out;
}

const keysOut = resolveMap(jaKeyNames, input.keys);
const stringsOut = resolveMap(jaStringNames, input.strings);

if (!Array.isArray(input.patterns) || input.patterns.length !== jaPatterns.length) {
  throw new Error(`Patterns length mismatch: got ${input.patterns?.length}, expected ${jaPatterns.length}`);
}
const patternsOut = jaPatterns.map((p, idx) => ({
  re: p.re,
  flags: p.flags || '',
  to: String(input.patterns[idx] || '')
}));

const legalOut = resolveMap(jaLegalNames, input.legal);

fs.writeFileSync(
  path.join(root, `i18n/${lang}.json`),
  JSON.stringify({ lang, bcp47, keys: keysOut, strings: stringsOut, patterns: patternsOut }, null, 2) + '\n',
  'utf8'
);
fs.writeFileSync(
  path.join(root, `i18n/legal/${lang}.json`),
  JSON.stringify(legalOut, null, 2) + '\n',
  'utf8'
);

console.log(`Assembled i18n/${lang}.json (${jaStringNames.length} strings) and i18n/legal/${lang}.json (${jaLegalNames.length} legal keys)`);
