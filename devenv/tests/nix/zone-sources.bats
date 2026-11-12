setup() {
  cd "$BATS_TEST_DIRNAME/../../.."
  command -v devenv >/dev/null || skip "devenv is not on PATH"
  command -v jq >/dev/null || skip "jq is not on PATH"
  export SECRETSPEC_REASON="devenv bats: pin the redis-acl:seed zone source"
}

acl_seed_exec() {
  set -o pipefail
  devenv --quiet eval tasks | jq -er '.tasks."redis-acl:seed".exec'
}

@test "redis-acl:seed bakes no zone list at eval" {
  run acl_seed_exec
  [ "$status" -eq 0 ]
  [[ "$output" == *'seed:sim-redis-acl'* ]]
  [[ "$output" != *'--zone-name sim-zone'* ]]
}

@test "redis-acl:seed reads its zones from LOCAL_FLEET_PATH through the engine's fleet model" {
  run acl_seed_exec
  [ "$status" -eq 0 ]
  [[ "$output" == *'export LOCAL_FLEET_PATH='* ]]
  [[ "$output" == *'[ -f "$LOCAL_FLEET_PATH" ]'* ]]
  [[ "$output" == *'require_fleet().zones'* ]]
  [[ "$output" == *'--zone-name "$zone"'* ]]
}
