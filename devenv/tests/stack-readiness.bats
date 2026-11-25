setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  task_test_setup
  mkdir -p "$LOGS"
  export DEVENV_RUNTIME=$RUNTIME
  export PC_SOCKET_PATH=$SOCK
  mock_bin process-compose 'printf "[]\n"'
}

report() {
  run bash -c '. devenv/lib/stack-readiness.sh; stack_readiness_report "$1"' _ "$1"
}

@test "a reconcile that reports still not ready exits the not-ready code and names the process" {
  mock_bin process-compose 'printf "%s\n" "[{\"name\": \"hub-api\", \"status\": \"Running\", \"is_ready\": \"Not Ready\"}, {\"name\": \"redis\", \"status\": \"Running\", \"is_ready\": \"Ready\"}, {\"name\": \"vrrp-seed\", \"status\": \"Completed\", \"exit_code\": 0}, {\"name\": \"fleet\", \"status\": \"Disabled\"}]"'
  report 1
  [ "$status" -eq 75 ]
  [[ "$output" == *"⚠ not ready: hub-api;"* ]]
  [[ "$output" != *redis* ]]
  [[ "$output" != *vrrp-seed* ]]
  [[ "$output" != *fleet* ]]
}

@test "a fresh failed init task sidecar is named with its exit code" {
  unix_socket "$SOCK"
  touch -t 200001010000 "$SOCK"
  printf '1\n' >"$LOGS/sim:seed.status"
  report 0
  [ "$status" -eq 75 ]
  [[ "$output" == *"failed init tasks: sim:seed (exit 1)"* ]]
}

@test "a failed sidecar from a previous bring-up is ignored" {
  printf '1\n' >"$LOGS/sim:seed.status"
  touch -t 200001010000 "$LOGS/sim:seed.status"
  unix_socket "$SOCK"
  report 0
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "a ready stack with clean sidecars returns 0 and prints nothing" {
  unix_socket "$SOCK"
  touch -t 200001010000 "$SOCK"
  printf '0\n1764000000 4242\n' >"$LOGS/hub:init.status"
  report 0
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "stack-up and the restart runner both call the shared readiness report" {
  grep -q 'stack_readiness_report' devenv.nix
  grep -q 'stack_readiness_report' devenv/scripts/stack-restart-runner.sh
}

@test "the not-ready code matches the lab constant" {
  grep -q '^STACK_NOT_READY_RC=75$' devenv/lib/stack-readiness.sh
  grep -q 'STACK_NOT_READY_EXIT = 75' apps/local-lab/src/stack/stack.service.ts
}

@test "stack-up builds the workspace before it starts the supervisor" {
  build=$(grep -n 'devenv tasks run hub:init apps:init --show-output' devenv.nix | head -n 1 | cut -d: -f1)
  up=$(grep -nF '( cd "$DEVENV_ROOT" && devenv up -d )' devenv.nix | head -n 1 | cut -d: -f1)
  [ -n "$build" ]
  [ -n "$up" ]
  [ "$build" -lt "$up" ]
}

@test "the stop-signal exit set matches the installer and the lab" {
  grep -q '^STOP_SIGNAL_EXITS = (130, 137, 143)$' install.sh
  grep -qF 'STOP_SIGNAL_EXIT_CODES = new Set([130, 137, 143])' apps/local-lab/src/services/proc-health.ts
  grep -qF 'code in (0, 130, 137, 143)' devenv/lib/stack-readiness.sh
}

@test "a process that ended with an error is named even when the reconcile passed" {
  mock_bin process-compose 'printf "%s\n" "[{\"name\": \"fleet\", \"status\": \"Completed\", \"is_ready\": \"Not Ready\", \"exit_code\": -1, \"restarts\": 5}, {\"name\": \"hub-api\", \"status\": \"Running\", \"is_ready\": \"Ready\", \"exit_code\": 1}]"'
  report 0
  [ "$status" -eq 75 ]
  [[ "$output" == *"⚠ not ready: fleet;"* ]]
  [[ "$output" != *hub-api* ]]
}

@test "a process that is still starting does not fail a reconcile that passed" {
  mock_bin process-compose 'printf "%s\n" "[{\"name\": \"fleet\", \"status\": \"Running\", \"is_ready\": \"Not Ready\", \"exit_code\": 0}]"'
  report 0
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "a process stopped by a signal does not fail a reconcile that passed" {
  mock_bin process-compose 'printf "%s\n" "[{\"name\": \"hub-web\", \"status\": \"Completed\", \"is_ready\": \"-\", \"exit_code\": 143}]"'
  report 0
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}
