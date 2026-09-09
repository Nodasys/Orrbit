/**
 * Generate Orrbit desktop icon assets from the canonical logo at
 * apps/desktop/public/images/logo.png.
 *
 * Writes PNG sizes + tray.png + a multi-resolution .ico (PNG-compressed) for Windows.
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
const outDir = join(root, "apps/desktop/resources");
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];

/** Build a Windows .ico that embeds PNG payloads (supported since Vista). */
function buildPngIco(pngFiles) {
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
  const pngEntries = [];

  for (const size of sizes) {
    const png = await resizePng(master, size);
    await writeFile(join(outDir, "icons", `${size}x${size}.png`), png);
    if (size === 512) {
      await writeFile(join(outDir, "icon.png"), png);
    }
    if (size === 32) {
      // Dedicated tray asset — same logo, small transparent square.
      await writeFile(join(outDir, "tray.png"), png);
    }
    // ICO commonly includes up to 256; keep 16–256 for taskbar sharpness.
    if (size <= 256) pngEntries.push({ size, png });
  }

  const ico = buildPngIco(pngEntries);
  if (
    ico.readUInt16LE(2) !== 1 ||
    ico.readUInt16LE(4) !== pngEntries.length ||
    !pngEntries.some(({ size }) => size === 16) ||
    !pngEntries.some(({ size }) => size === 256)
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
