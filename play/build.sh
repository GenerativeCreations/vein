#!/bin/bash
# Builds the library that plays what the system cannot, from FFmpeg's source (LGPL 2.1, nothing under the GPL).
#   bash play/build.sh windows|mac|linux OUT_FILE     Needs nasm and clang; for Windows the MinGW-w64 files too.
# PLAY_WORK keeps the built FFmpeg for the next time. CC_WIN is a C compiler for Windows.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$(cd "$(dirname "$2")" && pwd)/$(basename "$2"); v=6.1.1
sum=8684f4b00f94b85461884c3719382f1261f0d9eb3d59640a1f4ac0873616f968
work=${PLAY_WORK:-$(mktemp -d)}; mkdir -p "$work/$1"; cd "$work"
if [ ! -d ffmpeg-$v ]; then
  [ -f ffmpeg.tar.xz ] || curl -fsSL -o ffmpeg.tar.xz "${PLAY_SOURCE:-https://ffmpeg.org/releases/ffmpeg-$v.tar.xz}"
  echo "$sum  ffmpeg.tar.xz" | { command -v sha256sum >/dev/null && sha256sum -c - || shasum -a 256 -c -; } >&2
  tar xf ffmpeg.tar.xz
fi
demuxers=ogg,aiff,caf,au,mpegps,mpegvideo,mpegts,avi,asf,amr,ac3,eac3,matroska,mov,flv,voc,w64,wav,ape,wv,tta,mpc,mpc8,dts,rm,flac,mp3,aac
decoders=vorbis,opus,speex,flac,alac,mp1,mp2,mp3,aac,ac3,eac3,dca,amrnb,amrwb,wmav1,wmav2,wmapro,wmalossless,wmavoice,ape,wavpack,tta,mpc7,mpc8,cook,gsm,gsm_ms,qdm2,mace3,mace6
decoders+=,pcm_s8,pcm_u8,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_s32be,pcm_f32le,pcm_f32be,pcm_f64le,pcm_f64be,pcm_alaw,pcm_mulaw,pcm_dvd,pcm_bluray,adpcm_ms,adpcm_ima_wav,adpcm_ima_qt
decoders+=,mpeg1video,mpeg2video,theora,vp3,vp6,vp6f,vp8,vp9,mpeg4,msmpeg4v1,msmpeg4v2,msmpeg4v3,wmv1,wmv2,wmv3,vc1,h263,h263i,h264,flv,mjpeg,dvvideo,cinepak,indeo3,indeo5,msvideo1,rawvideo,huffyuv,svq1,svq3,rv10,rv20,rv30,rv40
parsers=vorbis,opus,mpegaudio,mpegvideo,ac3,aac,aac_latm,dca,amr,flac,vp3,vp8,vp9,mpeg4video,h264,vc1,h263,mjpeg,cook,rv34
flags=(--disable-everything --disable-programs --disable-doc --disable-network --disable-avdevice --disable-avfilter --disable-postproc --disable-autodetect --disable-debug --enable-small --enable-pic
  --enable-protocol=file --enable-demuxer=$demuxers --enable-decoder=$decoders --enable-parser=$parsers)
case "$1" in
  windows) cc=${CC_WIN:-x86_64-w64-mingw32-gcc}; t=${LLVM:-llvm-}
    flags+=(--enable-cross-compile --target-os=mingw32 --arch=x86_64 --cc="$cc" --ar="${t}ar" --nm="${t}nm" --ranlib="${t}ranlib" --strip="${t}strip" --windres="${t}windres" --enable-w32threads)
    link=(-shared -Wl,-s -lwinmm -lgdi32 -lbcrypt);;
  mac) cc=clang; export MACOSX_DEPLOYMENT_TARGET=15.0; flags+=(--enable-pthreads); link=(-dynamiclib -Wl,-x -install_name @rpath/libveinplay.dylib -framework AudioToolbox -framework QuartzCore -framework CoreGraphics -framework Foundation);;
  linux) cc=clang; flags+=(--enable-pthreads); link=(-shared -s -lm -lpthread -Wl,-Bsymbolic);;
  *) echo "windows, mac or linux" >&2; exit 2;;
esac
cd "$1"
if [ ! -f built ]; then ../ffmpeg-$v/configure "${flags[@]}" >configure.log 2>&1; make -j"$(getconf _NPROCESSORS_ONLN)" >make.log 2>&1; touch built; fi
lang=(); [ "$1" = mac ] && lang=(-x objective-c -fobjc-arc)
"$cc" -std=gnu2x -O2 -fvisibility=hidden -Wall -Wextra -Wno-missing-field-initializers -I../ffmpeg-$v -I. "${lang[@]}" -c "$here/play.c" -o play.o
"$cc" play.o libav{format,codec}/*.a libsw{resample,scale}/*.a libavutil/*.a "${link[@]}" -o "$out"
ls -l "$out" >&2
