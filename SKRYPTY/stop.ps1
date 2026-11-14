# ArcVisione - zatrzymanie aplikacji uruchomionej przez start.bat (albo pnpm start).
#
# Zatrzymuje proces nasluchujacy na porcie 3000 oraz procesy "next start" / "pnpm start"
# z katalogu tego projektu (menedzer pakietow zostawia osierocony next-server, ktory blokuje
# baze SQLite). Rozpoznaje tez stare "npm start".
# Teksty bez polskich znakow (Windows PowerShell 5.1 i kodowanie).

$ErrorActionPreference = 'Stop'
$Port = 3000
$Root = Split-Path -Parent $PSScriptRoot

$targets = @{}

# 1. Proces nasluchujacy na porcie aplikacji.
Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { $targets[[int]$_.OwningProcess] = 'port ' + $Port }

# 2. Procesy next/pnpm start z katalogu projektu (takze rodzice nasluchujacego procesu).
$rootPattern = [Regex]::Escape($Root)
Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'cmd.exe' OR Name = 'pnpm.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
        $_.CommandLine -and
        $_.CommandLine -match $rootPattern -and
        ($_.CommandLine -match 'next(\.js)?["'']?\s+start' -or $_.CommandLine -match 'p?npm(-cli\.js|\.c?js|\.cmd|\.exe)?["'']?\s+start')
    } |
    ForEach-Object { $targets[[int]$_.ProcessId] = 'next/pnpm start' }

# Rodzice procesu na porcie: pnpm.cmd -> node pnpm.js start -> next start.
foreach ($id in @($targets.Keys)) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $id" -ErrorAction SilentlyContinue
    while ($proc -and $proc.ParentProcessId) {
        $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($proc.ParentProcessId)" -ErrorAction SilentlyContinue
        if (-not $parent -or -not $parent.CommandLine) { break }
        if ($parent.CommandLine -notmatch 'npm|next') { break }
        $targets[[int]$parent.ProcessId] = 'rodzic (pnpm)'
        $proc = $parent
    }
}

if ($targets.Count -eq 0) {
    Write-Host 'ArcVisione nie dziala (nic na porcie 3000, brak procesow next start).'
    exit 0
}

foreach ($id in $targets.Keys) {
    try {
        Stop-Process -Id $id -Force -ErrorAction Stop
        Write-Host "Zatrzymano PID $id ($($targets[$id]))."
    } catch {
        Write-Host "PID $id juz nie dziala."
    }
}

Start-Sleep -Milliseconds 500
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    Write-Host "Port $Port nadal zajety - sprawdz Menedzer zadan." -ForegroundColor Red
    exit 1
}
Write-Host 'ArcVisione zatrzymana.' -ForegroundColor Green
