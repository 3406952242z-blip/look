declare module "wawoff2" {
  /** woff2 → ttf/otf 字节（opentype.js 与 canvas 都解析不了 woff2） */
  export function decompress(buffer: Uint8Array | Buffer): Promise<Uint8Array>;
  export function compress(buffer: Uint8Array | Buffer): Promise<Uint8Array>;
}
