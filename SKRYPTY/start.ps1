# ArcVisione - uruchomienie aplikacji w tle (produkcyjnie: pnpm start, 0.0.0.0:3000).
#
# Uzycie:  start.bat              (buduje tylko, gdy brak buildu albo build uszkodzony)
#          start.bat -Build       (zawsze przebudowuje przed startem, np. po git pull)
#
# Logi serwera: data\logs\server.log i data\logs\server.err.log (data\ jest poza gitem).
# Zatrzymanie: stop.bat. Teksty bez polskich znakow (Windows PowerShell 5.1 i kodowanie).

param(
    [switch]$Build
)

$ErrorActionPreference = 'Stop'
$Port = 3000
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Get-ListenerPid {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($conn) { return $conn.OwningProcess }
    return $null
}

$running = Get-ListenerPid
if ($running) {
    Write-Host "Port $Port jest juz zajety (PID $running). Aplikacja prawdopodobnie dziala."
    Write-Host "Aby uruchomic ponownie: najpierw stop.bat."
    exit 0
}

# Synchronizacja katalogu z chmura potrafi przemianowac .next\server na
# "server (# Name clash ...)" - wtedy build jest niekompletny i trzeba go odtworzyc.
$nameClash = Test-Path -Path (Join-Path $Root '.next') -PathType Container -ErrorAction SilentlyContinue
if ($nameClash) {
    $nameClash = @(Get-ChildItem -Path (Join-Path $Root '.next') -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like '*Name clash*' }).Count -gt 0
}
$hasBuild = (Test-Path (Join-Path $Root '.next\BUILD_ID')) -and (Test-Path (Join-Path $Root '.next\server'))

if ($Build -or -not $hasBuild -or $nameClash) {
    if ($nameClash) { Write-Host 'Wykryto "Name clash" w .next (synchronizacja chmury) - przebudowa.' }
    Write-Host 'Budowanie aplikacji (pnpm build)...'
    & pnpm.cmd build
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Build nie powiodl sie (kod $LASTEXITCODE). Aplikacja nie zostala uruchomiona." -ForegroundColor Red
        exit 1
    }
}

# Migracje bazy (bezpieczne przy kazdym starcie: stosuje tylko brakujace).
Write-Host 'Migracje bazy (prisma migrate deploy)...'
& pnpm.cmd exec prisma migrate deploy
if ($LASTEXITCODE -ne 0) {
    Write-Host "Migracje nie powiodly sie (kod $LASTEXITCODE)." -ForegroundColor Red
    exit 1
}

$logDir = Join-Path $Root 'data\logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$outLog = Join-Path $logDir 'server.log'
$errLog = Join-Path $logDir 'server.err.log'

Write-Host "Start serwera na porcie $Port (w tle)..."
Start-Process -FilePath 'pnpm.cmd' -ArgumentList 'start' -WorkingDirectory $Root `
    -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null

# Czekamy, az serwer zacznie nasluchiwac (maks. 60 s).
$deadline = (Get-Date).AddSeconds(60)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    if (Get-ListenerPid) { break }
}

$listener = Get-ListenerPid
if (-not $listener) {
    Write-Host "Serwer nie wystartowal w ciagu 60 s. Sprawdz log: $errLog" -ForegroundColor Red
    exit 1
}

Write-Host ''
Write-Host "ArcVisione dziala (PID $listener)." -ForegroundColor Green
Write-Host "  Ten komputer: http://localhost:$Port"
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
    Select-Object -ExpandProperty IPAddress
foreach ($ip in $ips) { Write-Host "  W sieci:      http://${ip}:$Port" }
Write-Host "  Logi:         $logDir"
Write-Host '  Zatrzymanie:  SKRYPTY\stop.bat'
