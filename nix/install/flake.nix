# Install-only flake: the production host plus disko, for nixos-anywhere (a reinstall from
# scratch). Kept apart from the main flake so the main flake has no disko input (deploys
# after the install use the main flake: nixos-rebuild --flake .#interpunct).
#
# From the repository root, on a machine with Nix and SSH access to the fresh VM:
#   nix flake lock ./nix/install        # first time: pins disko into nix/install/flake.lock
#   nix run github:nix-community/nixos-anywhere -- --flake ./nix/install#interpunct \
#     --target-host root@bot.interpunct.pfg.pw
{
  inputs = {
    interpunct.url = "path:../..";
    disko.url = "github:nix-community/disko/latest";
    disko.inputs.nixpkgs.follows = "interpunct/nixpkgs";
  };

  outputs = { interpunct, disko, ... }: {
    nixosConfigurations.interpunct = interpunct.nixosConfigurations.interpunct.extendModules {
      modules = [
        disko.nixosModules.disko
        ../hosts/interpunct/disk-config.nix
        # disko only formats and mounts during the install; fileSystems come from
        # hardware-configuration.nix (by label), the same as for later deploys.
        { disko.enableConfig = false; }
      ];
    };
  };
}
