# Supervised local execution

`mcp` stays read-only. `mcp --runtime POLICY` adds 14 tools to the same stdio endpoint. The operator selects one project, exact text files, trusted commands and a public approval key. A client can request a decision but cannot sign one through MCP. The runtime returns proposals, never merges or publishes them.

## First check

Use Node 22.13+, Git and a POSIX host. Node 22.12 needs `--experimental-sqlite` before the CLI path. Run `npm ci --ignore-scripts` from this checkout. The examples use `node bin/cli.js` from here. With the published package on Node 22.13+, use `npx -y @alfredo-petri/ai-dev-framework@2.4.0` instead.

1. On the **reviewer's machine**, use a dedicated Ed25519 signing key. Choose the [guided reviewer](#guided-review-without-openssl) or, alternatively, OpenSSL 3:

   ```sh
   openssl genpkey -algorithm ED25519 -out reviewer.pem
   openssl pkey -in reviewer.pem -pubout -out reviewer.pub
   ```

   Transfer only the public PEM to the runtime operator. Do not put the private key, tokens or passwords in the project, policy, tool inputs or agent environment.
2. Create a disposable project containing `example.js` with `const answer = 42;`. Save the following JSON **outside** the project. Substitute canonical absolute paths and the full public PEM with escaped newlines. Use `node -p process.execPath` to locate Node.

   ```json
   {
     "project": "/absolute/path/to/project",
     "files": ["example.js"],
     "approver": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n",
     "parallel": 2,
     "timeoutMs": 30000,
     "checks": {
       "syntax": {"executable": "/absolute/path/to/node", "args": ["--check", "example.js"]}
     }
   }
   ```

3. Configure the client's stdio command as `node` with arguments `["/absolute/path/to/bin/cli.js","mcp","--runtime","/absolute/path/to/policy.json"]`. No model credentials are needed for a command check. `inspect_files` with `{}` lists permitted files. `{"files":["example.js"]}` reads them. `search_codebase` accepts `{"query":"answer"}` and returns up to 100 literal matches with line numbers. Only existing non-hidden UTF-8 regular files are eligible: at most 100 files, 64 KiB each and 512 KiB combined. Links are refused.
4. Call `create_workflow`:

   ```json
   {
     "revision":"example-v1","change":"fix","publicContract":false,
     "tasks":[{"id":"syntax","owner":"reviewer","check":"syntax","files":[],"acceptance":"Script parses"}]
   }
   ```

   Save the returned `id`. Call `request_approval` with `{"id":"<workflow UUID>","task":"syntax"}`. Save the returned `approvalId`. A duplicate pending request reuses the same ID.
5. Export the exact decision bytes. Inspect the project, task, command, scope, source fingerprint, predecessors and any previous attempt. Verify the actual source before signing. Use the **approval** ID here.

   ```sh
   node bin/cli.js review "$POLICY" "$APPROVAL_ID" approve > decision.json
   ```

   On the reviewer's machine, sign the reviewed file without changing formatting or line endings. With the guided reviewer, run `node reviewer.js decision.json` instead of the OpenSSL command below:

   ```sh
   openssl pkeyutl -sign -rawin -inkey reviewer.pem -in decision.json -out decision.sig
   ```

   Return the signature only. Import it on the runtime host:

   ```sh
   node bin/cli.js review "$POLICY" "$APPROVAL_ID" approve decision.sig
   ```

   For refusal or revocation use `reject` or `revoke` for both export and import and sign the new bytes. Revocation stops further use; it cannot undo effects already performed. Each execution consumes one grant.
6. Call `run_command` with the same `{id,task}`. Inspect `get_workflow_status` and `validate_handoff` with `{"id":"<workflow UUID>"}`. A zero exit is evidence only for that configured check. A passing final check returns `ready-for-human-review` and `changes`, never permission to integrate. `review_handoff` remains a separate, stateless consistency check. `emit_structured_output` requires nonempty `objective`, `context`, `decisions`, `artifacts`, `risks` and `nextSteps` strings and always labels the report unverified.

## Guided review without OpenSSL

The [standalone reviewer](../examples/reviewer.js) needs only Node.js 22.12+ and an interactive POSIX terminal. Use a trusted, separately verified copy on the reviewer's device. Keep the device and its files inaccessible to the model, runtime and project. Do not run a signer supplied by a proposed change. The reviewer never connects to MCP or opens the project.

1. **Reviewer, once:** copy `reviewer.js` to a private directory outside any checkout. Run `node reviewer.js init`. The script creates `~/.adf-reviewer/` with a dedicated Ed25519 key pair. The private `reviewer.pem` is an unencrypted file restricted to its owner; use a protected account and storage. Existing keys are never replaced. Send only `reviewer.pub` to the operator to configure `approver`. For existing keys or hardware-backed signing, keep the original detached workflow.
2. **Operator:** request a decision and export the chosen action. Use the approval ID, not the workflow ID. Replace `approve` with `reject` or `revoke` when appropriate. Transfer the file unchanged using a private channel; it contains project metadata.

   ```sh
   node bin/cli.js review "$POLICY" "$APPROVAL_ID" approve > decision.json
   ```

3. **Reviewer:** run `node reviewer.js decision.json`. Review the full decision, project, task, revision, command, prior attempt and scope. For delegation, check the outgoing context and model. For updates, check the version change, destination and integrity. Compare the proposed inputs with a trusted copy independently. Non-ASCII and control characters are escaped for display; the signature covers the original bytes. The export does not contain a source diff.
4. **Choose:** type the displayed decision word and digest prefix only if both the action and the decision match your intent. Enter alone cancels without signing. To change the decision, cancel and ask the operator for a different export. If the file changes during review, stop and start again. Return only the new `decision.json.sig` to the operator. Never reuse an old signature file after cancellation.
5. **Operator:** import the detached signature using the **same** decision and ID. For example:

   ```sh
   node bin/cli.js review "$POLICY" "$APPROVAL_ID" approve decision.json.sig
   ```

   Require the returned `approved`, `rejected` or `revoked` state. For a workflow, confirm it via `get_workflow_status` after reconnecting. Signing locally does not change runtime state. A wrong key, altered scope, repeated import or stale request does not grant permission. Check the public key and current state; request a fresh attempt or create a new workflow if the policy or inputs changed. Revocation cannot undo previous effects.

The local `approval/decide` line measures time to a signed decision, including a signed refusal. It does not count runtime acceptance. For a local acceptance check, compare successful imports with attempted imports separately from cancellations. No reviewer telemetry is uploaded. On Linux, `node --test --test-name-pattern='offline reviewer' test/runtime.test.js` exercises a disposable reviewer terminal using util-linux `script`, ephemeral keys and a simulated update registry.

## Delegation and recovery

Add an optional policy field `opencode` with `executable` (absolute path to a trusted OpenCode V2 executable), `model` (`provider/model`) and, if needed, `credentialEnv` (the name of one provider environment variable ending in `_API_KEY`). The operator is responsible for provider access, cost and machine-wide configuration. The adapter uses `opencode --standalone run --format json --title … --model …` with a disposable home, tool denials and a JSON request on stdin. The signed decision shows the exact arguments in `request.action.args`. The answer must be one JSON object with a six-field `report` and `edits` containing `{file,text}` replacements. Invalid, truncated or repeated answers fail closed.

### Named adapters and availability

Instead of only `opencode`, name one or more adapters and select one explicitly per agent task:

```json
{
  "opencode": { "executable": "/absolute/path/to/opencode", "model": "provider/model", "files": ["csv.js"] },
  "adapters": {
    "oc2": { "family": "opencode", "executable": "/absolute/path/to/opencode", "model": "provider/model" }
  }
}
```

Each adapter declares `family` (`opencode` or `codex`), `executable`, `model`, and optionally `credentialEnv`, `files`, `maxContextBytes` and `maxOutputTokens`. A task selects its adapter with `"adapter": "oc2"`. With a single adapter, or the legacy `opencode` block, no selection is needed; with more than one, an agent task must declare its adapter. No adapter or account is ever chosen implicitly, and the adapter name, family, model, arguments, permissions and limits are part of the signed decision.

Call `check_adapter` (read-only) to verify a configured adapter before deciding. It runs only `--version` for the policy-defined executable in a clean, disposable environment and reports the version, whether the configured credential variable exists (never its value), permissions and limits. It never contacts a provider. A missing adapter executable no longer prevents the server from starting: it is reported as unavailable and the executable is re-checked against the project immediately before every run.

### Codex is not supported for real use

The `codex` adapter family ships **contract-only**. Its documented controls (read-only sandbox, `--ask-for-approval never`, disabled shell and web search, `--ephemeral`, an isolated `CODEX_HOME` and an explicit `CODEX_API_KEY`) do not prevent the agent from reading host files accessible to the operator, so its isolation is not equivalent to OpenCode's proposal-only profile. Delegation to Codex is refused at workflow creation and at dispatch with guidance, and nothing re-routes the task to another adapter. The contract is exercised only by simulated executables; see [the decision record](research/adf-26/decisions.md). Do not configure a Codex adapter for real work until a verified smoke test is recorded.

**Upgrade from 2.2.0 or earlier before delegating.** With those adapters, OpenCode 2.4.2 sends the assignment a second time to generate a session title, possibly to a model the policy does not name. See the [evidence](https://github.com/alfredo-petri/ai-dev-framework/blob/master/docs/research/adf-25/report.md).

### Limits and usage

| Limit | Where |
| --- | --- |
| Duration | `timeoutMs` stops the whole process group |
| Attempts | One signature per attempt; nothing is retried without a new one |
| Output | `maxOutputTokens` per adapter (optional) caps each model response |
| Input | `maxContextBytes` per adapter |
| Stop | Disconnect or cancel the request. `cancel_workflow` also invalidates the workflow |

These limits do not set a spending cap. OpenCode can continue a truncated answer up to two times and can retry a failed provider request within one attempt, so set a limit in the provider account as well. A truncated answer is never accepted.

`get_workflow_status` shows `usage` for the latest attempt of each task: steps, input, output, reasoning and cache tokens, and `cost` in US dollars as calculated by OpenCode. Missing usage is left out. `cost` is null when OpenCode reports 0, because it does the same for a model without a price. Interrupted attempts can consume tokens that are not reported.

### Try a delegation end to end

`node examples/delegate.js` runs one assignment, then two independent ones with a planned failure, a retry of only the failed part and a combined check. It uses synthetic CSV data and a disposable home.

| Command | What is real |
| --- | --- |
| `node examples/delegate.js` | The runtime and signatures. The adapter is simulated. |
| `… --opencode /path/to/opencode` | Also the OpenCode process. The provider is a local fake. |
| `… --opencode /path/to/opencode --model PROVIDER/MODEL --credential-env NAME_API_KEY --approver reviewer.pub --max-output-tokens 2000` | Also the provider. **This can cost money.** |

The first two sign with a temporary test key. The third sends three assignments to the provider and pauses before each attempt and the final check until your reviewer signs the exported decision. Anything other than `signed` stops it. The credential stays in the environment of that process. If a real answer fails its check, the run stops and reports it; the example does not keep trying. The report separates simulated, local and real results and never integrates the files.

### Choose what leaves the project

**Version matters:** the 2.0.0 runtime sends every policy file to the adapter. For the following behavior switch to 2.1.0 or later, reconnect and create a new workflow. Old approvals do not transfer. A policy without `opencode.files` now permits **only the task's explicit write targets** as inputs. It cannot grant extra reads. An empty adapter list permits no files.

Example policy fragment (both files must also be in the project's top-level `files`):

```json
{
  "opencode": {
    "executable": "/absolute/path/to/opencode",
    "model": "provider/model",
    "files": ["csv.js", "schema.txt"],
    "maxContextBytes": 32768
  }
}
```

In `create_workflow`, declare each existing write target once in `files` and each additional input once in `readFiles`. The lists must not overlap. An adapter allowlist limits both lists; it does not automatically add files. For example:

```json
{"id":"encode","owner":"developer","agent":true,"check":"csv","files":["csv.js"],"readFiles":["schema.txt"],"acceptance":"Match the declared column order"}
```

1. Put required predecessor IDs in `after`. Only the named files are sent, including the latest verified ancestor replacements for those files. Dependency edges alone do not share files. The adapter receives one assignment and optional role guidance, not the entire plan. Keep acceptance text free of unrelated data.
2. Before signing, inspect `request.action.context`: `writable`, `readOnly`, the selected file bytes (`fileBytes`), all local candidate file bytes (`projectBytes`), and `bytes`, `maxBytes` and `inputDigest` for the complete UTF-8 stdin frame, including its newline. The digest is SHA-256. Check the model and executable in `adapter` and the broader local `verifierFiles` separately. The full project snapshot remains available to the trusted local check. The agent may propose edits only to `writable`.
3. The default input limit is 65,536 bytes (configurable from 1 to 524,288). An oversized frame is rejected before a grant is created; reduce the scope and submit a revised workflow. If the adapter returns `{"needsContext":true}`, the attempt fails. Review which files are missing, amend the policy if needed, reconnect after a policy change and obtain fresh approvals on a new workflow. A retry cannot expand the grant.

For a local `context/scope` check, compare `fileBytes / projectBytes` when the denominator is nonzero. These are proposed file bytes, not measured provider traffic or tokens. `node --test --test-name-pattern='parallel OpenCode|delegated reads' test/runtime.test.js` captures synthetic adapter input, checks for unexpected files across retry and reconnect, and verifies a byte-limit refusal. Do not retain raw inputs in telemetry.

### Parallel CSV example

For example, extend the [CSV plan](workflows.md#plan) with `check` on every task (operator-defined check names), `agent:true` on `select` and `encode`, and optionally `role:"ai-df-subagent-refactor-engineer"` or another exact bundled subagent ID. Declare only the existing files that task may replace. Use a final **command** task `verify` depending on both to compare the combined output against the expected CSV. All branches must converge into one final check.

```mermaid
flowchart LR
  Plan --> A[Signed selection]
  Plan --> B[Signed encoding]
  A --> C[Verified proposal]
  B --> D[Verified proposal]
  C --> E[Signed combined check]
  D --> E
  E --> F[Human review]
```

Request and sign each eligible action. `dispatch_subagent` takes `{id,task}` for one assignment. `resume_workflow` takes `{id}` and consumes already approved work with `parallel` slots (1 by default, maximum 8). Each verifier runs in a fresh detached Git worktree seeded only with the approved snapshot and validated replacements. The adapter cannot select commands or supply arbitrary paths. As in the [R14 study](research/adf-3/benchmark.md), role guidance is distinct from process supervision. A running process or a model's success claim is never a passing test.

After a failed encoding, request a fresh decision for that task. The passed selection remains valid. If the combined check exposes a bad proposal, revoke the affected grant, redo that assignment and request a new combined check. Changing approved source bytes makes the plan stale. A different policy or runtime version requires a new workflow. `cancel_workflow` takes `{id}` and is terminal. Disconnecting aborts live work; after an abrupt exit the next connection marks attempts whose coordinator is gone as interrupted. Inspect possible partial effects before approving another attempt. Never infer exactly-once external effects from a process exit.

## Framework updates

`search_update` with `{}` contacts the official npm registry only on request. To enable installation, add `updates` to the operator policy:

```json
{"updates":{"prefix":"/absolute/existing/user-owned/prefix","npm":"/absolute/path/to/npm"}}
```

Compare `running`, `global` (package at the configured prefix, or null), `target`, `latest` and `releaseNotes`. A prefix is independent of the npm cache used by `npx`. If `restartRequired` is true, the target is current: reconnect to it instead of reinstalling. If `downgrade` is true, stop. Otherwise, when `available` is true and installation is needed:

1. Call `request_approval` with `{"update":"X.Y.Z"}` using the exact stable candidate. Review and sign as above. The package name, npm executable, prefix, versions and tarball integrity are part of the request.
2. Call `update_framework` with `{"approvalId":"<approval UUID>"}`. The runtime rechecks npm and the target, verifies the archive against the approved SHA-512 integrity, installs it with lifecycle scripts disabled and checks the installed MCP module. npm resolves transitive dependencies.
3. Inspect the result. A successful installation does not replace a running process or rewrite an `npx` pin. Select the returned `cli` with the same server arguments or adjust the pin, reconnect and verify `running`. An interrupted update can be partially applied. Inspect the reported phase and target before requesting a fresh approval.

## State and trust boundary

SQLite state lives in `~/.adf-runtime/<project digest>/state.sqlite`. It includes plans, signatures, attempts, reports and accepted file replacements; protect it as project data. `review POLICY metrics` prints aggregated daily counts and cumulative milliseconds by operation, outcome and package version. The runtime retains 30 days of these local metrics during use and sends none externally. Each dispatch records one `adapter/dispatch` row whose outcome is a fixed `family/result` label (`verified`, `verifier-failed`, `contract`, `timeout`, `cancelled`, `auth`, `unavailable`, `refused` or `execution`); no adapter name, model or path is stored. Workflow records remain until the operator removes that project's state while disconnected. After a host crash, reconcile any residual `attempt-*` directory or `~/.adf-runtime/install.lock` with running processes before removing it.

Trust the OS account, policy, executables, configuration, npm installation and state directory. Keep them outside agent write access. The runtime controls its own actions, not other tools on the host. A Git worktree separates files, **not** OS permissions. Only configure trusted verifiers that safely handle untrusted data; use independently sandboxed executables for builds or arbitrary code. No shell strings are accepted from MCP. Commands have a timeout and a 256 KiB combined output limit. The framework has no general rollback mechanism for host effects.

`node --test test/runtime.test.js` runs a real stdio client, SQLite, independent test signatures, Git and local npm installations in disposable homes. A protocol fixture replaces the model and a local archive replaces the registry. `ADF_E2E_OPENCODE=/path/to/opencode node --test test/delegate.test.js` adds the real OpenCode process with a fake local provider. Neither tests a live model's behavior or availability.
