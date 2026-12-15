# NixOS module for the inter·punct bot: services.interpunct.
#
# What it sets up:
#   - interpunct-edge.service: the only process with the bot token (src/edge). It runs the
#     gateway shards (count from Discord's GET /gateway/bot, or edge.totalShards) and a REST
#     proxy with a policy (allowed routes, mentions off unless asked, rate caps). Socket-
#     activated: systemd owns /run/interpunct-edge/{rest,gateway}.sock (root:
#     interpunct-edge-clients, 0660), so only members of that static group can connect.
#   - interpunct.service: migrations (ExecStartPre), then the launcher (src/launcher.ts), which
#     starts edge.botProcesses bot processes, each with its share of the shards. DynamicUser
#     interpunct, in group interpunct-edge-clients, no token; state in /var/lib/interpunct,
#     hardened (commonHardening and botHardening below). It can't read the token file or the
#     edge's /proc (another user, ProtectProc=invisible).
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
#   token           interpunct-edge.service, LoadCredential (required: the edge fails without
#                   it). Readable only by that unit, never in the environment or the Nix store.
#   listing/<site>  interpunct.service, a directory credential (only the files that exist)
#   heartbeat-url   interpunct-heartbeat.service (ConditionPathExists: skipped without it)
#   restic-password backup (ConditionPathExists: skipped without it), plus the storage
#   + credentials   credentials (backup.* options)
#
# Token isolation (plans/security.md): the processes that parse user input (the bot)
# never have the token; getting it takes a second exploit, into the edge's user.
{
  config,
  lib,
  pkgs,
  ...
}:

let
  inherit (lib)
    mkOption
    mkEnableOption
    mkIf
    types
    optional
    optionals
    ;
  cfg = config.services.interpunct;

  app = "${cfg.package}/lib/interpunct";
  node = "${cfg.package.nodejs}/bin/node";
  inherit (cfg) stateDir;

  settingsFile = pkgs.writeText "interpunct-settings.json" (
    builtins.toJSON ({
      owners = cfg.owners;
      testing.users = cfg.testing.users;
      reconcileRemovedGuilds = cfg.reconcileRemovedGuilds;
      syncSlashCommands = cfg.syncSlashCommands;
    })
  );

  # Node's hardening flags per process (nix/node-flags.json, shared with the scripts)
  hardening = import ./node-flags.nix;
  # what node-flags.json's permission placeholders stand for here
  permissionPaths = {
    app = [ app ];
    settings = [ settingsFile ];
    credentials = [ "%d" ]; # $CREDENTIALS_DIRECTORY (systemd expands %d)
    # with DynamicUser, stateDir is a symlink to /var/lib/private/interpunct
    state = [
      stateDir
      "/var/lib/private/interpunct"
    ];
  };

  # Node flags for the bot's processes (launcher, bot processes, migrations).
  nodeFlags =
    hardening.bot
    ++ optional (cfg.maxOldSpaceSize != null) "--max-old-space-size=${toString cfg.maxOldSpaceSize}"
    ++ optionals cfg.nodePermission (hardening.permissionFlags "bot" permissionPaths)
    ++ cfg.extraNodeFlags;
  # --allow-child-process: the launcher forks the bot processes (src/launcher.ts doesn't pass
  # it on to them). No eval()/new Function() for any of them (Postgres; better-sqlite3 would
  # need it).
  launcherFlags =
    optionals cfg.nodePermission (hardening.permissionFlags "launcher" { }) ++ hardening.launcher;

  # listing/<site> files become credentials `listing_<site>` (systemd loads every file in
  # the directory, so missing ones are simply absent)
  credentials = [ "listing:${cfg.listingTokensDir}" ];
  edgeSocketDir = cfg.edge.socketDir;
  # the edge's node flags: no fs access beyond the app and its credentials
  edgeNodeFlags =
    hardening.edge ++ optionals cfg.nodePermission (hardening.permissionFlags "edge" permissionPaths);
  # interpunct-edge-<name>.socket listens on ${edgeSocketDir}/<name>.sock; the edge finds
  # each by its FileDescriptorName
  edgeSocketNames = [
    "rest"
    "gateway"
  ];
  edgeSockets = map (name: "interpunct-edge-${name}.socket") edgeSocketNames;

  # `interpunct-shards-fresh SINCE`: exits 0 if every shard's heartbeat file was written at or
  # after SINCE (epoch seconds), and otherwise prints the shards that weren't and exits 1.
  # The bot touches heartbeat/shard-<id> for each shard whose gateway is ready and writes
  # heartbeat/shard-count (src/bot/app.ts, startHeartbeat); no count means no shard was ever
  # ready. The uptime ping and the deploy's health check (nix/deploy.nix) both use it.
  shardsFresh = pkgs.writeShellApplication {
    name = "interpunct-shards-fresh";
    runtimeInputs = [ pkgs.coreutils ];
    text = ''
      since=''${1:?usage: interpunct-shards-fresh SINCE}
      dir=${stateDir}/heartbeat
      shards=$(cat "$dir/shard-count" 2>/dev/null || true)
      if ! [[ $shards =~ ^[0-9]+$ ]]; then
        echo "no shard count (no shard was ready yet)"
        exit 1
      fi
      now=$(date +%s)
      stale=""
      for ((i = 0; i < shards; i++)); do
        f=$dir/shard-$i
        if [ ! -f "$f" ]; then
          stale="$stale shard $i: no heartbeat;"
        elif [ "$(stat -c %Y "$f")" -lt "$since" ]; then
          stale="$stale shard $i: $((now - $(stat -c %Y "$f")))s old;"
        fi
      done
      if [ -n "$stale" ]; then
        echo "$stale"
        exit 1
      fi
    '';
  };

  backupSecrets = [
    cfg.backup.passwordFile
  ]
  ++ optional (cfg.backup.environmentFile != null) cfg.backup.environmentFile
  ++ optional (cfg.backup.rcloneConfigFile != null) cfg.backup.rcloneConfigFile;
  secretPaths = [
    cfg.tokenFile
    cfg.listingTokensDir
    cfg.heartbeat.urlFile
  ]
  ++ backupSecrets;

  # interpunct.service: its dynamic user and state directory on top of commonHardening
  botHardening = commonHardening // {
    DynamicUser = true;
    User = "interpunct";
    Group = "interpunct";
    StateDirectory = "interpunct";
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
    RestrictAddressFamilies = [
      "AF_UNIX"
      "AF_INET"
      "AF_INET6"
    ];
    SystemCallArchitectures = "native";
    SystemCallFilter = [
      "@system-service"
      "~@privileged"
      "~@resources"
    ];
    # V8's JIT needs writable+executable memory, so MemoryDenyWriteExecute stays off.
    # Return EPERM instead of killing the process for a filtered call (libuv/V8 probe some
    # calls, e.g. io_uring and setrlimit, and fall back).
    SystemCallErrorNumber = "EPERM";
    DevicePolicy = "closed";
    # IPAddressDeny/IPAddressAllow are not set: Discord's API and gateway are behind
    # Cloudflare anycast ranges that change, and the bot calls several third-party APIs.
    # The bot has no token to use on Discord anyway; only the edge does.
  };
in
{
  imports = [
    (lib.mkRenamedOptionModule
      [ "services" "interpunct" "testingUsers" ]
      [ "services" "interpunct" "testing" "users" ]
    )
  ];

  options.services.interpunct = {
    enable = mkEnableOption "the inter·punct Discord bot";

    package = mkOption {
      type = types.package;
      description = "The bot package (the flake's packages.<system>.interpunct).";
    };

    stateDir = mkOption {
      type = types.str;
      default = "/var/lib/interpunct";
      readOnly = true;
      description = "Where the bot writes (its systemd StateDirectory): heartbeat/, .restarting.";
    };

    shardsFreshCommand = mkOption {
      type = types.str;
      default = lib.getExe shardsFresh;
      defaultText = lib.literalMD "`interpunct-shards-fresh`, built by this module";
      readOnly = true;
      internal = true;
      description = ''
        `shardsFreshCommand SINCE` exits 0 if every shard's gateway was ready at or after SINCE
        (epoch seconds), and otherwise prints the shards that weren't and exits 1. The deploy's
        health check (nix/deploy.nix) runs it.
      '';
    };

    owners = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "Discord user ids of the bot owners (owner-only commands).";
    };

    testing.users = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "Bot user ids whose messages are handled like a human's (testing only).";
    };

    reconcileRemovedGuilds = mkOption {
      type = types.enum [
        "on"
        "dry-run"
        "off"
      ];
      default = "on";
      description = ''
        At startup, schedule the data deletion of servers the bot was removed from while it was
        down (src/db/guild-deletion.ts): "on", "dry-run" (only log what it would schedule) or "off".
      '';
    };

    syncSlashCommands = mkOption {
      type = types.bool;
      default = false;
      description = "Development bots (nodeEnv not production) register slash commands, globally, only when this is on. Production bots always do.";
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

    # The edge (interpunct-edge.service, src/edge) and the bot processes behind it.
    edge = {
      botProcesses = mkOption {
        type = types.ints.positive;
        default = 2;
        description = ''
          Bot processes behind the edge; each gets the shards with id % botProcesses == its
          index and serves its metrics on metricsPort + its index. Each holds the caches of its
          guilds, so maxOldSpaceSize has to fit 1/botProcesses of them.
        '';
      };
      totalShards = mkOption {
        type = types.nullOr types.ints.positive;
        default = null;
        description = "Shard count for the edge; null: Discord's recommendation (GET /gateway/bot) at the edge's start.";
      };
      socketDir = mkOption {
        type = types.str;
        default = "/run/interpunct-edge";
        readOnly = true;
        description = "Where systemd listens for the bot processes on the edge's sockets (<name>.sock).";
      };
      memoryMax = mkOption {
        type = types.nullOr types.str;
        default = "1G";
        description = "systemd MemoryMax for the edge. null = no limit.";
      };
      metricsPort = mkOption {
        type = types.nullOr types.port;
        default = null;
        example = 9399;
        description = "The edge serves Prometheus metrics on 127.0.0.1:metricsPort (src/edge/edge-metrics.ts). null = off. interpunct.monitoring sets it.";
      };
      mentionCap = mkOption {
        type = types.ints.positive;
        default = 60;
        description = "Messages per channel per hour that may ping @everyone/@here or roles; past it the edge sends them without the ping.";
      };
    };

    nodeEnv = mkOption {
      type = types.str;
      default = "production";
      description = "NODE_ENV. Non-production bots show as idle and sync slash commands (globally) only with syncSlashCommands.";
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
      description = "systemd MemoryMax for the whole service (the launcher and every bot process).";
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
        Prometheus metrics (src/observability/bot-metrics.ts): bot process N serves /metrics on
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
        default = {
          OnCalendar = "03:17";
          RandomizedDelaySec = "30m";
          Persistent = true;
        };
        description = "When to back up.";
      };
      pruneOpts = mkOption {
        type = types.listOf types.str;
        # owner decision: daily backups kept 60 days. Grouped by path and tag, not host, so
        # snapshots taken under an earlier hostname (e.g. after a host rename)
        # are pruned with the rest instead of being kept forever as their own group.
        default = [
          "--keep-daily 60"
          "--group-by paths,tags"
        ];
        description = "restic forget options (retention).";
      };
    };
  };

  config = mkIf cfg.enable (
    lib.mkMerge [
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
          description = "inter·punct Discord bot (behind interpunct-edge, without the token)";
          wantedBy = [ "multi-user.target" ];
          wants = [ "network-online.target" ];
          after = [
            "network-online.target"
          ]
          ++ optional cfg.database.createLocally "postgresql.target"
          ++ edgeSockets;
          requires = optional cfg.database.createLocally "postgresql.target" ++ edgeSockets;
          startLimitIntervalSec = 0; # keep retrying (Discord or DB outages)

          environment = {
            NODE_ENV = cfg.nodeEnv;
            INTERPUNCT_CONFIG_FILE = "${settingsFile}";
            INTERPUNCT_STATE_DIR = stateDir;
            INTERPUNCT_PG_SOCKET_DIR = cfg.database.socketDir;
            INTERPUNCT_PG_DATABASE = cfg.database.name;
            INTERPUNCT_HEARTBEAT = "1";
            INTERPUNCT_EDGE_SOCKET_DIR = edgeSocketDir;
            INTERPUNCT_BOT_PROCESSES = toString cfg.edge.botProcesses;
          }
          // lib.optionalAttrs (cfg.metricsPort != null) {
            INTERPUNCT_METRICS_PORT = toString cfg.metricsPort;
          }
          // cfg.environment;

          serviceConfig =
            botHardening
            // {
              Type = "exec";
              LoadCredential = credentials;
              ExecStartPre = "${node} ${lib.escapeShellArgs nodeFlags} ${app}/built/src/migrate.js";
              ExecStart = "${node} ${
                lib.escapeShellArgs (nodeFlags ++ launcherFlags)
              } ${app}/built/src/launcher.js";
              Restart = "always";
              RestartSec = 10;
              TimeoutStartSec = "5min"; # migrations
              TimeoutStopSec = 30;
              # the launcher and the bot processes; a crashed bot process is restarted by the launcher
              KillMode = "control-group";
              # may connect to the edge's sockets
              SupplementaryGroups = [ "interpunct-edge-clients" ];
            }
            // lib.optionalAttrs (cfg.memoryMax != null) { MemoryMax = cfg.memoryMax; };
        };
      }

      {
        users.groups.interpunct-edge-clients = { };

        systemd.sockets = lib.listToAttrs (
          map (
            name:
            lib.nameValuePair "interpunct-edge-${name}" {
              description = "inter·punct edge socket (${name})";
              wantedBy = [ "sockets.target" ];
              listenStreams = [ "${edgeSocketDir}/${name}.sock" ];
              socketConfig = {
                Service = "interpunct-edge.service";
                FileDescriptorName = name;
                SocketUser = "root";
                SocketGroup = "interpunct-edge-clients";
                SocketMode = "0660";
                DirectoryMode = "0755";
              };
            }
          ) edgeSocketNames
        );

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
          }
          // lib.optionalAttrs (cfg.edge.metricsPort != null) {
            INTERPUNCT_EDGE_METRICS_PORT = toString cfg.edge.metricsPort;
          }
          // lib.optionalAttrs (cfg.edge.totalShards != null) {
            INTERPUNCT_TOTAL_SHARDS = toString cfg.edge.totalShards;
          }
          // lib.optionalAttrs (cfg.environment ? DISCORD_API_URL) {
            inherit (cfg.environment) DISCORD_API_URL;
          };
          serviceConfig =
            commonHardening
            // {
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
            }
            // lib.optionalAttrs (cfg.edge.memoryMax != null) { MemoryMax = cfg.edge.memoryMax; };
        };
      }

      (mkIf cfg.database.createLocally {
        services.postgresql = {
          enable = true;
          ensureDatabases = [ cfg.database.name ];
          ensureUsers = [
            {
              name = "interpunct";
              ensureDBOwnership = cfg.database.name == "interpunct";
            }
          ];
          # unix socket only; NixOS's default pg_hba.conf has `local all all peer`
          # (the OS user must match the role, no passwords)
          enableTCPIP = false;
        };
        assertions = [
          {
            assertion = cfg.database.name == "interpunct";
            message = "services.interpunct.database.name must be `interpunct` with createLocally (ensureDBOwnership needs the role's name).";
          }
        ];
      })

      (mkIf cfg.heartbeat.enable {
        systemd.services.interpunct-heartbeat = {
          description = "inter·punct uptime ping";
          after = [ "interpunct.service" ];
          # no URL configured: skip (the unit shows as "condition failed", not as an error)
          unitConfig.ConditionPathExists = cfg.heartbeat.urlFile;
          path = [
            pkgs.curl
            pkgs.coreutils
          ];
          script = ''
            url=$(cat "$CREDENTIALS_DIRECTORY/url")
            if stale=$(${lib.getExe shardsFresh} $(( $(date +%s) - ${toString cfg.heartbeat.maxAge} ))); then
              curl -fsS -m 10 --retry 3 -o /dev/null "$url"
            else
              echo "unhealthy: $stale"
              curl -fsS -m 10 --retry 3 -o /dev/null --data-raw "$stale" "$url/fail"
            fi
          '';
          # the bot's user, state directory and hardening (it only reads the state)
          serviceConfig = botHardening // {
            Type = "oneshot";
            LoadCredential = [ "url:${cfg.heartbeat.urlFile}" ];
          };
        };
        systemd.timers.interpunct-heartbeat = {
          wantedBy = [ "timers.target" ];
          timerConfig = {
            OnBootSec = "3min";
            OnUnitActiveSec = "1min";
            AccuracySec = "10s";
          };
        };
      })

      (mkIf cfg.backup.enable {
        services.restic.backups.interpunct-db = {
          # root, because the secrets are root-only; pg_dump itself runs as postgres
          user = "root";
          initialize = true;
          inherit (cfg.backup)
            repository
            passwordFile
            environmentFile
            rcloneConfigFile
            timerConfig
            pruneOpts
            ;
          command = [
            "${pkgs.util-linux}/bin/runuser"
            "-u"
            "postgres"
            "--"
            "${config.services.postgresql.package}/bin/pg_dump"
            "--format=custom"
            "--host=${cfg.database.socketDir}"
          ]
          ++ map (t: "--exclude-table-data=${t}") cfg.backup.excludeTableData
          ++ [ cfg.database.name ];
          extraBackupArgs = [
            "--stdin-filename=${cfg.database.name}.dump"
            "--tag=pg_dump"
          ];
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
    ]
  );
}
