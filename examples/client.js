const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

async function withClient(run, options = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve(__dirname, '../bin/cli.js'), 'mcp'],
    ...options,
  });
  const client = new Client({ name: 'adf-example', version: '1.0.0' });
  try {
    await client.connect(transport);
    const call = async (name, args) => {
      const result = await client.callTool({ name, arguments: args });
      if (result.isError) throw new Error(result.content[0].text);
      return result.structuredContent;
    };
    return await run(call, client);
  } finally {
    await client.close();
  }
}
module.exports = { withClient };
