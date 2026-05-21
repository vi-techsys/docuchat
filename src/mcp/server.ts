import { semanticSearch } from '../services/search.service';
import { prisma } from '../lib/prisma';
import { customLogger } from '../lib/logger';
import { textResponse, errorResponse } from './utils';

// Global context for MCP session (set per request in transport layer)
let currentUserId: string | null = null;

export function setMcpUserId(userId: string) {
  currentUserId = userId;
}

export function clearMcpUserId() {
  currentUserId = null;
}

function getCurrentUserId(): string {
  if (!currentUserId) {
    throw new Error('User not authenticated in MCP context');
  }
  return currentUserId;
}

// Define tool schemas
const TOOLS = [
  {
    name: 'search_documents',
    description:
      'Search across uploaded documents for information relevant to a query. ' +
      'Returns the most relevant text passages with similarity scores.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'What to search for',
          minLength: 3,
        },
        documentId: {
          type: 'string',
          description: 'Optional: limit search to a specific document (UUID)',
        },
        topK: {
          type: 'integer',
          description: 'Number of results to return (1-10)',
          minimum: 1,
          maximum: 10,
          default: 5,
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'list_documents',
    description: 'List all uploaded documents with their processing status.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'get_document_content',
    description: 'Get the full text content of a specific document by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: {
          type: 'string',
          description: 'The UUID of the document',
        },
      },
      required: ['documentId'],
    },
  },
];

// Define prompts
const PROMPTS = [
  {
    name: 'research-query',
    description: 'Research a topic across uploaded documents',
    arguments: [
      {
        name: 'topic',
        description: 'The topic to research',
        required: true,
      },
    ],
  },
  {
    name: 'analyze-document',
    description: 'Analyze a specific document in depth',
    arguments: [
      {
        name: 'documentId',
        description: 'The UUID of the document to analyze',
        required: true,
      },
      {
        name: 'aspect',
        description:
          'What aspect to analyze (e.g., summary, key points, contradictions)',
        required: true,
      },
    ],
  },
];

/**
 * MCP Server handler factory
 * Returns a function that can handle MCP requests
 */
export function createMCPHandler() {
  const handler = async (request: any): Promise<any> => {
    try {
      if (request.method === 'tools/list') {
        return { tools: TOOLS };
      }

      if (request.method === 'tools/call') {
        const toolName = request.params?.name;
        const toolInput = request.params?.arguments || {};

        switch (toolName) {
          case 'search_documents':
            return await handleSearchDocuments(toolInput);
          case 'list_documents':
            return await handleListDocuments();
          case 'get_document_content':
            return await handleGetDocumentContent(toolInput);
          default:
            return errorResponse(`Unknown tool: ${toolName}`);
        }
      }

      if (request.method === 'prompts/list') {
        return { prompts: PROMPTS };
      }

      if (request.method === 'prompts/get') {
        const promptName = request.params?.name;
        const promptArgs = request.params?.arguments || {};

        if (promptName === 'research-query') {
          return getResearchQueryPrompt(promptArgs);
        }

        if (promptName === 'analyze-document') {
          return getAnalyzeDocumentPrompt(promptArgs);
        }

        return errorResponse(`Unknown prompt: ${promptName}`);
      }

      return errorResponse(`Unknown request method: ${request.method}`);
    } catch (error: any) {
      const errorMsg = error.message || 'Unknown error';
      try {
        customLogger.error(`MCP handler error: ${errorMsg}`);
      } catch (logError) {
        console.error('MCP handler error:', errorMsg);
      }
      return errorResponse(`Handler error: ${errorMsg}`);
    }
  };
  return handler;
}

// Tool handlers

async function handleSearchDocuments(input: any) {
  try {
    const userId = getCurrentUserId();
    const { query, documentId, topK = 5 } = input;

    // Validate input
    if (!query || query.length < 3) {
      return errorResponse('Query must be at least 3 characters long');
    }

    const results = await semanticSearch({
      query,
      userId,
      documentId,
      topK: Math.min(topK, 10),
    });

    customLogger.info(`MCP tool: search_documents - query: ${query.substring(0, 100)}, results: ${results.length}`);

    return textResponse(
      JSON.stringify(
        {
          results: results.map((r) => ({
            document: r.documentTitle,
            content: r.content,
            score: r.score.toFixed(4),
            chunkIndex: r.chunkIndex,
            chunkId: r.chunkId,
          })),
          totalResults: results.length,
        },
        null,
        2
      )
    );
  } catch (error: any) {
    return errorResponse(`Error searching documents: ${error.message}`);
  }
}

async function handleListDocuments() {
  try {
    const userId = getCurrentUserId();

    const docs = await prisma.document.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        chunks: {
          select: { id: true },
        },
      },
    });

    customLogger.info(`MCP tool: list_documents - count: ${docs.length}`);

    return textResponse(
      JSON.stringify(
        docs.map((doc) => ({
          id: doc.id,
          title: doc.title,
          status: doc.status,
          chunkCount: doc.chunks.length,
          createdAt: doc.createdAt,
        })),
        null,
        2
      )
    );
  } catch (error: any) {
    return errorResponse(`Error listing documents: ${error.message}`);
  }
}

async function handleGetDocumentContent(input: any) {
  try {
    const userId = getCurrentUserId();
    const { documentId } = input;

    if (!documentId) {
      return errorResponse('documentId is required');
    }

    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: { content: true, title: true, userId: true },
    });

    if (!doc) {
      return errorResponse('Document not found');
    }

    if (doc.userId !== userId) {
      return errorResponse('Access denied: document belongs to another user');
    }

    customLogger.info(`MCP tool: get_document_content - documentId: ${documentId}, title: ${doc.title}, length: ${doc.content.length}`);

    return textResponse(doc.content);
  } catch (error: any) {
    return errorResponse(`Error retrieving document: ${error.message}`);
  }
}

// Prompt handlers

function getResearchQueryPrompt(args: any) {
  const topic = args.topic || 'unknown topic';
  return {
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Please research the following topic across my uploaded documents:`,
            ``,
            `Topic: ${topic}`,
            ``,
            `Use the search_documents tool to find relevant information.`,
            `Synthesize the findings and cite which documents you found `,
            `the information in. If the documents don't contain relevant `,
            `information, say so clearly.`,
          ].join('\n'),
        },
      },
    ],
  };
}

function getAnalyzeDocumentPrompt(args: any) {
  const documentId = args.documentId || 'unknown';
  const aspect = args.aspect || 'general analysis';
  return {
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Please analyze the following document in depth:`,
            ``,
            `Document ID: ${documentId}`,
            `Aspect to analyze: ${aspect}`,
            ``,
            `Use the get_document_content tool to retrieve the full document text.`,
            `Then provide a comprehensive analysis focusing on the requested aspect.`,
          ].join('\n'),
        },
      },
    ],
  };
}

export { getCurrentUserId };