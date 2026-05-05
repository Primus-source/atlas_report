import re
import csv
import ipaddress
import asyncio
from datetime import datetime
from dataclasses import dataclass, field
from typing import List, Optional, Dict
from pathlib import Path

@dataclass
class IOCMatch:
    indicator: str
    ioc_type: str
    source: str
    threat_type: str
    confidence: int
    description: str
    first_seen: Optional[str] = None
    last_seen: Optional[str] = None
    tags: List[str] = field(default_factory=list)

    def to_alert_dict(self, event_id) -> dict:
        return {
            "rule_name": f"IOC Match — {self.ioc_type.upper()}",
            "severity": "critical" if self.confidence >= 80 else "high",
            "description": f"Known malicious {self.ioc_type} [{self.indicator}]. {self.description} (conf: {self.confidence}%, source: {self.source})",
            "mitre_technique": "T1071",
            "event_ids": [event_id],
            "timestamp": datetime.utcnow(),
        }

class IndicatorExtractor:
    _IP_RE = re.compile(r'\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b')
    _DOMAIN_RE = re.compile(r'\b(?:[a-zA-Z0-9](?:[a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?\.)+(?:com|net|org|io|ru|cn|info|xyz|top|tk|pw|cc|biz)\b', re.IGNORECASE)
    _MD5_RE = re.compile(r'\b[a-fA-F0-9]{32}\b')
    _SHA256_RE = re.compile(r'\b[a-fA-F0-9]{64}\b')
    _SHA1_RE = re.compile(r'\b[a-fA-F0-9]{40}\b')
    _PRIVATE_CIDRS = [ipaddress.ip_network(net) for net in ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "169.254.0.0/16"]]

    @classmethod
    def is_private_ip(cls, ip_str: str) -> bool:
        try:
            addr = ipaddress.ip_address(ip_str)
            return any(addr in net for net in cls._PRIVATE_CIDRS)
        except ValueError:
            return False

    @classmethod
    def extract(cls, text: str) -> Dict[str, List[str]]:
        results = {"ip": [], "domain": [], "hash_md5": [], "hash_sha256": [], "hash_sha1": []}
        seen = set()
        for ip in cls._IP_RE.findall(text):
            if ip not in seen and not cls.is_private_ip(ip):
                results["ip"].append(ip); seen.add(ip)
        for domain in cls._DOMAIN_RE.findall(text):
            d = domain.lower()
            if d not in seen:
                results["domain"].append(d); seen.add(d)
        for h in cls._SHA256_RE.findall(text):
            if h not in seen:
                results["hash_sha256"].append(h.lower()); seen.add(h)
        for h in cls._MD5_RE.findall(text):
            if h not in seen:
                results["hash_md5"].append(h.lower()); seen.add(h)
        for h in cls._SHA1_RE.findall(text):
            if h not in seen:
                results["hash_sha1"].append(h.lower()); seen.add(h)
        return results

class LocalIOCDatabase:
    def __init__(self, path: str = "ioc_database.csv"):
        self.path = path
        self._index: Dict[str, dict] = {}
        self._load()
    def _load(self):
        if not Path(self.path).exists():
            self._create_sample()
        self._index.clear()
        try:
            with open(self.path, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    key = row.get("indicator", "").lower().strip()
                    if key:
                        self._index[key] = row
        except Exception as e:
            print(f"[LocalIOC] Load error: {e}")
    def _create_sample(self):
        sample = [["indicator","type","threat_type","confidence","description","tags"],
                  ["198.51.100.1","ip","c2","90","Test C2 server (RFC 5737)","c2;test"],
                  ["203.0.113.1","ip","scanner","70","Test scanner (RFC 5737)","scanner;test"],
                  ["44d88612fea8a8f36de82e1278abb02f","hash_md5","malware","95","EICAR test hash","eicar;test"]]
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        with open(self.path, "w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerows(sample)
    def lookup(self, indicator: str) -> Optional[IOCMatch]:
        row = self._index.get(indicator.lower())
        if not row:
            return None
        return IOCMatch(indicator=indicator, ioc_type=row.get("type","unknown"), source="local",
                        threat_type=row.get("threat_type","unknown"), confidence=int(row.get("confidence",50)),
                        description=row.get("description",""), tags=row.get("tags","").split(";"))
    def reload(self):
        self._load()

class IOCEnricher:
    def __init__(self, ioc_db_path: str = "ioc_database.csv"):
        self.local_db = LocalIOCDatabase(ioc_db_path)
        self.extractor = IndicatorExtractor()

    async def enrich_event(self, event: Dict) -> List[Dict]:
        message = str(event.get("message", "")) + " " + str(event.get("raw_data", {}))
        indicators = self.extractor.extract(message)
        event_id = event.get("id")
        alerts = []
        for ioc_type, values in indicators.items():
            for value in values:
                match = self.local_db.lookup(value)
                if match:
                    alerts.append(match.to_alert_dict(event_id))
        return alerts

    async def enrich_batch(self, events: List[Dict]) -> List[Dict]:
        results = await asyncio.gather(*[self.enrich_event(ev) for ev in events], return_exceptions=True)
        flat = []
        for r in results:
            if isinstance(r, list):
                flat.extend(r)
        return flat