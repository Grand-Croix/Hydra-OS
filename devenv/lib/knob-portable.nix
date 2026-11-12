# A scenario bundle must not carry a value that belongs to one slot or one host.
{ lib }:
path:
path == "stack.slot"
|| lib.any (prefix: lib.hasPrefix prefix path) [
  "ports."
  "lan."
  "identity."
]
