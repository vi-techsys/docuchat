/**
 * MCP (Model Context Protocol) for DocuChat
 *
 * This module provides both MCP server and client implementations:
 * - Server: Allows external clients (Claude Desktop, Cursor, etc.) to interact with DocuChat
 * - Client: Allows DocuChat agent to connect to external MCP servers and use their tools
 *
 * Server entry points:
 * - mountMCPTransport() - Mount the MCP endpoint on Express app
 * - createMCPHandler() - Get the request handler
 * - setMcpUserId() - Set authenticated user context
 *
 * Client entry points:
 * - createMCPClient() - Create a client connection to an MCP server
 * - discoverExternalTools() - Discover tools from an MCP server
 * - callExternalTool() - Execute a tool on an MCP server
 * - closeMCPClient() - Close a specific client connection
 * - closeAllMCPClients() - Close all client connections
 */

export { mountMCPTransport } from './transport.js';
export { createMCPHandler, setMcpUserId, clearMcpUserId, getCurrentUserId } from './server.js';
export { textResponse, errorResponse } from './utils.js';

export {
  createMCPClient,
  discoverExternalTools,
  callExternalTool,
  closeMCPClient,
  closeAllMCPClients,
  getActiveMCPServers,
} from './client.js';

export type { MCPTool } from './client.js';
