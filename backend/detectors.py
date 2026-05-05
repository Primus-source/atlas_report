import asyncio, os
from datetime import datetime
from typing import List, Dict

try:
    from sigma_engine import SigmaEngine
    _sigma = SigmaEngine(rules_dir=os.path.join(os.path.dirname(__file__), "rules"))
    SIGMA_ENABLED = True
except Exception as e:
    print(f"[detectors] Sigma unavailable: {e}")
    _sigma = None
    SIGMA_ENABLED = False

try:
    from ioc_enricher import IOCEnricher
    _enricher = IOCEnricher(ioc_db_path=os.path.join(os.path.dirname(__file__), "ioc_database.csv"))
    IOC_ENABLED = True
except Exception as e:
    print(f"[detectors] IOC unavailable: {e}")
    _enricher = None
    IOC_ENABLED = False

class LogClearingDetector:
    @staticmethod
    def detect(events):
        out = []
        for ev in events:
            if ev["source"] == "windows" and str(ev["event_id"]) in ["1102","104"]:
                out.append({"rule_name":"Windows Log Clearing","severity":"high",
                    "description":f"Log cleared on {ev['hostname']} at {ev['timestamp']}",
                    "mitre_technique":"T1070.001","event_ids":[ev["id"]],"timestamp":datetime.utcnow()})
            elif ev["source"] == "linux" and "cleared" in ev["message"].lower():
                out.append({"rule_name":"Linux Log Clearing","severity":"high",
                    "description":f"Log clearing: {ev['message'][:100]}",
                    "mitre_technique":"T1070.002","event_ids":[ev["id"]],"timestamp":datetime.utcnow()})
        return out

class TimestampAnomalyDetector:
    @staticmethod
    def _dt(v):
        return v if isinstance(v, datetime) else datetime.fromisoformat(str(v))
    @staticmethod
    def detect(events):
        out = []
        if len(events) < 2:
            return out
        s = sorted(events, key=lambda x: TimestampAnomalyDetector._dt(x["timestamp"]))
        for i in range(1, len(s)):
            p = TimestampAnomalyDetector._dt(s[i-1]["timestamp"])
            c = TimestampAnomalyDetector._dt(s[i]["timestamp"])
            if c < p:
                out.append({"rule_name":"Timestamp Out-of-Order","severity":"medium",
                    "description":f"Time went backwards: {p} → {c}","mitre_technique":"T1070.006",
                    "event_ids":[s[i-1]["id"],s[i]["id"]],"timestamp":datetime.utcnow()})
            gap = (c - p).total_seconds()
            if gap > 3600:
                out.append({"rule_name":"Suspicious Time Gap","severity":"medium",
                    "description":f"Gap of {gap/60:.1f} minutes","mitre_technique":"T1070.006",
                    "event_ids":[s[i-1]["id"],s[i]["id"]],"timestamp":datetime.utcnow()})
        return out

class ServiceTamperingDetector:
    KW = ["service stop","service deleted","sc stop","systemctl stop","stop service"]
    @staticmethod
    def detect(events):
        return [{"rule_name":"Service Tampering","severity":"high",
            "description":f"Service manipulation: {ev['message'][:100]}","mitre_technique":"T1562.001",
            "event_ids":[ev["id"]],"timestamp":datetime.utcnow()}
            for ev in events if any(k in ev["message"].lower() for k in ServiceTamperingDetector.KW)]

class IndicatorRemovalDetector:
    PAT = ["deleted","removed","uninstalled","wiped","erased"]
    @staticmethod
    def detect(events):
        return [{"rule_name":"Indicator Removal","severity":"high",
            "description":f"Potential evidence removal: {ev['message'][:100]}","mitre_technique":"T1070",
            "event_ids":[ev["id"]],"timestamp":datetime.utcnow()}
            for ev in events if any(p in ev["message"].lower() for p in IndicatorRemovalDetector.PAT)]

def run_all_detectors(events: List[Dict]) -> List[Dict]:
    out = []
    seen = set()
    def add(a):
        sig = (a.get("rule_name"), str(a.get("event_ids", [])))
        if sig not in seen:
            seen.add(sig)
            out.append(a)

    if SIGMA_ENABLED and _sigma:
        for a in _sigma.match_all(events):
            add(a)
    if IOC_ENABLED and _enricher:
        try:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            ioc_alerts = loop.run_until_complete(_enricher.enrich_batch(events))
            loop.close()
            for a in ioc_alerts:
                add(a)
        except Exception as e:
            print(f"[detectors] IOC error: {e}")
    for cls in [LogClearingDetector, TimestampAnomalyDetector, ServiceTamperingDetector, IndicatorRemovalDetector]:
        for a in cls.detect(events):
            add(a)
    return out

def get_engine_status() -> dict:
    return {
        "sigma_enabled": SIGMA_ENABLED,
        "sigma_rules": _sigma.rule_count() if _sigma else 0,
        "sigma_by_level": _sigma.rules_by_level() if _sigma else {},
        "ioc_enabled": IOC_ENABLED,
        "ioc_db_size": len(_enricher.local_db._index) if (_enricher and IOC_ENABLED) else 0,
    }