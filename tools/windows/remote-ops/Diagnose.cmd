@echo off
setlocal DisableDelayedExpansion
set "ESHOP_SETUP_PS=%~dp0E-Shop-Remote-Setup.ps1"
set "ESHOP_SETUP_CORE=%~dp0RemoteOps.Core.ps1"
set "ESHOP_PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "ESHOP_PS=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%ESHOP_SETUP_PS%" goto missing
if not exist "%ESHOP_SETUP_CORE%" goto missing
"%ESHOP_PS%" -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; try { $code = '& ' + [char]39 + $env:ESHOP_SETUP_PS.Replace([string][char]39,([string][char]39+[char]39)) + [char]39 + ' -Mode Diagnose'; $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($code)); $p=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -ArgumentList @('-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand',$encoded) -Wait -PassThru; exit $p.ExitCode } catch { Write-Host ('Administrator approval or launch failed: '+$_.Exception.Message); exit 1 }"
set "ESHOP_RESULT=%ERRORLEVEL%"
echo.
if not "%ESHOP_RESULT%"=="0" echo Read the structured status above. Exit 2 means local PASS, remote confirmation pending.
pause
exit /b %ESHOP_RESULT%
:missing
echo Missing PowerShell file. Extract the ENTIRE ZIP to a folder, then double-click this CMD.
pause
exit /b 1
