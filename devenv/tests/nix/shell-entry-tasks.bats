setup() {
  cd "$BATS_TEST_DIRNAME/../../.."
  . devenv/lib/bats-helpers.bash
  export SECRETSPEC_REASON="pin the shell-entry task graph"
}

@test "the git-hooks install still runs before shell entry" {
  run devenv_task_edges
  [ "$status" -eq 0 ]
  printf '%s\n' "$output" | grep -qx 'devenv:git-hooks:install|devenv:enterShell|devenv:files|-'
}

@test "shell entry wants nothing from the test-environment task" {
  run devenv_task_edges
  [ "$status" -eq 0 ]
  printf '%s\n' "$output" | grep -qx 'devenv:enterTest||devenv:enterShell|'
}

@test "the whole-repo hook run stays a test-environment prerequisite" {
  run devenv_task_edges
  [ "$status" -eq 0 ]
  printf '%s\n' "$output" | grep -qx 'devenv:git-hooks:run|devenv:enterTest|devenv:git-hooks:install|-'
}

@test "a cli without the wantedBy fix keeps the whole-repo hook run off shell entry" {
  run devenv_task_edges -O devenv.cli.version:string 2.3.1
  [ "$status" -eq 0 ]
  printf '%s\n' "$output" | grep -qx 'devenv:enterTest|||-'
  printf '%s\n' "$output" | grep -qx 'devenv:git-hooks:run||devenv:git-hooks:install|-'
}
