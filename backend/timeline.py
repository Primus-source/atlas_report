from datetime import datetime, timedelta
from typing import List, Dict, Optional, Tuple

MAX_DAYS = 30

# ── Adversary-relevant event fingerprints ────────────────────────────────────
# Each entry: (event_id_or_source_match, keyword_in_message, phase, tactic, severity)
# phase maps to MITRE ATT&CK kill-chain stages

ADVERSARY_SIGNATURES: List[Dict] = [
    # ── Initial Access ────────────────────────────────────────────────────────
    {"event_ids": ["4624", "4625", "4648"],          "phase": "initial_access",    "tactic": "Logon / Auth",          "severity": 2},
    {"event_ids": ["4776"],                          "phase": "initial_access",    "tactic": "NTLM Authentication",   "severity": 2},
    {"keywords": ["rdp", "remote desktop"],          "phase": "initial_access",    "tactic": "Remote Desktop",        "severity": 3},
    {"keywords": ["ssh", "sftp"],                    "phase": "initial_access",    "tactic": "SSH Access",            "severity": 2},
    {"event_ids": ["4672"],                          "phase": "initial_access",    "tactic": "Privileged Logon",      "severity": 3},

    # ── Execution ─────────────────────────────────────────────────────────────
    {"event_ids": ["4688", "PROCESS"],               "phase": "execution",         "tactic": "Process Creation",      "severity": 2},
    {"event_ids": ["PS_HISTORY"],                    "phase": "execution",         "tactic": "PowerShell Execution",  "severity": 3},
    {"event_ids": ["PREFETCH"],                      "phase": "execution",         "tactic": "Binary Executed",       "severity": 2},
    {"event_ids": ["4104", "4103"],                  "phase": "execution",         "tactic": "Script Block Logging",  "severity": 3},
    {"keywords": ["powershell", "cmd.exe", "wscript", "cscript", "mshta", "rundll32", "regsvr32", "certutil"],
                                                     "phase": "execution",         "tactic": "LOLBin/Interpreter",    "severity": 3},
    {"event_ids": ["SHELL_RESULT"],                  "phase": "execution",         "tactic": "Shell Command Result",  "severity": 2},

    # ── Persistence ───────────────────────────────────────────────────────────
    {"event_ids": ["REG_PERSIST"],                   "phase": "persistence",       "tactic": "Registry Run Key",      "severity": 4},
    {"event_ids": ["STARTUP"],                       "phase": "persistence",       "tactic": "Startup Item",          "severity": 3},
    {"event_ids": ["SCHTASK"],                       "phase": "persistence",       "tactic": "Scheduled Task",        "severity": 3},
    {"event_ids": ["7045", "4697"],                  "phase": "persistence",       "tactic": "Service Installed",     "severity": 4},
    {"keywords": ["service created", "service install", "new service"],
                                                     "phase": "persistence",       "tactic": "Service Created",       "severity": 4},

    # ── Privilege Escalation ──────────────────────────────────────────────────
    {"event_ids": ["4673", "4674", "4728", "4732", "4756"],
                                                     "phase": "privilege_escalation", "tactic": "Privilege Use",     "severity": 4},
    {"event_ids": ["USER_ACCOUNT", "4720", "4722", "4723", "4738"],
                                                     "phase": "privilege_escalation", "tactic": "Account Modified",  "severity": 4},
    {"keywords": ["net localgroup", "administrator", "admin"],
                                                     "phase": "privilege_escalation", "tactic": "Group Membership",  "severity": 3},

    # ── Defense Evasion ───────────────────────────────────────────────────────
    {"event_ids": ["1102", "104"],                   "phase": "defense_evasion",   "tactic": "Log Cleared",           "severity": 5},
    {"event_ids": ["STOPPED_SERVICE"],               "phase": "defense_evasion",   "tactic": "Service Stopped",       "severity": 3},
    {"keywords": ["cleared", "deleted log", "wevtutil", "clear-eventlog"],
                                                     "phase": "defense_evasion",   "tactic": "Evidence Removal",      "severity": 4},
    {"keywords": ["defender", "antivirus", "av ", "edr", "firewall disable", "set-mppreference"],
                                                     "phase": "defense_evasion",   "tactic": "Security Tool Tamper",  "severity": 5},
    {"keywords": ["timestomp", "timestamp"],         "phase": "defense_evasion",   "tactic": "Timestomping",          "severity": 4},

    # ── Discovery ─────────────────────────────────────────────────────────────
    {"event_ids": ["NETSTAT", "ARP", "DNS_CACHE"],   "phase": "discovery",         "tactic": "Network Discovery",     "severity": 2},
    {"event_ids": ["DRIVER"],                        "phase": "discovery",         "tactic": "Driver Enumeration",    "severity": 2},
    {"keywords": ["whoami", "net user", "net group", "systeminfo", "ipconfig", "nltest"],
                                                     "phase": "discovery",         "tactic": "System/Domain Recon",   "severity": 2},
    {"keywords": ["tasklist", "ps ", "get-process", "wmic process"],
                                                     "phase": "discovery",         "tactic": "Process Enumeration",   "severity": 2},

    # ── Lateral Movement ─────────────────────────────────────────────────────
    {"event_ids": ["4648", "4776"],                  "phase": "lateral_movement",  "tactic": "Pass-the-Hash Attempt", "severity": 4},
    {"keywords": ["psexec", "wmiexec", "smbexec", "mimikatz", "lsass"],
                                                     "phase": "lateral_movement",  "tactic": "Credential Access",     "severity": 5},
    {"keywords": ["\\\\", "net use", "net share", "admin$", "c$"],
                                                     "phase": "lateral_movement",  "tactic": "SMB/Admin Share",       "severity": 3},

    # ── Collection & Exfiltration ─────────────────────────────────────────────
    {"keywords": ["upload", "download", "wget", "curl", "invoke-webrequest", "bitsadmin", "certutil -decode"],
                                                     "phase": "exfiltration",      "tactic": "Data Transfer",         "severity": 4},
    {"keywords": ["compress", "zip", "7z", "rar", "tar"],
                                                     "phase": "collection",        "tactic": "Data Staged",           "severity": 3},
    {"keywords": ["clipboard", "screenshot", "keylog"],
                                                     "phase": "collection",        "tactic": "Data Collected",        "severity": 4},
]

PHASE_ORDER = [
    "initial_access",
    "execution",
    "persistence",
    "privilege_escalation",
    "defense_evasion",
    "discovery",
    "lateral_movement",
    "collection",
    "exfiltration",
]

PHASE_LABELS = {
    "initial_access":       "Initial Access",
    "execution":            "Execution",
    "persistence":          "Persistence",
    "privilege_escalation": "Privilege Escalation",
    "defense_evasion":      "Defense Evasion",
    "discovery":            "Discovery",
    "lateral_movement":     "Lateral Movement",
    "collection":           "Collection",
    "exfiltration":         "Exfiltration",
}


def _classify_event(event: Dict) -> Optional[Tuple[str, str, int]]:
    """Return (phase, tactic, severity) for an event, or None if not adversary-relevant."""
    event_id = str(event.get("event_id", "")).upper()
    message  = (event.get("message", "") + " " + str(event.get("event_type", ""))).lower()

    for sig in ADVERSARY_SIGNATURES:
        # event_id match
        if "event_ids" in sig:
            if any(event_id == eid.upper() for eid in sig["event_ids"]):
                return sig["phase"], sig["tactic"], sig["severity"]
        # keyword match in message
        if "keywords" in sig:
            if any(kw.lower() in message for kw in sig["keywords"]):
                return sig["phase"], sig["tactic"], sig["severity"]

    return None


def reconstruct_timeline(events: List[Dict], case_id: int) -> List[Dict]:
    if not events:
        return []

    # Window: last MAX_DAYS days
    latest  = max(events, key=lambda x: x["timestamp"])["timestamp"]
    cutoff  = latest - timedelta(days=MAX_DAYS)
    events  = [e for e in events if e["timestamp"] >= cutoff]

    # Classify & keep only adversary-relevant events
    classified = []
    for ev in events:
        result = _classify_event(ev)
        if result is None:
            continue
        phase, tactic, severity = result
        classified.append({
            "raw":      ev,
            "phase":    phase,
            "tactic":   tactic,
            "severity": severity,
        })

    if not classified:
        return []

    # Sort chronologically
    classified.sort(key=lambda x: x["raw"]["timestamp"])

    # Deduplicate: collapse same tactic on same host within a 60s window
    deduped = []
    for item in classified:
        ts   = item["raw"]["timestamp"]
        host = item["raw"]["hostname"]
        tac  = item["tactic"]
        dup  = False
        for prev in reversed(deduped[-20:]):
            prev_ts = prev["raw"]["timestamp"]
            gap = (ts - prev_ts).total_seconds()
            if gap > 120:
                break
            if prev["tactic"] == tac and prev["raw"]["hostname"] == host:
                dup = True
                break
        if not dup:
            deduped.append(item)

    # Build timeline entries
    timeline = []
    for item in deduped:
        ev = item["raw"]
        timeline.append({
            "case_id":     case_id,
            "timestamp":   ev["timestamp"].isoformat(),
            "event_type":  item["phase"],
            "source_host": ev["hostname"],
            "target_host": None,
            "details": {
                "message":   ev.get("message", "")[:300],
                "event_id":  ev.get("event_id", ""),
                "tactic":    item["tactic"],
                "severity":  item["severity"],
                "phase":     item["phase"],
                "phase_label": PHASE_LABELS.get(item["phase"], item["phase"]),
            },
            "confidence": min(1.0, item["severity"] / 5.0),
            "is_gap":     False,
        })

    # Insert gap markers for gaps > 1 hour
    filled = []
    for i, entry in enumerate(timeline):
        filled.append(entry)
        if i < len(timeline) - 1:
            curr_ts = datetime.fromisoformat(entry["timestamp"])
            next_ts = datetime.fromisoformat(timeline[i + 1]["timestamp"])
            gap_sec = (next_ts - curr_ts).total_seconds()
            if gap_sec > 3600:
                gap_hours = int(gap_sec // 3600)
                gap_days  = int(gap_sec // 86400)
                gap_msg   = f"Missing {gap_days}d" if gap_days >= 1 else f"Missing {gap_hours}h"
                mid_ts    = curr_ts + timedelta(seconds=gap_sec // 2)
                filled.append({
                    "case_id":     case_id,
                    "timestamp":   mid_ts.isoformat(),
                    "event_type":  "gap",
                    "source_host": entry["source_host"],
                    "target_host": None,
                    "details":     {"reason": gap_msg, "gap_seconds": int(gap_sec)},
                    "confidence":  0.0,
                    "is_gap":      True,
                })

    return filled


def build_attack_chain(timeline: List[Dict]) -> Dict:
    """Return phase -> count summary and first/last timestamps per phase."""
    phases: Dict[str, Dict] = {p: {"count": 0, "first": None, "last": None, "tactics": []} for p in PHASE_ORDER}

    for entry in timeline:
        if entry.get("is_gap"):
            continue
        phase = entry.get("event_type", "")
        if phase not in phases:
            continue
        phases[phase]["count"] += 1
        ts = entry["timestamp"]
        if phases[phase]["first"] is None or ts < phases[phase]["first"]:
            phases[phase]["first"] = ts
        if phases[phase]["last"] is None or ts > phases[phase]["last"]:
            phases[phase]["last"] = ts
        tac = entry["details"].get("tactic", "")
        if tac and tac not in phases[phase]["tactics"]:
            phases[phase]["tactics"].append(tac)

    return {p: v for p, v in phases.items() if v["count"] > 0}