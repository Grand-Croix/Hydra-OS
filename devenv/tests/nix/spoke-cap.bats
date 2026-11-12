# Pins the Linux spoke's ambient-cap wrapper: spoke:cap writes it, the spoke waits on it, and a
# missing wrapper degrades to plain node off the bare-metal plane. Evaluates the committed topology.
setup() {
  cd "$BATS_TEST_DIRNAME/../../.."
  command -v devenv >/dev/null || skip "devenv is not on PATH"
  export SECRETSPEC_REASON="devenv bats: pin the linux spoke ambient-cap wrapper"
}

linux_only() {
  [ "$(uname)" = Linux ] || skip "the ambient-cap wrapper is Linux only"
}

darwin_only() {
  [ "$(uname)" = Darwin ] || skip "macOS keeps plain node"
}

@test "linux: spoke:cap runs bm-cap-ensure and probes the wrapper" {
  linux_only
  run devenv --quiet eval tasks
  [ "$status" -eq 0 ]
  [[ "$output" == *'spoke:cap'* ]]
  [[ "$output" == *'apps/local-sim/scripts/tasks/bm-cap-ensure.sh'* ]]
  [[ "$output" == *'\"$wrapper\" -e \"\"'* ]]
}

@test "linux: the spoke waits on spoke:cap" {
  linux_only
  run devenv --quiet eval processes.spoke.after
  [ "$status" -eq 0 ]
  [[ "$output" == *'"spoke:cap"'* ]]
}

@test "linux: a vm-only spoke points at the wrapper and degrades to plain node without it" {
  linux_only
  run devenv --quiet eval processes.spoke.process-compose.environment
  [ "$status" -eq 0 ]
  [[ "$output" == *'BRIDGE_NODE_BIN='*'/baremetal/node'* ]]
  [[ "$output" != *'BRIDGE_NODE_BIN_REQUIRED'* ]]
  run devenv --quiet --refresh-eval-cache eval processes.spoke.exec
  [ "$status" -eq 0 ]
  [[ "$output" == *'BRIDGE_NODE_BIN=node'* ]]
}

@test "macos: no spoke:cap task and no wrapper" {
  darwin_only
  run devenv --quiet eval tasks
  [ "$status" -eq 0 ]
  [[ "$output" == *'spoke:init'* ]]
  [[ "$output" != *'bm-cap-ensure.sh'* ]]
  run devenv --quiet eval processes.spoke.process-compose.environment
  [ "$status" -eq 0 ]
  [[ "$output" != *'BRIDGE_NODE_BIN'* ]]
}

@test "the exec keeps the hard failure, gated on the bare-metal plane's env" {
  run devenv --quiet --refresh-eval-cache eval processes.spoke.exec
  [ "$status" -eq 0 ]
  [[ "$output" == *'BRIDGE_NODE_BIN_REQUIRED:-}\" = true'* ]]
  [[ "$output" == *'run the fleet planes Apply from the control center'* ]]
  [[ "$output" == *'exit 1'* ]]
}
