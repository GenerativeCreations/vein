#!/bin/bash
# Builds the library Vein hears with, from TinyASR's source.   bash tools/ear.sh windows|mac|linux OUT_FILE
# Needs git and Rust (rustup). Windows is built on Linux with MinGW-w64, the Mac one on a Mac.
# The package named "tinyasr" on crates.io is something else.
set -euo pipefail
commit=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
case "$1" in
  windows) target=x86_64-pc-windows-gnu; made=tinyasr.dll;;
  mac) target=aarch64-apple-darwin; made=libtinyasr.dylib; export MACOSX_DEPLOYMENT_TARGET=15.0;;
  linux) target=x86_64-unknown-linux-gnu; made=libtinyasr.so;;
  *) echo "windows, mac or linux" >&2; exit 2;;
esac
out=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
work=${EAR_WORK:-$(mktemp -d)}; mkdir -p "$work"; cd "$work"
[ -d src/.git ] || git clone --filter=blob:none https://github.com/dkaraush/tinyasr.git src
cd src; git checkout -q "$commit"
rustup target add "$target"
cargo rustc --release --features c-api --crate-type cdylib --target "$target" --config 'profile.release.strip=true'
cp "target/$target/release/$made" "$out"
# Rust writes the build folder into a Mac library as its name.
if [ "$1" = mac ]; then install_name_tool -id "@rpath/$made" "$out"; codesign --force --sign - "$out"; fi
