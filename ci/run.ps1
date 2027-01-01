# Runs Vein.exe on a real desktop and takes pictures of the screen.
$ErrorActionPreference = 'Continue'
$out = Resolve-Path out
$exe = Join-Path $out 'Vein.exe'
if (-not (Test-Path $exe)) { Write-Host 'No program to run.'; exit 1 }
# Windows Server leaves out the part that plays sound and film. Ordinary Windows has it.
try { Install-WindowsFeature Server-Media-Foundation | Out-String | Write-Host } catch { Write-Host $_ }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public class Dpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[Dpi]::SetProcessDPIAware() | Out-Null

function Shot($name) {
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $m = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    [System.Drawing.Graphics]::FromImage($m).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $m.Save((Join-Path $out "$name.png"))
}

function Try-Vein($name, $steps, $seconds) {
    Write-Host "== $name"
    $report = Join-Path $out "$name.txt"
    $p = Start-Process $exe -ArgumentList "--demo `"$steps;wait $seconds;report $report;wait 2;quit`" `"$samples`"" -PassThru
    Start-Sleep -Seconds ($seconds + 4)
    Shot $name
    if (-not $p.WaitForExit(30000)) { Write-Host 'Did not close.'; $p.Kill() }
    Write-Host "exit code $($p.ExitCode)"
    if (Test-Path $report) { Get-Content $report | Write-Host } else { Write-Host 'No report.' }
}

$samples = Join-Path $env:TEMP 'samples'
Copy-Item -Recurse -Force ci/samples $samples
Try-Vein 'folder' "wait 1" 3
Try-Vein 'video' "split;go $samples\clip.mp4" 7
Try-Vein 'pdf' "split;go $samples\letter.pdf" 8
Try-Vein 'app' "split;go C:\Windows\System32\notepad.exe;open" 9
Try-Vein 'mixed' "split;go $samples\clip.mp4;below;go C:\Windows\System32\charmap.exe;open" 9
