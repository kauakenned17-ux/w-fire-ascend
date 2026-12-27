import subprocess
from io import BytesIO
from pathlib import Path

import imageio_ffmpeg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src-tauri" / "installer-assets"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def open_brand_image(path):
    raw = path.read_bytes()
    # The supplied official logo has a RIFF length one byte shorter than its
    # file length. Trim only the decoder input; never rewrite the source asset.
    if len(raw) >= 12 and raw[:4] == b"RIFF":
        declared_length = int.from_bytes(raw[4:8], "little") + 8
        if 12 <= declared_length <= len(raw):
            raw = raw[:declared_length]

    decoded = subprocess.run(
        [FFMPEG, "-v", "error", "-i", "pipe:0", "-frames:v", "1",
         "-f", "image2pipe", "-vcodec", "png", "pipe:1"],
        input=raw,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if decoded.returncode != 0 or not decoded.stdout:
        raise RuntimeError(
            f"Could not decode installer image {path.name}: "
            + decoded.stderr.decode("utf-8", errors="replace")
        )
    return Image.open(BytesIO(decoded.stdout)).convert("RGB")


logo = open_brand_image(ASSETS / "official-logo.webp")
background = open_brand_image(ASSETS / "installer-background.webp")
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

# Windows icon canvases must be square. Keep the logo's proportions and colors.
canvas = Image.new("RGB", (1024, 1024), (6, 11, 23))
icon_logo = logo.copy()
icon_logo.thumbnail((920, 920), Image.Resampling.LANCZOS)
canvas.paste(icon_logo, ((1024 - icon_logo.width) // 2,
                         (1024 - icon_logo.height) // 2))
canvas.save(ROOT / "src-tauri" / "app-icon.png", format="PNG", optimize=True)
