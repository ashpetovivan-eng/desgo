param([switch]$Local)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if ($Local) {
        & .\.venv\Scripts\python.exe -m backend.miniapp_run --local
    } else {
        & .\.venv\Scripts\python.exe -m backend.miniapp_run
    }
    if ($LASTEXITCODE -ne 0) { throw 'Mini App did not start. See the message above.' }
} finally {
    Pop-Location
}
