import { inflateRawSync, inflateSync } from "node:zlib";

export interface ZipEntryMeta {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: number;
  localHeaderOffset: number;
  encrypted: boolean;
}

/** Read ZIP central directory entries without extracting the full archive. */
export function listZipEntries(buffer: Buffer, maxEntries = 10_000): ZipEntryMeta[] {
  // End of central directory signature 0x06054b50
  let eocd = -1;
  const scanFrom = Math.max(0, buffer.length - 65_536);
  for (let i = buffer.length - 22; i >= scanFrom; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return listZipLocalHeaders(buffer, maxEntries);

  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntryMeta[] = [];
  let offset = cdOffset;

  for (let i = 0; i < Math.min(totalEntries, maxEntries) && offset + 46 <= buffer.length; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const flags = buffer.readUInt16LE(offset + 8);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");
    entries.push({
      name: sanitizeZipPath(name),
      compressedSize,
      uncompressedSize,
      compressionMethod,
      localHeaderOffset,
      encrypted: Boolean(flags & 1),
    });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function listZipLocalHeaders(buffer: Buffer, maxEntries: number): ZipEntryMeta[] {
  const entries: ZipEntryMeta[] = [];
  let offset = 0;
  while (offset + 30 < buffer.length && entries.length < maxEntries) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const flags = buffer.readUInt16LE(offset + 6);
    const compressionMethod = buffer.readUInt16LE(offset + 8);
    const compressed = buffer.readUInt32LE(offset + 18);
    const uncompressed = buffer.readUInt32LE(offset + 22);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    entries.push({
      name: sanitizeZipPath(name),
      compressedSize: compressed,
      uncompressedSize: uncompressed,
      compressionMethod,
      localHeaderOffset: offset,
      encrypted: Boolean(flags & 1),
    });
    offset += 30 + nameLen + extraLen + compressed;
  }
  return entries;
}

export function readZipEntry(buffer: Buffer, entry: ZipEntryMeta, maxBytes: number): Buffer {
  if (entry.encrypted) throw new Error("Encrypted zip entry");
  if (entry.uncompressedSize > maxBytes) throw new Error("Zip entry too large");
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error("Invalid local header");
  }
  const nameLen = buffer.readUInt16LE(offset + 26);
  const extraLen = buffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const compressed = buffer.subarray(dataStart, dataStart + entry.compressedSize);
  if (entry.compressionMethod === 0) return Buffer.from(compressed);
  if (entry.compressionMethod === 8) {
    try {
      return inflateRawSync(compressed);
    } catch {
      return inflateSync(compressed);
    }
  }
  throw new Error(`Unsupported zip compression ${entry.compressionMethod}`);
}

export function sanitizeZipPath(name: string): string {
  const normalized = name.replace(/\\/g, "/");
  if (normalized.includes("\0") || normalized.split("/").includes("..")) {
    return "unsafe-name";
  }
  return normalized.replace(/^\/+/, "").slice(0, 500);
}

/** Minimal ZIP (store method) writer for bulk archives. */
export function buildStoreZip(
  files: Array<{ path: string; data: Buffer }>,
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const name = Buffer.from(sanitizeZipPath(file.path), "utf8");
    const data = file.data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    localParts.push(local, name, data);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function crc32(buf: Buffer): number {
  let crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return ~crc >>> 0;
}
