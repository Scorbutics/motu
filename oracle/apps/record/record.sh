#!/usr/bin/env bash
# One real app's main screens, recorded in the iOS Simulator: fetched at its pin, built by its own Xcode
# project, installed, and gone through by the AppShots test.
#
#   record.sh <owner/name> <simulator name or id> <out dir>
#
# Writes <out>/screens/<n>.png and .json, build.log, shots.log and record.json (what it was made with). The
# app's sources stay in a temporary folder: nothing of them goes to <out>, nor into motu.
# Exit: 0 recorded · 1 the app stopped or a step failed · 2 it could not be built or started.
set -euo pipefail
app="$1"; device="$2"; out="$(mkdir -p "$3/screens" && cd "$3" && pwd)"
here="$(cd "$(dirname "$0")" && pwd)"
work="${RUNNER_TEMP:-$(mktemp -d)}/app-record"; rm -rf "$work"; mkdir -p "$work"
get() { node -e 'const a = require(process.argv[1]).apps.find((a) => a.app === process.argv[2]); if (!a) process.exit(2); const v = a[process.argv[3]] ?? ""; console.log(typeof v === "string" ? v : JSON.stringify(v))' "$here/screens.json" "$app" "$1"; }
pin="$(get pin)"; project="$(get project)"; scheme="$(get scheme)"; bundle="$(get bundle)"; xcode="$(get xcode)"
target="$(get ios)"

# The pinned Xcode, or the newest of the major version an app needs (the iOS it runs on stays the pin).
if [ -n "$xcode" ]; then
  newest="$(ls -d /Applications/Xcode_"$xcode"*.app 2>/dev/null | grep -vi beta | sort -V | tail -1)"
  [ -n "$newest" ] || { echo "::error::no Xcode $xcode on this image"; exit 2; }
  export DEVELOPER_DIR="$newest/Contents/Developer"
fi
xcodebuild -version
# By its id: a name alone means the newest iOS this Xcode has, not the pin.
device="$(xcrun simctl list devices available -j | node -e 'const d = Object.values(JSON.parse(require("fs").readFileSync(0)).devices).flat().find((d) => d.name === process.argv[1] || d.udid === process.argv[1]); if (!d) process.exit(2); console.log(d.udid)' "$device")"

# In a folder of its own name: a project may name its own package by it.
src="$work/clone/${app#*/}"; rm -rf "$work/clone"; mkdir -p "$work/clone"; own="$(get local)"
if [ -n "$own" ]; then
  # motu's own, beside this script: no pin.
  cp -R "$here/$own" "$src"; (cd "$src" && xcodegen generate --quiet)
else
  git init -q "$src"
  git -C "$src" fetch -q --depth 1 "https://github.com/$app.git" "$pin"
  git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
  # The packages it keeps in repositories of their own, each at the commit the app names.
  [ ! -f "$src/.gitmodules" ] || git -C "$src" submodule update -q --init --recursive --depth 1
fi

# An app's reports to its author: ours are not theirs to receive. Its symbols are not uploaded either.
# (`silent` names the hosts of those that are no address in the sources.)
hosts="$(grep -rhoE 'https://[0-9a-f]+@[A-Za-z0-9.-]+' "$src" --include='*.swift' --include='*.plist' | sed 's/.*@//' | sort -u || true)"
hosts="$hosts $(get silent | tr -d '[]"' | tr ',' ' ')"
for h in $hosts; do echo "127.0.0.1 $h" | sudo tee -a /etc/hosts > /dev/null; echo "blocked: $h"; done
find "$src" -name 'upload-dsyms*' -type f -exec sh -c 'printf "exit 0\n" > "$1"' _ {} \;
# Before Swift 5.7 a collection could leave `replaceSubrange` out (the Charts pod); the same is done on Linux
# (Outrigger's apps/sources.mjs, moduleSources). It is never called.
{ grep -rlE '^extension +[A-Za-z]+ *: *RangeReplaceableCollection' "$src" --include='*.swift' || true; } | while read -r f; do
  grep -q 'func replaceSubrange' "$f" || perl -pi -e 's/^(extension\s+\w+\s*:\s*RangeReplaceableCollection\s*\{)/$1 public func replaceSubrange<E: Collection>(_ range: Swift.Range<Index>, with elements: E) where E.Element == Element { fatalError() }/' "$f"
done

# What the app names of an SDK newer than the image's, declared with nothing behind it (screens.json,
# `declares`): it is only named behind `#available` for an iOS the pin is not.
node -e 'const d = require(process.argv[1]).apps.find((a) => a.app === process.argv[2]).declares ?? {}; for (const [f, lines] of Object.entries(d)) require("fs").appendFileSync(process.argv[3] + "/" + f, "\n" + lines.join("\n") + "\n")' "$here/screens.json" "$app" "$src"
# What the image's compiler gives up on, said with its type (`respells`: file, what, how): the same arithmetic.
node -e 'const fs = require("fs"); for (const [f, a, b] of require(process.argv[1]).apps.find((a) => a.app === process.argv[2]).respells ?? []) { const p = process.argv[3] + "/" + f, t = fs.readFileSync(p, "utf8"); if (!t.includes(a)) throw new Error(f + ": no " + a); fs.chmodSync(p, 0o644); fs.writeFileSync(p, t.replaceAll(a, b)); }' "$here/screens.json" "$app" "$src"

# A file the app keeps out of its repository, as its own example of it (`copies`: file, from what).
node -e 'const fs = require("fs"), d = require(process.argv[1]).apps.find((a) => a.app === process.argv[2]).copies ?? {}; for (const [to, from] of Object.entries(d)) fs.copyFileSync(process.argv[3] + "/" + from, process.argv[3] + "/" + to)' "$here/screens.json" "$app" "$src"

# One it asks everyone to write for themselves (`writes`: file, text): an analytics id, left empty.
node -e 'const fs = require("fs"), d = require(process.argv[1]).apps.find((a) => a.app === process.argv[2]).writes ?? {}; for (const [f, text] of Object.entries(d)) { const to = process.argv[3] + "/" + f; fs.mkdirSync(require("path").dirname(to), { recursive: true }); fs.writeFileSync(to, text + "\n"); }' "$here/screens.json" "$app" "$src"

# An app that keeps its project as xcodegen's description, or its pods as their list, only.
gen="$(get xcodegen)"; [ -z "$gen" ] || (cd "$src/$gen" && xcodegen generate --quiet)
# (`pods`: they are kept, and not all of them: fetched again.)
[ -z "$(get pods)" ] || rm -rf "$src/Pods"
# (Pods are reached through a workspace: a list beside a project that is built alone is a leftover.)
podded="$(dirname "$src/$project")"
if [ -f "$podded/Podfile" ] && [ ! -d "$podded/Pods" ] && [[ "$project" == *.xcworkspace ]]; then
  (cd "$podded" && LANG=en_US.UTF-8 pod install > "$out/pods.log" 2>&1) || { echo "::error::$app: its pods"; tail -20 "$out/pods.log"; exit 2; }
fi

case "$project" in *.xcworkspace) kind=-workspace ;; *) kind=-project ;; esac
# Older pods ask for an iOS this Xcode no longer builds for: raised to 15, or to the app's own
# (`ios`), for all. The SDK follows the destination: an app may hold a watch's. Signed to run locally. A
# runner is slow: the compiler is given longer for one expression. (`settings`: what else an app's targets need now.)
settings=(); while IFS= read -r one; do [ -z "$one" ] || settings+=("$one"); done < <(node -e 'for (const s of require(process.argv[1]).apps.find((a) => a.app === process.argv[2]).settings ?? []) console.log(s)' "$here/screens.json" "$app")
if ! xcodebuild "$kind" "$src/$project" -scheme "$scheme" -configuration Debug \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" -skipPackagePluginValidation -skipMacroValidation \
  IPHONEOS_DEPLOYMENT_TARGET="${target:-15.0}" CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER= \
  OTHER_SWIFT_FLAGS='$(inherited) -Xfrontend -solver-expression-time-threshold=1200' ${settings[@]+"${settings[@]}"} \
  build > "$out/build.log" 2>&1; then
  echo "::error::$app does not build"; grep -E 'error:' "$out/build.log" | sort -u | head -20; tail -5 "$out/build.log"; exit 2
fi
product="$(for a in "$work"/dd/Build/Products/Debug-iphonesimulator/*.app; do
  [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$a/Info.plist")" = "$bundle" ] && echo "$a"; done | head -1)"
[ -n "$product" ] || { echo "::error::no app $bundle was built"; ls "$work/dd/Build/Products/Debug-iphonesimulator"; exit 2; }

xcrun simctl bootstatus "$device" -b > /dev/null
xcrun simctl ui "$device" appearance light
xcrun simctl install "$device" "$product"
# What a person would refuse, refused beforehand (`denies`), as on Linux: no question of the system over the app.
for service in $(get denies | tr -d '[]"' | tr ',' ' '); do xcrun simctl privacy "$device" revoke "$service" "$bundle"; done

(cd "$here" && xcodegen generate --quiet --project "$work")
cp -R "$here/Host" "$here/Shots" "$work/"
export TEST_RUNNER_MOTU_BUNDLE="$bundle" TEST_RUNNER_MOTU_OUT="$out/screens" TEST_RUNNER_MOTU_SCREENS="$(get screens)"
status=0
xcodebuild test -project "$work/AppShots.xcodeproj" -scheme AppShots -destination "platform=iOS Simulator,id=$device" \
  -derivedDataPath "$work/shots-dd" -resultBundlePath "$work/shots.xcresult" > "$out/shots.log" 2>&1 || status=1
grep -E 'MOTU_SHOT|error:' "$out/shots.log" | sort -u || true
# The disk refused: the same files, from the test's attachments.
if ! ls "$out"/screens/*.png > /dev/null 2>&1; then
  xcrun xcresulttool export attachments --path "$work/shots.xcresult" --output-path "$out/attachments" || true
fi
node -e 'console.log(JSON.stringify({ app: process.argv[1], pin: process.argv[2], xcode: process.argv[3], runtime: process.env.MOTU_IOS_RUNTIME, deviceType: process.env.MOTU_IOS_DEVICE_TYPE, imageVersion: process.env.ImageVersion }, null, 2))' \
  "$app" "$pin" "$(xcodebuild -version | tr '\n' ' ')" > "$out/record.json"
ls "$out"/screens "$out"/attachments 2>/dev/null || true
if [ -z "$(find "$out" -name '*.png')" ]; then echo "::error::nothing was recorded"; tail -40 "$out/shots.log"; exit 2; fi
exit $status
