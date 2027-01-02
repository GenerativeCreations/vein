#!/bin/bash
# Puts Vein.app together from a built program.   bash tools/mac/app.sh VEIN_PROGRAM OUT_FOLDER [LIBTINYASR] [LIBVEINPLAY]
# LIBTINYASR comes from tools/ear.sh; without it Vein works, but cannot listen.
# LIBVEINPLAY comes from play/build.sh; without it Vein plays what the Mac itself can.
# With VEIN_SIGN set to a "Developer ID Application" identity it is signed for other Macs too.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd); app="$2/Vein.app"; icons=$(mktemp -d)/Vein.iconset
rm -rf "$app"; mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$icons"
cp "$1" "$app/Contents/MacOS/Vein"
# On Windows the word table rides at the end of the program. A signed Mac program may carry nothing there.
cp "$here/assets/meaning.vec" "$app/Contents/Resources/meaning.vec"
[ -f "$here/editor/out/editor.html" ] || { echo "Build the editor first: cd editor && npm ci && npm run build" >&2; exit 1; }
cp "$here/editor/out/editor.html" "$app/Contents/Resources/editor.html"
if [ -n "${3:-}" ]; then mkdir -p "$app/Contents/Frameworks"; cp "$3" "$app/Contents/Frameworks/libtinyasr.dylib"; fi
if [ -n "${4:-}" ]; then mkdir -p "$app/Contents/Frameworks"; cp "$4" "$app/Contents/Frameworks/libveinplay.dylib"; fi
cp -R "$here/licenses" "$app/Contents/Resources/licenses"; cp "$here/LICENSE" "$app/Contents/Resources/LICENSE"
for n in 16 32 128 256 512; do
  sips -z $n $n "$here/tools/mac/icon.png" --out "$icons/icon_${n}x${n}.png" >/dev/null
  sips -z $((n * 2)) $((n * 2)) "$here/tools/mac/icon.png" --out "$icons/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/Vein.icns"
cat > "$app/Contents/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Vein</string>
<key>CFBundleDisplayName</key><string>Vein</string>
<key>CFBundleIdentifier</key><string>app.vein.viewer</string>
<key>CFBundleExecutable</key><string>Vein</string>
<key>CFBundleIconFile</key><string>Vein</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>VERSION</string>
<key>CFBundleVersion</key><string>VERSION</string>
<key>LSMinimumSystemVersion</key><string>15.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.utilities</string>
<key>NSHighResolutionCapable</key><true/>
<key>CFBundleDocumentTypes</key><array>
<dict><key>CFBundleTypeName</key><string>Document</string><key>CFBundleTypeRole</key><string>Editor</string><key>LSHandlerRank</key><string>Alternate</string>
<key>LSItemContentTypes</key><array><string>public.text</string><string>public.plain-text</string><string>public.source-code</string><string>public.json</string><string>public.comma-separated-values-text</string><string>net.daringfireball.markdown</string><string>com.adobe.pdf</string><string>public.image</string><string>public.jpeg</string><string>public.png</string><string>org.openxmlformats.wordprocessingml.document</string><string>org.openxmlformats.spreadsheetml.sheet</string><string>org.openxmlformats.presentationml.presentation</string></array></dict>
<dict><key>CFBundleTypeName</key><string>File</string><key>CFBundleTypeRole</key><string>Viewer</string><key>LSHandlerRank</key><string>Alternate</string>
<key>LSItemContentTypes</key><array><string>public.audiovisual-content</string><string>public.movie</string><string>public.audio</string><string>public.archive</string><string>public.3d-content</string><string>org.idpf.epub-container</string><string>public.content</string><string>public.data</string><string>public.folder</string></array></dict>
</array>
<key>UTImportedTypeDeclarations</key><array>
TYPES
</array>
<key>NSMicrophoneUsageDescription</key><string>Vein listens when you press the microphone, and turns what you say into words on this Mac.</string>
<key>NSPhotoLibraryUsageDescription</key><string>Vein shows the pictures in your Photos library when you open it. It never changes the library.</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoadsInWebContent</key><true/></dict>
</dict></plist>
P
# macOS has no name of its own for these endings, and hands over only files whose kind it can name.
types() { # KIND_IT_IS ENDINGS...
  local is=$1; shift
  for e in "$@"; do printf '<dict><key>UTTypeIdentifier</key><string>app.vein.file.%s</string><key>UTTypeDescription</key><string>%s file</string><key>UTTypeConformsTo</key><array><string>%s</string></array><key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>%s</string></array></dict></dict>\n' "$e" "$e" "$is" "$e"; done
}
named=$(mktemp)
{ types public.movie mkv mk3d vob
  types public.audio mka
  types public.image qoi jfif
  types public.archive rar tzst zst cbz cbr lha lzh
  types public.plain-text markdown mdx conf jsonc tex bib ass env lock editorconfig properties inf rst org adoc nfo
  types public.source-code scss less sass cjs jsx cts pyw rs blood cs kt kts go lua fish ps1 graphql jl dart scala clj ex erl hs ml vue svelte astro wgsl shader cmake gradle
} > "$named"
sed -i '' -e "/^TYPES$/r $named" -e '/^TYPES$/d' "$app/Contents/Info.plist"
version=$(sed -n 's/^ *version: "\(.*\)".*/\1/p' "$here/package.blood" | head -1)
sed -i '' "s/VERSION/$version/" "$app/Contents/Info.plist"
# A hardened program gets no microphone and no Photos library without these lines in its signature: macOS says no without asking.
rights=$(mktemp); cat > "$rights" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>com.apple.security.device.audio-input</key><true/><key>com.apple.security.personal-information.photos-library</key><true/></dict></plist>
P
if [ -n "${VEIN_SIGN:-}" ]; then sign=(--options runtime --timestamp --sign "$VEIN_SIGN"); else sign=(--sign -); fi
if [ -n "${3:-}" ]; then codesign --force "${sign[@]}" "$app/Contents/Frameworks/libtinyasr.dylib"; fi
if [ -n "${4:-}" ]; then codesign --force "${sign[@]}" "$app/Contents/Frameworks/libveinplay.dylib"; fi
codesign --force "${sign[@]}" --entitlements "$rights" "$app"
codesign --verify --strict --verbose=2 "$app"
