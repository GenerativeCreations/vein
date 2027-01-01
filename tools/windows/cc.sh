#!/bin/bash
# Lets Blood's Windows target use the free MinGW-w64 headers and libraries. build.sh sets the names used here.
real=${REAL_CC:-clang}
case " $* " in *" --version "*|*" -### "*) exec "$real" "$@";; esac
compiles=0; links=1
for a in "$@"; do case "$a" in *.c|*.rc|cpp-output) compiles=1;; -c) links=0;; esac; done
if [ $links = 0 ] && [ $compiles = 0 ]; then exec "$real" "$@"; fi
out=()
for a in "$@"; do case "$a" in
  --target=*) out+=(--target=x86_64-w64-mingw32);;
  -fms-runtime-lib=*|-mno-incremental-linker-compatible|-Werror*) ;;
  *) out+=("$a");;
esac; done
if [ $compiles = 1 ]; then
  exec "$real" -D_UCRT -D__CRT__NO_INLINE=1 -D__SGXINTRIN_H -D__PCONFIGINTRIN_H -D__HRESETINTRIN_H \
    -D_WIN32_WINNT=0x0A00 -DNTDDI_VERSION=0x0A00000C -nostdlibinc -isystem "$MINGW_INC" "${out[@]}"
fi
l=()
for a in "${out[@]}"; do case "$a" in
  -Wl,/*|-llegacy_stdio_definitions|-lmsvcrt|-lucrt|-lvcruntime) ;;
  *) l+=("$a");;
esac; done
exec "$real" $VEIN_EXTRA -L"$MINGW/lib" -ldwmapi "${l[@]}" -nostdlib "$MINGW/lib/crt2.o" "$VEIN_SHIM" -L"$MINGW/lib" -L"$LIBGCC" \
  -Wl,--subsystem,windows,--entry,mainCRTStartup,--stack,8388608,--gc-sections,-s,--no-insert-timestamp \
  -lmingw32 -lgcc -lmingwex -lucrt -lkernel32 -luser32 -ladvapi32 -lshell32
