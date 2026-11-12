# @hydrahost/preset-recommended

The public base preset of the hydraos config. It is empty in this release, so a hub that extends it
enables the same plugins as a hub that does not.

Extend it from an operator file:

```json
{ "extends": ["@hydrahost/preset-recommended"] }
```

The hub resolves the preset from `@hydrahost/plugins-config`, which lists this package as a
dependency. The package has no `hydraos` key, so plugin discovery skips it.
