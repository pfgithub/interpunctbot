# Serves a recorded /metrics scrape (bot.prom, edge.prom: written by
# tests/scenarios/monitoring.test.ts) in place of the real process, for the monitoring VM test.
# Counters and histograms grow with every scrape (each value times the number of scrapes so
# far), so rate() and histogram_quantile() have something to work with; gauges stay as
# recorded.
#
#   python3 serve.py PORT FILE
import http.server
import re
import sys

port, path = int(sys.argv[1]), sys.argv[2]
lines = open(path, encoding="utf-8").read().splitlines()
growing = set()
for line in lines:
    m = re.match(r"# TYPE (\S+) (counter|histogram)$", line)
    if m:
        growing.add(m.group(1))
scrapes = 0


def render():
    out = []
    for line in lines:
        m = re.match(r"([a-zA-Z_:][a-zA-Z0-9_:]*)(\{.*\})? (\S+)$", line)
        if m and not line.startswith("#"):
            name = re.sub(r"_(bucket|sum|count)$", "", m.group(1))
            if name in growing or m.group(1) in growing:
                value = float(m.group(3)) * scrapes
                line = f"{m.group(1)}{m.group(2) or ''} {value:g}"
        out.append(line)
    return ("\n".join(out) + "\n").encode()


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        global scrapes
        if self.path != "/metrics":
            self.send_response(404)
            self.end_headers()
            return
        scrapes += 1
        body = render()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


http.server.HTTPServer(("127.0.0.1", port), Handler).serve_forever()
