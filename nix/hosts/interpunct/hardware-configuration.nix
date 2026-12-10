# PLACEHOLDER (virtio disk /dev/vda, BIOS boot). Replace with the file
# nixos-infect / nixos-generate-config wrote on the server (/etc/nixos/hardware-configuration.nix),
# keeping the boot loader lines if that file has none.
{ lib, ... }:
{
  boot.loader.grub.device = "/dev/vda";
  boot.initrd.availableKernelModules = [ "ata_piix" "uhci_hcd" "virtio_pci" "virtio_blk" "sr_mod" ];
  fileSystems."/" = { device = "/dev/vda1"; fsType = "ext4"; };
  networking.useDHCP = lib.mkDefault true;
}
