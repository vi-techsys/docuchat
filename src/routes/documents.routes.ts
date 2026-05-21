/// <reference path="../types/express.d.ts">
import { Router } from "express"
import type { Request, Response } from "express"
import { authenticate } from "../middleware/auths"
import multer from "multer"
import { createDocument, listDocuments, getDocument, updateDocument, deleteDocument } from "../services/document.services"
import { chatWithDocument } from "../services/chat.service"
import { getDocumentChatHistory } from "../services/message.services"
import { createDocumentSchema, updateDocumentSchema, listDocumentsSchema, documentIdSchema } from "../validators/document.validators"
import { queueDocumentForProcessing } from "../queues/document.queue"
import { privateCache, invalidateCache } from "../middleware/cache.middleware"
import { uploadLimiter, chatLimiter } from "../middleware/rateLimit.middleware"
import { prisma } from "../lib/prisma"
import { customLogger } from "../lib/logger"
import { success } from "zod"

const router = Router()

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    // Accept common document formats
    const allowedTypes = [
      'text/plain',
      'text/markdown',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
    
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true)
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`))
    }
  }
})

// POST /api/v1/documents - Create a new document (file upload or direct text)
router.post("/", authenticate, uploadLimiter, upload.single('file'), async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  const userId = req.user.sub

  try {
    let title: string
    let content: string
    let filename: string | undefined
    let mimeType: string | undefined
    let fileSize: number | undefined

    // Check if this is a file upload or direct text content
    if (req.file) {
      // File upload case
      const file = req.file
      title = req.body.title || file.originalname
      
      // For binary files (PDFs, Word docs), keep buffer as-is for text extraction
      // For text files, convert to string with proper encoding handling
      if (file.mimetype === 'text/plain' || file.mimetype === 'text/markdown') {
        content = file.buffer.toString('utf-8')
        // Remove null bytes and other problematic characters
        content = content.replace(/\x00/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      } else {
        // For binary files, store as base64 for now, will be processed by extractText
        content = file.buffer.toString('base64')
      }
      
      filename = file.originalname
      mimeType = file.mimetype
      fileSize = file.size

      customLogger.info(`File upload initiated`, {
        userId,
        filename,
        mimeType,
        fileSize
      })
    } else if (req.body.title && req.body.content) {
      // Direct text content case
      title = req.body.title
      content = req.body.content
      filename = `${title.toLowerCase().replace(/\s+/g, '-')}.txt`
      mimeType = 'text/plain'
      fileSize = content.length

      customLogger.info(`Direct text upload initiated`, {
        userId,
        title,
        contentLength: content.length
      })
    } else {
      return res.status(400).json({
        success: false,
        error: {
          code: 'MISSING_DATA',
          message: 'Either file upload or title and content are required'
        }
      })
    }

    // Create document record in 'processing' status
    const document = await prisma.document.create({
      data: {
        user: {
          connect: { id: userId }
        },
        title,
        content,
        fileUrl: filename,
        status: 'queued',
        mimeType: mimeType || 'text/plain',
        fileSize: fileSize || content.length
      }
    })

    // Queue document for asynchronous processing
    try {
      const job = await queueDocumentForProcessing(document.id, userId)

      customLogger.info(`Document queued for processing`, {
        documentId: document.id,
        jobId: job.id,
        userId
      })

      return res.status(202).json({
        success: true,
        message: 'Document queued for processing. Check job status using jobId.',
        data: {
          documentId: document.id,
          title,
          filename: filename,
          mimeType: mimeType,
          sizeBytes: fileSize,
          status: 'queued',
          createdAt: document.createdAt
        },
        jobId: job.id
      })
    } catch (queueError) {
      // If queueing fails, mark document as failed
      await prisma.document.update({
        where: { id: document.id },
        data: {
          status: 'failed',
          error: queueError instanceof Error ? queueError.message : 'Failed to queue document'
        }
      })

      customLogger.error(`Failed to queue document for processing`, {
        documentId: document.id,
        error: queueError instanceof Error ? queueError.message : 'Unknown error'
      })

      return res.status(500).json({
        success: false,
        error: {
          code: 'QUEUE_ERROR',
          message: 'Failed to queue document for processing',
          details: queueError instanceof Error ? queueError.message : 'Unknown error'
        }
      })
    }

  } catch (error: any) {
    customLogger.error(`Document upload failed: ${error instanceof Error ? error.message : 'Unknown error'}`, {
      stack: error instanceof Error ? error.stack : 'No stack trace'
    })

    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid input data",
          details: error.errors
        }
      })
    }

    return res.status(500).json({
      success: false,
      error: {
        code: 'UPLOAD_FAILED',
        message: 'Failed to upload document',
        details: error instanceof Error ? error.message : 'Unknown error'
      }
    })
  }
})

// GET /api/v1/documents - List documents with pagination, filtering, and sorting
router.get("/", authenticate, privateCache(300), async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  try {
    const validatedQuery = listDocumentsSchema.parse((req as any).sanitizedQuery || req.query)
    const result = await listDocuments({
      ...validatedQuery,
      userId: req.user.sub
    })

    res.status(200).json({
      success: true,
      message: "Documents retrieved successfully",
      data: {
        documents: result.data,
        pagination: result.pagination
      }
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid query parameters",
          details: error.errors
        }
      })
    }
    throw error
  }
})

// GET /api/v1/documents/:id - Get a specific document
router.get("/:id", authenticate, privateCache(600), async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  try {
    const { id } = documentIdSchema.parse(req.params)
    const doc = await getDocument(id, req.user.sub)

    if (!doc) {
      return res.status(404).json({
        success: false,
        message: "Document not found",
        error: {
          code: "NOT_FOUND"
        }
      })
    }

    res.status(200).json({
      success: true,
      message: "Document retrieved successfully",
      data: doc
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid document ID",
          details: error.errors
        }
      })
    }
    throw error
  }
})

// PUT /api/v1/documents/:id - Update a document (file upload or direct text, queues for processing)
router.put("/:id", authenticate, uploadLimiter, upload.single('file'), invalidateCache(['doc:*', 'doc:list:*']), async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  const userId = req.user.sub

  try {
    const { id } = documentIdSchema.parse((req as any).sanitizedParams || req.params)
    
    // Get the current document to ensure it exists and user has access
    const currentDoc = await getDocument(id, userId)
    if (!currentDoc) {
      return res.status(404).json({
        success: false,
        error: {
          code: "NOT_FOUND",
          message: "Document not found"
        }
      })
    }

    let title: string | undefined
    let content: string | undefined
    let filename: string | undefined
    let mimeType: string | undefined
    let fileSize: number | undefined
    let hasContentUpdate = false

    // Check if this is a file upload or direct text content update
    if (req.file) {
      // File upload case
      const file = req.file
      title = req.body.title || file.originalname
      
      // For binary files (PDFs, Word docs), keep buffer as-is for text extraction
      // For text files, convert to string with proper encoding handling
      if (file.mimetype === 'text/plain' || file.mimetype === 'text/markdown') {
        content = file.buffer.toString('utf-8')
        // Remove null bytes and other problematic characters
        content = content.replace(/\x00/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      } else {
        // For binary files, store as base64 for now, will be processed by extractText
        content = file.buffer.toString('base64')
      }
      
      filename = file.originalname
      mimeType = file.mimetype
      fileSize = file.size
      hasContentUpdate = true

      customLogger.info(`File update initiated`, {
        userId,
        documentId: id,
        filename,
        mimeType,
        fileSize
      })
    } else if (req.body.content) {
      // Direct text content update case
      content = req.body.content
      hasContentUpdate = true

      customLogger.info(`Direct text update initiated`, {
        userId,
        documentId: id,
        contentLength: (content as string).length
      })
    }

    // Build update data for metadata-only updates
    const metadataUpdate: any = {}
    if (title !== undefined) metadataUpdate.title = title

    // If no content update, just update metadata
    if (!hasContentUpdate) {
      if (Object.keys(metadataUpdate).length === 0) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'MISSING_DATA',
            message: 'No content or title provided for update'
          }
        })
      }

      const updatedDoc = await updateDocument(id, userId, metadataUpdate)

      customLogger.info(`Document metadata updated`, {
        userId,
        documentId: id,
        updatedFields: Object.keys(metadataUpdate)
      })

      return res.json({
        success: true,
        data: updatedDoc
      })
    }

    // If content is being updated, build full update data and queue for re-processing
    const updateData: any = {
      content,
      status: 'queued'
    }
    
    if (title !== undefined) updateData.title = title
    if (filename) updateData.fileUrl = filename
    if (mimeType) updateData.mimeType = mimeType
    if (fileSize) updateData.fileSize = fileSize

    const updatedDoc = await updateDocument(id, userId, updateData)

    // Queue document for asynchronous re-processing
    try {
      const job = await queueDocumentForProcessing(id, userId)

      customLogger.info(`Document queued for re-processing`, {
        documentId: id,
        jobId: job.id,
        userId
      })

      return res.status(202).json({
        success: true,
        data: {
          documentId: id,
          jobId: job.id,
          title: updatedDoc.title,
          status: 'queued',
          message: 'Document queued for re-processing. Check job status using jobId.'
        }
      })
    } catch (queueError) {
      // If queueing fails, mark document as failed
      await prisma.document.update({
        where: { id, userId },
        data: {
          status: 'failed',
          error: queueError instanceof Error ? queueError.message : 'Failed to queue document'
        }
      })

      customLogger.error(`Failed to queue document for re-processing`, {
        documentId: id,
        error: queueError instanceof Error ? queueError.message : 'Unknown error'
      })

      return res.status(500).json({
        success: false,
        error: {
          code: 'QUEUE_ERROR',
          message: 'Failed to queue document for re-processing',
          details: queueError instanceof Error ? queueError.message : 'Unknown error'
        }
      })
    }

  } catch (error: any) {
    customLogger.error(`Document update failed: ${error instanceof Error ? error.message : 'Unknown error'}`, {
      documentId: req.params.id,
      stack: error instanceof Error ? error.stack : 'No stack trace'
    })

    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid input data",
          details: error.errors
        }
      })
    }

    return res.status(500).json({
      success: false,
      error: {
        code: 'UPDATE_FAILED',
        message: 'Failed to update document',
        details: error instanceof Error ? error.message : 'Unknown error'
      }
    })
  }
})

// DELETE /api/v1/documents/:id - Soft delete a document
router.delete("/:id", authenticate, invalidateCache(['doc:*', 'doc:list:*']), async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  try {
    const { id } = documentIdSchema.parse(req.params)
    await deleteDocument(id, req.user.sub)

    res.json({
      success: true,
      message: "Document deleted successfully"
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        message: "Invalid document ID",
        error: {
          code: "VALIDATION_ERROR",
          details: error.errors
        }
      })
    }
    throw error
  }
})

// GET /api/v1/documents/:id/status - Get document processing status and progress
router.get("/:id/status", authenticate, async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  try {
    const { id } = documentIdSchema.parse(req.params)
    const doc = await getDocument(id, req.user.sub)

    if (!doc) {
      return res.status(404).json({
        success: false,
        message: "Document not found",
        error: {
          code: "NOT_FOUND"
        }
      })
    }

    // Try to get job status from queue
    let jobStatus = null
    try {
      const { getJobsByDocumentId } = await import("../queues/document.queue")
      const jobs = await getJobsByDocumentId(id)
      if (jobs.length > 0) {
        const latestJob = jobs[0]
        jobStatus = {
          jobId: latestJob.id,
          state: await latestJob.getState(),
          progress: latestJob.progress,
          processedOn: latestJob.processedOn,
          finishedOn: latestJob.finishedOn,
          failedReason: latestJob.failedReason
        }
      }
    } catch (error) {
      // Queue might not be available, ignore
    }

    res.json({
      success: true,
      message: "Status retrieved",
      data: {
        documentId: doc.id,
        status: doc.status,
        jobStatus
      }
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid document ID",
          details: error.errors
        }
      })
    }
    throw error
  }
})

// POST /api/v1/documents/:id/chat - Chat with a document using RAG
router.post("/:id/chat", authenticate, chatLimiter, async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  try {
    const { id: documentId } = documentIdSchema.parse(req.params)
    const { question, conversationId } = req.body

    // Validate request body
    if (!question || typeof question !== 'string' || question.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid request",
        error: {
          code: "MISSING_QUESTION",
          details: "Question is required and must be a non-empty string"
        }
      })
    }

    const response = await chatWithDocument({
      question: question.trim(),
      conversationId,
      documentId,
      userId: req.user.sub,
      correlationId: req.get('x-correlation-id') || `${documentId}-${Date.now()}`
    })

    res.status(200).json({
      success: true,
      message: "Question answered successfully",
      data: {
        messageId: response.messageId,
        question: response.question,
        answer: response.answer,
        sources: response.sources.map(source => ({
          chunkId: source.chunkId,
          content: source.content,
          score: source.score
        })),
        confidence: response.confidence,
        usage: response.usage,
        conversationId: response.conversationId
      }
    })
  } catch (error: any) {
    customLogger.error(`Chat endpoint failed`, {
      documentId: req.params.id,
      error: error instanceof Error ? error.message : 'Unknown error'
    })

    if (error.message === 'Document not found or not ready for querying') {
      return res.status(404).json({
        success: false,
        message: "Document not found or not ready for querying"
      })
    }

    if (error.message.includes('Conversation not found')) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found"
      })
    }

    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        message: "Invalid request",
        error: {
          code: "VALIDATION_ERROR",
          details: error.errors
        }
      })
    }

    res.status(500).json({
      success: false,
      message: "Failed to process chat request",
      error: {
        code: "CHAT_FAILED",
        details: error instanceof Error ? error.message : 'Unknown error'
      }
    })
  }
})

// GET /api/v1/documents/:id/chat/history - Get conversation history for a document
router.get("/:id/chat/history", authenticate, async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  try {
    const { id: documentId } = documentIdSchema.parse(req.params)
    const limit = parseInt(req.query.limit as string) || 20
    const cursor = req.query.cursor as string | undefined

    // Validate limit
    if (limit < 1 || limit > 100) {
      return res.status(400).json({
        success: false,
        message: "Invalid limit",
        error: {
          code: "VALIDATION_ERROR",
          details: "Limit must be between 1 and 100"
        }
      })
    }

    const history = await getDocumentChatHistory(documentId, req.user.sub, limit, cursor)

    res.status(200).json({
      status: 200,
      message: "Chat history retrieved",
      data: {
        messages: history.messages,
        pagination: history.pagination
      }
    })
  } catch (error: any) {
    if (error.message === 'Document not found or access denied') {
      return res.status(404).json({
        status: 404,
        message: "Document not found"
      })
    }

    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        message: "Invalid request",
        error: {
          code: "VALIDATION_ERROR",
          details: error.errors
        }
      })
    }

    res.status(500).json({
      success: false,
      message: "Failed to retrieve chat history",
      error: {
        code: "HISTORY_RETRIEVAL_FAILED",
        details: error instanceof Error ? error.message : 'Unknown error'
      }
    })
  }
})

export default router