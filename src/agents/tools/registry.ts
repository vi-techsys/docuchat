import { ToolDefinition } from './index';
import { searchDocumentsTool } from './searchDocuments';
import { internetSearchTool } from './internetSearch';
import { finalAnswerTool } from './finalAnswer';
import { z } from 'zod';
import { MCPTool } from '../../mcp/client.js';

// Add more tools here as you build them
export const TOOL_REGISTRY: Record<string, ToolDefinition> = {
  search_documents: searchDocumentsTool,
  internet_search: internetSearchTool,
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
function zodToJsonSchema(schema: z.ZodType): any {
  try {
    const jsonSchema: any = {
      type: 'object',
      properties: {},
      required: [],
    };

    const zodSchema = schema as z.ZodObject<any>;
    const shape = zodSchema.shape;
    
    for (const [key, value] of Object.entries(shape)) {
      const zodField = value as z.ZodTypeAny;
      const fieldSchema = convertZodToProperty(zodField);
      
      if (fieldSchema) {
        jsonSchema.properties[key] = fieldSchema;
        
        // Check if field is required (not optional)
        // Use instanceof check which is more reliable
        const isOptional = zodField instanceof z.ZodOptional || 
                          zodField instanceof z.ZodDefault;
        
        if (!isOptional) {
          jsonSchema.required.push(key);
        }
      }
    }
    
    // Remove empty required array
    if (jsonSchema.required.length === 0) {
      delete jsonSchema.required;
    }
    
    return jsonSchema;
  } catch (error) {
    // Fallback to simple object schema
    return {
      type: 'object',
      properties: {},
      required: [],
    };
  }
}

function convertZodToProperty(zodField: z.ZodTypeAny): any {
  try {
    // Handle optional fields
    if (zodField instanceof z.ZodOptional) {
      const innerType = (zodField as any)._def?.innerType;
      if (innerType) {
        return convertZodToProperty(innerType);
      }
    }
    
    // Handle default values
    if (zodField instanceof z.ZodDefault) {
      const innerType = (zodField as any)._def?.innerType;
      const schema = convertZodToProperty(innerType);
      if (schema) {
        const defaultValue = (zodField as any)._def?.defaultValue;
        if (typeof defaultValue === 'function') {
          schema.default = defaultValue();
        } else {
          schema.default = defaultValue;
        }
      }
      return schema;
    }
    
    // Handle string types
    if (zodField instanceof z.ZodString) {
      const schema: any = { type: 'string' };
      
      // Add description if present
      if (zodField.description) {
        schema.description = zodField.description;
      }
      
      return schema;
    }
    
    // Handle number types
    if (zodField instanceof z.ZodNumber) {
      const schema: any = { type: 'number' };
      
      // Check if it's an integer
      const checks = (zodField as any)._def?.checks || [];
      const isInt = checks.some((c: any) => c.kind === 'int');
      if (isInt) {
        schema.type = 'integer';
      }
      
      // Add description if present
      if (zodField.description) {
        schema.description = zodField.description;
      }
      
      return schema;
    }
    
    // Handle boolean types
    if (zodField instanceof z.ZodBoolean) {
      const schema: any = { type: 'boolean' };
      if (zodField.description) {
        schema.description = zodField.description;
      }
      return schema;
    }
    
    // Handle array types
    if (zodField instanceof z.ZodArray) {
      const element = (zodField as any).element;
      const schema: any = {
        type: 'array',
        items: convertZodToProperty(element),
      };
      if (zodField.description) {
        schema.description = zodField.description;
      }
      return schema;
    }
    
    // Handle object types
    if (zodField instanceof z.ZodObject) {
      return zodToJsonSchema(zodField);
    }
    
    // Default fallback
    return { type: 'string' };
  } catch (error) {
    return { type: 'string' };
  }
}
