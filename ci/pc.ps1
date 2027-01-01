# Tries Vein on a real PC without getting in the way: Vein runs on a desktop of its own that nobody
# sees, so it takes no focus, keys or mouse. It is driven through its agent door, and its pictures
# are of its own window only. Everything it opens, moves or deletes is a made-up file from pc.zip.
#   powershell -ExecutionPolicy Bypass -File pc.ps1        (Vein.exe and pc.zip beside it)
param([switch]$Keep)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $here 'out'; $files = Join-Path $here 'odd'; $exe = Join-Path $here 'Vein.exe'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory $out | Out-Null
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class Hidden {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SI { public int cb; public string r, desk, title; public int x, y, xs, ys, xc, yc, fill, flags; public short show, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktopW(string n, IntPtr a, IntPtr b, int f, uint access, IntPtr s);
  [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr d, Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string dir, ref SI si, out PI pi);
  static IntPtr desk;
  public static int Start(string exe, string args) {
    if (desk == IntPtr.Zero) desk = CreateDesktopW("VeinTest", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    if (desk == IntPtr.Zero) throw new Exception("no desktop: " + Marshal.GetLastWin32Error());
    SI si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); si.desk = "VeinTest"; PI pi;
    if (!CreateProcessW(exe, new StringBuilder("\"" + exe + "\" " + args), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) throw new Exception("no start: " + Marshal.GetLastWin32Error());
    return pi.pid;
  }
  public static int[] Owners() { var s = new HashSet<int>(); EnumDesktopWindows(desk, (h, l) => { int p; GetWindowThreadProcessId(h, out p); if (IsWindowVisible(h)) s.Add(p); return true; }, IntPtr.Zero); var a = new int[s.Count]; s.CopyTo(a); return a; }
  public static void Close(int pid) { EnumDesktopWindows(desk, (h, l) => { int p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) PostMessageW(h, 0x10, IntPtr.Zero, IntPtr.Zero); return true; }, IntPtr.Zero); }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  // The file window a program shows, with OK pressed when asked.
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr h, int id);
  public static bool Box(int pid, bool ok, bool twice = false) { bool hit = false; EnumDesktopWindows(desk, (h, l) => { int p; GetWindowThreadProcessId(h, out p); var s = new StringBuilder(64); GetClassNameW(h, s, 64); if (p == pid && s.ToString() == "#32770" && IsWindowVisible(h)) { hit = true; if (ok) { IntPtr b = GetDlgItem(h, 1); PostMessageW(h, 0x111, new IntPtr(1), b); if (twice) PostMessageW(b, 0xF5, IntPtr.Zero, IntPtr.Zero); } } return true; }, IntPtr.Zero); return hit; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeoutW(IntPtr h, uint m, IntPtr w, StringBuilder l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Each e, IntPtr l);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
  // What stands in the edit boxes of a program's file window, with their ids.
  public static string Text(int pid) { var o = new StringBuilder(); EnumDesktopWindows(desk, (h, l) => { int p; GetWindowThreadProcessId(h, out p); var c = new StringBuilder(64); GetClassNameW(h, c, 64); if (p == pid && c.ToString() == "#32770") EnumChildWindows(h, (k, z) => { GetClassNameW(k, c, 64); if (c.ToString() == "Edit" && IsWindowVisible(k)) { var t = new StringBuilder(600); IntPtr r; SendMessageTimeoutW(k, 0xD, new IntPtr(599), t, 2, 1000, out r); o.Append("[" + GetDlgCtrlID(k) + ": " + t + "]"); } return true; }, IntPtr.Zero); return true; }, IntPtr.Zero); return o.ToString(); }
  public static string Titles(int pid) { var o = new StringBuilder(); EnumDesktopWindows(desk, (h, l) => { int p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var t = new StringBuilder(200); GetWindowTextW(h, t, 200); o.Append("[" + t + "]"); } return true; }, IntPtr.Zero); return o.ToString(); }
  public static void Done() { CloseDesktop(desk); }
}
'@
$script:n = 0; $script:bad = 0; $script:slow = 0
function Say($t) { $t; Add-Content -Encoding UTF8 (Join-Path $out 'report.txt') $t }
function Ask($method, $with) {
    $script:n++
    $b = [Text.Encoding]::UTF8.GetBytes((@{ jsonrpc = '2.0'; id = $script:n; method = $method; params = $with } | ConvertTo-Json -Compress -Depth 6) + "`n")
    $script:door.StandardInput.BaseStream.Write($b, 0, $b.Length); $script:door.StandardInput.BaseStream.Flush()
    $read = $script:door.StandardOutput.ReadLineAsync()
    if (-not $read.Wait(60000)) { throw "no answer in a minute to $method $($with | ConvertTo-Json -Compress -Depth 6)" }
    if ($null -eq $read.Result) { throw "Vein went away at $method $($with | ConvertTo-Json -Compress -Depth 6)" }
    $read.Result
}
function Call($tool, $with = @{}) {
    $w = [Diagnostics.Stopwatch]::StartNew(); $r = (Ask 'tools/call' @{ name = $tool; arguments = $with }) | ConvertFrom-Json
    $c = $r.result.content[0]
    if ("$($c.text)".StartsWith("Waiting for the person's yes")) { throw "Vein asks for a yes at $tool, so it is not using the test's own settings" }
    [pscustomobject]@{ bad = [bool]$r.result.isError; text = [string]$c.text; data = $c.data; ms = $w.ElapsedMilliseconds }
}
function Short($r) { $t = $r.text; if ($t.Length -gt 260) { $t = $t.Substring(0, 260) }; "$(if ($r.bad) { 'BAD ' })$($r.ms) ms  $t" }
function Shot($name) { $r = Call 'picture'; if ($r.data) { [IO.File]::WriteAllBytes((Join-Path $out "$name.png"), [Convert]::FromBase64String($r.data)) } else { Say "no picture ${name}: $($r.text)" } }
function Pane($path) { $j = (Call 'look').text | ConvertFrom-Json; foreach ($p in $j.tabs[$j.active_tab].panes) { if ($p.path -eq $path) { return ($p | ConvertTo-Json -Compress) } }; 'not in any pane' }

Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path $files) { Remove-Item -LiteralPath "\\?\$files" -Recurse -Force }
[IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $here 'pc.zip'), $files)
$home2 = Join-Path $out 'settings'; New-Item -ItemType Directory $home2 | Out-Null
[IO.File]::WriteAllText((Join-Path $home2 'settings.txt'), "agent=Vein test`nagent_careful=false`nagent_covered=true`nstrip=true`n")
foreach ($p in 'letter.pdf', 'coffee.pdf', 'notes.md') {
    $i = New-Object Diagnostics.ProcessStartInfo $exe, "--pdf 480 `"$files\good\$p`""; $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.RedirectStandardOutput = $true
    $w = [Diagnostics.Stopwatch]::StartNew(); $c = [Diagnostics.Process]::Start($i); $m = New-Object IO.MemoryStream; $c.StandardOutput.BaseStream.CopyTo($m); $null = $c.WaitForExit(9000)
    $b = $m.ToArray(); $seen = 0; for ($k = 3; $k -lt $b.Length; $k += 400) { if ($b[$k] -gt 0) { $seen++ } }
    Say "pdf helper $p`: $($b.Length) bytes, $seen of $([math]::Floor($b.Length / 400)) dots filled, middle $($b[460800 + 960]),$($b[460800 + 961]),$($b[460800 + 962]), code $($c.ExitCode), $($w.ElapsedMilliseconds) ms"
}
$env:VEIN_HOME = $home2; $env:VEIN_NO_START = '1'
$began = Get-Date; $free = (Get-PSDrive C).Free
$vein = [Hidden]::Start($exe, "--size 1240x800 `"$files\good`"")
$proc = Get-Process -Id $vein; $null = $proc.Handle
try {
    for ($t = 0; $t -lt 60 -and -not ([Hidden]::Owners() -contains $vein); $t++) { Start-Sleep -Milliseconds 500 }
    Say "window up after $([math]::Round(((Get-Date) - $began).TotalSeconds, 1)) s"; Start-Sleep 2
    $i = New-Object Diagnostics.ProcessStartInfo $exe, '--mcp'
    $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true; $i.StandardOutputEncoding = [Text.Encoding]::UTF8
    $script:door = [Diagnostics.Process]::Start($i)
    $hello = Ask 'initialize' @{ protocolVersion = '2025-06-18'; clientInfo = @{ name = 'Vein test'; version = '1' } }
    if ($hello -match '"error"') { throw "Vein did not understand the first words: $hello" }
    Say "look      $(Short (Call 'look'))"
    Start-Sleep 2; Shot '1-list-and-thumbnails'
    Say "grid      $(Short (Call 'act' @{ action = 'grid' }))"; Start-Sleep 2; Shot '2-grid'; $null = Call 'act' @{ action = 'grid' }
    foreach ($f in @('whole clip.mp4', 'whole tone.mp3', 'letter.pdf', 'trip.docx', 'whole IMG_4101.jpg', 'wood.csv', 'notes.md')) {
        $p = Join-Path "$files\good" $f; $o = Call 'open' @{ path = $p; where = 'right' }
        if ($f -match 'mp') { $null = Call 'play' @{ volume = 0 } }
        Start-Sleep 3; Say "$f   $($o.ms) ms  $(Pane $p)"; Shot "3-$($f -replace '\W', '-')"
        $null = Call 'act' @{ action = 'close_pane' }
    }
    $p = 'C:\Windows\System32\charmap.exe'; $o = Call 'open' @{ path = $p; where = 'right' }; Start-Sleep 5
    Say "app       $(Short $o)"; $null = Call 'act' @{ action = 'open' }; Start-Sleep 5; Say "app       $(Pane $p)"; Shot '4-app'
    $null = Call 'act' @{ action = 'close_pane' }; Start-Sleep 1
    Say "charmap left running here: $(@(Get-Process charmap -ErrorAction SilentlyContinue).Count)"
    $null = Call 'pick' @{ names = @('coffee.pdf') }; Start-Sleep 2; Shot '4-side-pdf'
    $null = Call 'pick' @{ names = @('trip.docx') }; Start-Sleep 1; Shot '4-side-word'
    $null = Call 'pick' @{ names = @('whole IMG_4101.jpg') }; $null = Call 'act' @{ action = 'blur' }; Start-Sleep 2; Shot '5-blurred'; $null = Call 'act' @{ action = 'blur' }
    foreach ($q in @('IMG_4101', 'walnut', 'something about trees')) { $r = Call 'search' @{ query = $q; folder = "$files\good" }; Say "search '$q'  $(Short $r)" }
    $null = Call 'act' @{ action = 'cancel' }
    $r = Call 'open' @{ path = 'https://example.com/'; where = 'right' }; Start-Sleep 2; Say "web       $(Pane 'https://example.com/')"; Shot '6-web'
    $null = Call 'act' @{ action = 'close_pane' }

    # Another program's file windows: Vein fills them in, then this script presses the button itself.
    $asker = Join-Path $out 'ask.ps1'; $said = Join-Path $out 'said.txt'; $shell = "$PSHOME\powershell.exe"
    [IO.File]::WriteAllText($asker, @'
param($Kind, $Said)
Add-Type -AssemblyName System.Windows.Forms
if ($Kind -eq 'folder') {
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] public interface IItem { void Bind(); void Parent(); void Name(uint how, [MarshalAs(UnmanagedType.LPWStr)] out string n); }
[ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] public interface IDlg { [PreserveSig] int Show(IntPtr o); void a(); void b(); void c(); void d(); void e(); void SetOptions(uint o); void GetOptions(out uint o); void f(); void g(); void h(); void i(); void j(); void k(); void l(); void m(); void n(); void GetResult(out IItem i); }
[ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] public class Dlg { }
public class Pick { public static string Go() { var d = (IDlg)new Dlg(); d.SetOptions(0x20 | 0x40); if (d.Show(IntPtr.Zero) != 0) return "cancelled"; IItem i; d.GetResult(out i); string s; i.Name(0x80058000, out s); return s; } }
"@
    $r = [Pick]::Go()
} else {
    if ($Kind -eq 'save') { $d = New-Object Windows.Forms.SaveFileDialog; $d.FileName = 'report.txt' } else { $d = New-Object Windows.Forms.OpenFileDialog; $d.Multiselect = $true }
    $r = if ($d.ShowDialog() -eq 'OK') { $d.FileNames -join '|' } else { 'cancelled' }
}
if (-not $r) { $r = "nothing: $($Error[0])" }
[IO.File]::WriteAllText($Said, $r)
'@)
    foreach ($kind in 'open', 'save', 'folder') {
        if (Test-Path $said) { Remove-Item $said }
        $askId = [Hidden]::Start($shell, "-NoProfile -Sta -ExecutionPolicy Bypass -File `"$asker`" $kind `"$said`"")
        for ($t = 0; $t -lt 40 -and -not [Hidden]::Box($askId, $false); $t++) { Start-Sleep -Milliseconds 500 }
        Start-Sleep 2; $j = (Call 'look').text | ConvertFrom-Json; Say "$kind window: Vein says $($j.wanted | ConvertTo-Json -Compress)"
        $null = Call 'open' @{ path = "$files\good"; where = 'here' }
        if ($kind -eq 'open') { $null = Call 'pick' @{ names = @('walk.txt', 'sunset 2.jpg') } }
        Start-Sleep 1; if ($kind -eq 'open') { Shot '7-open-window' }
        $r = Call 'act' @{ action = 'use_file' }; Start-Sleep 1; $j = $r.text | ConvertFrom-Json; Say "$kind window: use_file says $($j.note) $($r.bad); name box: $([Hidden]::Text($askId))"
        $before = Test-Path $said; $null = [Hidden]::Box($askId, $true, $kind -eq 'folder')
        for ($t = 0; $t -lt 16 -and -not (Test-Path $said); $t++) { Start-Sleep -Milliseconds 500 }
        if (-not (Test-Path $said)) { Say "$kind window: still open $([Hidden]::Box($askId, $false)), name box: $([Hidden]::Text($askId)), windows: $([Hidden]::Titles($askId))"; $null = [Hidden]::Box($askId, $true, $true); Start-Sleep 3 }
        Say "$kind window: answered on its own: $before; got: $(if (Test-Path $said) { [IO.File]::ReadAllText($said) } else { 'nothing' })"
        $q = Get-Process -Id $askId -ErrorAction SilentlyContinue; if ($q -and -not $q.WaitForExit(3000)) { $q.Kill() }
    }

    # Changing files, in a folder of made-up ones.
    $work = Join-Path $files 'work'; New-Item -ItemType Directory "$work\in", "$work\to" | Out-Null; $wrong = 0
    $names = @(Get-ChildItem -LiteralPath "$files\names" -File -Force | ForEach-Object Name)
    foreach ($name in $names) {
        $from = "$work\in\$name"; [IO.File]::WriteAllText($from, $name)
        $r1 = Call 'transfer' @{ paths = @($from); to = "$work\to" }; $r2 = Call 'rename' @{ path = $from; name = 'plain.txt' }; $r3 = Call 'rename' @{ path = "$work\in\plain.txt"; name = $name }
        $r4 = Call 'transfer' @{ paths = @($from); to = "$work"; move = $true }
        if (-not ([IO.File]::Exists("$work\to\$name") -and [IO.File]::Exists("$work\$name") -and -not [IO.File]::Exists($from))) { $wrong++; Say "FILES WRONG '$name': $($r1.text) $($r2.text) $($r3.text) $($r4.text)" }
    }
    Say "copy, rename twice and move: $($names.Count) names, $wrong wrong"
    [IO.File]::WriteAllText("$work\case.txt", 'c'); $r = Call 'rename' @{ path = "$work\case.txt"; name = 'CASE.txt' }; Say "case only: $($r.text) now $((Get-ChildItem $work -Filter case.txt).Name)"
    $r = Call 'transfer' @{ paths = @("$work"); to = "$($work.ToUpper())\TO"; move = $true }; Say "folder into itself: $($r.text)"
    [IO.File]::WriteAllText("$work\vein test file.txt", 'x'); $r = Call 'delete' @{ paths = @("$work\vein test file.txt") }; Say "to the bin: $($r.text) gone: $(-not (Test-Path "$work\vein test file.txt"))"

    # Every awkward file, opened and read.
    $calls = 0
    foreach ($d in @($files) + [IO.Directory]::GetDirectories($files, '*', 'AllDirectories')) {
        $r = Call 'open' @{ path = $d }; $calls++; if ($r.bad) { $script:bad++; Say "NOT SHOWN $d $($r.text)" }; if ($r.ms -gt 2500) { $script:slow++; Say "SLOW $($r.ms) ms $d" }
        $all = [IO.Directory]::GetFiles($d); if ($all.Count -gt 500) { $all = $all[0..2] }
        foreach ($f in $all) {
            foreach ($t in 'open', 'read') {
                $r = Call $t @{ path = $f }; $calls++
                if ($t -eq 'open' -and $r.bad) { $script:bad++; Say "NOT SHOWN $f $($r.text)" }
                if ($r.ms -gt 2500) { $script:slow++; Say "SLOW $t $($r.ms) ms $f" }
            }
        }
    }
    Say "awkward files: $calls calls, $script:bad not shown, $script:slow slow"
    $proc.Refresh(); Say "memory MB: $([math]::Round($proc.WorkingSet64 / 1MB)) now, $([math]::Round($proc.PeakWorkingSet64 / 1MB)) at most; processor seconds: $([math]::Round($proc.TotalProcessorTime.TotalSeconds))"
} catch { Say "STOPPED: $_" } finally {
    if ($script:door) { try { $script:door.StandardInput.Close() } catch {}; if (-not $script:door.WaitForExit(4000)) { $script:door.Kill() } }
    [Hidden]::Close($vein)
    if (-not $proc.WaitForExit(10000)) { Say 'did not close by itself'; $proc.Kill(); $null = $proc.WaitForExit(3000) }
    Say "Vein ended with code $($proc.ExitCode)"
    foreach ($left in [Hidden]::Owners()) { $l = Get-Process -Id $left -ErrorAction SilentlyContinue; if ($l) { Say "left on the test desktop: $($l.ProcessName)"; if ($l.ProcessName -eq 'charmap') { $l.Kill() } } }
    Start-Sleep 2
    if ($proc.ExitCode -ne 0) { foreach ($e in Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = $began } -ErrorAction SilentlyContinue | Where-Object { $_.Message -match 'Vein' }) { Say "event: $($e.Message)" } }
    foreach ($q in Get-Process WINWORD, EXCEL, POWERPNT, prevhost, Vein -ErrorAction SilentlyContinue) { if ($q.StartTime -gt $began) { Say "still running: $($q.ProcessName) $($q.Id)" } }
    [Hidden]::Done()
    if (-not $Keep) { try { [IO.Directory]::Delete("\\?\$files", $true) } catch { try { [IO.Directory]::Delete($files, $true) } catch { Say "test files not removed: $_" } } }
}
Say "C: free space changed by $([math]::Round(((Get-PSDrive C).Free - $free) / 1MB)) MB"
Say "Windows $([Environment]::OSVersion.Version), C: free GB $([math]::Round((Get-PSDrive C).Free / 1GB, 1))"
