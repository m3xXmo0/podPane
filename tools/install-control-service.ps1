#Requires -RunAsAdministrator
[CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'High')]
param([switch]$EnableBluetoothTakeover)

$ErrorActionPreference = 'Stop'
if (-not $EnableBluetoothTakeover) {
    throw 'Keine Änderung durchgeführt. Die Installation benötigt eine ausdrückliche Freigabe für die Bluetooth-Adapterübernahme (-EnableBluetoothTakeover).'
}
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$source = Join-Path $root '.build\control-service'
$installer = Join-Path $root '.build\deps\USBip-0.9.8.1-x64.exe'
$target = Join-Path $env:ProgramFiles 'AirPodsSettingsService'
$expected = '38CAD6D4432B52D5BB9409D9AD03B72FDFFC4ADA4CD3A48FBECA1A2752A8518A'
if (Get-Service -Name 'WPodsService' -ErrorAction SilentlyContinue) {
    throw 'Ein WPods-Dienst ist bereits installiert. Er wird von diesem Skript nicht überschrieben.'
}
if (-not (Test-Path -LiteralPath (Join-Path $source 'WPods.Service.exe'))) { throw 'Zuerst tools\build-settings.ps1 ausführen.' }
if (-not (Test-Path -LiteralPath $installer) -or (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ne $expected) {
    throw 'Der geprüfte USB/IP-Installer fehlt. Zuerst native\fetch-usbip.ps1 ausführen.'
}
$adapters = @(Get-PnpDevice -Class Bluetooth -PresentOnly | Where-Object InstanceId -Like 'USB\*')
if ($adapters.Count -ne 1 -or $adapters[0].Status -ne 'OK') { throw 'Für den ersten Test ist genau ein funktionierender USB-Bluetooth-Adapter erforderlich.' }
if (-not $PSCmdlet.ShouldProcess($adapters[0].FriendlyName, 'USB/IP-Treiber installieren, korrigierten Dienst registrieren und einmalig Bluetooth übernehmen')) { return }

$backup = Join-Path $root ('.build\driver-backup\' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $backup | Out-Null
$props = Get-PnpDeviceProperty -InstanceId $adapters[0].InstanceId
$props | Select-Object KeyName, Type, Data | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $backup 'adapter-before.json') -Encoding utf8
$inf = ($props | Where-Object KeyName -eq 'DEVPKEY_Device_DriverInfPath').Data
if ($inf -match '^oem\d+\.inf$') {
    & "$env:SystemRoot\System32\pnputil.exe" /export-driver $inf $backup
    if ($LASTEXITCODE -ne 0) { throw 'Der Originaltreiber konnte nicht gesichert werden. Installation abgebrochen.' }
}

$exe = Join-Path $target 'WPods.Service.exe'
try {
    $driver = Start-Process -FilePath $installer -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-') -PassThru -Wait -WindowStyle Hidden
    if ($driver.ExitCode -notin @(0, 3010)) { throw "USB/IP-Installation fehlgeschlagen: $($driver.ExitCode)" }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    Copy-Item -Path (Join-Path $source '*') -Destination $target -Recurse -Force
    & $exe --install --no-start
    if ($LASTEXITCODE -ne 0) { throw 'Dienstregistrierung fehlgeschlagen.' }
    # During hardware validation there is deliberately no automatic takeover on the next boot.
    Set-Service -Name 'WPodsService' -StartupType Manual
    if ($driver.ExitCode -eq 3010) {
        Write-Host 'Neustart erforderlich. Der Dienst bleibt aus. Danach den ersten Start gesondert freigeben.'
        return
    }
    Start-Service -Name 'WPodsService'
    Write-Host 'Dienst gestartet. Nun Akku, Hörmodus und andere Bluetooth-Geräte prüfen. Kein automatischer Start nach Neustarts.'
    Write-Host 'Rückweg: tools\restore-bluetooth.ps1 als Administrator ausführen.'
}
catch {
    if (Get-Service -Name 'WPodsService' -ErrorAction SilentlyContinue) {
        Stop-Service -Name 'WPodsService' -ErrorAction Continue
        Set-Service -Name 'WPodsService' -StartupType Disabled -ErrorAction Continue
    }
    if (Test-Path -LiteralPath $exe) {
        & $exe --restore-native
        if ($LASTEXITCODE -ne 0) { Write-Warning 'Windows-Bluetooth konnte nicht vollständig wiederhergestellt werden. Nicht erneut übernehmen; Diagnose und gegebenenfalls vollständiges Ausschalten erforderlich.' }
    }
    throw
}
