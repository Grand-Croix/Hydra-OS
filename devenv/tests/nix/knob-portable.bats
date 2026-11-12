setup() {
  cd "$BATS_TEST_DIRNAME/../../.."
}

@test "slot, port, LAN and identity knobs never travel in a scenario bundle" {
  run nix eval --impure --raw --expr '
    let lib = (import <nixpkgs> { }).lib;
        nonPortable = import ./devenv/lib/knob-portable.nix { inherit lib; };
    in builtins.toJSON (map nonPortable [
      "ports.redis" "stack.slot" "lan.mode" "identity.orgId" "fleet.autoStart" "stackDefaults.hub.LOG_LEVEL"
    ])'
  [ "$status" -eq 0 ]
  [ "$output" = '[true,true,true,true,false,false]' ]
}
