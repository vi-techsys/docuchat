import { prisma } from '../lib/prisma'
import { customLogger } from '../lib/logger'

export interface ReviewQueueRequest {
  messageId: string
  documentId: string
  question: string
  generatedAnswer: string
  confidence: number
  sources: Array<{
    chunkId: string
    score: number
  }>
}

export interface ReviewQueueResponse {
  reviewId: string
  messageId: string
  status: string
  createdAt: Date
}

export async function addToReviewQueue(request: ReviewQueueRequest): Promise<ReviewQueueResponse> {
  const { messageId, documentId, question, generatedAnswer, confidence, sources } = request

  try {
    const review = await prisma.reviewQueue.create({
      data: {
        messageId,
        documentId,
        question,
        generatedAnswer,
        confidence,
        sources,
        status: 'PENDING'
      }
    })

    customLogger.info(`Answer queued for human review`, {
      reviewId: review.id,
      messageId,
      confidence,
      sourcesCount: sources.length
    })

    return {
      reviewId: review.id,
      messageId: review.messageId,
      status: review.status,
      createdAt: review.createdAt
    }
  } catch (error) {
    customLogger.error(`Failed to add to review queue`, {
      messageId,
      error: error instanceof Error ? error.message : 'Unknown error'
    })
    throw error
  }
}

export interface ReviewAction {
  action: 'approve' | 'edit' | 'reject'
  editedAnswer?: string
  reviewerNotes?: string
}

export async function updateReviewQueue(
  reviewId: string,
  reviewerUserId: string,
  action: ReviewAction
): Promise<any> {
  try {
    const review = await prisma.reviewQueue.findUnique({
      where: { id: reviewId }
    })

    if (!review) {
      throw new Error('Review not found')
    }

    if (review.status !== 'PENDING') {
      throw new Error('Review has already been processed')
    }

    // Map action to status
    const statusMap = {
      'approve': 'APPROVED',
      'edit': 'EDITED',
      'reject': 'REJECTED'
    }
    const status = statusMap[action.action]

    // Determine final answer
    const finalAnswer = action.editedAnswer || review.generatedAnswer

    // Update review queue
    const updatedReview = await prisma.reviewQueue.update({
      where: { id: reviewId },
      data: {
        status,
        reviewedAt: new Date(),
        reviewedBy: reviewerUserId,
        adminNotes: action.reviewerNotes,
        finalAnswer
      }
    })

    // Update or create the message based on action
    const message = await prisma.message.findUnique({
      where: { id: review.messageId }
    })

    if (message) {
      if (action.action === 'reject') {
        // Mark message as rejected
        await prisma.message.update({
          where: { id: review.messageId },
          data: {
            status: 'rejected',
            content: 'This answer could not be reliably generated and requires human review.'
          }
        })
      } else {
        // Approve or edit - update message with final answer
        await prisma.message.update({
          where: { id: review.messageId },
          data: {
            status: 'approved',
            content: finalAnswer
          }
        })
      }
    }

    // Log to audit trail
    await prisma.usageLog.create({
      data: {
        userId: reviewerUserId,
        action: 'review_completed',
        resourceType: 'review_queue',
        resourceId: reviewId,
        metadata: {
          reviewAction: action.action,
          originalConfidence: review.confidence,
          hadEdit: !!action.editedAnswer
        }
      }
    })

    customLogger.info(`Review queue updated`, {
      reviewId,
      action: action.action,
      status,
      reviewedBy: reviewerUserId
    })

    return {
      reviewId: updatedReview.id,
      status: status.toLowerCase(),
      reviewedBy: reviewerUserId,
      reviewedAt: updatedReview.reviewedAt
    }
  } catch (error) {
    customLogger.error(`Failed to update review queue`, {
      reviewId,
      error: error instanceof Error ? error.message : 'Unknown error'
    })
    throw error
  }
}

export interface ListReviewsOptions {
  status?: string
  limit?: number
  page?: number
  minConfidence?: number
  maxConfidence?: number
  documentId?: string
}

export async function listReviews(options: ListReviewsOptions = {}) {
  const { status, limit = 20, page = 1, minConfidence, maxConfidence, documentId } = options

  const where: any = {}
  if (status) where.status = status
  if (minConfidence !== undefined) where.confidence = { ...where.confidence, gte: minConfidence }
  if (maxConfidence !== undefined) where.confidence = { ...where.confidence, lte: maxConfidence }
  if (documentId) where.documentId = documentId

  const offset = (page - 1) * limit

  const [reviews, total] = await Promise.all([
    prisma.reviewQueue.findMany({
      where,
      include: {
        document: {
          select: {
            title: true
          }
        }
      },
      orderBy: { createdAt: 'asc' }, // FIFO - oldest first
      take: limit,
      skip: offset
    }),
    prisma.reviewQueue.count({ where })
  ])

  const items = reviews.map(review => ({
    reviewId: review.id,
    question: review.question,
    generatedAnswer: review.generatedAnswer,
    confidence: review.confidence,
    sources: review.sources,
    documentTitle: review.document.title,
    createdAt: review.createdAt
  }))

  const totalPages = Math.ceil(total / limit)

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages
    }
  }
}

export async function getReview(reviewId: string) {
  const review = await prisma.reviewQueue.findUnique({
    where: { id: reviewId }
  })

  if (!review) {
    throw new Error('Review not found')
  }

  return review
}
