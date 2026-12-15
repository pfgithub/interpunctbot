{
  description = "inter·punct Discord bot: package, NixOS module and host configuration";

  inputs = {
    # The channel tarball rather than github:NixOS/nixpkgs: it only exists once Hydra has
    # built the channel (binary cache hits), and `nix flake update` follows the channel.
    nixpkgs.url = "https://channels.nixos.org/nixos-26.11/nixexprs.tar.xz";
  };

  outputs =
    { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
    in
    {
      packages.${system} = {
        interpunct = pkgs.callPackage ./nix/package.nix { };
        default = self.packages.${system}.interpunct;
      };

      nixosModules = {
        interpunct = { lib, pkgs, ... }: {
          imports = [ ./nix/module.nix ];
          services.interpunct.package =
            lib.mkDefault
              self.packages.${pkgs.stdenv.hostPlatform.system}.interpunct;
        };
        default = self.nixosModules.interpunct;
        # Prometheus, exporters, Alertmanager, Grafana behind a key in Caddy
        monitoring = ./nix/monitoring.nix;
      };

      # The production host (plans/deploy-runbook.md, "Installing a server").
      nixosConfigurations.interpunct = nixpkgs.lib.nixosSystem {
        inherit system;
        specialArgs = { inherit self; };
        modules = [
          self.nixosModules.interpunct
          ./nix/agent-access.nix
          ./nix/monitoring.nix
          ./nix/deploy.nix
          ./nix/hosts/interpunct/configuration.nix
          ./nix/hosts/interpunct/hardware-configuration.nix
        ];
      };

      checks.${system} = {
        package = self.packages.${system}.interpunct;
        # Evaluates the whole host configuration (catches option/type errors without building it).
        host = pkgs.writeText "interpunct-host-toplevel" (
          builtins.unsafeDiscardStringContext self.nixosConfigurations.interpunct.config.system.build.toplevel.drvPath
        );
        # Boots the module (the edge with the token, two bot processes behind it) with Postgres
        # in a VM against the fake Discord. Needs KVM (on machines without it:
        # --option system-features "nixos-test kvm" falls back to slow TCG emulation).
        vm = pkgs.testers.runNixOSTest (import ./nix/tests/vm.nix { inherit self; });
        # Grafana behind Caddy's key gate, Prometheus and the exporters (nix/tests/monitoring.nix)
        vm-monitoring = pkgs.testers.runNixOSTest (import ./nix/tests/monitoring.nix { inherit self; });
        # The alert rules parse and fire when they should (nix/monitoring/alerts.test.yml), and
        # the long-term recording rules give the right aggregates (recording.test.yml).
        monitoring-rules =
          pkgs.runCommand "interpunct-monitoring-rules" { nativeBuildInputs = [ pkgs.prometheus.cli ]; }
            ''
              cp ${./nix/monitoring}/*.yml .
              promtool check rules alerts.yml recording.yml
              promtool test rules alerts.test.yml recording.test.yml
              touch $out
            '';
        # The GitHub Actions deploy's server side (nix/deploy.nix): a deploy over SSH with the
        # forced command, a failing one rolled back, overlapping ones refused. Same KVM note.
        deploy = pkgs.testers.runNixOSTest (import ./nix/tests/deploy.nix { inherit self; });
        # Options set by an older name still work (nix/tests/option-names.nix).
        option-names = import ./nix/tests/option-names.nix { inherit self pkgs; };
        # Alertmanager's inhibit rules silence only the warnings they name (nix/tests/alertmanager-inhibit.nix)
        alertmanager-inhibit = import ./nix/tests/alertmanager-inhibit.nix { inherit self pkgs; };
      };

      devShells.${system}.default = pkgs.mkShell {
        packages = [ pkgs.nodejs_24 ];
      };

      # `nix fmt`: nixfmt (the official Nix style) over every .nix file git tracks
      formatter.${system} = pkgs.nixfmt-tree;
    };
}
