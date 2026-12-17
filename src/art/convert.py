"""Convert only the listed local DDS textures, including BC7, to web assets."""
import sys
from pathlib import Path
from PIL import Image

folder = Path(sys.argv[1])
for name in sys.argv[2:]:
    try:
        with Image.open(folder / (name + ".dds")) as image:
            image.convert("RGBA").save(folder / (name + ".png"))
    except (OSError, ValueError, NotImplementedError):
        print("Unavailable texture:", name)
