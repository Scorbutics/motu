#!/usr/bin/env bash
# libandroid and libOpenSLES (../ndk/android.inc, ../ndk/opensles.inc: WjASM runtime extensions) and JNI: ndktest.c, translated by WjASM, in the host's JVM, with
# stand-ins for Android's classes and for dev.motu.android.Ndk (ndk/). Every line must begin with "ok".
#   ndk.sh    WJASM: WjASM's checkout (default ~/dev/WjASM); SOWASM: sowasm's, which translates
#   (default WjASM's submodule, nativelib/sowasm); JDK: a JDK (default WjASM's host build)
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); WJASM=$(cd "${WJASM:-$HOME/dev/WjASM}" && pwd -P); N=$(cd "${SOWASM:-$WJASM/nativelib/sowasm}" && pwd -P); SB=${SOWASM_BUILD:-$N/build}
B=$WJASM/build/nativelib/c; T=$B/motu-ndk; mkdir -p "$T"
NDK=${NDK:-$HOME/Android/Sdk/ndk/28.2.13676358}/toolchains/llvm/prebuilt/linux-x86_64
JDK=${JDK:-$WJASM/build/host/images/jdk}
printf '#include "%s"\n' "$H/../ndk/android.inc" "$H/../ndk/opensles.inc" > "$T/extensions.h"
INC="-std=c++20 -I$JDK/include -I$JDK/include/linux -I$N/rt -I$SB/elfconv/backend/remill/include -Wno-deprecated-declarations"
(
  "$NDK/bin/clang" --target=aarch64-linux-android30 -O2 -w -shared -fPIC "$H/ndktest.c" -o "$T/libndktest.so" -landroid -llog -lOpenSLES
  W=$T "$N/lift.sh" "$T/libndktest.so" ndktest 0x7e5700000000 Java_nativelib_NdkTest_run > "$T/lift.log" 2>&1 || { tail -n 5 "$T/lift.log"; exit 1; }
  clang -O1 -fPIC -Wno-override-module -c "$T/ndktest.lib.bc" -o "$T/ndktest.o"
) & a=$!
clang++ $INC -DECV_EXTENSIONS="\"$T/extensions.h\"" -fPIC -O1 -c "$N/rt/ecv_rt.cpp" -o "$T/rt.o" & b=$!
clang++ $INC -fPIC -O1 -c "$H/ndk_host.cpp" -o "$T/host.o" && clang -I"$JDK/include" -I"$JDK/include/linux" -fPIC -O1 -c "$H/../../../android/ndk/audio.c" -o "$T/audio.o" & c=$!
"$JDK/bin/javac" -d "$T/classes" $(find "$H/ndk" -name '*.java') & d=$!
for p in $a $b $c $d; do wait "$p"; done
clang++ -shared -o "$T/libhost.so" "$T"/{ndktest,rt,host,audio}.o -lm -lpthread
timeout 60 "$JDK/bin/java" -Xcheck:jni -cp "$T/classes" nativelib.NdkTest "$T/libhost.so" > "$T/out.txt" 2> "$T/err.txt" || { cat "$T/out.txt"; tail -n 20 "$T/err.txt"; exit 1; }
grep -E "^(ok|FAIL)" "$T/out.txt"; grep -E 'ecv|FATAL|Exception' "$T/err.txt" || true
! grep -q '^FAIL' "$T/out.txt" && [[ $(grep -c '^ok' "$T/out.txt") == 35 ]]  # (-Xcheck:jni warns in between)
