import { prisma } from '../lib/prisma'
import { semanticSearch } from './search.service'
import { assembleContext } from './context.service'
import { generateRAGResponse, RAGResponse } from './rag-generation.service'
import { createMessage, getMessages } from './message.services'
import { customLogger } from '../lib/logger'
import { v4 as uuidv4 } from 'uuid'
import { addToReviewQueue } from './review-queue.service'

export interface ChatRequest {
  question: string
  conversationId?: string
  documentId: string
  userId: string
  correlationId?: string
}

export interface ChatResponse {
  messageId: string
  question: string
  answer: string
  sources: Array<{
    chunkId: string
    content: string
    page?: number
    score: number
  }>
  confidence: 'high' | 'medium' | 'low'
  confidenceScore: number
  usage: {
    promptTokens: number
    completionTokens: number
    costUsd: number
  }
  conversationId: string
  queuedForReview?: boolean
}

export async function chatWithDocument(request: ChatRequest): Promise<ChatResponse> {
  const { question, conversationId: providedConvId, documentId, userId, correlationId = uuidv4() } = request

  const startTime = Date.now()

  try {
    // 1. Verify document exists, belongs to user, and has READY status
    const document = await prisma.document.findFirst({
      where: {
        id: documentId,
        userId,
        deletedAt: null,
        status: 'completed' 
      }
    })

    if (!document) {
      throw new Error('Document not found or not ready for querying')
    }

    customLogger.info(`Chat initiated`, {
      correlationId,
      userId,
      documentId,
      questionLength: question.length,
      hasConversationId: !!providedConvId
    })

    // 2. Get or create conversation
    let conversationId = providedConvId
    if (!conversationId) {
      // Create a new conversation if not provided
      const conversation = await prisma.conversation.create({
        data: {
          userId,
          documentId,
          title: question.substring(0, 100) // Use first 100 chars of question as title
        }
      })
      conversationId = conversation.id
      customLogger.info(`New conversation created`, { conversationId, userId, documentId })
    } else {
      // Verify conversation belongs to user and document
      const conversation = await prisma.conversation.findFirst({
        where: {
          id: conversationId,
          userId,
          documentId,
          deletedAt: null
        }
      })

      if (!conversation) {
        throw new Error('Conversation not found or does not belong to this user/document')
      }
    }

    // 3. Retrieve conversation history
    const messages = await getMessages(conversationId, userId)
    const conversationHistory = messages.map(msg => ({
      role: msg.role as 'user' | 'assistant',
      content: msg.content
    }))

    customLogger.info(`Retrieved conversation history`, {
      conversationId,
      messageCount: messages.length
    })

    // 4. Perform semantic search - RAG CALL OUTSIDE TRANSACTION
    const searchResults = await semanticSearch({
      query: question,
      userId,
      documentId,
      topK: 5,
      minScore: 0.3,
      correlationId
    })

    customLogger.info(`Semantic search completed`, {
      conversationId,
      resultsCount: searchResults.length,
      topScore: searchResults[0]?.score?.toFixed(4)
    })

    // 5. Assemble context from search results
    const context = assembleContext(searchResults, {
      tokenBudget: 3500,
      maxChunks: 5,
      minScore: 0.3,
      includeMetadata: true,
      enableDeduplication: true
    })

    // 6. Generate RAG response - RAG CALL OUTSIDE TRANSACTION
    const ragResponse = await generateRAGResponse({
      question,
      context,
      conversationHistory,
      userId,
      conversationId,
      correlationId,
      temperature: 0.1,
      maxTokens: 1500
    })

    customLogger.info(`RAG response generated`, {
      conversationId,
      answerLength: ragResponse.answer.length,
      promptTokens: ragResponse.tokensUsed.prompt,
      completionTokens: ragResponse.tokensUsed.completion,
      costUsd: ragResponse.costUsd.toFixed(6)
    })

    // 7. Store messages in database - INSIDE TRANSACTION
    const userMessageId = uuidv4()
    const assistantMessageId = uuidv4()

    // 6.5. Calculate confidence score
    const confidenceScore = determineConfidenceScore(ragResponse, context)
    const confidenceLevel = getConfidenceLevel(confidenceScore)
    const confidenceThreshold = parseFloat(process.env.REVIEW_QUEUE_CONFIDENCE_THRESHOLD || '0.6')

    customLogger.info(`Confidence calculated`, {
      conversationId,
      confidenceScore,
      confidenceLevel,
      threshold: confidenceThreshold
    })

    // 6.6. Check if answer should be queued for review
    let queuedForReview = false
    let finalAnswer = ragResponse.answer

    if (confidenceScore < confidenceThreshold) {
      // Queue for review
      const reviewQueueData = {
        messageId: assistantMessageId,
        documentId,
        question,
        generatedAnswer: ragResponse.answer,
        confidence: confidenceScore,
        sources: context.citations.map(citation => ({
          chunkId: citation.chunkId,
          score: citation.score
        }))
      }

      await addToReviewQueue(reviewQueueData)
      queuedForReview = true

      // Return a placeholder answer to the user
      finalAnswer = "Your question is being reviewed by our team. We'll get back to you with a verified answer shortly."

      customLogger.info(`Answer queued for review`, {
        conversationId,
        messageId: assistantMessageId,
        confidenceScore
      })
    }

    await prisma.$transaction([
      // Store user question
      prisma.message.create({
        data: {
          id: userMessageId,
          conversationId,
          content: question,
          role: 'user'
        }
      }),
      // Store assistant answer
      prisma.message.create({
        data: {
          id: assistantMessageId,
          conversationId,
          content: finalAnswer,
          role: 'assistant',
          tokenCount: ragResponse.tokensUsed.total,
          model: ragResponse.model,
          temperature: 0.1
        }
      }),
      // Update conversation last message timestamp
      prisma.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: new Date() }
      })
    ])

    // 8. Log usage to UsageLog table
    await prisma.usageLog.create({
      data: {
        userId,
        action: 'chat_with_document',
        resourceType: 'conversation',
        resourceId: conversationId,
        metadata: {
          documentId,
          messageId: assistantMessageId,
          promptTokens: ragResponse.tokensUsed.prompt,
          completionTokens: ragResponse.tokensUsed.completion,
          totalTokens: ragResponse.tokensUsed.total,
          model: ragResponse.model,
          chunksRetrieved: context.chunks.length
        },
        cost: ragResponse.costUsd,
        duration: Date.now() - startTime
      }
    })

    // 9. Log to AI audit log
    const inputSummary = question.substring(0, 500)
    const outputSummary = finalAnswer.substring(0, 500)

    await prisma.aIAuditLog.create({
      data: {
        userId,
        correlationId,
        taskType: 'rag_chat',
        model: ragResponse.model,
        promptVersion: 'v1',
        inputTokens: ragResponse.tokensUsed.prompt,
        outputTokens: ragResponse.tokensUsed.completion,
        costUsd: ragResponse.costUsd,
        latencyMs: Date.now() - startTime,
        fallbackUsed: false,
        inputSummary,
        outputSummary
      }
    })

    customLogger.info(`Chat completed successfully`, {
      correlationId,
      conversationId,
      messageId: assistantMessageId,
      duration: Date.now() - startTime,
      costUsd: ragResponse.costUsd.toFixed(6)
    })

    // 10. Build response
    return {
      messageId: assistantMessageId,
      question,
      answer: finalAnswer,
      sources: context.citations.map(citation => ({
        chunkId: citation.chunkId,
        content: searchResults.find(r => r.chunkId === citation.chunkId)?.content || '',
        score: citation.score
      })),
      confidence: confidenceLevel,
      confidenceScore,
      usage: {
        promptTokens: ragResponse.tokensUsed.prompt,
        completionTokens: ragResponse.tokensUsed.completion,
        costUsd: ragResponse.costUsd
      },
      conversationId,
      queuedForReview
    }
  } catch (error) {
    const duration = Date.now() - startTime
    customLogger.error(`Chat failed`, {
      correlationId,
      documentId,
      userId,
      error: error instanceof Error ? error.message : 'Unknown error',
      duration
    })
    throw error
  }
}

function determineConfidenceScore(ragResponse: RAGResponse, context: any): number {
  // Calculate a numeric confidence score based on context quality
  if (context.chunks.length === 0) {
    return 0.0
  }

  const topScore = context.chunks[0].score || 0
  const chunkCount = context.chunks.length

  // Base score from top chunk
  let score = topScore

  // Boost score based on number of relevant chunks
  if (chunkCount >= 3) {
    score = Math.min(score + 0.1, 1.0)
  } else if (chunkCount >= 1) {
    score = Math.min(score + 0.05, 1.0)
  }

  return Math.max(0, Math.min(1, score))
}

function getConfidenceLevel(score: number): 'high' | 'medium' | 'low' {
  if (score >= 0.7) {
    return 'high'
  }
  if (score >= 0.5) {
    return 'medium'
  }
  return 'low'
}
