# PLACEHOLDER. Replace with the file nixos-infect / nixos-generate-config wrote on the server
# (/etc/nixos/hardware-configuration.nix), plus its networking.nix if nixos-infect wrote one
# (Hetzner: it holds the static IPv6 address). Keep a boot.loader.grub.device line.
#
# The values below are only there so the flake evaluates; the disk name depends on the provider:
#   Hetzner Cloud: /dev/sda (BIOS boot)      Vultr: /dev/vda (BIOS boot)
{ lib, ... }:
{
  boot.loader.grub.device = "/dev/sda";
  boot.initrd.availableKernelModules = [ "ata_piix" "uhci_hcd" "virtio_pci" "virtio_scsi" "virtio_blk" "sd_mod" "sr_mod" ];
  fileSystems."/" = { device = "/dev/sda1"; fsType = "ext4"; };
  networking.useDHCP = lib.mkDefault true;
}
