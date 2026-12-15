# Hetzner Cloud gives the IPv4 address by DHCP and the IPv6 one only in its console, so
# IPv4 comes from DHCP (systemd-networkd sets the default route from it) and the IPv6
# address and its gateway are written here.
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
