# Builds the sign-in screen service (SigninScreen.cs). -Test: the copy test/signin-screen.js uses, which never presses anything; not shipped.
param([Parameter(Mandatory=$true)][string]$Destination, [switch]$Test)
$ErrorActionPreference = 'Stop'
[void][IO.Directory]::CreateDirectory($Destination)
$csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$options = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/r:System.ServiceProcess.dll', '/r:System.Drawing.dll', '/r:System.Core.dll')
if ($Test) { $options += '/define:TEST' }
& $csc @options "/out:$(Join-Path $Destination 'MoonbaseSignin.exe')" (Join-Path $PSScriptRoot 'SigninScreen.cs')
exit $LASTEXITCODE
