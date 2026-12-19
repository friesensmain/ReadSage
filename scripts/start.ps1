<#
.SYNOPSIS
  Build (if needed) and start ReadSage on http://127.0.0.1:8765.

.DESCRIPTION
  Creates backend/.venv and installs Python requirements when missing, installs
  frontend dependencies with npm ci and builds frontend/dist when missing or
  stale, then starts the FastAPI backend serving the built SPA. Ctrl+C stops it.

.PARAMETER SkipBuild
  Reuse an existing frontend/dist build without checking staleness.

.PARAMETER NoBrowser
  Do not open the default browser after the backend becomes healthy.

.PARAMETER Port
  Local port to bind on 127.0.0.1 (default 8765).
#>
[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [switch]$NoBrowser,
    [int]$Port = 8765
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$venvDir = Join-Path $backend '.venv'
$isWindowsOs = ($env:OS -eq 'Windows_NT')
$venvPython = if ($isWindowsOs) { Join-Path $venvDir 'Scripts\python.exe' } else { Join-Path $venvDir 'bin\python' }
$requirements = Join-Path $backend 'requirements.txt'
$distIndex = Join-Path $frontend 'dist\index.html'

if (-not (Test-Path $venvPython)) {
    Write-Host 'Creating backend virtual environment and installing requirements...'
    $systemPython = if ($isWindowsOs) { 'python' } else { 'python3' }
    & $systemPython -m venv $venvDir
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the Python virtual environment.' }
    & $venvPython -m pip install --upgrade pip
    & $venvPython -m pip install -r $requirements
    if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
}

if (-not $SkipBuild) {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw 'Node.js/npm is required to build the frontend. Install Node 20+, or pass -SkipBuild with an existing frontend/dist.'
    }
    Push-Location $frontend
    try {
        if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
            Write-Host 'Installing frontend dependencies...'
            if (Test-Path (Join-Path $frontend 'package-lock.json')) {
                npm ci --no-audit --no-fund
            } else {
                npm install --no-audit --no-fund
            }
            if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
        }

        $needsBuild = -not (Test-Path $distIndex)
        if (-not $needsBuild) {
            $builtAt = (Get-Item $distIndex).LastWriteTimeUtc
            $watched = @(
                (Join-Path $frontend 'src'),
                (Join-Path $frontend 'index.html'),
                (Join-Path $frontend 'package.json'),
                (Join-Path $frontend 'vite.config.ts'),
                (Join-Path $frontend 'tailwind.config.js')
            )
            $newer = Get-ChildItem $watched -Recurse -File -ErrorAction SilentlyContinue |
                Where-Object { $_.LastWriteTimeUtc -gt $builtAt } |
                Select-Object -First 1
            if ($newer) { $needsBuild = $true }
        }
        if ($needsBuild) {
            Write-Host 'Building frontend...'
            npm run build
            if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
        }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path $distIndex)) {
    throw 'frontend/dist/index.html is missing. Run without -SkipBuild so the frontend can be built.'
}

$url = "http://127.0.0.1:$Port"
$env:READSAGE_PORT = "$Port"
Write-Host "Starting ReadSage on $url ..."
$uvicornArgs = @('-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', "$Port")
$proc = Start-Process -FilePath $venvPython -ArgumentList $uvicornArgs -WorkingDirectory $backend -PassThru -NoNewWindow

try {
    $ready = $false
    for ($i = 0; $i -lt 80; $i++) {
        Start-Sleep -Milliseconds 500
        if ($proc.HasExited) { throw "Backend exited early with code $($proc.ExitCode)." }
        try {
            $null = Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 2
            $ready = $true
            break
        } catch {
            # still starting
        }
    }
    if (-not $ready) { throw 'Backend did not become ready in time.' }

    Write-Host "ReadSage is running at $url  (press Ctrl+C to stop)"
    if (-not $NoBrowser) { Start-Process $url }
    Wait-Process -Id $proc.Id
} finally {
    if ($proc -and -not $proc.HasExited) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    }
}
