import { Router, Request, Response } from 'express';
import { RAGService } from '../services/rag.service';
import { authenticate } from '../middleware/auths';
import { generateEmbeddingCached } from '../services/embedding.service';
import { prisma } from '../lib/prisma';
import { z } from 'zod';
import logger from '../lib/structuredLogger';

const router = Router();

// Apply authentication to all routes
router.use(authenticate);

// Validation schema for RAG query
const ragQuerySchema = z.object({
  question: z.string().min(1).max(2000),
  documentId: z.string().uuid().optional(),
  conversationId: z.string().uuid().optional(),
  maxChunks: z.number().min(1).max(20).optional(),
});

// POST /api/v1/rag/query - Query documents using RAG with memory
router.post('/query', async (req: Request, res: Response) => {
  const userId = (req as any).user.sub;
  let finalConversationId: string | undefined;
  let documentId: string | undefined;
  let question: string | undefined;

  try {
    const validatedData = ragQuerySchema.parse(req.body);
    const data = validatedData;
    question = data.question;
    documentId = data.documentId;
    const conversationId = data.conversationId;
    const maxChunks = data.maxChunks;

    finalConversationId = conversationId;

    // If no conversationId but documentId provided, create a new conversation
    if (!finalConversationId && documentId) {
      // Verify document ownership
      const document = await prisma.document.findUnique({
        where: { id: documentId }
      });

      logger.info('Document ownership check', {
        userId,
        documentId,
        documentExists: !!document,
        documentOwnerId: document?.userId,
        userIdMatch: document?.userId === userId
      });

      if (!document || document.userId !== userId) {
        logger.warn('Document access denied', {
          userId,
          documentId,
          documentExists: !!document,
          documentOwnerId: document?.userId
        });
        return res.status(403).json({
          success: false,
          error: {
            code: 'ACCESS_DENIED',
            message: 'Document not found or access denied'
          }
        });
      }

      // Create new conversation
      const newConversation = await prisma.conversation.create({
        data: {
          userId,
          documentId,
          title: question.substring(0, 100), // Use first part of question as title
          status: 'active'
        }
      });

      finalConversationId = newConversation.id;
    }

    const result = await RAGService.query({
      question: question.trim(),
      userId,
      documentId,
      conversationId: finalConversationId,
      maxChunks
    });

    return res.status(200).json({
      success: true,
      data: {
        ...result,
        conversationId: finalConversationId
      }
    });

  } catch (error: any) {
    logger.error('RAG query error', {
      error: error.message,
      stack: error.stack,
      userId,
      documentId,
      conversationId: finalConversationId,
      question: question?.substring(0, 100)
    });

    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid input data',
          details: error.errors
        }
      });
    }

    return res.status(500).json({
      success: false,
      error: {
        code: 'RAG_QUERY_FAILED',
        message: 'Failed to process RAG query',
        details: error.message
      }
    });
  }
});

// GET /api/v1/rag/documents/:documentId/chunks - Get document chunks for RAG
router.get('/documents/:documentId/chunks', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.sub;
    const documentId = req.params.documentId as string;

    const result = await RAGService.getDocumentChunks(documentId, userId);

    return res.status(200).json({
      success: true,
      data: result
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: {
        code: 'FETCH_CHUNKS_FAILED',
        message: 'Failed to fetch document chunks'
      }
    });
  }
});

// POST /api/v1/rag/search - Search for similar documents
router.post('/search', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.sub;
    const { query, limit } = req.body;

    if (!query || query.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_QUERY',
          message: 'Search query is required'
        }
      });
    }

    // Generate embedding for the search query
    const queryEmbedding = await generateEmbeddingCached(query, userId);
    
    const result = await RAGService.searchSimilarDocuments(
      queryEmbedding,
      userId,
      limit || 10
    );

    return res.status(200).json({
      success: true,
      data: {
        query,
        documents: result,
        totalFound: result.length
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: {
        code: 'SEARCH_FAILED',
        message: 'Failed to search documents'
      }
    });
  }
});

export default router;
