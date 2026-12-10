# Install-only flake: the interpunct-test host plus disko, for nixos-anywhere. Kept apart
# from the main flake so the main flake has no disko input (deploys after the install use
# the main flake: nixos-rebuild --flake .#interpunct-test).
#
# From the repository root, on a machine with Nix and SSH access to the fresh VM:
#   nix flake lock ./nix/install        # first time: pins disko into nix/install/flake.lock
#   nix run github:nix-community/nixos-anywhere -- --flake ./nix/install#interpunct-test \
#     --target-host root@bot.interpunct.pfg.pw
{
  inputs = {
    interpunct.url = "path:../..";
    disko.url = "github:nix-community/disko/latest";
    disko.inputs.nixpkgs.follows = "interpunct/nixpkgs";
  };

  outputs = { interpunct, disko, ... }: {
    nixosConfigurations.interpunct-test = interpunct.nixosConfigurations.interpunct-test.extendModules {
      modules = [
        disko.nixosModules.disko
        ../hosts/interpunct-test/disk-config.nix
        # disko only formats and mounts during the install; fileSystems come from
        # hardware-configuration.nix (by label), the same as for later deploys.
        { disko.enableConfig = false; }
      ];
    };
  };
}
