#Requires -RunAsAdministrator
[CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'High')]
param()
$ErrorActionPreference = 'Stop'
$exe = Join-Path $env:ProgramFiles 'AirPodsSettingsService\WPods.Service.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw 'Der von diesem Projekt installierte Dienst wurde nicht gefunden.' }
if (-not $PSCmdlet.ShouldProcess('Bluetooth', 'Adapterübernahme beenden und den Windows-Treiber wiederherstellen')) { return }
$service = Get-Service -Name 'WPodsService' -ErrorAction SilentlyContinue
if ($service) {
    Set-Service -Name 'WPodsService' -StartupType Disabled
    Stop-Service -Name 'WPodsService'
}
& $exe --restore-native
if ($LASTEXITCODE -ne 0) { throw 'Die Wiederherstellung ist fehlgeschlagen. Nicht erneut übernehmen; den Adapterzustand prüfen.' }
Write-Host 'Übernahme deaktiviert und nativer Windows-Treiber wiederhergestellt. Der USB/IP-Treiber bleibt für andere Programme installiert.'
