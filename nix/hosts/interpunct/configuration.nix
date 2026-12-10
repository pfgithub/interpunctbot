# The production host: the Hetzner Cloud VM at bot.interpunct.pfg.pw (hardware in
# hardware-configuration.nix / networking.nix).
# Placeholders are marked PLACEHOLDER; the runbook (plans/deploy-runbook.md) says how to fill them in.
{ config, lib, pkgs, modulesPath, ... }:

let
  # A Claude Code cloud session's key (nix/agent-access.nix).
  agentKey = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFFLz7tHkkHJZbIk4YTgsSLqYcpNVk7afP/o1n8VqMzi claude-cloud-session-interpunct-test";
in
{
  imports = [
    (modulesPath + "/profiles/qemu-guest.nix")
    # ./hardware-configuration.nix is added per host in flake.nix, so the test VM
    # (nix/hosts/interpunct-test) can reuse this file with its own hardware.
  ];

  networking.hostName = "interpunct";
  time.timeZone = "UTC";
  system.stateVersion = "26.11"; # the release the host was installed with; never change it

  # ---- the bot ------------------------------------------------------------------------
  # Secrets are NOT in this repository: they are root-only files the owner creates on the
  # server in /var/lib/interpunct-secrets (runbook step "Create the secrets"). Optional
  # ones (listing tokens, heartbeat URL, backup password) just switch their feature off
  # while they're missing.
  services.interpunct = {
    enable = true;
    owners = [ "341076015663153153" "636062961995218944" ];
    # errorReporting = { server = "PLACEHOLDER_GUILD_ID"; channel = "PLACEHOLDER_CHANNEL_ID"; };
    # slashCommandServer = "PLACEHOLDER_GUILD_ID";
    totalShards = 10;
    # V8 heap cap per shard process (MiB). A shard that
    # leaks past this dies and the ShardingManager respawns it, instead of the whole box
    # swapping.
    maxOldSpaceSize = 1024;

    # bunny.net Storage over its S3 API (runbook step 0). Pick a storage region that isn't
    # where the server is: Helsinki server -> `se` (Stockholm) rather than `de` (bunny's
    # Falkenstein region, also a Hetzner location); Atlanta server -> `ny` (New York).
    backup = {
      enable = true;
      repository = "s3:https://se-s3.storage.bunnycdn.com/interpunctbot-backups/interpunct-db";
    };
  };

  # Pinned: a major version upgrade needs a dump/restore (or pg_upgrade), so it's a
  # deliberate step, not something a stateVersion or channel bump should do.
  services.postgresql.package = pkgs.postgresql_17;

  # ---- access -------------------------------------------------------------------------
  services.openssh = {
    enable = true;
    openFirewall = true;
    settings = {
      PasswordAuthentication = false;
      KbdInteractiveAuthentication = false;
      PermitRootLogin = "prohibit-password"; # keys only; used by nixos-rebuild --target-host
    };
  };
  users.users.root.openssh.authorizedKeys.keys = [
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE8XE24zrQ5Z5cBfeP3ZJeYjlY6e3vIfK2VU78G9uBXU" # owner
  ];
  users.mutableUsers = false;

  # SSH over HTTPS for a Claude Code cloud session, (nix/agent-access.nix)
  # so it can watch logs and fix things. Root here can read the production token. To turn it
  # off: set enable = false and deploy (that also removes its key from root).
  interpunct.agentAccess = {
    enable = true;
    domain = "bot.interpunct.pfg.pw";
    authorizedKeys = [ agentKey ];
  };

  # Prometheus + Grafana (nix/monitoring.nix). Grafana is at https://bot.interpunct.pfg.pw/grafana/,
  # closed until the owner creates /var/lib/interpunct-secrets/grafana-gate.env (runbook,
  # "Monitoring"); alerts go to Discord once alert-discord-webhook exists.
  interpunct.monitoring = {
    enable = true;
    domain = "bot.interpunct.pfg.pw";
  };

  # Deploys from GitHub Actions (.github/workflows/deploy.yml, nix/deploy.nix): the key can
  # only run the deploy script. PLACEHOLDER: nothing can deploy until the owner adds the
  # public half of the DEPLOY_SSH_KEY secret here (runbook, "Deploys from GitHub Actions").
  interpunct.deploy = {
    enable = true;
    authorizedKeys = [
      # "ssh-ed25519 AAAA... github-actions-deploy"
    ];
  };

  networking.firewall = {
    enable = true;
    allowedTCPPorts = [ ]; # SSH is opened by services.openssh.openFirewall; nothing else
    allowPing = true;
  };

  # ---- updates ------------------------------------------------------------------------
  # Nightly: rebuild from the deploy branch with the latest nixos-26.11 channel (security
  # fixes are backported there). Pushing to that branch deploys within a day, so only
  # merge reviewed changes into it.
  #
  # OFF for now: this code lives in a private repository the server can't fetch. Until it's
  # merged back into the public pfgithub/interpunctbot, deploy by hand (runbook, "Updates")
  # and bump flake.lock at least monthly for security fixes. After the merge-back, create a
  # `production` branch there and set enable = true.
  system.autoUpgrade = {
    enable = false;
    flake = "git+https://github.com/pfgithub/interpunctbot?ref=production#interpunct";
    flags = [
      "--override-input" "nixpkgs" "https://channels.nixos.org/nixos-26.11/nixexprs.tar.xz"
      "--no-write-lock-file"
    ];
    dates = "04:40";
    randomizedDelaySec = "30min";
    allowReboot = true; # only when the kernel/initrd changed
    rebootWindow = { lower = "04:00"; upper = "06:00"; };
  };
  nix.gc = { automatic = true; dates = "weekly"; options = "--delete-older-than 30d"; };
  nix.settings = {
    experimental-features = [ "nix-command" "flakes" ];
    auto-optimise-store = true;
  };

  # ---- resources ----------------------------------------------------------------------
  services.journald.settings.Journal = {
    SystemMaxUse = "2G";
    MaxRetentionSec = "1month";
  };
  zramSwap = { enable = true; memoryPercent = 50; };
  swapDevices = [{ device = "/var/lib/swapfile"; size = 4096; }];

  # nothing else runs here; keep the base system small
  documentation.enable = false;
  environment.systemPackages = with pkgs; [ htop curl config.services.postgresql.package ];
}
