# A.T.L.A.S — Anti-Forensic Timeline & Log Analysis System

> **Authorized-use only.** Deploy exclusively on systems you own or have explicit written authorization to investigate.

A.T.L.A.S is a self-hosted Digital Forensics & Incident Response (DFIR) platform. A lightweight Python agent collects forensic artifacts from endpoints, streams them to a FastAPI backend, and a React SOC dashboard visualizes the attack timeline, alerts, and agent fleet in real time.

---

## Table of Contents

1. [Architecture](#architecture)
2. [Quick Start — Docker](#quick-start--docker)
3. [Manual Setup](#manual-setup)
4. [Agent Deployment](#agent-deployment)
5. [Using the Agent](#using-the-agent)
6. [Task Console](#task-console)
7. [Collected Artifacts](#collected-artifacts)
8. [Testing — Attack Simulations](#testing--attack-simulations)
9. [Detection Engine](#detection-engine)
10. [Security Notes](#security-notes)

---

## Architecture

![ATLAS Architecture](docs/architecture.webp)

**High‑level flow:** Agents collect forensic artifacts → backend ingests, runs Sigma rules, and broadcasts alerts → SOC dashboard visualises everything in near real‑time.

---

## Quick Start — Docker

The recommended way to run ATLAS. Requires [Docker](https://docs.docker.com/get-docker/) and [Docker Compose](https://docs.docker.com/compose/).

```bash
# Clone the repo
git clone https://github.com/youruser/atlas.git
cd atlas

# Build and start both containers
docker-compose up --build

# Dashboard:  http://localhost:3000
# Backend API: http://localhost:8000
# API docs:    http://localhost:8000/docs
```

To stop and remove all data:

```bash
docker-compose down -v
```

---

## Manual Setup

### Backend

```bash
cd backend

# Create and activate virtual environment
python -m venv venv
source venv/bin/activate        # Linux / macOS
# venv\Scripts\activate          # Windows

# Install dependencies
pip install -r requirements.txt

# Create data directory
mkdir -p data

# Start the backend
uvicorn app:app --host 0.0.0.0 --port 8000 --reload
```

Environment variables (create a `.env` file in `backend/`):

```env
DATABASE_URL=sqlite:////app/data/atlas.db
```

### Frontend

```bash
cd frontend

# Install dependencies (pnpm recommended)
pnpm install          # or: npm install

# Start dev server
pnpm dev              # http://localhost:3000

# Production build
pnpm build
```

---

## Agent Deployment

The agent (`agents/atlas_agent.py`) runs on the **target endpoint** — not the server.

### Option A — Run from source

```bash
cd agents

# Install dependencies
pip install requests psutil

# Linux — may need root for Security log access
sudo python3 atlas_agent.py

# Windows — run CMD as Administrator
python atlas_agent.py
```

### Option B — Build a standalone executable

**Windows:**

```cmd
cd agents
python -m venv atlas-build
atlas-build\Scripts\activate
pip install pyinstaller requests psutil

pyinstaller --onefile --windowed --name "ATLAS-Agent" `
    --manifest admin_manifest.xml `
    --hidden-import psutil `
    --hidden-import requests `
    --icon="atlas.ico" `
    atlas_agent.py

:: Output: agents\dist\ATLAS-Agent.exe
```

**Linux:**

```bash
cd agents
python -m venv atlas-build
source atlas-build/bin/activate
pip install pyinstaller requests psutil

pyinstaller --onefile --name "ATLAS-Agent" \
    --hidden-import psutil \
    --hidden-import requests \
    atlas_agent.py

# Output: agents/dist/ATLAS-Agent
chmod +x dist/ATLAS-Agent
sudo ./dist/ATLAS-Agent
```

> **Note:** `--windowed` suppresses the terminal on Linux too. If the binary starts silently and does nothing, drop `--windowed` to see startup errors, then add it back for the final build.

---

## Using the Agent

### GUI Workflow

1. Enter the ATLAS server URL (e.g. `http://192.168.1.100:8000`)
2. Click **▶ Start Agent** — performs initial full collection, then polls every 30 s for tasks
3. Click **⬆ Run as Admin** to re-launch elevated (Windows UAC / Linux `pkexec`)
4. Click **⚡ Collect Now** to trigger immediate artifact collection
5. Click **🔍 Full Collection** for a one-time collection without polling

### CLI / Headless Mode

Run the compiled agent from an **Administrator Command Prompt** (not PowerShell, which can restrict certain privileges):

```cmd
cd C:\Users\USER\Desktop

:: One-time full collection (all artifacts, last 24 h)
ATLAS-Agent.exe --atlas http://192.168.1.100:8000 --collect --no-check

:: Live monitoring + full collection every hour
ATLAS-Agent.exe --atlas http://192.168.1.100:8000 --live --no-check

:: Historical collection (specify window)
ATLAS-Agent.exe --atlas http://192.168.1.100:8000 --hours 48 --no-check
```

After collection, open the dashboard → **Timeline** page to reconstruct and visualize the attack chain.

---

## Task Console

Dispatch tasks to any online agent from the SOC dashboard:

| Task Type    | Description                               | Example Command             |
| ------------ | ----------------------------------------- | --------------------------- |
| `collect`    | Full artifact collection (all categories) | `{"hours": 24}`             |
| `query`      | Specific artifact type                    | `{"artifact": "processes"}` |
| `artifact`   | Named system artifact                     | `{"type": "system_info"}`   |
| `safe_shell` | Read-only diagnostic shell command        | `netstat -ano`              |

### Allowed `query` artifact types

```
processes    network      services     registry
users        prefetch     dns          arp
drivers      startup      ps_history   recent_files
scheduled_tasks           event_logs
```

### Allowed `safe_shell` commands (server-side allowlist)

```
ipconfig        netstat         systeminfo      tasklist
whoami          hostname        sc query        sc queryex
net localgroup  net user        wmic process    wmic service
wmic startup    schtasks /query reg query       driverquery
arp -a          route print     nslookup        wevtutil el
wevtutil qe     ip addr         ip link         ss -
ps              systemctl       uname -a        df -h
free -m         cat /etc/passwd id              groups
```

Any command **not** on this list is rejected server-side with HTTP 400.

---

## Collected Artifacts

| Artifact           | Event ID                      | Description                              |
| ------------------ | ----------------------------- | ---------------------------------------- |
| System info        | `SYS_INFO`                    | OS, hostname, CPU, boot time             |
| Running processes  | `PROCESS`                     | PID, name, cmdline, parent, create time  |
| Network conns      | `NETSTAT`                     | All connections with PID                 |
| Services           | `SERVICE` / `STOPPED_SERVICE` | All services + recently stopped          |
| Registry persist   | `REG_PERSIST`                 | Run / RunOnce / Winlogon / Services keys |
| Scheduled tasks    | `SCHTASK`                     | All scheduled tasks                      |
| Prefetch files     | `PREFETCH`                    | Binary execution evidence                |
| PowerShell history | `PS_HISTORY`                  | PSReadLine command history               |
| Startup items      | `STARTUP`                     | Startup folder contents                  |
| User accounts      | `USER_ACCOUNT`                | Local user accounts                      |
| DNS cache          | `DNS_CACHE`                   | Current resolver cache                   |
| ARP table          | `ARP`                         | ARP neighbor table                       |
| Loaded drivers     | `DRIVER`                      | Kernel driver list                       |
| Recent files       | `RECENT_FILE`                 | Recently accessed files                  |
| Windows Events     | _(event ID as-is)_            | Security / System / Application logs     |
| Shell output       | `SHELL_RESULT`                | Output from `safe_shell` tasks           |

---

## Testing — Attack Simulations

The `test/` directory contains simulation scripts to generate realistic forensic artifacts and validate the full detection → timeline pipeline.

### `test/attack_v2.py` — Multi-day Python simulation (Linux/Windows)

Sends **40+ realistic log events** spread across **5 days** and **3 hosts** via the ATLAS batch ingest API. Covers all 9 MITRE ATT&CK phases with deliberate time **gaps** (>1 h) between phases to test gap detection.

```bash
# Run against local Docker stack (default)
python3 test/attack_v2.py

# Custom backend
python3 test/attack_v2.py --host http://192.168.1.100:8000

# Dry-run (print events, do not send)
python3 test/attack_v2.py --clear

# Set how many days ago the attack started (default: 5)
python3 test/attack_v2.py --days-ago 7
```

**Attack timeline generated:**

| Time (relative) | Phase                | Hosts          |
| --------------- | -------------------- | -------------- |
| Day 0 08:00     | Initial Access       | WORKSTATION-01 |
| Day 0 08:05     | Execution            | WORKSTATION-01 |
| Day 0 08:10     | Persistence          | WORKSTATION-01 |
| _~6 h gap_      | —                    | —              |
| Day 0 14:30     | Privilege Escalation | DC-01          |
| Day 0 14:32     | Defense Evasion      | DC-01, WS-01   |
| _~14 h gap_     | —                    | —              |
| Day 1 04:15     | Discovery            | FILE-SERVER-02 |
| Day 1 04:20     | Lateral Movement     | FILE-SERVER-02 |
| _~2 h gap_      | —                    | —              |
| Day 1 06:30     | Collection           | FILE-SERVER-02 |
| _~48 h gap_     | —                    | —              |
| Day 3 09:00     | Exfiltration         | WORKSTATION-01 |
| Day 3 09:05     | Defense Evasion      | DC-01, WS-01   |

After running, open the dashboard → **Timeline** → click **Reconstruct** to see the full attack chain with phase cards, scatter chart, gap markers, and filterable event table.

### `test/attack.bat` — Windows artifact generator

Runs on a live Windows machine to create **real** registry, scheduled task, PowerShell history, event log, and service artifacts. Requires Administrator. Run, then collect with the agent.

```cmd
cd test
attack.bat
```

### `test/attack_v2.bat` — Extended Windows simulation

Same as `attack.bat` but mirrors the full v2 multi-phase scenario by writing events directly to the Windows Application event log. Supports optional API posting.

```cmd
cd test
attack_v2.bat
attack_v2.bat --host http://192.168.1.100:8000   :: also POST to API
attack_v2.bat --days 7                            :: T0 = 7 days ago
```

### `test/test_atlas.sh` — Smoke test

Quick API smoke test: ingests two log events and verifies alert detection and gap detection work.

```bash
bash test/test_atlas.sh
```

---

## Detection Engine

| Component                   | Details                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Sigma rules**             | Drop `.yml` files in `backend/rules/` — hot-reload without restart via `POST /api/v1/rules/reload`                  |
| **IOC enrichment**          | Local CSV database (`ioc_database.csv`), update with `python backend/update_ioc_db.py`                              |
| **Built-in detectors**      | Log clearing, timestamp anomalies, service tampering, indicator removal, process injection                          |
| **MITRE ATT&CK**            | All alerts tagged with technique IDs (T1xxx)                                                                        |
| **Timeline reconstruction** | Classifies events into 9 kill-chain phases, deduplicates within 60 s windows, inserts gap markers for >1 h silences |

---

## Security Notes

- The agent stores its UUID in `%APPDATA%\.atlas_agent_id` (Windows) or `~/.atlas_agent_id` (Linux)
- All traffic is **plaintext HTTP** by default — deploy behind a VPN or HTTPS reverse proxy in production
- The `safe_shell` allowlist is enforced **server-side** — the agent cannot bypass it
- The agent does **not**: execute shellcode, perform lateral movement, dump credentials, or modify system state
- All forensic collection is **read-only** — the agent only reads artifacts, never writes except its own ID file
- PDF reports are generated server-side with WeasyPrint and streamed as binary blobs — no data leaves your server
