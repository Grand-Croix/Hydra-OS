#!/bin/bash
# Configure per-leaf ECMP routes for RoCE east-west fabric.
# Rail A (10.12.x/10.13.x -> SW-2659): /15 route via all /31 interfaces in that range
# Rail B (10.14.x/10.15.x -> SW-2661): /15 route via all /31 interfaces in that range
# Installed and enabled by the deploy chroot step, executed by hydra-roce-ecmp.service.
#
# network-online.target is reached before the east-west links come up (seen ~7 s apart on HGX B300),
# and a nexthop on a link without carrier is rejected. So wait until every /31 interface has
# carrier, up to WAIT_S, then install routes over the links that are up (a dead optic must not
# block boot). `ip route replace` makes a re-run safe.
set -uo pipefail
WAIT_S="${HYDRA_ROCE_ECMP_WAIT_S:-180}"

ew_links() { ip -4 -o addr show | awk '/\/31/ {print $2, $4}'; }
carrier() { [ "$(cat "/sys/class/net/$1/carrier" 2>/dev/null)" = 1 ]; }

deadline=$((SECONDS + WAIT_S))
while :; do
  total=0
  up=0
  while IFS=' ' read -r iface _; do
    [ -n "$iface" ] || continue
    total=$((total + 1))
    carrier "$iface" && up=$((up + 1))
  done < <(ew_links)
  if [ "$total" -gt 0 ] && [ "$up" -eq "$total" ]; then break; fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "hydra-roce-ecmp: waited ${WAIT_S}s, ${up}/${total} east-west links up; installing routes over the up links" >&2
    break
  fi
  sleep 2
done

rail_a=""
rail_b=""
na=0
nb=0
while IFS=' ' read -r iface cidr; do
  [ -n "$iface" ] || continue
  carrier "$iface" || continue
  addr=${cidr%/*}
  IFS='.' read -r a b c d <<<"$addr"
  # Peer is the leaf switch end of the /31: +1 if even, -1 if odd
  if ((d % 2 == 0)); then
    peer="$a.$b.$c.$((d + 1))"
  else
    peer="$a.$b.$c.$((d - 1))"
  fi
  # Sort by second octet: 12-13 = rail A, 14-15 = rail B
  if ((b <= 13)); then
    rail_a="$rail_a nexthop via $peer dev $iface weight 1"
    na=$((na + 1))
  else
    rail_b="$rail_b nexthop via $peer dev $iface weight 1"
    nb=$((nb + 1))
  fi
done < <(ew_links)

rc=0
# Word splitting is intentional: each $rail_* expands to multiple "nexthop via <ip> dev <iface> weight 1" args
if [ -n "$rail_a" ]; then
  # shellcheck disable=SC2086
  ip route replace 10.12.0.0/15 $rail_a || rc=1
fi
if [ -n "$rail_b" ]; then
  # shellcheck disable=SC2086
  ip route replace 10.14.0.0/15 $rail_b || rc=1
fi
echo "hydra-roce-ecmp: 10.12.0.0/15 via ${na} links, 10.14.0.0/15 via ${nb} links" >&2
exit "$rc"
