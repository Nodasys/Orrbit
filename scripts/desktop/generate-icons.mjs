/**
 * Generate Orrbit desktop icon assets from the canonical logo at
 * apps/desktop/public/images/logo.png.
 *
 * Writes PNG sizes + tray.png + a multi-resolution .ico for Windows.
 *
 * Usage: node scripts/desktop/generate-icons.mjs
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const sharp = require("sharp");

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
/** One authoritative branding source for renderer + packaging. */
const logoPath = join(root, "apps/desktop/public/images/logo.png");
/** The planet without its tile, also shown on its own by the renderer. */
const markPath = join(root, "apps/desktop/public/images/logo-mark.png");
const outDir = join(root, "apps/desktop/resources");
/** Up to this size the planet is drawn larger in its tile, or the ring becomes a blur. */
const SMALL_ICON_MAX = 32;
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
/** Sizes Windows asks for at 100–300 % display scaling. A missing one gets scaled and blurry. */
const icoSizes = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 128, 256];

/** Uncompressed 32-bit entry: pixels bottom-up as BGRA, then a 1-bit transparency mask. */
async function bitmapEntry(png, size) {
  const rgba = await sharp(png).ensureAlpha().raw().toBuffer();
  const maskStride = Math.ceil(size / 32) * 4;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // colour and mask, stacked
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(size * size * 4 + maskStride * size, 20);
  const pixels = Buffer.alloc(size * size * 4);
  const mask = Buffer.alloc(maskStride * size);
  for (let y = 0; y < size; y += 1) {
    const row = size - 1 - y;
    for (let x = 0; x < size; x += 1) {
      const from = (y * size + x) * 4;
      const to = (row * size + x) * 4;
      pixels[to] = rgba[from + 2];
      pixels[to + 1] = rgba[from + 1];
      pixels[to + 2] = rgba[from];
      pixels[to + 3] = rgba[from + 3];
      if (rgba[from + 3] === 0) mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([header, pixels, mask]);
}

/**
 * Build a Windows .ico. Only the 256 px entry is a PNG: several Windows and Electron code paths
 * cannot read smaller PNG entries and fall back to a blank icon.
 */
function buildIco(pngFiles) {
  const count = pngFiles.length;
  const headerSize = 6 + count * 16;
  let offset = headerSize;
  const entries = [];
  for (const { size, png } of pngFiles) {
    entries.push({ size, png, offset });
    offset += png.length;
  }
  const out = Buffer.alloc(offset);
  out.writeUInt16LE(0, 0); // reserved
  out.writeUInt16LE(1, 2); // icon type
  out.writeUInt16LE(count, 4);
  let entryAt = 6;
  for (const entry of entries) {
    const dim = entry.size >= 256 ? 0 : entry.size;
    out.writeUInt8(dim, entryAt);
    out.writeUInt8(dim, entryAt + 1);
    out.writeUInt8(0, entryAt + 2);
    out.writeUInt8(0, entryAt + 3);
    out.writeUInt16LE(1, entryAt + 4);
    out.writeUInt16LE(32, entryAt + 6);
    out.writeUInt32LE(entry.png.length, entryAt + 8);
    out.writeUInt32LE(entry.offset, entryAt + 12);
    entry.png.copy(out, entry.offset);
    entryAt += 16;
  }
  return out;
}

async function resizePng(source, size) {
  return sharp(source)
    .resize(size, size, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
}

/** The logo's own tile, empty, with the planet drawn from edge to edge. */
async function buildSmallMaster(master) {
  const size = 1024;
  const tile = await sharp(master).ensureAlpha().raw().toBuffer();
  // Any point near the top edge shows the plain background colour.
  const colour = tile.subarray((20 * size + size / 2) * 4, (20 * size + size / 2) * 4 + 3);
  for (let at = 0; at < tile.length; at += 4) colour.copy(tile, at);
  const mark = await sharp(markPath)
    .resize({ width: Math.round(size * 0.92) })
    .toBuffer();
  return sharp(tile, { raw: { width: size, height: size, channels: 4 } })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toBuffer();
}

async function main() {
  await mkdir(outDir, { recursive: true });
  await mkdir(join(outDir, "icons"), { recursive: true });

  const source = await readFile(logoPath);
  const sourceMetadata = await sharp(source).metadata();
  if (
    !sourceMetadata.width ||
    !sourceMetadata.height ||
    sourceMetadata.width !== sourceMetadata.height ||
    !sourceMetadata.hasAlpha
  ) {
    throw new Error(
      "The canonical Orrbit logo must be a square PNG with transparency " +
        `(got ${sourceMetadata.width}×${sourceMetadata.height}, alpha=${sourceMetadata.hasAlpha})`,
    );
  }
  if (sourceMetadata.width < 256) {
    throw new Error("The canonical Orrbit logo must be at least 256×256");
  }

  // Keep the renderer master at 1024×1024 so packaging/renderer share one crisp source.
  if (sourceMetadata.width !== 1024 || sourceMetadata.height !== 1024) {
    const normalized = await resizePng(source, 1024);
    await writeFile(logoPath, normalized);
  }

  const master = await readFile(logoPath);
  const smallMaster = await buildSmallMaster(master);
  const masterFor = (size) => (size <= SMALL_ICON_MAX ? smallMaster : master);
  const icoEntries = [];

  for (const size of sizes) {
    const png = await resizePng(masterFor(size), size);
    await writeFile(join(outDir, "icons", `${size}x${size}.png`), png);
    if (size === 512) {
      await writeFile(join(outDir, "icon.png"), png);
    }
    if (size === 32) {
      // Dedicated tray asset — same logo, small transparent square.
      await writeFile(join(outDir, "tray.png"), png);
    }
  }

  for (const size of icoSizes) {
    const png = await resizePng(masterFor(size), size);
    icoEntries.push({ size, png: size >= 256 ? png : await bitmapEntry(png, size) });
  }

  const ico = buildIco(icoEntries);
  if (
    ico.readUInt16LE(2) !== 1 ||
    ico.readUInt16LE(4) !== icoEntries.length ||
    !icoEntries.some(({ size }) => size === 16) ||
    !icoEntries.some(({ size }) => size === 256)
  ) {
    throw new Error("Generated Orrbit ICO is missing required Windows sizes");
  }
  await writeFile(join(outDir, "icon.ico"), ico);

  console.log(`Wrote Orrbit icons to ${outDir}`);
  console.log(`  icon.png, icon.ico, tray.png, icons/{${sizes.join(",")}}.png`);
  console.log(`Canonical source: ${logoPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
