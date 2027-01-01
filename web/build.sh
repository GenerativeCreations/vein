#!/bin/bash
# Builds VeinWeb.dll. Usage: build.sh <unpacked CEF folder> <output.dll> [extra flags]
# Needs clang and the MinGW-w64 headers and libraries.
set -e
here=$(cd "$(dirname "$0")" && pwd); cef=$1; out=$2; shift 2
M=/usr/x86_64-w64-mingw32
G=$(ls -d /usr/lib/gcc/x86_64-w64-mingw32/*-win32 2>/dev/null | head -1)
L=${LIBGCC:-$G}
${CC:-clang} --target=x86_64-w64-mingw32 -std=c2x -O2 -Wall -Wextra -Wno-unknown-pragmas -Wno-deprecated-non-prototype -D_UCRT -D__CRT__NO_INLINE=1 -D__SGXINTRIN_H -D__PCONFIGINTRIN_H -D__HRESETINTRIN_H -D_WIN32_WINNT=0x0A00 -DUNICODE -D_UNICODE -DCEF_API_VERSION=15800 \
  -nostdlibinc -isystem ${INC:-$M/include} -I"$cef" "$@" -shared -nostdlib -o "$out" $M/lib/dllcrt2.o "$here/veinweb.c" "$cef/Release/libcef.lib" -L$M/lib -L$L \
  -Wl,--entry,DllMainCRTStartup,-s,--no-insert-timestamp -lmingw32 -lgcc -lmingwex -lucrt -lkernel32 -luser32 -lshell32 -lole32 -luuid
