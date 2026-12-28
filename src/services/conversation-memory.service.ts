import { prisma } from '../lib/prisma';
import { customLogger } from '../lib/logger';
import { mcpComplete, MCPRequest } from './mcp.service';

export interface ConversationHistory {
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
  }>;
  summary?: string;
  totalTokens: number;
}

export interface MemoryConfig {
  maxHistoryMessages: number;  // Default: 5
  maxContextTokens: number;    // Default: 4000 (for gpt-4o-mini)
  summarizeThreshold: number;  // Default: 10 messages
}

const DEFAULT_CONFIG: MemoryConfig = {
  maxHistoryMessages: 5,
  maxContextTokens: 4000,
  summarizeThreshold: 10,
};

export class ConversationMemoryService {
  /**
   * Load conversation history with memory management
   */
  static async loadHistory(
    conversationId: string,
    userId: string,
    config: Partial<MemoryConfig> = {}
  ): Promise<ConversationHistory> {
    const finalConfig = { ...DEFAULT_CONFIG, ...config };

    // Verify conversation ownership
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          select: { role: true, content: true }
        }
      }
    });

    if (!conversation || conversation.userId !== userId) {
      throw new Error('Conversation not found or access denied');
    }

    const allMessages = conversation.messages.map(msg => ({
      role: (msg.role as 'user' | 'assistant'),
      content: msg.content
    }));

    // Check if we need to summarize old messages
    if (allMessages.length > finalConfig.summarizeThreshold) {
      await this.maybeSummarizeConversation(conversationId, allMessages, finalConfig);
      
      // Reload to get updated summary
      const updatedConversation = await prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { summary: true }
      });
      
      if (updatedConversation?.summary) {
        // Build history with summary + recent messages
        const recentMessages = allMessages.slice(-finalConfig.maxHistoryMessages);
        const totalTokens = this.estimateTokens(updatedConversation.summary) + 
                           recentMessages.reduce((sum, msg) => sum + this.estimateTokens(msg.content), 0);
        
        return {
          messages: recentMessages,
          summary: updatedConversation.summary,
          totalTokens
        };
      }
    }

    // Take last N messages
    const recentMessages = allMessages.slice(-finalConfig.maxHistoryMessages);
    const totalTokens = recentMessages.reduce((sum, msg) => sum + this.estimateTokens(msg.content), 0);

    // Truncate if exceeds token limit
    const truncatedMessages = this.truncateByTokens(recentMessages, finalConfig.maxContextTokens);

    return {
      messages: truncatedMessages,
      summary: conversation.summary || undefined,
      totalTokens: truncatedMessages.reduce((sum, msg) => sum + this.estimateTokens(msg.content), 0)
    };
  }

  /**
   * Build context for RAG prompt including conversation history
   */
  static async buildRAGContext(
    conversationId: string | undefined,
    userId: string,
    documentChunks: string[],
    currentQuestion: string,
    config: Partial<MemoryConfig> = {}
  ): Promise<{
    context: string;
    hasMemory: boolean;
  }> {
    let memoryContext = '';
    let hasMemory = false;

    if (conversationId) {
      try {
        const history = await this.loadHistory(conversationId, userId, config);
        
        if (history.summary || history.messages.length > 0) {
          hasMemory = true;
          memoryContext = this.formatMemoryContext(history);
        }
      } catch (error) {
        customLogger.warn('Failed to load conversation history', {
          conversationId,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    // Combine document context with memory context
    const documentContext = documentChunks
      .map((chunk, index) => `[Document Chunk ${index + 1}]\n${chunk}`)
      .join('\n\n');

    const fullContext = memoryContext 
      ? `${memoryContext}\n\n${documentContext}`
      : documentContext;

    return {
      context: fullContext,
      hasMemory
    };
  }

  /**
   * Summarize old messages in conversation
   */
  private static async maybeSummarizeConversation(
    conversationId: string,
    messages: Array<{ role: string; content: string }>,
    config: MemoryConfig
  ): Promise<void> {
    // Get current summary
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { summary: true }
    });

    // Calculate how many messages to summarize
    const messagesToSummarize = messages.slice(0, -config.maxHistoryMessages);
    
    if (messagesToSummarize.length === 0) {
      return;
    }

    // Build summary text
    const conversationText = messagesToSummarize
      .map(msg => `${msg.role}: ${msg.content}`)
      .join('\n');

    try {
      // Use MCP to generate summary
      const mcpRequest: MCPRequest = {
        taskType: 'summary',
        messages: [
          {
            role: 'system',
            content: 'You are a helpful assistant. Summarize the following conversation into a concise paragraph that captures the key points and context. Focus on facts, questions asked, and important information discussed.'
          },
          {
            role: 'user',
            content: `Summarize this conversation:\n\n${conversationText}`
          }
        ],
        userId: 'system',
        correlationId: `summary-${conversationId}`,
        temperature: 0.3,
        maxTokens: 500,
      };

      const response = await mcpComplete(mcpRequest);
      const newSummary = response.content.trim();

      // Combine with existing summary if present
      const finalSummary = conversation.summary
        ? `${conversation.summary}\n\n${newSummary}`
        : newSummary;

      // Update conversation with new summary
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { summary: finalSummary }
      });

      customLogger.info('Conversation summarized', {
        conversationId,
        messagesSummarized: messagesToSummarize.length,
        summaryLength: finalSummary.length
      });
    } catch (error) {
      customLogger.error('Failed to summarize conversation', {
        conversationId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  /**
   * Format memory context for inclusion in RAG prompt
   */
  private static formatMemoryContext(history: ConversationHistory): string {
    let context = '';

    if (history.summary) {
      context += `[Previous Conversation Summary]\n${history.summary}\n\n`;
    }

    if (history.messages.length > 0) {
      context += '[Recent Conversation]\n';
      history.messages.forEach(msg => {
        context += `${msg.role}: ${msg.content}\n`;
      });
    }

    return context;
  }

  /**
   * Estimate token count (rough approximation: ~4 chars per token)
   */
  private static estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  /**
   * Truncate messages to fit within token limit
   */
  private static truncateByTokens(
    messages: Array<{ role: string; content: string }>,
    maxTokens: number
  ): Array<{ role: string; content: string }> {
    const result: Array<{ role: string; content: string }> = [];
    let currentTokens = 0;

    // Add messages from newest to oldest until we hit the limit
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      const msgTokens = this.estimateTokens(msg.content);

      if (currentTokens + msgTokens > maxTokens) {
        // Try to truncate the message content itself
        const remainingTokens = maxTokens - currentTokens;
        if (remainingTokens > 50) { // Only include if we have meaningful space
          const truncatedContent = msg.content.substring(0, remainingTokens * 4);
          result.unshift({
            role: msg.role,
            content: truncatedContent + '... [truncated]'
          });
        }
        break;
      }

      result.unshift(msg);
      currentTokens += msgTokens;
    }

    return result;
  }

  /**
   * Add a message to conversation and trigger summarization if needed
   */
  static async addMessage(
    conversationId: string,
    role: 'user' | 'assistant',
    content: string
  ): Promise<void> {
    // Count total messages
    const messageCount = await prisma.message.count({
      where: { conversationId }
    });

    // If we've crossed the threshold, trigger summarization
    if (messageCount >= DEFAULT_CONFIG.summarizeThreshold) {
      const messages = await prisma.message.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'asc' },
        select: { role: true, content: true }
      });

      await this.maybeSummarizeConversation(
        conversationId,
        messages.map(msg => ({ role: msg.role, content: msg.content })),
        DEFAULT_CONFIG
      );
    }
  }
}
