// Removes the white background from rank icon PNGs and writes transparent
// copies alongside the originals. Originals are never modified.
//
// Usage: node scripts/remove-rank-icon-bg.mjs
//
// Approach: flood-fill from the image border rather than a global color
// threshold. Rank icon artwork itself contains near-white highlight pixels
// (robes, embellishments) that a global threshold would incorrectly erase.
// Flood-filling from the border only removes background that is actually
// connected to the edge of the canvas, so interior light-colored details
// stay intact. A short dilation pass then softens the cutout edge so
// anti-aliased fringing doesn't leave a hard white ring.
import sharp from "sharp";
import { readdir, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_ROOT = path.join(__dirname, "..", "public", "icons");
const SOURCE_DIRS = ["debate-ranks", "banter-ranks"];
const OUTPUT_DIRNAME = "transparent";

// A pixel is treated as core background if it's this light and this close to
// neutral gray (i.e. actually white, not just a pale color from the art).
const WHITE_MIN = 235;
// Neighbors of removed background down to this lightness get a partial alpha
// fade (the anti-aliased fringe around the artwork), instead of being left
// as a hard white ring or being removed outright.
const FRINGE_MIN = 190;
const SAT_MAX = 24;

const NEIGHBORS_8 = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

function isWhiteBg(r, g, b) {
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= WHITE_MIN && max - min <= SAT_MAX;
}

function isFringeCandidate(r, g, b) {
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= FRINGE_MIN && max - min <= SAT_MAX;
}

// Mutates `data` (raw RGBA buffer) in place, zeroing/fading alpha for
// background pixels. Returns counts for logging.
function removeBackground(data, width, height, channels) {
  const size = width * height;
  // 0 = untouched, 1 = core background (fully removed), 2 = fringe (faded)
  const state = new Uint8Array(size);
  const queue = new Int32Array(size);
  let qHead = 0;
  let qTail = 0;

  const idxOf = (x, y) => y * width + x;
  const pixOf = (i) => i * channels;

  const tryEnqueue = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = idxOf(x, y);
    if (state[i] !== 0) return;
    const p = pixOf(i);
    if (!isWhiteBg(data[p], data[p + 1], data[p + 2])) return;
    state[i] = 1;
    queue[qTail++] = i;
  };

  for (let x = 0; x < width; x++) {
    tryEnqueue(x, 0);
    tryEnqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    tryEnqueue(0, y);
    tryEnqueue(width - 1, y);
  }

  while (qHead < qTail) {
    const i = queue[qHead++];
    const x = i % width;
    const y = (i / width) | 0;
    for (const [dx, dy] of NEIGHBORS_8) tryEnqueue(x + dx, y + dy);
  }

  let coreCount = 0;
  for (let i = 0; i < size; i++) {
    if (state[i] === 1) {
      data[pixOf(i) + 3] = 0;
      coreCount++;
    }
  }

  // Dilate outward from the removed region a couple of pixels, fading alpha
  // proportionally to lightness so the transition isn't a hard edge. Only
  // pixels directly adjacent to already-removed background qualify, so
  // isolated light pixels deep inside the artwork are never touched.
  let frontier = [];
  for (let i = 0; i < size; i++) if (state[i] === 1) frontier.push(i);

  let fringeCount = 0;
  const FRINGE_PASSES = 2;
  for (let pass = 0; pass < FRINGE_PASSES && frontier.length > 0; pass++) {
    const next = [];
    const passFade = 1 - pass * 0.35;
    for (const i of frontier) {
      const x = i % width;
      const y = (i / width) | 0;
      for (const [dx, dy] of NEIGHBORS_8) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = idxOf(nx, ny);
        if (state[ni] !== 0) continue;
        const p = pixOf(ni);
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        if (!isFringeCandidate(r, g, b)) continue;
        const min = Math.min(r, g, b);
        const t = Math.min(1, Math.max(0, (min - FRINGE_MIN) / (WHITE_MIN - FRINGE_MIN)));
        const alphaScale = 1 - t * passFade;
        data[p + 3] = Math.round(data[p + 3] * alphaScale);
        state[ni] = 2;
        fringeCount++;
        next.push(ni);
      }
    }
    frontier = next;
  }

  return { coreCount, fringeCount, total: size };
}

async function processFile(inputPath, outputPath) {
  const image = sharp(inputPath).ensureAlpha();
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  const stats = removeBackground(data, width, height, channels);

  await mkdir(path.dirname(outputPath), { recursive: true });
  await sharp(data, { raw: { width, height, channels } }).png().toFile(outputPath);

  return stats;
}

async function processDir(folder) {
  const srcDir = path.join(ICONS_ROOT, folder);
  const outDir = path.join(srcDir, OUTPUT_DIRNAME);
  await mkdir(outDir, { recursive: true });

  const entries = await readdir(srcDir, { withFileTypes: true });
  const files = entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".png")).map((e) => e.name);

  console.log(`\n${folder}/ (${files.length} icons)`);
  for (const file of files) {
    const inputPath = path.join(srcDir, file);
    const outputPath = path.join(outDir, file);
    const { coreCount, fringeCount, total } = await processFile(inputPath, outputPath);
    const pct = ((coreCount / total) * 100).toFixed(1);
    console.log(`  ${file} -> ${folder}/${OUTPUT_DIRNAME}/${file}  (bg removed ${pct}%, fringe ${fringeCount}px)`);
  }
  return files.length;
}

async function main() {
  let total = 0;
  for (const folder of SOURCE_DIRS) {
    total += await processDir(folder);
  }
  console.log(`\nDone. ${total} icons converted to transparent PNGs.`);
  console.log("Originals were not modified.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
