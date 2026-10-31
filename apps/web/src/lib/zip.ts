/**
 * 最小可用的 ZIP 打包（store 模式，不压缩）。
 *
 * 为什么不引第三方库：这里打包的全是 PNG/JPEG，本身已经压缩过，再 deflate 一遍只费 CPU 不省体积；
 * 而 store 模式的 ZIP 结构简单到可以写下来并单元测试（本地文件头 + 中央目录 + EOCD）。
 * 少一个依赖，就少一处将来升级画布库时要处理的冲突。
 *
 * 格式依据 PKWARE APPNOTE 6.3：
 *   本地文件头 0x04034b50 · 中央目录 0x02014b50 · 目录结束 0x06054b50
 */

const LOCAL_HEADER_SIG = 0x04034b50;
const CENTRAL_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const VERSION_NEEDED = 20; // 2.0 —— store 模式的最低要求

/** CRC-32 查表在首次调用时生成，避免模块加载时的额外开销 */
let crcTable: Uint32Array | null = null;

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let bit = 0; bit < 8; bit++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

export function crc32(data: Uint8Array): number {
  if (!crcTable) crcTable = buildCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = crcTable[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export type ZipEntry = {
  /** 压缩包内的文件名；重名会被自动加序号，不会覆盖 */
  name: string;
  data: Uint8Array;
};

type PreparedEntry = ZipEntry & {
  nameBytes: Uint8Array;
  crc: number;
  offset: number;
  dosTime: number;
  dosDate: number;
};

/** JS Date → ZIP 的 DOS 时间/日期（秒精度只有 2 秒，年份从 1980 起） */
export function toDosDateTime(date: Date): {
  dosTime: number;
  dosDate: number;
} {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    (date.getHours() << 11) |
    (date.getMinutes() << 5) |
    Math.floor(date.getSeconds() / 2);
  const dosDate =
    ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let index = 2;
  let candidate = `${base}-${index}${ext}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${base}-${index}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * 打包成 ZIP。返回 Uint8Array，调用方自己转 Blob（便于测试与在 worker 里复用）。
 */
export function createZip(
  entries: ZipEntry[],
  now: Date = new Date(),
): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = toDosDateTime(now);

  const used = new Set<string>();
  const prepared: PreparedEntry[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = uniqueName(entry.name, used);
    const nameBytes = encoder.encode(name);
    const crc = crc32(entry.data);
    prepared.push({ ...entry, name, nameBytes, crc, offset, dosTime, dosDate });
    // 本地文件头 30 字节 + 文件名 + 数据
    offset += 30 + nameBytes.length + entry.data.length;
  }

  const centralSize = prepared.reduce(
    (sum, e) => sum + 46 + e.nameBytes.length,
    0,
  );
  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let pos = 0;

  for (const entry of prepared) {
    view.setUint32(pos, LOCAL_HEADER_SIG, true);
    view.setUint16(pos + 4, VERSION_NEEDED, true);
    view.setUint16(pos + 6, 0, true); // flags
    view.setUint16(pos + 8, 0, true); // store，不压缩
    view.setUint16(pos + 10, entry.dosTime, true);
    view.setUint16(pos + 12, entry.dosDate, true);
    view.setUint32(pos + 14, entry.crc, true);
    view.setUint32(pos + 18, entry.data.length, true); // 压缩后大小 = 原始大小
    view.setUint32(pos + 22, entry.data.length, true);
    view.setUint16(pos + 26, entry.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true); // extra length
    out.set(entry.nameBytes, pos + 30);
    out.set(entry.data, pos + 30 + entry.nameBytes.length);
    pos += 30 + entry.nameBytes.length + entry.data.length;
  }

  const centralStart = pos;
  for (const entry of prepared) {
    view.setUint32(pos, CENTRAL_HEADER_SIG, true);
    view.setUint16(pos + 4, VERSION_NEEDED, true);
    view.setUint16(pos + 6, VERSION_NEEDED, true);
    view.setUint16(pos + 8, 0, true); // flags
    view.setUint16(pos + 10, 0, true); // store
    view.setUint16(pos + 12, entry.dosTime, true);
    view.setUint16(pos + 14, entry.dosDate, true);
    view.setUint32(pos + 16, entry.crc, true);
    view.setUint32(pos + 20, entry.data.length, true);
    view.setUint32(pos + 24, entry.data.length, true);
    view.setUint16(pos + 28, entry.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true); // extra
    view.setUint16(pos + 32, 0, true); // comment
    view.setUint16(pos + 34, 0, true); // disk number
    view.setUint16(pos + 36, 0, true); // internal attrs
    view.setUint32(pos + 38, 0, true); // external attrs
    view.setUint32(pos + 42, entry.offset, true);
    out.set(entry.nameBytes, pos + 46);
    pos += 46 + entry.nameBytes.length;
  }

  // EOCD
  view.setUint32(pos, EOCD_SIG, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, pos - centralStart, true);
  view.setUint32(pos + 16, centralStart, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}

/** 便捷方法：直接给出可下载的 Blob */
export function createZipBlob(
  entries: ZipEntry[],
  now: Date = new Date(),
): Blob {
  const bytes = createZip(entries, now);
  return new Blob([bytes as unknown as BlobPart], { type: "application/zip" });
}
