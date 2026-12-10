{
  description = "inter·punct Discord bot: package, NixOS module and host configuration";

  inputs = {
    # The channel tarball rather than github:NixOS/nixpkgs: it only exists once Hydra has
    # built the channel (binary cache hits), and `nix flake update` follows the channel.
    nixpkgs.url = "https://channels.nixos.org/nixos-26.11/nixexprs.tar.xz";
    agenix = {
      url = "git+https://github.com/ryantm/agenix?ref=main";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { self, nixpkgs, agenix }:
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
          agenix.nixosModules.default
          self.nixosModules.interpunct
          ./nix/hosts/interpunct/configuration.nix
        ];
      };

      checks.${system} = {
        package = self.packages.${system}.interpunct;
        # Evaluates the whole host configuration (catches option/type errors without building it).
        host = pkgs.writeText "interpunct-host-toplevel"
          (builtins.unsafeDiscardStringContext self.nixosConfigurations.interpunct.config.system.build.toplevel.drvPath);
        # Boots the module with Postgres in a VM against the fake Discord. Needs KVM
        # (on machines without it: --option system-features "nixos-test kvm" falls back to
        # slow TCG emulation).
        vm = pkgs.testers.runNixOSTest (import ./nix/tests/vm.nix { inherit self; });
      };

      apps.${system}.agenix = {
        type = "app";
        program = "${agenix.packages.${system}.default}/bin/agenix";
      };

      devShells.${system}.default = pkgs.mkShell {
        packages = [ pkgs.nodejs_24 agenix.packages.${system}.default ];
      };
    };
}
