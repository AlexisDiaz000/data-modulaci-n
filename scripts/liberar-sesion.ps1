$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$sessionPath = Join-Path $projectRoot 'sesion\session'

Write-Host 'Liberando la sesion de WhatsApp del bot...'

$listener = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 3780 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1

if ($listener) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
    if ($process -and $process.Name -eq 'node.exe') {
        Write-Host "Cerrando el bot (PID $($process.ProcessId))..."
        & taskkill /PID $process.ProcessId /T /F | Out-Null
    } else {
        throw "El puerto 3780 pertenece a otro programa. No se cerro el PID $($listener.OwningProcess)."
    }
}

$escapedSession = [Regex]::Escape($sessionPath)
$chromeProcesses = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match $escapedSession }

foreach ($chrome in $chromeProcesses) {
    Write-Host "Cerrando Chrome de WhatsApp (PID $($chrome.ProcessId))..."
    & taskkill /PID $chrome.ProcessId /T /F | Out-Null
}

$deadline = (Get-Date).AddSeconds(12)
do {
    Start-Sleep -Milliseconds 400
    $remaining = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match $escapedSession }
} while ($remaining -and (Get-Date) -lt $deadline)

if ($remaining) {
    throw 'Chrome sigue usando la sesion. Reinicia Windows antes de borrar archivos del perfil.'
}

foreach ($name in @('DevToolsActivePort', 'lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket')) {
    $artifact = Join-Path $sessionPath $name
    if (Test-Path -LiteralPath $artifact) {
        Remove-Item -LiteralPath $artifact -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ''
Write-Host 'Sesion liberada. No se borro el login, la base de datos ni las evidencias.'
Write-Host 'Inicia una sola copia con: npm start'
