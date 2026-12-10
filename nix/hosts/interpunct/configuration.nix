# The production host: a cloud VM at Hetzner (Helsinki) or Vultr (Atlanta); nothing here is
# provider-specific except hardware-configuration.nix. Placeholders are marked PLACEHOLDER; the runbook
# (plans/deploy-runbook.md) says how to fill them in.
{ config, lib, pkgs, modulesPath, ... }:

let
  # agenix secrets (nix/hosts/interpunct/secrets/README.md). Until a secret file exists the
  # host still evaluates, but the service that needs it won't start (see `warnings`).
  secret = name: ./secrets + "/${name}.age";
  haveSecret = name: builtins.pathExists (secret name);
in
{
  imports = [
    (modulesPath + "/profiles/qemu-guest.nix")
    ./hardware-configuration.nix
  ];

  networking.hostName = "interpunct";
  time.timeZone = "UTC";
  system.stateVersion = "26.11"; # the release the host was installed with; never change it

  # ---- the bot ------------------------------------------------------------------------
  services.interpunct = {
    enable = true;
    owners = [ "PLACEHOLDER_OWNER_DISCORD_ID" ];
    # errorReporting = { server = "PLACEHOLDER_GUILD_ID"; channel = "PLACEHOLDER_CHANNEL_ID"; };
    # slashCommandServer = "PLACEHOLDER_GUILD_ID";
    totalShards = 10;
    tokenFile = "/run/agenix/discord-token"; # = config.age.secrets.discord-token.path
    listingTokenFiles =
      lib.optionalAttrs (haveSecret "topgg-token") { "top.gg" = config.age.secrets.topgg-token.path; }
      // lib.optionalAttrs (haveSecret "dbgg-token") { "discord.bots.gg" = config.age.secrets.dbgg-token.path; };
    # V8 heap cap per shard process (MiB). A shard that
    # leaks past this dies and the ShardingManager respawns it, instead of the whole box
    # swapping.
    maxOldSpaceSize = 1024;

    heartbeat = lib.mkIf (haveSecret "healthchecks-url") {
      enable = true;
      urlFile = config.age.secrets.healthchecks-url.path;
    };

    backup = lib.mkIf (haveSecret "restic-password" && haveSecret "restic-s3-env") {
      enable = true;
      # any S3-compatible endpoint, e.g. https://hel1.your-objectstorage.com (Hetzner) or
      # https://<region>.vultrobjects.com (Vultr); preferably a different location than the server
      repository = "s3:https://PLACEHOLDER_S3_ENDPOINT/PLACEHOLDER_BUCKET/interpunct-db";
      passwordFile = config.age.secrets.restic-password.path;
      environmentFile = config.age.secrets.restic-s3-env.path;
    };
  };

  # Pinned: a major version upgrade needs a dump/restore (or pg_upgrade), so it's a
  # deliberate step, not something a stateVersion or channel bump should do.
  services.postgresql.package = pkgs.postgresql_17;

  age.secrets = lib.mkMerge [
    (lib.mkIf (haveSecret "discord-token") { discord-token.file = secret "discord-token"; })
    (lib.mkIf (haveSecret "topgg-token") { topgg-token.file = secret "topgg-token"; })
    (lib.mkIf (haveSecret "dbgg-token") { dbgg-token.file = secret "dbgg-token"; })
    (lib.mkIf (haveSecret "healthchecks-url") { healthchecks-url.file = secret "healthchecks-url"; })
    (lib.mkIf (haveSecret "restic-password") {
      restic-password = { file = secret "restic-password"; owner = "postgres"; };
    })
    (lib.mkIf (haveSecret "restic-s3-env") { restic-s3-env.file = secret "restic-s3-env"; })
  ];
  warnings = lib.optional (!haveSecret "discord-token")
    "nix/hosts/interpunct/secrets/discord-token.age is missing: interpunct.service can't start (see secrets/README.md)";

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
