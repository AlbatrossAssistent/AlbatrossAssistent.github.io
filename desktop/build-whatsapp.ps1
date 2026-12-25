param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
$kit = Join-Path ${env:ProgramFiles(x86)} 'Microsoft SDKs\Windows'
$importer = Get-ChildItem -LiteralPath $kit -Recurse -Filter TlbImp.exe |
    Where-Object { $_.FullName -match 'NETFX.*\\x64\\TlbImp.exe$' } |
    Sort-Object FullName -Descending | Select-Object -First 1
if (!$importer) { throw 'The Windows .NET Framework SDK is required to build the WhatsApp helper.' }
[void][IO.Directory]::CreateDirectory($Destination)
$interop = Join-Path $Destination 'Albatross.Uia.dll'
& $importer.FullName "$env:SystemRoot\System32\UIAutomationCore.dll" /silent /namespace:Albatross.Uia "/out:$interop" /machine:X64
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /target:exe /platform:x64 /optimize+ /r:System.Web.Extensions.dll /r:System.Drawing.dll "/r:$interop" "/out:$(Join-Path $Destination 'WhatsAppBridge.exe')" (Join-Path $PSScriptRoot 'WhatsAppBridge.cs') (Join-Path $PSScriptRoot 'WhatsAppMedia.cs')
exit $LASTEXITCODE
