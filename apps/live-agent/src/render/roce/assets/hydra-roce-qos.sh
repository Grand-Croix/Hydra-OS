#!/bin/bash
# Host RoCE QoS on the east-west rails, matching the leaf switch profile: DSCP 26 -> priority 3,
# PFC (lossless) on priority 3 only, DSCP trust. Uses iproute2 `dcb`, so neither DOCA nor MFT is needed.
# Installed and enabled by the deploy chroot step, executed by hydra-roce-qos.service.
#
# A rail is an mlx5_core netdev with an Ethernet-link-layer RDMA device that is not a bond member
# (bond0 is north-south). Every rail is read back and any mismatch fails the unit, so a host never
# runs RoCE lossy without the unit showing failed.
set -uo pipefail

DSCP=26
DSCP_NAME=AF31
PRIO=3
PFC="0:off 1:off 2:off 3:on 4:off 5:off 6:off 7:off"

log() { echo "hydra-roce-qos: $*" >&2; }

command -v dcb >/dev/null || {
  log "dcb not found (iproute2); QoS not applied"
  exit 1
}

rails() {
  local path n driver ib ll
  for path in /sys/class/net/*; do
    n=${path##*/}
    driver=$(readlink -f "$path/device/driver" 2>/dev/null) || continue
    [ "${driver##*/}" = mlx5_core ] || continue
    [ -d "$path/bonding_slave" ] && continue
    for ib in "$path"/device/infiniband/*; do
      [ -e "$ib" ] || continue
      ll=$(cat "$ib/ports/1/link_layer" 2>/dev/null) || continue
      [ "$ll" = Ethernet ] && echo "$n"
      break
    done
  done
}

mapfile -t RAILS < <(rails)
if [ "${#RAILS[@]}" -eq 0 ]; then
  log "no mlx5 Ethernet RDMA rails found; QoS not applied"
  exit 1
fi

rc=0
for n in "${RAILS[@]}"; do
  # On mlx5, adding a dscp-prio app entry also switches the port's trust to dscp.
  dcb app replace dev "$n" dscp-prio "$DSCP:$PRIO" || {
    log "$n: dcb app replace failed"
    rc=1
  }
  # shellcheck disable=SC2086
  dcb pfc set dev "$n" prio-pfc $PFC || {
    log "$n: dcb pfc set failed"
    rc=1
  }
done

for n in "${RAILS[@]}"; do
  # dcb prints well-known DSCP values by name (26 as AF31, casing per rt_dsfield) unless run with -N.
  if ! dcb app show dev "$n" dscp-prio | grep -Eiq "(^|[[:space:]])($DSCP|$DSCP_NAME):$PRIO([[:space:]]|$)"; then
    log "$n: DSCP $DSCP is not mapped to priority $PRIO"
    rc=1
  fi
  pfc=$(dcb pfc show dev "$n" prio-pfc | tr -s ' ' | sed 's/ *$//')
  if [ "$pfc" != "prio-pfc $PFC" ]; then
    log "$n: PFC reads back as '$pfc', want 'prio-pfc $PFC'"
    rc=1
  fi
done

if [ "$rc" -eq 0 ]; then
  log "DSCP $DSCP -> priority $PRIO, PFC on priority $PRIO, on ${#RAILS[@]} rails: ${RAILS[*]}"
fi
exit "$rc"
