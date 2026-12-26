from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src-tauri" / "installer-assets"

# Keep the uploaded logo file unchanged. The following outputs are only
# technical format/size copies required by NSIS and Windows icon packaging.
logo = Image.open(ASSETS / "official-logo.webp").convert("RGB")
background = Image.open(ASSETS / "installer-background.webp").convert("RGB")
ASSETS.mkdir(parents=True, exist_ok=True)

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
