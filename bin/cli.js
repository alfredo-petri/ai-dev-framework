#!/usr/bin/env node

const { version } = require('../package.json');
const usage = `Configure your MCP client to run:
  npx -y @alfredo-petri/ai-dev-framework@${version} mcp

  mcp [--runtime POLICY]                         Start the stdio server
  review POLICY ID [approve|reject|revoke] [SIGNATURE]
  review POLICY metrics

Migration: https://github.com/alfredo-petri/ai-dev-framework/blob/v${version}/docs/migration.md`;

async function main(command, ...args) {
  if (!command || command === '--help' || command === '-h') return console.log(usage);
  if (command !== 'mcp' && command !== 'review') throw new Error(`Unsupported command. ${usage}`);
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Use Node.js 22.12 or later.');
  if (command === 'review') return require('./runtime/store').review(...args);
  if (args.length && (args.length !== 2 || args[0] !== '--runtime' || !args[1])) {
    throw new Error('Usage: mcp [--runtime POLICY]');
  }
  await require('./mcp').start(args[1]);
}

main(...process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
