# Catalog compatibility and recovery

The CLI and MCP server use the same [catalog](../bin/cli.js). The 27 existing public names stay stable: five `ai-df-agent-*` workflows, five `ai-df-subagent-*` roles and seventeen `ai-df-skill-*` procedures. No ID was removed or renamed. `search_skills` with `{}` lists the canonical inventory. Native adapters now render each procedure into `SKILL.md` with a name, description and the full body. The agent may need additional project context or templates. A search hit is not automatic activation or permission to run a command.

The [support inventory](../bin/mcp.js) keeps all 11 templates, four textual tool guides, the four directory indexes, base agent, constitution, agent guide and registry as read-only resources. Legacy relative paths map to `adf://catalog/<path>` for these 23 files. Native installs keep those paths under the framework home. Nothing was merged or retired. [Selection fixtures](../test/catalog.test.js) exercise exact, unrelated and ambiguous searches for each callable family and recovery for missing material in all five directories. They measure catalog resolution, not whether a model follows a skill.

| Intent | Start with | Do not activate when |
| --- | --- | --- |
| Add a CSV export | `ai-df-agent-feature-module` | There is no request to change behavior |
| Map an existing contract | `ai-df-subagent-scope-mapper` | The user only wants a general explanation |
| Identify quote and filter regressions | `ai-df-skill-build-risk-matrix` | There is no test target |
| Ambiguous change | `ai-df-skill-classify-change` and ask for clarification | Do not assume a request to implement |

## From 1.9.1

1. For MCP alone, use the stdio entry point. It reads the package directly and does not require changes in your home directory.
2. For native adapters, first preserve existing client settings and project instructions. Run the **new** CLI's `install --backup-legacy` to move an unmanaged 1.9.1 framework home intact to a new sibling backup and install the new catalog. Save the displayed path. This does not migrate other versions, symlinked homes or client configuration.
3. Compare your backup with the new home. Reapply deliberate edits separately. Link one client at a time. Previously generated links and unrelated files can conflict. Inspect the reported file, move the conflicting entry itself to your backup if appropriate, then rerun `link <agent>`. Do not delete the destination of a symbolic link. Inspect any older managed block before moving it out of an assistant's instruction file.
4. After interruption, retry `install`. `update --offline` reapplies the current package and relinks detected integrations. It does not fetch from npm. Resolve reported conflicts before considering the upgrade complete.
5. For rollback, close clients, run the new CLI's `uninstall`, preserve any residual directory separately and restore the `original` backup at the old path. Restore saved client settings and the previously pinned executable. Project-specific `inject` changes remain under project control: review and revert their diff separately.

The local manifest records generated file fingerprints. Unmanaged files, edited files, unrelated siblings and symlinks are not recursively removed. The manifest is not an authorization service. Keep backups until you verify the integration. Native model behavior and UI discovery differ across clients; file generation tests do not certify them.
