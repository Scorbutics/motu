#!/usr/bin/env bash
# interfaces.sh <framework…>: each one's public interface as the pinned SDK gives it, into $RUNNER_TEMP/sdk-frameworks
# (an artifact, never committed: swift/linux-renderer/stubs/generate.mjs reads it). Run on a macOS runner.
set -euo pipefail
sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
target="arm64-apple-ios$(xcrun --sdk iphonesimulator --show-sdk-version)-simulator"
out="$RUNNER_TEMP/sdk-frameworks"; mkdir -p "$out"; log="$out/log.txt"
# The synthesizer: the pinned Xcode's own when it has one, else swift.org's toolchain
# reading the same SDK (the synthesizer is a mode of swift-frontend, chosen by its name).
synth="$RUNNER_TEMP/bin/swift-synthesize-interface"; mkdir -p "$RUNNER_TEMP/bin"
ln -sf "$(xcrun --find swift-frontend)" "$synth"
if ! "$synth" -help 2>/dev/null | grep -q "Swift Interface Synthesizer"; then
  echo "Xcode's swift-frontend has no synthesizer: swift.org 6.3.3's" | tee -a "$log"
  curl -fsSL -o "$RUNNER_TEMP/swift.pkg" https://download.swift.org/swift-6.3.3-release/xcode/swift-6.3.3-RELEASE/swift-6.3.3-RELEASE-osx.pkg
  sudo installer -pkg "$RUNNER_TEMP/swift.pkg" -target /
  synth=/Library/Developer/Toolchains/swift-6.3.3-RELEASE.xctoolchain/usr/bin/swift-synthesize-interface
fi
"$synth" -help | head -1 | tee -a "$log"
for f in "$@"; do
  dir="$sdk/System/Library/Frameworks/$f.framework"
  [ -d "$dir" ] || { echo "$f: not in the SDK" | tee -a "$log"; continue; }
  i="$(find "$dir" -name 'arm64-apple-ios-simulator.swiftinterface' | head -1)"
  [ -n "$i" ] && cp "$i" "$out/$f.swiftinterface"
  if [ -f "$dir/Modules/module.modulemap" ]; then
    "$synth" -sdk "$sdk" -target "$target" -module-name "$f" -include-submodules \
      -module-cache-path "$RUNNER_TEMP/module-cache" -o "$out/$f.synthesized.swift" 2>> "$log" \
      || echo "$f: synthesis failed" | tee -a "$log"
  fi
  echo "$f: $(ls "$out" | grep -c "^$f\.") file(s)" | tee -a "$log"
done
node -e 'console.log(JSON.stringify({xcode: process.argv[1], sdk: process.argv[2], target: process.argv[3], image: process.env.ImageOS, imageVersion: process.env.ImageVersion}, null, 2))' \
  "$(xcodebuild -version | tr '\n' ' ')" "$sdk" "$target" > "$out/pin.json"
ls -la "$out"
