# Hosts that set the bot's or the monitoring's options by an older name keep working: a host
# configuration using them evaluates, and they reach the same settings as the current names.
{ self, pkgs }:
let
  host = self.inputs.nixpkgs.lib.nixosSystem {
    inherit (pkgs.stdenv.hostPlatform) system;
    modules = [
      self.nixosModules.interpunct
      self.nixosModules.monitoring
      {
        boot.isContainer = true;
        system.stateVersion = "25.05";
        services.interpunct = {
          enable = true;
          testingUsers = [ "100000000000000001" ];
        };
        interpunct.monitoring = {
          enable = true;
          domain = "monitoring.example.org";
          edgeMetricsPort = 9398;
        };
      }
    ];
  };
  cfg = host.config;
  settings = cfg.systemd.services.interpunct.environment.INTERPUNCT_CONFIG_FILE;
in
assert cfg.services.interpunct.testing.users == [ "100000000000000001" ];
assert cfg.interpunct.monitoring.edge.metricsPort == 9398;
assert cfg.services.interpunct.edge.metricsPort == 9398;
pkgs.runCommand "interpunct-option-names" { nativeBuildInputs = [ pkgs.jq ]; } ''
  jq -e '.testing.users == ["100000000000000001"]' ${settings}
  touch $out
''
