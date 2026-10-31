import jpeg from "jpeg-js";

/** jpeg-js 是 CommonJS，esm 里 default 才拿得到 decode */
export function decodeJpeg(bytes: Buffer): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const decoded = jpeg.decode(bytes, { useTArray: true });
  return {
    width: decoded.width,
    height: decoded.height,
    data: decoded.data as Uint8Array,
  };
}
