# NixOS VM test for nix/monitoring.nix: Grafana is reachable only through Caddy's key gate,
# everything else listens on loopback, Prometheus scrapes its targets and loads the rules,
# Alertmanager is skipped without its webhook secret.
#
#   nix build .#checks.x86_64-linux.vm-monitoring -L
#
# Needs KVM, or --option system-features "nixos-test kvm" for slow TCG emulation.
{ self }:

{ pkgs, lib, ... }:

let
  key = "0123456789abcdef0123456789abcdef-test-key";
in
{
  name = "interpunct-monitoring";

  nodes.machine = { config, ... }: {
    imports = [ self.nixosModules.interpunct self.nixosModules.monitoring ];
    virtualisation.memorySize = 2048;
    virtualisation.cores = 2;

    # the bot itself isn't needed here (nix/tests/vm.nix covers it); its options are
    services.interpunct.totalShards = 2;
    services.postgresql.enable = true;

    interpunct.monitoring = {
      enable = true;
      # Caddy serves localhost with its internal CA (no ACME in a VM)
      domain = "localhost";
    };
    services.caddy.globalConfig = "skip_install_trust";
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
        # ...where Grafana's own login is still required
        assert code("-H 'Cookie: interpunct_grafana=${key}' https://localhost/grafana/api/dashboards/uid/interpunct") == "401"
        password = machine.succeed("cat /var/lib/interpunct-secrets/grafana-admin-password").strip()
        dash = machine.succeed(f"curl -sk -u admin:{password} -H 'Cookie: interpunct_grafana=${key}' https://localhost/grafana/api/dashboards/uid/interpunct")
        print(dash[:200])
        # basic auth is off in Grafana: the API refuses the password even through the gate
        assert "dashboard" not in json.loads(dash)
        # a session login works
        machine.succeed(f"curl -sk -c /tmp/jar -b 'interpunct_grafana=${key}' -H 'Content-Type: application/json' -d '{{\"user\":\"admin\",\"password\":\"{password}\"}}' https://localhost/grafana/login | grep -q 'Logged in'")
        dash = machine.succeed("curl -sk -b /tmp/jar -b 'interpunct_grafana=${key}' https://localhost/grafana/api/dashboards/uid/interpunct")
        assert json.loads(dash)["dashboard"]["title"] == "inter·punct"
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
        # the shards aren't running here: their targets are down (what ShardDown watches)
        wait_for_result('count(up{job="interpunct"} == 0) == 2')

    with subtest("Alertmanager is skipped without its webhook"):
        machine.succeed("test \"$(systemctl show -p ConditionResult --value alertmanager.service)\" = no")
  '';
}
