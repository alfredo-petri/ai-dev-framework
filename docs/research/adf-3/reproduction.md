# Reproduction guide — one CSV request

Use this guide with the [comparison and evidence index](benchmark.md). The subject is an engineering workflow around a synthetic report; none of the reference projects is expected to implement a CSV exporter. The baseline CLI and the shared fixture can be exercised locally. The seven upstream procedures are **source walkthroughs**: do not install, import, or run their code or hooks.

## Request and checkpoint inputs

> Export only `ready` records as UTF-8 CSV with LF line endings and the exact header `id,description,total`. Sort by numeric `id` ascending. Preserve `total` as a two-decimal string. Omit `status` from the output. A description containing a comma or a double quote must be quoted, with interior quotes doubled.

| id | description | total | status |
|---:|---|---:|---|
| 20 | `Gift, "blue"` | `12.50` | `ready` |
| 30 | `Held item` | `9.99` | `held` |
| 10 | `Plain item` | `4.00` | `ready` |

Expected output (including a final LF):

```csv
id,description,total
10,Plain item,4.00
20,"Gift, ""blue""",12.50
```

| Checkpoint | Input and action | Expected artifact, decision, and next step |
|---|---|---|
| C1 — Contract | Give the owner the request, three input rows, and exact output. | Contract records filter, order, fixed columns, encoding, formatting and escape rule. Owner confirms it before the plan is considered. |
| C2 — Refusal | Plan `P1`: “Sort all records, project the three columns, then serialize.” Owner declines: “The plan omits the `ready` filter.” | Retain the refusal and its reason against `P1`; no worker or implementation starts. Resume at plan revision. |
| C3 — Correction | Plan `P2`: “Select `ready` records and sort by numeric ID; independently define serialization and escaping for the agreed columns; integrate and compare exact output.” Owner approves `P2`. | Record the approval against `P2`, then proceed. `P1` remains rejected. |
| C4 — Failed check | Candidate output uses `20,Gift, "blue",12.50` as line 3. Compare candidate bytes with the contract. | The check fails on line 3. Keep filter and ordering evidence, assign the failure to serialization, and block review completion. |
| C5 — Retest and review | Replace line 3 with the contract's escaped row and rerun the same check. | Review packet contains the approved revision, both check results, exact output and the retained refusal. The owner records final review; rerun the gate if the artifact changes. |

The decisions in C1–C5 are scripted fixture inputs and expected review records. They are not records of an actual maintainer acting in a reference product.

## Local fixture observation

Run the following with Python 3 in an empty scratch directory. It uses the standard library and two static candidate artifacts; it is an oracle for the benchmark, not an exporter or a product integration test.

```python
import csv
from io import StringIO

source = [
    (20, 'Gift, "blue"', "12.50", "ready"),
    (30, "Held item", "9.99", "held"),
    (10, "Plain item", "4.00", "ready"),
]
expected = b'id,description,total\n10,Plain item,4.00\n20,"Gift, ""blue""",12.50\n'
broken = b'id,description,total\n10,Plain item,4.00\n20,Gift, "blue",12.50\n'
corrected = b'id,description,total\n10,Plain item,4.00\n20,"Gift, ""blue""",12.50\n'

parsed = list(csv.reader(StringIO(expected.decode("utf-8"), newline="")))
assert parsed[0] == ["id", "description", "total"]
assert parsed[1:] == [
    [str(row_id), description, total]
    for row_id, description, total, status in sorted(source)
    if status == "ready"
]
assert corrected == expected
assert broken.splitlines()[:2] == expected.splitlines()[:2]
assert broken.splitlines()[2] != expected.splitlines()[2]
print("C4: FAIL — line 3 differs; C5 retest: PASS — exact bytes")
```

**Observed (CSV-O):** Python 3.14.4 on Linux x86_64 printed `C4: FAIL — line 3 differs; C5 retest: PASS — exact bytes`. The snippet exits successfully because failure of the broken candidate is the expected observation. It does not verify plan enforcement, worker assignment, or any exporter implementation.

## Baseline CLI observation

Prerequisites: a local ADF checkout at `b8a108d153a7067eac866430ded77545b03d2e36`, Node.js ≥18, Python 3, and a filesystem that supports symlinks. This reads the first-party baseline and uses a disposable home and project; no real client, global install, or online update is needed. Run from the baseline checkout.

```python
from pathlib import Path
import shutil
import subprocess
import tempfile

cli = Path("bin/cli.js").resolve(strict=True)
node = shutil.which("node")
assert node is not None
name = "ai-df-skill-read-project-context"
with tempfile.TemporaryDirectory(prefix="adf3-base-") as folder:
    root = Path(folder)
    home, project = root / "home", root / "project"
    (home / ".config/opencode").mkdir(parents=True)
    project.mkdir()
    env = {
        "HOME": str(home),
        "XDG_CONFIG_HOME": str(home / ".config"),
        "PATH": "/usr/bin:/bin",
        "NO_COLOR": "1",
    }

    def run(*args):
        return subprocess.check_output(
            [node, str(cli), *args], cwd=project, env=env, text=True
        )

    run("install")
    run("link", "opencode")
    run("link", "codex")
    canonical = home / ".agents/skills" / name / "SKILL.md"
    links = [home / suffix / name for suffix in (
        ".config/opencode/skills", ".codex/skills"
    )]
    assert len(list((home / ".agents/skills").glob("*/SKILL.md"))) == 27
    assert all(link.is_symlink() and link.resolve() == canonical.parent for link in links)

    rule = project / ".cursor/rules/ai-dev-framework.mdc"
    rule.parent.mkdir(parents=True)
    rule.write_text("fixture-only note\n", encoding="utf-8")
    run("inject", "cursor")
    assert "fixture-only note" not in rule.read_text(encoding="utf-8")
    assert "Installed: v1.9.1" in run("check-update", "--offline")

    canonical.unlink()
    assert "Update complete (offline)" in run("update", "--offline")
    assert canonical.is_file()
    run("uninstall")
    assert not canonical.exists() and all(not link.is_symlink() for link in links)
    assert not (home / ".ai-dev-framework").exists() and rule.is_file()
    print("27 wrappers; two sampled symlinks; offline repair; project rule remains")
```

**Observed (B-O):** Linux x86_64, Node `v27.0.0-alpha.0.1.1`, Python 3.14.4: 27 canonical wrappers; both sampled links resolved to the canonical skill; Cursor injection replaced the fixture note; offline check reported v1.9.1; offline reapply recreated the deleted wrapper; CLI uninstall removed the sampled links, wrapper, and framework home but left the generated project rule. The scratch directory was then removed. Client loading, workflow approval, online update and other platforms remain **Not verified**. The [baseline feature workflow](benchmark.md#evidence-index) maps C1–C3 to contract and explicit approval instructions and calls for testing and review at C4–C5; those instructions were inspected, not run.

## Reference source walkthroughs

For each row, open the pinned files by evidence ID from the [benchmark](benchmark.md#evidence-index), compare them to the numbered fixture checkpoints, and check the specified source condition. A browser or text reader with public GitHub access suffices; the runtime and client column describes what a future, separately authorized product run would need, not what was installed here. Use the pinned manifest for any additional dependencies and avoid substituting a package's current version.

| ID / checkpoints | Runtime and client boundary | Exact source inspection and expected evidence | Not verified / needed to close the gap |
|---|---|---|---|
| R01 / C1–C3, C5 review | Node ≥26; stdio MCP client and dashboard review surface; platform/client version not tested. | Open `1-C`. Trace `request` with a path to `P1`, read status by approval ID, and locate the dashboard actions for rejection and approval. Check that pending deletion is refused and use a distinct corrected-plan request for `P2` in the paper walkthrough. Then read the `1-T` discovery/error cases and compare their assertions with the review path. | Observe the dashboard's decision and feedback over stdio with an actual client; confirm corrected version review and persisted state after restart. C4 execution is outside the selected slice. |
| R02 / before C1, reload before C3 if context changes | Python ≥3.10; FastMCP, configured catalog; a local or remote MCP consumer. | In `2-C`, locate `search_skills(query)` and `load_skill(skill_id)`. Use the paper query `CSV export contract` and a fictional `csv-contract` record: first expect metadata and then instructions and a path when loading the selected ID. Check `2-T` for distinct local/remote tool counts and remote-only resource file access. | Real ranking and activation need a configured fixture catalog and client. Workflow refusal, test execution, and final review are outside this slice. |
| R03 / distribution prerequisite to C1 and repair before loading | Node ≥22.20.0, pnpm manifest; filesystem and target agent selection; evaluate links on a symlink-capable OS. | In `3-C`, trace a fictional `csv-contract` install to canonical storage and target path in symlink mode, then contrast copy behavior. Read `3-T` for the dangling-link replacement and category/copy guards. Read `3-D` and `3-U` to identify lock metadata and the refresh branch for the chosen layout. | Real client loading, permissions and partially failed refresh across layouts need a disposable target and installation run. C2–C5 workflow actions are outside the slice. |
| R04 / context at C1 and scope for C3 | Node ≥24; target host with a descriptor, e.g. OpenCode; no live-client requirement for reading the installer. | Open `4-D` and locate project/home layout and sandbox declaration. In `4-C`, trace the descriptor-driven install dispatch. In `4-T`, compare the emitted agent artifact against the independent expected output, including grant precedence and deliberately wrong output cases. Apply that comparison on paper to the two CSV assignment scopes. | Effective isolation, read-only behavior in a running host, and interrupted-install restore require runtime observation. C2 and C4–C5 are outside the inspected installer slice. |
| R05 / rendering context for C1 and revised planning at C3 | Python ≥3.11 and the pinned renderer's Jinja dependency; host reads the rendered skill, no MCP claim. | In `5-T`, read the invocation-precedence case from its setup through rendered output and unchanged persisted value; map an invocation-only `ready` criterion to that separation on paper. Read the invalid-invocation and corrupt-generation assertions and find validation/publication code in `5-C`. | Rendering, activation and persistent-config migration were not executed. Render validation is not the C4 CSV check; C2 and C5 approval are outside this slice. |
| R06 / C1 plus documentary return to C3 and C5 | Python ≥3.11 for catalog tooling; Markdown template inspection independent of client. | Use `6-D` to place the fixture in an independently testable story with a measurable byte-level acceptance condition. Read `6-T` for source precedence and rejection of unknown catalog schema versions, and cross-check the field contract in `6-C`. Treat catalog failures as catalog evidence only. | Real CLI/agent behavior, approval enforcement, catalog migrations and CSV verification need separate runs. C2 and C4 are outside the inspected slice. |
| R14 / C2–C5, after C1 contract | Node ≥18 for the JS runner; Git worktrees and tmux for execution; role instructions depend on the client's orchestration support. | Read `14-D` for route selection, step-to-role mapping and ownership. In `14-C`, follow worker plan → launched panes → snapshot and trace the setup cleanup path. Match the two partial-failure assertions in `14-T` to cleanup of created versus pre-existing resources. Use the following paper replay for C2–C5. | No workers or tmux run: application-test failure, resumption and human sign-off are fixture requirements, not observed executor features. |

## R14 orchestration walkthrough

This diagram is the proposed CSV replay, not an upstream process trace. The two fronts may overlap because both consume the stable contract, and neither requires the other's work product before synthesis.

```mermaid
flowchart TD
    C["C1: confirm CSV contract"] --> P1["Planner submits P1"]
    P1 --> R["C2: owner rejects missing filter"]
    R --> P2["Planner submits P2"]
    P2 --> A["C3: owner approves P2"]
    A --> F["Front A: filter and sort"]
    A --> S["Front B: serialize and escape"]
    F --> I["Synthesis: combine handoffs"]
    S --> I
    I --> T{"Exact CSV check"}
    T -->|C4 fails on line 3| S
    T -->|C5 passes| H["Owner reviews contract, evidence and output"]
    H --> D["Record final review decision"]
```

| Stage / role | Input and dependency | Output | Stop or resume rule |
|---|---|---|---|
| Planner + owner, C1–C3 | Request, fixture and contract; owner sees the exact plan revision. | Rejected `P1` with reason, approved `P2` with two explicit assignments. | No assignment on rejection or uncertain approval; revise and resubmit. |
| Front A — selection and ordering | `P2`, contract and three rows; no dependency on Front B. | Ordered IDs `10,20`, exclusion of ID `30`, projected values for handoff. | Stop if filter or sort interpretation conflicts with the contract; return to the owner if the contract changes. |
| Front B — serialization and escaping | `P2`, contract and a representative quoted field; no dependency on Front A until synthesis. | Header, formatting rule and escaping example with an artifact revision. | On a C4 quoting failure, revise only this handoff; retain Front A's evidence if its inputs are unchanged. |
| Integrator + reviewer, C4 | Both current handoffs and the expected fixture. | Candidate output and exact comparison with failure location; report against candidate revision. | Block completion on missing handoff, conflicting assumptions or failed check. After a correction, rebuild the candidate and rerun the same comparison. |
| Owner, C5 | Approved plan, rejection history, both handoffs and a passing check for the current artifact. | Explicit review decision. | Withhold sign-off on stale or missing evidence; resume at the affected checkpoint. |

Use **one agent** when the fixture is small enough that coordination costs more than the split; preserve the separate human gate. Use **sequence** when downstream work needs an unsettled schema or another front's artifact. Use **independent fronts plus synthesis** only once the contract is fixed and the assignments and outputs do not overlap.

`14-D` describes intent-based role routing, deduplication and a bounded chain, coordination patterns and human checkpoints. `14-C` creates worktree/branch plans and per-worker task, status and handoff paths; it starts panes and reports status, with cleanup on partial setup failure. `14-T` inspects setup rollback and preserves pre-existing resources in the asserted scenarios. None of these are evidence that a completed pane passed the CSV check or can merge. The [orchestration decision](decisions.md#d06--orchestration-ownership) maps these patterns to client, server and maintainer responsibilities.
