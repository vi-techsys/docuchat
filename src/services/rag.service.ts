import { prisma } from '../lib/prisma';
import { generateEmbeddingCached } from './embedding.service';
import { customLogger } from '../lib/logger';
import { ConversationMemoryService } from './conversation-memory.service';
import { generateRAGResponse } from './rag-generation.service';
import { assembleContext } from './context.service';
import { SearchResult } from './search.service';
import { addToReviewQueue } from './review-queue.service';
import { v4 as uuidv4 } from 'uuid';

export interface RAGQuery {
  question: string;
  userId: string;
  documentId?: string;
  conversationId?: string;
  maxChunks?: number; // Default: 5
  correlationId?: string;
}

export interface RAGResult {
  answer: string;
  sources: Array<{
    chunkId: string;
    content: string;
    similarity: number;
    documentTitle: string;
  }>;
  query: string;
  metadata: {
    chunksRetrieved: number;
    processingTime: number;
    model: string;
    hasMemory: boolean;
    memoryTokens?: number;
    confidence?: 'high' | 'medium' | 'low';
    confidenceScore?: number;
    queuedForReview?: boolean;
  };
}

export class RAGService {
  private static readonly DEFAULT_MAX_CHUNKS = 5;
  private static readonly SIMILARITY_THRESHOLD = 0.7;

  static async query(query: RAGQuery): Promise<RAGResult> {
    const startTime = Date.now();
    const maxChunks = query.maxChunks || this.DEFAULT_MAX_CHUNKS;

    customLogger.info(`RAG query initiated - userId: ${query.userId}, documentId: ${query.documentId}, conversationId: ${query.conversationId}, question: ${query.question.substring(0, 100) + (query.question.length > 100 ? '...' : '')}`);

    try {
      // 1. Generate embedding for the question
      customLogger.info(`Generating embedding for question`);
      const questionEmbedding = await generateEmbeddingCached(
        query.question,
        query.userId,
        undefined,
        `rag-${query.correlationId || 'unknown'}`
      );

      // 2. Search for similar chunks using vector similarity
      customLogger.info(`Searching for similar chunks`);
      const similarChunks = await this.findSimilarChunks(
        questionEmbedding,
        query.userId,
        query.documentId,
        maxChunks
      );

      customLogger.info(`Found ${similarChunks.length} similar chunks`);

      if (similarChunks.length === 0) {
        return {
          answer: 'I could not find relevant information to answer your question.',
          sources: [],
          query: query.question,
          metadata: {
            chunksRetrieved: 0,
            processingTime: Date.now() - startTime,
            model: 'text-embedding-3-small',
            hasMemory: false
          }
        };
      }

      // 3. Convert chunks to SearchResult format and build context
      customLogger.info(`Building RAG context with conversation memory`);
      const searchResults: SearchResult[] = similarChunks.map(chunk => ({
        chunkId: chunk.id,
        documentId: query.documentId || '',
        documentTitle: chunk.documentTitle || 'Unknown Document',
        content: chunk.content,
        chunkIndex: 0, // Will be updated if available
        score: chunk.similarity || 0,
        tokenCount: Math.ceil(chunk.content.length / 4)
      }));

      // Assemble context with proper structure
      const assembledContext = assembleContext(searchResults, {
        maxChunks: maxChunks,
        tokenBudget: 3500
      });

      // 4. Get conversation history if conversationId is provided
      let conversationHistory: any[] = [];
      if (query.conversationId) {
        const messages = await prisma.message.findMany({
          where: {
            conversationId: query.conversationId,
            deletedAt: null
          },
          orderBy: { createdAt: 'asc' },
          take: 10 // Last 10 messages
        });
        conversationHistory = messages.map(msg => ({
          role: msg.role,
          content: msg.content
        }));
      }

      // 5. Generate answer using real OpenAI implementation
      customLogger.info(`Generating answer with OpenAI`);
      const ragResponse = await generateRAGResponse({
        question: query.question,
        context: assembledContext,
        conversationHistory,
        userId: query.userId,
        conversationId: query.conversationId || '',
        correlationId: query.correlationId || 'unknown'
      });

      const processingTime = Date.now() - startTime;

      // 6. Calculate confidence score
      const confidenceScore = this.determineConfidenceScore(assembledContext);
      const confidenceLevel = this.getConfidenceLevel(confidenceScore);
      const confidenceThreshold = parseFloat(process.env.REVIEW_QUEUE_CONFIDENCE_THRESHOLD || '0.4');

      customLogger.info(`Confidence calculated - userId: ${query.userId}, confidenceScore: ${confidenceScore}, confidenceLevel: ${confidenceLevel}, threshold: ${confidenceThreshold}`);

      // 7. Check if answer should be queued for review
      let queuedForReview = false;
      let finalAnswer = ragResponse.answer;

      if (confidenceScore < confidenceThreshold) {
        // Queue for review
        const messageId = uuidv4();
        const reviewQueueData = {
          messageId,
          documentId: query.documentId || '',
          question: query.question,
          generatedAnswer: ragResponse.answer,
          confidence: confidenceScore,
          sources: assembledContext.citations.map(citation => ({
            chunkId: citation.chunkId,
            score: citation.score
          }))
        };

        await addToReviewQueue(reviewQueueData);
        queuedForReview = true;

        // Return a placeholder answer to the user
        finalAnswer = "Your question is being reviewed by our team. We'll get back to you with a verified answer shortly.";

        customLogger.info(`Answer queued for review - userId: ${query.userId}, messageId: ${messageId}, confidenceScore: ${confidenceScore}`);
      }

      customLogger.info(`RAG query completed - userId: ${query.userId}, chunksRetrieved: ${similarChunks.length}, processingTime: ${processingTime}, answerLength: ${finalAnswer.length}, model: ${ragResponse.model}, queuedForReview: ${queuedForReview}`);

      return {
        answer: finalAnswer,
        sources: similarChunks.map(chunk => ({
          chunkId: chunk.id,
          content: chunk.content,
          similarity: chunk.similarity || 0,
          documentTitle: chunk.documentTitle || 'Unknown Document'
        })),
        query: query.question,
        metadata: {
          chunksRetrieved: similarChunks.length,
          processingTime,
          model: ragResponse.model,
          hasMemory: conversationHistory.length > 0,
          confidence: confidenceLevel,
          confidenceScore,
          queuedForReview
        }
      };

    } catch (error) {
      customLogger.error(`RAG query failed - userId: ${query.userId}, error: ${error instanceof Error ? error.message : 'Unknown error'}`, {
        stack: error instanceof Error ? error.stack : undefined,
        documentId: query.documentId,
        conversationId: query.conversationId
      });
      throw error; // Re-throw to let the route handler handle it
    }
  }

  private static async findSimilarChunks(
    questionEmbedding: number[],
    userId: string,
    documentId?: string,
    limit: number = 5
  ): Promise<Array<{
    id: string;
    content: string;
    similarity?: number;
    documentTitle?: string;
  }>> {
    const vectorStr = `[${questionEmbedding.join(',')}]`;

    // Build WHERE clause for document filtering
    const whereClause = documentId
      ? `AND c."documentId" = '${documentId}'`
      : `AND d."userId" = '${userId}'`;

    const query = `
      SELECT
        c.id,
        c.content,
        c."documentId",
        d.title as "documentTitle",
        1 - (c.embedding <=> '${vectorStr}'::vector) as similarity
      FROM "Chunk" c
      JOIN "documents" d ON c."documentId" = d.id
      WHERE c.embedding IS NOT NULL
        ${whereClause}
      ORDER BY c.embedding <=> '${vectorStr}'::vector
      LIMIT ${limit}
    `;

    const results = await prisma.$queryRawUnsafe(query) as any[];

    return results.map((row: any) => ({
      id: row.id,
      content: row.content,
      similarity: parseFloat(row.similarity),
      documentTitle: row.documentTitle
    }));
  }

  static async getDocumentChunks(documentId: string, userId: string): Promise<{
    document: {
      id: string;
      title: string;
      status: string;
    };
    chunks: Array<{
      id: string;
      content: string;
      index: number;
      tokenCount: number;
    }>;
  }> {
    // Verify document ownership
    const document = await prisma.document.findUnique({
      where: { id: documentId }
    });

    if (!document || document.userId !== userId) {
      throw new Error('Document not found or access denied');
    }

    // Get chunks
    const chunks = await prisma.chunk.findMany({
      where: { documentId },
      orderBy: { index: 'asc' }
    });

    return {
      document: {
        id: document.id,
        title: document.title,
        status: document.status
      },
      chunks: chunks.map(chunk => ({
        id: chunk.id,
        content: chunk.content,
        index: chunk.index,
        tokenCount: chunk.tokenCount || 0
      }))
    };
  }

  static async searchSimilarDocuments(
    queryEmbedding: number[],
    userId: string,
    limit: number = 10
  ): Promise<Array<{
    documentId: string;
    title: string;
    similarity: number;
    chunkCount: number;
  }>> {
    const vectorStr = `[${queryEmbedding.join(',')}]`;

    const results = await prisma.$queryRawUnsafe(`
      SELECT
        DISTINCT c."documentId",
        d.title,
        MAX(1 - (c.embedding <=> '${vectorStr}'::vector)) as similarity,
        COUNT(c.id) as chunkCount
      FROM "Chunk" c
      JOIN "documents" d ON c."documentId" = d.id
      WHERE c.embedding IS NOT NULL
        AND d."userId" = '${userId}'
        AND d.status = 'completed'
      GROUP BY c."documentId", d.title
      HAVING MAX(1 - (c.embedding <=> '${vectorStr}'::vector)) > 0.3
      ORDER BY similarity DESC
      LIMIT ${limit}
    `) as any[];

    return results.map((row: any) => ({
      documentId: row.documentid,
      title: row.title,
      similarity: parseFloat(row.similarity),
      chunkCount: parseInt(row.chunkcount)
    }));
  }

  private static determineConfidenceScore(context: any): number {
    // Calculate a numeric confidence score based on context quality
    if (context.chunks.length === 0) {
      return 0.0;
    }

    const topScore = context.chunks[0].score || 0;
    const chunkCount = context.chunks.length;

    // Base score from top chunk (already normalized 0-1)
    let score = topScore;

    // Boost score based on number of relevant chunks
    // More chunks = more comprehensive context = higher confidence
    if (chunkCount >= 5) {
      score = Math.min(score + 0.25, 1.0); // Strong boost for 5+ chunks
    } else if (chunkCount >= 3) {
      score = Math.min(score + 0.15, 1.0); // Good boost for 3-4 chunks
    } else if (chunkCount >= 1) {
      score = Math.min(score + 0.10, 1.0); // Moderate boost for 1-2 chunks
    }

    // Additional boost if top score is decent (>= 0.35)
    // Semantic search often yields 0.3-0.5 for relevant content
    if (topScore >= 0.35) {
      score = Math.min(score + 0.10, 1.0);
    }

    return Math.max(0, Math.min(1, score));
  }

  private static getConfidenceLevel(score: number): 'high' | 'medium' | 'low' {
    if (score >= 0.6) {
      return 'high';
    }
    if (score >= 0.4) {
      return 'medium';
    }
    return 'low';
  }
}
