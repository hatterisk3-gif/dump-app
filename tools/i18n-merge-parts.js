// Merge <lang>-meta.json and <lang>-part1..4.json into i18n/<lang>.json and i18n/legal/<lang>.json
// Usage: node tools/i18n-merge-parts.js <lang> <bcp47>
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [,, lang, bcp47] = process.argv;
if (!lang || !bcp47) {
  console.error('Usage: node tools/i18n-merge-parts.js <lang> <bcp47>');
  process.exit(1);
}

const workDir = path.resolve(__dirname, '_i18n_work');
const meta = JSON.parse(fs.readFileSync(path.join(workDir, `${lang}-meta.json`), 'utf8'));
const strings = [];
for (let p = 1; p <= 4; p++) {
  const arr = JSON.parse(fs.readFileSync(path.join(workDir, `${lang}-part${p}.json`), 'utf8'));
  if (!Array.isArray(arr)) throw new Error(`${lang}-part${p}.json must be an array`);
  strings.push(...arr);
}

const combinedPath = path.join(workDir, `${lang}-combined.json`);
fs.writeFileSync(combinedPath, JSON.stringify({
  keys: meta.keys,
  patterns: meta.patterns,
  legal: meta.legal,
  strings
}), 'utf8');

execFileSync(process.execPath, [path.join(__dirname, 'i18n-assemble.js'), lang, bcp47, combinedPath], { stdio: 'inherit' });
