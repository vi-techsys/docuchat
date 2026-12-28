/// <reference path="../types/express.d.ts">
import { Router } from "express"
import type { Request, Response } from "express"
import { authenticate } from "../middleware/auths"
import { authorize } from "../middleware/authorize"
import { addToReviewQueue, updateReviewQueue, listReviews, getReview } from "../services/review-queue.service"
import { z } from "zod"

const router = Router()

// Validation schemas
const addToReviewQueueSchema = z.object({
  messageId: z.string().uuid(),
  documentId: z.string().uuid(),
  question: z.string().min(1),
  generatedAnswer: z.string().min(1),
  confidence: z.number().min(0).max(1),
  sources: z.array(z.object({
    chunkId: z.string(),
    score: z.number()
  })).min(1)
})

const updateReviewQueueSchema = z.object({
  action: z.enum(['approve', 'edit', 'reject']),
  editedAnswer: z.string().optional(),
  reviewerNotes: z.string().optional()
})

const listReviewsSchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'EDITED', 'REJECTED']).optional(),
  limit: z.string().optional(),
  page: z.string().optional(),
  minConfidence: z.string().optional(),
  maxConfidence: z.string().optional(),
  documentId: z.string().optional()
})

// POST /api/v1/review-queue - Add answer to review queue (internal endpoint)
router.post("/", authenticate, async (req: Request, res: Response) => {
  try {
    const validatedData = addToReviewQueueSchema.parse(req.body)
    const result = await addToReviewQueue(validatedData)

    res.status(201).json({
      status: 201,
      message: "Answer queued for human review",
      data: result
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        status: 400,
        message: "Missing required fields",
        error: error.errors
      })
    }
    throw error
  }
})

// GET /api/v1/review-queue - List reviews (admin and moderator only)
router.get("/", authenticate, authorize(['admin', 'moderator']), async (req: Request, res: Response) => {
  try {
    const validatedQuery = listReviewsSchema.parse(req.query)
    const limit = validatedQuery.limit ? parseInt(validatedQuery.limit) : 20
    const page = validatedQuery.page ? parseInt(validatedQuery.page) : 1
    const minConfidence = validatedQuery.minConfidence ? parseFloat(validatedQuery.minConfidence) : undefined
    const maxConfidence = validatedQuery.maxConfidence ? parseFloat(validatedQuery.maxConfidence) : undefined

    const result = await listReviews({
      status: validatedQuery.status,
      limit,
      page,
      minConfidence,
      maxConfidence,
      documentId: validatedQuery.documentId
    })

    res.status(200).json({
      status: 200,
      message: "Review queue retrieved",
      data: result
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        status: 400,
        message: "Invalid query parameters",
        error: error.errors
      })
    }
    throw error
  }
})

// GET /api/v1/review-queue/:id - Get specific review (admin only)
router.get("/:id", authenticate, authorize('admin'), async (req: Request, res: Response) => {
  try {
    const review = await getReview(req.params.id as string)

    res.json({
      success: true,
      data: review
    })
  } catch (error: any) {
    if (error.message === 'Review not found') {
      return res.status(404).json({
        success: false,
        error: {
          code: "NOT_FOUND",
          message: "Review not found"
        }
      })
    }
    throw error
  }
})

// PUT /api/v1/review-queue/:reviewId - Approve/edit/reject review (admin and moderator only)
router.put("/:reviewId", authenticate, authorize(['admin', 'moderator']), async (req: Request, res: Response) => {
  if (!req.user) {
    throw new Error("User not authenticated")
  }

  try {
    const validatedData = updateReviewQueueSchema.parse(req.body)
    
    const result = await updateReviewQueue(req.params.reviewId as string, req.user.sub as string, validatedData)

    res.status(200).json({
      status: 200,
      message: "Review completed",
      data: result
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        status: 400,
        message: "Invalid input data",
        error: error.errors
      })
    }

    if (error.message === 'Review not found') {
      return res.status(404).json({
        status: 404,
        message: "Review item not found"
      })
    }

    if (error.message === 'Review has already been processed') {
      return res.status(400).json({
        status: 400,
        message: "Review has already been processed"
      })
    }

    throw error
  }
})

export default router
