# NixOS VM test for nix/monitoring.nix: Grafana is reachable only through Caddy's key gate,
# everything else listens on loopback, Prometheus scrapes its targets and loads the rules,
# Alertmanager is skipped without its webhook secret.
#
#   nix build .#checks.x86_64-linux.vm-monitoring -L
#
# Needs KVM, or --option system-features "nixos-test kvm" for slow TCG emulation.
{ self }:

{ pkgs, ... }:

let
  key = "0123456789abcdef0123456789abcdef-test-key";
in
{
  name = "interpunct-monitoring";

  nodes.machine = { config, ... }: {
    imports = [
      self.nixosModules.interpunct
      self.nixosModules.monitoring
    ];
    virtualisation.memorySize = 2048;
    virtualisation.cores = 2;

    # the bot itself isn't needed here (nix/tests/vm.nix covers it); its options are
    # one target per bot process, plus the edge's own
    services.interpunct.edge.botProcesses = 2;
    services.postgresql.enable = true;

    interpunct.monitoring = {
      enable = true;
      # Caddy serves localhost with its internal CA (no ACME in a VM)
      domain = "localhost";
    };
    services.caddy.globalConfig = "skip_install_trust";
    environment.systemPackages = [
      config.services.postgresql.package
      pkgs.curl
    ];
  };

  testScript = ''
    import json
    machine.wait_for_unit("grafana.service")
    machine.wait_for_unit("prometheus.service")
    machine.wait_for_unit("caddy.service")
    machine.wait_for_open_port(3000)
    machine.wait_for_open_port(9090)
    machine.wait_for_open_port(443)

    def code(args):
        return machine.succeed(f"curl -sk -o /dev/null -w '%{{http_code}}' {args}").strip()

    with subtest("only Caddy (and SSH) listen on public addresses"):
        listening = machine.succeed("ss -Htlnp")
        print(listening)
        for line in listening.splitlines():
            local = line.split()[3]
            if local.startswith("127.0.0.1:") or local.startswith("[::1]:"):
                continue
            assert "caddy" in line or "sshd" in line, f"listening publicly: {line}"

    with subtest("Grafana's secrets are generated, root-only"):
        machine.succeed("test \"$(stat -c '%a %U' /var/lib/interpunct-secrets/grafana-admin-password)\" = '400 root'")

    with subtest("without the key file, the gate refuses everything"):
        assert code("https://localhost/grafana/") == "404"
        assert code("'https://localhost/grafana/?key='") == "404"
        assert code("-H 'Cookie: interpunct_grafana=' https://localhost/grafana/") == "404"
        assert code("'https://localhost/grafana/?key=${key}'") == "404"

    with subtest("with the key file"):
        machine.succeed("printf 'INTERPUNCT_GRAFANA_KEY=${key}\\n' > /tmp/k && install -m400 /tmp/k /var/lib/interpunct-secrets/grafana-gate.env && rm /tmp/k")
        machine.succeed("systemctl restart caddy")
        machine.wait_for_open_port(443)
        # no key, wrong key, wrong cookie: refused before Grafana
        assert code("https://localhost/grafana/") == "404"
        assert code("https://localhost/grafana/api/health") == "404"
        assert code("'https://localhost/grafana/?key=wrong'") == "404"
        assert code("-H 'Cookie: interpunct_grafana=wrong' https://localhost/grafana/api/health") == "404"
        # the key URL sets the cookie and redirects
        headers = machine.succeed("curl -sk -D - -o /dev/null 'https://localhost/grafana/?key=${key}'")
        print(headers)
        assert " 303" in headers.splitlines()[0]
        assert "set-cookie: interpunct_grafana=${key}; path=/grafana; max-age=31536000; httponly; secure; samesite=lax" in headers.lower()
        # the cookie gets through to Grafana
        health = machine.succeed("curl -sk -H 'Cookie: interpunct_grafana=${key}' https://localhost/grafana/api/health")
        assert json.loads(health)["database"] == "ok", health
        # anonymous Viewer: the dashboard loads without logging in
        C = "-H 'Cookie: interpunct_grafana=${key}'"
        dash = json.loads(machine.succeed(f"curl -sk {C} https://localhost/grafana/api/dashboards/uid/interpunct"))
        assert dash["dashboard"]["title"] == "inter·punct"
        assert dash["meta"]["canSave"] is False and dash["meta"]["canEdit"] is False, dash["meta"]
        assert code(f"{C} https://localhost/grafana/d/interpunct/") == "200"
        # ...and can't write or administer anything
        new_dash = "-H 'Content-Type: application/json' -d '{\"dashboard\":{\"title\":\"x\"}}'"
        assert code(f"{C} {new_dash} https://localhost/grafana/api/dashboards/db") == "403"
        assert code(f"{C} -H 'Content-Type: application/json' -d '{{\"name\":\"x\",\"type\":\"prometheus\",\"url\":\"http://127.0.0.1:9100\",\"access\":\"proxy\"}}' https://localhost/grafana/api/datasources") == "403"
        # Viewers may list datasources (Grafana allows it): only Prometheus, no secrets
        ds = json.loads(machine.succeed(f"curl -sk {C} https://localhost/grafana/api/datasources"))
        assert [d["type"] for d in ds] == ["prometheus"], ds
        assert all(not d.get("secureJsonFields") and not d.get("basicAuth") for d in ds), ds
        for path in ["api/admin/settings", "api/admin/stats", "api/users", "api/org/users", "api/serviceaccounts/search", "api/snapshots"]:
            c = code(f"{C} https://localhost/grafana/{path}")
            assert c in ("401", "403", "404"), f"{path}: {c}"
        # no sign-up, no snapshots
        assert code(f"{C} -H 'Content-Type: application/json' -d '{{\"email\":\"a@b.c\"}}' https://localhost/grafana/api/user/signup") in ("401", "403", "404", "500")
        # API basic auth is off: the admin password doesn't make a request admin
        password = machine.succeed("cat /var/lib/interpunct-secrets/grafana-admin-password").strip()
        assert code(f"-u admin:{password} {C} https://localhost/grafana/api/admin/settings") in ("401", "403")
        # the admin login form still works (for editing)
        assert code(f"{C} https://localhost/grafana/login") == "200"
        machine.succeed(f"curl -sk -c /tmp/jar -b 'interpunct_grafana=${key}' -H 'Content-Type: application/json' -d '{{\"user\":\"admin\",\"password\":\"{password}\"}}' https://localhost/grafana/login | grep -q 'Logged in'")
        assert code("-b /tmp/jar -b 'interpunct_grafana=${key}' https://localhost/grafana/api/admin/settings") == "200"
        # the key never reaches the access log
        machine.fail("grep -rq '${key}' /var/log/caddy/")

    with subtest("Prometheus loads the rules and scrapes the exporters"):
        machine.wait_until_succeeds("curl -s http://127.0.0.1:9090/api/v1/rules | grep -q ShardDown", timeout=120)
        def wait_for_result(q, grep = "'\"result\":\\[{'"):
            # -G + --data-urlencode: curl would treat the braces as URL globbing
            machine.wait_until_succeeds(f"curl -sG --data-urlencode 'query={q}' http://127.0.0.1:9090/api/v1/query | grep -q {grep}", timeout=180)
        wait_for_result('up{job="node"} == 1')
        wait_for_result('pg_up == 1')
        wait_for_result('node_systemd_unit_state{name="grafana.service",state="active"} == 1')
        # the bot isn't running here: its targets are down (what ShardDown and EdgeDown watch)
        wait_for_result('count(up{job="interpunct"} == 0) == 2')
        wait_for_result('count(up{job="interpunct-edge"} == 0) == 1')
        machine.wait_until_succeeds("curl -s http://127.0.0.1:9090/api/v1/rules | grep -q EdgeDown", timeout=60)

    with subtest("a dashboard query through Caddy and Grafana returns Prometheus data"):
        # what a panel does: the anonymous Viewer asks Grafana, Grafana's Prometheus plugin asks
        # Prometheus (through the egress firewall rule). Catches a missing datasource plugin.
        C = "-H 'Cookie: interpunct_grafana=${key}'"
        q = json.dumps({"from": "now-5m", "to": "now", "queries": [{
            "refId": "A", "datasource": {"type": "prometheus", "uid": "prometheus"},
            "expr": 'up{job="node"}', "instant": True, "range": False}]})
        machine.succeed(f"cat > /tmp/q.json <<'EOF'\n{q}\nEOF")
        out = machine.wait_until_succeeds(
            f"curl -sfk {C} -H 'Content-Type: application/json' --data @/tmp/q.json https://localhost/grafana/api/ds/query",
            timeout=120)
        res = json.loads(out)["results"]["A"]
        assert res.get("status", 200) == 200 and "error" not in res, res
        values = [v for f in res["frames"] for col in f["data"]["values"][1:] for v in col]
        assert 1 in values or 1.0 in values, res

    with subtest("isolation: Grafana sees none of the bot's secrets, state or database"):
        print(machine.succeed("systemd-analyze security grafana.service --no-pager | tail -1"))
        pid = machine.succeed("systemctl show -p MainPID --value grafana.service").strip()
        # inside Grafana's mount namespace, as its user
        as_grafana = f"nsenter -t {pid} -m -- setpriv --reuid=grafana --regid=grafana --clear-groups"
        machine.succeed(f"{as_grafana} true")
        machine.fail(f"{as_grafana} ls /var/lib/interpunct-secrets")
        machine.fail(f"{as_grafana} cat /var/lib/interpunct-secrets/grafana-admin-password")
        machine.fail(f"{as_grafana} cat /var/lib/interpunct-secrets/token")
        machine.fail(f"{as_grafana} ls /var/lib/private")
        machine.fail(f"{as_grafana} ls /run/postgresql")
        # even with the socket: no Postgres role for it
        machine.fail("setpriv --reuid=grafana --regid=grafana --clear-groups psql -h /run/postgresql -d postgres -c 'select 1'")
        # egress: new connections only to Prometheus
        machine.succeed("setpriv --reuid=grafana --regid=grafana --clear-groups curl -sf -m 5 http://127.0.0.1:9090/-/ready")
        machine.fail("setpriv --reuid=grafana --regid=grafana --clear-groups curl -sf -m 5 http://127.0.0.1:9100/metrics")
        machine.fail("setpriv --reuid=grafana --regid=grafana --clear-groups curl -sf -m 5 http://127.0.0.1:9187/metrics")
        machine.fail("setpriv --reuid=grafana --regid=grafana --clear-groups curl -sf -m 5 http://127.0.0.1:9400/metrics")
        # other users are not affected by that rule
        machine.succeed("curl -sf -m 5 http://127.0.0.1:9100/metrics > /dev/null")

    with subtest("Prometheus: admin and lifecycle APIs are off"):
        c = machine.succeed("curl -s -o /dev/null -w '%{http_code}' -XPOST http://127.0.0.1:9090/api/v1/admin/tsdb/snapshot").strip()
        assert c != "200", c
        c = machine.succeed("curl -s -o /dev/null -w '%{http_code}' -XPOST http://127.0.0.1:9090/-/quit").strip()
        assert c != "200", c
        machine.succeed("systemctl is-active prometheus.service")

    with subtest("postgres exporter: pg_monitor only, read-only"):
        machine.succeed("sudo -u postgres psql -tAc \"select pg_has_role('postgres-exporter', 'pg_monitor', 'member')\" | grep -x t")
        machine.succeed("sudo -u postgres psql -tAc \"select rolsuper from pg_roles where rolname = 'postgres-exporter'\" | grep -x f")
        machine.succeed("sudo -u postgres psql -c 'create table private_data (x int)' -c 'insert into private_data values (1)'")
        as_exporter = "setpriv --reuid=postgres-exporter --regid=postgres-exporter --clear-groups psql -h /run/postgresql -d postgres"
        machine.succeed(f"{as_exporter} -tAc 'select count(*) from pg_stat_activity'")
        machine.fail(f"{as_exporter} -c 'select * from private_data'")
        machine.fail(f"{as_exporter} -c 'create table t (x int)'")

    with subtest("Alertmanager is skipped without its webhook"):
        machine.succeed("test \"$(systemctl show -p ConditionResult --value alertmanager.service)\" = no")
  '';
}
