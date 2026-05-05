#!/usr/bin/env python3
import csv, ipaddress, requests
from pathlib import Path

FEEDS = {
    "compromised_ips": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt",
    "tor_exit_nodes": "https://check.torproject.org/torbulkexitlist",
    "feodo_tracker": "https://feodotracker.abuse.ch/downloads/ipblocklist.csv",
}

def fetch_text(url):
    try:
        resp = requests.get(url, timeout=30)
        resp.raise_for_status()
        return resp.text
    except Exception as e:
        print(f"Failed to fetch {url}: {e}")
        return None

def parse_et_compromised(text):
    ips = []
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith('#') and not line.startswith(';'):
            try:
                ipaddress.ip_address(line)
                ips.append(line)
            except: pass
    return ips

def parse_tor_exit_nodes(text):
    ips = []
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith('#'):
            try:
                ipaddress.ip_address(line)
                ips.append(line)
            except: pass
    return ips

def parse_feodo_csv(text):
    ips = []
    for line in text.splitlines():
        if line.startswith('#'): continue
        parts = line.split(',')
        if len(parts) >= 2:
            ip = parts[0].strip()
            try:
                ipaddress.ip_address(ip)
                ips.append(ip)
            except: pass
    return ips

def load_existing_db(path):
    db = {}
    if Path(path).exists():
        with open(path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                db[row["indicator"]] = row
    return db

def save_db(path, db):
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["indicator","type","threat_type","confidence","description","tags"])
        writer.writeheader()
        for row in db.values():
            writer.writerow(row)

def main():
    db_path = "ioc_database.csv"
    db = load_existing_db(db_path)

    text = fetch_text(FEEDS["compromised_ips"])
    if text:
        for ip in parse_et_compromised(text):
            if ip not in db:
                db[ip] = {"indicator": ip, "type": "ip", "threat_type": "compromised", "confidence": "80", "description": "Emerging Threats compromised IP", "tags": "et;compromised"}

    text = fetch_text(FEEDS["tor_exit_nodes"])
    if text:
        for ip in parse_tor_exit_nodes(text):
            if ip not in db:
                db[ip] = {"indicator": ip, "type": "ip", "threat_type": "tor_exit", "confidence": "60", "description": "Tor exit node", "tags": "tor;anonymizer"}

    text = fetch_text(FEEDS["feodo_tracker"])
    if text:
        for ip in parse_feodo_csv(text):
            if ip not in db:
                db[ip] = {"indicator": ip, "type": "ip", "threat_type": "c2", "confidence": "90", "description": "Feodo Tracker C2 server", "tags": "c2;feodo"}

    save_db(db_path, db)
    print(f"Database saved. Total indicators: {len(db)}")

if __name__ == "__main__":
    main()