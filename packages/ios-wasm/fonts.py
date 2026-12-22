"""Fixed-weight faces of a variable font, for the painter: Skia in a browser (CanvasKit) sets no axis.
    python3 fonts.py <InterVariable.ttf> <out-dir>      needs fonttools
Writes Inter-<weight>.ttf (300 to 900), each at the variable font's default optical size, as the engine
measures (it sets the weight only), cut to Latin and the signs apps use."""
import sys
from concurrent.futures import ProcessPoolExecutor

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

source, out = sys.argv[1:]
ranges = [(0x20, 0x24F), (0x2B0, 0x36F), (0x1E00, 0x1EFF), (0x2000, 0x206F), (0x2070, 0x209F), (0x20A0, 0x20CF),
          (0x2100, 0x214F), (0x2190, 0x21FF), (0x2200, 0x22FF), (0x2300, 0x23FF), (0x25A0, 0x25FF), (0x2600, 0x27BF)]

def face(weight):
    font = TTFont(source)
    default = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
    font = instancer.instantiateVariableFont(font, {**default, "wght": weight})
    options = subset.Options()
    options.layout_features = ["*"]
    options.hinting = False
    cut = subset.Subsetter(options)
    cut.populate(unicodes=[u for a, b in ranges for u in range(a, b + 1)])
    cut.subset(font)
    font.save(f"{out}/Inter-{weight}.ttf")


if __name__ == "__main__":
    with ProcessPoolExecutor(4) as pool:
        list(pool.map(face, range(300, 1000, 100)))
