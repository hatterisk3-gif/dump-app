#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const RELEASE_NOTES_PATH = path.join(ROOT_DIR, 'release-notes.json');
const VERSION_JSON_PATH = path.join(ROOT_DIR, 'version.json');
const DEFAULT_MAX_NOTES = 100;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getJstNow() {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const year = d.getUTCFullYear();
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  const hour = pad2(d.getUTCHours());
  const min = pad2(d.getUTCMinutes());
  const sec = pad2(d.getUTCSeconds());
  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${min}`,
    iso: `${year}-${month}-${day}T${hour}:${min}:${sec}+09:00`
  };
}

function readBuildFromVersionJson() {
  try {
    const raw = fs.readFileSync(VERSION_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && parsed.build) return String(parsed.build).trim();
  } catch (_) { }
  return '';
}

function loadReleaseNotesFile() {
  try {
    if (fs.existsSync(RELEASE_NOTES_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(RELEASE_NOTES_PATH, 'utf8'));
      if (parsed && Array.isArray(parsed.notes)) {
        return {
          updatedAt: parsed.updatedAt || '',
          notes: parsed.notes.filter((n) => n && typeof n === 'object')
        };
      }
      if (Array.isArray(parsed)) {
        return { updatedAt: '', notes: parsed.filter((n) => n && typeof n === 'object') };
      }
    }
  } catch (_) { }
  return { updatedAt: '', notes: [] };
}

function saveReleaseNotesFile(data) {
  fs.writeFileSync(RELEASE_NOTES_PATH, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function detectTargetsFromPaths(filePaths) {
  const targets = new Set();
  for (const raw of filePaths) {
    const file = String(raw || '').replace(/\\/g, '/').trim();
    if (!file) continue;
    if (
      file === 'index.html' ||
      file === 'supplement.html' ||
      file === 'service-worker.js' ||
      file === 'manifest.json' ||
      file === 'version.json' ||
      file === 'release-notes.json' ||
      file.startsWith('js/')
    ) {
      targets.add('Pages');
    } else if (file.startsWith('supabase/')) {
      targets.add('Supabase');
    } else if (file.startsWith('cloudflare/')) {
      targets.add('R2 Worker');
    } else if (file.startsWith('gas/')) {
      targets.add('GAS');
    }
  }
  if (targets.size === 0) targets.add('Pages');
  const order = ['Pages', 'Supabase', 'R2 Worker', 'GAS'];
  return Array.from(targets).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

function detectTargetsFromGitStatus() {
  try {
    const out = execFileSync('git', ['status', '--porcelain'], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const paths = out
      .split(/\r?\n/)
      .map((line) => line.slice(3).trim())
      .map((p) => {
        const arrowIdx = p.indexOf(' -> ');
        return arrowIdx >= 0 ? p.slice(arrowIdx + 4).trim() : p;
      })
      .filter(Boolean);
    return detectTargetsFromPaths(paths);
  } catch (_) {
    return ['Pages'];
  }
}

function detectTargetsFromCommit(hash) {
  try {
    const out = execFileSync('git', ['show', '--name-only', '--pretty=format:', hash], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const paths = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    return detectTargetsFromPaths(paths);
  } catch (_) {
    return ['Pages'];
  }
}

function parseArgs(argv) {
  const opts = {
    build: '',
    title: '',
    items: [],
    targets: [],
    date: '',
    time: '',
    commit: '',
    max: DEFAULT_MAX_NOTES,
    backfillGit: null
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];

    if (arg === '--build' && next !== undefined) {
      opts.build = String(next).trim();
      i++;
    } else if (arg === '--title' && next !== undefined) {
      opts.title = String(next).trim();
      i++;
    } else if (arg === '--item' && next !== undefined) {
      const val = String(next).trim();
      if (val) opts.items.push(val);
      i++;
    } else if (arg === '--items' && next !== undefined) {
      String(next)
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => opts.items.push(s));
      i++;
    } else if (arg === '--items-json' && next !== undefined) {
      const parsed = JSON.parse(next);
      if (Array.isArray(parsed)) {
        parsed.map((s) => String(s || '').trim()).filter(Boolean).forEach((s) => opts.items.push(s));
      }
      i++;
    } else if (arg === '--target' && next !== undefined) {
      const val = String(next).trim();
      if (val) opts.targets.push(val);
      i++;
    } else if (arg === '--date' && next !== undefined) {
      opts.date = String(next).trim();
      i++;
    } else if (arg === '--time' && next !== undefined) {
      opts.time = String(next).trim();
      i++;
    } else if (arg === '--commit' && next !== undefined) {
      opts.commit = String(next).trim();
      i++;
    } else if (arg === '--max' && next !== undefined) {
      const n = parseInt(next, 10);
      if (Number.isFinite(n) && n > 0) opts.max = n;
      i++;
    } else if (arg === '--backfill-git') {
      if (next !== undefined && !String(next).startsWith('--') && /^\d+$/.test(String(next))) {
        opts.backfillGit = parseInt(next, 10);
        i++;
      } else {
        opts.backfillGit = 25;
      }
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    }
  }
  return opts;
}

function printUsage() {
  console.log([
    'Usage:',
    '  node tools/add-release-note.js --title "概要" [--build vNNN] [--item "詳細1"] [--target Pages] [--max 100]',
    '  node tools/add-release-note.js --backfill-git [count]'
  ].join('\n'));
}

function normalizeEntry(entry) {
  const out = {
    build: String(entry.build || '').trim(),
    date: String(entry.date || '').trim(),
    time: String(entry.time || '').trim(),
    title: String(entry.title || '').trim(),
    items: Array.isArray(entry.items) ? entry.items.map((s) => String(s || '').trim()).filter(Boolean) : [],
    targets: Array.isArray(entry.targets) && entry.targets.length > 0
      ? Array.from(new Set(entry.targets.map((s) => String(s || '').trim()).filter(Boolean)))
      : ['Pages']
  };
  const commit = String(entry.commit || '').trim();
  if (commit) out.commit = commit;
  return out;
}

function backfillFromGit(count, maxNotes) {
  const now = getJstNow();
  const data = loadReleaseNotesFile();
  const existingKeys = new Set(
    data.notes.map((n) => String(n.build || '').trim().toLowerCase()).filter(Boolean)
  );

  const raw = execFileSync(
    'git',
    ['log', '-n', String(count), '--format=%h|%ai|%s'],
    { cwd: ROOT_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const imported = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('|');
    if (parts.length < 3) continue;
    const hash = parts[0].trim();
    const authorIso = parts[1].trim();
    const subject = parts.slice(2).join('|').trim();

    const buildMatch = subject.match(/\(v(\d+)\)/i);
    const build = buildMatch ? `v${buildMatch[1]}` : '';
    const title = subject
      .replace(/^Manual:\s*/i, '')
      .replace(/\s*\(v\d+\)\s*$/i, '')
      .trim();

    if (!build && !title) continue;
    const resolvedBuild = build || hash;
    const key = resolvedBuild.toLowerCase();
    if (existingKeys.has(key)) continue;

    const dtMatch = authorIso.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/);
    const date = dtMatch ? dtMatch[1] : now.date;
    const time = dtMatch ? dtMatch[2] : '';
    const targets = detectTargetsFromCommit(hash);

    existingKeys.add(key);
    imported.push(normalizeEntry({
      build: resolvedBuild,
      date,
      time,
      title: title || subject,
      items: [],
      targets,
      commit: hash
    }));
  }

  data.notes = [...data.notes, ...imported].slice(0, maxNotes);
  data.updatedAt = now.iso;
  saveReleaseNotesFile(data);
  console.log(`Backfilled ${imported.length} release note(s) from git (total: ${data.notes.length}).`);
}

function upsertReleaseNote(opts) {
  const now = getJstNow();
  const build = opts.build || readBuildFromVersionJson();
  if (!build) {
    console.error('Error: --build is required (and could not be read from version.json).');
    process.exit(1);
  }
  if (!opts.title) {
    console.error('Error: --title is required.');
    process.exit(1);
  }

  const targets = opts.targets.length > 0 ? opts.targets : detectTargetsFromGitStatus();
  const entry = normalizeEntry({
    build,
    date: opts.date || now.date,
    time: opts.time || now.time,
    title: opts.title,
    items: opts.items,
    targets,
    commit: opts.commit
  });

  const data = loadReleaseNotesFile();
  const buildLower = entry.build.toLowerCase();
  const filtered = data.notes.filter((n) => String(n.build || '').trim().toLowerCase() !== buildLower);
  data.notes = [entry, ...filtered].slice(0, opts.max);
  data.updatedAt = now.iso;
  saveReleaseNotesFile(data);

  console.log(`Updated release-notes.json: ${entry.build} "${entry.title}" (total: ${data.notes.length})`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.backfillGit !== null) {
    backfillFromGit(opts.backfillGit, opts.max);
    if (opts.title) {
      upsertReleaseNote(opts);
    }
    return;
  }
  upsertReleaseNote(opts);
}

main();
