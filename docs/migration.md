# Moving from 1.x to the MCP-only server

## Did the update fail after installation?

The 1.12.x updater can install 2.x successfully, then try the removed `update --offline --linked-only` command. A `refresh` failure means the old client files may still be present. It does **not** establish whether npm replaced the package. Do not retry the old updater to install 2.x. Stop active workflows and back up settings before making changes.

**Manual check, no runtime required:** compare the version in your client's MCP initialization response with the version in the intended installation's `package.json` and the [published releases](https://github.com/alfredo-petri/ai-dev-framework/releases). A client's `npx` pin, a prefix installation and the old `~/.ai-dev-framework/package.json` can all differ. A `~/.adf-runtime/native-refresh.pending` marker records a previously attempted refresh, not proof that the package is installed. Preserve it. If the installed version already matches the target, switch the client to that package and reconnect instead of reinstalling. If the version is unknown or newer than expected, verify the location and target before proceeding.

### Optional local report

From a trusted checkout containing [the example](../examples/migration.js) with dependencies installed, run `node examples/migration.js --help` first. Skip the example if any location below is out of scope. **Only** `--inspect-legacy` authorizes it to read:

- The legacy package, `.managed.json`, files in the known catalog and managed wrappers or instruction blocks recorded for supported clients. This can include personal instruction files. The check compares fingerprints locally and does not print paths or contents.
- The pending marker and, only with `--prefix`, the package metadata under that absolute npm prefix's `lib/node_modules`. Omit the prefix for `npx` or a different directory layout.

Supply the observed `--running` and verified `--target` versions yourself. Example for a 1.12.1 client:

```sh
node examples/migration.js --inspect-legacy --running 1.12.1 --target 2.3.0 --prefix /absolute/npm/prefix
```

The report shows `installed` (null if unconfirmed), `catalog`, `pending`, recognized client record count (`links`), `edited` and proposed steps. Counts may be partial if inspection stops. The check never walks directories, downloads packages, edits files, signs a decision or starts a cleanup. Cancel by stopping the process. Repeating the check has no side effects. Connecting to MCP never triggers it.

| `legacy` | Next step |
| --- | --- |
| `absent` | No native home found. Verify the MCP connection; check any project-specific changes separately. |
| `managed` | Recognized records match. Review the suggested cleanup only after backup and a successful connection. A newer observed version suppresses cleanup. |
| `manual` | Preserve everything. An unmanaged version, missing or malformed record, edit, link, unreadable file or unexpected location requires manual review. Do not run an uninstaller automatically. |

## Switch, verify and roll back

1. Save your client configuration, project instructions and any personalized catalog files. Stop active workflows before changing versions. Use Node.js 22.12+ (22.13+ recommended for SQLite).
2. Replace the server command with the [pinned stdio configuration](../README.md#connect-an-mcp-client). The SDK is required and installs with the package. Keep the policy outside the project if you use `mcp --runtime FILE`. Reconnect.
3. Check the server version and `search_skills` with `{}`. Expect 27 entries, six default tools (five before 2.2.0) and 23 support resources. Compare the `ai-df-skill-write-tests` prompt with `load_skill` for that ID. Client menus may prefix, rename or hide prompts. A search hit never grants permission to execute.
4. If you only used MCP, you are done. Otherwise disable the old Claude plugin in the client and review the cleanup instructions below. The MCP server does not scan or remove old installations.

## Mapping old commands

| 1.x | 2.0 |
| --- | --- |
| `install`, `link`, `inject` | Configure the MCP server in the client. No assistant files are needed. |
| `/ai-df-*` | Use the same ID without `/` in `prompts/get`, or call `load_skill`. |
| `status` | Check the connection, server version and `tools/list` in the client. |
| `check-update`, `check-update-if-needed`, `update` | Use [supervised maintenance](runtime.md#framework-updates) or change the client's package pin and reconnect. |
| `uninstall` | Disconnect the server, remove its client entry and follow the legacy cleanup below if needed. |

Update consumers should read `running`, `global`, `target`, `latest` and `restartRequired`. The fields `managed`, `integrations`, `refreshNative`, `refreshedNative` and `repair` are gone. Request fresh approval for pending upgrades after switching versions.

## Existing managed installations

Back up `~/.ai-dev-framework` and generated client files first. Only for a confirmed managed installation with a valid `.managed.json`, after checking for links and edits, review the pinned **1.x** cleanup command:

```sh
npx -y @alfredo-petri/ai-dev-framework@1.12.0 uninstall
```

It removes unchanged managed files. A `Preserved unmanaged or edited file` message can produce exit code 1 even when other files were removed. Inspect every reported path, keep personal content and move any duplicate commands to your backup. Check project-specific `inject` changes separately against version control. Do not recursively delete an assistant's settings directory.

**Without a manifest (including 1.9.1):** do not run the old destructive uninstaller. Back up the framework home and client settings. Inspect each generated `ai-df-*` entry and instruction block. Move only confirmed generated entries to the backup; move a symlink itself, never its destination. Keep unrelated files. Remove references to the old home only after confirming the MCP connection.

**Rollback:** stop the server and restore the previous client configuration and known-good pinned version. Restore only the files you moved, comparing against subsequent edits. Keep backups until discovery and any supervised checks have been verified.

## Catalog compatibility

All [27 IDs](../bin/catalog.js) remain stable. The [support inventory](../bin/mcp.js) maps 11 templates, four tool guides, four indexes, the base agent, constitution, agent guide and registry to `adf://catalog/<path>`. Read them with `resources/read` or request linked text with `get_skill_details`.

| Intent | Start with | Do not activate when |
| --- | --- | --- |
| Add a CSV export | `ai-df-agent-feature-module` | There is no request to change behavior |
| Map an existing contract | `ai-df-subagent-scope-mapper` | The user only wants a general explanation |
| Identify quote and filter regressions | `ai-df-skill-build-risk-matrix` | There is no test target |
| Ambiguous change | `ai-df-skill-classify-change` and ask for clarification | Do not assume a request to implement |
