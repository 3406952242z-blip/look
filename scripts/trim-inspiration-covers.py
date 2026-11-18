"""把灵感卡封面裁掉多余白边，再补回 4:3 边距。

为什么需要这一步：24 条灵感提示词本身都在要求「大面积留白」——
电影海报要留白 60%，字标要极简。按提示词原样生成的图，作为 200px 缩略图
就是一张白纸，网格里看起来像占位块。原图保留，缩略图只裁掉空边。

裁切后再用原图背景色补成 4:3（不从别处取色，这样白边不会变成灰边）。
"""

from __future__ import annotations

import pathlib

from PIL import Image, ImageChops

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "apps" / "web" / "public" / "inspiration"
ORIG = ROOT / ".scratch" / "covers-inspiration"

# 目标 4:3，与技能卡封面同比例
TARGET_W, TARGET_H = 960, 720
# 裁切后保留的边距比例（主体贴边会显得憋）
PAD = 0.08


def bbox_of_content(im: Image.Image) -> tuple[int, int, int, int] | None:
    """找出非背景区域。背景按四角采样的众数色近似。"""
    rgb = im.convert("RGB")
    w, h = rgb.size
    corners = [
        rgb.getpixel((0, 0)),
        rgb.getpixel((w - 1, 0)),
        rgb.getpixel((0, h - 1)),
        rgb.getpixel((w - 1, h - 1)),
    ]
    bg = max(set(corners), key=corners.count)
    bg_img = Image.new("RGB", rgb.size, bg)
    diff = ImageChops.difference(rgb, bg_img)
    # 容差：极浅的纸纹/噪点不算内容
    gray = diff.convert("L").point(lambda v: 255 if v > 12 else 0)
    return gray.getbbox()


def main() -> None:
    files = sorted(SRC.glob("*.webp"))
    print(f"处理 {len(files)} 张")
    for path in files:
        im = Image.open(path).convert("RGB")
        box = bbox_of_content(im)
        if box is None:
            print(f"  跳过 {path.name}（整张纯色）")
            continue
        cropped = im.crop(box)
        cw, ch = cropped.size

        # 先按 4:3 的目标框缩放，主体最大占 92%
        inner_w = int(TARGET_W * (1 - PAD * 2))
        inner_h = int(TARGET_H * (1 - PAD * 2))
        scale = min(inner_w / cw, inner_h / ch)
        new_w, new_h = max(1, int(cw * scale)), max(1, int(ch * scale))
        resized = cropped.resize((new_w, new_h), Image.LANCZOS)

        # 背景色沿用四角众数，避免白边和白纸不是同一个白
        canvas = Image.new("RGB", (TARGET_W, TARGET_H), im.getpixel((0, 0)))
        canvas.paste(resized, ((TARGET_W - new_w) // 2, (TARGET_H - new_h) // 2))
        canvas.save(path, "WEBP", quality=84, method=6)
        print(f"  {path.name} {cw}x{ch} → 内容 {new_w}x{new_h}")


if __name__ == "__main__":
    main()