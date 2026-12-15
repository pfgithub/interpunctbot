# The Alertmanager inhibit rules of the production host (nix/monitoring.nix): which alert a
# firing alert silences, and that nothing else is silenced. promtool can't test inhibition,
# so this runs Alertmanager itself with the host's rules, posts alerts to its API and reads
# back which are inhibited. No VM: Alertmanager listens on loopback in the build sandbox.
{ self, pkgs }:
let
  inherit (pkgs) lib;
  host = self.nixosConfigurations.interpunct.config;
  # the host's inhibit rules, with a receiver that sends nothing
  config = (pkgs.formats.yaml { }).generate "alertmanager.yml" {
    route.receiver = "none";
    receivers = [ { name = "none"; } ];
    inherit (host.services.prometheus.alertmanager.configuration) inhibit_rules;
  };
  # firing alerts: [name, labels]
  alerts = [
    # a shard whose gateway is down isn't also reported for reconnecting…
    {
      alertname = "ShardGatewayNotReady";
      severity = "critical";
      shard = "3";
    }
    {
      alertname = "GatewayReconnectLoop";
      severity = "warning";
      shard = "3";
    }
    # …but another shard's reconnects are
    {
      alertname = "GatewayReconnectLoop";
      severity = "warning";
      shard = "4";
    }
    # a used-up identify budget isn't also reported as low
    {
      alertname = "GatewaySessionBudgetExhausted";
      severity = "critical";
    }
    {
      alertname = "GatewaySessionBudgetLow";
      severity = "warning";
    }
    # any other critical alert silences nothing: not even warnings without a shard label
    {
      alertname = "EdgeDown";
      severity = "critical";
    }
    {
      alertname = "BackupStale";
      severity = "warning";
    }
    {
      alertname = "ServiceFailed";
      severity = "warning";
    }
  ];
  payload = pkgs.writeText "alerts.json" (builtins.toJSON (map (labels: { inherit labels; }) alerts));
in
pkgs.runCommand "interpunct-alertmanager-inhibit"
  {
    nativeBuildInputs = [
      pkgs.prometheus-alertmanager
      pkgs.curl
      pkgs.jq
    ];
  }
  ''
    alertmanager --config.file=${config} --storage.path="$TMPDIR/am" \
      --web.listen-address=127.0.0.1:19093 --cluster.listen-address= &
    am=$!
    trap 'kill $am' EXIT
    for _ in $(seq 1 100); do
      curl -sf http://127.0.0.1:19093/-/ready >/dev/null && break
      sleep 0.1
    done
    curl -sf -X POST -H 'Content-Type: application/json' --data @${payload} \
      http://127.0.0.1:19093/api/v2/alerts
    # alertname/shard of each inhibited alert, sorted
    inhibited=$(curl -sf http://127.0.0.1:19093/api/v2/alerts \
      | jq -r '[.[] | select(.status.inhibitedBy | length > 0)
          | .labels.alertname + "/" + (.labels.shard // "")] | sort | join(" ")')
    expected="GatewayReconnectLoop/3 GatewaySessionBudgetLow/"
    echo "inhibited: $inhibited"
    if [ "$inhibited" != "$expected" ]; then
      echo "expected:  $expected" >&2
      exit 1
    fi
    # every alert was received (none dropped as malformed)
    [ "$(curl -sf http://127.0.0.1:19093/api/v2/alerts | jq length)" = ${toString (lib.length alerts)} ]
    touch $out
  ''
