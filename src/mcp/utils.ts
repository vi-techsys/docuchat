/**
 * MCP Server utilities and types
 */

export interface MCPResponse {
  isError?: boolean;
  content: Array<{
    type: string;
    text?: string;
  }>;
}

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: {
    type: string;
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface MCPPrompt {
  name: string;
  description: string;
  arguments: Array<{
    name: string;
    description: string;
    required?: boolean;
  }>;
}

/**
 * Build a successful text response
 */
export function textResponse(text: string): MCPResponse {
  return {
    content: [{ type: 'text', text }],
  };
}

/**
 * Build an error response
 */
export function errorResponse(message: string): MCPResponse {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}
