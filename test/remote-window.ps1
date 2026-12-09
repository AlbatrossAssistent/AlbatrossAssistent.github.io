# Exercise the window manager using a disposable window. The PC's display mode stays the same.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type -Path (Join-Path $PSScriptRoot '../host/remote-windows.cs') -ReferencedAssemblies System.Drawing,System.Core
$type = [Albatross.Remote.DesktopWindows]
$type::PhysicalPixels()
$internal = [Reflection.BindingFlags]'Static,NonPublic'
$clamp = $type.GetMethod('Clamp', $internal)
$work = [Drawing.Rectangle]::new(-1024, -120, 1024, 728)
$oversize = [Drawing.Rectangle]::new(-300, 500, 1400, 900)
if ($clamp.Invoke($null, @($oversize, $work, $true)) -ne $work) { throw 'Resizable window did not fit the work area.' }
$fixed = [Drawing.Rectangle]::new($work.Location, $oversize.Size)
if ($clamp.Invoke($null, @($oversize, $work, $false)) -ne $fixed) { throw 'Fixed-size window lost its size or title bar.' }
if (![Environment]::UserInteractive) { return }
$screen = [System.Windows.Forms.Screen]::PrimaryScreen
if (!$screen) { return }
$area = $screen.WorkingArea
$form = New-Object System.Windows.Forms.Form
try {
    $form.Text = 'Albatross window test ' + [Guid]::NewGuid()
    $form.ShowInTaskbar = $false
    $form.Opacity = 0.02
    $form.StartPosition = 'Manual'
    $form.Bounds = [Drawing.Rectangle]::new($area.Left + 40, $area.Top + 35, 240, 160)
    $form.Show()
    $initial = $form.Bounds
    $windows = @($type.GetMethod('OnDisplay', $internal).Invoke($null, @($screen.DeviceName)))
    $target = $windows | Where-Object title -CEQ $form.Text
    if (!$target) { throw 'Fixture missing from the monitor.' }
    $offscreen = [Drawing.Point]::new([System.Windows.Forms.SystemInformation]::VirtualScreen.Right + 200, $area.Bottom + 100)
    $form.Location = $offscreen
    if ($area.IntersectsWith($form.Bounds)) { throw 'Fixture must start outside the screen.' }
    $argsFit = [object[]]::new(2)
    $argsFit[0] = $screen.DeviceName
    $argsFit[1] = [Albatross.Remote.DesktopWindows+AppWindow[]]@($target)
    $type.GetMethod('AfterFit', $internal).Invoke($null, $argsFit)
    if (!$area.Contains($form.Bounds)) { throw 'Fit left the fixture outside the screen.' }
    $type.GetMethod('AfterRestore', $internal).Invoke($null, @($screen.DeviceName))
    if ($form.Bounds -ne $initial) { throw 'The original window position was lost.' }
    $form.Location = $offscreen
    $type::BringHere($target.key, $screen.DeviceName)
    if (!$area.Contains($form.Bounds)) { throw 'Bring here left the fixture outside the screen.' }
    $form.Location = $offscreen
    $type.GetMethod('AfterFit', $internal).Invoke($null, $argsFit)
    $form.Location = [Drawing.Point]::new($area.Left + 60, $area.Top + 75)
    $moved = $form.Bounds
    $type.GetMethod('AfterRestore', $internal).Invoke($null, @($screen.DeviceName))
    if ($form.Bounds -ne $moved) { throw 'Restore overrode a subsequent user move.' }
    $form.Close()
    try { $type::BringHere($target.key, $screen.DeviceName); throw 'Accepted a stale window.' }
    catch [System.Management.Automation.MethodInvocationException] { if ($_.Exception.InnerException.Message -notmatch 'closed') { throw } }
} finally { $form.Dispose() }
