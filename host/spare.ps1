# The phone at home's pictures (host/spare.js): one PNG per line on stdin as "<max height> <quality> <base64>", one answer per line:
# "ok <width> <height> <1 if all black, else 0> <base64 JPEG>" or "err <message>". The width and height are the original's.
# "All black" usually means the app on screen keeps itself out of screenshots (CamAPS FX does), or the screen is off.
Add-Type -AssemblyName System.Drawing
$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
while ($true) {
  $line = [Console]::In.ReadLine(); if ($null -eq $line) { break }
  $img = $null; $bmp = $null; $g = $null
  try {
    $p = $line.Split(" ", 3)
    $bytes = [Convert]::FromBase64String($p[2])
    $img = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream(, $bytes)))
    $h = [Math]::Min([int]$p[0], $img.Height); $w = [int][Math]::Round($img.Width * $h / $img.Height)
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
    $g.DrawImage($img, 0, 0, $w, $h)
    $black = 1
    for ($y = 0; $y -lt $h -and $black; $y += [Math]::Max(1, [int]($h / 30))) {
      for ($x = 0; $x -lt $w; $x += [Math]::Max(1, [int]($w / 15))) { $c = $bmp.GetPixel($x, $y); if ($c.R + $c.G + $c.B -gt 24) { $black = 0; break } }
    }
    $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$p[1])
    $out = New-Object System.IO.MemoryStream
    $bmp.Save($out, $jpeg, $ep)
    [Console]::Out.WriteLine("ok " + $img.Width + " " + $img.Height + " " + $black + " " + [Convert]::ToBase64String($out.ToArray()))
  } catch { [Console]::Out.WriteLine("err " + ($_.Exception.Message -replace "\s+", " ")) }
  finally { if ($g) { $g.Dispose() }; if ($bmp) { $bmp.Dispose() }; if ($img) { $img.Dispose() } }
  [Console]::Out.Flush()
}
