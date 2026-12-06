# ES-RELEASE-MANAGEMENT-01 P2 — real silent-install smoke for the built NSIS installer.
#
# 0.4.0-rc.1 built, passed every static check and published, yet its installer
# exited 0 within a second without installing anything. This script runs the
# freshly built installer with /S on the CI runner's own user profile, proves the
# install actually happened (executable, package, uninstaller, HKCU registration,
# managed Add-on marker, HKCU autostart), then uninstalls quietly and proves the
# removal. It fails closed on any missing evidence. Nothing is published.
param(
  [string]$ReleaseDir = 'release'
)

$ErrorActionPreference = 'Stop'

$desktopRoot = Split-Path -Parent $PSScriptRoot
$version = (Get-Content (Join-Path $desktopRoot 'package.json') -Raw | ConvertFrom-Json).version
$installer = Join-Path (Join-Path $desktopRoot $ReleaseDir) "E-Shop-Desktop-Setup-$version.exe"
if (!(Test-Path -LiteralPath $installer -PathType Leaf)) {
  throw "installer missing: $installer"
}

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\E-Shop Desktop'
$exe = Join-Path $installDir 'E-Shop Desktop.exe'
if (Test-Path -LiteralPath $exe) {
  throw "pre-existing E-Shop Desktop install at $installDir; the smoke needs a clean user profile"
}

function Get-DesktopRegistration {
  Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'E-Shop Desktop*' } |
    Select-Object -First 1
}

$started = Get-Date
$install = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
$seconds = [int]((Get-Date) - $started).TotalSeconds
Write-Output "silent install exit code: $($install.ExitCode) (${seconds}s)"
if ($install.ExitCode -ne 0) {
  throw "silent install failed with exit code $($install.ExitCode)"
}

if (!(Test-Path -LiteralPath $exe -PathType Leaf)) {
  throw "installer exited 0 but did not install: $exe is missing (0.4.0-rc.1 regression)"
}
foreach ($relative in @('resources\app.asar', 'Uninstall E-Shop Desktop.exe')) {
  $path = Join-Path $installDir $relative
  if (!(Test-Path -LiteralPath $path -PathType Leaf)) {
    throw "installed tree is incomplete: $path is missing"
  }
}

$registration = Get-DesktopRegistration
if (-not $registration) {
  throw 'no HKCU uninstall registration for E-Shop Desktop'
}
if ($registration.DisplayVersion -ne $version) {
  throw "registered DisplayVersion '$($registration.DisplayVersion)' does not match package version '$version'"
}
Write-Output "registered: $($registration.DisplayName) ($($registration.DisplayVersion))"

$providerEntry = Join-Path $installDir 'resources\eshop-windows-provider\dist\index.js'
if (!(Test-Path -LiteralPath $providerEntry -PathType Leaf)) {
  throw "required Windows Provider resource was not installed: $providerEntry"
}

# The Network Print Add-on is an optional component: a package that bundles the
# payload must leave the managed marker; a Desktop-only package must install no
# Add-on and must not mark one as installed.
$bundledAddon = Join-Path (Join-Path $desktopRoot $ReleaseDir) 'win-unpacked\resources\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe'
$marker = Get-ItemProperty 'HKCU:\Software\E-Shop\Desktop\NetworkPrintAddon' -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $bundledAddon -PathType Leaf) {
  Write-Output 'package type: Desktop + bundled Network Print Add-on'
  if (-not $marker -or $marker.Managed -ne 'true') {
    throw 'managed Network Print Add-on marker was not written; customInstall did not complete'
  }
} else {
  Write-Output 'package type: Desktop-only (no Add-on payload bundled)'
  if (Test-Path -LiteralPath (Join-Path $installDir 'resources\network-print-addon')) {
    throw 'Desktop-only package unexpectedly installed an Add-on payload'
  }
  if ($marker) {
    throw 'Desktop-only package must not create the managed Add-on marker'
  }
}
$autostart = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).'E-Shop Desktop'
if (-not $autostart) {
  throw 'HKCU autostart entry for E-Shop Desktop was not written'
}
Write-Output "autostart: $autostart"

$uninstaller = Join-Path $installDir 'Uninstall E-Shop Desktop.exe'
# `_?=<dir>` makes the NSIS uninstaller run in place instead of copying itself to %TEMP%
# and exiting 0 immediately, so -Wait really waits and the exit code is the uninstaller's own
# (same idiom as installer.nsh's prior-version handoff). The uninstaller then cannot delete
# itself; the leftover exe/directory is removed below after verification.
$uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/currentuser', '/S', "_?=$installDir" -PassThru -Wait
Write-Output "quiet uninstall exit code: $($uninstall.ExitCode)"
if ($uninstall.ExitCode -ne 0) {
  throw "quiet uninstall failed with exit code $($uninstall.ExitCode)"
}
if (Test-Path -LiteralPath $exe) {
  throw "quiet uninstall left $exe behind"
}
if (Test-Path -LiteralPath (Join-Path $installDir 'resources\app.asar')) {
  throw 'quiet uninstall left resources\app.asar behind'
}
if (Get-DesktopRegistration) {
  throw 'quiet uninstall left the HKCU uninstall registration behind'
}
Remove-Item -LiteralPath $installDir -Recurse -Force -ErrorAction SilentlyContinue

Write-Output 'RESULT=PASS'
