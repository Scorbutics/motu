"""The emoji an app's text has, as a font of their own: the whole one is 10 MB.
    python3 emoji.py <NotoColorEmoji.ttf> <app.wasm> <out.ttf> [<file or folder>…]      needs fonttools
Looks for them in the module (a Swift string is UTF-8 there) and in the files given (string tables, fixtures).
An emoji that comes from elsewhere, typed or downloaded, is not in it."""
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

source, module, out, *others = sys.argv[1:]
font = TTFont(source)
known = {c for c in font.getBestCmap() if c > 0x203B}
text = [Path(module).read_bytes()]
for each in map(Path, others):
    text += [f.read_bytes() for f in (each.rglob("*") if each.is_dir() else [each]) if f.is_file()]
found = set()
for data in text:
    for run in re.findall(rb"(?:[\xe2-\xef][\x80-\xbf]{2}|\xf0\x9f[\x80-\xbf]{2})+", data):
        found |= {ord(c) for c in run.decode("utf-8", "ignore")} & known
if not found:
    sys.exit(0)
options = subset.Options()
options.layout_features = ["*"]
options.drop_tables = []
cut = subset.Subsetter(options)
cut.populate(unicodes=found | {0x20, 0x200D, 0xFE0F})
cut.subset(font)
font.save(out)
print(f"stage: {len(found)} emoji, {Path(out).stat().st_size / 1e3:.0f} kB")
