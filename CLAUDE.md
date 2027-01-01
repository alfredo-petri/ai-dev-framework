# ai-dev-framework — Project Rules

## Release flow

Every change that warrants a new npm version MUST follow this sequence. Never skip steps.

### 1. Bump version in package.json

```bash
npm version patch --no-git-tag-version   # fixes, docs or CI
npm version minor --no-git-tag-version   # new capabilities
npm version major --no-git-tag-version   # breaking changes
```

### 2. Add CHANGELOG.md entry for the new version

The entry MUST match the version in `package.json` exactly:

```markdown
## v1.3.1

### MCP
- description of change
```

If no CHANGELOG entry exists for the current version, the `npm-publish` Action will fail and block the release.

### 3. Commit and push

```bash
git add package.json package-lock.json CHANGELOG.md
git commit -m "chore(release): vX.Y.Z"
git push
```

The `npm-publish` GitHub Action triggers automatically on push to `master` and publishes to npm if all checks pass.

### Rules

- Never run `npm publish` manually
- Never push to `master` with a bumped version without a CHANGELOG entry
- README.md must never be empty — Action validates this before publishing
- Commit message for release: `chore(release): vX.Y.Z`

---

## What to update on each change type

| Change | package.json | CHANGELOG | README |
|--------|-------------|-----------|--------|
| New skill / agent / sub-agent | `minor` | required | update catalog and prompt counts |
| New MCP capability | `minor` | required | add an example and document permissions |
| Bug fix | `patch` | required | only if behavior visible to user |
| Docs only | `patch` | required | yes |
| GitHub Actions / CI | `patch` | required | add to CI section if user-facing |

---

## Catalog contract

Edit `SKILL_WRAPPERS` in `bin/catalog.js`. Every ID must resolve to the same content through `load_skill` and `prompts/get`. Update counts in README, CHANGELOG, contract tests and package CI together. Client presentation is not part of the wire contract.
