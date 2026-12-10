# agenix recipients: who can decrypt each secret. Used by the `agenix` CLI only (not
# imported by the NixOS configuration). See README.md in this directory.
let
  # PLACEHOLDER: the owner's own SSH public key(s), so they can edit the secrets
  owner = "ssh-ed25519 AAAA_PLACEHOLDER_OWNER_KEY owner@laptop";
  # PLACEHOLDER: the server's host key: ssh-keyscan -t ed25519 <server ip>
  host = "ssh-ed25519 AAAA_PLACEHOLDER_HOST_KEY root@interpunct";
  all = [ owner host ];
in
{
  "discord-token.age".publicKeys = all;
  "topgg-token.age".publicKeys = all;
  "dbgg-token.age".publicKeys = all;
  "healthchecks-url.age".publicKeys = all;
  "restic-password.age".publicKeys = all;
  "restic-s3-env.age".publicKeys = all;
}
