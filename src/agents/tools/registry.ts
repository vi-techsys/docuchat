import { ToolDefinition } from './index';
import { searchDocumentsTool } from './searchDocuments';
import { finalAnswerTool } from './finalAnswer';
import { z } from 'zod';
import { MCPTool } from '../../mcp/client.js';

// Add more tools here as you build them
export const TOOL_REGISTRY: Record<string, ToolDefinition> = {
  search_documents: searchDocumentsTool,
  // get_document_summary: documentSummaryTool,
  // analyze_chunks: analyzeChunksTool,
  final_answer: finalAnswerTool,
};

// Store MCP tools separately
export const MCP_TOOLS: MCPTool[] = [];

// Convert to OpenAI function calling format
export function getToolSchemas(includeMCPTools: boolean = false) {
  const nativeTools = Object.values(TOOL_REGISTRY)
    .filter(t => t.name !== 'final_answer')  // final_answer handled separately
    .map(tool => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: zodToJsonSchema(tool.parameters),
      },
    }));

  if (includeMCPTools && MCP_TOOLS.length > 0) {
    return [...nativeTools, ...MCP_TOOLS];
  }

  return nativeTools;
}

// Add MCP tools to the registry
export function addMCPTools(tools: MCPTool[]): void {
  MCP_TOOLS.push(...tools);
}

// Clear all MCP tools
export function clearMCPTools(): void {
  MCP_TOOLS.length = 0;
}

// Check if a tool name is an MCP tool
export function isMCPTool(toolName: string): boolean {
  return toolName.startsWith('mcp_');
}

// Get MCP tool by name
export function getMCPTool(toolName: string): MCPTool | undefined {
  return MCP_TOOLS.find(t => t.function.name === toolName);
}

// Convert Zod schema to OpenAI JSON Schema format
function zodToJsonSchema(schema: z.ZodType) {
  return {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'The search query describing what to look for',
        minLength: 3,
        maxLength: 500
      },
      documentId: {
        type: 'string',
        description: 'Optional: search within a specific document',
        format: 'uuid'
      },
      topK: {
        type: 'number',
        description: 'Number of results to return',
        minimum: 1,
        maximum: 10,
        default: 5
      }
    },
    required: ['query']
  };
}
