/** PDF 导出用到的画布接口与返回结构，抽出来方便单测替身。 */
export type CanvasApiLike = {
  getSceneElements?: () => unknown[];
  getFiles?: () => Record<string, unknown>;
  getAppState?: () => {
    selectedElementIds?: Record<string, boolean>;
    viewBackgroundColor?: string;
  };
};

export type PdfExportResult = {
  bytes: number;
  pages: number;
  fileName: string;
  /** 渲染失败被跳过的元素数 */
  skipped: number;
};
