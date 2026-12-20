#!/usr/bin/env python3
"""The import names ndk/android.inc answers, one a line, for WjASM's translate.py --imports.
    imports.py > android.imports"""
import os
import re

src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "android.inc")).read()
names = set(re.findall(r'\bLIBC[EPR]?\("([^"]+)"', src))
names |= set(re.findall(r'\b(?:NDK|NOT_HERE)\((\w+)\);', src))
for f in re.findall(r'\bCFG\((\w+)\);', src):
    names |= {"AConfiguration_get" + f, "AConfiguration_set" + f}
print("\n".join(sorted(names)))
