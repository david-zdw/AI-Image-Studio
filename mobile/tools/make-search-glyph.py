"""Draw the app's magnifying-glass glyph on the same 72px transparent icon grid."""
from pathlib import Path
from PIL import Image, ImageDraw


def main():
    scale = 4
    im = Image.new('RGBA', (72 * scale, 72 * scale))
    d = ImageDraw.Draw(im)
    ink = (255, 255, 255, 255)
    d.line(tuple(v * scale for v in (44, 44, 61, 61)), fill=ink, width=6 * scale)
    d.ellipse(tuple(v * scale for v in (58, 58, 64, 64)), fill=ink)
    d.ellipse(tuple(v * scale for v in (8, 8, 51, 51)), outline=ink, width=6 * scale)
    out = Path(__file__).resolve().parents[1] / 'src/ui/art/search.png'
    im.resize((72, 72), Image.Resampling.LANCZOS).save(out, optimize=True)


if __name__ == '__main__':
    main()
