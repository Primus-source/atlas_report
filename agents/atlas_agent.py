"""
ATLAS Forensic Agent v3.1
GUI-based endpoint agent for authorized forensic investigation.
Polls the ATLAS server for tasks, executes forensic collection,
and returns results.

Supports:
  - Windows  (with UAC elevation)
  - Linux    (Fedora / Ubuntu / Arch — sudo/pkexec elevation)
  - macOS    (bonus)
"""

import os, sys, platform, subprocess, time, json, uuid, threading
import socket, hashlib, ctypes, glob, re, csv, shutil
from datetime import datetime, timedelta
from pathlib import Path
import tkinter as tk
from tkinter import ttk, scrolledtext, messagebox
import requests

# ── Platform detection ──────────────────────────────────────────────
IS_WINDOWS = platform.system() == "Windows"
IS_LINUX   = platform.system() == "Linux"
IS_MACOS   = platform.system() == "Darwin"

# ── Embedded config ────────────────────────────────────────────────
DEFAULT_CONFIG = {
    "atlas_url":         "http://192.168.1.100:8000",
    "api_key":           "atlas-secret-key-123",
    "checkin_interval":  30,
    "collection_hours":  24,
    "agent_version":     "3.1",
}

_appdata = os.environ.get("APPDATA") if IS_WINDOWS else os.path.expanduser("~")
AGENT_ID_FILE = Path(_appdata) / ".atlas_agent_id"
LOG_BUFFER_MAX = 500

# ── Safe read-only shell commands (per platform) ───────────────────
SAFE_COMMANDS_WINDOWS = [
    "ipconfig", "netstat", "systeminfo", "tasklist", "whoami", "hostname",
    "sc query", "sc queryex", "net localgroup", "net user", "wmic process",
    "wmic service", "wmic startup", "schtasks /query", "reg query",
    "driverquery", "arp -a", "route print",
]

SAFE_COMMANDS_LINUX = [
    "ip addr", "ip route", "ip neigh", "ss -tulnp", "ss -anp",
    "netstat -tulnp", "netstat -anp", "ps aux", "ps -ef",
    "who", "w", "last", "lastlog",
    "cat /etc/passwd", "cat /etc/group", "cat /etc/hostname",
    "cat /etc/os-release", "uname -a", "uptime",
    "df -h", "free -h", "lscpu",
    "systemctl list-units", "systemctl list-unit-files",
    "crontab -l", "ls /etc/cron", "ls /etc/cron.d",
    "ls /etc/cron.daily", "ls /etc/cron.weekly",
    "find /etc/cron",
    "arp -a", "route -n",
    "lsmod", "lsusb", "lspci",
    "cat /proc/net/arp",
    "cat /var/log/auth.log",   # Ubuntu/Debian
    "cat /var/log/secure",     # Fedora/RHEL/Arch
    "journalctl -n 200",
    "rpm -qa",                 # Fedora/RHEL
    "dpkg -l",                 # Ubuntu/Debian
    "pacman -Q",               # Arch
]

SAFE_COMMANDS = SAFE_COMMANDS_WINDOWS if IS_WINDOWS else SAFE_COMMANDS_LINUX


# ═══════════════════════════════════════════════════════════════════
# Privilege helpers
# ═══════════════════════════════════════════════════════════════════
def is_admin() -> bool:
    """Return True when running with elevated/root privileges."""
    try:
        if IS_WINDOWS:
            return ctypes.windll.shell32.IsUserAnAdmin() != 0
        else:
            return os.geteuid() == 0
    except Exception:
        return False


def request_admin_elevation():
    """
    Re-launch the current process with elevated privileges.
    Windows : ShellExecuteW runas (UAC dialog)
    Linux   : pkexec or sudo in a terminal emulator
    """
    if IS_WINDOWS:
        try:
            params = " ".join(f'"{a}"' for a in sys.argv)
            ret = ctypes.windll.shell32.ShellExecuteW(
                None, "runas", sys.executable, params, None, 1
            )
            return int(ret) > 32
        except Exception:
            return False

    if IS_LINUX:
        # Try pkexec first (works with Polkit / most distros), then gksudo/kdesudo
        script = sys.argv[0]
        args   = sys.argv[1:]
        for elevator in ("pkexec", "gksudo", "kdesudo"):
            if shutil.which(elevator):
                try:
                    subprocess.Popen([elevator, sys.executable, script] + args)
                    return True
                except Exception:
                    pass
        # Fallback: open a terminal with sudo
        for term in ("gnome-terminal", "xterm", "konsole", "xfce4-terminal"):
            if shutil.which(term):
                try:
                    subprocess.Popen([
                        term, "--", "sudo", sys.executable, script
                    ] + args)
                    return True
                except Exception:
                    pass
        return False

    return False


def get_agent_id() -> str:
    if AGENT_ID_FILE.exists():
        aid = AGENT_ID_FILE.read_text().strip()
        if len(aid) == 36:
            return aid
    aid = str(uuid.uuid4())
    try:
        AGENT_ID_FILE.write_text(aid)
    except Exception:
        pass
    return aid


def resource_path(relative_path):
    """ Get absolute path to resource, works for dev and for PyInstaller """
    if hasattr(sys, '_MEIPASS'):
        return os.path.join(sys._MEIPASS, relative_path)
    return os.path.join(os.path.abspath(os.path.dirname(__file__)), relative_path)


# ═══════════════════════════════════════════════════════════════════
# ATLAS HTTP Client
# ═══════════════════════════════════════════════════════════════════
class ATLASClient:
    def __init__(self, url: str, api_key: str):
        self.base    = url.rstrip("/")
        self.headers = {"X-API-Key": api_key, "Content-Type": "application/json"}
        self.session = requests.Session()
        self.session.trust_env = False

    def health(self) -> bool:
        try:
            r = self.session.get(f"{self.base}/health", timeout=5, headers=self.headers)
            return r.status_code == 200
        except Exception:
            return False

    def checkin(self, agent_id, hostname, ip, os_info, username, admin) -> list:
        try:
            r = self.session.post(
                f"{self.base}/api/v1/agents/checkin",
                json={
                    "agent_id":      agent_id,
                    "hostname":      hostname,
                    "ip_address":    ip,
                    "os_info":       os_info,
                    "username":      username,
                    "is_admin":      admin,
                    "agent_version": DEFAULT_CONFIG["agent_version"],
                },
                headers=self.headers,
                timeout=10,
            )
            if r.status_code == 200:
                return r.json().get("tasks", [])
        except Exception:
            pass
        return []

    def ingest(self, log_entry: dict) -> bool:
        try:
            r = self.session.post(
                f"{self.base}/api/v1/ingest",
                json=log_entry,
                headers=self.headers,
                timeout=5,
            )
            return r.status_code == 200
        except Exception:
            return False

    def ingest_batch(self, logs: list):
        """Send logs in chunks to the batch endpoint."""
        chunk_size = 100
        for i in range(0, len(logs), chunk_size):
            chunk = logs[i : i + chunk_size]
            try:
                self.session.post(
                    f"{self.base}/api/v1/ingest/batch",
                    json=chunk,
                    headers=self.headers,
                    timeout=20,
                )
            except Exception:
                # If batch fails, we could retry or just skip
                pass

    def submit_task_result(self, task_id: str, status: str, result: dict, error: str = ""):
        try:
            self.session.post(
                f"{self.base}/api/v1/tasks/{task_id}/result",
                json={"task_id": task_id, "status": status, "result": result, "error": error},
                headers=self.headers,
                timeout=15,
            )
        except Exception:
            pass

    def go_offline(self, agent_id: str):
        try:
            self.session.post(
                f"{self.base}/api/v1/agents/{agent_id}/offline",
                headers=self.headers,
                timeout=5,
            )
        except Exception:
            pass


# ═══════════════════════════════════════════════════════════════════
# Forensic collectors  — cross-platform
# ═══════════════════════════════════════════════════════════════════
class ForensicCollector:
    def __init__(self, hostname: str, hours: float = 24):
        self.hostname = hostname
        self.hours    = hours

    # ── Internal helpers ───────────────────────────────────────────
    def _now(self):
        return datetime.now().isoformat()

    def _log(self, source, event_id, level, message, raw=None):
        return {
            "source":     source,
            "hostname":   self.hostname,
            "timestamp":  self._now(),
            "event_id":   event_id,
            "level":      level,
            "message":    message,
            "raw_data":   raw or {},
            "normalized": {},
        }

    def _is_recent(self, path):
        try:
            return (
                datetime.fromtimestamp(os.path.getmtime(path))
                >= datetime.now() - timedelta(hours=self.hours)
            )
        except Exception:
            return False

    def _run(self, cmd, timeout=30) -> str:
        """Run a shell command, return stdout (empty string on failure)."""
        try:
            return subprocess.check_output(
                cmd, shell=True, text=True,
                stderr=subprocess.DEVNULL,
                timeout=timeout,
                errors="ignore",
            )
        except Exception:
            return ""

    # ── System info ────────────────────────────────────────────────
    def system_info(self) -> list:
        info = {
            "os":        platform.platform(),
            "hostname":  self.hostname,
            "processor": platform.processor(),
            "python":    sys.version,
            "time":      self._now(),
            "is_64bit":  platform.machine().endswith("64"),
            "boot_time": self._get_boot_time(),
        }
        return [self._log("forensic_artifact", "SYS_INFO", "info", "System info collected", info)]

    def _get_boot_time(self) -> str:
        # psutil is the cleanest path on all platforms
        try:
            import psutil
            return datetime.fromtimestamp(psutil.boot_time()).isoformat()
        except ImportError:
            pass

        if IS_WINDOWS:
            try:
                out = self._run("wmic os get LastBootUpTime /value")
                for line in out.splitlines():
                    if "LastBootUpTime" in line:
                        v = line.split("=")[1].strip()[:14]
                        return f"{v[:4]}-{v[4:6]}-{v[6:8]}T{v[8:10]}:{v[10:12]}:{v[12:14]}"
            except Exception:
                pass

        if IS_LINUX:
            # /proc/uptime gives seconds since boot
            try:
                uptime_secs = float(Path("/proc/uptime").read_text().split()[0])
                boot = datetime.now() - timedelta(seconds=uptime_secs)
                return boot.isoformat()
            except Exception:
                pass
            # systemd path
            try:
                out = self._run("uptime -s")
                return out.strip()
            except Exception:
                pass

        return "unknown"

    # ── Processes ──────────────────────────────────────────────────
    def processes(self) -> list:
        logs = []
        try:
            import psutil
            for proc in psutil.process_iter(
                ["pid", "name", "cmdline", "create_time", "username", "ppid", "status"]
            ):
                try:
                    p = proc.info
                    logs.append(
                        self._log(
                            "forensic_artifact", "PROCESS", "info",
                            f"Process: {p['name']} (PID {p['pid']})", p,
                        )
                    )
                except Exception:
                    pass
            return logs
        except ImportError:
            pass

        if IS_WINDOWS:
            out = self._run(
                "wmic process get ProcessId,Name,CommandLine,ParentProcessId /format:csv"
            )
            for line in out.splitlines()[2:]:
                if line.strip():
                    logs.append(
                        self._log("forensic_artifact", "PROCESS", "info",
                                  line.strip()[:200], {"wmic": line})
                    )
        else:
            # POSIX: ps with wide output
            out = self._run("ps -eo pid,ppid,user,stat,comm,args --no-headers 2>/dev/null || ps aux")
            for line in out.splitlines():
                if line.strip():
                    logs.append(
                        self._log("forensic_artifact", "PROCESS", "info",
                                  line.strip()[:200], {"ps": line})
                    )
        return logs

    # ── Network connections ────────────────────────────────────────
    def network_connections(self) -> list:
        logs = []
        try:
            import psutil
            for conn in psutil.net_connections(kind="all"):
                try:
                    laddr = f"{conn.laddr.ip}:{conn.laddr.port}" if conn.laddr else ""
                    raddr = f"{conn.raddr.ip}:{conn.raddr.port}" if conn.raddr else ""
                    raw = {
                        "pid": conn.pid, "laddr": laddr, "raddr": raddr,
                        "status": conn.status, "type": str(conn.type),
                    }
                    logs.append(
                        self._log("forensic_artifact", "NETSTAT", "info",
                                  f"{conn.status} {laddr} -> {raddr} PID:{conn.pid}", raw)
                    )
                except Exception:
                    pass
            return logs
        except ImportError:
            pass

        if IS_WINDOWS:
            cmd = "netstat -ano"
        else:
            cmd = "ss -tunap 2>/dev/null || netstat -tunap 2>/dev/null"

        out = self._run(cmd)
        for line in out.splitlines():
            if any(s in line for s in ["ESTABLISHED", "LISTEN", "TIME_WAIT", "CLOSE_WAIT"]):
                logs.append(
                    self._log("forensic_artifact", "NETSTAT", "info",
                              line.strip(), {"raw": line})
                )
        return logs

    # ── Services / units ──────────────────────────────────────────
    def services(self) -> list:
        logs = []

        if IS_WINDOWS:
            try:
                out = self._run("sc query state= all")
                lines = out.splitlines()
                for i, line in enumerate(lines):
                    if "SERVICE_NAME:" in line:
                        name  = line.split("SERVICE_NAME:")[1].strip()
                        state = ""
                        for j in range(i, min(i + 10, len(lines))):
                            if "STATE" in lines[j]:
                                state = lines[j].split(":")[1].strip()
                                break
                        eid = "STOPPED_SERVICE" if "STOPPED" in state else "SERVICE"
                        lvl = "warning"          if "STOPPED" in state else "info"
                        logs.append(
                            self._log("forensic_artifact", eid, lvl,
                                      f"Service: {name} [{state}]",
                                      {"name": name, "state": state})
                        )
            except Exception:
                pass
            return logs

        # Linux: systemd
        if shutil.which("systemctl"):
            out = self._run(
                "systemctl list-units --type=service --all --no-pager --no-legend 2>/dev/null"
            )
            for line in out.splitlines():
                if line.strip():
                    parts = line.split()
                    name  = parts[0] if parts else "?"
                    state = parts[3] if len(parts) > 3 else "?"
                    eid   = "STOPPED_SERVICE" if state in ("inactive", "failed") else "SERVICE"
                    lvl   = "warning"          if state == "failed"               else "info"
                    logs.append(
                        self._log("forensic_artifact", eid, lvl,
                                  f"Unit: {name} [{state}]",
                                  {"unit": name, "state": state, "raw": line})
                    )
        # Fallback: SysV / OpenRC
        elif os.path.isdir("/etc/init.d"):
            for svc in os.listdir("/etc/init.d"):
                logs.append(
                    self._log("forensic_artifact", "SERVICE", "info",
                              f"init.d service: {svc}", {"name": svc})
                )
        return logs

    # ── Persistence: registry (Windows) / cron+autostart (Linux) ──
    def registry_persistence(self) -> list:
        """Windows registry run keys."""
        if not IS_WINDOWS:
            return []
        logs = []
        keys = [
            r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Run",
            r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Run",
            r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce",
            r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce",
            r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon",
            r"HKLM\SYSTEM\CurrentControlSet\Services",
        ]
        for key in keys:
            out = self._run(f'reg query "{key}"')
            for line in out.splitlines():
                if "REG_" in line:
                    logs.append(
                        self._log("forensic_artifact", "REG_PERSIST", "warning",
                                  f"Registry: {key} -> {line.strip()[:120]}",
                                  {"key": key, "value": line.strip()})
                    )
        return logs

    def linux_persistence(self) -> list:
        """Linux persistence: cron jobs, systemd user units, autostart files."""
        if not IS_LINUX:
            return []
        logs = []

        # System-wide crontab
        for cron_file in ["/etc/crontab"]:
            if os.path.exists(cron_file):
                try:
                    for line in Path(cron_file).read_text(errors="ignore").splitlines():
                        line = line.strip()
                        if line and not line.startswith("#"):
                            logs.append(
                                self._log("forensic_artifact", "CRON", "warning",
                                          f"crontab: {line[:120]}", {"file": cron_file, "entry": line})
                            )
                except Exception:
                    pass

        # /etc/cron.d/*
        for f in glob.glob("/etc/cron.d/*"):
            if os.path.isfile(f):
                if self._is_recent(f):
                    try:
                        for line in Path(f).read_text(errors="ignore").splitlines():
                            line = line.strip()
                            if line and not line.startswith("#"):
                                logs.append(
                                    self._log("forensic_artifact", "CRON", "warning",
                                              f"cron.d: {line[:120]}", {"file": f, "entry": line})
                                )
                    except Exception:
                        pass

        # User crontabs in /var/spool/cron (Fedora/Arch) or /var/spool/cron/crontabs (Ubuntu)
        for spool in ["/var/spool/cron", "/var/spool/cron/crontabs"]:
            if os.path.isdir(spool):
                for user_cron in os.listdir(spool):
                    fpath = os.path.join(spool, user_cron)
                    if os.path.isfile(fpath):
                        try:
                            for line in Path(fpath).read_text(errors="ignore").splitlines():
                                line = line.strip()
                                if line and not line.startswith("#"):
                                    logs.append(
                                        self._log("forensic_artifact", "CRON", "warning",
                                                  f"user cron ({user_cron}): {line[:120]}",
                                                  {"file": fpath, "user": user_cron, "entry": line})
                                    )
                        except Exception:
                            pass

        # Systemd user/system unit files recently modified
        unit_dirs = [
            "/etc/systemd/system",
            "/usr/lib/systemd/system",
            os.path.expanduser("~/.config/systemd/user"),
        ]
        for d in unit_dirs:
            if os.path.isdir(d):
                for uf in glob.glob(os.path.join(d, "*.service")):
                    if self._is_recent(uf):
                        mod = datetime.fromtimestamp(os.path.getmtime(uf)).isoformat()
                        logs.append(
                            self._log("forensic_artifact", "SYSTEMD_UNIT", "warning",
                                      f"Systemd unit (recent): {os.path.basename(uf)}",
                                      {"path": uf, "modified": mod})
                        )

        # XDG autostart
        autostart_dirs = [
            "/etc/xdg/autostart",
            os.path.expanduser("~/.config/autostart"),
        ]
        for d in autostart_dirs:
            if os.path.isdir(d):
                for item in os.listdir(d):
                    full = os.path.join(d, item)
                    if self._is_recent(full):
                        mod = datetime.fromtimestamp(os.path.getmtime(full)).isoformat()
                        logs.append(
                            self._log("forensic_artifact", "AUTOSTART", "warning",
                                      f"Autostart: {item}", {"path": full, "modified": mod})
                        )

        # /etc/profile.d  (scripts sourced at login)
        if os.path.isdir("/etc/profile.d"):
            for f in os.listdir("/etc/profile.d"):
                full = os.path.join("/etc/profile.d", f)
                if self._is_recent(full):
                    mod = datetime.fromtimestamp(os.path.getmtime(full)).isoformat()
                    logs.append(
                        self._log("forensic_artifact", "PROFILE_D", "warning",
                                  f"profile.d (recent): {f}", {"path": full, "modified": mod})
                    )
        return logs

    # ── Scheduled tasks (Windows) / at/cron summary (Linux) ───────
    def scheduled_tasks(self) -> list:
        logs = []
        if IS_WINDOWS:
            out = self._run("schtasks /query /fo csv /v", timeout=30)
            for line in out.splitlines()[1:]:
                if line.strip() and len(line) > 10:
                    logs.append(
                        self._log("forensic_artifact", "SCHTASK", "info",
                                  line.strip()[:200], {"task": line})
                    )
        else:
            # Summarise cron + at jobs
            if shutil.which("atq"):
                out = self._run("atq 2>/dev/null")
                for line in out.splitlines():
                    if line.strip():
                        logs.append(
                            self._log("forensic_artifact", "AT_JOB", "info",
                                      f"at job: {line.strip()}", {"raw": line})
                        )
        return logs

    # ── Prefetch (Windows-only) ────────────────────────────────────
    def prefetch(self) -> list:
        if not IS_WINDOWS:
            return []
        logs = []
        pf_dir = r"C:\Windows\Prefetch"
        if os.path.exists(pf_dir):
            for pf in glob.glob(os.path.join(pf_dir, "*.pf")):
                if self._is_recent(pf):
                    mod  = datetime.fromtimestamp(os.path.getmtime(pf)).isoformat()
                    name = os.path.basename(pf)
                    logs.append(
                        self._log("forensic_artifact", "PREFETCH", "info",
                                  f"Prefetch: {name}", {"file": name, "modified": mod})
                    )
        return logs

    # ── Shell history ──────────────────────────────────────────────
    def shell_history(self) -> list:
        """Collect PowerShell history (Windows) and bash/zsh/fish history (Linux)."""
        logs = []

        if IS_WINDOWS:
            patterns = [
                r"C:\Users\*\AppData\Roaming\Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt",
                os.path.expanduser(
                    r"~\AppData\Roaming\Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt"
                ),
            ]
            event_id = "PS_HISTORY"
            label    = "PowerShell"
        else:
            home = os.path.expanduser("~")
            patterns = [
                os.path.join(home, ".bash_history"),
                os.path.join(home, ".zsh_history"),
                os.path.join(home, ".local/share/fish/fish_history"),
                os.path.join(home, ".sh_history"),
                os.path.join(home, ".history"),
                "/root/.bash_history",
                "/root/.zsh_history",
            ]
            event_id = "SHELL_HISTORY"
            label    = "Shell"

        for pattern in patterns:
            for hist in glob.glob(pattern):
                if not self._is_recent(hist):
                    continue
                try:
                    with open(hist, encoding="utf-8", errors="ignore") as f:
                        for line in f:
                            cmd = line.strip()
                            # zsh history format: ": <timestamp>:<elapsed>;<command>"
                            if cmd.startswith(": ") and ";" in cmd:
                                cmd = cmd.split(";", 1)[1]
                            if cmd:
                                logs.append(
                                    self._log(
                                        "forensic_artifact", event_id, "info",
                                        f"{label}: {cmd[:200]}",
                                        {"file": hist, "command": cmd},
                                    )
                                )
                except Exception:
                    pass
        return logs

    # Keep original name as alias for Windows compatibility
    def powershell_history(self) -> list:
        return self.shell_history()

    # ── Startup items ──────────────────────────────────────────────
    def startup_items(self) -> list:
        logs = []

        if IS_WINDOWS:
            paths = [
                os.path.expanduser(
                    r"~\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup"
                ),
                r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs\Startup",
            ]
            for p in paths:
                if os.path.exists(p):
                    for item in os.listdir(p):
                        full = os.path.join(p, item)
                        if self._is_recent(full):
                            mod = datetime.fromtimestamp(os.path.getmtime(full)).isoformat()
                            logs.append(
                                self._log("forensic_artifact", "STARTUP", "warning",
                                          f"Startup item: {item}",
                                          {"path": full, "modified": mod})
                            )
        else:
            # Covered by linux_persistence(); return empty to avoid duplication
            pass

        return logs

    # ── User accounts ──────────────────────────────────────────────
    def user_accounts(self) -> list:
        logs = []

        if IS_WINDOWS:
            out = self._run("net user")
            for line in out.splitlines():
                if (line.strip()
                        and not line.startswith("User accounts")
                        and "---" not in line
                        and "command" not in line.lower()):
                    for user in line.split():
                        if user.strip():
                            logs.append(
                                self._log("forensic_artifact", "USER_ACCOUNT", "info",
                                          f"Local user: {user}", {"username": user})
                            )
        else:
            # Parse /etc/passwd for real accounts (UID >= 1000 or root)
            try:
                for line in Path("/etc/passwd").read_text(errors="ignore").splitlines():
                    if not line.strip() or line.startswith("#"):
                        continue
                    parts = line.split(":")
                    if len(parts) < 4:
                        continue
                    uid = int(parts[2]) if parts[2].isdigit() else -1
                    if uid == 0 or uid >= 1000:
                        logs.append(
                            self._log(
                                "forensic_artifact", "USER_ACCOUNT", "info",
                                f"User: {parts[0]} (UID {uid})",
                                {
                                    "username": parts[0], "uid": uid,
                                    "gid": parts[3], "home": parts[5],
                                    "shell": parts[6] if len(parts) > 6 else "",
                                },
                            )
                        )
            except Exception:
                pass

            # Sudo/wheel membership
            for group_file in ["/etc/group"]:
                if os.path.exists(group_file):
                    try:
                        for line in Path(group_file).read_text(errors="ignore").splitlines():
                            if line.startswith(("sudo:", "wheel:", "admin:")):
                                logs.append(
                                    self._log("forensic_artifact", "SUDO_GROUP", "warning",
                                              f"Privileged group: {line.strip()}",
                                              {"entry": line.strip()})
                                )
                    except Exception:
                        pass

        return logs

    # ── Windows Event Logs ─────────────────────────────────────────
    def event_logs_windows(self, log_names=("Security", "System", "Application")) -> list:
        if not IS_WINDOWS:
            return []
        logs   = []
        since  = (datetime.now() - timedelta(hours=self.hours)).strftime("%Y-%m-%dT%H:%M:%S")
        for log_name in log_names:
            try:
                query = f"*[System[TimeCreated[@SystemTime>='{since}']]]"
                cmd   = f'wevtutil qe {log_name} /q:"{query}" /f:text /rd:true /c:500'
                out   = self._run(cmd, timeout=30)
                current_event: dict = {}
                for line in out.splitlines():
                    line = line.strip()
                    if line.startswith("Event["):
                        if current_event.get("event_id"):
                            logs.append(
                                self._log("windows", current_event["event_id"],
                                          "info", current_event.get("message", ""),
                                          current_event)
                            )
                        current_event = {}
                    elif ":" in line:
                        k, _, v = line.partition(":")
                        k = k.strip().lower().replace(" ", "_")
                        current_event[k] = v.strip()
                        if k == "id":
                            current_event["event_id"] = v.strip()
                if current_event.get("event_id"):
                    logs.append(
                        self._log("windows", current_event["event_id"], "info",
                                  current_event.get("message", ""), current_event)
                    )
            except Exception:
                pass
        return logs

    # ── Linux journal / auth logs ──────────────────────────────────
    def linux_logs(self) -> list:
        """Collect recent journal entries and auth/secure log lines."""
        if not IS_LINUX:
            return []
        logs = []
        since_str = (datetime.now() - timedelta(hours=self.hours)).strftime("%Y-%m-%d %H:%M:%S")

        # journalctl (systemd-based: Ubuntu, Fedora, Arch, ...)
        if shutil.which("journalctl"):
            out = self._run(
                f'journalctl --since "{since_str}" --no-pager -o short-iso -n 2000 2>/dev/null'
            )
            for line in out.splitlines():
                if line.strip():
                    level = "warning" if any(
                        k in line.lower() for k in ("error", "fail", "crit", "alert", "sudo", "su:")
                    ) else "info"
                    logs.append(
                        self._log("journal", "JOURNAL", level, line.strip()[:300],
                                  {"raw": line})
                    )

        # Fallback: text auth/secure logs
        log_paths = [
            "/var/log/auth.log",   # Ubuntu / Debian
            "/var/log/secure",     # Fedora / RHEL / Arch
            "/var/log/messages",
        ]
        for lp in log_paths:
            if os.path.exists(lp) and self._is_recent(lp):
                try:
                    with open(lp, encoding="utf-8", errors="ignore") as f:
                        for line in f:
                            line = line.rstrip()
                            if not line:
                                continue
                            level = "warning" if any(
                                k in line.lower()
                                for k in ("fail", "error", "sudo", "invalid", "refused")
                            ) else "info"
                            logs.append(
                                self._log("syslog", "SYSLOG", level, line[:300], {"raw": line})
                            )
                except Exception:
                    pass
        return logs

    # ── Installed packages (Linux) ─────────────────────────────────
    def linux_packages(self) -> list:
        if not IS_LINUX:
            return []
        logs = []
        pkg_cmds = {
            "rpm":    "rpm -qa --queryformat '%{NAME} %{VERSION} %{INSTALLTIME:date}\\n' 2>/dev/null",
            "dpkg":   "dpkg-query -W -f='${Package} ${Version} ${Status}\\n' 2>/dev/null",
            "pacman": "pacman -Q 2>/dev/null",
        }
        for tool, cmd in pkg_cmds.items():
            if shutil.which(tool):
                out = self._run(cmd, timeout=60)
                for line in out.splitlines():
                    if line.strip():
                        logs.append(
                            self._log("forensic_artifact", "PACKAGE", "info",
                                      f"pkg ({tool}): {line.strip()[:150]}",
                                      {"manager": tool, "entry": line.strip()})
                        )
                break   # use only the first available package manager
        return logs

    # ── Loaded kernel modules (Linux) ──────────────────────────────
    def linux_modules(self) -> list:
        if not IS_LINUX:
            return []
        logs = []
        out = self._run("lsmod 2>/dev/null")
        for line in out.splitlines()[1:]:   # skip header
            if line.strip():
                parts = line.split()
                logs.append(
                    self._log("forensic_artifact", "KMOD", "info",
                              f"Module: {parts[0]}", {"raw": line.strip()})
                )
        return logs

    # ── SUID/SGID binaries (Linux) ─────────────────────────────────
    def linux_suid(self) -> list:
        if not IS_LINUX:
            return []
        logs = []
        out = self._run(
            "find /usr /bin /sbin -maxdepth 4 -perm /6000 -type f 2>/dev/null", timeout=60
        )
        for line in out.splitlines():
            f = line.strip()
            if f:
                logs.append(
                    self._log("forensic_artifact", "SUID", "warning",
                              f"SUID/SGID: {f}", {"path": f})
                )
        return logs

    # ── /etc/hosts / hosts.allow/deny ─────────────────────────────
    def hosts_file(self) -> list:
        logs = []
        paths = ["/etc/hosts", "/etc/hosts.allow", "/etc/hosts.deny"]
        if IS_WINDOWS:
            paths = [r"C:\Windows\System32\drivers\etc\hosts"]
        for p in paths:
            if os.path.exists(p):
                try:
                    for line in Path(p).read_text(errors="ignore").splitlines():
                        line = line.strip()
                        if line and not line.startswith("#"):
                            logs.append(
                                self._log("forensic_artifact", "HOSTS_FILE", "info",
                                          f"{p}: {line[:120]}", {"file": p, "entry": line})
                            )
                except Exception:
                    pass
        return logs

    # ── SSH keys / authorized_keys ─────────────────────────────────
    def ssh_keys(self) -> list:
        if IS_WINDOWS:
            return []
        logs = []
        # Iterate all home dirs
        home_dirs = []
        try:
            for line in Path("/etc/passwd").read_text(errors="ignore").splitlines():
                if line.strip() and not line.startswith("#"):
                    parts = line.split(":")
                    if len(parts) >= 6 and os.path.isdir(parts[5]):
                        home_dirs.append(parts[5])
        except Exception:
            home_dirs = [os.path.expanduser("~")]

        for home in home_dirs:
            for fname in ["authorized_keys", "authorized_keys2", "id_rsa.pub", "id_ed25519.pub"]:
                full = os.path.join(home, ".ssh", fname)
                if os.path.exists(full):
                    try:
                        content = Path(full).read_text(errors="ignore")[:500]
                        logs.append(
                            self._log("forensic_artifact", "SSH_KEY", "warning",
                                      f"SSH key file: {full}",
                                      {"path": full, "snippet": content})
                        )
                    except Exception:
                        pass
        return logs

    # ── DNS cache ──────────────────────────────────────────────────
    def dns_cache(self) -> list:
        logs = []

        if IS_WINDOWS:
            out = self._run("ipconfig /displaydns", timeout=15)
            current: dict = {}
            for line in out.splitlines():
                line = line.strip()
                if "Record Name" in line:
                    if current.get("name"):
                        logs.append(
                            self._log("forensic_artifact", "DNS_CACHE", "info",
                                      f"DNS: {current.get('name')} -> {current.get('data', '?')}",
                                      dict(current))
                        )
                    current = {"name": line.split(":")[-1].strip()}
                elif "Data" in line and current.get("name"):
                    current["data"] = line.split(":")[-1].strip()
            return logs

        # Linux: systemd-resolve
        if shutil.which("resolvectl"):
            out = self._run("resolvectl statistics 2>/dev/null")
            for line in out.splitlines():
                if line.strip():
                    logs.append(
                        self._log("forensic_artifact", "DNS_CACHE", "info",
                                  f"resolvectl: {line.strip()}", {"raw": line})
                    )
        elif shutil.which("systemd-resolve"):
            out = self._run("systemd-resolve --statistics 2>/dev/null")
            for line in out.splitlines():
                if line.strip():
                    logs.append(
                        self._log("forensic_artifact", "DNS_CACHE", "info",
                                  f"systemd-resolve: {line.strip()}", {"raw": line})
                    )
        # nscd cache (older distros)
        elif shutil.which("nscd"):
            out = self._run("nscd -g 2>/dev/null")
            for line in out.splitlines():
                if line.strip():
                    logs.append(
                        self._log("forensic_artifact", "DNS_CACHE", "info",
                                  f"nscd: {line.strip()}", {"raw": line})
                    )
        else:
            logs.append(
                self._log("forensic_artifact", "DNS_CACHE", "info",
                          "DNS cache not available (no resolvectl/nscd found)", {})
            )
        return logs

    # ── ARP table ─────────────────────────────────────────────────
    def arp_table(self) -> list:
        logs = []
        out = self._run("arp -a" if IS_WINDOWS else "arp -an 2>/dev/null || ip neigh 2>/dev/null")
        for line in out.splitlines():
            if re.search(r"\d+\.\d+\.\d+\.\d+", line):
                logs.append(
                    self._log("forensic_artifact", "ARP", "info",
                              f"ARP: {line.strip()}", {"arp": line.strip()})
                )
        return logs

    # ── Drivers (Windows) / lsmod already covered ─────────────────
    def drivers(self) -> list:
        if not IS_WINDOWS:
            return []
        logs = []
        out = self._run("driverquery /fo csv /v", timeout=20)
        for line in out.splitlines()[1:]:
            if line.strip():
                logs.append(
                    self._log("forensic_artifact", "DRIVER", "info",
                              line.strip()[:200], {"driver": line.strip()})
                )
        return logs

    # ── Recent files ───────────────────────────────────────────────
    def recent_files(self) -> list:
        logs = []

        if IS_WINDOWS:
            recent = os.path.expanduser(r"~\AppData\Roaming\Microsoft\Windows\Recent")
            if os.path.exists(recent):
                for f in glob.glob(os.path.join(recent, "*")):
                    if self._is_recent(f):
                        mod = datetime.fromtimestamp(os.path.getmtime(f)).isoformat()
                        logs.append(
                            self._log("forensic_artifact", "RECENT_FILE", "info",
                                      f"Recent: {os.path.basename(f)}",
                                      {"path": f, "modified": mod})
                        )
        else:
            # XDG recent files: ~/.local/share/recently-used.xbel
            xbel = os.path.expanduser("~/.local/share/recently-used.xbel")
            if os.path.exists(xbel) and self._is_recent(xbel):
                try:
                    import xml.etree.ElementTree as ET
                    tree = ET.parse(xbel)
                    for bookmark in tree.getroot().findall("bookmark"):
                        href = bookmark.get("href", "")
                        mod  = bookmark.get("modified", "")
                        logs.append(
                            self._log("forensic_artifact", "RECENT_FILE", "info",
                                      f"Recent: {href[:120]}",
                                      {"href": href, "modified": mod})
                        )
                except Exception:
                    pass
        return logs

    # ── Open file descriptors (Linux) ─────────────────────────────
    def open_files(self) -> list:
        if not IS_LINUX:
            return []
        logs = []
        cmd = "lsof -nP 2>/dev/null | head -500" if shutil.which("lsof") else ""
        if not cmd:
            return []
        out = self._run(cmd, timeout=30)
        for line in out.splitlines()[1:]:
            if line.strip():
                logs.append(
                    self._log("forensic_artifact", "OPEN_FILE", "info",
                              line.strip()[:200], {"lsof": line.strip()})
                )
        return logs

    # ── Safe command runner ────────────────────────────────────────
    def run_safe_command(self, command: str) -> dict:
        cmd_lower = command.strip().lower()
        safe = any(cmd_lower.startswith(s.lower()) for s in SAFE_COMMANDS)
        if not safe:
            return {"error": "Command not in safe allowlist", "output": ""}
        try:
            out = subprocess.check_output(
                command, shell=True, text=True,
                stderr=subprocess.STDOUT,
                timeout=30, errors="ignore",
            )
            return {
                "command":   command,
                "output":    out[:50000],
                "hostname":  self.hostname,
                "timestamp": self._now(),
                "exit_code": 0,
            }
        except subprocess.CalledProcessError as e:
            return {
                "command":   command,
                "output":    (e.output or "")[:10000],
                "exit_code": e.returncode,
                "hostname":  self.hostname,
                "timestamp": self._now(),
            }
        except Exception as e:
            return {"error": str(e), "command": command, "output": ""}

    # ── Full collection ────────────────────────────────────────────
    def full_collection(self) -> list:
        all_logs: list = []

        # Shared collectors
        shared = [
            self.system_info,
            self.user_accounts,
            self.processes,
            self.network_connections,
            self.services,
            self.scheduled_tasks,
            self.dns_cache,
            self.arp_table,
            self.recent_files,
            self.hosts_file,
        ]
        # Windows-specific
        if IS_WINDOWS:
            shared += [
                self.registry_persistence,
                self.prefetch,
                self.drivers,
                self.startup_items,
                self.event_logs_windows,
            ]
        # Linux-specific
        if IS_LINUX:
            shared += [
                self.linux_persistence,
                self.linux_logs,
                self.linux_packages,
                self.linux_modules,
                self.linux_suid,
                self.ssh_keys,
                self.open_files,
            ]

        # Always include shell history
        shared.append(self.shell_history)

        for fn in shared:
            try:
                all_logs.extend(fn())
            except Exception:
                pass
        return all_logs


# ═══════════════════════════════════════════════════════════════════
# Task dispatcher
# ═══════════════════════════════════════════════════════════════════
class TaskDispatcher:
    def __init__(self, collector: ForensicCollector, client: ATLASClient, log_cb):
        self.collector = collector
        self.client    = client
        self.log       = log_cb

    def execute(self, task: dict):
        task_id   = task["task_id"]
        task_type = task["task_type"]
        command   = task.get("command", "")
        self.log(f"[TASK] {task_type} / {task_id[:8]}…")
        try:
            params: dict = {}
            try:
                params = json.loads(command)
            except Exception:
                params = {"raw": command}

            if task_type == "collect":
                hours = params.get("hours", self.collector.hours)
                self.collector.hours = hours
                logs = self.collector.full_collection()
                self.client.submit_task_result(
                    task_id, "done", {"logs": logs, "count": len(logs)}
                )
                self.log(f"[TASK] Collected {len(logs)} artifacts")

            elif task_type == "query":
                artifact = params.get("artifact", "processes")
                fn_map = {
                    "processes":      self.collector.processes,
                    "network":        self.collector.network_connections,
                    "services":       self.collector.services,
                    "registry":       self.collector.registry_persistence,
                    "users":          self.collector.user_accounts,
                    "prefetch":       self.collector.prefetch,
                    "dns":            self.collector.dns_cache,
                    "arp":            self.collector.arp_table,
                    "drivers":        self.collector.drivers,
                    "startup":        self.collector.startup_items,
                    "ps_history":     self.collector.shell_history,
                    "shell_history":  self.collector.shell_history,
                    "recent_files":   self.collector.recent_files,
                    "scheduled_tasks":self.collector.scheduled_tasks,
                    "event_logs":     self.collector.event_logs_windows,
                    # Linux-specific
                    "linux_persist":  self.collector.linux_persistence,
                    "linux_logs":     self.collector.linux_logs,
                    "linux_packages": self.collector.linux_packages,
                    "linux_modules":  self.collector.linux_modules,
                    "linux_suid":     self.collector.linux_suid,
                    "ssh_keys":       self.collector.ssh_keys,
                    "open_files":     self.collector.open_files,
                    "hosts":          self.collector.hosts_file,
                }
                fn = fn_map.get(artifact)
                if fn:
                    logs = fn()
                    self.client.submit_task_result(
                        task_id, "done", {"logs": logs, "count": len(logs)}
                    )
                    self.log(f"[TASK] Query '{artifact}': {len(logs)} items")
                else:
                    self.client.submit_task_result(
                        task_id, "failed", {}, f"Unknown artifact: {artifact}"
                    )

            elif task_type == "artifact":
                artifact_type = params.get("type", "")
                result = {"type": artifact_type, "hostname": self.collector.hostname}
                if artifact_type == "system_info":
                    result["logs"] = self.collector.system_info()
                self.client.submit_task_result(task_id, "done", result)
                self.log(f"[TASK] Artifact '{artifact_type}' done")

            elif task_type == "safe_shell":
                result = self.collector.run_safe_command(command)
                if "error" in result and not result.get("output"):
                    self.client.submit_task_result(task_id, "failed", result, result["error"])
                    self.log(f"[TASK] Shell blocked: {result['error']}")
                else:
                    log_entry = self.collector._log(
                        "forensic_artifact", "SHELL_RESULT", "info",
                        f"CMD: {command[:80]} | {result.get('output','')[:200]}",
                        result,
                    )
                    self.client.ingest(log_entry)
                    self.client.submit_task_result(task_id, "done", result)
                    self.log(f"[TASK] Shell done: {len(result.get('output',''))} chars")

            else:
                self.client.submit_task_result(
                    task_id, "failed", {}, f"Unknown task type: {task_type}"
                )

        except Exception as e:
            self.client.submit_task_result(task_id, "failed", {}, str(e))
            self.log(f"[TASK] Error: {e}")


# ═══════════════════════════════════════════════════════════════════
# GUI
# ═══════════════════════════════════════════════════════════════════
class AgentGUI:
    def __init__(self):
        self.config     = self._load_config()
        self.agent_id   = get_agent_id()
        self.hostname   = socket.gethostname()
        self.running    = False
        self.thread     = None
        self.client     = None
        self.collector  = None
        self.dispatcher = None
        self._setup_ui()

    def _load_config(self):
        cfg = dict(DEFAULT_CONFIG)
        try:
            p = Path("config.json")
            if p.exists():
                cfg.update(json.loads(p.read_text()))
        except Exception:
            pass
        return cfg

    def _setup_ui(self):
        self.root = tk.Tk()

        # Windows Taskbar Icon Fix (AppUserModelID)
        if IS_WINDOWS:
            try:
                myappid = 'atlas.forensic.agent.v3'
                ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(myappid)
            except Exception:
                pass

        self.root.title(f"ATLAS Forensic Agent v3.1  [{platform.system()}]")
        self.root.geometry("860x660")
        self.root.resizable(True, True)
        self.root.configure(bg="#0d1117")

        # Set icon
        try:
            icon_path = resource_path("atlas.ico")
            if os.path.exists(icon_path):
                if IS_WINDOWS:
                    self.root.iconbitmap(icon_path)
                else:
                    # For non-Windows, iconphoto is more likely to work with .ico
                    # or we could just skip if it fails.
                    img = tk.PhotoImage(file=icon_path)
                    self.root.iconphoto(True, img)
        except Exception:
            pass

        BG0, BG1, BG2 = "#0d1117", "#161b22", "#1c2230"
        BORDER = "#30363d"
        TEXT0, TEXT1 = "#e6edf3", "#7d8590"
        GREEN, RED, BLUE, ORANGE = "#3fb950", "#f85149", "#388bfd", "#e3703a"

        style = ttk.Style()
        style.theme_use("clam")
        style.configure(".",       background=BG1, foreground=TEXT0, font=("Consolas", 10))
        style.configure("TFrame",  background=BG1)
        style.configure("TLabel",  background=BG1, foreground=TEXT0)
        style.configure("TButton", background=BG2, foreground=TEXT0,
                        bordercolor=BORDER, focuscolor=BG2, padding=(8, 4))
        style.map("TButton",          background=[("active", BLUE)])
        style.configure("Primary.TButton", background=BLUE, foreground="white")
        style.map("Primary.TButton",  background=[("active", "#2672d1")])
        style.configure("Danger.TButton",  background=RED, foreground="white")
        style.map("Danger.TButton",   background=[("active", "#c73e3a")])
        style.configure("TEntry",     fieldbackground=BG2, foreground=TEXT0, insertcolor=TEXT0)
        style.configure("TSeparator", background=BORDER)
        style.configure("TLabelframe",       background=BG1, foreground=TEXT1)
        style.configure("TLabelframe.Label", background=BG1, foreground=TEXT1)
        style.configure("TNotebook",     background=BG0, bordercolor=BORDER)
        style.configure("TNotebook.Tab", background=BG2, foreground=TEXT1, padding=(12, 6))
        style.map("TNotebook.Tab",
                  background=[("selected", BG1)],
                  foreground=[("selected", TEXT0)])

        # ── Header ─────────────────────────────────────────────────
        hdr = tk.Frame(self.root, bg=BG1)
        hdr.pack(fill="x")

        title_row = tk.Frame(hdr, bg=BG1)
        title_row.pack(fill="x", padx=16, pady=(12, 0))
        tk.Label(title_row, text="ATLAS", font=("Consolas", 20, "bold"),
                 bg=BG1, fg=BLUE).pack(side="left")
        tk.Label(title_row, text=f" Forensic Agent v3.1  [{platform.system()}]",
                 font=("Consolas", 13), bg=BG1, fg=TEXT1).pack(side="left", pady=4)

        # Admin badge
        admin_text  = "● ROOT"  if is_admin() else "● USER"
        admin_color = GREEN     if is_admin() else ORANGE
        self.admin_lbl = tk.Label(title_row, text=admin_text,
                                   font=("Consolas", 10, "bold"), bg=BG1, fg=admin_color)
        self.admin_lbl.pack(side="right", padx=4)

        info_row = tk.Frame(hdr, bg=BG1)
        info_row.pack(fill="x", padx=16, pady=(0, 10))
        tk.Label(info_row,
                 text=f"Host: {self.hostname}  |  Agent ID: {self.agent_id[:16]}…",
                 font=("Consolas", 9), bg=BG1, fg=TEXT1).pack(side="left")

        self.status_frame = tk.Frame(info_row, bg=BG1)
        self.status_frame.pack(side="right")
        self.status_dot = tk.Label(self.status_frame, text="●",
                                    font=("Consolas", 12), bg=BG1, fg=RED)
        self.status_dot.pack(side="left")
        self.status_lbl = tk.Label(self.status_frame, text=" Offline",
                                    font=("Consolas", 9), bg=BG1, fg=TEXT1)
        self.status_lbl.pack(side="left")

        tk.Frame(self.root, bg=BORDER, height=1).pack(fill="x")

        # ── Config panel ───────────────────────────────────────────
        cfg_frame = ttk.LabelFrame(self.root, text=" Connection ", padding=(10, 6))
        cfg_frame.pack(fill="x", padx=14, pady=(10, 0))
        row1 = ttk.Frame(cfg_frame)
        row1.pack(fill="x")
        ttk.Label(row1, text="ATLAS URL:", width=12).pack(side="left")
        self.url_var = tk.StringVar(value=self.config["atlas_url"])
        ttk.Entry(row1, textvariable=self.url_var, width=40).pack(side="left", padx=(0, 10))
        ttk.Label(row1, text="Key:", width=5).pack(side="left")
        self.key_var = tk.StringVar(value=self.config["api_key"])
        ttk.Entry(row1, textvariable=self.key_var, width=22, show="*").pack(side="left", padx=(0, 10))
        ttk.Label(row1, text="Interval(s):").pack(side="left")
        self.interval_var = tk.StringVar(value=str(self.config["checkin_interval"]))
        ttk.Entry(row1, textvariable=self.interval_var, width=6).pack(side="left", padx=(0, 10))

        # ── Control buttons ────────────────────────────────────────
        btn_row = ttk.Frame(self.root)
        btn_row.pack(fill="x", padx=14, pady=8)

        self.run_btn = ttk.Button(btn_row, text="▶  Start Agent",
                                   style="Primary.TButton",
                                   command=self.toggle_agent, width=18)
        self.run_btn.pack(side="left", padx=(0, 8))

        elevate_label = "⬆  Run as Admin" if IS_WINDOWS else "⬆  Run as Root"
        ttk.Button(btn_row, text=elevate_label, command=self.elevate,
                   style="Danger.TButton", width=18).pack(side="left", padx=(0, 8))

        ttk.Button(btn_row, text="⚡ Collect Now",
                   command=self.collect_now, width=15).pack(side="left", padx=(0, 8))
        ttk.Button(btn_row, text="🔍 Full Collection",
                   command=self.full_collect_now, width=16).pack(side="left", padx=(0, 8))

        self.hours_var = tk.StringVar(value=str(self.config["collection_hours"]))
        ttk.Label(btn_row, text="Hours:").pack(side="left")
        ttk.Entry(btn_row, textvariable=self.hours_var, width=6).pack(side="left", padx=(2, 8))

        # ── Notebook tabs ──────────────────────────────────────────
        nb = ttk.Notebook(self.root)
        nb.pack(fill="both", expand=True, padx=14, pady=(0, 12))

        # Log tab
        log_tab = ttk.Frame(nb)
        nb.add(log_tab, text=" Activity Log ")
        self.log_box = scrolledtext.ScrolledText(
            log_tab, wrap="word", height=14,
            bg=BG0, fg=TEXT0, font=("Consolas", 9),
            insertbackground=TEXT0, borderwidth=0, relief="flat",
        )
        self.log_box.pack(fill="both", expand=True, padx=2, pady=2)
        self.log_box.tag_configure("info", foreground=TEXT0)
        self.log_box.tag_configure("ok",   foreground=GREEN)
        self.log_box.tag_configure("warn", foreground=ORANGE)
        self.log_box.tag_configure("err",  foreground=RED)
        self.log_box.tag_configure("task", foreground=BLUE)
        self.log_box.configure(state="disabled")

        # Stats tab
        stats_tab = ttk.Frame(nb)
        nb.add(stats_tab, text=" Stats ")
        self.stats_text = tk.Text(
            stats_tab, wrap="word", height=14,
            bg=BG0, fg=TEXT0, font=("Consolas", 9),
            borderwidth=0, relief="flat", state="disabled",
        )
        self.stats_text.pack(fill="both", expand=True, padx=2, pady=2)

        # Settings tab
        cfg_tab = ttk.Frame(nb)
        nb.add(cfg_tab, text=" Settings ")
        self._build_settings_tab(cfg_tab)

        # ── Stats tracking ─────────────────────────────────────────
        self.stats = {
            "checkins": 0, "logs_sent": 0, "tasks_done": 0,
            "tasks_failed": 0, "last_checkin": "Never", "errors": 0,
        }

        self.root.protocol("WM_DELETE_WINDOW", self._on_close)
        self._refresh_stats()

    def _build_settings_tab(self, parent):
        frame = ttk.Frame(parent, padding=12)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text="Collection Hours:").grid(row=0, column=0, sticky="w", pady=4)
        ttk.Entry(frame, textvariable=self.hours_var, width=10).grid(row=0, column=1, sticky="w")
        ttk.Label(frame, text="Check-in Interval (s):").grid(row=1, column=0, sticky="w", pady=4)
        ttk.Entry(frame, textvariable=self.interval_var, width=10).grid(row=1, column=1, sticky="w")
        ttk.Button(frame, text="Save Config",
                   command=self._save_config).grid(row=2, column=0, pady=8, sticky="w")

        # Platform info
        ttk.Separator(frame, orient="horizontal").grid(
            row=3, column=0, columnspan=2, sticky="ew", pady=8
        )
        ttk.Label(frame, text="Platform info:", font=("Consolas", 9, "bold")).grid(
            row=4, column=0, columnspan=2, sticky="w"
        )
        info_lines = [
            f"OS      : {platform.system()} {platform.release()}",
            f"Arch    : {platform.machine()}",
            f"Python  : {sys.version.split()[0]}",
            f"Admin   : {'Yes' if is_admin() else 'No'}",
        ]
        if IS_LINUX:
            distro = ""
            try:
                distro = Path("/etc/os-release").read_text(errors="ignore")
                for line in distro.splitlines():
                    if line.startswith("PRETTY_NAME"):
                        distro = line.split("=")[1].strip().strip('"')
                        break
            except Exception:
                distro = "Unknown Linux"
            info_lines.append(f"Distro  : {distro}")
        for i, line in enumerate(info_lines):
            ttk.Label(frame, text=line, font=("Consolas", 9)).grid(
                row=5 + i, column=0, columnspan=2, sticky="w"
            )

    def _save_config(self):
        self.config["atlas_url"]         = self.url_var.get()
        self.config["api_key"]           = self.key_var.get()
        self.config["checkin_interval"]  = int(self.interval_var.get())
        self.config["collection_hours"]  = float(self.hours_var.get())
        try:
            Path("config.json").write_text(json.dumps(self.config, indent=2))
            self.log_msg("Config saved.", "ok")
        except Exception as e:
            self.log_msg(f"Save failed: {e}", "err")

    def log_msg(self, msg: str, tag: str = "info"):
        ts   = datetime.now().strftime("%H:%M:%S")
        full = f"[{ts}] {msg}\n"
        self.log_box.configure(state="normal")
        self.log_box.insert("end", full, tag)
        lines = int(self.log_box.index("end-1c").split(".")[0])
        if lines > LOG_BUFFER_MAX:
            self.log_box.delete("1.0", f"{lines - LOG_BUFFER_MAX}.0")
        self.log_box.see("end")
        self.log_box.configure(state="disabled")

    def _set_status(self, online: bool, text: str = ""):
        color = "#3fb950" if online else "#f85149"
        self.status_dot.config(fg=color)
        self.status_lbl.config(text=f" {text or ('Online' if online else 'Offline')}")

    def _refresh_stats(self):
        self.stats_text.configure(state="normal")
        self.stats_text.delete("1.0", "end")
        self.stats_text.insert(
            "end",
            f"  Check-ins     : {self.stats['checkins']}\n"
            f"  Logs sent     : {self.stats['logs_sent']}\n"
            f"  Tasks done    : {self.stats['tasks_done']}\n"
            f"  Tasks failed  : {self.stats['tasks_failed']}\n"
            f"  Errors        : {self.stats['errors']}\n"
            f"  Last check-in : {self.stats['last_checkin']}\n\n"
            f"  Agent ID : {self.agent_id}\n"
            f"  Hostname : {self.hostname}\n"
            f"  Admin    : {'Yes' if is_admin() else 'No'}\n"
            f"  Platform : {platform.platform()[:60]}\n"
        )
        self.stats_text.configure(state="disabled")
        self.root.after(5000, self._refresh_stats)

    def elevate(self):
        if is_admin():
            messagebox.showinfo("Privilege", "Already running as root/administrator.")
            return
        self.log_msg("Requesting privilege elevation…", "warn")
        if request_admin_elevation():
            self.root.destroy()
        else:
            if IS_LINUX:
                messagebox.showerror(
                    "Elevation Failed",
                    "Could not elevate.\n\n"
                    "Try running manually:\n  sudo python3 atlas_agent.py\n\n"
                    "Or install pkexec (polkit) for GUI elevation.",
                )
            else:
                messagebox.showerror("Elevation Failed", "UAC elevation was denied or failed.")

    def toggle_agent(self):
        if self.running:
            self.running = False
            if self.client:
                threading.Thread(target=self.client.go_offline, args=(self.agent_id,), daemon=True).start()
            self.run_btn.config(text="▶  Start Agent", style="Primary.TButton")
            self._set_status(False, "Stopped")
            self.log_msg("Agent stopped.", "warn")
        else:
            self._start_agent()

    def _start_agent(self):
        url = self.url_var.get().strip()
        key = self.key_var.get().strip()
        if not url:
            messagebox.showerror("Config", "ATLAS URL is required.")
            return
        self.client = ATLASClient(url, key)
        self.log_msg(f"Connecting to {url}…")
        if not self.client.health():
            messagebox.showerror("Connection", f"Cannot reach ATLAS at {url}\nCheck URL and network.")
            self.log_msg("Connection failed.", "err")
            return
        hours = float(self.hours_var.get() or "24")
        self.collector  = ForensicCollector(self.hostname, hours)
        self.dispatcher = TaskDispatcher(
            self.collector, self.client, lambda m: self.log_msg(m, "task")
        )
        self.running = True
        self.run_btn.config(text="■  Stop Agent", style="Danger.TButton")
        self._set_status(True, "Running")
        self.log_msg("Agent started. Sending initial collection…", "ok")
        self.thread = threading.Thread(target=self._agent_loop, daemon=True)
        self.thread.start()

    def _agent_loop(self):
        self._do_full_collection()
        while self.running:
            try:
                interval = int(self.interval_var.get() or "30")
                username = (
                    os.environ.get("USERNAME")
                    or os.environ.get("USER")
                    or "unknown"
                )
                tasks = self.client.checkin(
                    self.agent_id, self.hostname,
                    self._local_ip(), platform.platform(),
                    username, is_admin(),
                )
                self.stats["checkins"]    += 1
                self.stats["last_checkin"] = datetime.now().strftime("%H:%M:%S")
                if tasks:
                    self.log_msg(f"Received {len(tasks)} task(s)", "task")
                    for task in tasks:
                        self.dispatcher.execute(task)
                        self.stats["tasks_done"] += 1
                for _ in range(interval):
                    if not self.running:
                        break
                    time.sleep(1)
            except Exception as e:
                self.stats["errors"] += 1
                self.log_msg(f"Loop error: {e}", "err")
                time.sleep(10)

    def _do_full_collection(self):
        def run():
            self.log_msg("Starting full artifact collection…", "ok")
            try:
                logs = self.collector.full_collection()
                self.log_msg(f"Collected {len(logs)} artifacts, sending…", "ok")
                self.client.ingest_batch(logs)
                self.stats["logs_sent"] += len(logs)
                self.log_msg(f"Sent {len(logs)} artifacts to ATLAS.", "ok")
            except Exception as e:
                self.log_msg(f"Collection error: {e}", "err")
        threading.Thread(target=run, daemon=True).start()

    def collect_now(self):
        if not self.running:
            messagebox.showwarning("Not running", "Start the agent first.")
            return
        self.log_msg("Manual collect triggered…", "task")
        threading.Thread(target=self._do_full_collection, daemon=True).start()

    def full_collect_now(self):
        if not self.collector:
            hours = float(self.hours_var.get() or "24")
            url   = self.url_var.get().strip()
            key   = self.key_var.get().strip()
            self.client    = ATLASClient(url, key)
            self.collector = ForensicCollector(self.hostname, hours)
        self.log_msg("Full collection (standalone, no agent loop)…", "task")
        threading.Thread(target=self._do_full_collection, daemon=True).start()

    def _local_ip(self) -> str:
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            s.close()
            return ip
        except Exception:
            return "127.0.0.1"

    def _on_close(self):
        if self.running and self.client:
            self.client.go_offline(self.agent_id)
        self.running = False
        self.root.destroy()

    def run(self):
        self.log_msg("ATLAS Forensic Agent v3.1 ready.", "ok")
        self.log_msg(
            f"Host: {self.hostname}  "
            f"OS: {platform.system()}  "
            f"Admin: {'Yes' if is_admin() else 'No'}",
            "info",
        )
        self.log_msg("Configure ATLAS URL and press ▶ Start Agent.", "info")
        self.root.mainloop()


# ── Entry point ─────────────────────────────────────────────────────────────
if __name__ == "__main__":
    app = AgentGUI()
    app.run()