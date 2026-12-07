$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot '.build\settings-app\AirPods.Settings.exe'
if (-not (Test-Path -LiteralPath $exe)) { & (Join-Path $PSScriptRoot 'tools\build-settings.ps1') }
Start-Process -FilePath $exe
