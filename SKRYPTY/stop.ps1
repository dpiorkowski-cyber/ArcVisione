# ArcVisione - zatrzymanie aplikacji uruchomionej przez start.bat (albo npm start).
#
# Zatrzymuje proces nasluchujacy na porcie 3000 oraz procesy "next start" / "npm start"
# z katalogu tego projektu (npm zostawia osierocony next-server, ktory blokuje baze SQLite).
# Teksty bez polskich znakow (Windows PowerShell 5.1 i kodowanie).

$ErrorActionPreference = 'Stop'
$Port = 3000
$Root = Split-Path -Parent $PSScriptRoot

$targets = @{}

# 1. Proces nasluchujacy na porcie aplikacji.
Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { $targets[[int]$_.OwningProcess] = 'port ' + $Port }

# 2. Procesy next/npm start z katalogu projektu (takze rodzice nasluchujacego procesu).
$rootPattern = [Regex]::Escape($Root)
Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'cmd.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
        $_.CommandLine -and
        $_.CommandLine -match $rootPattern -and
        ($_.CommandLine -match 'next(\.js)?["'']?\s+start' -or $_.CommandLine -match 'npm(-cli\.js)?["'']?\s+start')
    } |
    ForEach-Object { $targets[[int]$_.ProcessId] = 'next/npm start' }

# Rodzice procesu na porcie: npm.cmd -> node npm-cli.js start -> next start.
foreach ($id in @($targets.Keys)) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $id" -ErrorAction SilentlyContinue
    while ($proc -and $proc.ParentProcessId) {
        $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($proc.ParentProcessId)" -ErrorAction SilentlyContinue
        if (-not $parent -or -not $parent.CommandLine) { break }
        if ($parent.CommandLine -notmatch 'npm|next') { break }
        $targets[[int]$parent.ProcessId] = 'rodzic (npm)'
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
