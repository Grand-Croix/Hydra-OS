_final: prev: {
  process-compose = prev.process-compose.overrideAttrs (old: {
    patches = (old.patches or [ ]) ++ [
      (
        if prev.lib.versionAtLeast old.version "1.122" then
          ./process-compose-1.122-vars-compare.patch
        else
          ./process-compose-1.110-vars-compare.patch
      )
    ];
  });
}
