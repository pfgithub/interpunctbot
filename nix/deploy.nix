# Deploys from GitHub Actions (.github/workflows/deploy.yml): interpunct.deploy.
#
# A dedicated user, `interpunct-deploy`, whose SSH keys can do one thing: run
# `interpunct-deploy receive` as root (a forced command with `restrict`: no shell, no
# port/agent/X11 forwarding, no pty; sudo allows only that command). It reads a .tar.gz of the
# repository from stdin, builds `.#<flakeAttr>` from it, switches, waits until the bot is
# healthy (interpunct.service and interpunct-edge.service active and every shard's heartbeat
# fresh) and otherwise rolls back to the previous system, and to the database as it was before
# the switch if the new system ran migrations. The log streams back over SSH. The
# deployed commit is in /var/lib/interpunct-deploy/current-rev, every attempt in .../history.
#
# The key deploys whatever source it is given, and a NixOS configuration can do anything, so
# it is as powerful as root in effect: keep it only in the `production` GitHub environment
# (approval required), never on a machine. It just can't do anything *else* (no shell to
# poke around, no forwarding), and every use leaves a trace in the journal and the history.
{
  config,
  lib,
  pkgs,
  ...
}:

let
  cfg = config.interpunct.deploy;
  # the bot's database is on this host: a deploy dumps it first and restores it on a rollback
  # after migrations ran
  hasDb =
    (config.services.interpunct.enable or false) && config.services.interpunct.database.createLocally;
  inherit (lib)
    mkOption
    mkEnableOption
    mkIf
    types
    ;

  defaultBuild = pkgs.writeShellScript "interpunct-deploy-build" ''
    set -euo pipefail
    exec ${config.nix.package}/bin/nix --extra-experimental-features 'nix-command flakes' \
      build --no-link --print-out-paths \
      "path:$1#nixosConfigurations.\"${cfg.flakeAttr}\".config.system.build.toplevel"
  '';

  script = pkgs.writeShellApplication {
    name = "interpunct-deploy";
    runtimeInputs =
      with pkgs;
      [
        coreutils
        findutils
        gnutar
        gzip
        gnused
        systemd
        util-linux # runuser
        config.nix.package
      ]
      ++ lib.optional hasDb config.services.postgresql.package;
    # settings first: the forced command runs through sudo, which clears the environment,
    # and the transient deploy unit doesn't inherit it either
    text = ''
      INTERPUNCT_DEPLOY_STATE=${lib.escapeShellArg cfg.stateDir}
      INTERPUNCT_DEPLOY_FLAKE_ATTR=${lib.escapeShellArg cfg.flakeAttr}
      INTERPUNCT_DEPLOY_BUILD=${lib.escapeShellArg cfg.buildCommand}
      INTERPUNCT_DEPLOY_SWITCH_ACTION="${cfg.switchAction}" # an enum
      INTERPUNCT_DEPLOY_HEALTH_TIMEOUT=${toString cfg.healthTimeout}
      INTERPUNCT_DEPLOY_SHARDS_FRESH=${
        lib.escapeShellArg (
          if config.services.interpunct.enable or false then
            config.services.interpunct.shardsFreshCommand
          else
            ""
        )
      }
      INTERPUNCT_DEPLOY_MAX_BYTES=${toString cfg.maxUploadBytes}
      INTERPUNCT_DEPLOY_KEEP=${toString cfg.keepSources}
      INTERPUNCT_DEPLOY_DB=${
        lib.escapeShellArg (if hasDb then config.services.interpunct.database.name else "")
      }
    ''
    + builtins.readFile ./deploy/interpunct-deploy.sh;
  };
  forcedCommand = "/run/wrappers/bin/sudo ${script}/bin/interpunct-deploy receive";
in
{
  options.interpunct.deploy = {
    enable = mkEnableOption "deploys over SSH from GitHub Actions (user interpunct-deploy)";
    authorizedKeys = mkOption {
      type = types.listOf types.str;
      default = [ ];
      example = [ "ssh-ed25519 AAAA... github-actions-deploy" ];
      description = ''
        Public keys allowed to deploy (plain `ssh-ed25519 AAAA… comment` lines; the forced
        command and `restrict` are added here). Empty: nobody can.
      '';
    };
    flakeAttr = mkOption {
      type = types.str;
      default = config.networking.hostName;
      defaultText = lib.literalExpression "config.networking.hostName";
      description = "The nixosConfigurations entry a deploy builds. Fixed on the server: the uploader can't choose it.";
    };
    stateDir = mkOption {
      type = types.str;
      default = "/var/lib/interpunct-deploy";
      description = "Unpacked sources (the newest `keepSources`), current-rev and history.";
    };
    healthTimeout = mkOption {
      type = types.ints.positive;
      default = 300;
      description = "Seconds the bot has after the switch to be healthy before the deploy is rolled back.";
    };
    maxUploadBytes = mkOption {
      type = types.ints.positive;
      default = 100 * 1024 * 1024;
      description = "Largest accepted source tarball.";
    };
    keepSources = mkOption {
      type = types.ints.positive;
      default = 5;
      description = "How many unpacked source trees to keep.";
    };
    switchAction = mkOption {
      type = types.enum [
        "switch"
        "test"
      ];
      default = "switch";
      description = "switch-to-configuration action (`test` only for the VM test, which has no boot loader).";
    };
    buildCommand = mkOption {
      type = types.path;
      default = defaultBuild;
      defaultText = lib.literalMD "`nix build` of `.#nixosConfigurations.<flakeAttr>.config.system.build.toplevel`";
      description = "Executable: given the unpacked source directory, builds the system and prints its store path.";
    };
  };

  config = mkIf cfg.enable {
    users.users.interpunct-deploy = {
      isSystemUser = true;
      group = "interpunct-deploy";
      description = "GitHub Actions deploys (forced command only)";
      # sshd runs the forced command through the login shell
      shell = pkgs.bashInteractive;
      home = "/var/empty";
      openssh.authorizedKeys.keys = map (
        k: ''command="${forcedCommand}",restrict ${lib.trim k}''
      ) cfg.authorizedKeys;
    };
    users.groups.interpunct-deploy = { };

    security.sudo.extraRules = [
      {
        users = [ "interpunct-deploy" ];
        commands = [
          {
            command = "${script}/bin/interpunct-deploy receive";
            options = [ "NOPASSWD" ];
          }
        ];
      }
    ];

    systemd.tmpfiles.rules = [ "d ${cfg.stateDir} 0700 root root -" ];
    environment.systemPackages = [ script ];

    assertions = map (k: {
      # a key line, not options (those would replace the forced command) or several lines
      assertion =
        builtins.match "(ssh|ecdsa|sk)-[a-z0-9@.-]+ [A-Za-z0-9+/=]+( [^\n]*)?" (lib.trim k) != null;
      message = "interpunct.deploy.authorizedKeys: give the plain public key line (ssh-ed25519 AAAA… comment), one per entry; the forced command is added by nix/deploy.nix.";
    }) cfg.authorizedKeys;
  };
}
