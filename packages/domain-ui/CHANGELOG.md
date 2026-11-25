# Changelog

All notable changes to `@repo/domain-ui`, the table and form pieces that the web apps share, are documented here.

## Unreleased

### Changed

- Three tables are keyed by new names, because their pages now say zone controller: `admin-zctrls`,
  `admin-zctrl-requests` and `dcim-zctrls`. They were `admin-bridges`, `admin-bridge-requests` and `dcim-bridges`.
  The browser stores the "all columns" toggle of a table under its name (`table-prefs:<name>`). It shows the
  columns that a narrow screen hides. On these three tables it resets once to off, then saves again under the new
  name. A person's choices of columns, filters, search text, page size and sort order are kept in the page URL,
  so they do not reset. The other tables are not affected.

- `deviceRoleLabel('Bridge')` returns `Zone Controller`, and the secret audit table shows `ZONE CONTROLLER` in its
  Actor column for the stored `BRIDGE` actor. Only the text changed. The stored role and actor values, the filter
  values and the sort fields are the same.

- The commissioning page warning says the live OS did not reach the zone controller. Only the text changed.
