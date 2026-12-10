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
#   - restic-backups-interpunct-db (backup.enable): nightly pg_dump with restic to bunny.net
#     Storage (S3 API) or any S3-compatible storage; rclone as a fallback.
#
# Secrets are plain root-only files on the server's disk (secretsDir, default
# /var/lib/interpunct-secrets: dir 0700, files 0400 root), created by the owner over SSH.
# They are never in the repository or the Nix store (options are strings, and an assertion
# rejects /nix/store paths). systemd hands each unit only the ones it needs:
#   token           interpunct.service, LoadCredential (required: the unit fails without it)
#   listing/<site>  interpunct.service, a directory credential (only the files that exist)
#   heartbeat-url   interpunct-heartbeat.service (ConditionPathExists: skipped without it)
#   restic-password backup (ConditionPathExists: skipped without it), plus the storage
#   + credentials   credentials (backup.* options)
#
# Token handling (plans/modernization.md, "Token isolation", stage 1):
#   - the token is loaded with LoadCredential: readable only by this unit, never in the
#     environment, never in the Nix store. Each shard reads it itself at login (src/config.ts);
#     the ShardingManager doesn't get the token, so it isn't in any process's environment.
#   - discord.js keeps the token in memory in every shard; that is accepted for stage 1.
#
# Stage 2 (edge.enable, Phase 6): the token goes to interpunct-edge.service only.
#   - interpunct-edge.service (DynamicUser interpunct-edge, credential `token`): runs the
#     gateway shards and a REST proxy with a policy (src/edge). Socket-activated: systemd
#     owns /run/interpunct-edge/{rest,gateway}.sock (root:interpunct-edge-clients, 0660), so only
#     members of the static group interpunct-edge-clients can connect.
#   - interpunct.service (DynamicUser interpunct, in group interpunct-edge-clients, no token): starts
#     edge.botProcesses bot processes, each with its share of the shards. It can't read the
#     token file or the edge's /proc (another user, ProtectProc=invisible).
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

  # listing/<site> files become credentials `listing_<site>` (systemd loads every file in
  # the directory, so missing ones are simply absent)
  credentials = optional (!cfg.edge.enable) "token:${cfg.tokenFile}" ++ [ "listing:${cfg.listingTokensDir}" ];
  edgeSocketDir = "/run/interpunct-edge";
  # the edge's node flags: no fs access beyond the app and its credentials
  edgeNodeFlags = [
    "--disable-proto=delete"
    "--disallow-code-generation-from-strings"
    "--enable-source-maps"
  ] ++ optionals cfg.nodePermission [
    "--permission"
    "--allow-fs-read=${app}"
    "--allow-fs-read=%d"
  ];
  # processes that serve metrics (port metricsPort + N): one per shard without the edge,
  # one per bot process with it
  edgeSockets = [ "interpunct-edge-rest.socket" "interpunct-edge-gateway.socket" ];
  metricsProcesses = if cfg.edge.enable then cfg.edge.botProcesses else cfg.totalShards;

  backupSecrets = [ cfg.backup.passwordFile ]
    ++ optional (cfg.backup.environmentFile != null) cfg.backup.environmentFile
    ++ optional (cfg.backup.rcloneConfigFile != null) cfg.backup.rcloneConfigFile;
  secretPaths = [ cfg.tokenFile cfg.listingTokensDir cfg.heartbeat.urlFile ] ++ backupSecrets;

  hardening = commonHardening // {
    DynamicUser = true;
    User = "interpunct";
    Group = "interpunct";
    StateDirectory = [ "interpunct" "interpunct/logs" ];
    StateDirectoryMode = "0700";
    WorkingDirectory = stateDir;
  };
  # Hardening shared by the bot and the edge.
  commonHardening = {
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

    secretsDir = mkOption {
      type = types.str;
      default = "/var/lib/interpunct-secrets";
      description = ''
        Directory with the secrets as plain files (created 0700 root by this module; put the
        files in with mode 0400 root). The other secret paths default to files in it.
      '';
    };

    tokenFile = mkOption {
      type = types.str;
      default = "${cfg.secretsDir}/token";
      defaultText = lib.literalExpression ''"''${secretsDir}/token"'';
      description = ''
        File with the Discord bot token (only the token). Required. Loaded as the systemd
        credential `token`. A string, so it's never copied into the Nix store.
      '';
    };

    listingTokensDir = mkOption {
      type = types.str;
      default = "${cfg.secretsDir}/listing";
      defaultText = lib.literalExpression ''"''${secretsDir}/listing"'';
      description = ''
        Directory with optional bot-listing API tokens, one file per site: `top.gg`,
        `discord.bots.gg`. Each existing file is loaded as credential `listing_<site>` and
        read only when the bot posts its server count; a missing file turns that site off.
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

    edge = {
      enable = mkOption {
        type = types.bool;
        default = false;
        description = ''
          Token isolation stage 2 (plans/modernization.md, Phase 6): run interpunct-edge.service,
          which alone holds the token, runs the gateway shards and proxies REST calls through a
          policy; the bot service gets no token. Off: the discord.js ShardingManager with the
          token in every shard (stage 1).
        '';
      };
      botProcesses = mkOption {
        type = types.ints.positive;
        default = 2;
        description = "Bot processes behind the edge; each gets the shards with id % botProcesses == its index.";
      };
      totalShards = mkOption {
        type = types.nullOr types.ints.positive;
        default = null;
        description = "Shard count for the edge; null: Discord's recommendation (GET /gateway/bot) at the edge's start.";
      };
      metricsPort = mkOption {
        type = types.nullOr types.port;
        default = null;
        example = 9399;
        description = "The edge serves Prometheus metrics on 127.0.0.1:metricsPort (src/edge/metrics.ts). null = off. interpunct.monitoring sets it.";
      };
      mentionCap = mkOption {
        type = types.ints.positive;
        default = 60;
        description = "Messages per channel per hour that may ping @everyone/@here or roles; past it the edge sends them without the ping.";
      };
    };

    metricsProcesses = mkOption {
      type = types.int;
      readOnly = true;
      default = metricsProcesses;
      description = "Number of processes serving metrics on metricsPort + N (set by the module).";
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

    metricsPort = mkOption {
      type = types.nullOr types.port;
      default = null;
      example = 9400;
      description = ''
        Prometheus metrics (src/metrics.ts): shard N serves /metrics on
        127.0.0.1:(metricsPort + N). null = off. interpunct.monitoring sets it.
      '';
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
      enable = mkOption {
        type = types.bool;
        default = true;
        description = ''
          The external uptime ping (healthchecks.io-style). The timer runs, but the ping is
          skipped while `urlFile` doesn't exist.
        '';
      };
      urlFile = mkOption {
        type = types.str;
        default = "${cfg.secretsDir}/heartbeat-url";
        defaultText = lib.literalExpression ''"''${secretsDir}/heartbeat-url"'';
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
        example = "s3:https://se-s3.storage.bunnycdn.com/interpunct-backups/interpunct-db";
        description = ''
          restic repository. bunny.net Storage (S3 API, zone created with S3 enabled):
          `s3:https://<region>-s3.storage.bunnycdn.com/<zone name>/interpunct-db`, with
          `environmentFile` holding AWS_ACCESS_KEY_ID=<zone name> and
          AWS_SECRET_ACCESS_KEY=<zone password>. Any other S3-compatible storage works the
          same way. Fallback through rclone: `rclone:<remote>:<path>` with `rcloneConfigFile`.
        '';
      };
      rcloneConfigFile = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "/var/lib/interpunct-secrets/rclone.conf";
        description = "rclone config (contains credentials) for an `rclone:` repository; null for S3.";
      };
      passwordFile = mkOption {
        type = types.str;
        default = "${cfg.secretsDir}/restic-password";
        defaultText = lib.literalExpression ''"''${secretsDir}/restic-password"'';
        description = ''
          File with the restic repository password. Backups are skipped while it doesn't
          exist. Keep a copy off the server: without it the backups can't be read.
        '';
      };
      environmentFile = mkOption {
        type = types.nullOr types.str;
        default = "${cfg.secretsDir}/restic-s3-env";
        defaultText = lib.literalExpression ''"''${secretsDir}/restic-s3-env"'';
        description = "File with AWS_ACCESS_KEY_ID=… and AWS_SECRET_ACCESS_KEY=… lines for an S3 repository (bunny: zone name and zone password); null for rclone.";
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
        # owner decision: daily backups kept 60 days. Grouped by path and tag, not host, so
        # snapshots taken under an earlier hostname (e.g. after a host rename)
        # are pruned with the rest instead of being kept forever as their own group.
        default = [ "--keep-daily 60" "--group-by paths,tags" ];
        description = "restic forget options (retention).";
      };
    };
  };

  config = mkIf cfg.enable (lib.mkMerge [
    {
      assertions = map (p: {
        assertion = !(lib.hasPrefix builtins.storeDir p);
        message = "services.interpunct: secret path ${p} is in the Nix store (world-readable). Use a path on the server's disk, e.g. under ${cfg.secretsDir}.";
      }) secretPaths;

      systemd.tmpfiles.rules = [
        "d ${cfg.secretsDir} 0700 root root -"
        "d ${cfg.listingTokensDir} 0700 root root -"
      ];

      systemd.services.interpunct = {
        description = "inter·punct Discord bot";
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ] ++ optional cfg.database.createLocally "postgresql.target"
          ++ optionals cfg.edge.enable edgeSockets;
        requires = optional cfg.database.createLocally "postgresql.target"
          ++ optionals cfg.edge.enable edgeSockets;
        startLimitIntervalSec = 0; # keep retrying (Discord or DB outages)

        environment = {
          NODE_ENV = cfg.nodeEnv;
          INTERPUNCT_CONFIG_FILE = "${settingsFile}";
          INTERPUNCT_STATE_DIR = stateDir;
          INTERPUNCT_PG_SOCKET_DIR = cfg.database.socketDir;
          INTERPUNCT_PG_DATABASE = cfg.database.name;
          INTERPUNCT_HEARTBEAT = "1";
        } // (if cfg.edge.enable then {
          INTERPUNCT_EDGE_SOCKET_DIR = edgeSocketDir;
          INTERPUNCT_BOT_PROCESSES = toString cfg.edge.botProcesses;
        } else {
          INTERPUNCT_TOTAL_SHARDS = toString cfg.totalShards;
        }) // lib.optionalAttrs (cfg.metricsPort != null) {
          INTERPUNCT_METRICS_PORT = toString cfg.metricsPort;
        } // cfg.environment;

        serviceConfig = hardening // {
          Type = "exec";
          LoadCredential = credentials;
          ExecStartPre = "${node} ${lib.escapeShellArgs nodeFlags} ${app}/built/src/migrate.js";
          ExecStart = "${node} ${lib.escapeShellArgs (nodeFlags ++ managerFlags ++ optional cfg.edge.enable "--disallow-code-generation-from-strings")} ${app}/built/src/shardmanager.js";
          Restart = "always";
          RestartSec = 10;
          TimeoutStartSec = "5min"; # migrations
          TimeoutStopSec = 30;
          # the manager and the shards; a crashed shard is respawned by the manager
          KillMode = "control-group";
        } // lib.optionalAttrs cfg.edge.enable {
          # may connect to the edge's sockets
          SupplementaryGroups = [ "interpunct-edge-clients" ];
        } // lib.optionalAttrs (cfg.memoryMax != null) { MemoryMax = cfg.memoryMax; };
      };
    }

    (mkIf cfg.edge.enable {
      users.groups.interpunct-edge-clients = { };

      systemd.sockets = lib.genAttrs [ "interpunct-edge-rest" "interpunct-edge-gateway" ] (name: {
        description = "inter·punct edge socket (${lib.removePrefix "interpunct-edge-" name})";
        wantedBy = [ "sockets.target" ];
        listenStreams = [ "${edgeSocketDir}/${lib.removePrefix "interpunct-edge-" name}.sock" ];
        socketConfig = {
          Service = "interpunct-edge.service";
          FileDescriptorName = lib.removePrefix "interpunct-edge-" name;
          SocketUser = "root";
          SocketGroup = "interpunct-edge-clients";
          SocketMode = "0660";
          DirectoryMode = "0755";
        };
      });

      systemd.services.interpunct-edge = {
        description = "inter·punct edge: the token, the gateway shards and the REST policy";
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ] ++ edgeSockets;
        requires = edgeSockets;
        startLimitIntervalSec = 0;
        environment = {
          NODE_ENV = cfg.nodeEnv;
          INTERPUNCT_EDGE_MENTION_CAP = toString cfg.edge.mentionCap;
        } // lib.optionalAttrs (cfg.edge.metricsPort != null) {
          INTERPUNCT_EDGE_METRICS_PORT = toString cfg.edge.metricsPort;
        } // lib.optionalAttrs (cfg.edge.totalShards != null) {
          INTERPUNCT_TOTAL_SHARDS = toString cfg.edge.totalShards;
        } // lib.optionalAttrs (cfg.environment ? DISCORD_API_URL) {
          inherit (cfg.environment) DISCORD_API_URL;
        };
        serviceConfig = commonHardening // {
          Type = "exec";
          DynamicUser = true;
          User = "interpunct-edge";
          Group = "interpunct-edge";
          WorkingDirectory = "/";
          LoadCredential = [ "token:${cfg.tokenFile}" ];
          ExecStart = "${node} ${lib.escapeShellArgs edgeNodeFlags} ${app}/built/src/edge/main.js";
          Restart = "always";
          RestartSec = 5;
          TimeoutStopSec = 15;
          MemoryMax = "1G";
        };
      };
    })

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
        # no URL configured: skip (the unit shows as "condition failed", not as an error)
        unitConfig.ConditionPathExists = cfg.heartbeat.urlFile;
        path = [ pkgs.curl pkgs.coreutils ];
        script = ''
          url=$(cat "$CREDENTIALS_DIRECTORY/url")
          now=$(date +%s)
          bad=""
          ${if cfg.edge.enable then ''
          # the bot writes the shard count it got from the edge
          n=$(cat ${stateDir}/heartbeat/shard-count 2>/dev/null || echo 1)
          '' else ''
          n=${toString cfg.totalShards}
          ''}
          for i in $(seq 0 $(( n - 1 ))); do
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
        # root, because the secrets are root-only; pg_dump itself runs as postgres
        user = "root";
        initialize = true;
        inherit (cfg.backup) repository passwordFile environmentFile rcloneConfigFile timerConfig pruneOpts;
        command = [
          "${pkgs.util-linux}/bin/runuser" "-u" "postgres" "--"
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
        # no password file yet: skip instead of failing
        unitConfig.ConditionPathExists = backupSecrets;
      };
    })
  ]);
}
