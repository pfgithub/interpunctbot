# Monitoring for the inter·punct host (plans/modernization.md, Phase 4): interpunct.monitoring.
#
#   bot shards ──┐                    ┌─> Alertmanager ──> Discord webhook (optional secret)
#   node_exporter├─> Prometheus ──────┤
#   pg_exporter ─┘   (30 s, 30 days)  └─> Grafana <── Caddy (https://DOMAIN/grafana/, key-gated)
#
# Everything listens on 127.0.0.1 only. The one public path is Caddy, which refuses every
# request to /grafana/ that doesn't carry the key, before it reaches Grafana:
#   - https://DOMAIN/grafana/?key=KEY sets a long-lived cookie (HttpOnly, Secure, SameSite=Lax,
#     Path=/grafana) and redirects to /grafana/; that request is not written to the access log.
#   - requests with the cookie go through to Grafana; everything else gets 404.
#   - the key is read from a root-only file (gateKeyFile, `INTERPUNCT_GRAFANA_KEY=<key>`,
#     at least 32 characters) through systemd's EnvironmentFile; without the file, or with a
#     shorter key, every request is refused. It is never in the repository or the Nix store.
# Grafana's own login stays on behind it (admin password generated on first start into
# the secrets directory), with sign-up, anonymous access and basic auth off.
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
{ config, lib, pkgs, ... }:

let
  inherit (lib) mkOption mkEnableOption mkIf types;
  cfg = config.interpunct.monitoring;
  bot = config.services.interpunct;
  secrets = bot.secretsDir;
  grafanaPort = 3000;
  url = "https://${cfg.domain}${cfg.path}/";
  # one target per process serving metrics: per shard, or per bot process behind the edge
  shards = lib.genList (i: i) bot.metricsProcesses;
  # nix/agent-access.nix serves the same site and already answers 404 for everything else
  sharedWithAgentAccess = config.interpunct ? agentAccess
    && config.interpunct.agentAccess.enable && config.interpunct.agentAccess.domain == cfg.domain;
in
{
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
      description = "Shard N serves its metrics on 127.0.0.1:(metricsPort + N).";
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
  };

  config = mkIf cfg.enable {
    assertions = map (p: {
      assertion = !(lib.hasPrefix builtins.storeDir p);
      message = "interpunct.monitoring: secret path ${p} is in the Nix store (world-readable).";
    }) [ cfg.gateKeyFile cfg.discordWebhookFile ];

    services.interpunct.metricsPort = cfg.metricsPort;

    # ---- Prometheus --------------------------------------------------------------------
    services.prometheus = {
      enable = true;
      listenAddress = "127.0.0.1";
      port = 9090;
      retentionTime = cfg.retention;
      extraFlags = [ "--storage.tsdb.retention.size=2GB" ];
      globalConfig = {
        scrape_interval = cfg.scrapeInterval;
        evaluation_interval = cfg.scrapeInterval;
      };
      ruleFiles = [ ./monitoring/alerts.yml ];
      alertmanagers = [{ static_configs = [{ targets = [ "127.0.0.1:9093" ]; }]; }];
      scrapeConfigs = [
        {
          job_name = "interpunct";
          # one target per shard process (src/metrics.ts). Phase 6 (several shards per
          # process, plus the edge) changes this list.
          static_configs = map (i: {
            targets = [ "127.0.0.1:${toString (cfg.metricsPort + i)}" ];
            labels.shard = toString i;
          }) shards;
        }
        {
          job_name = "node";
          static_configs = [{ targets = [ "127.0.0.1:${toString config.services.prometheus.exporters.node.port}" ]; }];
        }
        {
          job_name = "postgres";
          static_configs = [{ targets = [ "127.0.0.1:${toString config.services.prometheus.exporters.postgres.port}" ]; }];
        }
        {
          job_name = "prometheus";
          static_configs = [{ targets = [ "127.0.0.1:9090" ]; }];
        }
      ];

      exporters.node = {
        enable = true;
        listenAddress = "127.0.0.1";
        enabledCollectors = [ "systemd" ];
        extraFlags = [
          # only the units the alerts care about (each unit is ~5 series per state)
          "--collector.systemd.unit-include=(interpunct|interpunct-heartbeat|postgresql|restic-backups-interpunct-db|caddy|prometheus|grafana|alertmanager|prometheus-node-exporter|prometheus-postgres-exporter)\\.service"
        ];
      };

      exporters.postgres = {
        enable = true;
        listenAddress = "127.0.0.1";
        # peer auth over the socket as the postgres superuser (no password); read-only queries
        runAsLocalSuperUser = true;
      };

      alertmanager = {
        enable = true;
        listenAddress = "127.0.0.1";
        port = 9093;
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
          receivers = [{
            name = "discord";
            discord_configs = [{
              webhook_url_file = "/run/credentials/alertmanager.service/discord_webhook";
              send_resolved = true;
            }];
          }];
          # a critical alert silences the warnings with the same name/shard
          inhibit_rules = [{
            source_matchers = [ "severity=critical" ];
            target_matchers = [ "severity=warning" ];
            equal = [ "shard" ];
          }];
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
    systemd.services.prometheus-node-exporter.serviceConfig.MemoryMax = "128M";
    systemd.services.prometheus-postgres-exporter.serviceConfig.MemoryMax = "128M";

    # ---- Grafana ------------------------------------------------------------------------
    # Generates Grafana's admin password and secret key on first start (root-only files next
    # to the other secrets), so nothing has to be created by hand for Grafana itself.
    systemd.services.interpunct-grafana-secrets = {
      description = "Create Grafana's admin password and secret key if missing";
      before = [ "grafana.service" ];
      requiredBy = [ "grafana.service" ];
      path = [ pkgs.coreutils pkgs.openssl ];
      serviceConfig = { Type = "oneshot"; RemainAfterExit = true; UMask = "0077"; };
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
        "auth.anonymous".enabled = false;
        "auth.basic".enabled = false; # no API logins with a password
        auth.disable_login_form = false;
        analytics = {
          reporting_enabled = false;
          check_for_updates = false;
          check_for_plugin_updates = false;
          feedback_links_enabled = false;
        };
        news.news_feed_enabled = false;
        snapshots.external_enabled = false;
        "public_dashboards".enabled = false;
        log.mode = "console"; # to the journal
      };
      provision = {
        enable = true;
        datasources.settings = {
          apiVersion = 1;
          datasources = [{
            name = "Prometheus";
            uid = "prometheus";
            type = "prometheus";
            access = "proxy";
            url = "http://127.0.0.1:9090";
            isDefault = true;
            editable = false;
            jsonData.timeInterval = cfg.scrapeInterval;
          }];
        };
        dashboards.settings = {
          apiVersion = 1;
          providers = [{
            name = "interpunct";
            type = "file";
            allowUiUpdates = false;
            options.path = ./monitoring/dashboards;
          }];
        };
      };
    };
    systemd.services.grafana.serviceConfig = {
      LoadCredential = [
        "admin_password:${secrets}/grafana-admin-password"
        "secret_key:${secrets}/grafana-secret-key"
      ];
      MemoryMax = "384M";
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
              reverse_proxy 127.0.0.1:${toString grafanaPort}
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

    networking.firewall.allowedTCPPorts = [ 80 443 ];
  };
}
