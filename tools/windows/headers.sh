#!/bin/bash
# Makes the MinGW headers Blood accepts: a copy without inline assembly.   sudo bash tools/windows/headers.sh [FOLDER]
# Blood reads system headers from /usr/local/include, so the copy goes there. Made for mingw-w64 11.0.1 (Ubuntu 24.04).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); to=${1:-/usr/local/include/mingw}
[ ! -e "$to" ] || { echo "$to is there already"; exit 1; }
mkdir -p "$(dirname "$to")"; cp -rL "${MINGW:-/usr/x86_64-w64-mingw32}/include" "$to"
patch -s -p1 -d "$to" < "$here/headers.patch"
echo "Now build with MINGW_INC=$to"
