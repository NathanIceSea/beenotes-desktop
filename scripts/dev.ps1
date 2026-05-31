$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$env:CARGO_HOME = Join-Path $repoRoot ".cargo-home"
$env:TEMP = Join-Path $repoRoot ".tmp"
$env:TMP = $env:TEMP

New-Item -ItemType Directory -Force -Path $env:CARGO_HOME, $env:TEMP | Out-Null

Push-Location $repoRoot
try {
    npm run tauri dev
}
finally {
    Pop-Location
}
