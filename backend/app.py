# app.py (final)
from fastapi import FastAPI, Depends, HTTPException, BackgroundTasks, WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import datetime, timedelta
import hashlib, asyncio, uuid, json, os, pathlib
from datetime import timezone
from contextlib import asynccontextmanager
from typing import List, Optional
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

from models import SessionLocal, LogEvent, Alert, TimelineEntry, Case, Agent, Task, engine
from detectors import run_all_detectors, get_engine_status, _sigma
from timeline import reconstruct_timeline, build_attack_chain

# ---------- WebSocket broadcast manager ----------
_main_loop: asyncio.AbstractEventLoop = None
_broadcast_queue: asyncio.Queue = None

class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []
    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active_connections.append(ws)
    def disconnect(self, ws: WebSocket):
        if ws in self.active_connections:
            self.active_connections.remove(ws)
    async def broadcast(self, msg: dict):
        dead = []
        for c in self.active_connections:
            try: await c.send_json(msg)
            except: dead.append(c)
        for c in dead: self.disconnect(c)

manager = ConnectionManager()

async def _queue_drainer():
    while True:
        item = await _broadcast_queue.get()
        await manager.broadcast(item)

@asynccontextmanager
async def lifespan(app: FastAPI):
    global _main_loop, _broadcast_queue
    _main_loop = asyncio.get_running_loop()
    _broadcast_queue = asyncio.Queue()
    drainer = asyncio.create_task(_queue_drainer())
    yield
    drainer.cancel()

def _enqueue(msg: dict):
    if _main_loop and _broadcast_queue:
        _main_loop.call_soon_threadsafe(_broadcast_queue.put_nowait, msg)

app = FastAPI(title="ATLAS", version="3.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# ---------- Pydantic schemas ----------
class LogCreate(BaseModel):
    source: str; hostname: str; timestamp: datetime; event_id: str
    level: str; message: str; raw_data: dict = {}; normalized: dict = {}

class AlertResponse(BaseModel):
    id: int; rule_name: str; severity: str; description: str
    mitre_technique: str; timestamp: datetime
    class Config: from_attributes = True

class CaseCreate(BaseModel):
    name: str; description: str = ""

class AgentCheckin(BaseModel):
    agent_id: str; hostname: str; ip_address: str; os_info: str
    username: str; is_admin: bool = False; agent_version: str = "3.0"

class TaskCreate(BaseModel):
    agent_id: str; task_type: str; command: str; created_by: str = "analyst"

class TaskResult(BaseModel):
    task_id: str; status: str; result: dict = {}; error: str = ""

def get_db():
    db = SessionLocal()
    try: yield db
    finally: db.close()

def compute_hash(log: LogCreate) -> str:
    # 1. Prepare data for hashing
    data_to_hash = dict(log.raw_data)
    
    # 2. For forensic artifacts (snapshots), we strip volatile fields 
    # to ensure the hash remains stable if the underlying state hasn't changed.
    if log.source == "forensic_artifact":
        unstable_keys = ["time", "timestamp", "last_seen", "last_checkin", "checkins", 
                         "logs_sent", "memory_info", "cpu_percent", "status", "uptime",
                         "io_counters", "cpu_times", "ctx_switches"]
        for k in unstable_keys:
            data_to_hash.pop(k, None)
            
    # 3. Generate JSON string of the (possibly sanitised) data
    raw_json = json.dumps(data_to_hash, sort_keys=True, default=str)
    
    # 4. Compute the base string for hashing.
    # CRITICAL: We EXCLUDE the top-level log.timestamp because it's just the 
    # time of collection, not part of the event's identity. 
    # Real event logs (Windows/Linux) have their actual event time inside 
    # the message or raw_data, which we've preserved above.
    base = f"{log.source}{log.hostname}{log.event_id}{log.message}{raw_json}"
        
    return hashlib.sha256(base.encode()).hexdigest()

# ---------- Background log processing ----------
def process_log_async(log_id: int):
    db = SessionLocal()
    try:
        log = db.query(LogEvent).filter(LogEvent.id == log_id).first()
        if not log: return
        events = [{"id": log.id, "source": log.source, "hostname": log.hostname,
                   "timestamp": log.timestamp, "event_id": log.event_id,
                   "level": log.level, "message": log.message}]
        for alert_data in run_all_detectors(events):
            alert = Alert(**alert_data)
            db.add(alert); db.flush()
            _enqueue({"type": "new_alert", "alert": {
                "id": alert.id, "rule_name": alert.rule_name, "severity": alert.severity,
                "description": alert.description, "mitre_technique": alert.mitre_technique,
                "timestamp": alert.timestamp.isoformat(),
            }})
        db.commit()
    finally: db.close()

# ---------- Core ingestion ----------
@app.post("/api/v1/ingest")
def ingest_log(log: LogCreate, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    h = compute_hash(log)
    if db.query(LogEvent).filter(LogEvent.hash == h).first():
        return {"status": "duplicate"}
    db_log = LogEvent(source=log.source, hostname=log.hostname, timestamp=log.timestamp,
                      event_id=log.event_id, level=log.level, message=log.message,
                      raw_data=log.raw_data, normalized=log.normalized, hash=h)
    db.add(db_log); db.commit(); db.refresh(db_log)
    background_tasks.add_task(process_log_async, db_log.id)
    
    # Broadcast new log count
    _enqueue({"type": "log_count", "count": db.query(LogEvent).count()})
    
    return {"status": "accepted", "log_id": db_log.id}

@app.post("/api/v1/ingest/batch")
def ingest_logs_batch(logs: List[LogCreate], background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    new_logs = []
    seen_in_batch = set()
    
    for log in logs:
        h = compute_hash(log)
        if h in seen_in_batch:
            continue
        if db.query(LogEvent).filter(LogEvent.hash == h).first():
            continue
            
        db_log = LogEvent(source=log.source, hostname=log.hostname, timestamp=log.timestamp,
                          event_id=log.event_id, level=log.level, message=log.message,
                          raw_data=log.raw_data, normalized=log.normalized, hash=h)
        db.add(db_log)
        new_logs.append(db_log)
        seen_in_batch.add(h)
    
    db.commit()
    
    new_ids = [l.id for l in new_logs]
    if new_ids:
        background_tasks.add_task(process_logs_batch_async, new_ids)
        # Broadcast new log count
        _enqueue({"type": "log_count", "count": db.query(LogEvent).count()})
    
    return {"status": "accepted", "count": len(new_ids), "log_ids": new_ids}

def process_logs_batch_async(log_ids: List[int]):
    db = SessionLocal()
    try:
        logs = db.query(LogEvent).filter(LogEvent.id.in_(log_ids)).all()
        if not logs: return
        
        events = [{"id": l.id, "source": l.source, "hostname": l.hostname,
                   "timestamp": l.timestamp, "event_id": l.event_id,
                   "level": l.level, "message": l.message} for l in logs]
        
        for alert_data in run_all_detectors(events):
            alert = Alert(**alert_data)
            db.add(alert); db.flush()
            _enqueue({"type": "new_alert", "alert": {
                "id": alert.id, "rule_name": alert.rule_name, "severity": alert.severity,
                "description": alert.description, "mitre_technique": alert.mitre_technique,
                "timestamp": alert.timestamp.isoformat(),
            }})
        db.commit()
    finally: db.close()

# ---------- Agent management ----------
@app.post("/api/v1/agents/checkin")
def agent_checkin(data: AgentCheckin, db: Session = Depends(get_db)):
    agent = db.query(Agent).filter(Agent.agent_id == data.agent_id).first()
    now = datetime.utcnow()
    if not agent:
        agent = Agent(agent_id=data.agent_id, hostname=data.hostname,
                      ip_address=data.ip_address, os_info=data.os_info,
                      username=data.username, is_admin=data.is_admin,
                      agent_version=data.agent_version, first_seen=now,
                      status="online", last_seen=now)
        db.add(agent); db.commit(); db.refresh(agent)
        _enqueue({"type": "agent_new", "agent": {
            "agent_id": agent.agent_id, "hostname": agent.hostname,
            "ip_address": agent.ip_address, "username": agent.username,
            "os_info": agent.os_info, "is_admin": agent.is_admin,
            "status": agent.status, "last_seen": agent.last_seen.isoformat(),
            "first_seen": agent.first_seen.isoformat()
        }})
    else:
        agent.hostname = data.hostname
        agent.ip_address = data.ip_address
        agent.os_info = data.os_info
        agent.username = data.username
        agent.is_admin = data.is_admin
        agent.status = "online"
        agent.last_seen = now
        db.commit(); db.refresh(agent)

    pending = db.query(Task).filter(
        Task.agent_id == data.agent_id,
        Task.status == "pending"
    ).order_by(Task.created_at).all()
    tasks_out = [{"task_id": t.task_id, "task_type": t.task_type, "command": t.command} for t in pending]
    for t in pending:
        t.status = "running"
        t.started_at = now
    db.commit()
    _enqueue({"type": "agent_checkin", "agent": {
        "agent_id": agent.agent_id, "hostname": agent.hostname,
        "ip_address": agent.ip_address, "username": agent.username,
        "os_info": agent.os_info, "is_admin": agent.is_admin,
        "status": agent.status, "last_seen": agent.last_seen.isoformat(),
        "first_seen": agent.first_seen.isoformat()
    }})
    return {"status": "ok", "tasks": tasks_out}

@app.post("/api/v1/agents/{agent_id}/offline")
def agent_offline(agent_id: str, db: Session = Depends(get_db)):
    agent = db.query(Agent).filter(Agent.agent_id == agent_id).first()
    if not agent: raise HTTPException(404, "Agent not found")
    agent.status = "offline"
    db.commit()
    _enqueue({"type": "agent_checkin", "agent": {
        "agent_id": agent.agent_id, "hostname": agent.hostname,
        "ip_address": agent.ip_address, "username": agent.username,
        "os_info": agent.os_info, "is_admin": agent.is_admin,
        "status": agent.status, "last_seen": agent.last_seen.isoformat(),
        "first_seen": agent.first_seen.isoformat()
    }})
    return {"status": "ok"}

@app.get("/api/v1/agents")
def list_agents(db: Session = Depends(get_db)):
    cutoff = datetime.utcnow() - timedelta(seconds=90)
    db.query(Agent).filter(Agent.last_seen < cutoff, Agent.status == "online").update({"status": "offline"})
    db.commit()
    agents = db.query(Agent).order_by(Agent.last_seen.desc()).all()
    return [{
        "agent_id": a.agent_id, "hostname": a.hostname, "ip_address": a.ip_address,
        "os_info": a.os_info, "username": a.username, "is_admin": a.is_admin,
        "status": a.status, "last_seen": a.last_seen.isoformat(),
        "first_seen": a.first_seen.isoformat(), "agent_version": a.agent_version,
    } for a in agents]

@app.get("/api/v1/agents/{agent_id}")
def get_agent(agent_id: str, db: Session = Depends(get_db)):
    agent = db.query(Agent).filter(Agent.agent_id == agent_id).first()
    if not agent: raise HTTPException(404, "Agent not found")
    tasks = db.query(Task).filter(Task.agent_id == agent_id).order_by(Task.created_at.desc()).limit(50).all()
    logs = db.query(LogEvent).filter(LogEvent.hostname == agent.hostname).order_by(LogEvent.timestamp.desc()).limit(100).all()
    return {
        "agent": {"agent_id": agent.agent_id, "hostname": agent.hostname,
                  "ip_address": agent.ip_address, "os_info": agent.os_info,
                  "username": agent.username, "is_admin": agent.is_admin,
                  "status": agent.status, "last_seen": agent.last_seen.isoformat()},
        "tasks": [{"task_id": t.task_id, "task_type": t.task_type, "command": t.command,
                   "status": t.status, "created_at": t.created_at.isoformat(),
                   "completed_at": t.completed_at.isoformat() if t.completed_at else None,
                   "result": t.result, "error": t.error} for t in tasks],
        "recent_logs": [{"timestamp": l.timestamp.isoformat(), "source": l.source,
                         "event_id": l.event_id, "message": l.message[:200]} for l in logs],
    }

# ---------- Task management ----------
ALLOWED_TASK_TYPES = ["collect", "query", "artifact", "safe_shell"]
SAFE_SHELL_ALLOWLIST = [
    # Windows
    "ipconfig", "netstat", "systeminfo", "tasklist", "whoami", "hostname",
    "sc query", "sc queryex", "net localgroup", "net user", "wmic process",
    "wmic service", "wmic startup", "schtasks /query", "reg query",
    "driverquery", "arp -a", "route print", "nslookup", "wevtutil el", "wevtutil qe",
    # Linux
    "ip addr", "ip link", "ss -", "ps ", "systemctl", "uname -a", "df -h", "free -m",
    "cat /etc/passwd", "cat /etc/os-release", "lsmod", "cat /proc/cpuinfo",
    "uptime", "last ", "arp -n", "route -n", "id", "groups"
]

def is_safe_shell(cmd: str) -> bool:
    cmd_lower = cmd.strip().lower()
    return any(cmd_lower.startswith(safe) for safe in SAFE_SHELL_ALLOWLIST)

@app.post("/api/v1/tasks")
def create_task(task: TaskCreate, db: Session = Depends(get_db)):
    if task.task_type not in ALLOWED_TASK_TYPES:
        raise HTTPException(400, f"Invalid task type")
    if task.task_type == "safe_shell" and not is_safe_shell(task.command):
        raise HTTPException(400, f"Command not in safe allowlist")
    agent = db.query(Agent).filter(Agent.agent_id == task.agent_id).first()
    if not agent: raise HTTPException(404, "Agent not found")
    t = Task(task_id=str(uuid.uuid4()), agent_id=task.agent_id,
             task_type=task.task_type, command=task.command,
             status="pending", created_by=task.created_by)
    db.add(t); db.commit(); db.refresh(t)
    _enqueue({"type": "task_created", "task_id": t.task_id})
    return {"task_id": t.task_id, "status": "pending"}

@app.post("/api/v1/tasks/{task_id}/result")
def submit_task_result(task_id: str, result: TaskResult, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.task_id == task_id).first()
    if not task: raise HTTPException(404, "Task not found")
    task.status = result.status
    task.result = result.result
    task.error = result.error or None
    task.completed_at = datetime.utcnow()
    db.commit()
    _enqueue({"type": "task_done", "task_id": task_id, "status": result.status, "result": result.result, "error": result.error})
    if result.result.get("logs"):
        background_tasks.add_task(_ingest_task_logs, result.result["logs"])
    return {"status": "recorded"}

def _ingest_task_logs(logs: list):
    db = SessionLocal()
    try:
        for log_data in logs:
            try:
                # 1. Use same stable hashing as ingest endpoint
                data_to_hash = dict(log_data.get("raw_data", {}))
                
                source = log_data.get("source", "task_result")
                hostname = log_data.get("hostname", "unknown")
                event_id = log_data.get("event_id", "TASK")
                message = str(log_data.get("message", ""))[:2000]
                
                if source == "forensic_artifact":
                    unstable_keys = ["time", "timestamp", "last_seen", "last_checkin", "checkins", 
                                     "logs_sent", "memory_info", "cpu_percent", "status", "uptime",
                                     "io_counters", "cpu_times", "ctx_switches"]
                    for k in unstable_keys: data_to_hash.pop(k, None)
                
                raw_json = json.dumps(data_to_hash, sort_keys=True, default=str)
                
                # Exclude collection timestamp (ts_iso) from hash
                base = f"{source}{hostname}{event_id}{message}{raw_json}"
                h = hashlib.sha256(base.encode()).hexdigest()
                
                if db.query(LogEvent).filter(LogEvent.hash == h).first(): continue
                
                ts_iso = log_data.get("timestamp", datetime.utcnow().isoformat())
                db_log = LogEvent(
                    source=source, hostname=hostname,
                    timestamp=datetime.fromisoformat(ts_iso),
                    event_id=event_id, level=log_data.get("level", "info"),
                    message=message, raw_data=log_data.get("raw_data", {}), hash=h,
                )
                db.add(db_log); db.flush()
                events = [{"id": db_log.id, "source": db_log.source, "hostname": db_log.hostname,
                           "timestamp": db_log.timestamp, "event_id": db_log.event_id,
                           "level": db_log.level, "message": db_log.message}]
                for alert_data in run_all_detectors(events):
                    db.add(Alert(**alert_data))
            except: pass
        db.commit()
    finally: db.close()

@app.get("/api/v1/tasks")
def list_tasks(agent_id: Optional[str] = None, status: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(Task)
    if agent_id: q = q.filter(Task.agent_id == agent_id)
    if status: q = q.filter(Task.status == status)
    tasks = q.order_by(Task.created_at.desc()).limit(200).all()
    return [{"task_id": t.task_id, "agent_id": t.agent_id, "task_type": t.task_type,
             "command": t.command, "status": t.status,
             "created_at": t.created_at.isoformat(),
             "completed_at": t.completed_at.isoformat() if t.completed_at else None,
             "result": t.result, "error": t.error} for t in tasks]

# ---------- Alerts ----------
@app.get("/api/v1/alerts", response_model=List[AlertResponse])
def get_alerts(severity: Optional[str] = None, resolved: Optional[bool] = None, db: Session = Depends(get_db)):
    q = db.query(Alert)
    if severity: q = q.filter(Alert.severity == severity)
    if resolved is not None: q = q.filter(Alert.resolved == resolved)
    return q.order_by(Alert.timestamp.desc()).limit(200).all()

@app.patch("/api/v1/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: int, db: Session = Depends(get_db)):
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert: raise HTTPException(404, "Alert not found")
    alert.resolved = True; db.commit()
    return {"status": "resolved", "alert_id": alert_id}

@app.get("/api/v1/alerts/stats")
def alert_stats(db: Session = Depends(get_db)):
    rows = db.query(Alert.severity, func.count(Alert.id)).filter(Alert.resolved == False).group_by(Alert.severity).all()
    return {sev: count for sev, count in rows}

# ---------- Logs ----------
@app.get("/api/v1/logs")
def get_logs(limit: int = 200, hostname: Optional[str] = None, source: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(LogEvent)
    if hostname: q = q.filter(LogEvent.hostname == hostname)
    if source: q = q.filter(LogEvent.source == source)
    return q.order_by(LogEvent.timestamp.desc()).limit(limit).all()

@app.get("/api/v1/logs/count")
def log_count(db: Session = Depends(get_db)):
    return {"count": db.query(LogEvent).count()}

# ---------- System status ----------
@app.get("/api/v1/system/status")
def system_status(db: Session = Depends(get_db)):
    sys_info = db.query(LogEvent).filter(
        LogEvent.source == "forensic_artifact", LogEvent.event_id == "SYS_INFO"
    ).order_by(LogEvent.timestamp.desc()).first()
    processes = db.query(LogEvent).filter(
        LogEvent.source == "forensic_artifact", LogEvent.event_id == "PROCESS"
    ).order_by(LogEvent.timestamp.desc()).limit(20).all()
    user_events = db.query(LogEvent).filter(
        LogEvent.source == "windows", LogEvent.event_id == "4720"
    ).order_by(LogEvent.timestamp.desc()).limit(10).all()
    persist_events = db.query(LogEvent).filter(
        LogEvent.source == "forensic_artifact", LogEvent.event_id == "REG_PERSIST"
    ).order_by(LogEvent.timestamp.desc()).limit(20).all()
    netstat_events = db.query(LogEvent).filter(
        LogEvent.source == "forensic_artifact", LogEvent.event_id == "NETSTAT"
    ).order_by(LogEvent.timestamp.desc()).limit(30).all()
    return {
        "system": sys_info.raw_data if sys_info else {},
        "last_update": sys_info.timestamp.isoformat() if sys_info else None,
        "processes": [{"pid": p.raw_data.get("pid"), "name": p.raw_data.get("name"),
                       "cmdline": p.raw_data.get("cmdline", "")[:100]} for p in processes],
        "new_accounts": [{"user": u.raw_data.get("string_inserts", ["?"])[0] if u.raw_data.get("string_inserts") else "?",
                          "timestamp": u.timestamp.isoformat()} for u in user_events],
        "persistence": [{"type": "Registry", "detail": p.raw_data.get("key", "") + " -> " + p.raw_data.get("value", "")[:80]}
                        for p in persist_events],
        "network_connections": [n.message[:120] for n in netstat_events],
    }

# ---------- Cases & Timeline ----------
@app.post("/api/v1/cases")
def create_case(case: CaseCreate, db: Session = Depends(get_db)):
    c = Case(name=case.name, description=case.description)
    db.add(c); db.commit(); db.refresh(c)
    return {"case_id": c.id, "name": c.name}

@app.get("/api/v1/cases")
def list_cases(db: Session = Depends(get_db)):
    return db.query(Case).all()

# NOTE: This route MUST be declared before /{case_id} routes so FastAPI does not
# try to parse the literal string "hosts" as an integer case_id.
@app.get("/api/v1/timeline/hosts")
def timeline_hosts(db: Session = Depends(get_db)):
    """Return the list of distinct hostnames that have ingested log events."""
    rows = db.query(LogEvent.hostname).distinct().order_by(LogEvent.hostname).all()
    return [r[0] for r in rows if r[0]]

@app.get("/api/v1/timeline/{case_id}")
def get_timeline(case_id: int, hostname: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(LogEvent).order_by(LogEvent.timestamp)
    if hostname:
        q = q.filter(LogEvent.hostname == hostname)
    logs = q.all()
    events_dict = [{"id": l.id, "timestamp": l.timestamp, "hostname": l.hostname,
                    "message": l.message, "event_id": l.event_id, "event_type": l.source} for l in logs]
    timeline = reconstruct_timeline(events_dict, case_id)
    return {"timeline": timeline, "attack_chain": build_attack_chain(timeline)}

@app.post("/api/v1/timeline/{case_id}/reconstruct")
def reconstruct(case_id: int, hostname: Optional[str] = None, db: Session = Depends(get_db)):
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case: raise HTTPException(404, "Case not found")
    q = db.query(LogEvent).order_by(LogEvent.timestamp)
    if hostname:
        q = q.filter(LogEvent.hostname == hostname)
    logs = q.all()
    events_dict = [{"id": l.id, "timestamp": l.timestamp, "hostname": l.hostname,
                    "message": l.message, "event_id": l.event_id, "event_type": l.source} for l in logs]
    timeline = reconstruct_timeline(events_dict, case_id)
    # Only wipe+rewrite entries for this host scope so other host views are preserved
    scope_q = db.query(TimelineEntry).filter(TimelineEntry.case_id == case_id)
    if hostname:
        scope_q = scope_q.filter(TimelineEntry.source_host == hostname)
    scope_q.delete(synchronize_session=False)
    for entry in timeline:
        entry["timestamp"] = datetime.fromisoformat(entry["timestamp"])
        db.add(TimelineEntry(**entry))
    case.timeline_reconstructed = True; db.commit()
    return {"status": "reconstructed", "entry_count": len(timeline)}

# ---------- PDF Report ----------
_TEMPLATE_PATH = pathlib.Path(__file__).parent / "report_template.html"

_PHASE_COLORS = {
    "initial_access": "#3b82f6",
    "execution": "#22c55e",
    "persistence": "#a855f7",
    "privilege_escalation": "#f97316",
    "defense_evasion": "#ef4444",
    "credential_access": "#ec4899",
    "discovery": "#06b6d4",
    "lateral_movement": "#8b5cf6",
    "collection": "#f59e0b",
    "command_and_control": "#6366f1",
    "exfiltration": "#14b8a6",
    "impact": "#dc2626",
    "gap": "#f59e0b",
    "unknown": "#64748b",
}
_PHASE_LABELS = {
    "initial_access": "Initial Access",
    "execution": "Execution",
    "persistence": "Persistence",
    "privilege_escalation": "Privilege Esc.",
    "defense_evasion": "Defense Evasion",
    "credential_access": "Credential Access",
    "discovery": "Discovery",
    "lateral_movement": "Lateral Movement",
    "collection": "Collection",
    "command_and_control": "C2",
    "exfiltration": "Exfiltration",
    "impact": "Impact",
    "gap": "Gap",
    "unknown": "Unknown",
}
_SEV_LABELS = ["Info", "Low", "Medium", "High"]

@app.get("/api/v1/timeline/{case_id}/report")
def get_timeline_report(case_id: int, hostname: Optional[str] = None, db: Session = Depends(get_db)):
    try:
        from jinja2 import Environment, FileSystemLoader, select_autoescape
        from weasyprint import HTML as WP_HTML
    except ImportError as exc:
        raise HTTPException(500, f"Report dependencies missing: {exc}. Install weasyprint and jinja2.")

    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(404, "Case not found")

    q = db.query(LogEvent).order_by(LogEvent.timestamp)
    if hostname:
        q = q.filter(LogEvent.hostname == hostname)
    logs = q.all()
    
    agent_info = None
    if hostname:
        agent = db.query(Agent).filter(Agent.hostname == hostname).first()
        if agent:
            agent_info = {
                "agent_id": agent.agent_id,
                "hostname": agent.hostname,
                "ip_address": agent.ip_address,
                "os_info": agent.os_info,
                "username": agent.username,
                "is_admin": agent.is_admin,
                "last_seen": agent.last_seen.strftime("%Y-%m-%d %H:%M:%S")
            }

    events_dict = [
        {"id": l.id, "timestamp": l.timestamp, "hostname": l.hostname,
         "message": l.message, "event_id": l.event_id, "event_type": l.source}
        for l in logs
    ]
    timeline = reconstruct_timeline(events_dict, case_id)

    real = [e for e in timeline if not e.get("is_gap")]
    gaps = [e for e in timeline if e.get("is_gap")]

    # ── Phase breakdown ──────────────────────────────────────────────────────
    phase_map: dict = {}
    for ev in real:
        ph = ev.get("event_type", "unknown")
        if ph not in phase_map:
            phase_map[ph] = {"count": 0, "first_ts": ev["timestamp"], "last_ts": ev["timestamp"]}
        phase_map[ph]["count"] += 1
        phase_map[ph]["last_ts"] = ev["timestamp"]

    if not phase_map:
        max_count = 1
    else:
        max_count = max((v["count"] for v in phase_map.values()), default=1)
        
    BAR_MAX = 90  # pt

    def _fmt(ts_str: str) -> str:
        try:
            dt = datetime.fromisoformat(str(ts_str))
            return dt.strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            return str(ts_str)

    phases_ctx = []
    for ph, data in phase_map.items():
        pct = round(data["count"] / max(len(real), 1) * 100, 1)
        phases_ctx.append({
            "phase": ph,
            "label": _PHASE_LABELS.get(ph, ph),
            "color": _PHASE_COLORS.get(ph, "#64748b"),
            "count": data["count"],
            "pct": pct,
            "bar_width": round(data["count"] / max_count * BAR_MAX),
            "first_ts": _fmt(data["first_ts"]),
            "last_ts": _fmt(data["last_ts"]),
        })
    phases_ctx.sort(key=lambda x: x["count"], reverse=True)

    # ── Gap context ──────────────────────────────────────────────────────────
    gaps_ctx = [
        {
            "timestamp": _fmt(g["timestamp"]),
            "reason": (g.get("details") or {}).get("reason", "Missing data"),
        }
        for g in gaps
    ]

    # ── Event rows ───────────────────────────────────────────────────────────
    events_ctx = []
    for ev in timeline:
        details = ev.get("details") or {}
        sev_int = int(details.get("severity") or 0)
        sev_int = max(0, min(sev_int, 3))
        if ev.get("is_gap"):
            events_ctx.append({
                "is_gap": True,
                "timestamp": _fmt(ev["timestamp"]),
                "reason": details.get("reason", "Missing data"),
            })
        else:
            ph = ev.get("event_type", "unknown")
            msg = str(details.get("message") or "")[:300]
            events_ctx.append({
                "is_gap": False,
                "timestamp": _fmt(ev["timestamp"]),
                "host": ev.get("source_host", ""),
                "phase": _PHASE_LABELS.get(ph, ph),
                "tactic": details.get("tactic", ""),
                "color": _PHASE_COLORS.get(ph, "#64748b"),
                "sev_class": sev_int,
                "sev_label": _SEV_LABELS[sev_int],
                "event_id": details.get("event_id", ""),
                "message": msg,
            })

    # ── Summary stats ────────────────────────────────────────────────────────
    hosts = {e.get("source_host") for e in real if e.get("source_host")}
    all_ts = [e["timestamp"] for e in timeline]
    high_sev = sum(
        1 for e in real
        if int((e.get("details") or {}).get("severity") or 0) >= 2
    )

    ctx = {
        "case_name": case.name,
        "generated_at": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
        "first_ts": _fmt(min(all_ts)) if all_ts else "—",
        "last_ts": _fmt(max(all_ts)) if all_ts else "—",
        "total_events": len(real),
        "phase_count": len(phase_map),
        "gap_count": len(gaps),
        "host_count": len(hosts),
        "high_sev_count": high_sev,
        "phases": phases_ctx,
        "gaps": gaps_ctx,
        "events": events_ctx,
        "agent_info": agent_info,
    }

    # ── Render ───────────────────────────────────────────────────────────────
    env = Environment(
        loader=FileSystemLoader(str(_TEMPLATE_PATH.parent)),
        autoescape=select_autoescape(["html"]),
    )
    template = env.get_template(_TEMPLATE_PATH.name)
    html_str = template.render(**ctx)

    pdf_bytes = WP_HTML(string=html_str, base_url=str(_TEMPLATE_PATH.parent)).write_pdf()

    filename = f"atlas_report_{case.name.replace(' ', '_')}_{datetime.utcnow().strftime('%Y%m%d')}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

# ---------- Rules & health ----------
@app.post("/api/v1/rules/reload")
def reload_rules():
    if _sigma: _sigma.reload()
    return {"status": "reloaded", **get_engine_status()}

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True: await websocket.receive_text()
    except WebSocketDisconnect: manager.disconnect(websocket)

@app.get("/health")
def health(db: Session = Depends(get_db)):
    online = db.query(Agent).filter(Agent.status == "online").count()
    total = db.query(Agent).count()
    return {"status": "ok", "connections": len(manager.active_connections),
            "agents_online": online, "agents_total": total, **get_engine_status()}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)