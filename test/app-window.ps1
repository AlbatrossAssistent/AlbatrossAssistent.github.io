# One app's window fitted to another device (the VS Code tool), tried on a disposable window: found by its process and title,
# given a phone's and then a tablet's shape, and put back where it was. Your own windows are not touched.
#   powershell -NoProfile -ExecutionPolicy Bypass -File test/app-window.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type -Path (Join-Path $PSScriptRoot '../host/remote-windows.cs') -ReferencedAssemblies System.Drawing,System.Core
$Win = [Albatross.Remote.DesktopWindows]
$Win::PhysicalPixels()
if ($Win::FindApp('powershell', 'no window has this title 7f3a') -ne '') { throw 'Found a window that does not exist.' }
if (![Environment]::UserInteractive) { 'skipped: no desktop'; return }

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Moonbase app window test'; $form.StartPosition = 'Manual'; $form.Location = New-Object Drawing.Point(40, 40); $form.Size = New-Object Drawing.Size(500, 300)
$form.Show(); [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 300
try {
  $proc = (Get-Process -Id $PID).ProcessName
  $key = $Win::FindApp($proc, 'Moonbase app window test')
  if (!$key) { throw 'The test window was not found.' }
  $before = $Win::AppRect($key).Split(',')
  function Check($w, $h, $name) {
    $r = $Win::FitApp($key, $w, $h).Split(','); [System.Windows.Forms.Application]::DoEvents()
    $ratio = [double]$r[2] / [double]$r[3]; $want = $w / $h
    if ([Math]::Abs($ratio - $want) -gt 0.03) { throw "$name shape: $($r[2])x$($r[3]) is not $w x $h" }
    $screen = [System.Windows.Forms.Screen]::FromPoint((New-Object Drawing.Point([int]$r[0], [int]$r[1])))
    if ([int]$r[3] -lt $screen.WorkingArea.Height * 0.9 -and [int]$r[2] -lt $screen.WorkingArea.Width * 0.9) { throw "$name is not as large as the screen allows: $($r[2])x$($r[3])" }
    "ok   $name  $($r[2])x$($r[3]) at $($r[0]),$($r[1])  dpi $($r[4])"
  }
  Check 412 860 'phone'
  Check 1180 820 'tablet'
  $n = $Win::GiveBack(); [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 200
  $after = $Win::AppRect($key).Split(',')
  if ($n -ne 1) { throw "GiveBack gave back $n windows" }
  if (($before[0..3] -join ',') -ne ($after[0..3] -join ',')) { throw "Not back where it was: $($before[0..3] -join ',') -> $($after[0..3] -join ',')" }
  'ok   back where it was'
} finally { $form.Close() }
