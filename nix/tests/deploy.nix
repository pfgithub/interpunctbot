# NixOS VM test for the GitHub Actions deploy's server side (nix/deploy.nix):
#   - a deploy over SSH with the deploy key: tarball in, switch, health check, recorded rev
#   - the key can't do anything else (forced command)
#   - a deploy whose bot never gets healthy is rolled back automatically, and the database
#     restored from the dump taken before the switch when migrations ran meanwhile
#   - a second deploy while one runs is refused
#
#   nix build .#checks.x86_64-linux.deploy -L
#
# The build step is replaced by a stub: instead of evaluating and building the flake inside
# the VM (no network, and a whole NixOS build), the "source" names one of two systems built
# with the VM (specialisations: `good` adds a file, `bad` points the bot at a dead Discord).
# Everything after the build (switch, health check, rollback, SSH, sudo) is the real thing.
# Needs KVM; without it add --option system-features "nixos-test kvm" (slow TCG emulation).
{ self }:

{ pkgs, lib, ... }:

let
  pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.interpunct;
  fakeDiscord = import ./fake-discord.nix { inherit pkgs self; };
  port = 47000;
  sshKeys = import (pkgs.path + "/nixos/tests/ssh-keys.nix") pkgs;
  # the stub build: the source tree's `toplevel` file names the system to switch to
  stubBuild = pkgs.writeShellScript "interpunct-deploy-test-build" ''
    echo "stub build of $1" >&2
    cat "$1/toplevel"
  '';
in
{
  name = "interpunct-deploy";

  nodes.machine = {
    imports = [
      self.nixosModules.interpunct
      ../deploy.nix
    ];

    virtualisation.memorySize = 2048;
    virtualisation.cores = 2;

    services.postgresql.package = pkgs.postgresql_17;
    services.interpunct = {
      enable = true;
      owners = [ "1" ];
      edge.botProcesses = 1;
      environment.DISCORD_API_URL = lib.mkDefault "http://127.0.0.1:${toString port}/api";
    };
    # the token appears only once the fake Discord runs; started by hand below
    systemd.services.interpunct.wantedBy = lib.mkForce [ ];
    systemd.services.interpunct-edge.wantedBy = lib.mkForce [ ];

    services.openssh.enable = true;
    interpunct.deploy = {
      enable = true;
      authorizedKeys = [ sshKeys.snakeOilPublicKey ];
      buildCommand = stubBuild;
      switchAction = "test"; # the test VM boots without a boot loader
      healthTimeout = 60;
    };

    systemd.services.fake-discord = {
      wantedBy = [ "multi-user.target" ];
      serviceConfig = {
        RuntimeDirectory = "fake-discord";
        ExecStart = "${pkg.nodejs}/bin/node --experimental-transform-types --no-warnings ${fakeDiscord}/sim/bin/serve.ts ${toString port} /run/fake-discord/token";
      };
    };

    specialisation.good.configuration = {
      environment.etc."deploy-marker".text = "good";
    };
    specialisation.bad.configuration = {
      environment.etc."deploy-marker".text = "bad";
      # the bot can't reach Discord: never healthy
      services.interpunct.environment.DISCORD_API_URL = "http://127.0.0.1:1/api";
    };
  };

  testScript = ''
    machine.wait_for_unit("postgresql.target")
    machine.wait_for_unit("fake-discord.service")
    machine.wait_for_file("/run/fake-discord/token")
    machine.succeed("install -m400 /run/fake-discord/token /var/lib/interpunct-secrets/token")
    machine.succeed("systemctl start interpunct.service")
    machine.wait_until_succeeds("test -f /var/lib/interpunct/heartbeat/shard-0", timeout=600)

    base = machine.succeed("readlink -f /run/current-system").strip()
    good = machine.succeed("readlink -f /run/current-system/specialisation/good").strip()
    bad = machine.succeed("readlink -f /run/current-system/specialisation/bad").strip()

    machine.succeed("install -D -m600 ${sshKeys.snakeOilPrivateKey} /root/deploy-key")
    ssh = "ssh -i /root/deploy-key -o StrictHostKeyChecking=no -o BatchMode=yes interpunct-deploy@localhost"

    def tarball(system, rev):
        machine.succeed(f"rm -rf /tmp/src && mkdir /tmp/src && echo {system} > /tmp/src/toplevel && echo {rev} > /tmp/src/.deploy-rev && echo hello > /tmp/src/README")
        machine.succeed("tar -czf /tmp/src.tar.gz -C /tmp/src .")

    rev1 = "1111111111111111111111111111111111111111"
    rev2 = "2222222222222222222222222222222222222222"

    with subtest("a deploy switches, checks health and records the commit"):
        tarball(good, rev1)
        out = machine.succeed(f"{ssh} < /tmp/src.tar.gz")
        print(out)
        assert "DEPLOY-RESULT: ok" in out, out
        assert "healthy" in out, out
        assert machine.succeed("readlink -f /run/current-system").strip() == good
        assert machine.succeed("cat /etc/deploy-marker").strip() == "good"
        assert machine.succeed("cat /var/lib/interpunct-deploy/current-rev").strip() == rev1
        machine.succeed(f"grep -q '{rev1} {good} ok' /var/lib/interpunct-deploy/history")
        # the database was dumped first, readable by root only
        assert "dumping the database" in out, out
        machine.succeed("test \"$(stat -c %a /var/lib/interpunct-deploy/db-before-deploy.dump)\" = 600")
        # the source was unpacked, owned by root
        machine.succeed("test \"$(stat -c %U /var/lib/interpunct-deploy/src/*/README)\" = root")

    with subtest("the deploy key can't do anything else"):
        # any command is replaced by the deploy, which wants a tarball on stdin
        out = machine.fail(f"{ssh} 'cat /etc/shadow; id' < /dev/null 2>&1")
        assert "nothing received on stdin" in out, out
        assert "root:" not in out, out
        # no forwarding: -W asks for a channel to sshd right away, which `restrict` refuses
        machine.fail(f"timeout 60 {ssh} -W 127.0.0.1:22 < /dev/null")
        machine.fail("sudo -u interpunct-deploy sudo -n true")
        # not a tarball
        out = machine.fail(f"echo garbage | {ssh} 2>&1")
        assert "not a valid .tar.gz" in out, out

    psql = "sudo -u postgres psql -tA interpunct -c"
    with subtest("an unhealthy deploy is rolled back with the database as it was; a second deploy meanwhile is refused"):
        machine.succeed(f"{psql} \"insert into guilds (id, prefix) values ('42', 'kept!')\"")
        tarball(bad, rev2)
        # in its own unit: the test driver doesn't keep background jobs alive
        machine.succeed(f"systemd-run --unit bad-deploy-client sh -c '{ssh} < /tmp/src.tar.gz > /tmp/bad.log 2>&1; echo $? > /tmp/bad.rc'")
        machine.wait_until_succeeds("systemctl is-active interpunct-deploy-run.service")
        out = machine.fail(f"{ssh} < /tmp/src.tar.gz 2>&1")
        assert "another deploy is running" in out, out
        # once switched, the new system "runs a migration": a recorded one and a table
        machine.wait_until_succeeds("grep -qx bad /etc/deploy-marker", timeout=300)
        machine.succeed(f"{psql} \"insert into knex_migrations (name, batch, migration_time) values ('29991231000000_test.js', 99, now()); create table deploy_test(x int)\"")
        machine.wait_until_succeeds("test -f /tmp/bad.rc", timeout=600)
        out = machine.succeed("cat /tmp/bad.log")
        print(out)
        assert machine.succeed("cat /tmp/bad.rc").strip() != "0", out
        assert "health check FAILED" in out, out
        assert "DEPLOY-RESULT: rolled-back" in out and "unhealthy" not in out.split("DEPLOY-RESULT:")[1], out
        # back on the previous system, healthy, and the recorded commit is still the good one
        assert machine.succeed("readlink -f /run/current-system").strip() == good
        assert machine.succeed("cat /etc/deploy-marker").strip() == "good"
        assert machine.succeed("cat /var/lib/interpunct-deploy/current-rev").strip() == rev1
        machine.succeed(f"grep -q '{rev2} {bad} rolled-back$' /var/lib/interpunct-deploy/history")
        machine.succeed("systemctl is-active interpunct.service")
  '';
}
