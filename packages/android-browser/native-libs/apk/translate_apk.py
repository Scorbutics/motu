#!/usr/bin/env python3
"""An APK's arm64 libraries translated for WjASM's java.wasm: lib/arm64-v8a/*.so taken out of the APK, then WjASM's generic
sowasm's translate.py on them, which also accepts the imports that ndk/android.inc answers.

    translate_apk.py APP.apk OUT [translate.py's options...]     SOWASM: sowasm's checkout
    (default WjASM's submodule, $WJASM/nativelib/sowasm; WJASM default ~/dev/WjASM)

OUT/lib then holds each library and its module (lib<name>.so.wasm): the folder to have on java.library.path, in a java.wasm
linked with the extension (nativelib/jvm/link.sh, EXTENSIONS=ndk/android.inc).
"""
import os
import re
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
WJASM = os.environ.get("WJASM", os.path.expanduser("~/dev/WjASM"))
SOWASM = os.environ.get("SOWASM", os.path.join(WJASM, "nativelib/sowasm"))


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    apk, out, more = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), sys.argv[3:]
    libs = os.path.join(out, "apk-lib")
    os.makedirs(libs, exist_ok=True)
    for old in os.listdir(libs):
        os.remove(os.path.join(libs, old))
    with zipfile.ZipFile(apk) as z:
        names = [n for n in z.namelist() if re.fullmatch(r"lib/arm64-v8a/[^/]+\.so", n)]
        for n in names:
            with open(os.path.join(libs, os.path.basename(n)), "wb") as f:
                f.write(z.read(n))
    if not names:
        sys.exit("%s: no lib/arm64-v8a/*.so" % apk)
    imports = os.path.join(out, "android.imports")
    with open(imports, "w") as f:
        f.write(subprocess.run([sys.executable, os.path.join(HERE, "../ndk/imports.py")], check=True,
                               capture_output=True, text=True).stdout)
    sys.exit(subprocess.run([sys.executable, os.path.join(SOWASM, "translate.py"), out, libs,
                             "--imports", imports] + more).returncode)


if __name__ == "__main__":
    main()
