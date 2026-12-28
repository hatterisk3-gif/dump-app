#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'neat-icons-free', 'currentColor', 'rounded-duotone');
const INDEX_PATH = path.join(ROOT, 'index.html');

const START_MARKER = '<!-- NEAT-ICONS-SPRITE:START -->';
const END_MARKER = '<!-- NEAT-ICONS-SPRITE:END -->';

const ICONS = [
  'info-circle',
  'notification',
  'refresh',
  'user',
  'edit',
  'sparkles',
  'home',
  'heart-pulse',
  'settings',
  'inbox',
  'layers',
  'search',
  'star',
  'list',
  'git-branch',
  'pill',
  'moon',
  'dumbbell',
  'utensils',
  'microphone',
  'layout-grid',
  'shield',
  'music',
  'compass',
  'clock',
  'undo',
  'redo',
  'trash',
  'copy',
  'camera',
  'code',
  'table',
  'plus',
  'close',
  'chevron-left',
  'chevron-right',
  'calendar',
  'chart-bar',
  'wallet'
];

function transformOpacityGroups(inner) {
  let out = '';
  let i = 0;
  const openTag = '<g opacity="0.4">';

  while (i < inner.length) {
    const start = inner.indexOf(openTag, i);
    if (start === -1) {
      out += inner.slice(i);
      break;
    }
    out += inner.slice(i, start);

    let cursor = start + openTag.length;
    let depth = 1;
    while (cursor < inner.length && depth > 0) {
      const nextOpen = inner.indexOf('<g', cursor);
      const nextClose = inner.indexOf('</g>', cursor);
      if (nextClose === -1) {
        throw new Error('Unclosed <g opacity="0.4"> group');
      }
      if (nextOpen !== -1 && nextOpen < nextClose) {
        const chAfter = inner[nextOpen + 2];
        if (chAfter === ' ' || chAfter === '>' || chAfter === '\n' || chAfter === '\t') {
          const tagEnd = inner.indexOf('>', nextOpen);
          if (tagEnd !== -1 && inner[tagEnd - 1] !== '/') {
            depth++;
          }
          cursor = tagEnd !== -1 ? tagEnd + 1 : nextOpen + 2;
          continue;
        }
        cursor = nextOpen + 2;
        continue;
      }
      depth--;
      if (depth === 0) {
        const body = inner.slice(start + openTag.length, nextClose);
        const hasFill = body.includes('fill="currentColor"');
        const replacementTag = hasFill
          ? '<g style="opacity:var(--ni-fill-opacity,0.28);transition:opacity 0.18s ease">'
          : '<g style="opacity:var(--ni-sub-opacity,0.55)">';
        out += replacementTag + body + '</g>';
        i = nextClose + 4;
        break;
      }
      cursor = nextClose + 4;
    }
    if (depth !== 0) {
      throw new Error('Malformed <g> nesting while transforming opacity group');
    }
  }

  return out;
}

function buildSymbol(name) {
  const filePath = path.join(SRC_DIR, `${name}.svg`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing icon file: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  const match = raw.match(/^<svg\b([^>]*)>([\s\S]*)<\/svg>$/);
  if (!match) {
    throw new Error(`Unexpected SVG format in ${filePath}`);
  }
  const attrs = match[1];
  const viewBoxMatch = attrs.match(/\bviewBox="([^"]+)"/);
  const viewBox = viewBoxMatch ? viewBoxMatch[1] : '0 0 24 24';
  const inner = transformOpacityGroups(match[2].trim());
  return `<symbol id="ni-${name}" viewBox="${viewBox}">${inner}</symbol>`;
}

function main() {
  const symbols = ICONS.map(buildSymbol);
  const spriteLines = [
    START_MARKER,
    '<svg id="dump-neat-icons-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none">',
    ...symbols.map((s) => `  ${s}`),
    '</svg>',
    END_MARKER
  ];

  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  const eol = html.includes('\r\n') ? '\r\n' : '\n';
  const spriteBlock = spriteLines.join(eol);

  const startIdx = html.indexOf(START_MARKER);
  const endIdx = html.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Markers ${START_MARKER} ... ${END_MARKER} not found in index.html`);
  }

  const nextHtml =
    html.slice(0, startIdx) +
    spriteBlock +
    html.slice(endIdx + END_MARKER.length);

  fs.writeFileSync(INDEX_PATH, nextHtml, 'utf8');

  const bytes = Buffer.byteLength(spriteBlock, 'utf8');
  console.log(`Injected ${ICONS.length} Neat Icons into index.html (${bytes} bytes / ${(bytes / 1024).toFixed(1)} KB).`);
}

main();
