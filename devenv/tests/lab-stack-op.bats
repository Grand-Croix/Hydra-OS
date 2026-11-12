setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  export LAB_PORT=3002
}

@test "prints the control center 409 reason when a stack op is already running" {
  mock_bin curl "$(
    cat <<'STUB'
printf '%s\n%s' "{\"error\":\"stack busy: 'fleet-add-discoverable' is already running (runId=r1). Stop it first.\"}" 409
STUB
  )"
  run bash devenv/lib/lab-stack-op.sh fleet-add-commissioning
  [ "$status" -eq 1 ]
  [[ "$output" == *"HTTP 409"* ]]
  [[ "$output" == *"stack busy: 'fleet-add-discoverable' is already running (runId=r1). Stop it first."* ]]
  [[ "$output" != *"did not answer"* ]]
}

@test "says the control center did not answer only when curl cannot connect" {
  mock_bin curl 'exit 7'
  run bash devenv/lib/lab-stack-op.sh fleet-add-commissioning
  [ "$status" -eq 1 ]
  [[ "$output" == *"did not answer on :3002"* ]]
}

@test "prints the run id and the stream url on a 2xx answer" {
  mock_bin curl "printf '%s\n%s' '{\"runId\":\"r2\"}' 202"
  run bash devenv/lib/lab-stack-op.sh fleet-add-commissioning
  [ "$status" -eq 0 ]
  [[ "$output" == *"started fleet-add-commissioning run=r2"* ]]
  [[ "$output" == *"/api/runs/r2/stream"* ]]
}
