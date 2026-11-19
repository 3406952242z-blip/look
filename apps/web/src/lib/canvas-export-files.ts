/**
 * 导出前的素材预处理。
 *
 * 画布刷新之后，图片元素的 dataURL 是本地网关的签名 URL，不是 `data:`。
 * 这种 URL 直接交给 `exportToBlob` 会卡在读图那一步——表现就是「点了没反应」，
 * 没有任何报错，也永远不会返回。所以导出前必须统一抓一次字节，转成真正的
 * data URL 再交给白板自己去合成。
 *
 * 单张读不出来就跳过它，不能让整次导出陪葬：网络或代理卡一下的时候，
 * 用户要的是「先给我一张图」，不是永远转圈。
 */
const withTimeout = <T,>(promise: Promise<T>, ms: number) =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error("image_read_timeout")), ms),
    ),
  ]);

export async function prepareFilesForExport(
  excalidrawApi: any,
): Promise<{ files: Record<string, unknown>; skipped: number }> {
  const rawFiles = excalidrawApi?.getFiles?.() ?? {};
  const files: Record<string, unknown> = {};
  let skipped = 0;

  await Promise.all(
    Object.entries(rawFiles).map(async ([id, file]) => {
      const typed = file as { dataURL?: unknown };
      const src = String(typed?.dataURL ?? "");
      if (!src || src.startsWith("data:")) {
        files[id] = file;
        return;
      }
      try {
        const response = await withTimeout(fetch(src), 8000);
        if (!response.ok) throw new Error(`asset_fetch_${response.status}`);
        const buf = await withTimeout(response.blob(), 8000);
        const dataURL = await withTimeout(
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("asset_convert_failed"));
            reader.readAsDataURL(buf);
          }),
          8000,
        );
        files[id] = { ...(file as object), dataURL };
      } catch (err) {
        console.warn("[export] 跳过读取失败的素材:", err);
        skipped += 1;
      }
    }),
  );

  return { files, skipped };
}