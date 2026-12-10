# The production host: a cloud VM at Hetzner (Helsinki) or Vultr (Atlanta); nothing here is
# provider-specific except hardware-configuration.nix. Placeholders are marked PLACEHOLDER; the runbook
# (plans/deploy-runbook.md) says how to fill them in.
{ config, lib, pkgs, modulesPath, ... }:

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
      repository = "s3:https://PLACEHOLDER_REGION-s3.storage.bunnycdn.com/PLACEHOLDER_ZONE/interpunct-db";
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
    "PLACEHOLDER ssh-ed25519 AAAA... owner@laptop"
  ];
  users.mutableUsers = false;

  networking.firewall = {
    enable = true;
    allowedTCPPorts = [ ]; # SSH is opened by services.openssh.openFirewall; nothing else
    allowPing = true;
  };

  # ---- updates ------------------------------------------------------------------------
  # Nightly: rebuild from the deploy branch with the latest nixos-26.11 channel (security
  # fixes are backported there). Pushing to that branch deploys within a day, so only
  # merge reviewed changes into it.
  system.autoUpgrade = {
    enable = true;
    flake = "git+https://github.com/PLACEHOLDER_OWNER/PLACEHOLDER_REPO?ref=production#interpunct";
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
