# update

**Skill**: Upgrade the MCP package at an operator-configured npm prefix.

## When to use

Follow `skills/search-update.md` first. Only proceed on an explicit upgrade request. The operator must configure a target and the supervised runtime must expose `request_approval` and `update_framework`.

For a 1.x client or a failed native refresh, stop here. The 2.x package may already be installed. Follow the manual checks in `docs/migration.md`, compare the client's running version and the installed target, then reconnect. Do not retry the old updater, inspect personal files without permission or run cleanup on the user's behalf.

## Procedure

1. Show the running and installed versions, exact proposed version, release notes, target and integrity. Stop for a downgrade, a missing target or an unavailable upgrade. If the target is current, reconnect instead.
2. Call `request_approval` with `{"update":"X.Y.Z"}` using that exact version. Wait for the operator to sign the decision independently. A chat response is not a signature. Stop on refusal, revocation or changed inputs.
3. Call `update_framework` with the approved `approvalId`. Report a failure with its phase and reason. Recheck the target before requesting another decision; never assume rollback.
4. On success, report `installed` and `cli`. Ask the operator to select that executable or change the client's version pin, reconnect and verify `running` and `global` with `search_update`. Do not edit client settings.
