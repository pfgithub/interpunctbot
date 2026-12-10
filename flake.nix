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
        default = self.packages.${system}.interpunct;
      };

      nixosModules = {
        interpunct = { lib, pkgs, ... }: {
          imports = [ ./nix/module.nix ];
          services.interpunct.package =
            lib.mkDefault self.packages.${pkgs.stdenv.hostPlatform.system}.interpunct;
        };
        default = self.nixosModules.interpunct;
      };

      # The production host. Fill in the placeholders in nix/hosts/interpunct/ first
      # (see plans/deploy-runbook.md), then: nixos-rebuild switch --flake .#interpunct --target-host root@HOST
      nixosConfigurations.interpunct = nixpkgs.lib.nixosSystem {
        inherit system;
        specialArgs = { inherit self; };
        modules = [
          self.nixosModules.interpunct
          ./nix/hosts/interpunct/configuration.nix
          ./nix/hosts/interpunct/hardware-configuration.nix
        ];
      };

      # A throwaway test VM: the production config with a test bot token, 2 shards, no
      # backups or auto-upgrades, and (optionally) SSH-over-HTTPS access for a Claude Code
      # cloud session (nix/agent-access.nix). See plans/deploy-runbook.md, "Test VM".
      nixosConfigurations.interpunct-test = nixpkgs.lib.nixosSystem {
        inherit system;
        specialArgs = { inherit self; };
        modules = [
          self.nixosModules.interpunct
          ./nix/agent-access.nix
          ./nix/hosts/interpunct/configuration.nix
          ./nix/hosts/interpunct-test/configuration.nix
          ./nix/hosts/interpunct-test/hardware-configuration.nix
        ];
      };

      checks.${system} = {
        package = self.packages.${system}.interpunct;
        # Evaluates the whole host configuration (catches option/type errors without building it).
        host = pkgs.writeText "interpunct-host-toplevel"
          (builtins.unsafeDiscardStringContext self.nixosConfigurations.interpunct.config.system.build.toplevel.drvPath);
        host-test = pkgs.writeText "interpunct-test-host-drv"
          (builtins.unsafeDiscardStringContext self.nixosConfigurations.interpunct-test.config.system.build.toplevel.drvPath);
        # Boots the module with Postgres in a VM against the fake Discord. Needs KVM
        # (on machines without it: --option system-features "nixos-test kvm" falls back to
        # slow TCG emulation).
        vm = pkgs.testers.runNixOSTest (import ./nix/tests/vm.nix { inherit self; });
      };

      devShells.${system}.default = pkgs.mkShell {
        packages = [ pkgs.nodejs_24 ];
      };
    };
}
