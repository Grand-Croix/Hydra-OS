# shellcheck shell=bash
# Sourced by the sim seed runners. Every sim SQL apply against the hub DB goes through seed_apply,
# which takes the session-level advisory lock in the same psql session before the file runs, so
# the notify DDL and the generated seed never overlap (CREATE TRIGGER vs row writes deadlock).
SIM_SEED_LOCK_KEY=728310042

seed_apply() {
  psql "$1" -v ON_ERROR_STOP=1 -q -c "DO \$\$BEGIN PERFORM pg_advisory_lock($SIM_SEED_LOCK_KEY); END\$\$" -f "$2"
}
