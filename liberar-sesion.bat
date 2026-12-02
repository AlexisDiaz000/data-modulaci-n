@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\liberar-sesion.ps1"
if errorlevel 1 (
    echo.
    echo No se pudo liberar la sesion. Revisa el mensaje anterior.
    pause
    exit /b 1
)
echo.
pause
