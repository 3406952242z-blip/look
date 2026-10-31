import { describe, expect, it } from "vitest";

import { crc32, createZip, dedupeNames } from "./zip.js";

describe("crc32", () => {
  it("标准测试向量", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    expect(crc32(Buffer.from(""))).toBe(0);
  });
});

describe("createZip", () => {
  it("三个结构签名在位，空包正好 22 字节", () => {
    const empty = createZip([]);
    expect(empty.length).toBe(22);
    expect(empty.readUInt32LE(0)).toBe(0x06054b50);

    const zip = createZip([
      { name: "a.psd", data: Buffer.from("aaaa") },
      { name: "b.psd", data: Buffer.from("bbbbbbbb") },
    ]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
    expect(zip.readUInt16LE(eocdOffset + 10)).toBe(2);

    const centralOffset = zip.readUInt32LE(eocdOffset + 16);
    expect(zip.readUInt32LE(centralOffset)).toBe(0x02014b50);
    expect(zip.subarray(0, 4).toString("latin1")).not.toBe("8BPS");
  });

  it("内容原样取出（store 不压缩），文件名可读", () => {
    const zip = createZip([{ name: "图层.psd", data: Buffer.from("hello") }]);
    const index = zip.indexOf(Buffer.from("hello"));
    expect(index).toBeGreaterThan(0);
    expect(zip.includes(Buffer.from("图层.psd", "utf8"))).toBe(true);
  });

  it("重名自动加序号", () => {
    const names = dedupeNames([
      { name: "x.psd", data: Buffer.alloc(1) },
      { name: "x.psd", data: Buffer.alloc(1) },
      { name: "x.psd", data: Buffer.alloc(1) },
    ]).map((entry) => entry.name);
    expect(names).toEqual(["x.psd", "x-2.psd", "x-3.psd"]);
  });
});
