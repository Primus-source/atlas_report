import os
import re
import yaml
import glob
from datetime import datetime
from typing import List, Dict, Any, Optional

class SigmaRule:
    def __init__(self, path: str, data: dict):
        self.path = path
        self.title = data.get("title", "Unnamed Rule")
        self.id = data.get("id", "")
        self.status = data.get("status", "experimental")
        self.description = data.get("description", "")
        self.level = data.get("level", "medium")
        self.tags = data.get("tags", [])
        self.logsource = data.get("logsource", {})
        self.detection = data.get("detection", {})
        self.falsepositives = data.get("falsepositives", [])
        self.mitre_technique = self._extract_mitre()

    def _extract_mitre(self) -> str:
        for tag in self.tags:
            m = re.match(r"attack\.(t\d{4}(?:\.\d{3})?)", tag, re.IGNORECASE)
            if m:
                return m.group(1).upper()
        return "T0000"

    def matches(self, event: Dict) -> bool:
        if not self._logsource_matches(event):
            return False
        return self._evaluate_condition(event)

    def _logsource_matches(self, event: Dict) -> bool:
        ls = self.logsource
        if not ls:
            return True
        product = ls.get("product", "").lower()
        src = event.get("source", "").lower()
        if product == "windows" and src != "windows":
            return False
        if product == "linux" and src not in ("linux", "syslog"):
            return False
        return True

    def _evaluate_condition(self, event: Dict) -> bool:
        detection = self.detection
        condition_str = detection.get("condition", "").strip()
        selections: Dict[str, bool] = {}
        for key, value in detection.items():
            if key == "condition":
                continue
            if key == "keywords":
                selections[key] = self._match_keywords(value, event)
            else:
                selections[key] = self._match_selection(value, event)
        if not condition_str:
            return all(selections.values())
        return self._parse_condition(condition_str, selections)

    def _parse_condition(self, condition: str, selections: Dict[str, bool]) -> bool:
        cond = condition.strip().lower()
        m = re.match(r"(1|all)\s+of\s+(\w+\*?)", cond)
        if m:
            quantifier = m.group(1)
            pattern = m.group(2).replace("*", ".*")
            matched_keys = [k for k in selections if re.match(pattern, k)]
            if quantifier == "1":
                return any(selections.get(k, False) for k in matched_keys)
            else:
                return all(selections.get(k, False) for k in matched_keys)
        expr = re.sub(r"\b\w+\b", lambda m: str(selections.get(m.group(0), False)), cond)
        expr = expr.replace(" and ", " and ").replace(" or ", " or ").replace("not ", "not ")
        try:
            return bool(eval(expr))
        except Exception:
            return False

    def _match_selection(self, selection: Any, event: Dict) -> bool:
        if isinstance(selection, list):
            return any(self._match_selection(item, event) for item in selection)
        if not isinstance(selection, dict):
            return False
        for field, value in selection.items():
            if not self._match_field(field, value, event):
                return False
        return True

    def _match_field(self, field: str, value: Any, event: Dict) -> bool:
        parts = field.split("|")
        field_name = parts[0].lower()
        modifiers = [p.lower() for p in parts[1:]]
        field_val = self._get_field(event, field_name)
        if field_val is None:
            return False
        field_str = str(field_val).lower()
        values = value if isinstance(value, list) else [value]
        for v in values:
            v_str = str(v).lower()
            if "re" in modifiers:
                if re.search(v_str, field_str):
                    return True
            elif "contains" in modifiers:
                if v_str in field_str:
                    return True
            elif "startswith" in modifiers:
                if field_str.startswith(v_str):
                    return True
            elif "endswith" in modifiers:
                if field_str.endswith(v_str):
                    return True
            else:
                pattern = re.escape(v_str).replace(r"\*", ".*").replace(r"\?", ".")
                if re.fullmatch(pattern, field_str):
                    return True
        return False

    def _match_keywords(self, keywords: Any, event: Dict) -> bool:
        if isinstance(keywords, str):
            keywords = [keywords]
        full_text = " ".join(str(v) for v in event.values()).lower()
        return any(kw.lower() in full_text for kw in keywords)

    def _get_field(self, event: Dict, field_name: str) -> Optional[str]:
        aliases = {
            "eventid": ["event_id", "eventid"],
            "message": ["message", "msg"],
            "commandline": ["message"],
            "computer": ["hostname"],
            "hostname": ["hostname"],
            "source": ["source"],
            "channel": ["source"],
            "level": ["level"],
        }
        keys_to_try = aliases.get(field_name, [field_name])
        for k in keys_to_try:
            if k in event:
                return event[k]
            for ek, ev in event.items():
                if ek.lower() == k.lower():
                    return ev
        for nested_key in ("raw_data", "normalized"):
            nested = event.get(nested_key, {})
            if isinstance(nested, dict):
                for k in keys_to_try:
                    if k in nested:
                        return nested[k]
        return None

class SigmaEngine:
    def __init__(self, rules_dir: str = "rules"):
        self.rules_dir = rules_dir
        self.rules: List[SigmaRule] = []
        self._load_rules()

    def _load_rules(self):
        pattern = os.path.join(self.rules_dir, "**", "*.yml")
        paths = glob.glob(pattern, recursive=True)
        self.rules.clear()
        for path in paths:
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = yaml.safe_load_all(f)
                    for doc in data:
                        if isinstance(doc, dict) and "detection" in doc:
                            self.rules.append(SigmaRule(path, doc))
            except Exception as e:
                print(f"[Sigma] Error loading {path}: {e}")
        print(f"[Sigma] Loaded {len(self.rules)} rules from {self.rules_dir}")

    def reload(self):
        self._load_rules()

    def match_all(self, events: List[Dict]) -> List[Dict]:
        alerts = []
        for event in events:
            for rule in self.rules:
                if rule.status == "deprecated":
                    continue
                try:
                    if rule.matches(event):
                        alerts.append({
                            "rule_name": rule.title,
                            "severity": rule.level,
                            "description": f"{rule.description} [host: {event.get('hostname', '?')}]",
                            "mitre_technique": rule.mitre_technique,
                            "event_ids": [event.get("id")],
                            "timestamp": datetime.utcnow(),
                        })
                except Exception as e:
                    print(f"[Sigma] Rule '{rule.title}' error: {e}")
        return alerts

    def rule_count(self) -> int:
        return len(self.rules)

    def rules_by_level(self) -> Dict[str, int]:
        from collections import Counter
        return dict(Counter(r.level for r in self.rules))