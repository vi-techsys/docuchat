import { describe, it, expect } from 'vitest';
import { ChunkingService } from '../../src/services/chunking.service';

describe('Chunking Service Unit Tests', () => {
  describe('createChunks', () => {
    it('splits text into chunks of specified size', async () => {
      const text = 'A '.repeat(500); // ~500 words
      const chunks = await ChunkingService.createChunks(text, { chunkSize: 100, chunkOverlap: 0 });
      
      expect(chunks.length).toBeGreaterThan(1);
      chunks.forEach(chunk => {
        expect(chunk.tokenCount).toBeLessThanOrEqual(100);
      });
    });

    it('preserves overlap between chunks', async () => {
      const text = 'Word '.repeat(500); // ~500 words
      const chunks = await ChunkingService.createChunks(text, { chunkSize: 100, chunkOverlap: 20, minChunkSize: 50 });
      
      expect(chunks.length).toBeGreaterThan(1);
      
      // Check that chunks have overlap (chunks should share some words)
      const chunk0Words = chunks[0].content.split(/\s+/);
      const chunk1Words = chunks[1].content.split(/\s+/);
      
      // Find common words
      const commonWords = chunk0Words.filter(word => chunk1Words.includes(word));
      expect(commonWords.length).toBeGreaterThan(0);
    });

    it('preserves metadata with indices', async () => {
      const text = 'Word '.repeat(100);
      const chunks = await ChunkingService.createChunks(text, { chunkSize: 50, chunkOverlap: 0 });
      
      chunks.forEach((chunk, index) => {
        expect(chunk.metadata).toBeDefined();
        expect(chunk.metadata.startIndex).toBeGreaterThanOrEqual(0);
        expect(chunk.metadata.endIndex).toBeGreaterThan(chunk.metadata.startIndex);
        expect(chunk.metadata.originalTextLength).toBe(text.length);
        expect(chunk.index).toBe(index);
      });
    });

    it('calculates token count correctly', async () => {
      const text = 'This is a test sentence with some words for testing token estimation.';
      const chunks = await ChunkingService.createChunks(text, { chunkSize: 50, chunkOverlap: 0 });
      
      chunks.forEach(chunk => {
        expect(chunk.tokenCount).toBeGreaterThan(0);
        // Should be roughly proportional to content length
        expect(chunk.tokenCount).toBeGreaterThan(chunk.content.length / 10);
      });
    });

    it('handles empty text gracefully', async () => {
      const chunks = await ChunkingService.createChunks('', { chunkSize: 100, chunkOverlap: 0 });
      
      expect(chunks).toEqual([]);
    });

    it('handles text smaller than chunk size', async () => {
      const text = 'Short text for testing';
      const chunks = await ChunkingService.createChunks(text, { chunkSize: 1000, chunkOverlap: 0 });
      
      expect(chunks.length).toBe(1);
      expect(chunks[0].content).toContain('Short text');
    });

    it('respects minimum chunk size filter', async () => {
      const text = 'A '.repeat(200); // ~200 words
      const chunks = await ChunkingService.createChunks(text, { 
        chunkSize: 20, 
        chunkOverlap: 0,
        minChunkSize: 15 
      });
      
      // Should filter out chunks smaller than minChunkSize
      chunks.forEach(chunk => {
        expect(chunk.tokenCount).toBeGreaterThanOrEqual(15);
      });
    });

    it('splits on word boundaries', async () => {
      const text = 'Word1 Word2 Word3 Word4 Word5 Word6 Word7 Word8 Word9 Word10';
      const chunks = await ChunkingService.createChunks(text, { chunkSize: 5, chunkOverlap: 0 });
      
      // Chunks should contain complete words
      chunks.forEach(chunk => {
        const words = chunk.content.trim().split(/\s+/);
        words.forEach(word => {
          expect(word).toMatch(/^Word\d+$/); // Should be complete words
        });
      });
    });
  });

  describe('getChunkingStats', () => {
    it('calculates correct statistics for chunks', async () => {
      const text = 'Word '.repeat(300);
      const chunks = await ChunkingService.createChunks(text, { chunkSize: 50, chunkOverlap: 10, minChunkSize: 30 });
      
      const stats = ChunkingService.getChunkingStats(chunks);
      
      expect(stats.totalChunks).toBe(chunks.length);
      expect(stats.totalTokens).toBeGreaterThan(0);
      expect(stats.averageTokensPerChunk).toBeGreaterThan(0);
      expect(stats.minTokensPerChunk).toBeGreaterThan(0);
      expect(stats.maxTokensPerChunk).toBeLessThanOrEqual(50);
    });

    it('handles empty chunk array', () => {
      const stats = ChunkingService.getChunkingStats([]);
      
      expect(stats.totalChunks).toBe(0);
      expect(stats.totalTokens).toBe(0);
      expect(stats.averageTokensPerChunk).toBe(0);
      expect(stats.minTokensPerChunk).toBe(0);
      expect(stats.maxTokensPerChunk).toBe(0);
    });
  });
});
