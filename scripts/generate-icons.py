"""生成 PWA 图标：蓝色渐变方块 + 白色对话气泡。

改了配色或形状后重新运行即可（需要 Pillow）：

    python scripts/generate-icons.py

产物写入 public/icons/，构建时由 CopyRspackPlugin 原样复制到 dist/。
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / 'public' / 'icons'

# 与界面主色一致的 DeepSeek 蓝
TOP_COLOR = (77, 107, 254)  # #4D6BFE
BOTTOM_COLOR = (43, 66, 214)  # #2B42D6
DOT_COLOR = (58, 87, 240)  # #3A57F0

# 先按 4 倍尺寸绘制再缩小，得到平滑边缘
SUPERSAMPLE = 4


def gradient(size: int) -> Image.Image:
    """自上而下的线性渐变背景。"""
    image = Image.new('RGB', (size, size))
    draw = ImageDraw.Draw(image)
    for y in range(size):
        ratio = y / max(size - 1, 1)
        color = tuple(
            round(TOP_COLOR[i] + (BOTTOM_COLOR[i] - TOP_COLOR[i]) * ratio) for i in range(3)
        )
        draw.line([(0, y), (size, y)], fill=color)
    return image


def rounded_alpha(size: int, radius_ratio: float = 0.215) -> Image.Image:
    """圆角方形蒙版；maskable / apple-touch 图标则用全尺寸不透明。"""
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=radius_ratio * size, fill=255
    )
    return mask


def bubble_box(size: int, scale: float) -> tuple[float, float, float, float]:
    """气泡的矩形范围，整体略偏上，给尾巴留出空间。"""
    width = 0.60 * size * scale
    height = 0.46 * size * scale
    left = (size - width) / 2
    top = (size - height) / 2 - 0.035 * size * scale
    return left, top, width, height


def bubble_mask(size: int, scale: float) -> Image.Image:
    """圆角矩形气泡 + 左下角尾巴。"""
    mask = Image.new('L', (size, size), 0)
    draw = ImageDraw.Draw(mask)
    left, top, width, height = bubble_box(size, scale)
    radius = 0.16 * size * scale
    draw.rounded_rectangle(
        [left, top, left + width, top + height], radius=radius, fill=255
    )
    draw.polygon(
        [
            (left + 0.22 * width, top + height - 0.02 * size),
            (left + 0.46 * width, top + height - 0.02 * size),
            (left + 0.28 * width, top + height + 0.105 * size * scale),
        ],
        fill=255,
    )
    return mask


def dots_mask(size: int, scale: float) -> Image.Image:
    """气泡内三个圆点，象征正在输入的对话。"""
    mask = Image.new('L', (size, size), 0)
    draw = ImageDraw.Draw(mask)
    left, top, width, height = bubble_box(size, scale)
    center_x = left + width / 2
    center_y = top + height * 0.47
    radius = 0.042 * size * scale
    gap = 0.135 * size * scale
    for offset in (-gap, 0, gap):
        draw.ellipse(
            [
                center_x + offset - radius,
                center_y - radius,
                center_x + offset + radius,
                center_y + radius,
            ],
            fill=255,
        )
    return mask


def render(size: int, rounded: bool = True, scale: float = 1.0) -> Image.Image:
    work = size * SUPERSAMPLE
    image = Image.new('RGBA', (work, work), (0, 0, 0, 0))
    alpha = rounded_alpha(work) if rounded else Image.new('L', (work, work), 255)
    image.paste(gradient(work), (0, 0), alpha)

    white = Image.new('RGBA', (work, work), (255, 255, 255, 255))
    image = Image.composite(white, image, bubble_mask(work, scale))

    dot_layer = Image.new('RGBA', (work, work), DOT_COLOR + (255,))
    image = Image.composite(dot_layer, image, dots_mask(work, scale))

    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # 普通图标：圆角带透明边，桌面/任务栏显示为一块圆角应用图标
    render(512).save(OUT_DIR / 'icon-512.png')
    render(192).save(OUT_DIR / 'icon-192.png')
    # maskable：满幅背景，内容缩进安全区，Android 裁剪成任意形状都不会切到图案
    render(512, rounded=False, scale=0.78).save(OUT_DIR / 'icon-maskable-512.png')
    # iOS 主屏图标：系统自己会加圆角，所以给不透明满幅图
    render(180, rounded=False).save(OUT_DIR / 'apple-touch-icon.png')
    # 浏览器标签页图标
    favicon = render(64)
    favicon.save(OUT_DIR / 'favicon-64.png')
    favicon.save(OUT_DIR / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
    print(f'icons written to {OUT_DIR}')


if __name__ == '__main__':
    main()
