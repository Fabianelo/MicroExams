"""Genera los iconos PNG de la PWA a partir del mismo dibujo que icons/icon.svg.

Uso: python3 tools/make-icons.py   (requiere Pillow)
"""

from pathlib import Path

from PIL import Image, ImageDraw

BLUE = (31, 95, 209, 255)
WHITE = (255, 255, 255, 255)
SCALE = 4  # se dibuja a mayor tamaño y se reduce para suavizar los bordes
OUT = Path(__file__).resolve().parent.parent / "icons"


def draw_icon(size: int, *, rounded: bool, check_scale: float = 1.0) -> Image.Image:
    big = size * SCALE
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if rounded:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=big * 112 // 512, fill=BLUE)
    else:
        draw.rectangle((0, 0, big, big), fill=BLUE)

    def point(x: float, y: float) -> tuple[float, float]:
        # Coordenadas del SVG (lienzo de 512), escaladas respecto al centro.
        return ((256 + (x - 256) * check_scale) * big / 512, (256 + (y - 256) * check_scale) * big / 512)

    points = [point(148, 264), point(224, 340), point(364, 176)]
    width = int(52 * check_scale * big / 512)
    draw.line(points, fill=WHITE, width=width, joint="curve")
    for x, y in points:
        r = width / 2
        draw.ellipse((x - r, y - r, x + r, y + r), fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    draw_icon(192, rounded=True).save(OUT / "icon-192.png")
    draw_icon(512, rounded=True).save(OUT / "icon-512.png")
    # Los iconos "maskable" y el de iOS ocupan todo el lienzo: el sistema los recorta.
    draw_icon(512, rounded=False, check_scale=0.8).save(OUT / "icon-maskable-512.png")
    draw_icon(180, rounded=False, check_scale=0.9).save(OUT / "apple-touch-icon.png")


if __name__ == "__main__":
    main()
