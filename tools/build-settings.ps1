[CmdletBinding()]
param([switch]$SkipTests)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$sdk = Join-Path $root '.build\dotnet\dotnet.exe'
if (-not (Test-Path -LiteralPath $sdk)) {
    $sdk = (Get-Command dotnet -ErrorAction Stop).Source
}
$env:DOTNET_CLI_HOME = Join-Path $root '.build\dotnet-home'
$env:NUGET_PACKAGES = (Join-Path $root '.build\nuget') + '\'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
Push-Location $root
try {
    Push-Location (Join-Path $root 'ui')
    try {
        if (-not (Test-Path -LiteralPath 'node_modules')) {
            & npm.cmd ci
            if ($LASTEXITCODE -ne 0) { throw 'npm ci fehlgeschlagen.' }
        }
        & node build.mjs
        if ($LASTEXITCODE -ne 0) { throw 'UI-Build fehlgeschlagen.' }
    } finally { Pop-Location }
    & $sdk publish src/AirPods.Settings/AirPods.Settings.csproj -c Release -r win-x64 --self-contained true -o .build/settings-app -p:ControlOnlyBuild=true --nologo
    if ($LASTEXITCODE -ne 0) { throw 'App-Build fehlgeschlagen.' }
    & $sdk publish src/WPods.Service/WPods.Service.csproj -c Release -r win-x64 --self-contained true -o .build/control-service --nologo
    if ($LASTEXITCODE -ne 0) { throw 'Dienst-Build fehlgeschlagen.' }
    if (-not $SkipTests) {
        & $sdk run --project tests/AirPods.RegressionTests/AirPods.RegressionTests.csproj -c Debug -p:ControlOnlyBuild=true
        if ($LASTEXITCODE -ne 0) { throw 'Regressionstests fehlgeschlagen.' }
    }
    Write-Host "Fertig: $(Join-Path $root '.build\settings-app\AirPods.Settings.exe')"
    Write-Host 'Es wurden keine Dienste oder Treiber installiert.'
} finally { Pop-Location }
