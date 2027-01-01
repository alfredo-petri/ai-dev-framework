# search-update

**Skill**: Check for a newer MCP server package without installing it.

## When to use

Check once per session when requested or when the operator has enabled update checks. This contacts npm. If `search_update` is absent, explain that it requires the supervised runtime and stop.

## Procedure

1. Call `search_update` with `{}`. Report `running`, `global` (the package at `target`), `latest` and `releaseNotes`. A null package does not establish what other clients use.
2. On registry failure, report that the latest version is unknown. On `downgrade`, stop. Never infer consent from a version difference.
3. If `restartRequired`, the target already has the new package. Ask the operator to point the client at it or adjust its version pin, then reconnect.
4. If `available` and installation is needed, offer `skills/update.md`. Otherwise report that no upgrade is needed.
