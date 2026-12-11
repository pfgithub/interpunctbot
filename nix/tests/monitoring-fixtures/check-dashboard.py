# Runs every query of a Grafana dashboard (panels and annotations) through Grafana's
# /api/ds/query, as the anonymous Viewer behind Caddy's key gate, and fails if any of them
# returns no number (for the monitoring VM test).
#
#   python3 check-dashboard.py DASHBOARD_UID GATE_KEY [GRAFANA_URL]
import json
import math
import subprocess
import sys

uid, key = sys.argv[1], sys.argv[2]
base = sys.argv[3] if len(sys.argv) > 3 else "https://localhost/grafana/"


def grafana(path, body=None):
    args = ["curl", "-sfk", "-H", f"Cookie: interpunct_grafana={key}"]
    if body is not None:
        args += ["-H", "Content-Type: application/json", "--data", json.dumps(body)]
    return json.loads(subprocess.check_output(args + [base + path]))


dash = grafana(f"api/dashboards/uid/{uid}")["dashboard"]
groups = [(p["title"], p["targets"]) for p in dash["panels"] if p.get("targets")]
groups += [
    ("annotation " + a["name"], [dict(a, refId="A")])
    for a in dash["annotations"]["list"]
    if a.get("expr")
]
bad = []
for title, targets in groups:
    queries = [
        {
            "refId": t["refId"],
            "datasource": t["datasource"],
            "expr": t["expr"],
            "instant": bool(t.get("instant")),
            "range": not t.get("instant"),
            "intervalMs": 15000,
            "maxDataPoints": 100,
        }
        for t in targets
    ]
    results = grafana("api/ds/query", {"from": "now-15m", "to": "now", "queries": queries})["results"]
    for t in targets:
        r = results.get(t["refId"], {})
        values = [
            v
            for frame in r.get("frames", [])
            for column in frame["data"]["values"][1:]
            for v in column
            if isinstance(v, (int, float)) and not math.isnan(v)
        ]
        if r.get("error") or r.get("status", 200) != 200 or not values:
            bad.append(f"{title}: {t['expr']} {r.get('error') or ''}")
print(f"{uid}: {len(groups)} panels, {len(bad)} queries without data")
print("\n".join(bad))
sys.exit(1 if bad else 0)
