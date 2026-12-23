#!/usr/bin/env bash
# Compile a Kotlin Multiplatform app's shared module for motu's iOS renderer on Linux, and write the Swift
# module its SwiftUI code imports (README.md). From the app's own sources, by the app's own Gradle build.
#
#   build.sh --project <the Gradle root> --module :shared --out <dir> [--linux-lib napier:2.7.1]…
#            [--default-arguments] [--test] [--wasm]
#
#   --linux-lib   a dependency its author does not publish for Linux: compiled here from its published sources
#                 (linux-libs/<name>)
#   --test        also run the module's own common and iOS tests, as the Linux binary runs them
#
#   --wasm        for the browser: a WebAssembly module a page loads beside the app's (runtime-wasm/), in
#                 <out>/kotlin, with SQLite for the app's to hold (CMotuSqlite/). WASM_OPT: binaryen's wasm-opt, when it is not on the PATH
#
# Leaves in <out>: <framework>/ (the Swift sources), CMotuKmp/ (the C interface), lib/libmotu_kmp.so,
# skipped.txt (what has no Swift counterpart yet, and why).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
project='' module=':shared' out='' defaults='' test='' wasm='' libs=()
while [ $# -gt 0 ]; do
  case "$1" in
    --project) project="$(cd "$2" && pwd)"; shift 2 ;;
    --module) module="$2"; shift 2 ;;
    --out) mkdir -p "$2"; out="$(cd "$2" && pwd)"; shift 2 ;;
    --linux-lib) libs+=("$2"); shift 2 ;;
    --default-arguments) defaults=1; shift ;;
    --test) test=1; shift ;;
    --wasm) wasm=1; shift ;;
    *) echo "build.sh: $1?" >&2; exit 2 ;;
  esac
done
[ -n "$project" ] && [ -n "$out" ] || { echo 'build.sh: --project and --out are needed' >&2; exit 2; }
say() { echo "motu-kmp: $*" >&2; }
built="$out/.build"
mkdir -p "$built/libraries" "$built/system-libraries"
if [ -z "$wasm" ]; then
# What iOS links from the system: the machine's own (libsqlite3-dev), reached alone, not its whole /usr/lib.
# MOTU_SQLITE: another libsqlite3.so.
sqlite="$(ls /usr/lib/*/libsqlite3.so /usr/lib64/libsqlite3.so /usr/lib/libsqlite3.so 2>/dev/null | head -1 || true)"
sqlite="${MOTU_SQLITE:-$sqlite}"
[ -n "$sqlite" ] || { echo 'motu-kmp: SQLite is not installed (libsqlite3-dev)' >&2; exit 2; }
ln -sf "$sqlite" "$built/system-libraries/libsqlite3.so"
fi

# The processor, compiled once per version of KSP: the app's (gradle/libs.versions.toml), or MOTU_KSP.
ksp="${MOTU_KSP:-$(sed -n 's/^ksp *= *"\([^"]*\)".*/\1/p' "$project/gradle/libs.versions.toml" 2>/dev/null | head -1)}"
[ -n "$ksp" ] || { echo "motu-kmp: no ksp version in $project/gradle/libs.versions.toml: say it (MOTU_KSP)" >&2; exit 2; }
stamp="$ksp $(find "$here/processor/src" "$here/processor/build.gradle.kts" -type f -exec sha1sum {} + | sort | sha1sum)"
if [ "$(cat "$built/processor.stamp" 2>/dev/null)" != "$stamp" ]; then
  say "the processor (KSP $ksp)"
  "$project/gradlew" -q -p "$here/processor" --project-cache-dir "$built/processor/.gradle" "-Pmotu.ksp=$ksp" "-Pmotu.build=$built/processor" jar >&2
  cp "$built/processor/libs/motu-kmp-processor.jar" "$built/"
  echo "$stamp" > "$built/processor.stamp"
fi

# The dependencies with no Linux build, from their own published sources.
kotlin="$(sed -n 's/^kotlin *= *"\([^"]*\)".*/\1/p' "$project/gradle/libs.versions.toml" | head -1)"
exclude=''
for lib in "${libs[@]}"; do
  name="${lib%%:*}" version="${lib#*:}"
  # shellcheck disable=SC1090
  source "$here/linux-libs/$name/library.sh"
  exclude="$exclude${exclude:+,}$group:$artifact"
  klib="$built/libraries/$name.klib"
  stamp="$version $kotlin $(find "$here/linux-libs/$name" -type f -exec sha1sum {} + | sort | sha1sum)"
  [ -f "$klib" ] && [ "$(cat "$klib.stamp" 2>/dev/null)" = "$stamp" ] && continue
  say "$name $version for Linux, from its own sources"
  konanc="${KONAN_DATA_DIR:-$HOME/.konan}/kotlin-native-prebuilt-linux-x86_64-$kotlin/bin/kotlinc-native"
  [ -x "$konanc" ] || "$project/gradlew" -q -p "$project" "$module:downloadKotlinNativeDistribution" >&2
  src="$built/$name-$version"
  rm -rf "$src"; mkdir -p "$src"
  curl -fsSL --retry 5 --retry-delay 5 -o "$src.jar" "https://repo.maven.apache.org/maven2/${group//.//}/$artifact/$version/$artifact-$version-sources.jar"
  want="sha256_${version//./_}"
  echo "${!want:?"no checksum of $name $version in linux-libs/$name/library.sh"}  $src.jar" | sha256sum -c --quiet >&2
  unzip -q "$src.jar" -d "$src"
  mapfile -t shared < <(find "$src/$common" -name '*.kt')
  "$konanc" -p library -target linux_x64 -module-name "$group:$artifact" -o "${klib%.klib}" -nowarn -Xexpect-actual-classes \
    -Xmulti-platform "-Xcommon-sources=$(IFS=,; echo "${shared[*]}")" "${shared[@]}" $(find "$here/linux-libs/$name/linux" -name '*.kt') >&2
  echo "$stamp" > "$klib.stamp"
done

say "$module of $(basename "$project"): its commonMain and iosMain for $([ -n "$wasm" ] && echo a browser || echo Linux), and its Swift module"
target=linuxX64 tasks=("$module:linkDebugSharedLinuxX64")
[ -z "$wasm" ] || target=wasmJs tasks=("$module:compileProductionExecutableKotlinWasmJs")
[ -z "$test" ] || tasks+=("$module:linuxX64Test")
(cd "$project" && ./gradlew "${tasks[@]}" --console=plain -q "-Pmotu.kmp=$built" "-Pmotu.kmp.libraries=$exclude" ${defaults:+-Pmotu.kmp.defaultArguments} ${wasm:+-Pmotu.kmp.wasm}) > "$built/gradle.log" 2>&1 || {
  grep -v '^w: ' "$built/gradle.log" | tail -60 >&2
  say "the build failed: $built/gradle.log"
  exit 1
}

dir="$project/$(echo "${module#:}" | tr : /)/build"
generated="$dir/generated/ksp/$target/${target}Main/resources"
name="$(basename "$(ls "$generated"/*.skipped.txt)" .skipped.txt)"
# Written only when it differs: SwiftPM compiles again what is newer.
put() { cmp -s "$1" "$2" || { mkdir -p "$(dirname "$2")"; cp "$1" "$2"; }; }
put "$generated/$name.swift" "$out/$name/$name.swift"
put "$here/runtime/KotlinRuntime.swift" "$out/$name/KotlinRuntime.swift"
put "$generated/motu_kmp.h" "$out/CMotuKmp/motu_kmp.h"
put "$here/runtime/motu_kmp_runtime.h" "$out/CMotuKmp/motu_kmp_runtime.h"
printf 'module CMotuKmp {\n    header "motu_kmp.h"\n%s    export *\n}\n' "$([ -n "$wasm" ] || printf '    link "motu_kmp"\n ')" > "$built/module.modulemap"
put "$built/module.modulemap" "$out/CMotuKmp/module.modulemap"
if [ -n "$wasm" ]; then
  # SQLite, as published, for the app's module to hold: the amalgamation, checked.
  version=3550000 sum=c3408626159420e3096ff78825648787eb92e3e1250ecbae1ea096cfeb1fd782
  if [ ! -f "$built/sqlite-$version/sqlite3.c" ]; then
    say "SQLite $version"
    curl -fsSL --retry 3 -o "$built/sqlite.zip" "https://sqlite.org/2026/sqlite-amalgamation-$version.zip"
    echo "$sum  $built/sqlite.zip" | sha256sum -c --quiet >&2
    mkdir -p "$built/sqlite-$version"
    unzip -qp "$built/sqlite.zip" "sqlite-amalgamation-$version/sqlite3.c" > "$built/sqlite-$version/sqlite3.c"
  fi
  put "$built/sqlite-$version/sqlite3.c" "$out/CMotuSqlite/sqlite3.c"
  put "$here/runtime-wasm/sqlite/motu_sqlite.c" "$out/CMotuSqlite/motu_sqlite.c"
  put "$here/runtime-wasm/sqlite/include/motu_sqlite.h" "$out/CMotuSqlite/include/motu_sqlite.h"
  node "$here/wasm-module.mjs" "$dir/compileSync/wasmJs/main/productionExecutable/kotlin" "$out/kotlin" >&2
else put "$dir/bin/linuxX64/debugShared/libmotu_kmp.so" "$out/lib/libmotu_kmp.so"; fi
put "$generated/$name.skipped.txt" "$out/skipped.txt"
say "$name: $(grep -c 'class ' "$out/$name/$name.swift") Swift classes in $out; $(wc -l < "$out/skipped.txt") declarations with no Swift counterpart yet (skipped.txt)"
