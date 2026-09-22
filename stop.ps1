$pidFile = Join-Path $PSScriptRoot '.tools\logs\processes.json'
if (Test-Path -LiteralPath $pidFile) {
    $processRecords = @(Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json)
    foreach ($record in $processRecords) {
        $runningProcess = Get-Process -Id $record.id -ErrorAction SilentlyContinue
        if ($runningProcess -and $runningProcess.StartTime.ToUniversalTime().ToString('o') -eq $record.started) {
            Stop-Process -Id $runningProcess.Id
        }
    }
    Set-Content -LiteralPath $pidFile -Value '[]' -Encoding UTF8
}
Write-Output 'DesGo processes started by start.ps1 are stopped.'
