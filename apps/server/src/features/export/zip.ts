/**
 * 最小 ZIP 写入器（store 模式，不压缩）。
 *
 * 为什么不用依赖：这里打包的是 PSD / PNG / JPEG，本身已经压缩过，
 * deflate 只费 CPU 不省体积；而 store 模式的 ZIP 结构简单到可以逐字节断言
 * （本地头 0x04034b50、中央目录 0x02014b50、EOCD 0x06054b50、crc32("123456789") === 0xCBF43926）。
 * 少一个依赖，就少一处将来和别的库抢版本。
 */

export type ZipEntry = { name: string; data: Buffer; modified?: Date };

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

export function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time:
      (date.getHours() << 11) |
      (date.getMinutes() << 5) |
      Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** 重名自动加序号，不覆盖 —— 同名条目会让解压结果依赖工具实现 */
export function dedupeNames(entries: ZipEntry[]): ZipEntry[] {
  const used = new Set<string>();
  return entries.map((entry) => {
    if (!used.has(entry.name)) {
      used.add(entry.name);
      return entry;
    }
    const dot = entry.name.lastIndexOf(".");
    const base = dot > 0 ? entry.name.slice(0, dot) : entry.name;
    const ext = dot > 0 ? entry.name.slice(dot) : "";
    let index = 2;
    let candidate = `${base}-${index}${ext}`;
    while (used.has(candidate)) {
      index += 1;
      candidate = `${base}-${index}${ext}`;
    }
    used.add(candidate);
    return { ...entry, name: candidate };
  });
}

type HeaderCommon = {
  nameLength: number;
  crc: number;
  size: number;
  time: number;
  date: number;
};

function localHeader(entry: HeaderCommon): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0x0800, 6); // UTF-8 文件名
  header.writeUInt16LE(0, 8); // store
  header.writeUInt16LE(entry.time, 10);
  header.writeUInt16LE(entry.date, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(entry.size, 18);
  header.writeUInt32LE(entry.size, 22);
  header.writeUInt16LE(entry.nameLength, 26);
  header.writeUInt16LE(0, 28);
  return header;
}

function centralHeader(entry: HeaderCommon & { localOffset: number }): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(entry.time, 12);
  header.writeUInt16LE(entry.date, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.size, 20);
  header.writeUInt32LE(entry.size, 24);
  header.writeUInt16LE(entry.nameLength, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(entry.localOffset, 42);
  return header;
}

export function createZip(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of dedupeNames(entries)) {
    const nameBuffer = Buffer.from(entry.name, "utf8");
    const { time, date } = dosDateTime(entry.modified ?? new Date());
    const crc = crc32(entry.data);
    const common = {
      nameLength: nameBuffer.length,
      crc,
      size: entry.data.length,
      time,
      date,
    };

    parts.push(localHeader(common), nameBuffer, entry.data);
    centrals.push(
      centralHeader({ ...common, localOffset: offset }),
      nameBuffer,
    );
    offset += 30 + nameBuffer.length + entry.data.length;
  }

  const centralStart = offset;
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const count = centrals.length / 2;

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralStart, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...parts, ...centrals, eocd]);
}
