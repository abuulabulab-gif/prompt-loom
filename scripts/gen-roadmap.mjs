// 手書きの詳細と日付を残し、アプリの更新履歴と全見出し・配布用の版番号を照合する。
import { readFileSync, writeFileSync } from 'node:fs';
import { CHANGELOG } from '../src/data/changelog.js';

const check = process.argv.includes('--check');
const versions = CHANGELOG.map(entry => entry.v);
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const pending = new Map();

function schedule(file, before, after) {
  if (before !== after) pending.set(file, after);
}

if (new Set(versions).size !== versions.length || CHANGELOG.some(e => !e.ja?.trim() || !e.en?.trim())) {
  throw Error('更新履歴の版番号の重複と日英の空欄を確認してください');
}
const published = versions.filter(v => !v.startsWith('v0.'));
const numeric = v => v.slice(1).split('.').map(Number);
const compare = ([a, b, c = 0], [x, y, z = 0]) => a - x || b - y || c - z;
if (!published.length || published.some((v, i) => v !== versions[i] || !/^v[1-9]\d*\.\d+(?:\.\d+)?$/.test(v)
  || (i > 0 && compare(numeric(versions[i - 1]), numeric(v)) <= 0))) {
  throw Error('更新履歴は新しい版から順に記入してください');
}

// 中間の欠落を今日のリリースとして挿入すると当時の記録を誤る。先頭への追記だけ自動化する。
const original = read('ROADMAP.md');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
let md = original.replace(/\r\n/g, '\n');
const documented = [...md.matchAll(/^## (v\S+)/gm)].map(m => m[1]);
const missing = published.indexOf(documented[0]);
if (missing < 0 || versions.slice(missing).join(' ') !== documented.join(' ')) {
  throw Error('ROADMAP.md の途中に版の抜け・重複・順序違いがあります。元の記録と照合してください');
}
if (missing > 0) {
  const start = md.indexOf('\n---\n');
  if (start < 0) throw Error('ROADMAP.md の区切りがありません');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  const body = CHANGELOG.slice(0, missing).map(e => `\n## ${e.v} — ${today}\n\n${e.ja}\n\n---\n`).join('');
  const insertAt = start + '\n---\n'.length;
  md = md.slice(0, insertAt) + body + md.slice(insertAt);
  md = md.replace(/> 最終更新: [\d-]+/, '> 最終更新: ' + today);
}
schedule('ROADMAP.md', original, md.replace(/\n/g, eol));

// npm は v2.12 のような版も 2.12.0 として扱う。依存先の版は触らない。
const [major, minor, patch = 0] = numeric(versions[0]);
const version = [major, minor, patch].join('.');
for (const file of ['package.json', 'package-lock.json']) {
  const raw = read(file);
  const pkg = JSON.parse(raw);
  if (pkg.version === version && (file === 'package.json' || pkg.packages[''].version === version)) continue;
  pkg.version = version;
  if (file === 'package-lock.json') pkg.packages[''].version = version;
  schedule(file, raw, (JSON.stringify(pkg, null, 2) + '\n').replace(/\n/g, raw.includes('\r\n') ? '\r\n' : '\n'));
}

if (check && pending.size) {
  throw Error(`${[...pending.keys()].join(', ')} が ${versions[0]} と不一致です。npm run roadmap で更新してください`);
}
for (const [file, content] of pending) writeFileSync(new URL('../' + file, import.meta.url), content);
console.log(`OK LOOM ${versions[0]} / ${versions.length}件 / ${pending.size}ファイル更新`);
