import { prisma } from "../lib/prisma"

export async function createMessage(conversationId: string, content: string, role: string) {
  return prisma.message.create({
    data: {
      conversationId,
      content,
      role
    }
  })
}

export async function getMessages(conversationId: string, userId: string) {
  // First verify the user has access to this conversation
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null }
  })
  
  if (!conversation) {
    throw new Error("Conversation not found or access denied")
  }
  
  return prisma.message.findMany({
    where: { conversationId, deletedAt: null },
    orderBy: { createdAt: 'asc' }
  })
}

export async function getMessageById(messageId: string, conversationId: string, userId: string) {
  // First verify the user has access to this conversation
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null }
  })
  
  if (!conversation) {
    throw new Error("Conversation not found or access denied")
  }
  
  return prisma.message.findFirst({
    where: { id: messageId, conversationId, deletedAt: null }
  })
}

export async function updateMessage(messageId: string, conversationId: string, userId: string, data: any) {
  // Verify access
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null }
  })
  
  if (!conversation) {
    throw new Error("Conversation not found or access denied")
  }
  
  return prisma.message.update({
    where: { id: messageId },
    data: { ...data }
  })
}

export async function softDeleteMessage(messageId: string, conversationId: string, userId: string) {
  // Verify access
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null }
  })
  
  if (!conversation) {
    throw new Error("Conversation not found or access denied")
  }
  
  return prisma.message.update({
    where: { id: messageId },
    data: { deletedAt: new Date() }
  })
}

export interface ChatHistoryResponse {
  messages: Array<{
    id: string
    role: string
    content: string
    sources?: Array<{
      chunkId: string
      score: number
    }>
    confidence?: string
    createdAt: Date
  }>
  pagination: {
    hasMore: boolean
    nextCursor: string | null
  }
}

export async function getDocumentChatHistory(
  documentId: string,
  userId: string,
  limit: number = 20,
  cursor?: string
): Promise<ChatHistoryResponse> {
  // Verify document exists and belongs to user
  const document = await prisma.document.findFirst({
    where: { id: documentId, userId, deletedAt: null }
  })
  
  if (!document) {
    throw new Error("Document not found or access denied")
  }
  
  // Build query with cursor-based pagination
  const whereClause: any = {
    conversation: {
      documentId,
      userId,
      deletedAt: null
    },
    deletedAt: null
  }
  
  // If cursor is provided, filter messages created before the cursor message
  if (cursor) {
    const cursorMessage = await prisma.message.findUnique({
      where: { id: cursor },
      select: { createdAt: true }
    })
    
    if (cursorMessage) {
      whereClause.createdAt = { lt: cursorMessage.createdAt }
    }
  }
  
  // Get messages with pagination
  const rawMessages = await prisma.message.findMany({
    where: whereClause,
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: {
      id: true,
      role: true,
      content: true,
      sources: true,
      confidence: true,
      createdAt: true
    }
  })

  // Transform messages to match expected type
  const messages = rawMessages.map(msg => ({
    id: msg.id,
    role: msg.role,
    content: msg.content,
    sources: msg.sources as { chunkId: string; score: number }[] | undefined,
    confidence: msg.confidence as string | undefined,
    createdAt: msg.createdAt
  }))

  // Determine if there are more messages
  const hasMore = messages.length === limit
  const nextCursor = hasMore ? messages[messages.length - 1].id : null
  
  return {
    messages,
    pagination: {
      hasMore,
      nextCursor
    }
  }
}
