# Managed installation fragment

A fragment with helpers for installations that are managed by an administrator,
for example on work, school or lab machines, where the extension is installed
by a policy rather than by the user.

`isAdminInstall()` resolves to `true` when the browser reports the extension's
install type as `admin`. If the install type cannot be read, it resolves to
`false`, so callers treat the installation like a regular one.

For admin installs, the install page should open only the first time for each
browser account. `shouldOpenAdminInstallPage()` resolves to `false` when the
`adminInstallPageShown` flag is set in `browser.storage.sync`, and
`markAdminInstallPageShown()` sets it. Reading from synced storage doesn't wait
for the browser's initial sync, so if the flag is missing,
`shouldOpenAdminInstallPage()` waits up to `syncWaitTimeout` (5 seconds) for it
to arrive. If the flag doesn't arrive or cannot be read, it resolves to `true`.
Errors when setting the flag are ignored.

## Running scripts

Please note that all scripts should be run from the root of the repository, not
this fragment folder.

## Building

See the [readme at the root of the monorepo](../../README.md) for general
instructions on prerequisites, dependency management, how to build the
extensions.

## Testing

### Unit tests

Unit tests are contained in files in `tests/unit/`.

```bash
npm test -- --scope @eyeo-fragments/managed-installation
```

### Functional tests

Functional / end-to-end tests are handled at the host level.
