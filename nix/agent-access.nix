# Opt-in: lets a Claude Code cloud session SSH into this machine to deploy and test it.
#
# Those sessions can only make outbound HTTPS connections (through a proxy that allows
# WebSocket upgrades), so SSH is carried inside a WebSocket: Caddy serves https://DOMAIN with a
# Let's Encrypt certificate and hands the upgrade to a wstunnel server that may only connect to
# this machine's own sshd. Access is still SSH-key authentication, with the session's own key,
# listed in `authorizedKeys`. To revoke it, remove it there and redeploy, or just turn the VM off:
# NixOS rewrites /root/.ssh/authorized_keys on every switch, so edit the option, not the file.
#
# Use it on a test VM only (nix/hosts/interpunct-test), never on the production host.
{ config, lib, pkgs, ... }:

let
  cfg = config.interpunct.agentAccess;
  inherit (lib) mkOption mkEnableOption mkIf types;
in
{
  options.interpunct.agentAccess = {
    enable = mkEnableOption "SSH over HTTPS (WebSocket) for a Claude Code cloud session";
    domain = mkOption {
      type = types.str;
      example = "interpunct-test.example.com";
      description = ''
        Public DNS name pointing at this machine (an A/AAAA record you control, or
        `<ip-with-dashes>.sslip.io`). Caddy gets a Let's Encrypt certificate for it, which
        needs ports 80 and 443 reachable from the internet.
      '';
    };
    pathPrefix = mkOption {
      type = types.str;
      default = "ssh-tunnel";
      description = "Only WebSocket upgrades under /<pathPrefix> are tunnelled; everything else gets 404.";
    };
    authorizedKeys = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "SSH public keys of the sessions allowed in (as root, for nixos-rebuild).";
    };
    port = mkOption {
      type = types.port;
      default = 8091;
      description = "Loopback port for the wstunnel server behind Caddy.";
    };
  };

  config = mkIf cfg.enable {
    users.users.root.openssh.authorizedKeys.keys = cfg.authorizedKeys;

    systemd.services.interpunct-agent-wstunnel = {
      description = "wstunnel server: SSH over WebSocket for agent access";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" "sshd.service" ];
      serviceConfig = {
        ExecStart = lib.escapeShellArgs [
          "${pkgs.wstunnel}/bin/wstunnel" "server"
          "--restrict-to" "127.0.0.1:22"
          "--restrict-http-upgrade-path-prefix" cfg.pathPrefix
          "ws://127.0.0.1:${toString cfg.port}"
        ];
        DynamicUser = true;
        Restart = "always";
        RestartSec = 5;
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        PrivateDevices = true;
        RestrictAddressFamilies = [ "AF_INET" "AF_INET6" ];
        CapabilityBoundingSet = "";
        SystemCallFilter = [ "@system-service" ];
        MemoryDenyWriteExecute = true;
      };
    };

    services.caddy = {
      enable = true;
      virtualHosts.${cfg.domain}.extraConfig = ''
        @tunnel path /${cfg.pathPrefix}/*
        handle @tunnel {
          reverse_proxy 127.0.0.1:${toString cfg.port}
        }
        handle {
          respond 404
        }
      '';
    };

    networking.firewall.allowedTCPPorts = [ 80 443 ];
  };
}
