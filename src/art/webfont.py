"""Store the complete client font in a WOFF2 container without subsetting."""
import sys
from fontTools.ttLib import TTFont

with TTFont(sys.argv[1], recalcTimestamp=False) as font:
    font.flavor = "woff2"
    font.save(sys.argv[2])
