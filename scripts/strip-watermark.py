"""
抹掉历史图片右下角的 "Made with Loomic" 水印。

流程：
1. 只在右下角横条里找「比局部中值更亮」的细笔画 —— 半透明白字就是局部变亮。
2. 横向闭运算把字母串成一行，按「一行字的高度 + 一句话的宽度 + 贴右侧」筛出文字行框。
   画稿里正常的标题、底部文案高度对不上，因此不会被选中。
3. 只在「框外扩 PAD」范围内生成遮罩（不是整条边带），膨胀后再 cv2.inpaint(TELEA)。
4. 迭代到检测器自己不再命中为止 —— 用同一套检测当收敛判据，比肉眼看截图可靠。
"""

import json
import pathlib
import sys

import cv2
import numpy as np

SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "./in")
OUT = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "./out")
OUT.mkdir(exist_ok=True)

BAND_TOP = 0.86   # 只在这条横带里找（水印在最底部 3–6%）
BAND_LEFT = 0.50
THR = 2           # 比局部中值亮多少算「字」；半透明白字很淡，>4 会漏
PAD = 10          # 框外扩
DILATE = 15       # 抗锯齿边缘必须一起盖住，否则留残影
INPAINT_R = 10
MAX_ROUNDS = 4


def detect(im_bgr: np.ndarray):
    """返回 (遮罩, 框列表)；没命中就返回 (None, [])。"""
    h, w = im_bgr.shape[:2]
    gray = cv2.cvtColor(im_bgr, cv2.COLOR_BGR2GRAY)
    bg = cv2.medianBlur(gray, 21)
    diff = gray.astype(np.int16) - bg.astype(np.int16)

    y0, x0 = int(h * BAND_TOP), int(w * BAND_LEFT)
    bright = np.where(diff[y0:, x0:] > THR, 255, 0).astype(np.uint8)
    band_h, band_w = bright.shape

    kx = max(9, int(w * 0.014)) | 1
    closed = cv2.morphologyEx(bright, cv2.MORPH_CLOSE, np.ones((3, kx), np.uint8))
    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    boxes = []
    for c in contours:
        bx, by, bw, bh = cv2.boundingRect(c)
        if bh < band_h * 0.035 or bh > band_h * 0.50:
            continue
        if bw < band_w * 0.15:
            continue
        if bx < band_w * 0.15:
            continue
        # 角落水印一定贴着右边界收尾（右边距是固定的 ~4%）。
        # 不加这条会把画稿里居中的标题文字也当成水印抹掉（实测 3 张踩过）。
        if bx + bw < band_w * 0.72:
            continue
        boxes.append((bx, by, bw, bh))

    if not boxes:
        return None, []

    mask = np.zeros((h, w), np.uint8)
    for bx, by, bw, bh in boxes:
        gx0, gy0 = max(0, bx - PAD), max(0, by - PAD)
        gx1, gy1 = min(band_w, bx + bw + PAD), min(band_h, by + bh + PAD)
        target = mask[y0 + gy0 : y0 + gy1, x0 + gx0 : x0 + gx1]
        mask[y0 + gy0 : y0 + gy1, x0 + gx0 : x0 + gx1] = np.maximum(
            target, bright[gy0:gy1, gx0:gx1]
        )

    mask = cv2.dilate(mask, np.ones((DILATE, DILATE), np.uint8), iterations=1)
    return mask, boxes


def main() -> None:
    files = sorted(
        p for p in SRC.glob("*") if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    )
    report = []
    for f in files:
        im = cv2.imdecode(np.fromfile(str(f), dtype=np.uint8), cv2.IMREAD_COLOR)
        if im is None:
            print("读不了", f.name)
            continue

        fixed = im.copy()
        rounds = 0
        boxes_total = 0
        while rounds < MAX_ROUNDS:
            mask, boxes = detect(fixed)
            if mask is None:
                break
            fixed = cv2.inpaint(fixed, mask, INPAINT_R, cv2.INPAINT_TELEA)
            boxes_total += len(boxes)
            rounds += 1

        if rounds == 0:
            report.append({"file": f.name, "cleaned": False})
            continue

        # 编码本身会带回一点点痕迹（JPEG 量化噪点会被检测器当成淡字），
        # 所以「解码落盘字节 → 再检测 → 不干净就再补一轮」，以文件为准。
        ext = f.suffix.lower()
        use_ext = ".jpg" if ext in {".jpg", ".jpeg"} else ext
        encode_params = [cv2.IMWRITE_JPEG_QUALITY, 97] if use_ext == ".jpg" else []
        encoded = cv2.imencode(use_ext, fixed, encode_params)[1]
        for _ in range(3):
            decoded = cv2.imdecode(encoded, cv2.IMREAD_COLOR)
            residual, _ = detect(decoded)
            if residual is None:
                break
            fixed = cv2.inpaint(decoded, residual, INPAINT_R, cv2.INPAINT_TELEA)
            encoded = cv2.imencode(use_ext, fixed, encode_params)[1]
        encoded.tofile(str(OUT / f.name))
        residual, _ = detect(cv2.imdecode(encoded, cv2.IMREAD_COLOR))
        report.append(
            {
                "file": f.name,
                "cleaned": True,
                "rounds": rounds,
                "boxes": boxes_total,
                "stillDirty": residual is not None,
                "size": [im.shape[1], im.shape[0]],
            }
        )
        print(
            f"✓ {f.name[:50]} {rounds} 轮 / {boxes_total} 框"
            + ("  ⚠️ 仍有残留" if residual is not None else "")
        )

    json.dump(report, open(OUT.parent / "clean-report.json", "w"), ensure_ascii=False, indent=1)
    dirty = [r["file"] for r in report if r.get("stillDirty")]
    print(
        f"\n共 {len(report)} 张，处理 {sum(1 for r in report if r['cleaned'])} 张，残留 {len(dirty)} 张"
    )


if __name__ == "__main__":
    main()
