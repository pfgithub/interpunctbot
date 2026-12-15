# Monitoring for the inter·punct host: interpunct.monitoring.
#
#   bot processes ┐                    ┌─> Alertmanager ──> Discord webhook (optional secret)
#   edge          ├─> Prometheus ──────┼─> Grafana <── Caddy (https://DOMAIN/grafana/, key-gated)
#   node_exporter │   (30 s, 30 days)  │      ^
#   pg_exporter  ─┘         │ federate └──────┼── prometheus-longterm (interpunct:* aggregates,
#                           └──────────────────── every 5 min, 2 years: the growth charts)
#
# Long-term data: the bot exports what it reads from the database (src/observability/db-stats.ts) as gauges,
# recording rules (monitoring/recording.yml) aggregate them with the edge's guild and latency
# metrics into a few hundred `interpunct:*` series, and a second Prometheus keeps only those.
# Raising the main instance's retention instead would keep all ~10k series at 30 s for a
# year (several GB). Grafana still reads nothing but Prometheus.
#
# Textfile metrics (node_exporter, /var/lib/interpunct-metrics): the deployed commit
# (interpunct_build_info, from the deploy's current-rev), and the time of the last successful
# backup and heartbeat (written by those units after they succeed; 0 until the first).
#
# Everything listens on 127.0.0.1 only. The one public path is Caddy, which refuses every
# request to /grafana/ that doesn't carry the key, before it reaches Grafana:
#   - https://DOMAIN/grafana/?key=KEY sets a long-lived cookie (HttpOnly, Secure, SameSite=Lax,
#     Path=/grafana) and redirects to /grafana/; that request is not written to the access log.
#   - requests with the cookie go through to Grafana; everything else gets 404.
#   - the key is read from a root-only file (gateKeyFile, `INTERPUNCT_GRAFANA_KEY=<key>`,
#     at least 32 characters) through systemd's EnvironmentFile; without the file, or with a
#     shorter key, every request is refused. It is never in the repository or the Nix store.
# Behind it, anyone is an anonymous Grafana Viewer (read-only); Grafana's own login is only
# for editing (admin password generated on first start into the secrets directory), with
# sign-up and basic auth off.
#
# Secrets (root-only files in services.interpunct.secretsDir, /var/lib/interpunct-secrets):
#   grafana-gate.env         INTERPUNCT_GRAFANA_KEY=<key>   (owner creates; site closed without it)
#   alert-discord-webhook    a Discord webhook URL           (owner creates; Alertmanager is
#                                                             skipped without it)
#   grafana-admin-password   generated if missing (read it with `cat` as root)
#   grafana-secret-key       generated if missing
#
# Memory budget (8 GB host, 10 shards): Prometheus ~150–300 MB for the ~10k series here,
# Grafana ~100–150 MB, Alertmanager and the two exporters ~20–40 MB each: about 0.4–0.5 GB in
# all. MemoryMax caps below keep a misbehaving component from eating into the bot.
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
    ;
  cfg = config.interpunct.monitoring;
  bot = config.services.interpunct;
  secrets = bot.secretsDir;
  # InaccessiblePaths for every monitoring service: the bot's secrets, its state (a DynamicUser
  # StateDirectory, so /var/lib/interpunct links to /var/lib/private/interpunct) and the edge's
  # sockets; with `db`, the Postgres socket directory; with `private`, all of /var/lib/private
  # (every DynamicUser's state, so not for a service that is one).
  hideBot =
    {
      db ? true,
      private ? true,
    }:
    map (p: "-${p}") (
      [
        secrets
        bot.stateDir
        "/var/lib/private/${baseNameOf bot.stateDir}"
        bot.edge.socketDir
      ]
      ++ lib.optional db "/run/postgresql"
      ++ lib.optional private "/var/lib/private"
    );
  grafanaPort = 3000;
  prometheusPort = 9090;
  longtermPort = 9091;
  textfileDir = "/var/lib/interpunct-metrics";
  deployStateDir = lib.attrByPath [
    "interpunct"
    "deploy"
    "stateDir"
  ] "/var/lib/interpunct-deploy" config;
  # writes `interpunct_<name>_last_success_timestamp_seconds <now>` for the textfile collector
  # (atomically: node_exporter must never read half a file)
  writeTimestamp =
    name:
    pkgs.writeShellScript "interpunct-${name}-timestamp" ''
      f=${textfileDir}/${name}.prom
      printf 'interpunct_${name}_last_success_timestamp_seconds %s\n' "$(${pkgs.coreutils}/bin/date +%s)" > "$f.tmp"
      ${pkgs.coreutils}/bin/chmod 0644 "$f.tmp"
      ${pkgs.coreutils}/bin/mv "$f.tmp" "$f"
    '';
  longtermConfig =
    pkgs.runCommand "prometheus-longterm.yml"
      {
        nativeBuildInputs = [ pkgs.prometheus.cli ];
        config = builtins.toJSON {
          global = {
            scrape_interval = cfg.longterm.scrapeInterval;
            evaluation_interval = cfg.longterm.scrapeInterval;
          };
          scrape_configs = [
            {
              # only the aggregates of monitoring/recording.yml, labels as recorded
              job_name = "federate";
              honor_labels = true;
              metrics_path = "/federate";
              params."match[]" = [ "{__name__=~\"interpunct:.+\"}" ];
              static_configs = [ { targets = [ "127.0.0.1:${toString prometheusPort}" ]; } ];
            }
          ];
        };
        passAsFile = [ "config" ];
      }
      ''
        cp "$configPath" $out
        promtool check config --syntax-only $out
      '';
  alertmanagerPort = 9093;
  url = "https://${cfg.domain}${cfg.path}/";
  # one metrics target per bot process (src/observability/bot-metrics.ts, port metricsPort + process index)
  botProcesses = lib.genList (i: i) bot.edge.botProcesses;
  # nix/agent-access.nix serves the same site and already answers 404 for everything else
  sharedWithAgentAccess =
    config.interpunct ? agentAccess
    && config.interpunct.agentAccess.enable
    && config.interpunct.agentAccess.domain == cfg.domain;
in
{
  imports = [
    (lib.mkRenamedOptionModule
      [ "interpunct" "monitoring" "edgeMetricsPort" ]
      [ "interpunct" "monitoring" "edge" "metricsPort" ]
    )
  ];

  options.interpunct.monitoring = {
    enable = mkEnableOption "Prometheus, exporters, Alertmanager and Grafana (behind a key in Caddy)";

    domain = mkOption {
      type = types.str;
      example = "bot.interpunct.pfg.pw";
      description = ''
        Public DNS name Caddy serves Grafana on (at `path`). It may be the same name as
        interpunct.agentAccess.domain; the two share Caddy's site for it.
      '';
    };

    path = mkOption {
      type = types.strMatching "/[a-z0-9-]+";
      default = "/grafana";
      description = "URL path Grafana is served under.";
    };

    gateKeyFile = mkOption {
      type = types.str;
      default = "${secrets}/grafana-gate.env";
      defaultText = lib.literalExpression ''"''${services.interpunct.secretsDir}/grafana-gate.env"'';
      description = ''
        Root-only file with one line `INTERPUNCT_GRAFANA_KEY=<key>` (32+ characters, e.g.
        `openssl rand -hex 32`). Read by systemd for Caddy (EnvironmentFile); missing = Grafana
        is closed. Restart Caddy after changing it.
      '';
    };

    discordWebhookFile = mkOption {
      type = types.str;
      default = "${secrets}/alert-discord-webhook";
      defaultText = lib.literalExpression ''"''${services.interpunct.secretsDir}/alert-discord-webhook"'';
      description = ''
        Root-only file with a Discord webhook URL that receives the alerts. Alertmanager only
        runs while it exists (start it with `systemctl start alertmanager` after creating it).
      '';
    };

    metricsPort = mkOption {
      type = types.port;
      default = 9400;
      description = "Bot process N serves its metrics on 127.0.0.1:(metricsPort + N).";
    };

    edge.metricsPort = mkOption {
      type = types.port;
      default = 9399;
      description = "The edge (services.interpunct.edge) serves its metrics on 127.0.0.1:edge.metricsPort.";
    };

    scrapeInterval = mkOption {
      type = types.str;
      default = "30s";
      description = "Prometheus scrape and rule evaluation interval.";
    };

    retention = mkOption {
      type = types.str;
      default = "30d";
      description = "How long Prometheus keeps samples (also capped at 2 GB on disk).";
    };

    longterm = {
      retention = mkOption {
        type = types.str;
        default = "730d";
        description = ''
          How long the long-term Prometheus keeps the `interpunct:*` aggregates (also capped at
          1 GB on disk; a few hundred series every 5 minutes take well under that for two years).
        '';
      };
      scrapeInterval = mkOption {
        type = types.str;
        default = "5m";
        description = "How often the long-term Prometheus copies the aggregates from the main one.";
      };
    };
  };

  config = mkIf cfg.enable {
    assertions =
      map
        (p: {
          assertion = !(lib.hasPrefix builtins.storeDir p);
          message = "interpunct.monitoring: secret path ${p} is in the Nix store (world-readable).";
        })
        [
          cfg.gateKeyFile
          cfg.discordWebhookFile
        ]
      ++ [
        {
          assertion = !config.networking.nftables.enable;
          message = "interpunct.monitoring: Grafana's egress rule is written for the iptables firewall.";
        }
      ];

    services.interpunct.metricsPort = cfg.metricsPort;
    services.interpunct.edge.metricsPort = cfg.edge.metricsPort;

    # ---- Prometheus --------------------------------------------------------------------
    services.prometheus = {
      enable = true;
      listenAddress = "127.0.0.1";
      port = prometheusPort;
      retentionTime = cfg.retention;
      extraFlags = [
        "--storage.tsdb.retention.size=2GB"
        # Anyone holding the Grafana key can send arbitrary PromQL through Grafana: bound what one
        # query may cost. (The admin and lifecycle APIs are off: no --web.enable-admin-api or
        # --web.enable-lifecycle.)
        "--query.timeout=20s"
        "--query.max-samples=5000000"
        "--query.max-concurrency=4"
      ];
      globalConfig = {
        scrape_interval = cfg.scrapeInterval;
        evaluation_interval = cfg.scrapeInterval;
      };
      ruleFiles = [
        ./monitoring/alerts.yml
        ./monitoring/recording.yml
      ];
      alertmanagers = [
        { static_configs = [ { targets = [ "127.0.0.1:${toString alertmanagerPort}" ]; } ]; }
      ];
      scrapeConfigs = [
        {
          job_name = "interpunct";
          # one target per bot process (src/observability/bot-metrics.ts); each has several shards
          static_configs = map (i: {
            targets = [ "127.0.0.1:${toString (cfg.metricsPort + i)}" ];
            labels.process = toString i;
          }) botProcesses;
        }
        {
          # the edge (src/edge/edge-metrics.ts): refusals, per-shard status, reconnects, backpressure
          job_name = "interpunct-edge";
          static_configs = [ { targets = [ "127.0.0.1:${toString cfg.edge.metricsPort}" ]; } ];
        }
        {
          job_name = "node";
          static_configs = [
            { targets = [ "127.0.0.1:${toString config.services.prometheus.exporters.node.port}" ]; }
          ];
        }
        {
          job_name = "postgres";
          static_configs = [
            { targets = [ "127.0.0.1:${toString config.services.prometheus.exporters.postgres.port}" ]; }
          ];
        }
        {
          job_name = "prometheus";
          static_configs = [ { targets = [ "127.0.0.1:${toString prometheusPort}" ]; } ];
        }
        {
          job_name = "prometheus-longterm";
          static_configs = [ { targets = [ "127.0.0.1:${toString longtermPort}" ]; } ];
        }
      ];

      exporters.node = {
        enable = true;
        listenAddress = "127.0.0.1";
        enabledCollectors = [ "systemd" ];
        extraFlags = [
          # only the units the alerts care about (each unit is ~5 series per state)
          "--collector.systemd.unit-include=(interpunct|interpunct-edge|interpunct-heartbeat|interpunct-build-info|postgresql|restic-backups-interpunct-db|caddy|prometheus|prometheus-longterm|grafana|alertmanager|prometheus-node-exporter|prometheus-postgres-exporter)\\.service"
          "--collector.textfile.directory=${textfileDir}"
        ];
      };

      exporters.postgres = {
        enable = true;
        listenAddress = "127.0.0.1";
        # Its own role `postgres-exporter` (peer auth over the socket, no password) with only
        # pg_monitor (statistics views), read-only, see interpunct-pg-monitor-role below. It can't
        # read the bot's tables.
        runAsLocalSuperUser = false;
        dataSourceName = "user=postgres-exporter dbname=postgres host=/run/postgresql sslmode=disable";
      };

      alertmanager = {
        enable = true;
        listenAddress = "127.0.0.1";
        port = alertmanagerPort;
        # no HA cluster: don't open the gossip port (0.0.0.0:9094 by default)
        extraFlags = [ "--cluster.listen-address=" ];
        configuration = {
          route = {
            receiver = "discord";
            group_by = [ "alertname" ];
            group_wait = "1m";
            group_interval = "5m";
            repeat_interval = "6h";
          };
          receivers = [
            {
              name = "discord";
              discord_configs = [
                {
                  webhook_url_file = "/run/credentials/alertmanager.service/discord_webhook";
                  send_resolved = true;
                }
              ];
            }
          ];
          # a critical alert silences the warning about the same trouble: a shard whose
          # gateway is down isn't also reported for reconnecting, and a used-up identify
          # budget isn't also reported as low. Every other alert is sent.
          inhibit_rules = [
            {
              source_matchers = [ "alertname=ShardGatewayNotReady" ];
              target_matchers = [ "alertname=GatewayReconnectLoop" ];
              equal = [ "shard" ];
            }
            {
              source_matchers = [ "alertname=GatewaySessionBudgetExhausted" ];
              target_matchers = [ "alertname=GatewaySessionBudgetLow" ];
            }
          ];
        };
      };
    };

    systemd.services.alertmanager = {
      # no webhook configured: skip (the unit shows as "condition failed", not as an error);
      # the alerts still show in Grafana
      unitConfig.ConditionPathExists = cfg.discordWebhookFile;
      serviceConfig = {
        LoadCredential = [ "discord_webhook:${cfg.discordWebhookFile}" ];
        MemoryMax = "128M";
      };
    };
    systemd.services.prometheus.serviceConfig.MemoryMax = "768M";

    # ---- long-term Prometheus ------------------------------------------------------------
    # Keeps only the `interpunct:*` aggregates (monitoring/recording.yml), federated from the
    # main instance, for the growth charts. Same query limits as the main instance.
    systemd.services.prometheus-longterm = {
      description = "Prometheus for the long-term aggregates (growth charts)";
      wantedBy = [ "multi-user.target" ];
      after = [ "prometheus.service" ];
      serviceConfig = {
        ExecStart = lib.escapeShellArgs [
          "${pkgs.prometheus}/bin/prometheus"
          "--config.file=${longtermConfig}"
          "--storage.tsdb.path=/var/lib/prometheus-longterm"
          "--storage.tsdb.retention.time=${cfg.longterm.retention}"
          "--storage.tsdb.retention.size=1GB"
          "--web.listen-address=127.0.0.1:${toString longtermPort}"
          # samples are minutes apart: look back further than the default 5 minutes
          "--query.lookback-delta=15m"
          "--query.timeout=20s"
          "--query.max-samples=5000000"
          "--query.max-concurrency=4"
        ];
        DynamicUser = true;
        StateDirectory = "prometheus-longterm";
        WorkingDirectory = "/var/lib/prometheus-longterm";
        Restart = "always";
        MemoryMax = "256M";
        NoNewPrivileges = true;
        CapabilityBoundingSet = "";
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        PrivateDevices = true;
        ProtectKernelTunables = true;
        ProtectControlGroups = true;
        RestrictAddressFamilies = [
          "AF_INET"
          "AF_INET6"
        ];
        IPAddressDeny = "any";
        IPAddressAllow = [ "localhost" ];
        SystemCallFilter = [
          "@system-service"
          "~@privileged"
        ];
        InaccessiblePaths = hideBot { private = false; };
      };
    };

    # ---- textfile metrics ------------------------------------------------------------------
    systemd.tmpfiles.rules = [
      "d ${textfileDir} 0755 root root -"
    ]
    # a unit that never succeeded reports 0 (its alert fires), not nothing
    ++
      lib.optional (bot.enable && bot.backup.enable)
        "f ${textfileDir}/backup.prom 0644 root root - interpunct_backup_last_success_timestamp_seconds 0\\n"
    ++
      lib.optional (bot.enable && bot.heartbeat.enable)
        "f ${textfileDir}/heartbeat.prom 0644 root root - interpunct_heartbeat_last_success_timestamp_seconds 0\\n";
    # after a successful run ("+": as root, outside the unit's sandbox, to write the file)
    systemd.services.restic-backups-interpunct-db = mkIf (bot.enable && bot.backup.enable) {
      serviceConfig.ExecStartPost = [ "+${writeTimestamp "backup"}" ];
    };
    systemd.services.interpunct-heartbeat = mkIf (bot.enable && bot.heartbeat.enable) {
      serviceConfig.ExecStartPost = [ "+${writeTimestamp "heartbeat"}" ];
    };
    # the deployed commit, from the deploy's current-rev (written after a healthy deploy):
    # deploy markers on the dashboards
    systemd.services.interpunct-build-info = {
      description = "Export the deployed commit for the dashboards";
      wantedBy = [ "multi-user.target" ];
      unitConfig.ConditionPathExists = "${deployStateDir}/current-rev";
      serviceConfig.Type = "oneshot";
      path = [ pkgs.coreutils ];
      script = ''
        rev=$(head -c 64 ${deployStateDir}/current-rev | tr -d '[:space:]')
        case "$rev" in
          *[!0-9a-f]* | "") echo "current-rev is not a commit hash"; exit 0 ;;
        esac
        at=$(stat -c %Y ${deployStateDir}/current-rev)
        f=${textfileDir}/build-info.prom
        printf 'interpunct_build_info{commit="%s"} 1\ninterpunct_deploy_timestamp_seconds %s\n' "''${rev:0:12}" "$at" > "$f.tmp"
        chmod 0644 "$f.tmp"
        mv "$f.tmp" "$f"
      '';
    };
    systemd.paths.interpunct-build-info = {
      wantedBy = [ "paths.target" ];
      pathConfig.PathChanged = "${deployStateDir}/current-rev";
    };
    systemd.services.prometheus-node-exporter.serviceConfig.MemoryMax = "128M";
    systemd.services.prometheus-postgres-exporter.serviceConfig.MemoryMax = "128M";

    # ---- Grafana ------------------------------------------------------------------------
    # Generates Grafana's admin password and secret key on first start (root-only files next
    # to the other secrets), so nothing has to be created by hand for Grafana itself.
    systemd.services.interpunct-grafana-secrets = {
      description = "Create Grafana's admin password and secret key if missing";
      before = [ "grafana.service" ];
      requiredBy = [ "grafana.service" ];
      path = [
        pkgs.coreutils
        pkgs.openssl
      ];
      serviceConfig = {
        Type = "oneshot";
        RemainAfterExit = true;
        UMask = "0077";
      };
      script = ''
        install -d -m 0700 ${secrets}
        for f in grafana-admin-password grafana-secret-key; do
          if [ ! -s ${secrets}/$f ]; then
            openssl rand -hex 24 > ${secrets}/$f.tmp
            chmod 0400 ${secrets}/$f.tmp
            mv ${secrets}/$f.tmp ${secrets}/$f
          fi
        done
      '';
    };

    services.grafana = {
      enable = true;
      # Grafana 13 doesn't bundle the Prometheus datasource: it is a plugin, normally
      # downloaded at start ("preinstalled"), which is off here (plugins.preinstall_disabled).
      # Without it every panel says "Datasource prometheus was not found". The Nix-packaged
      # plugin also makes the plugin directory read-only (no installs at runtime).
      declarativePlugins = [ pkgs.grafanaPlugins.prometheus ];
      settings = {
        server = {
          http_addr = "127.0.0.1";
          http_port = grafanaPort;
          domain = cfg.domain;
          root_url = url;
          serve_from_sub_path = true;
          enforce_domain = false;
        };
        security = {
          admin_user = "admin";
          # only used when Grafana creates its database (the first start)
          admin_password = "$__file{/run/credentials/grafana.service/admin_password}";
          secret_key = "$__file{/run/credentials/grafana.service/secret_key}";
          cookie_secure = true;
          cookie_samesite = "lax";
          disable_gravatar = true;
          disable_initial_admin_creation = false;
        };
        users = {
          allow_sign_up = false;
          allow_org_create = false;
        };
        # Anyone through Caddy's key gate sees the dashboards without logging in, as a Viewer.
        # Treat everything Prometheus has as readable by them (Viewers can query a datasource
        # directly through /api/ds/query). The admin login (/grafana/login) is only for editing.
        "auth.anonymous" = {
          enabled = true;
          org_name = "Main Org.";
          org_role = "Viewer";
          hide_version = true;
        };
        "auth.basic".enabled = false; # no API logins with a password
        auth.disable_login_form = false;
        users.viewers_can_edit = false; # no Explore or panel edits for Viewers
        plugins = {
          plugin_admin_enabled = false; # no plugin installs from the UI
          preinstall_disabled = true; # no downloads of "preinstalled" plugins at start
        };
        analytics = {
          reporting_enabled = false;
          check_for_updates = false;
          check_for_plugin_updates = false;
          feedback_links_enabled = false;
        };
        news.news_feed_enabled = false;
        snapshots = {
          enabled = false;
          external_enabled = false;
        };
        "public_dashboards".enabled = false;
        log.mode = "console"; # to the journal
      };
      provision = {
        enable = true;
        datasources.settings = {
          apiVersion = 1;
          datasources = [
            {
              name = "Prometheus";
              uid = "prometheus";
              type = "prometheus";
              access = "proxy";
              url = "http://127.0.0.1:${toString prometheusPort}";
              isDefault = true;
              editable = false;
              jsonData.timeInterval = cfg.scrapeInterval;
            }
            {
              name = "Prometheus (long-term)";
              uid = "prometheus-longterm";
              type = "prometheus";
              access = "proxy";
              url = "http://127.0.0.1:${toString longtermPort}";
              editable = false;
              jsonData.timeInterval = cfg.longterm.scrapeInterval;
            }
          ];
        };
        dashboards.settings = {
          apiVersion = 1;
          providers = [
            {
              name = "interpunct";
              type = "file";
              allowUiUpdates = false;
              # built from their description (nix/monitoring/dashboards.mts), by Node as it is
              options.path = pkgs.runCommand "interpunct-dashboards" { } ''
                ${pkgs.nodejs_24}/bin/node ${./monitoring/dashboards.mts} $out
              '';
            }
          ];
        };
      };
    };
    systemd.services.grafana.serviceConfig = {
      LoadCredential = [
        "admin_password:${secrets}/grafana-admin-password"
        "secret_key:${secrets}/grafana-secret-key"
      ];
      MemoryMax = "384M";
      # Isolation: Grafana's own user (`grafana`), nothing of the bot's visible. It has no
      # Postgres role and can't even see the socket directory.
      ProtectSystem = lib.mkForce "strict";
      ReadWritePaths = [ config.services.grafana.dataDir ];
      ProcSubset = "pid";
      InaccessiblePaths = hideBot { };
      # Network: loopback only (Caddy in, Prometheus out). Ports are narrowed further by the
      # firewall rule below (IPAddressAllow can't filter ports).
      IPAddressDeny = "any";
      IPAddressAllow = [ "localhost" ];
    };
    # The grafana user may open new connections only to the two Prometheus instances (not to
    # the bot's metrics ports, exporters, Postgres over TCP or anything else). Replies to Caddy
    # are unaffected.
    networking.firewall.extraCommands = ''
      iptables -w -A OUTPUT -m owner --uid-owner grafana -m conntrack --ctstate NEW \
        -d 127.0.0.1 -p tcp -m multiport --dports ${toString prometheusPort},${toString longtermPort} -j ACCEPT
      iptables -w -A OUTPUT -m owner --uid-owner grafana -m conntrack --ctstate NEW -j REJECT
      ip6tables -w -A OUTPUT -m owner --uid-owner grafana -m conntrack --ctstate NEW -j REJECT
    '';
    networking.firewall.extraStopCommands = ''
      iptables -w -D OUTPUT -m owner --uid-owner grafana -m conntrack --ctstate NEW \
        -d 127.0.0.1 -p tcp -m multiport --dports ${toString prometheusPort},${toString longtermPort} -j ACCEPT 2>/dev/null || true
      iptables -w -D OUTPUT -m owner --uid-owner grafana -m conntrack --ctstate NEW -j REJECT 2>/dev/null || true
      ip6tables -w -D OUTPUT -m owner --uid-owner grafana -m conntrack --ctstate NEW -j REJECT 2>/dev/null || true
    '';

    # The postgres exporter's role: pg_monitor only, read-only, few connections.
    services.postgresql.ensureUsers = [ { name = "postgres-exporter"; } ];
    systemd.services.interpunct-pg-monitor-role = {
      description = "Grant pg_monitor to the postgres exporter's role";
      after = [
        "postgresql-setup.service"
        "postgresql.service"
      ];
      requires = [ "postgresql.service" ];
      wantedBy = [ "multi-user.target" ];
      before = [ "prometheus-postgres-exporter.service" ];
      serviceConfig = {
        Type = "oneshot";
        RemainAfterExit = true;
        User = "postgres";
      };
      path = [ config.services.postgresql.package ];
      script = ''
        psql -v ON_ERROR_STOP=1 -d postgres <<'SQL'
        GRANT pg_monitor TO "postgres-exporter";
        ALTER ROLE "postgres-exporter" NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 3;
        ALTER ROLE "postgres-exporter" SET default_transaction_read_only = on;
        ALTER ROLE "postgres-exporter" SET statement_timeout = '10s';
        SQL
      '';
    };
    systemd.services.prometheus-postgres-exporter = {
      after = [ "interpunct-pg-monitor-role.service" ];
      wants = [ "interpunct-pg-monitor-role.service" ];
    };
    # Prometheus and the exporters: no view of the bot's secrets or state either.
    systemd.services.prometheus.serviceConfig.InaccessiblePaths = hideBot { };
    systemd.services.prometheus-node-exporter.serviceConfig.InaccessiblePaths = hideBot { };
    systemd.services.prometheus-postgres-exporter.serviceConfig.InaccessiblePaths = hideBot {
      db = false;
    };

    # ---- Caddy: the key gate -------------------------------------------------------------
    services.caddy = {
      enable = true;
      # The key must never be written to the access log, also not from a refused request
      # (e.g. while the key file is missing): drop the `key` query parameter from every URI.
      # Cookie headers are redacted by Caddy by default.
      virtualHosts.${cfg.domain} = {
        logFormat = ''
          output file ${config.services.caddy.logDir}/access-${cfg.domain}.log
          format filter {
            request>uri query {
              delete key
            }
          }
        '';
        extraConfig = ''
          ${lib.optionalString (!sharedWithAgentAccess) ''
            handle {
              respond 404
            }
          ''}
          handle ${cfg.path} {
            redir * ${cfg.path}/ 308
          }
          handle ${cfg.path}/* {
            @key expression `size({env.INTERPUNCT_GRAFANA_KEY}) >= 32 && {query.key} == {env.INTERPUNCT_GRAFANA_KEY}`
            handle @key {
              # the key is in this request's URL: keep it out of the access log
              log_skip
              header Set-Cookie "interpunct_grafana={env.INTERPUNCT_GRAFANA_KEY}; Path=${cfg.path}; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax"
              header Cache-Control "no-store"
              redir * ${cfg.path}/ 303
            }
            @cookie expression `size({env.INTERPUNCT_GRAFANA_KEY}) >= 32 && {http.request.cookie.interpunct_grafana} == {env.INTERPUNCT_GRAFANA_KEY}`
            handle @cookie {
              # Abuse limits (stock Caddy has no rate limiter; that needs a third-party
              # plugin): request bodies capped, at most 32 concurrent connections to Grafana.
              request_body {
                max_size 1MB
              }
              reverse_proxy 127.0.0.1:${toString grafanaPort} {
                transport http {
                  max_conns_per_host 32
                }
              }
            }
            handle {
              respond 404
            }
          }
        '';
      };
    };
    # "-": optional; without it the placeholder is empty and the gate refuses everything
    systemd.services.caddy.serviceConfig.EnvironmentFile = [ "-${cfg.gateKeyFile}" ];

    networking.firewall.allowedTCPPorts = [
      80
      443
    ];
  };
}
