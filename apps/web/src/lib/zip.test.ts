import { describe, expect, it } from "vitest";

import { type ZipEntry, crc32, createZip, toDosDateTime } from "./zip";

const enc = (s: string) => new TextEncoder().encode(s);

function readU32(bytes: Uint8Array, offset: number): number {
  return new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).getUint32(offset, true);
}
function readU16(bytes: Uint8Array, offset: number): number {
  return new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).getUint16(offset, true);
}

describe("crc32", () => {
  it("标准测试向量：'123456789' → 0xCBF43926", () => {
    expect(crc32(enc("123456789"))).toBe(0xcbf43926);
  });

  it("空数据 → 0", () => {
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("单字节与已知值一致", () => {
    // "a" 的 CRC-32 = 0xE8B7BE43
    expect(crc32(enc("a"))).toBe(0xe8b7be43);
  });
});

describe("createZip", () => {
  const entries: ZipEntry[] = [
    { name: "1x1.png", data: new Uint8Array([1, 2, 3]) },
    { name: "16x9.png", data: new Uint8Array([4, 5, 6, 7, 8]) },
  ];

  it("结构正确：本地头、中央目录、EOCD 都在位", () => {
    const fixed = new Date(2026, 9, 31, 12, 0, 0);
    const zip = createZip(entries, fixed);

    // 第一个本地文件头
    expect(readU32(zip, 0)).toBe(0x04034b50);

    // EOCD 在末尾 22 字节
    const eocdOffset = zip.length - 22;
    expect(readU32(zip, eocdOffset)).toBe(0x06054b50);

    // 文件条数
    expect(readU16(zip, eocdOffset + 8)).toBe(2);
    expect(readU16(zip, eocdOffset + 10)).toBe(2);

    // 中央目录大小 = 每条 46 + 文件名长度
    const expectedCentralSize =
      46 + "1x1.png".length + (46 + "16x9.png".length);
    expect(readU32(zip, eocdOffset + 12)).toBe(expectedCentralSize);

    // 中央目录起点可直接跳过去并读到签名
    const centralStart = readU32(zip, eocdOffset + 16);
    expect(readU32(zip, centralStart)).toBe(0x02014b50);

    // 总长度自洽
    expect(zip.length).toBe(centralStart + expectedCentralSize + 22);
  });

  it("文件名与内容都能原样取出（store 模式不压缩）", () => {
    const zip = createZip(entries);
    const text = new TextDecoder().decode(zip);
    expect(text).toContain("1x1.png");
    expect(text).toContain("16x9.png");
    // 内容字节紧跟文件名之后
    const localHeaderSize = 30 + "1x1.png".length;
    expect(Array.from(zip.slice(localHeaderSize, localHeaderSize + 3))).toEqual(
      [1, 2, 3],
    );
  });

  it("重名自动加序号，不覆盖", () => {
    const zip = createZip([
      { name: "a.png", data: new Uint8Array([1]) },
      { name: "a.png", data: new Uint8Array([2]) },
      { name: "a.png", data: new Uint8Array([3]) },
    ]);
    const text = new TextDecoder().decode(zip);
    expect(text).toContain("a.png");
    expect(text).toContain("a-2.png");
    expect(text).toContain("a-3.png");
  });

  it("空列表也能生成合法的空包", () => {
    const zip = createZip([]);
    expect(zip.length).toBe(22);
    expect(readU32(zip, 0)).toBe(0x06054b50);
  });
});

describe("toDosDateTime", () => {
  it("1980 年前的年份被夹到 1980（DOS 时间起点）", () => {
    const { dosDate } = toDosDateTime(new Date(1970, 0, 1, 0, 0, 0));
    expect(dosDate >> 9).toBe(0);
  });

  it("秒按 2 秒精度取整", () => {
    const { dosTime } = toDosDateTime(new Date(2026, 9, 31, 12, 30, 11));
    expect(dosTime & 0x1f).toBe(5); // 11 秒 → 5
  });
});
