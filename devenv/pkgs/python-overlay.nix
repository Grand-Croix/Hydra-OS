_final: prev:
let
  inherit (prev) lib;
  macosMajor =
    let
      plist = "/System/Library/CoreServices/SystemVersion.plist";
      m =
        if prev.stdenv.isDarwin && builtins.pathExists plist then
          builtins.match ".*<key>ProductVersion</key>[[:space:]]*<string>([0-9]+)[.0-9]*</string>.*" (
            builtins.readFile plist
          )
        else
          null;
    in
    if m == null then 0 else lib.toInt (builtins.head m);
  dropPkgResources =
    pkg:
    pkg.overrideAttrs (old: {
      postPatch = (old.postPatch or "") + ''
        python - <<'PY'
        import re, pathlib
        p = pathlib.Path("setup.py")
        s = p.read_text()
        s = re.sub(r"from pkg_resources import[^\n]*\n[^\n]*\ntry:\n.*?except \(\s*DistributionNotFound,\s*VersionConflict\s*\):\n\s*pass\n", "", s, flags=re.S)
        p.write_text(s)
        PY
        grep -q 'pkg_resources' setup.py && echo 'WARNING: pkg_resources strip did not apply' >&2 || true
      '';
    });
in
{
  pythonPackagesExtensions = prev.pythonPackagesExtensions ++ [
    (pyfinal: pyprev: {
      sushy-tools = pyfinal.callPackage ./sushy-tools.nix { };
      allure-pytest =
        if lib.versionAtLeast pyprev.setuptools.version "83" then
          dropPkgResources pyprev.allure-pytest
        else
          pyprev.allure-pytest;
      anyio =
        if macosMajor >= 27 then
          pyprev.anyio.overridePythonAttrs (_: {
            doCheck = false;
          })
        else
          pyprev.anyio;
      libvirt =
        if prev.stdenv.hostPlatform.isDarwin then
          pyprev.libvirt.overridePythonAttrs (o: {
            disabledTests = (o.disabledTests or [ ]) ++ [ "testCheckpointCreate" ];
          })
        else
          pyprev.libvirt;
    })
  ];
}
