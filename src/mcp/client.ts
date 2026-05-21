import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StreamableHTTPClientTransport
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { customLogger } from '../lib/logger';

// Store active MCP client connections
const activeClients = new Map<string, Client>();

export async function createMCPClient(serverUrl: string): Promise<Client> {
  // Check if client already exists for this server
  if (activeClients.has(serverUrl)) {
    return activeClients.get(serverUrl)!;
  }

  const client = new Client({
    name: 'docuchat-agent',
    version: '1.0.0',
  }, {
    capabilities: {},
  });

  const transport = new StreamableHTTPClientTransport(
    new URL(serverUrl)
  );

  await client.connect(transport);

  // Store the client for reuse
  activeClients.set(serverUrl, client);

  customLogger.info('MCP client connected', { serverUrl });

  return client;
}

export interface MCPTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: any;
  };
  _mcpClient?: Client;
  _mcpToolName?: string;
  _serverUrl?: string;
}

export async function discoverExternalTools(
  serverUrl: string
): Promise<MCPTool[]> {
  const client = await createMCPClient(serverUrl);

  try {
    const { tools } = await client.listTools();

    customLogger.info('Discovered MCP tools', {
      server: serverUrl,
      toolCount: tools.length,
      tools: tools.map(t => t.name),
    });

    // Convert MCP tool schemas to OpenAI function format
    // so our agent executor can use them
    return tools.map(tool => ({
      type: 'function' as const,
      function: {
        name: `mcp_${tool.name}`,
        description: tool.description || '',
        parameters: tool.inputSchema,
      },
      // Store reference for execution
      _mcpClient: client,
      _mcpToolName: tool.name,
      _serverUrl: serverUrl,
    }));
  } catch (error) {
    customLogger.error('Failed to discover MCP tools', {
      server: serverUrl,
      error: (error as Error).message,
    });
    return [];
  }
}

export async function callExternalTool(
  client: Client,
  toolName: string,
  args: any
): Promise<any> {
  const result = await client.callTool({
    name: toolName,
    arguments: args,
  });

  // Extract text content from MCP response
  const textContent = result.content
    .filter((c: any) => c.type === 'text')
    .map((c: any) => c.text)
    .join('\n');

  return textContent;
}

export async function closeMCPClient(serverUrl: string): Promise<void> {
  const client = activeClients.get(serverUrl);
  if (client) {
    await client.close();
    activeClients.delete(serverUrl);
    customLogger.info('MCP client closed', { serverUrl });
  }
}

export async function closeAllMCPClients(): Promise<void> {
  const closePromises = Array.from(activeClients.entries()).map(
    async ([serverUrl, client]) => {
      await client.close();
      customLogger.info('MCP client closed', { serverUrl });
    }
  );
  
  await Promise.all(closePromises);
  activeClients.clear();
}

export function getActiveMCPServers(): string[] {
  return Array.from(activeClients.keys());
}
