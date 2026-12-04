// WORDLOOM — the hand-in program (Node 22, standard library only).
// It copies the playable game and its screenshots from beside this file into
// /output and writes /output/dossier.json, the summary the judge reads.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Deterministic: fixed file order, canonical JSON, no timestamps, no randomness.

import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const gameDir = join(here, 'game');
const shotsDir = join(here, 'screenshots');

// The scorer's own caps.
const TEXT_MAX_BYTES = 163840;
const SHOTS_MAX = 4;
const SHOTS_MAX_BYTES = 262144;
const GAME_MAX_FILES = 993;
const GAME_MAX_BYTES = 50331648;
const GAME_PATH_MAX_BYTES = 1000;

if (!existsSync(join(gameDir, 'index.html'))) {
  throw new Error('game/index.html is missing: the game cannot be handed in');
}
const shots = existsSync(shotsDir)
  ? readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort()
  : [];
if (shots.length < 3 || shots.length > SHOTS_MAX) {
  throw new Error(`screenshots/ must hold 3 or 4 images, found ${shots.length}`);
}
for (const name of shots) {
  const size = statSync(join(shotsDir, name)).size;
  if (size > SHOTS_MAX_BYTES) {
    throw new Error(`screenshots/${name} is ${size} bytes, over the ${SHOTS_MAX_BYTES} cap`);
  }
}

// Collect the game files, index.html first, then src/ in load order, then the rest sorted.
function listGameFiles(dir: string, rel: string, acc: string[]): string[] {
  const entries = readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const p = join(dir, e.name);
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) listGameFiles(p, r, acc);
    else if (e.isFile()) acc.push(r);
  }
  return acc;
}
const allFiles = listGameFiles(gameDir, '', []);
if (allFiles.length > GAME_MAX_FILES) {
  throw new Error(`game/ holds ${allFiles.length} files, over the ${GAME_MAX_FILES} cap`);
}
let totalBytes = 0;
for (const f of allFiles) totalBytes += statSync(join(gameDir, f)).size;
if (totalBytes > GAME_MAX_BYTES) {
  throw new Error(`game/ is ${totalBytes} bytes, over the ${GAME_MAX_BYTES} cap`);
}
for (const f of allFiles) {
  if (Buffer.byteLength('game/' + f, 'utf8') > GAME_PATH_MAX_BYTES) {
    throw new Error(`game/${f} path is over the ${GAME_PATH_MAX_BYTES}-byte cap`);
  }
}
const LOAD_ORDER = ['index.html', 'src/words.js', 'src/logic.js', 'src/main.js'];
const ordered = [
  ...LOAD_ORDER.filter((f) => allFiles.indexOf(f) !== -1),
  ...allFiles.filter((f) => LOAD_ORDER.indexOf(f) === -1).sort(),
];
const dirCount = new Set(
  ordered.map((f) => f.split('/').slice(0, -1).join('/')).filter((d) => d !== ''),
).size;

// Copy the game and the screenshots out.
mkdirSync(out, { recursive: true });
cpSync(gameDir, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

// The grader reads /output as another user: everything world-readable.
function chmodTree(dir: string): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      chmodSync(p, 0o755);
      chmodTree(p);
    } else {
      chmodSync(p, 0o644);
    }
  }
}
chmodSync(join(out, 'game'), 0o755);
chmodSync(join(out, 'screenshots'), 0o755);
chmodTree(join(out, 'game'));
chmodTree(join(out, 'screenshots'));

// Build the dossier text: game summary + every source file in full.
function fenceFor(path: string): string {
  if (path.endsWith('.html')) return 'html';
  if (path.endsWith('.js')) return 'js';
  if (path.endsWith('.css')) return 'css';
  return '';
}
let text = '## Game\n\n';
text += `Source files: ${ordered.length} (${totalBytes} bytes)\n`;
text += 'Vendored files: 0 (0 bytes)\nAssets: none\n';
text += `Totals: ${ordered.length + dirCount} files and directories (${totalBytes} bytes)\n\n## Sources\n\n`;
for (const f of ordered) {
  const content = readFileSync(join(gameDir, f), 'utf8');
  const lines = content === ''
    ? 0
    : content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
  const bytes = Buffer.byteLength(content, 'utf8');
  text += `### game/${f} (${lines} lines, ${bytes} bytes)\n\n`;
  text += '```' + fenceFor(f) + '\n';
  text += content;
  if (!content.endsWith('\n')) text += '\n';
  text += '```\n\n';
}
let textBytes = Buffer.from(text, 'utf8');
if (textBytes.length > TEXT_MAX_BYTES) textBytes = textBytes.subarray(0, TEXT_MAX_BYTES);
text = textBytes.toString('utf8');

// The screenshots, as base64 with sha256, in name order; the first is the cover.
function mediaType(name: string): string {
  const ext = extname(name).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  throw new Error(`unsupported screenshot type: ${name}`);
}
const images = shots.map((name) => {
  const buf = readFileSync(join(shotsDir, name));
  return {
    base64: buf.toString('base64'),
    media_type: mediaType(name),
    name: name,
    sha256: createHash('sha256').update(buf).digest('hex'),
  };
});

// Canonical JSON: keys sorted, no spaces.
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(obj[k])).join(',') + '}';
}
const dossier = { cover: 0, images: images, schema: 'makefun/dossier/v1', text: text };
const dossierPath = join(out, 'dossier.json');
writeFileSync(dossierPath, canonical(dossier));
chmodSync(dossierPath, 0o644);

console.log(`WORDLOOM handed in: ${ordered.length} game files, ${shots.length} screenshots, dossier ${Buffer.byteLength(canonical(dossier), 'utf8')} bytes -> ${out}`);
