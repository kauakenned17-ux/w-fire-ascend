from io import BytesIO
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src-tauri" / "installer-assets"

# Keep the uploaded logo file unchanged. The source is a WebP container with
# one byte beyond its RIFF-declared length; Pillow's WebP decoder rejects that
# trailing byte. Decode a bounded in-memory view without rewriting the source.
def open_riff_image(path):
    raw = path.read_bytes()
    if len(raw) >= 12 and raw[:4] == b"RIFF":
        declared_length = int.from_bytes(raw[4:8], "little") + 8
        if 12 <= declared_length <= len(raw):
            raw = raw[:declared_length]
    return Image.open(BytesIO(raw)).convert("RGB")

logo = open_riff_image(ASSETS / "official-logo.webp")
background = open_riff_image(ASSETS / "installer-background.webp")

background.save(ASSETS / "installer-background.bmp", format="BMP")

def resize_without_distortion(source, width):
    height = round(width * source.height / source.width)
    return source.resize((width, height), Image.Resampling.LANCZOS)

resize_without_distortion(logo, 160).save(
    ASSETS / "official-logo-main.bmp", format="BMP"
)
resize_without_distortion(logo, 64).save(
    ASSETS / "official-logo-small.bmp", format="BMP"
)

# Windows icon canvases must be square. Place the unchanged logo image,
# proportionally scaled, over the same dark navy background.
canvas = Image.new("RGB", (1024, 1024), (6, 11, 23))
icon_logo = logo.copy()
icon_logo.thumbnail((920, 920), Image.Resampling.LANCZOS)
canvas.paste(icon_logo, ((1024 - icon_logo.width) // 2,
                         (1024 - icon_logo.height) // 2))
canvas.save(ROOT / "src-tauri" / "app-icon.png", format="PNG", optimize=True)
