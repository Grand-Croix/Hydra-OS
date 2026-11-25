# @hydrahost/preset-recommended

The public base preset of the hydraos config. It names no plugins, so a hub that extends it enables
the same plugins as a hub that does not.

It grants four public plugins the capabilities their manifests declare. `webvm-terminal` gets the
CSP sources its terminal page needs. `netbird-zone-access` and `rediscloud-zone-acl` get `db:full`,
because each reads core tables such as zones and devices beside its own schema. `netris` gets
`db:full`, because it writes the IPAM rows of each customer VPC beside its own schema. A grant is not a
sandbox: a plugin runs in the hub process, and the grant only records that the operator accepted
what the plugin asks for. A hub that extends no preset must grant these items in its own config, or
disable the plugin, before it boots.

Extend it from an operator file:

```json
{ "extends": ["@hydrahost/preset-recommended"] }
```

The hub resolves the preset from `@hydrahost/plugins-config`, which lists this package as a
dependency. The package has no `hydraos` key, so plugin discovery skips it.
