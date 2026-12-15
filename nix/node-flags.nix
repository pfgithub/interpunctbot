# Node's flags per process, from node-flags.json (its "//" entry says what each list is for):
# `bot`, `launcher` and `edge` as they are, and `permissionFlags KEY paths`, the permission
# flags of KEY with their {name} placeholders filled in from `paths` (name -> list of
# paths; a flag is repeated for each of its paths, and left out for a name `paths` doesn't
# have). nix/module.nix, nix/package.nix and nix/tests/local-smoke.sh read it.
let
  flags = builtins.fromJSON (builtins.readFile ./node-flags.json);
in
{
  inherit (flags) bot launcher edge;
  permissionFlags =
    key: paths:
    builtins.concatMap (
      flag:
      let
        m = builtins.match "(.*)[{]([a-z]+)[}](.*)" flag;
      in
      if m == null then
        [ flag ]
      else
        map (p: builtins.elemAt m 0 + p + builtins.elemAt m 2) paths.${builtins.elemAt m 1} or [ ]
    ) flags.permission.${key};
}
