#!/bin/bash
echo "=== ATLAS Smoke Test ==="

# Ingest normal log
curl -s -X POST http://localhost:8000/api/v1/ingest -H "Content-Type: application/json" -d '{"source":"windows","hostname":"test","timestamp":"2025-04-02T10:00:00","event_id":"4624","level":"info","message":"Logon"}' > /dev/null

# Ingest log clear
curl -s -X POST http://localhost:8000/api/v1/ingest -H "Content-Type: application/json" -d '{"source":"windows","hostname":"test","timestamp":"2025-04-02T10:05:00","event_id":"1102","level":"info","message":"Log cleared"}' > /dev/null

# Wait for background processing
sleep 2

# Check alerts
ALERTS=$(curl -s http://localhost:8000/api/v1/alerts | grep -c "Log Clearing")
if [ $ALERTS -gt 0 ]; then
    echo "✅ Detection works: $ALERTS alert(s) found"
else
    echo "❌ No alerts detected"
fi

# Create case and reconstruct
CASE_ID=$(curl -s -X POST "http://localhost:8000/api/v1/cases" -H "Content-Type: application/json" -d '{"name":"Test"}' | jq -r '.case_id')
curl -s -X POST "http://localhost:8000/api/v1/timeline/$CASE_ID/reconstruct" > /dev/null

# Check timeline has gaps
GAPS=$(curl -s "http://localhost:8000/api/v1/timeline/$CASE_ID" | jq '.timeline | map(select(.is_gap==true)) | length')
if [ $GAPS -gt 0 ]; then
    echo "✅ Gap detection works: $GAPS gap(s) inserted"
else
    echo "❌ No gaps detected"
fi

echo "=== Test complete ==="