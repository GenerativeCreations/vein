# What Vein is built from

Vein's own code is under the [MIT License](../LICENSE). Each download carries this folder.

## Inside the program

| Part | License | Text |
|---|---|---|
| [Blood](https://github.com/anomalyco/blood): standard library, ui, image, syntax, csv and more | MIT | [Blood.txt](Blood.txt) |
| Works Blood takes from others | MIT, BSD, Apache 2.0, Unicode and others | [Blood-third-party.md](Blood-third-party.md), [Unicode.txt](Unicode.txt) |
| [blink-8M](https://huggingface.co/minishlab/blink-8M) by Minish, packed as `assets/meaning.vec` | MIT | Below |
| [TinyASR](https://github.com/dkaraush/tinyasr) by dkaraush, the library Vein hears with | Apache 2.0 | [Apache.txt](Apache.txt) |
| [FFmpeg](https://ffmpeg.org) 6.1.1, inside the library that plays what the system cannot. Built from its unchanged source by `play/build.sh`, without any part under the GPL | LGPL 2.1 or later | [LGPL-2.1.txt](LGPL-2.1.txt) |
| The editor: CodeMirror, ProseMirror, Univer, pdf.js, pdf-lib, ag-psd and what they need | MIT, Apache 2.0, BSD, ISC, Zlib | [Editor-third-party.md](Editor-third-party.md) |
| The reaper and the slime, the drawings in `friend_art.blood` | MIT, like the rest of Vein | [LICENSE](../LICENSE) |
| MinGW-w64 runtime, Windows only | Permissive, several | [MinGW-w64.txt](MinGW-w64.txt) |
| libgcc, Windows only | GPL 3 with the GCC Runtime Library Exception, which lets programs of any license include it | [gcc.gnu.org](https://www.gnu.org/licenses/gcc-exception-3.1.html) |

## Fetched only when you press the button

These come straight from their makers and are not part of Vein's download.

| Part | License |
|---|---|
| [Chromium](https://www.chromium.org), through [CEF](https://bitbucket.org/chromiumembedded/cef), Windows only | BSD, plus the licenses of its parts |
| [TinyASR's English model](https://huggingface.co/TelegramMessenger/TinyASR) | Apache 2.0 |
| [Silero VAD](https://github.com/snakers4/silero-vad), which tells speech from silence | MIT |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | MIT |
| [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2) | Apache 2.0 |
| [d1-2B](https://huggingface.co/LiquidAI/d1-2B) | LFM 1.0. It does not cover commercial use by a company with yearly revenue of $10 million or more. |

## blink-8M

Copyright (c) Minish. MIT License:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the "Software"), to deal in the Software without restriction,
> including without limitation the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
> NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
> OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
