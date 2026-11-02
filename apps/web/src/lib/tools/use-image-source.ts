"use client";

import { useMemo } from "react";

import { imageToCanvas } from "./canvas-utils";

/**
 * 把上传的图缓存成「固定尺寸的画布 + 一份原始像素」。
 *
 * 为什么必须缓存：滑杆每动一次就重新缩小 3000px 原图 + 重新 getImageData，
 * 实测一次要 500–1600ms。缩图和读像素跟阈值无关，只跟图片有关，不该跟着滑杆跑。
 */
export function useImageSource(img: HTMLImageElement, maxSide: number) {
  return useMemo(() => {
    const canvas = imageToCanvas(img, maxSide);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const raw = ctx
      ? ctx.getImageData(0, 0, canvas.width, canvas.height)
      : null;
    return { canvas, raw, width: canvas.width, height: canvas.height };
  }, [img, maxSide]);
}
