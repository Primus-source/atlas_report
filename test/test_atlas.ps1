Write-Host "=== ATLAS Professional Smoke Test ===" -ForegroundColor Cyan
Write-Host "Testing: Sigma rules, IOC enrichment, timeline reconstruction`n" -ForegroundColor Cyan

# 1. Ingest events that trigger built-in Sigma rules
Write-Host "1. Ingesting Windows log clearing (Sigma rule: T1070.001)..." -ForegroundColor Yellow
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/ingest" -Method Post -ContentType "application/json" -Body '{"source":"windows","hostname":"test-pc","timestamp":"2025-04-03T10:00:00","event_id":"1102","level":"info","message":"The audit log was cleared"}' | Out-Null

Write-Host "2. Ingesting suspicious PowerShell (Sigma rule: T1059.001)..." -ForegroundColor Yellow
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/ingest" -Method Post -ContentType "application/json" -Body '{"source":"windows","hostname":"test-pc","timestamp":"2025-04-03T10:05:00","event_id":"4688","level":"info","message":"PowerShell -EncodedCommand SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAIABOAGUAdAAuAFcAZQBiAEMAbABpAGUAbgB0ACkALgBEAG8AdwBuAGwAbwBhAGQAUwB0AHIAaQBuAGcAKAAnAGgAdAB0AHAAOgAvAC8AbQBhAGwAdwBhAHIAZQAuAGMAbwBtAC8AcABhAHkAbABvAGEAZAAnACkA"}' | Out-Null

Write-Host "3. Ingesting service stop (Sigma rule: T1562.001)..." -ForegroundColor Yellow
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/ingest" -Method Post -ContentType "application/json" -Body '{"source":"windows","hostname":"test-pc","timestamp":"2025-04-03T10:10:00","event_id":"7036","level":"info","message":"The Windows Event Log service entered the stopped state"}' | Out-Null

# 2. Ingest log containing an IOC (IP from sample ioc_database.csv)
Write-Host "4. Ingesting log with known malicious IP (IOC enrichment)..." -ForegroundColor Yellow
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/ingest" -Method Post -ContentType "application/json" -Body '{"source":"windows","hostname":"test-pc","timestamp":"2025-04-03T10:15:00","event_id":"5156","level":"info","message":"Connection to 198.51.100.1 on port 4444"}' | Out-Null

# 3. Create a time gap (no logs for >1 hour) to trigger gap detection
Write-Host "5. Ingesting a later log to create a time gap..." -ForegroundColor Yellow
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/ingest" -Method Post -ContentType "application/json" -Body '{"source":"windows","hostname":"test-pc","timestamp":"2025-04-03T11:45:00","event_id":"4624","level":"info","message":"Successful logon after gap"}' | Out-Null

# Wait for background processing
Write-Host "`n6. Waiting 5 seconds for detectors to run..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

# 4. Verify alerts
Write-Host "7. Checking alerts (Sigma + IOC + built-in)..." -ForegroundColor Yellow
$alerts = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/alerts" -ErrorAction SilentlyContinue
if ($alerts) {
    Write-Host "Found $($alerts.Count) alert(s)" -ForegroundColor Green
    $alerts | Format-Table rule_name, severity, mitre_technique -AutoSize
} else {
    Write-Host "No alerts found – check backend logs" -ForegroundColor Red
}

# 5. Create case and reconstruct timeline
Write-Host "8. Creating investigation case..." -ForegroundColor Yellow
$case = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/cases" -Method Post -ContentType "application/json" -Body '{"name":"Professional Smoke Test","description":"Auto-generated"}'
$caseId = $case.case_id
Write-Host "Case ID: $caseId"

Write-Host "9. Reconstructing timeline with gap detection..." -ForegroundColor Yellow
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/timeline/$caseId/reconstruct" -Method Post | Out-Null

Write-Host "10. Fetching reconstructed timeline..." -ForegroundColor Yellow
$timeline = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/timeline/$caseId"
$gaps = ($timeline.timeline | Where-Object { $_.is_gap -eq $true }).Count
if ($gaps -gt 0) {
    Write-Host "✅ Gap detection works: $gaps gap(s) inserted in timeline" -ForegroundColor Green
} else {
    Write-Host "❌ No gaps detected (expected at least one)" -ForegroundColor Red
}

Write-Host "`n11. Attack chain summary (MITRE phases):" -ForegroundColor Yellow
$timeline.attack_chain | ConvertTo-Json -Depth 3

# 6. Optional: Test rule reload endpoint (if backend supports it)
Write-Host "12. Testing Sigma rule hot-reload (optional)..." -ForegroundColor Yellow
try {
    $reload = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/rules/reload" -Method Post -ErrorAction Stop
    Write-Host "✅ Rule reload successful – $($reload.sigma_rules) Sigma rules active" -ForegroundColor Green
} catch {
    Write-Host "⚠️  Rule reload endpoint not available (requires /api/v1/rules/reload)" -ForegroundColor DarkYellow
}

Write-Host "`n=== Test complete ===" -ForegroundColor Cyan
Write-Host "Check http://localhost:3000 for visual dashboard" -ForegroundColor Cyan