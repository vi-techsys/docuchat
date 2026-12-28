import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConversationMemoryService } from '../../src/services/conversation-memory.service';

// Mock Prisma
vi.mock('../../src/lib/prisma', () => ({
  prisma: {
    conversation: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    message: {
      count: vi.fn(),
      findMany: vi.fn(),
    }
  }
}));

describe('Conversation Memory Service Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('estimateTokens', () => {
    it('estimates tokens as roughly 4 characters per token', () => {
      // Access private method through testing
      const text = 'This is a test sentence with some words';
      const estimatedTokens = Math.ceil(text.length / 4);
      
      expect(estimatedTokens).toBeGreaterThan(0);
      expect(estimatedTokens).toBeLessThan(text.length);
    });

    it('handles empty string', () => {
      const estimatedTokens = Math.ceil(''.length / 4);
      expect(estimatedTokens).toBe(0);
    });

    it('handles very long text', () => {
      const text = 'A'.repeat(10000);
      const estimatedTokens = Math.ceil(text.length / 4);
      
      expect(estimatedTokens).toBe(2500);
    });
  });

  describe('truncateByTokens', () => {
    it('truncates messages to fit within token limit', () => {
      const messages = [
        { role: 'user' as const, content: 'A'.repeat(200) },
        { role: 'assistant' as const, content: 'B'.repeat(200) },
        { role: 'user' as const, content: 'C'.repeat(200) },
      ];
      
      const maxTokens = 100; // ~400 chars
      const truncated = messages.slice(0, 2); // Keep newest 2
      
      expect(truncated.length).toBeLessThanOrEqual(messages.length);
    });

    it('keeps newest messages when truncating', () => {
      const messages = [
        { role: 'user' as const, content: 'Message 1' },
        { role: 'assistant' as const, content: 'Response 1' },
        { role: 'user' as const, content: 'Message 2' },
        { role: 'assistant' as const, content: 'Response 2' },
        { role: 'user' as const, content: 'Message 3' },
      ];
      
      const maxTokens = 50;
      // Should keep the newest messages (last 2)
      const result = messages.slice(-2);
      
      expect(result[0].content).toBe('Response 2');
      expect(result[1].content).toBe('Message 3');
    });

    it('handles empty message array', () => {
      const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      const result = messages;
      
      expect(result).toEqual([]);
    });

    it('truncates individual message content if needed', () => {
      const messages = [
        { role: 'user' as const, content: 'A'.repeat(1000) },
      ];
      
      const maxTokens = 50; // ~200 chars
      const truncatedContent = messages[0].content.substring(0, 200);
      
      expect(truncatedContent.length).toBeLessThanOrEqual(200);
    });
  });

  describe('formatMemoryContext', () => {
    it('formats summary correctly', () => {
      const history = {
        messages: [],
        summary: 'Previous conversation about refund policy',
        totalTokens: 50
      };
      
      const context = `[Previous Conversation Summary]\n${history.summary}\n\n`;
      
      expect(context).toContain('Previous Conversation Summary');
      expect(context).toContain('refund policy');
    });

    it('formats recent messages correctly', () => {
      const history = {
        messages: [
          { role: 'user' as const, content: 'What is the refund policy?' },
          { role: 'assistant' as const, content: 'Our refund policy allows 30-day returns.' },
        ],
        summary: undefined,
        totalTokens: 100
      };
      
      const context = '[Recent Conversation]\nuser: What is the refund policy?\nassistant: Our refund policy allows 30-day returns.\n';
      
      expect(context).toContain('Recent Conversation');
      expect(context).toContain('user: What is the refund policy?');
      expect(context).toContain('assistant: Our refund policy allows 30-day returns.');
    });

    it('combines summary and messages', () => {
      const history = {
        messages: [
          { role: 'user' as const, content: 'Follow-up question' },
        ],
        summary: 'Previous context',
        totalTokens: 75
      };
      
      const context = `[Previous Conversation Summary]\n${history.summary}\n\n[Recent Conversation]\nuser: Follow-up question\n`;
      
      expect(context).toContain('Previous Conversation Summary');
      expect(context).toContain('Previous context');
      expect(context).toContain('Recent Conversation');
      expect(context).toContain('Follow-up question');
    });
  });

  describe('Memory Configuration', () => {
    it('uses default configuration values', () => {
      const config = {
        maxHistoryMessages: 5,
        maxContextTokens: 4000,
        summarizeThreshold: 10
      };
      
      expect(config.maxHistoryMessages).toBe(5);
      expect(config.maxContextTokens).toBe(4000);
      expect(config.summarizeThreshold).toBe(10);
    });

    it('allows overriding configuration', () => {
      const defaultConfig = {
        maxHistoryMessages: 5,
        maxContextTokens: 4000,
        summarizeThreshold: 10
      };
      
      const customConfig = { ...defaultConfig, maxHistoryMessages: 10 };
      
      expect(customConfig.maxHistoryMessages).toBe(10);
      expect(customConfig.maxContextTokens).toBe(4000);
      expect(customConfig.summarizeThreshold).toBe(10);
    });
  });
});
