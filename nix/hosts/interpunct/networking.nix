# Hetzner Cloud gives the IPv4 address by DHCP and the IPv6 one only in its console. Same as
# be3's servers (blockeditor-org/be3, servers/api), which install and boot reliably.
# (nixos-infect's static /32 + scripted networking booted without an IPv4 default route.)
{
  networking.useDHCP = false;
  networking.useNetworkd = true;
  systemd.network.networks."10-wan" = {
    matchConfig.Name = "eth0 en*";
    networkConfig.DHCP = "ipv4";
    address = [ "2a01:4f9:c018:48ee::1/64" ];
    routes = [ { Gateway = "fe80::1"; } ];
  };
}
