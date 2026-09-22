$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$pythonPath = Join-Path $projectRoot '.venv\Scripts\python.exe'
$localNode = Join-Path $projectRoot '.tools\node-v22.14.0-win-x64\node.exe'
$nodePath = if (Test-Path -LiteralPath $localNode) { $localNode } else { (Get-Command node -ErrorAction Stop).Source }
if (-not (Test-Path -LiteralPath $pythonPath)) { throw 'Create .venv and install backend requirements first. See README.md.' }
$logRoot = Join-Path $projectRoot '.tools\logs'
New-Item -ItemType Directory -Force -Path $logRoot | Out-Null
$processRecords = @()
$pidFile = Join-Path $logRoot 'processes.json'
if (Test-Path -LiteralPath $pidFile) { $processRecords = @(Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json) }
function Test-Endpoint([string]$Url) {
    try { return (Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { return $false }
}
if (-not (Test-Endpoint 'http://127.0.0.1:8000/api/health')) {
    $backendProcess = Start-Process -FilePath $pythonPath -ArgumentList '-m','uvicorn','backend.main:app','--host','127.0.0.1','--port','8000' -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logRoot 'backend.log') -RedirectStandardError (Join-Path $logRoot 'backend.error.log')
    $processRecords += @{ id = $backendProcess.Id; started = $backendProcess.StartTime.ToUniversalTime().ToString('o') }
}
if (-not (Test-Endpoint 'http://localhost:5173')) {
    $frontendProcess = Start-Process -FilePath $nodePath -ArgumentList 'node_modules/vite/bin/vite.js','--host','localhost' -WorkingDirectory (Join-Path $projectRoot 'frontend') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logRoot 'frontend.log') -RedirectStandardError (Join-Path $logRoot 'frontend.error.log')
    $processRecords += @{ id = $frontendProcess.Id; started = $frontendProcess.StartTime.ToUniversalTime().ToString('o') }
}
ConvertTo-Json -InputObject @($processRecords) | Set-Content -LiteralPath $pidFile -Encoding UTF8
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    if ((Test-Endpoint 'http://127.0.0.1:8000/api/health') -and (Test-Endpoint 'http://localhost:5173')) {
        Write-Output 'DesGo: http://localhost:5173'
        Write-Output 'API: http://localhost:8000/docs'
        exit 0
    }
    Start-Sleep -Milliseconds 500
}
throw 'Servers did not become ready. Check .tools/logs/.'
