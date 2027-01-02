# Vein

One window for folders, files, programs and web pages, written in Blood. A folder list on one side,
whatever you open on the other, with history, tabs and split panes.

## Download

[vein.red](https://vein.red) has the newest Vein for Windows and Mac. It is free, needs no account, and is one program to unpack and open.

- **Windows 10 or 11, 64-bit.** The program is not signed yet, so at the first start Windows may say "Windows protected your PC". Press "More info", then "Run anyway".
- **macOS 15 or later on an M1 or newer.** Signed, and checked by Apple. Move Vein to Applications first. It does not run on Intel Macs.

This is the first public version. Saving keeps the version before, but keep a copy of files you cannot lose.

## Build

Vein needs [Blood](https://github.com/anomalyco/blood) 0.0.28.

```bash
(cd editor && npm ci && npm run build)      # the editor, one page: editor/out/editor.html; needs Node 20
blood check && blood test
blood build vein.main -o out/vein          # this system; Mac disks take "Vein" and "vein" for one name
bash tools/ear.sh mac out/libtinyasr.dylib  # what Vein hears with; needs Rust
bash play/build.sh mac out/libveinplay.dylib   # plays what the Mac cannot; fetches FFmpeg's source, needs nasm only on Intel
bash tools/mac/app.sh out/vein out out/libtinyasr.dylib out/libveinplay.dylib   # on a Mac: out/Vein.app; VEIN_SIGN=identity signs it
```

The Windows program is built on Linux, with clang and MinGW-w64:

```bash
sudo bash tools/windows/headers.sh             # once: MinGW's headers, as Blood accepts them
MINGW_INC=/usr/local/include/mingw bash tools/windows/build.sh out/Vein.exe
bash web/build.sh CEF_FOLDER out/VeinWeb.dll
bash tools/ear.sh windows out/tinyasr.dll
bash play/build.sh windows out/veinplay.dll
python3 tools/ship.py out/Vein.exe out/VeinWeb.dll out/tinyasr.dll out/veinplay.dll editor/out/editor.html assets/meaning.vec out/ship/Vein.exe
```

## What runs where

The Mac version needs macOS 15 or later and an M1 chip or newer.
Finder can open files with it: Open With, or Change All in Get Info. Each opens in a tab of the window that is already there.

| | Windows | macOS | Linux |
|---|---|---|---|
| Folders, search, text, tables, pictures | yes | yes | yes |
| Sound, film, PDF and Office previews | yes | yes | no |
| Programs inside a pane | yes | opens beside Vein, macOS allows no more | no |
| Web pages | yes, Chromium | yes, WebKit | no |
| Editing files | yes, with Chromium | yes, WebKit | no |
| Talking to it | yes | yes | with a library of your own build |
| Quick search from any program | yes | yes | from Vein's menu only |
| A little friend on the desktop | yes | yes | no |
| Help in other programs' Open and Save windows | yes | no | no |
| Files dragged to and from other programs | yes | yes | no |
| Opening folders in Vein instead of the system's own window | a switch, off at first | no | no |

## The sidebar

Recents and Shared stand at the top, then what you pinned, Favorites, and Locations: cloud drives, your home folder, this
computer, its disks and the trash. Each has an icon of its own, drawn by Vein (`icons.blood`), so they look the same on every
system and none is Apple's or Microsoft's. A disk that is plugged in appears within a second or so, and goes when it is gone.

| | Windows | Mac | Linux |
|---|---|---|---|
| Shared: what you and others share in iCloud Drive | no | yes, macOS asks once | no |
| Cloud drives | OneDrive | iCloud Drive, and what is in `~/Library/CloudStorage` | no |
| This computer | "This PC", in Explorer | the disks, in Vein | the top folder |
| Network | in Explorer | no | no |
| Eject button | USB sticks, cards and discs; not USB hard disks | every disk that can be taken out, and network disks | no |

## Updates

A few seconds after it starts, and every six hours while it is open, Vein reads one small file, `release.json`, from `updates.generative-creations.com`. It believes nothing
in it before its Ed25519 signature fits the key in `renew.blood`, takes only a newer version, and checks the
download against the signed sum. The new version takes the old one's place when Vein closes, or at once with
"Restart to update". On a Mac it must also carry the same Apple signature as the copy it replaces. Vein sends
nothing about you or your files. "Look for a new version", in the menu of an empty spot in a
folder, looks at once and says what it found. "Update Vein by itself" there turns the rest off, and so does an empty `RENEW_KEY` in a build of your own.

## Editing

The pencil in a pane, Ctrl E, or "Edit" in a file's menu opens the file in Vein's one editor. It is one web page (`editor/`) with one toolbar, whose tools change with the file: text and code, Markdown, Word documents, Excel workbooks and CSV, PowerPoint slides, pictures and Photoshop files, PDFs, 3D scenes. The page may not reach the network. What it does not understand in a file, it keeps as it was.

A Word file opens on its sheets of paper, broken where Word breaks them, with its headers and footers (double-click one to change it). The pencil button tracks changes under your name, or under the agent's name when an agent makes them, and the panel beside the page lists every change and comment to accept, reject, answer or resolve.

In a spreadsheet, "All tools" has "Insert pivot table" for the numbers that are selected. Its panel takes fields into rows, columns, values and filters, by tick or by dragging. Pivot tables that came with an Excel file work the same way, and Excel knows the ones made here.

A PowerPoint file opens with its slides on the left, the slide in the middle, notes below it and everything about what is picked on the right: shapes, text, tables, charts, pictures, links, transitions and animations. F5 presents. Masters, layouts, theme colors and fonts are changed in the same place.

A 3D file (glb, gltf, vrm, obj, stl, ply, fbx, blend) opens as a scene. Click a thing and drag its arrows to move it, or press E to turn it and R to scale it. The panel on the right lists everything in the scene and holds the place, turn, size, color, metal, roughness, glow and picture of what is picked, the lights, and the sky. "Add" puts in shapes, lights and other 3D files. Drag to look around, F flies to what is picked, and with the right button held W A S D walk.

- .glb, .gltf and .vrm are saved in place, and everything Vein does not know in them stays. .obj, .stl and .ply are saved in place while things are only moved, turned, scaled or deleted (or renamed, in an .obj); only those numbers change in the file. The .mtl beside an .obj is never written.
- What a format cannot hold, such as a light in an .obj, is saved as a new .glb beside the file, and the editor goes on in that one. Files from .fbx and .blend always go that way. The line below the scene says so before you save.
- From a .blend come places, parents, shapes, plain colors, lamps and posed figures as they stand. Pictures on surfaces, animation and modifiers that Vein cannot draw do not come along.
- Shapes are not edited point by point. The sky and the light from it are kept in the file, but only Vein shows them. Scenes over 384 MB and pictures in KTX2 do not open for editing.

"New Word document", "New spreadsheet", "New presentation", "New 3D scene" and "New picture" in the menu of an empty spot make a file and open it for editing. So does "New file" with a name that ends in .pdf or .psd.

- Ctrl S saves over the file. The version before stays in Vein's history, so Ctrl Z in the folder brings it back. Earlier versions of edited files take up 4 GB at most; the oldest go first.
- Leaving an editor, or closing Vein, saves too. "Stop without saving" in the menu leaves without saving.
- What is not saved yet is also written to a draft every ten seconds or so. If Vein or the computer stops, the next start says which files have one, and editing such a file brings the changes back.
- If another program changed the file meanwhile, the first save says so and does nothing; the second goes through. On leaving, your version is put beside it as "name (edited)".
- What an agent changed and nobody approved is also put beside the file, never over it.
- Over the cells of a spreadsheet lie its charts, pictures and shapes. The chart button makes a chart of the selected cells, and clicking one opens its panel.
- OpenDocument letters (.odt, .ott), spreadsheets (.ods, .ots) and slides (.odp, .otp) are edited with the same tools as Word, Excel and PowerPoint files. The editor works on a Word, Excel or PowerPoint file it makes in memory (`hub.ts`), and on saving only what you changed is written into the original; every other piece goes back letter for letter. What OpenDocument has no way to keep, such as a calculated field in a pivot table, is named when you save. Each kind can be saved as a copy of the other.
- Rich Text (.rtf) is edited the same way: letters, lists, tables, sections, headers, notes, comments, tracked changes, pictures, shapes and formulas. Only the paragraphs that changed are written anew (`rtfout.ts`); a file nobody changed is the same to the letter. Word letters save a copy as Rich Text. `node test/openrich.mjs FILE.rtf…` checks any file.
- In a PDF, a double click on a paragraph changes its words where they stand: the lines are set again, the dots move the paragraph and set its width, and the font of the file goes on as far as it has the letters. For letters it lacks, Helvetica, Times or Courier step in. Find and replace works on these words too.
- A Photoshop file opens showing the picture Photoshop saved in it. From the first change on, Vein draws the layers itself: groups, masks, fills, outlines and glows, and all blend modes. Print colors, color lookup layers and "knockout" are only close or left out in that drawing; they stay in the file.
- In a picture, levels, curves and thirteen more adjustments are layers of their own, so they can be changed or taken away later. Layers have masks to paint on, can be clipped to the one below, and take a shadow, an outline, a glow or a color. The brush button makes spots vanish, copies from another place, paints, blurs, sharpens, smudges, lightens and darkens; "Fill the area from its surroundings" removes what is in a chosen area. Photoshop files keep all of this, in both directions.
- A scan with many pages (TIFF) shows its pages beside the picture, an icon its sizes, and a moving GIF, PNG or WebP its frames with how long each shows. Space plays it. Pages and frames can be added, copied, deleted, moved and reordered, and "Put the chosen layer on all frames" writes on a whole animation. Zoomed in, pixels are sharp squares, and the pencil fills whole ones.
- What nobody touched in a picture goes back into the file exactly as it was: 16-bit numbers, print colors, color tables, profiles, unchanged pages and frames. TIFF, Targa, QOI, Netpbm, PNG, GIF and WebP are read and written by the editor itself (`scan.ts`), because browsers write only the plainest of them and a Mac's page cannot write WebP at all.
- Radiance (.hdr) and OpenEXR pictures hold more light than a screen can show. They are shown with the brightest parts bent back softly, and a change keeps the light: untouched pixels go back with the very numbers they had, and depth and other channels stay (`light.ts`). DirectDraw pictures (.dds) keep their way of packing, all sides of a cube and the smaller copies; only the blocks you touch are packed anew (`dds.ts`). `python3 test/lights.py` makes files of these kinds and looks at what comes out.
- AVIF and JPEG XL are packed anew when they change, at high quality and with 8 bits for each color. Moving ones can only be looked at.
- Camera raw files (.cr2, .nef, .x3f) open with the finished picture the camera put inside them. A change makes a .jpg beside the raw file, which is never written. iPhone pictures (.heic) work the same way, on a Mac only.
- Excel files from before 2007 (.xls, .xlt) open with their formulas and looks. A change makes an .xlsx beside them and the editor goes on in that one. Charts, pictures, macros and rules that color cells stay behind in the old file; the first save says which of them it had.
- Word files from before 2007 (.doc, .dot) open as the document they would be in today's Word (`olddoc.ts`): styles, lists, tables, sections, headers, notes, comments, tracked changes, fields, pictures and shapes. A change makes a .docx beside them, and the editor goes on in that one. Macros, objects of other programs and the bends of WordArt stay behind in the old file. Word 95 and older, and files with a password, are refused with the reason. `node test/old.mjs OUT FILE…` checks any file.
- PowerPoint files from before 2007 (.ppt, .pps, .pot) open as the presentation they would be in today's PowerPoint (`oldppt.ts`): masters and layouts, text with its levels and bullets, shapes, tables, pictures (also those of an old Mac), WordArt, charts as they looked, notes, comments, links and transitions. A change makes a .pptx beside them, and the editor goes on in that one. Animations, macros, sounds and films, and objects of other programs (their pictures come along) stay behind in the old file; the first save says which of them it had.
- A font (.ttf, .otf, .woff, .woff2) opens with all its letters, and a line to try it on that shows every change at once. Enter or a double click puts a letter on the drawing board: points and handles move by hand, the pen and the shapes draw new lines, a double click on a line adds a point, and a drawing (SVG) can be pasted or dropped in. The panel sets widths, the space on both sides and between two letters, and what the font is called. New letters can be added; one with an accent is put together from the letters the font has. The editor reads and writes fonts itself (`fontfile.ts`, `fontbox.ts`, `fontcff.ts`), and only what changed is written anew. Hints for small sizes go from the letters that changed. Collections (.ttc) and fonts made of pictures are only shown.
- A Visio drawing (.vsdx, .vstx) opens with its shapes on a shelf at the left, the page in the middle with its other pages below, and everything about what is picked on the right. A shape is dragged from the shelf; the small arrows around a picked one lay the next beside it and connect the two. Connectors hang on shapes or on points of them, find their way around what is between, and follow when a shape moves. Words are typed right in a shape. Groups, layers, backgrounds, shape data, links, locks and the drawing's own masters are there too, and Visio's formulas are worked out as Visio does, so a shape that is made wider keeps its form. The file is changed only where something was changed (`editor/src/visiofile.ts`). Lines do not jump over each other, and the old .vsd is not read.
- E-mail (.eml, .msg) opens as a letter: subject, people, attachments and the words, with pictures where they stand. Only the lines and parts that change are written anew (`letter.ts`), and the plain version of the words follows. An Outlook message (.msg) is never written; a change makes an .eml beside it, which Outlook and Mail open.
- E-books (.epub) open with their chapters at the side. Words, pictures, tables and links are edited in the look of the book; chapters can be added, renamed, moved and deleted, and title and author changed. Chapters nobody touched go back as they were, and in a changed one everything around the change does too (`book.ts`). Pages that are pictures can be moved but not written in. Books locked to a store do not open. `node test/letters.mjs OUT FILE… && python3 test/letters.py OUT FILE…` checks letters and books.
- A file never turns into another format under its old name. The page names a new file when the old kind cannot hold a change, and Vein looks at the first bytes of everything before it writes (`foreign_form` in `edit.blood`).
- "All tools" lists everything the editor can do with the file, and finds it by name.

Vein (`edit.blood`) hands the page the file in pieces and takes the changed file back the same way, so only Vein touches the disk. `editor/test/` opens, edits and saves files of every kind and checks them with other programs: `mkdir DIR && python3 test/make.py DIR && python3 test/make_shown.py DIR && node test/edit.mjs DIR && python3 test/check.py DIR`. Pictures have their own: `python3 test/rasters.py make DIR2 && node test/rasters.mjs DIR2 && python3 test/rasters.py check DIR2`. For 3D files it is `python test/make_scenes.py DIR && node test/scenes.mjs DIR && python test/check_scenes.py DIR`, with a Python that has Blender in it (`pip install bpy`). The Python part of the others needs python-docx, openpyxl, python-pptx, reportlab, Pillow, numpy, pymupdf and psd-tools. `python3 test/check_open.py DIR` has LibreOffice read the OpenDocument files the editor saved. `node test/opendoc.mjs`, `EDITS=12 node test/opensheet.mjs` and `EDITS=12 node test/openslide.mjs` make random edits to a letter, a spreadsheet and slides (or to the files you name) and compare all the rest. `node test/pencil.mjs FILE…` goes the way people go: the page shows a file, the pencil turns it into the editor, a change is saved, and a draft of it comes back after a crash; it names every kind in `EDITS` it got no file of. `npm test` makes up thousands of tables and Photoshop files, changes one thing in each, and compares all the rest; build the page first. A failure prints the smallest file that shows it, and for Photoshop `SEED=… npm test` plays it again. When a fault got past the tests, find out why before you repair it, and make them catch its whole kind. `ci/every_type.py` makes one small file of every kind Vein claims to open, and `ci/every_type_run.py` opens each in a running Vein and keeps a picture of it: run both before you say how many kinds it opens.

## Undo, history and copying

Every place visited and every change to files is one step in a history (`past.blood`), kept in `history.txt` beside the settings. Ctrl Z and Ctrl Shift Z (Cmd on a Mac) walk it; the clock button lists it and jumps anywhere in it, including branches left behind by going back and doing something else. Undoing never overwrites a file, and a jump that would change files asks first.

`keep_version(a, path)` before writing over a file and `record_edit(a, path, kept)` after it make that change undoable too. The earlier versions sit in `versions` beside the settings until the history forgets them.

Copies, moves across drives and archives run on their own thread (`native/carry.c`, `native/zip.c`) with a progress chip that can cancel. A cancelled copy leaves nothing half done.

Files on a disk without a trash (most USB sticks and network drives) are never erased without a question of Vein's own. Windows' own warning is not used: the delete is stopped before it starts.

## Order

Folders open with what was added last on top, in every view. The sort button, or a click on a heading, orders by name, date added, date modified, type or size; again turns it around. "Then by", or Shift and a click on a heading, adds a second order. It works within one day, one type, or one size unit (KB, MB, GB) of the first, so "date added, then name" is each day's files from A to Z. "Use this in every folder" makes an order the usual one.

"Added" is Finder's Date Added on a Mac. Windows and Linux do not keep that date, so there it is when this copy of the file was made. That is right for downloads, copies and new files. A file moved from another folder on the same disk keeps its old date. Where a disk keeps neither, it is the date modified. Files inside an archive open in the order of their names.

## Renaming many at once

Pick a group and press F2, or "Rename 12 items…" in its menu. Replace text, add text, number them in the order of the list, or change capitals. Endings such as .jpg stay unless you say otherwise. Every new name is listed before anything happens, and a name that is taken or not allowed is marked there. All files get their name or none does, no file is ever written over, and one Ctrl Z brings all the old names back.

## What fills your disk

"What fills the disk" in the sidebar, or "See what fills this folder…" in a menu, draws a box for everything in a folder, as large as the space it takes, with the same in a list beside it. Click a folder to go into it and a file to see where it lies. Vein only reads for this, and it never looks inside files. It counts the room things take on the disk, leaves links and other disks out, and does not open folders that lie only in the cloud, because that would download them. On Windows a file with several names counts once for each.

## Many panes and tabs

A tab holds up to 64 panes (`tabs.blood`). With the even grid on (the grid button in the top bar, Ctrl Shift G), every new pane joins and all of them share the space. Ctrl Shift Enter gives one pane the whole tab, Ctrl Alt and an arrow goes to the next one.

Ctrl or Shift click picks several tabs. Their menu groups and ungroups them, copies what they have open, joins them into one grid, or closes them. Ctrl Alt C copies the location of everything open, one a line.

## Colors

"Colors…" in the menu of an empty spot changes the look. Start from one of eight themes, or pick the background, the panels, the words and the accent yourself, for the dark look and the light one apart. Everything else, the editor included, follows from those four. When a choice would make words hard to read, Vein uses the nearest color that can be read and says so. An agent can do the same with `arrange`.

## A little friend

"A little friend…" in the menu of an empty spot puts a reaper, a slime or both on the desktop, on Windows and macOS. Nobody is there until you choose.

- **Drag them anywhere**, onto any screen. They stay where you drop them, also after a restart.
- **A click pets them.** A right click offers to send them away.
- They react to what happens in Vein, doze off when it is quiet, never take the keyboard, and hide while something fills the whole screen.
- They live in Vein's own process and leave when it closes. With "Always ready" on they stay while its windows are shut.

## Talking to it

Press the microphone at the top and say what you want. Escape forgets it.

- "Search YouTube for lo-fi beats", "best pizza in Chicago" over a web page, "what's the weather in Denver", "directions to the airport"
- "Go to github dot com", "open downloads", "open the budget"
- "Find my tax PDFs from last month", "show me photos from last week"
- "New tab", "go back", "scroll down", "undo"

No model decides what the words mean: `speech.blood` holds the rules. What fits none of them is shown for you to put right, and goes to the web only if you say so. Said in a folder, "find" looks on this computer; "search for" and questions go to the web, unless they name your own things ("my", a file, a folder).

The words themselves come from [TinyASR](https://github.com/dkaraush/tinyasr), on this computer (`native/ear.c`). No sound is stored or sent. English only for now.

### Dictation

Put the cursor where you would type and press Ctrl Shift Space (Cmd on a Mac), or the small microphone above a page or an open file. It works in search, names, the address, the quick search bar, web pages, text and code, Word, Excel cells, slides and PDF forms. Hold the shortcut to talk until you let go. A tap goes on until you press it again or say nothing for ten seconds; in a name or a search it ends with the sentence.

What you say there is only ever typed: it is never an order, and Vein never presses Enter. "New line" and "new paragraph" work where there are lines. Nothing goes into password boxes, and a file you are only looking at stays as it is. In a folder, where there is nothing to type into, the shortcut does what the microphone at the top does.

`hear.blood` is the part that listens. It needs nothing else of Vein, so other programs can use it; its first lines say how.

## Quick search from any program

Press Alt Shift Space on Windows, or Option Space on a Mac, in any program. A search bar opens over what you are doing and covers nothing else; its background is see-through where the system can blur what is behind it (a Mac, and Windows 11 from 22H2). It finds files in your home folder by name, words and meaning, starts programs, opens web addresses, works out sums and searches the web. With nothing typed it lists what was opened lately.

**Paste a path** here or in Vein's own search, and Enter goes straight there: into a folder, or to a file in its folder with the file open beside it. A program is only shown, not started. Quotes, backticks, `~`, `file://` and a line number at the end do no harm. When nothing is at the path, the nearest folder that exists is offered. A path of the other kind of computer, such as `C:\Users\…` on a Mac, is named as one and never searched for on the web. The address box takes the same paths.

Enter opens, Ctrl Enter (Cmd on a Mac) shows the file in its folder, and Alt Enter (Option) opens it in its own program. Escape or a click elsewhere closes the bar, and the program from before has the keyboard again.

**The shortcut** is set in the menu under "Quick search from any program…": pick one of those offered, press one of your own, or turn it off. On a Mac, Cmd Space is among them. Only when you pick it does Vein turn off Spotlight's own shortcut, and Spotlight gets it back when you pick another one or quit Vein. If Vein was forced to quit, Spotlight's shortcut stays off until Vein quits normally or you turn it on again in System Settings, Keyboard, Keyboard Shortcuts, Spotlight. Your own shortcut is read by the keys of a US keyboard.

**Always ready** is off at first, so the shortcut works while Vein is open. Turned on, closing the window leaves Vein running without one, and Vein starts with the computer (`vein --quiet`) that same way. To end it, turn it off and close the window.

One Vein at a time can have the shortcut. The bar finds files only in your home folder, and the first 200,000 there, starting with the folders nearest the top; to search elsewhere, use the search in the window.

## Where the systems differ

| | Windows | Mac |
|---|---|---|
| Get Info | Windows' own Properties | Vein's box |
| Trash | opens the Recycle Bin in Explorer | opens in Vein, with Full Disk Access |
| Recents | Vein's own and Windows' recent files | Vein's own and Spotlight's |
| Tags | Vein only | shared with Finder |
| AirDrop | no | yes |

## The preview beside the list

The first file is previewed as soon as a folder opens. The arrow keys move through the list; Enter or a
double-click opens the file in the split. A picked folder opens beside the list as a folder of its own, and a
file picked in there opens in a third panel. Opening something deeper moves the three panels along. The right
arrow goes to the next panel and the left arrow back. This is `panels.blood`; it rests in the list-only and grid
views, in an even grid of other panes, and beside one large pane.

Double-click a file that is open already and it opens in its usual app. The button with that app's icon does the same, and
the arrow beside it lists other apps. The one you pick there becomes the usual one for that kind of file. When another app
saves the file, Vein shows it again.

Word, Excel and PowerPoint files show their words there, and search
finds those words too. Opened in a pane, they are drawn by the editor's own page without its tools (`look_at` in
`edit.blood`): nothing in it can change, the pencil turns the same page into the editor, and one page serves
whichever file is opened next. Files over 50 MB, files the page refuses, and a Windows without Chromium get the
system's own preview. The same page also draws OpenDocument slides, e-mail (EML and Outlook MSG, which the editor changes), Visio drawings (`editor/src/flow.ts`, which also edits them),
fonts, SVG, AVIF, JPEG XL, OpenEXR and icons, and on Windows the Word, Excel and PowerPoint files of
older programs (`editor/src/view.ts`). An SVG is edited as text. A Windows PC without Chromium offers to
fetch it when such a file is opened and the system has nothing to show it with. EPUB books open a page at a time and remember the page. Photoshop files, camera raw
files, HDR and DDS open as pictures, and STL, OBJ, PLY, glTF, Blender (`blend.blood`) and FBX (`fbx.blood`) files as models
you turn by dragging. A .blend is read without Blender: every version since 2.4, with places, parents, colors, mirrors, rows of
copies, rounding and posed bones. Thickness, geometry nodes, text, curves and pictures on a surface are not drawn; a scene without
any mesh shows the small picture Blender saved with it. Models over 16 MB are read beside the window (`heavy.blood`), and very large
ones turn as a coarser copy. Zip, 7z, tar,
iso and other archives open like folders. On a Mac, MKV films play straight from the file: Vein writes the index
the Mac's player needs in memory and copies nothing (`native/mkv.c`). WebM and Ogg fall back to WebKit. A PDF's first page is drawn by a short-lived `Vein.exe --pdf`, so a damaged one costs a
picture and never the window. Search does not read inside PDFs yet.

What Windows or the Mac cannot play, Vein plays itself: Ogg, Opus, Speex, AIFF, Sun audio, MPEG-2, DVD and Ogg films, and on a
Mac Windows Media and AVI too (`play/`, built on FFmpeg). HEVC films need the system's own player.

## Other programs' file windows

With Vein running, an Open or Save window in another program brings Vein up beside it. Pick in Vein, press
"Use", and the path is written in that window's name box. Pressing Open or Save stays with you. Programs that
draw a file window of their own are not recognised. Right-click the empty space in a folder for the switches.

## Optional downloads

Nothing here is fetched until you press the button for it.

- **Search inside pictures, film and sound, and tidy suggestions:** EmbeddingGemma 2 and d1-2B, about 2.2 GB.
  They run on this computer only, in a hidden helper that ends with Vein.
- **Talking:** the speech model, 35 MB.
- **Web pages:** Chromium, 181 MB to fetch and about 370 MB on disk. While pages are in use Vein looks once a
  day for a newer build and changes over at the next start. This build has no H.264, AAC or Widevine, so some
  video sites and Netflix will not play.

## The Photos library

On a Mac, `Photos Library.photoslibrary` opens as pictures, a folder for each year, newest first. macOS asks once
whether Vein may see your photos. Vein only reads the library (`native/photos.h`): what you see are clones in Vein's
own folder, which take no room and go when Vein closes. Edited pictures show with their edits. Hidden and deleted
ones stay out. A picture that is only in iCloud shows as the small copy on the Mac, if there is one. A library on
another disk than the home folder does not open yet.

## Archives

zip, 7z, rar, tar, iso, cab and their relatives open like folders, archives inside archives too. The system's
own `tar` unpacks them into a folder of Vein's own, in a cage that can write nowhere else, and Vein clears that
folder when it closes. What you
change in there (new, renamed, moved, deleted or edited files) goes back into the archive a moment later, and Vein
waits for that before it closes. Everything that did not change is taken over from the old archive as it was
(`native/repack.h`, `native/keeper.h`). One undo after the next start brings the archive from before back. Nothing can
write rar, lha or cab, so changes in those are saved as a zip beside them. A disc image that computers start from, and
an archive of which only part could be read, are never written. Archives with a password do not open yet.
`python3 ci/archives.py` checks every kind.

## Programs and unknown files

Vein goes by what a file really is, so a picture with the wrong ending still opens as a picture. Before it
starts a program that came from the internet, or one named to look like something else, it asks once.

## Agents

An agent can do what a person can in Vein. Add it as an MCP server:

```bash
claude mcp add vein -- "C:\path\to\Vein.exe" --mcp
```

or call one tool from a command line: `Vein.exe --tell open path=C:\Users`.

Vein asks before it lets a new program in, and asks again for each delete, move, rename, program start and
form that sends something, and each time an agent wants the microphone on. Blurred files stay closed to agents unless you allow them.

## Tests

- `blood test`: the logic.
- `ci/odd_files.py` makes a folder of broken, empty, huge and oddly named files; `ci/odd_run.py` opens each one.
- `ci/pc.ps1` tries the finished program on a real Windows PC, on a hidden desktop, with made-up files only.

## License

[MIT](LICENSE), the drawings of the reaper and the slime included. What Vein is built from, and the licenses of those parts: [licenses](licenses/README.md).
