
setup() {
  cd "$BATS_TEST_DIRNAME/../../.."
}

@test "a spoke stop signals the whole process group and escalates to sigkill after ten seconds" {
  run env SECRETSPEC_REASON="pin the spoke shutdown block" devenv eval processes.spoke.process-compose.shutdown
  [ "$status" -eq 0 ]
  [[ "$output" == *'"signal": 15'* ]]
  [[ "$output" == *'"timeout_seconds": 10'* ]]
  [[ "$output" == *'"parent_only": false'* ]]
  [[ "$output" != *'"command"'* ]]
}

@test "the spoke keeps node under its exec shell instead of exec'ing it" {
  run env SECRETSPEC_REASON="pin the spoke supervision" devenv --refresh-eval-cache eval processes.spoke.exec
  [ "$status" -eq 0 ]
  [[ "$output" == *spoke_port_guard* ]]
  [[ "$output" == *GRPC_INTERNAL_PORT* ]]
  [[ "$output" == *spoke_supervise* ]]
  [[ "$output" != *'exec \"$BRIDGE_NODE_BIN\"'* ]]
}
