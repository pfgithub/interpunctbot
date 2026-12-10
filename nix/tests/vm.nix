# NixOS VM test: boots services.interpunct with Postgres, runs the migrations, starts the
# bot against the fake Discord (tests/harness/smoke.ts) and checks that it connects and
# answers a command. Also checks the token isolation, the secrets handling (root-only
# files in /var/lib/interpunct-secrets; optional ones switch their feature off), the
# heartbeat ping and a backup + restore round trip (restic to a local repository instead of
# bunny.net/S3, which needs the network).
#
#   nix build .#checks.x86_64-linux.vm -L        stage 1: ShardingManager, token in the bot
#   nix build .#checks.x86_64-linux.vm-edge -L   stage 2: the edge holds the token (Phase 6),
#                                                 2 shards in 2 bot processes
#
# Needs KVM. Without it, add --option system-features "nixos-test kvm" (QEMU falls back to
# TCG emulation: much slower, but it works).
{ self, edge ? false }:

{ pkgs, lib, ... }:

let
  pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.interpunct;
  # the harness next to a node_modules, so its ESM imports (ws, discord-api-types) resolve
  fakeDiscord = pkgs.runCommand "interpunct-fake-discord" { } ''
    mkdir -p $out
    cp -r ${self}/tests/harness $out/harness
    ln -s ${pkg}/lib/interpunct/node_modules $out/node_modules
  '';
  port = 47000;
  # exits 0 if the token (file argv[2]) is anywhere in process argv[1]'s readable memory
  scanMemory = pkgs.writeText "scan-memory.py" ''
    import sys
    pid, token = sys.argv[1], open(sys.argv[2], "rb").read().strip()
    found = False
    with open(f"/proc/{pid}/maps") as maps, open(f"/proc/{pid}/mem", "rb") as mem:
        for line in maps:
            addr, perms = line.split()[:2]
            if "r" not in perms:
                continue
            a, b = (int(x, 16) for x in addr.split("-"))
            try:
                mem.seek(a)
                found = found or token in mem.read(b - a)
            except (OSError, OverflowError, ValueError):
                pass
    sys.exit(0 if found else 1)
  '';
in
{
  name = if edge then "interpunct-edge" else "interpunct";

  nodes.machine = { config, ... }: {
    imports = [ self.nixosModules.interpunct ];

    virtualisation.memorySize = 2048;
    virtualisation.cores = 2;

    services.postgresql.package = pkgs.postgresql_17;

    services.interpunct = {
      enable = true;
      owners = [ "1" ];
      totalShards = 1;
      # secrets: the module's defaults (/var/lib/interpunct-secrets/...), created below
      # the way the runbook does it
      environment.DISCORD_API_URL = "http://127.0.0.1:${toString port}/api";
      metricsPort = 9400; # src/metrics.ts (interpunct.monitoring sets this in production)
      edge = lib.mkIf edge {
        enable = true;
        botProcesses = 2;
        totalShards = 2;
        metricsPort = 9399;
      };
      backup = {
        enable = true;
        repository = "/var/lib/restic-test";
        environmentFile = null; # a local repository needs no storage credentials
      };
    };
    # the token appears only once the fake Discord runs; start the bot by hand
    systemd.services.interpunct.wantedBy = lib.mkForce [ ];
    systemd.services.interpunct-edge.wantedBy = lib.mkForce [ ];
    systemd.tmpfiles.rules = [ "d /var/lib/restic-test 0700 root root -" ];

    systemd.services.fake-discord = {
      description = "fake Discord (tests/harness/smoke.ts)";
      wantedBy = [ "multi-user.target" ];
      serviceConfig = {
        Type = "exec";
        RuntimeDirectory = "fake-discord";
        ExecStart = "${pkg.nodejs}/bin/node --experimental-transform-types --no-warnings ${fakeDiscord}/harness/smoke.ts ${toString port} /run/fake-discord/token 600";
        RemainAfterExit = true;
      };
    };

    # stands in for healthchecks.io
    systemd.services.ping-receiver = {
      wantedBy = [ "multi-user.target" ];
      serviceConfig.ExecStart = "${pkgs.python3}/bin/python3 ${pkgs.writeText "ping-receiver.py" ''
        import http.server
        class H(http.server.BaseHTTPRequestHandler):
            def ok(self):
                self.rfile.read(int(self.headers.get("content-length") or 0))
                self.send_response(200); self.end_headers(); self.wfile.write(b"OK")
            do_GET = ok
            do_POST = ok
        http.server.HTTPServer(("127.0.0.1", 8099), H).serve_forever()
      ''}";
    };

    environment.systemPackages = [ config.services.postgresql.package pkgs.python3 pkgs.util-linux ];
  };

  testScript = ''
    edge = ${if edge then "True" else "False"}
    machine.wait_for_unit("postgresql.target")
    machine.wait_for_unit("fake-discord.service")
    machine.wait_for_file("/run/fake-discord/token")

    with subtest("secrets: root-only directory, required token"):
        machine.succeed("test \"$(stat -c '%a %U' /var/lib/interpunct-secrets)\" = '700 root'")
        # without the token the bot (stage 1) or the edge (stage 2) doesn't start
        unit = "interpunct-edge.service" if edge else "interpunct.service"
        machine.fail(f"systemctl start {unit}")
        machine.succeed(f"systemctl reset-failed {unit}")
        # the runbook's commands
        machine.succeed("install -m400 -o root -g root /run/fake-discord/token /var/lib/interpunct-secrets/token")
        machine.succeed("printf 'fake-topgg-token' > /tmp/t && install -m400 /tmp/t /var/lib/interpunct-secrets/listing/top.gg && rm /tmp/t")

    token = machine.succeed("cat /run/fake-discord/token").strip()

    with subtest("migrations run and the bot answers"):
        machine.succeed("systemctl start interpunct.service")
        machine.wait_until_succeeds("journalctl -u fake-discord.service | grep -q 'bot answered ip!help'", timeout=600)
        print(machine.succeed("journalctl -u fake-discord.service --no-pager | tail -5"))
        print(machine.succeed("journalctl -u interpunct.service --no-pager | head -40"))
        if edge:
            print(machine.succeed("journalctl -u interpunct-edge.service --no-pager | head -20"))
            # the edge's shard count and the split over the two bot processes
            machine.succeed("journalctl -u interpunct-edge.service | grep -q 'starting shard(s) 0 of 2'")
            machine.succeed("journalctl -u interpunct-edge.service | grep -q 'starting shard(s) 1 of 2'")
        n = int(machine.succeed("sudo -u postgres psql -tA interpunct -c 'select count(*) from knex_migrations'").strip())
        assert n > 30, f"only {n} migrations ran"
        # tables belong to the bot's role (it created them over peer auth)
        machine.succeed("sudo -u postgres psql -tA interpunct -c \"select tableowner from pg_tables where tablename = 'guilds'\" | grep -x interpunct")

    with subtest("metrics: one loopback endpoint per shard, journald priorities"):
        machine.wait_until_succeeds("curl -sf http://127.0.0.1:9400/metrics | grep -qx 'interpunct_gateway_ready 1'", timeout=120)
        metrics = machine.succeed("curl -sf http://127.0.0.1:9400/metrics")
        # behind the edge the smoke test's guild is on whichever shard (bot process) its id says
        all_metrics = metrics + (machine.succeed("curl -sf http://127.0.0.1:9401/metrics") if edge else "")
        assert 'interpunct_commands_total{kind="prefix_default",command="help",result="ok"} 1' in all_metrics, all_metrics
        assert token not in metrics
        machine.fail("ss -Htln | grep ':9400 ' | grep -v '127.0.0.1:9400'")
        if edge:
            # the second bot process
            machine.wait_until_succeeds("curl -sf http://127.0.0.1:9401/metrics | grep -qx 'interpunct_gateway_ready 1'", timeout=120)
        # log lines carry a syslog priority and the shard: errors/warnings filter with -p
        machine.succeed("journalctl -u interpunct.service -o verbose | grep -q 'PRIORITY=6'")
        machine.succeed("journalctl -u interpunct.service | grep -q 'Ready shard=0'")

    with subtest("state is written only to the state directory"):
        machine.succeed("test -d /var/lib/private/interpunct/logs")
        machine.wait_until_succeeds("test -f /var/lib/private/interpunct/heartbeat/shard-0", timeout=120)
        if edge:
            machine.wait_until_succeeds("test -f /var/lib/private/interpunct/heartbeat/shard-1", timeout=120)
            machine.succeed("grep -x 2 /var/lib/private/interpunct/heartbeat/shard-count")

    with subtest("the token is in no process environment"):
        pids = machine.succeed("systemctl show -p MainPID --value interpunct.service").strip()
        procs = machine.succeed("cat /sys/fs/cgroup/system.slice/interpunct.service/cgroup.procs").split()
        assert len(procs) >= (3 if edge else 2), f"expected the manager and the bot processes, got {procs}"
        for pid in procs:
            machine.fail(f"grep -qaF '{token}' /proc/{pid}/environ")
        # only the bot's own secrets are handed to it: the token (stage 1 only) and the listing
        # token that exists (listing_top.gg), nothing for discord.bots.gg, no backup secrets
        creds = machine.succeed("ls /run/credentials/interpunct.service").split()
        assert sorted(creds) == (["listing_top.gg"] if edge else ["listing_top.gg", "token"]), creds

    if edge:
        with subtest("stage 2: only the edge has the token, and the bot can't get at it"):
            assert machine.succeed("ls /run/credentials/interpunct-edge.service").split() == ["token"]
            edge_pid = machine.succeed("systemctl show -p MainPID --value interpunct-edge.service").strip()
            bot_pid = procs[-1]
            bot_uid = machine.succeed(f"stat -c %u /proc/{bot_pid}").strip()
            bot_gid = machine.succeed(f"stat -c %g /proc/{bot_pid}").strip()
            edge_uid = machine.succeed(f"stat -c %u /proc/{edge_pid}").strip()
            assert bot_uid != edge_uid, (bot_uid, edge_uid)
            # the token isn't in the bot processes' memory either (only the edge has it)
            for pid in procs:
                machine.fail(f"python3 ${scanMemory} {pid} /run/fake-discord/token")
            # as the bot's user: no token file, no edge /proc
            as_bot = f"setpriv --reuid={bot_uid} --regid={bot_gid} --clear-groups"
            machine.fail(f"{as_bot} cat /run/credentials/interpunct-edge.service/token")
            machine.fail(f"{as_bot} cat /proc/{edge_pid}/environ")
            # the sockets: the interpunct-edge group only
            machine.succeed("test \"$(stat -c '%a %U %G' /run/interpunct-edge/rest.sock)\" = '660 root interpunct-edge-clients'")
            print(machine.succeed("systemd-analyze security interpunct-edge.service --no-pager | tail -1"))

        with subtest("stage 2: the edge's metrics, and no eval or __proto__ in any process"):
            edge_metrics = machine.succeed("curl -sf http://127.0.0.1:9399/metrics")
            # both shards became ready (the smoke fake Discord has exited since, so they
            # reconnect now: shard_ready is 0 and "closed" counts up)
            assert 'interpunct_edge_shard_events_total{shard="0",event="ready"} 1' in edge_metrics, edge_metrics
            assert 'interpunct_edge_shard_events_total{shard="1",event="ready"} 1' in edge_metrics, edge_metrics
            assert 'interpunct_edge_bot_connections 2' in edge_metrics, edge_metrics
            assert 'interpunct_proxy_refused_total{reason="route"} 0' in edge_metrics, edge_metrics
            assert token not in edge_metrics
            machine.fail("ss -Htln | grep ':9399 ' | grep -v '127.0.0.1:9399'")
            for pid in procs[1:] + [edge_pid]:
                cmdline = machine.succeed(f"tr '\\0' ' ' < /proc/{pid}/cmdline")
                assert "--disallow-code-generation-from-strings" in cmdline, cmdline
                assert "--disable-proto=delete" in cmdline, cmdline

    with subtest("hardening"):
        print(machine.succeed("systemd-analyze security interpunct.service --no-pager | tail -1"))

    with subtest("heartbeat ping"):
        # no URL file: skipped, not failed
        machine.succeed("systemctl start interpunct-heartbeat.service")
        machine.succeed("test \"$(systemctl show -p ConditionResult --value interpunct-heartbeat.service)\" = no")
        machine.succeed("printf 'http://127.0.0.1:8099/ping' > /tmp/u && install -m400 /tmp/u /var/lib/interpunct-secrets/heartbeat-url && rm /tmp/u")
        machine.succeed("systemctl start interpunct-heartbeat.service")
        machine.succeed("journalctl -u ping-receiver.service | grep -q 'GET /ping '")
        # a stale shard makes it report failure
        machine.succeed("systemctl stop interpunct.service")
        machine.succeed("touch -d '10 minutes ago' /var/lib/private/interpunct/heartbeat/shard-0")
        machine.succeed("systemctl start interpunct-heartbeat.service")
        machine.succeed("journalctl -u ping-receiver.service | grep -q 'POST /ping/fail '")

    with subtest("backup and restore"):
        # no password file: skipped
        machine.succeed("systemctl start restic-backups-interpunct-db.service")
        machine.succeed("test \"$(systemctl show -p ConditionResult --value restic-backups-interpunct-db.service)\" = no")
        machine.succeed("printf 'test-password' > /tmp/p && install -m400 /tmp/p /var/lib/interpunct-secrets/restic-password && rm /tmp/p")
        machine.succeed("sudo -u postgres psql interpunct -c \"insert into knex_migrations (name, batch, migration_time) values ('backup-marker', 99, now())\"")
        machine.succeed("systemctl start restic-backups-interpunct-db.service")
        print(machine.succeed("restic-interpunct-db snapshots"))
        machine.succeed("restic-interpunct-db dump latest interpunct.dump > /tmp/interpunct.dump")
        machine.succeed("sudo -u postgres createdb restoretest")
        machine.succeed("sudo -u postgres pg_restore --no-owner --exit-on-error -d restoretest /tmp/interpunct.dump")
        machine.succeed("sudo -u postgres psql -tA restoretest -c \"select batch from knex_migrations where name = 'backup-marker'\" | grep -x 99")
  '';
}
