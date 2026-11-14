# ArcVisione - instalacja / aktualizacja serwera produkcyjnego z katalogu testowego.
#
# Uruchamiane z katalogu testowego: SKRYPTY\update-prod.bat  (opcjonalnie -DryRun = tylko podglad).
# Skrypt pyta kolejno:
#   1. o katalog produkcji (Enter = domyslny; nowa sciezka zostaje zapamietana w data\update-prod.json),
#   2. skad wziac wersje: kopia z katalogu testowego (domyslnie) albo git (galaz z GitHuba),
#   3. pokazuje plan zmian i pyta o potwierdzenie.
#
# Dane produkcji nie sa nigdy nadpisywane: data\ (baza, obrazy, logi), .env, node_modules, .next.
# Przed zmianami: kopia data\ i .env do data\backups\<data-czas>\ (oraz poprzednich wersji plikow kodu).
# Zmiany lokalne w kodzie produkcji (wzgledem manifestu z poprzedniej aktualizacji) = przerwanie.
# Blad builda / migracji = automatyczny powrot do poprzedniej wersji (kod, a przy migracji takze baza).
# Teksty bez polskich znakow (Windows PowerShell 5.1 i kodowanie).

param(
    [switch]$DryRun,
    # Katalog produkcji bez pytania i bez zapamietywania (np. do testu na kopii).
    [string]$Target
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8

# Domyslny katalog produkcji, gdy nic nie jest zapamietane w data\update-prod.json.
$DefaultTarget = 'C:\ArcVisione-prod'
$Port = 3000

$Src = (Split-Path -Parent $PSScriptRoot).TrimEnd('\')
$ConfigPath = Join-Path $Src 'data\update-prod.json'
$Utf8NoBom = New-Object System.Text.UTF8Encoding $false

# Sciezki nigdy nie kopiowane do produkcji (niezaleznie od .gitignore).
$ExcludedPrefixes = @('data/', 'node_modules/', '.next/', 'src/generated/', '.git/', '.claude/', '.agents/', '.windsurf/', 'skills-lock.json', 'ROBOCZY/')

# ---------------------------------------------------------------- pomocnicze

function Write-Step([string]$Text) {
    Write-Host ''
    Write-Host "== $Text" -ForegroundColor Cyan
}

function Write-Warn([string]$Text) { Write-Host "UWAGA: $Text" -ForegroundColor Yellow }

function Stop-WithError([string]$Text) {
    Write-Host ''
    Write-Host "BLAD: $Text" -ForegroundColor Red
    exit 1
}

function Read-Answer([string]$Question, [string]$Default) {
    $answer = Read-Host $Question
    if ([string]::IsNullOrWhiteSpace($answer)) { return $Default }
    return $answer.Trim()
}

function Confirm-Yes([string]$Question, [bool]$DefaultYes) {
    $hint = if ($DefaultYes) { '[T/n]' } else { '[t/N]' }
    $answer = Read-Host "$Question $hint"
    if ([string]::IsNullOrWhiteSpace($answer)) { return $DefaultYes }
    return $answer.Trim().ToLower() -in @('t', 'tak', 'y', 'yes')
}

function Test-Under([string]$Path, [string]$Dir) {
    $p = [IO.Path]::GetFullPath($Path).TrimEnd('\') + '\'
    $d = [IO.Path]::GetFullPath($Dir).TrimEnd('\') + '\'
    return $p.StartsWith($d, [StringComparison]::OrdinalIgnoreCase)
}

function Get-Hash([string]$FullPath) {
    if (Test-Path -LiteralPath $FullPath -PathType Leaf) {
        return (Get-FileHash -LiteralPath $FullPath -Algorithm SHA256).Hash
    }
    return $null
}

function Join-RelPath([string]$Root, [string]$Rel) {
    return Join-Path $Root ($Rel -replace '/', '\')
}

function Read-DotEnv([string]$Path) {
    $vars = @{}
    if (-not (Test-Path -LiteralPath $Path)) { return $vars }
    foreach ($line in [IO.File]::ReadAllLines($Path)) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
            $value = $Matches[2].Trim()
            if ($value -match '^"([^"]*)"' -or $value -match "^'([^']*)'") {
                $value = $Matches[1]
            } else {
                $value = ($value -replace '\s+#.*$', '').Trim()
            }
            $vars[$Matches[1]] = $value
        }
    }
    return $vars
}

function New-Secret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    return [Convert]::ToBase64String($bytes)
}

function Invoke-Native([string]$Exe, [string[]]$Arguments, [string]$WorkDir) {
    # Wyjscie (takze stderr) przez Write-Host, zeby trafilo do logu (Start-Transcript w PS 5.1).
    Push-Location $WorkDir
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $Exe @Arguments 2>&1 | ForEach-Object {
            $line = "$_"
            if ($line -eq 'System.Management.Automation.RemoteException') { $line = '' }
            Write-Host $line
        }
        return $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
        Pop-Location
    }
}

function Get-GitLines([string[]]$Arguments) {
    $raw = & git -C $Src -c core.quotepath=off @Arguments
    if ($LASTEXITCODE -ne 0) { Stop-WithError "git $($Arguments -join ' ') nie powiodl sie." }
    return $raw
}

function Get-PortListener {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) { return [int]$conn.OwningProcess }
    return $null
}

function Get-ProdProcesses([string]$Root) {
    $pattern = [Regex]::Escape($Root.TrimEnd('\')) + '([\\/"''\s]|$)'
    return @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'cmd.exe' OR Name = 'pnpm.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match $pattern })
}

function Wait-Unlocked([string]$File) {
    if (-not (Test-Path -LiteralPath $File)) { return $true }
    for ($i = 0; $i -lt 40; $i++) {
        try {
            $fs = [IO.File]::Open($File, 'Open', 'ReadWrite', 'None')
            $fs.Close()
            return $true
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    return $false
}

# ---------------------------------------------------------------- 1. katalog produkcji

Write-Host '=== ArcVisione - instalacja / aktualizacja produkcji ===' -ForegroundColor Green
Write-Host "Katalog testowy (zrodlo): $Src"
if ($DryRun) { Write-Host 'Tryb: -DryRun (tylko podglad, bez zmian).' -ForegroundColor Yellow }

$savedTarget = $null
if (Test-Path -LiteralPath $ConfigPath) {
    try { $savedTarget = (Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json).target } catch { $savedTarget = $null }
}
$defaultTarget = if ($savedTarget) { $savedTarget } else { $DefaultTarget }
$origin = if ($savedTarget) { 'zapamietany' } else { 'domyslny ze skryptu' }

$remember = -not $Target
if ($remember) {
    Write-Host ''
    Write-Host "Katalog produkcji ($origin): $defaultTarget"
    $Target = Read-Answer 'Enter = ten katalog, albo wpisz inna sciezke (zostanie zapamietana jako domyslna)' $defaultTarget
}
$Target = [IO.Path]::GetFullPath($Target.Trim('"')).TrimEnd('\')
Write-Host "Katalog produkcji: $Target"

if ((Test-Under $Target $Src) -or (Test-Under $Src $Target)) {
    Stop-WithError "Katalog produkcji nie moze byc katalogiem testowym ani lezec w nim (lub odwrotnie): $Target"
}
if ($remember -and ($Target -ne $defaultTarget -or -not $savedTarget)) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ConfigPath) | Out-Null
    [IO.File]::WriteAllText($ConfigPath, (@{ target = $Target } | ConvertTo-Json), $Utf8NoBom)
    Write-Host "Zapamietano jako domyslny: $Target"
}

$targetExists = Test-Path -LiteralPath $Target -PathType Container
$targetPackage = Join-Path $Target 'package.json'
$Install = -not (Test-Path -LiteralPath $targetPackage)

if ($Install) {
    if ($targetExists) {
        $entries = @(Get-ChildItem -LiteralPath $Target -Force | Select-Object -ExpandProperty Name)
        $foreign = @($entries | Where-Object { $_ -notin @('data', '.env') })
        if ($foreign.Count -gt 0) {
            Write-Warn "Katalog nie jest pusty, a nie ma w nim package.json: $($foreign -join ', ')"
            if (-not (Confirm-Yes 'Mimo to zainstalowac tu ArcVisione?' $false)) { exit 1 }
        }
    }
    Write-Host 'Tryb: INSTALACJA (w katalogu produkcji nie ma jeszcze aplikacji).' -ForegroundColor Yellow
} else {
    try { $pkgName = (Get-Content -LiteralPath $targetPackage -Raw | ConvertFrom-Json).name } catch { $pkgName = $null }
    if ($pkgName -ne 'arcvisione') {
        Stop-WithError "W $Target jest package.json innego projektu ('$pkgName')."
    }
    Write-Host 'Tryb: AKTUALIZACJA.'
}

# ---------------------------------------------------------------- 2. zrodlo wersji

$branch = (Get-GitLines @('rev-parse', '--abbrev-ref', 'HEAD') | Select-Object -First 1).Trim()
$headShort = (Get-GitLines @('rev-parse', '--short', 'HEAD') | Select-Object -First 1).Trim()
$dirtyLines = @(Get-GitLines @('status', '--porcelain') | Where-Object { $_ })

Write-Host ''
Write-Host 'Skad wziac wersje?'
$dirtyInfo = if ($dirtyLines.Count -gt 0) { ", + $($dirtyLines.Count) niezacommitowanych zmian" } else { '' }
Write-Host "  [1] kopia z katalogu testowego (galaz $branch, $headShort$dirtyInfo)  - domyslnie"
Write-Host '  [2] git: galaz z GitHuba (origin)'
$mode = Read-Answer 'Wybor [1/2]' '1'
if ($mode -notin @('1', '2')) { Stop-WithError "Nieznany wybor: $mode" }

$tempDir = $null
$sourceRoot = $Src
$version = [ordered]@{}

if ($mode -eq '1') {
    $raw = Get-GitLines @('ls-files', '-co', '--exclude-standard', '-z')
    $all = ($raw -join "`n") -split [char]0
    $files = @($all | Where-Object { $_ } | ForEach-Object { $_.Trim("`n") } |
        Where-Object { $_ -and (Test-Path -LiteralPath (Join-RelPath $Src $_) -PathType Leaf) })
    $version.mode = 'copy'
    $version.branch = $branch
    $version.commit = (Get-GitLines @('rev-parse', 'HEAD') | Select-Object -First 1).Trim()
    $version.uncommittedChanges = $dirtyLines.Count
    if ($dirtyLines.Count -gt 0) {
        Write-Warn "Kopia zawiera $($dirtyLines.Count) niezacommitowanych zmian z katalogu testowego."
    }
} else {
    Write-Host 'git fetch origin...'
    & git -C $Src fetch origin --prune
    if ($LASTEXITCODE -ne 0) { Stop-WithError 'git fetch nie powiodl sie (siec / GitHub).' }
    Write-Host ''
    Write-Host 'Ktora galaz?'
    Write-Host "  [1] $branch (biezaca galaz testowa) - domyslnie"
    Write-Host '  [2] main'
    Write-Host '  [3] inna (wpisz nazwe)'
    $choice = Read-Answer 'Wybor [1/2/3]' '1'
    switch ($choice) {
        '1' { $gitBranch = $branch }
        '2' { $gitBranch = 'main' }
        '3' { $gitBranch = Read-Answer 'Nazwa galezi' '' }
        default { Stop-WithError "Nieznany wybor: $choice" }
    }
    if (-not $gitBranch) { Stop-WithError 'Nie podano galezi.' }
    $ref = "origin/$gitBranch"
    & git -C $Src rev-parse --verify --quiet "$ref^{commit}" | Out-Null
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Na GitHubie nie ma galezi $gitBranch." }
    if ($gitBranch -eq $branch) {
        $ahead = (Get-GitLines @('rev-list', '--count', "$ref..HEAD") | Select-Object -First 1).Trim()
        if ([int]$ahead -gt 0) { Write-Warn "Lokalna galaz $branch ma $ahead commitow niewypchnietych na GitHuba - nie beda w tej wersji." }
    }
    $tempDir = Join-Path ([IO.Path]::GetTempPath()) ('arcvisione-deploy-' + [Guid]::NewGuid().ToString('N'))
    $treeDir = Join-Path $tempDir 'tree'
    New-Item -ItemType Directory -Force -Path $treeDir | Out-Null
    $tarFile = Join-Path $tempDir 'src.tar'
    & git -C $Src archive --format=tar -o $tarFile $ref
    if ($LASTEXITCODE -ne 0) { Stop-WithError 'git archive nie powiodl sie.' }
    & tar.exe -xf $tarFile -C $treeDir
    if ($LASTEXITCODE -ne 0) { Stop-WithError 'Rozpakowanie archiwum (tar) nie powiodlo sie.' }
    $raw = Get-GitLines @('ls-tree', '-r', '--name-only', '-z', $ref)
    $files = @((($raw -join "`n") -split [char]0) | ForEach-Object { $_.Trim("`n") } | Where-Object { $_ })
    $sourceRoot = $treeDir
    $version.mode = 'git'
    $version.branch = $gitBranch
    $version.commit = (Get-GitLines @('rev-parse', $ref) | Select-Object -First 1).Trim()
    $version.uncommittedChanges = 0
}

try {

# ---------------------------------------------------------------- 3. plan zmian

$targetEnvPath = Join-Path $Target '.env'
$targetEnv = Read-DotEnv $targetEnvPath

# Baza i obrazy z .env produkcji (moga lezec poza data\).
$dbUrl = if ($targetEnv['DATABASE_URL']) { $targetEnv['DATABASE_URL'] } else { 'file:./data/arcvisione.db' }
$dbFile = [IO.Path]::GetFullPath((Join-Path $Target ($dbUrl -replace '^file:', '')))
$storageRel = if ($targetEnv['STORAGE_DIR']) { $targetEnv['STORAGE_DIR'] } else { './data/images' }
$storageDir = [IO.Path]::GetFullPath((Join-Path $Target $storageRel))
$dataDir = Join-Path $Target 'data'

$protectedDirs = @($dataDir)
foreach ($p in @($storageDir, (Split-Path -Parent $dbFile))) {
    if ((Test-Under $p $Target) -and -not (Test-Under $p $dataDir)) { $protectedDirs += $p }
}

function Test-Excluded([string]$Rel) {
    foreach ($prefix in $ExcludedPrefixes) {
        if ($Rel.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { return $true }
    }
    if ($Rel -ieq '.env' -or ($Rel -like '.env.*' -and $Rel -ine '.env.example')) { return $true }
    $full = Join-RelPath $Target $Rel
    foreach ($dir in $protectedDirs) { if (Test-Under $full $dir) { return $true } }
    if ($full -ieq $dbFile -or $full -like "$dbFile-*") { return $true }
    return $false
}

$files = @($files | Where-Object { -not (Test-Excluded $_) } | Sort-Object -Unique)
if ($files.Count -eq 0) { Stop-WithError 'Brak plikow zrodlowych.' }

Write-Host ''
Write-Host "Liczenie sum kontrolnych ($($files.Count) plikow)..."
$newManifest = @{}
foreach ($rel in $files) { $newManifest[$rel] = Get-Hash (Join-RelPath $sourceRoot $rel) }

$manifestPath = Join-Path $Target 'data\deploy\manifest.json'
$oldManifest = $null
if (Test-Path -LiteralPath $manifestPath) {
    $oldManifest = @{}
    $json = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    foreach ($prop in $json.files.PSObject.Properties) { $oldManifest[$prop.Name] = $prop.Value }
    $oldVersion = $json.version
}

# Zmiany lokalne w kodzie produkcji.
if (-not $Install) {
    if ($oldManifest) {
        $local = @()
        foreach ($rel in $oldManifest.Keys) {
            $current = Get-Hash (Join-RelPath $Target $rel)
            if ($current -ne $oldManifest[$rel] -and $current -ne $newManifest[$rel]) { $local += $rel }
        }
        if ($local.Count -gt 0) {
            Write-Host ''
            Write-Host 'Pliki kodu produkcji zmienione recznie od ostatniej aktualizacji:' -ForegroundColor Red
            $local | Sort-Object | Select-Object -First 30 | ForEach-Object { Write-Host "  $_" }
            if ($local.Count -gt 30) { Write-Host "  ... i $($local.Count - 30) innych" }
            Stop-WithError 'Przerwano, zeby nie nadpisac zmian lokalnych. Przenies je do katalogu testowego albo cofnij.'
        }
    } elseif (Test-Path -LiteralPath (Join-Path $Target '.git')) {
        $prodDirty = @(& git -C $Target status --porcelain | Where-Object { $_ })
        if ($prodDirty.Count -gt 0) {
            Write-Host ''
            Write-Host 'Produkcja (klon git) ma niezacommitowane zmiany:' -ForegroundColor Red
            $prodDirty | Select-Object -First 30 | ForEach-Object { Write-Host "  $_" }
            Stop-WithError 'Przerwano, zeby nie nadpisac zmian lokalnych.'
        }
    } else {
        Write-Warn 'Brak manifestu poprzedniej aktualizacji - nie da sie wykryc recznych zmian w kodzie produkcji.'
        Write-Warn 'Pliki kodu zostana nadpisane wersja ze zrodla (dane w data\ i .env bez zmian).'
    }
}

$added = @(); $changed = @(); $removed = @()
foreach ($rel in $files) {
    $current = Get-Hash (Join-RelPath $Target $rel)
    if ($null -eq $current) { $added += $rel }
    elseif ($current -ne $newManifest[$rel]) { $changed += $rel }
}
if ($oldManifest) {
    foreach ($rel in $oldManifest.Keys) {
        if (-not $newManifest.ContainsKey($rel) -and (Test-Path -LiteralPath (Join-RelPath $Target $rel) -PathType Leaf)) { $removed += $rel }
    }
}

# Przejscie z npm na pnpm: stary package-lock.json usuwany (trafia do kopii zapasowej kodu).
if (-not $Install -and $newManifest.ContainsKey('pnpm-lock.yaml') -and -not $newManifest.ContainsKey('package-lock.json') -and
    (Test-Path -LiteralPath (Join-RelPath $Target 'package-lock.json') -PathType Leaf) -and $removed -notcontains 'package-lock.json') {
    $removed += 'package-lock.json'
}

$depFiles = @('package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml')
$nodeModules = Join-Path $Target 'node_modules'
# node_modules po npm (plaski uklad): pnpm nie usuwa starych pakietow, wiec instalacja od zera.
$npmModules = Test-Path -LiteralPath (Join-Path $nodeModules '.package-lock.json')
$depsChanged = $Install -or $npmModules -or -not (Test-Path -LiteralPath $nodeModules) -or
    @($added + $changed | Where-Object { $_ -in $depFiles }).Count -gt 0
$newMigrations = @($added | Where-Object { $_ -like 'prisma/migrations/*/migration.sql' } |
    ForEach-Object { ($_ -split '/')[2] } | Sort-Object -Unique)

$exampleEnv = Read-DotEnv (Join-RelPath $sourceRoot '.env.example')
$missingEnv = @()
if (-not $Install) { $missingEnv = @($exampleEnv.Keys | Where-Object { -not $targetEnv.ContainsKey($_) } | Sort-Object) }

Write-Step 'Plan'
Write-Host "  Produkcja:   $Target"
if ($oldManifest -and $oldVersion) {
    Write-Host "  Obecnie:     $($oldVersion.mode), galaz $($oldVersion.branch), $($oldVersion.commit.Substring(0, 7)) ($($oldVersion.date))"
} elseif (-not $Install) {
    Write-Host '  Obecnie:     nieznana wersja (pierwsza aktualizacja tym skryptem)'
}
$dirtyNote = if ($version.uncommittedChanges -gt 0) { " + $($version.uncommittedChanges) niezacommitowanych zmian" } else { '' }
Write-Host "  Nowa wersja: $($version.mode), galaz $($version.branch), $($version.commit.Substring(0, 7))$dirtyNote"
Write-Host "  Pliki:       nowe $($added.Count), zmienione $($changed.Count), usuwane $($removed.Count), razem $($files.Count)"
foreach ($group in @(@('+', $added), @('~', $changed), @('-', $removed))) {
    $list = @($group[1])
    $list | Select-Object -First 15 | ForEach-Object { Write-Host "    $($group[0]) $_" }
    if ($list.Count -gt 15) { Write-Host "    $($group[0]) ... i $($list.Count - 15) innych" }
}
$migInfo = if ($newMigrations.Count -gt 0) { $newMigrations -join ', ' } else { 'brak' }
Write-Host "  Migracje:    $migInfo"
$depInfo = if ($npmModules) { 'node_modules po npm - instalacja od zera przez pnpm' } elseif ($depsChanged) { 'tak (pnpm install)' } else { 'bez zmian' }
Write-Host "  Zaleznosci:  $depInfo"
if ($missingEnv.Count -gt 0) {
    Write-Warn "w .env produkcji brakuje zmiennych z .env.example: $($missingEnv -join ', ') (dopisz je, jesli sa potrzebne)."
}

$prodProcs = Get-ProdProcesses $Target
$wasRunning = $prodProcs.Count -gt 0
$listener = Get-PortListener
$foreignListener = $listener -and -not (@($prodProcs | ForEach-Object { [int]$_.ProcessId }) -contains $listener)
$runInfo = if ($wasRunning) { "dziala (zostanie zatrzymana na czas aktualizacji)" } else { 'nie dziala' }
Write-Host "  Serwer:      $runInfo"
if ($foreignListener) {
    $lp = Get-CimInstance Win32_Process -Filter "ProcessId = $listener" -ErrorAction SilentlyContinue
    Write-Warn "port $Port zajmuje proces spoza produkcji (PID $listener, $($lp.Name)) - np. wersja testowa. Produkcja nie wystartuje, dopoki go nie zatrzymasz."
}

if ($added.Count + $changed.Count + $removed.Count -eq 0 -and -not $Install -and -not $depsChanged) {
    Write-Host ''
    Write-Host 'Produkcja ma juz te wersje. Nic do zrobienia.' -ForegroundColor Green
    exit 0
}

if ($DryRun) {
    Write-Host ''
    Write-Host 'DryRun: bez zmian.' -ForegroundColor Yellow
    exit 0
}

Write-Host ''
if (-not (Confirm-Yes 'Wykonac?' $false)) {
    Write-Host 'Anulowano. Bez zmian.'
    exit 0
}

# ---------------------------------------------------------------- 4. wykonanie

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
New-Item -ItemType Directory -Force -Path (Join-Path $Target 'data\logs') | Out-Null
$logFile = Join-Path $Target "data\logs\update-$stamp.log"
Start-Transcript -LiteralPath $logFile | Out-Null

$backupDir = Join-Path $Target "data\backups\$stamp"
# Kopia kodu jako .zip: pliki .ts w katalogu projektu (takze w data\) wchodza do typecheck starszych wersji.
$codeBackup = Join-Path $backupDir 'code.zip'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
# Poza katalogiem produkcji: tsconfig obejmuje wszystkie *.ts w projekcie (takze data\).
$oldModules = "$Target.node_modules-npm-$stamp"
$copyStarted = $false

function Restore-NpmModules {
    if (Test-Path -LiteralPath $oldModules) {
        if (Test-Path -LiteralPath $nodeModules) { Remove-Item -LiteralPath $nodeModules -Recurse -Force }
        Move-Item -LiteralPath $oldModules -Destination $nodeModules
        Write-Host 'Przywrocono poprzedni node_modules (npm).'
    }
}

function Restore-Code {
    Write-Step 'Przywracanie poprzedniej wersji kodu'
    foreach ($rel in $added) {
        $full = Join-RelPath $Target $rel
        if (Test-Path -LiteralPath $full) { Remove-Item -LiteralPath $full -Force }
    }
    if (Test-Path -LiteralPath $codeBackup) {
        $zip = [IO.Compression.ZipFile]::OpenRead($codeBackup)
        try {
            foreach ($entry in $zip.Entries) {
                $full = Join-RelPath $Target $entry.FullName
                New-Item -ItemType Directory -Force -Path (Split-Path -Parent $full) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $full, $true)
            }
        } finally {
            $zip.Dispose()
        }
    }
    $savedManifest = Join-Path $backupDir 'manifest.json'
    if (Test-Path -LiteralPath $savedManifest) { Copy-Item -LiteralPath $savedManifest -Destination $manifestPath -Force }
    elseif (Test-Path -LiteralPath $manifestPath) { Remove-Item -LiteralPath $manifestPath -Force }
}

function Restore-Database {
    Write-Step 'Przywracanie bazy z kopii'
    $saved = Join-Path $backupDir 'db'
    foreach ($suffix in @('', '-wal', '-shm', '-journal')) {
        $live = "$dbFile$suffix"
        $copy = Join-Path $saved ((Split-Path -Leaf $dbFile) + $suffix)
        if (Test-Path -LiteralPath $copy) { Copy-Item -LiteralPath $copy -Destination $live -Force }
        elseif (Test-Path -LiteralPath $live) { Remove-Item -LiteralPath $live -Force }
    }
}

function Start-Prod {
    $l = Get-PortListener
    if ($l) {
        Write-Warn "port $Port jest zajety (PID $l). Serwer produkcji nie zostal uruchomiony - zatrzymaj tamten proces i uruchom $Target\SKRYPTY\start.bat."
        return
    }
    Write-Step 'Start serwera produkcji'
    Invoke-Native 'powershell.exe' @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $Target 'SKRYPTY\start.ps1')) $Target | Out-Null
}

function Undo-AndExit([string]$Reason, [bool]$WithDatabase) {
    Write-Host ''
    Write-Host "BLAD: $Reason" -ForegroundColor Red
    if ($Install) {
        Write-Host 'Instalacja przerwana - pliki zostaja w katalogu produkcji do diagnozy (log ponizej).' -ForegroundColor Yellow
    } else {
        Restore-Code
        if ($WithDatabase) { Restore-Database }
        Write-Step 'Przebudowa poprzedniej wersji'
        if (Test-Path -LiteralPath $oldModules) { Restore-NpmModules }
        elseif ($depsChanged) { Invoke-Native 'pnpm.cmd' @('install', '--frozen-lockfile', '--config.confirmModulesPurge=false') $Target | Out-Null }
        $code = Invoke-Native 'pnpm.cmd' @('build') $Target
        if ($code -eq 0) {
            if ($wasRunning) { Start-Prod }
            Write-Host 'Przywrocono poprzednia wersje.' -ForegroundColor Yellow
        } else {
            Write-Host "Przebudowa poprzedniej wersji tez sie nie powiodla. Kopia: $backupDir" -ForegroundColor Red
        }
    }
    Write-Host "Log: $logFile"
    Stop-Transcript | Out-Null
    exit 1
}

try {
    if ($wasRunning) {
        Write-Step 'Zatrzymanie serwera produkcji'
        foreach ($proc in $prodProcs) {
            try {
                Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
                Write-Host "Zatrzymano PID $($proc.ProcessId) ($($proc.Name))."
            } catch {
                Write-Host "PID $($proc.ProcessId) juz nie dziala."
            }
        }
        Start-Sleep -Milliseconds 500
        $left = Get-ProdProcesses $Target
        if ($left.Count -gt 0) { throw "Nie udalo sie zatrzymac wszystkich procesow produkcji (PID $(($left | ForEach-Object { $_.ProcessId }) -join ', '))." }
    }
    if (-not (Wait-Unlocked $dbFile)) { throw "Baza $dbFile jest zablokowana przez inny proces." }

    Write-Step "Kopia zapasowa: $backupDir"
    New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
    if (Test-Path -LiteralPath $dataDir) {
        $xd = @((Join-Path $dataDir 'backups'), (Join-Path $dataDir 'logs'), (Join-Path $dataDir 'deploy'))
        & robocopy.exe $dataDir (Join-Path $backupDir 'data') /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP /XD @xd | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "Kopia data\ nie powiodla sie (robocopy $LASTEXITCODE)." }
    }
    # Osobna kopia plikow bazy (do automatycznego przywrocenia).
    $dbBackup = Join-Path $backupDir 'db'
    New-Item -ItemType Directory -Force -Path $dbBackup | Out-Null
    foreach ($suffix in @('', '-wal', '-shm', '-journal')) {
        if (Test-Path -LiteralPath "$dbFile$suffix") { Copy-Item -LiteralPath "$dbFile$suffix" -Destination $dbBackup -Force }
    }
    if ((Test-Path -LiteralPath $storageDir) -and -not (Test-Under $storageDir $dataDir)) {
        & robocopy.exe $storageDir (Join-Path $backupDir 'storage') /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "Kopia obrazow nie powiodla sie (robocopy $LASTEXITCODE)." }
    }
    if (Test-Path -LiteralPath $targetEnvPath) { Copy-Item -LiteralPath $targetEnvPath -Destination (Join-Path $backupDir '.env') -Force }
    if (Test-Path -LiteralPath $manifestPath) { Copy-Item -LiteralPath $manifestPath -Destination (Join-Path $backupDir 'manifest.json') -Force }
    $zip = [IO.Compression.ZipFile]::Open($codeBackup, 'Create')
    try {
        foreach ($rel in @($changed + $removed)) {
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-RelPath $Target $rel), $rel) | Out-Null
        }
    } finally {
        $zip.Dispose()
    }
    Write-Host 'Gotowe.'

    Write-Step 'Kopiowanie plikow'
    $copyStarted = $true
    foreach ($rel in @($added + $changed)) {
        $dest = Join-RelPath $Target $rel
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
        Copy-Item -LiteralPath (Join-RelPath $sourceRoot $rel) -Destination $dest -Force
    }
    foreach ($rel in $removed) {
        $full = Join-RelPath $Target $rel
        Remove-Item -LiteralPath $full -Force
        $dir = Split-Path -Parent $full
        while ($dir -and (Test-Under $dir $Target) -and $dir -ne $Target -and
            (Test-Path -LiteralPath $dir) -and @(Get-ChildItem -LiteralPath $dir -Force).Count -eq 0) {
            Remove-Item -LiteralPath $dir -Force
            $dir = Split-Path -Parent $dir
        }
    }
    $version.date = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    $version.source = $Src
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $manifestPath) | Out-Null
    $manifestObj = [ordered]@{ version = $version; files = $newManifest }
    [IO.File]::WriteAllText($manifestPath, ($manifestObj | ConvertTo-Json -Depth 5), $Utf8NoBom)
    Write-Host "Skopiowano $($added.Count + $changed.Count), usunieto $($removed.Count)."

    if ($Install -and -not (Test-Path -LiteralPath $targetEnvPath)) {
        Write-Step 'Tworzenie .env z .env.example'
        $text = [IO.File]::ReadAllText((Join-RelPath $Target '.env.example'))
        $text = $text -replace '(?m)^BETTER_AUTH_SECRET=\s*$', ('BETTER_AUTH_SECRET=' + (New-Secret))
        $text = $text -replace '(?m)^APP_ENCRYPTION_KEY=\s*$', ('APP_ENCRYPTION_KEY=' + (New-Secret))
        [IO.File]::WriteAllText($targetEnvPath, $text, $Utf8NoBom)
        Write-Host 'Wygenerowano BETTER_AUTH_SECRET i APP_ENCRYPTION_KEY.'
    }
} catch {
    Write-Host ''
    Write-Host "BLAD: $($_.Exception.Message)" -ForegroundColor Red
    if ($copyStarted) {
        Restore-Code
        Write-Host 'Kod przywrocony do poprzedniej wersji.' -ForegroundColor Yellow
    } else {
        Write-Host 'Nic nie zostalo zmienione.' -ForegroundColor Yellow
    }
    if ($wasRunning) { Start-Prod }
    Write-Host "Log: $logFile"
    Stop-Transcript | Out-Null
    exit 1
}

if ($depsChanged) {
    if ($npmModules) {
        Write-Step "Odlozenie node_modules po npm: $oldModules"
        Move-Item -LiteralPath $nodeModules -Destination $oldModules
    }
    Write-Step 'Zaleznosci (pnpm install --frozen-lockfile)'
    $code = Invoke-Native 'pnpm.cmd' @('install', '--frozen-lockfile', '--config.confirmModulesPurge=false') $Target
    if ($code -ne 0) { Undo-AndExit "pnpm install nie powiodl sie (kod $code)." $false }
}

Write-Step 'Budowanie (pnpm build)'
$code = Invoke-Native 'pnpm.cmd' @('build') $Target
if ($code -ne 0) { Undo-AndExit "Build nie powiodl sie (kod $code)." $false }

Write-Step 'Migracje bazy (prisma migrate deploy)'
$code = Invoke-Native 'pnpm.cmd' @('exec', 'prisma', 'migrate', 'deploy') $Target
if ($code -ne 0) { Undo-AndExit "Migracje nie powiodly sie (kod $code)." $true }

if (Test-Path -LiteralPath $oldModules) {
    Remove-Item -LiteralPath $oldModules -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host "Produkcja zaktualizowana: $($version.mode), galaz $($version.branch), $($version.commit.Substring(0, 7))." -ForegroundColor Green
Write-Host "  Kopia zapasowa: $backupDir"
Write-Host "  Log:            $logFile"

if ($Install) {
    Write-Host ''
    Write-Host 'Instalacja gotowa. Przed pierwszym startem uzupelnij w .env produkcji:' -ForegroundColor Yellow
    Write-Host "  $targetEnvPath -> APP_ORIGINS (adresy LAN / Tailscale), ewentualnie LOCAL_LLM_*"
    Write-Host "  Potem: $Target\SKRYPTY\start.bat"
} elseif ($wasRunning -or (Confirm-Yes 'Serwer produkcji nie dzialal przed aktualizacja. Uruchomic go teraz?' $true)) {
    Start-Prod
}

Stop-Transcript | Out-Null

} finally {
    if ($tempDir -and (Test-Path -LiteralPath $tempDir)) { Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue }
}
