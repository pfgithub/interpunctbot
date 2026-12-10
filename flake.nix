{
  description = "inter·punct Discord bot: package, NixOS module and host configuration";

  inputs = {
    # The channel tarball rather than github:NixOS/nixpkgs: it only exists once Hydra has
    # built the channel (binary cache hits), and `nix flake update` follows the channel.
    nixpkgs.url = "https://channels.nixos.org/nixos-26.11/nixexprs.tar.xz";
  };

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
    in
    {
      packages.${system} = {
        interpunct = pkgs.callPackage ./nix/package.nix { };
        website = pkgs.callPackage ./nix/website.nix { inherit (self.packages.${system}) interpunct; };
        default = self.packages.${system}.interpunct;
      };

      nixosModules = {
        interpunct = { lib, pkgs, ... }: {
          imports = [ ./nix/module.nix ];
          services.interpunct.package =
            lib.mkDefault self.packages.${pkgs.stdenv.hostPlatform.system}.interpunct;
        };
        default = self.nixosModules.interpunct;
        # Prometheus, exporters, Alertmanager, Grafana behind a key in Caddy (Phase 4)
        monitoring = ./nix/monitoring.nix;
      };

      # The production host (runbook step 8 switches the VM to it).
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

      # A test variant: the production config with a test bot token, 2 shards,
      # dev slash commands on the test server. See plans/deploy-runbook.md.
      nixosConfigurations.interpunct-test = nixpkgs.lib.nixosSystem {
        inherit system;
        specialArgs = { inherit self; };
        modules = [
          self.nixosModules.interpunct
          ./nix/agent-access.nix
          ./nix/monitoring.nix
          ./nix/deploy.nix
          ./nix/hosts/interpunct/configuration.nix
          ./nix/hosts/interpunct-test/configuration.nix
          ./nix/hosts/interpunct/hardware-configuration.nix
        ];
      };

      checks.${system} = {
        package = self.packages.${system}.interpunct;
        website = self.packages.${system}.website;
        # Evaluates the whole host configuration (catches option/type errors without building it).
        host = pkgs.writeText "interpunct-host-toplevel"
          (builtins.unsafeDiscardStringContext self.nixosConfigurations.interpunct.config.system.build.toplevel.drvPath);
        host-test = pkgs.writeText "interpunct-test-host-drv"
          (builtins.unsafeDiscardStringContext self.nixosConfigurations.interpunct-test.config.system.build.toplevel.drvPath);
        # Boots the module with Postgres in a VM against the fake Discord. Needs KVM
        # (on machines without it: --option system-features "nixos-test kvm" falls back to
        # slow TCG emulation).
        vm = pkgs.testers.runNixOSTest (import ./nix/tests/vm.nix { inherit self; });
        # the same with the edge (Phase 6): token only in interpunct-edge.service
        vm-edge = pkgs.testers.runNixOSTest (import ./nix/tests/vm.nix { inherit self; edge = true; });
        # Grafana behind Caddy's key gate, Prometheus and the exporters (nix/tests/monitoring.nix)
        vm-monitoring = pkgs.testers.runNixOSTest (import ./nix/tests/monitoring.nix { inherit self; });
        # The alert rules parse and fire when they should (nix/monitoring/alerts.test.yml).
        monitoring-rules = pkgs.runCommand "interpunct-alert-rules" { nativeBuildInputs = [ pkgs.prometheus.cli ]; } ''
          cp ${./nix/monitoring}/alerts.yml ${./nix/monitoring}/alerts.test.yml .
          promtool check rules alerts.yml
          promtool test rules alerts.test.yml
          touch $out
        '';
        # The GitHub Actions deploy's server side (nix/deploy.nix): a deploy over SSH with the
        # forced command, a failing one rolled back, overlapping ones refused. Same KVM note.
        deploy = pkgs.testers.runNixOSTest (import ./nix/tests/deploy.nix { inherit self; });
      };

      devShells.${system}.default = pkgs.mkShell {
        packages = [ pkgs.nodejs_24 ];
      };
    };
}
