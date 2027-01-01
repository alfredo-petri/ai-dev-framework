const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const pkg = require('../package.json');

// An absent version is different from an unavailable registry. Never adopt an
// existing artifact unless its published source commit matches the release.
function reconcile({ sha, version, registry, tag, release }) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid source revision');
  if (registry.status !== 200 && registry.status !== 404) throw new Error('Registry unavailable');
  if (registry.status === 200 &&
      (registry.body?.name !== pkg.name || registry.body.version !== version || registry.body.gitHead !== sha)) {
    throw new Error('Unverified npm artifact; stop and inspect its provenance');
  }
  if (tag && tag !== sha) throw new Error('Tag points to a different commit');
  if (release && !tag) throw new Error('Release without a matching tag');
  if (registry.status === 404 && (tag || release)) throw new Error('Missing npm artifact for existing tag');
  return { publish: registry.status === 404, tag: !tag, release: !release };
}

async function lookup(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (response.status === 404) return { status: 404 };
  if (!response.ok) throw new Error(`Release metadata unavailable: HTTP ${response.status}`);
  return { status: response.status, body: await response.json() };
}

// npm accepts an upload minutes before serving it, and metadata can precede the
// tarball. Wait only for "not there yet": any other failure stops the release.
async function settle(check, { timeoutMs = 900000, intervalMs = 15000, now = Date.now, sleep = delay } = {}) {
  const deadline = now() + timeoutMs;
  for (;;) {
    const result = await check();
    if (result.status !== 404 || now() + intervalMs > deadline) return result;
    await sleep(intervalMs);
  }
}

async function served(url) {
  const registry = await lookup(url);
  if (registry.status === 404) return registry;
  const tarball = await fetch(registry.body.dist.tarball, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
  if (tarball.status === 404) return { status: 404 };
  if (!tarball.ok) throw new Error(`Package tarball unavailable: HTTP ${tarball.status}`);
  return registry;
}

async function main() {
  const { GITHUB_SHA: sha, GITHUB_REPOSITORY: repo, GITHUB_OUTPUT: out, GH_TOKEN } = process.env;
  const { version } = pkg;
  const tagName = `v${version}`;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  if (!/^\d+\.\d+\.\d+$/.test(version) || git('rev-parse', 'HEAD') !== sha ||
      git('log', '-1', '--format=%s') !== `chore(release): ${tagName}`) {
    throw new Error('Release subject, version and checkout must match exactly');
  }
  const notes = fs.readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).filter(s => s.startsWith(`${tagName}\n`));
  if (notes.length !== 1 || !notes[0].slice(tagName.length).trim() || !fs.readFileSync('README.md', 'utf8').trim()) {
    throw new Error('Missing README or unique version notes');
  }
  const verifying = process.argv.includes('--verify-npm');
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${version}`;
  const registry = verifying ? await settle(() => served(url)) : await lookup(url);
  const refs = git('ls-remote', '--tags', 'origin', `refs/tags/${tagName}`, `refs/tags/${tagName}^{}`);
  const tag = refs && refs.split('\n').at(-1).split(/\s/)[0];
  const result = await lookup(`https://api.github.com/repos/${repo}/releases/tags/${tagName}`,
    { Authorization: `Bearer ${GH_TOKEN}` });
  const actions = reconcile({ sha, version, registry, tag, release: result.status === 200 });
  if (verifying && actions.publish) throw new Error('Registry has not confirmed publication');
  fs.writeFileSync(`${process.env.RUNNER_TEMP}/adf-notes.md`, notes[0].slice(tagName.length).trim());
  for (const [key, value] of Object.entries({ ...actions, tagName })) fs.appendFileSync(out, `${key}=${value}\n`);
}

module.exports = { reconcile, settle };
if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
