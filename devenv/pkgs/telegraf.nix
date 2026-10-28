# Telegraf 1.39.3 from 26.11. The 26.05 release channel freezes telegraf at 1.38.4, and below 1.39
# the json_v2 parser cartesian-explodes on the many-object sensor config. Warns itself obsolete.
{ pkgs, inputs }:
let
  inherit (pkgs) lib;
in
lib.warnIf (lib.versionAtLeast pkgs.telegraf.version "1.39")
  "nixpkgs telegraf is now ${pkgs.telegraf.version}: drop the nixpkgs-telegraf input and this file"
  inputs.nixpkgs-telegraf.legacyPackages.${pkgs.stdenv.hostPlatform.system}.telegraf
