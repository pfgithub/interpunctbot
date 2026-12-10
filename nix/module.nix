# NixOS module for the inter·punct bot: services.interpunct.
#
# What it sets up:
#   - interpunct.service: migrations (ExecStartPre), then the discord.js ShardingManager,
#     which forks one process per shard. DynamicUser, systemd credentials for secrets,
#     state in /var/lib/interpunct, hardened (see "Hardening" below).
#   - Postgres (database.createLocally): database + role `interpunct`, peer auth over the
#     unix socket, no password anywhere.
#   - interpunct-heartbeat.timer (heartbeat.enable): pings an external uptime monitor
#     (healthchecks.io or compatible) every minute while every shard's gateway is connected.
#   - interpunct-backup (backup.enable): nightly pg_dump to S3-compatible storage with restic.
#
# Token handling (plans/modernization.md, "Token isolation", stage 1):
#   - tokenFile is loaded with LoadCredential: readable only by this unit, never in the
#     environment, never in the Nix store. Each shard reads it itself at login (src/config.ts);
#     the ShardingManager doesn't get the token, so it isn't in any process's environment.
#   - discord.js keeps the token in memory in every shard; that is accepted for stage 1.
{ config, lib, pkgs, ... }:

let
  inherit (lib) mkOption mkEnableOption mkIf types optional optionals optionalString;
  cfg = config.services.interpunct;

  app = "${cfg.package}/lib/interpunct";
  node = "${cfg.package.nodejs}/bin/node";
  stateDir = "/var/lib/interpunct";

  settingsFile = pkgs.writeText "interpunct-settings.json" (builtins.toJSON ({
    owners = cfg.owners;
    testing.users = cfg.testingUsers;
  } // lib.optionalAttrs (cfg.errorReporting != null) {
    errorReporting = { inherit (cfg.errorReporting) server channel; };
  } // lib.optionalAttrs (cfg.slashCommandServer != null) {
    slashCommandServer = cfg.slashCommandServer;
  }));

  # Node flags for every process (manager, shards, migrations).
  nodeFlags = [
    "--disable-proto=delete"
    "--enable-source-maps"
  ] ++ optional (cfg.maxOldSpaceSize != null) "--max-old-space-size=${toString cfg.maxOldSpaceSize}"
  ++ optionals cfg.nodePermission [
    # Node's permission model: no fs access outside these paths, no child processes,
    # workers, addons, WASI or inspector. Network isn't covered by it in Node 24.
    "--permission"
    "--allow-fs-read=${app}"
    "--allow-fs-read=${settingsFile}"
    "--allow-fs-read=%d" # $CREDENTIALS_DIRECTORY (systemd expands %d)
    # with DynamicUser, ${stateDir} is a symlink to /var/lib/private/interpunct
    "--allow-fs-read=${stateDir}"
    "--allow-fs-write=${stateDir}"
    "--allow-fs-read=/var/lib/private/interpunct"
    "--allow-fs-write=/var/lib/private/interpunct"
  ] ++ cfg.extraNodeFlags;
  # The sharding manager forks the shards. src/shardmanager.ts doesn't pass this flag on.
  managerFlags = optional cfg.nodePermission "--allow-child-process";

  credentials = [ "token:${cfg.tokenFile}" ]
    ++ lib.mapAttrsToList (site: path: "listing-${site}:${path}") cfg.listingTokenFiles;

  hardening = {
    DynamicUser = true;
    User = "interpunct";
    Group = "interpunct";
    StateDirectory = [ "interpunct" "interpunct/logs" ];
    StateDirectoryMode = "0700";
    WorkingDirectory = stateDir;
    UMask = "0077";

    NoNewPrivileges = true;
    CapabilityBoundingSet = "";
    AmbientCapabilities = "";
    ProtectSystem = "strict"; # with DynamicUser: only StateDirectory is writable
    ProtectHome = true;
    PrivateTmp = true;
    PrivateDevices = true;
    PrivateMounts = true;
    ProtectProc = "invisible";
    ProcSubset = "pid";
    ProtectKernelTunables = true;
    ProtectKernelModules = true;
    ProtectKernelLogs = true;
    ProtectControlGroups = true;
    ProtectClock = true;
    ProtectHostname = true;
    RestrictNamespaces = true;
    RestrictRealtime = true;
    RestrictSUIDSGID = true;
    RemoveIPC = true;
    LockPersonality = true;
    RestrictAddressFamilies = [ "AF_UNIX" "AF_INET" "AF_INET6" ];
    SystemCallArchitectures = "native";
    SystemCallFilter = [ "@system-service" "~@privileged" "~@resources" ];
    # V8's JIT needs writable+executable memory, so MemoryDenyWriteExecute stays off.
    # Return EPERM instead of killing the process for a filtered call (libuv/V8 probe some
    # calls, e.g. io_uring and setrlimit, and fall back).
    SystemCallErrorNumber = "EPERM";
    DevicePolicy = "closed";
    # IPAddressDeny/IPAddressAllow are not set: Discord's API and gateway are behind
    # Cloudflare anycast ranges that change, and the bot calls several third-party APIs.
    # Stage 2 (plans/modernization.md) moves Discord traffic to a separate edge service.
  };
in
{
  imports = [
    (lib.mkRenamedOptionModule [ "services" "interpunct" "shards" ] [ "services" "interpunct" "totalShards" ])
  ];

  options.services.interpunct = {
    enable = mkEnableOption "the inter·punct Discord bot";

    package = mkOption {
      type = types.package;
      description = "The bot package (the flake's packages.<system>.interpunct).";
    };

    owners = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "Discord user ids of the bot owners (owner-only commands).";
    };

    testingUsers = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "Bot user ids whose messages are handled like a human's (testing only).";
    };

    errorReporting = mkOption {
      type = types.nullOr (types.submodule {
        options = {
          server = mkOption { type = types.str; description = "Guild id."; };
          channel = mkOption { type = types.str; description = "Channel id for error reports."; };
        };
      });
      default = null;
      description = "Where the bot posts internal errors.";
    };

    slashCommandServer = mkOption {
      type = types.nullOr types.str;
      default = null;
      description = "Guild id for development slash commands.";
    };

    tokenFile = mkOption {
      type = types.str;
      example = "/run/agenix/discord-token";
      description = ''
        File containing the Discord bot token, outside the Nix store (e.g. an agenix secret).
        Loaded as the systemd credential `token`.
      '';
    };

    listingTokenFiles = mkOption {
      type = types.attrsOf types.str;
      default = { };
      example = { "top.gg" = "/run/agenix/topgg-token"; "discord.bots.gg" = "/run/agenix/dbgg-token"; };
      description = ''
        Bot-listing API tokens by site (`top.gg`, `discord.bots.gg`). Loaded as credentials
        `listing-<site>` and read only when the bot posts its server count.
      '';
    };

    totalShards = mkOption {
      type = types.ints.positive;
      default = 10;
      description = ''
        Total shard count, one process each (sets INTERPUNCT_TOTAL_SHARDS). Fixed at 10 for
        now: Discord's recommended count (~20) wouldn't fit in 8 GB with one process per shard.
      '';
    };

    nodeEnv = mkOption {
      type = types.str;
      default = "production";
      description = "NODE_ENV. Non-production bots show as idle and only sync slash commands to slashCommandServer.";
    };

    nodePermission = mkOption {
      type = types.bool;
      default = true;
      description = "Run Node with --permission (fs access limited to the app, its config, credentials and state dir).";
    };

    maxOldSpaceSize = mkOption {
      type = types.nullOr types.ints.positive;
      default = null;
      example = 512;
      description = "V8 heap limit per process in MiB (--max-old-space-size).";
    };

    memoryMax = mkOption {
      type = types.nullOr types.str;
      default = null;
      example = "6G";
      description = "systemd MemoryMax for the whole service (all shards).";
    };

    extraNodeFlags = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "Extra node flags for all bot processes.";
    };

    environment = mkOption {
      type = types.attrsOf types.str;
      default = { };
      description = "Extra environment variables (non-secret; e.g. DISCORD_API_URL for tests).";
    };

    database = {
      createLocally = mkOption {
        type = types.bool;
        default = true;
        description = "Run Postgres on this host with a database and role for the bot (peer auth).";
      };
      name = mkOption {
        type = types.str;
        default = "interpunct";
        description = "Database name. With createLocally the role is `interpunct` (the service's user).";
      };
      socketDir = mkOption {
        type = types.str;
        default = "/run/postgresql";
        description = "Postgres unix socket directory.";
      };
    };

    heartbeat = {
      enable = mkEnableOption "the external uptime ping (healthchecks.io-style)";
      urlFile = mkOption {
        type = types.str;
        example = "/run/agenix/healthchecks-url";
        description = ''
          File containing the ping URL (e.g. https://hc-ping.com/<uuid>). Every minute the
          URL is requested if every shard reported a ready gateway in the last `maxAge`
          seconds, and `<url>/fail` otherwise. Set the monitor's period to 1 minute and
          its grace time to a few minutes.
        '';
      };
      maxAge = mkOption {
        type = types.ints.positive;
        default = 120;
        description = "Seconds after which a shard's heartbeat counts as stale.";
      };
    };

    backup = {
      enable = mkEnableOption "nightly pg_dump backups to S3-compatible storage (restic)";
      repository = mkOption {
        type = types.str;
        example = "s3:https://hel1.your-objectstorage.com/interpunct-backups/db";
        description = "restic repository on any S3-compatible storage (Hetzner or Vultr Object Storage, …).";
      };
      passwordFile = mkOption {
        type = types.str;
        description = "File with the restic repository password, readable by user postgres (keep a copy off the server!).";
      };
      environmentFile = mkOption {
        type = types.str;
        description = "File with AWS_ACCESS_KEY_ID=… and AWS_SECRET_ACCESS_KEY=… for the bucket.";
      };
      excludeTableData = mkOption {
        type = types.listOf types.str;
        default = [ "errors" ];
        description = "Tables whose rows aren't backed up (schema only).";
      };
      timerConfig = mkOption {
        type = types.attrsOf types.anything;
        default = { OnCalendar = "03:17"; RandomizedDelaySec = "30m"; Persistent = true; };
        description = "When to back up.";
      };
      pruneOpts = mkOption {
        type = types.listOf types.str;
        default = [ "--keep-daily 60" ]; # owner decision: daily backups kept 60 days
        description = "restic forget options (retention).";
      };
    };
  };

  config = mkIf cfg.enable (lib.mkMerge [
    {
      systemd.services.interpunct = {
        description = "inter·punct Discord bot";
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ] ++ optional cfg.database.createLocally "postgresql.target";
        requires = optional cfg.database.createLocally "postgresql.target";
        startLimitIntervalSec = 0; # keep retrying (Discord or DB outages)

        environment = {
          NODE_ENV = cfg.nodeEnv;
          INTERPUNCT_CONFIG_FILE = "${settingsFile}";
          INTERPUNCT_STATE_DIR = stateDir;
          INTERPUNCT_PG_SOCKET_DIR = cfg.database.socketDir;
          INTERPUNCT_PG_DATABASE = cfg.database.name;
          INTERPUNCT_TOTAL_SHARDS = toString cfg.totalShards;
          INTERPUNCT_HEARTBEAT = "1";
        } // cfg.environment;

        serviceConfig = hardening // {
          Type = "exec";
          LoadCredential = credentials;
          ExecStartPre = "${node} ${lib.escapeShellArgs nodeFlags} ${app}/built/src/migrate.js";
          ExecStart = "${node} ${lib.escapeShellArgs (nodeFlags ++ managerFlags)} ${app}/built/src/shardmanager.js";
          Restart = "always";
          RestartSec = 10;
          TimeoutStartSec = "5min"; # migrations
          TimeoutStopSec = 30;
          # the manager and the shards; a crashed shard is respawned by the manager
          KillMode = "control-group";
        } // lib.optionalAttrs (cfg.memoryMax != null) { MemoryMax = cfg.memoryMax; };
      };
    }

    (mkIf cfg.database.createLocally {
      services.postgresql = {
        enable = true;
        ensureDatabases = [ cfg.database.name ];
        ensureUsers = [{
          name = "interpunct";
          ensureDBOwnership = cfg.database.name == "interpunct";
        }];
        # unix socket only; NixOS's default pg_hba.conf has `local all all peer`
        # (the OS user must match the role, no passwords)
        enableTCPIP = false;
      };
      assertions = [{
        assertion = cfg.database.name == "interpunct";
        message = "services.interpunct.database.name must be `interpunct` with createLocally (ensureDBOwnership needs the role's name).";
      }];
    })

    (mkIf cfg.heartbeat.enable {
      systemd.services.interpunct-heartbeat = {
        description = "inter·punct uptime ping";
        after = [ "interpunct.service" ];
        path = [ pkgs.curl pkgs.coreutils ];
        script = ''
          url=$(cat "$CREDENTIALS_DIRECTORY/url")
          now=$(date +%s)
          bad=""
          for i in $(seq 0 ${toString (cfg.totalShards - 1)}); do
            f=${stateDir}/heartbeat/shard-$i
            if [ ! -f "$f" ]; then bad="$bad shard $i: no heartbeat;"; continue; fi
            age=$(( now - $(stat -c %Y "$f") ))
            if [ "$age" -gt ${toString cfg.heartbeat.maxAge} ]; then bad="$bad shard $i: ''${age}s old;"; fi
          done
          if [ -z "$bad" ]; then
            curl -fsS -m 10 --retry 3 -o /dev/null "$url"
          else
            echo "unhealthy: $bad"
            curl -fsS -m 10 --retry 3 -o /dev/null --data-raw "$bad" "$url/fail"
          fi
        '';
        serviceConfig = {
          Type = "oneshot";
          # same dynamic user and state directory as the bot, read-only use
          DynamicUser = true;
          User = "interpunct";
          Group = "interpunct";
          StateDirectory = "interpunct";
          LoadCredential = [ "url:${cfg.heartbeat.urlFile}" ];
          NoNewPrivileges = true;
          CapabilityBoundingSet = "";
          ProtectSystem = "strict";
          ProtectHome = true;
          PrivateTmp = true;
          PrivateDevices = true;
          RestrictAddressFamilies = [ "AF_UNIX" "AF_INET" "AF_INET6" ];
          SystemCallFilter = [ "@system-service" "~@privileged" ];
        };
      };
      systemd.timers.interpunct-heartbeat = {
        wantedBy = [ "timers.target" ];
        timerConfig = { OnBootSec = "3min"; OnUnitActiveSec = "1min"; AccuracySec = "10s"; };
      };
    })

    (mkIf cfg.backup.enable {
      services.restic.backups.interpunct-db = {
        user = "postgres";
        initialize = true;
        inherit (cfg.backup) repository passwordFile environmentFile timerConfig pruneOpts;
        command = [
          "${config.services.postgresql.package}/bin/pg_dump"
          "--format=custom"
          "--host=${cfg.database.socketDir}"
        ] ++ map (t: "--exclude-table-data=${t}") cfg.backup.excludeTableData
          ++ [ cfg.database.name ];
        extraBackupArgs = [ "--stdin-filename=${cfg.database.name}.dump" "--tag=pg_dump" ];
        # `restic-interpunct-db snapshots` etc. for root
        createWrapper = true;
      };
      systemd.services.restic-backups-interpunct-db = {
        after = [ "postgresql.target" ];
        requires = [ "postgresql.target" ];
      };
    })
  ]);
}
