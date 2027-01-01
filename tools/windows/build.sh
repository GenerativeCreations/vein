#!/bin/bash
# Builds Vein.exe for Windows on a Linux machine.   bash tools/windows/build.sh OUT.exe
# Needs blood, clang and MinGW-w64. VEIN_EXTRA adds link inputs, such as wine.c compiled for a test under Wine.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$(realpath -m "$1")
export REAL_CC=${REAL_CC:-clang} MINGW=${MINGW:-/usr/x86_64-w64-mingw32}
export MINGW_INC=${MINGW_INC:-$MINGW/include}
export LIBGCC=${LIBGCC:-$(ls -d /usr/lib/gcc/x86_64-w64-mingw32/*-win32 | head -1)}
export VEIN_EXTRA=${VEIN_EXTRA:-} VEIN_SHIM; VEIN_SHIM=$(mktemp --suffix=.o)
trap 'rm -f "$VEIN_SHIM"' EXIT
"$REAL_CC" --target=x86_64-w64-mingw32 -c "$here/shim.c" -o "$VEIN_SHIM"
cd "$here/../.."
BLOOD_CC="$here/cc.sh" blood build vein.main --target x86_64-pc-windows-msvc -o "$out"
