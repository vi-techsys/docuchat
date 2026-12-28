import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { generateTestToken } from '../helpers';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';

describe('RAG Pipeline End-to-End Tests', () => {
  let testUserId: string;
  let authToken: string;
  let testDocumentId: string;
  let testConversationId: string;

  beforeAll(async () => {
    // Create test user
    const bcrypt = await import('bcryptjs');
    const hashedPassword = await bcrypt.hash('testpassword', 10);
    
    const testUser = await prisma.user.create({
      data: {
        email: `rag-e2e-${Date.now()}@example.com`,
        name: 'RAG E2E Test User',
        passwordHash: hashedPassword,
        tier: 'pro',
      },
    });
    testUserId = testUser.id;
    authToken = generateTestToken(testUserId);

    // Create test document
    const testDocument = await prisma.document.create({
      data: {
        userId: testUserId,
        title: 'E2E Test Document - Company Policies',
        content: `Refund Policy: Our refund policy allows customers to return products within 30 days of purchase. Returns must be in original condition with receipt. Refunds are processed within 5-7 business days. For defective items, we offer full refund including shipping costs.

Vacation Policy: Employees are eligible for 15 days of paid vacation per year. Vacation requests must be submitted 2 weeks in advance. Manager approval is required. Unused vacation days can be carried over for 6 months.

Sick Leave: Sick leave policy provides 10 days per year. Employees must notify manager within 2 hours of start time. Doctor note required for absences over 3 days. Sick leave does not carry over to next year.

Remote Work: Remote work is available for eligible employees. Must have dedicated home office space. Remote work requires manager approval and weekly check-ins. Company provides equipment stipend of $500 per year.`,
        status: 'completed',
      },
    });
    testDocumentId = testDocument.id;

    // Create chunks for the document
    const chunks = [
      {
        documentId: testDocumentId,
        index: 0,
        content: 'Refund Policy: Our refund policy allows customers to return products within 30 days of purchase. Returns must be in original condition with receipt. Refunds are processed within 5-7 business days. For defective items, we offer full refund including shipping costs.',
        tokenCount: 45,
      },
      {
        documentId: testDocumentId,
        index: 1,
        content: 'Vacation Policy: Employees are eligible for 15 days of paid vacation per year. Vacation requests must be submitted 2 weeks in advance. Manager approval is required. Unused vacation days can be carried over for 6 months.',
        tokenCount: 42,
      },
      {
        documentId: testDocumentId,
        index: 2,
        content: 'Sick Leave: Sick leave policy provides 10 days per year. Employees must notify manager within 2 hours of start time. Doctor note required for absences over 3 days. Sick leave does not carry over to next year.',
        tokenCount: 38,
      },
      {
        documentId: testDocumentId,
        index: 3,
        content: 'Remote Work: Remote work is available for eligible employees. Must have dedicated home office space. Remote work requires manager approval and weekly check-ins. Company provides equipment stipend of $500 per year.',
        tokenCount: 40,
      }
    ];

    for (const chunk of chunks) {
      await prisma.chunk.create({ data: chunk });
    }

    // Create test conversation
    const conversation = await prisma.conversation.create({
      data: {
        userId: testUserId,
        documentId: testDocumentId,
        title: 'E2E RAG Pipeline Test',
        status: 'active',
      },
    });
    testConversationId = conversation.id;
  });

  afterAll(async () => {
    // Cleanup test data
    await prisma.message.deleteMany({ where: { conversationId: testConversationId } });
    await prisma.chunk.deleteMany({ where: { documentId: testDocumentId } });
    await prisma.conversation.deleteMany({ where: { id: testConversationId } });
    await prisma.document.deleteMany({ where: { id: testDocumentId } });
    await prisma.user.deleteMany({ where: { id: testUserId } });
  });

  describe('Document Upload and Processing', () => {
    it('uploads document successfully with authentication', async () => {
      const response = await request(app)
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          title: 'Test Document for Upload',
          content: 'This is test content for document upload testing.',
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.document).toBeDefined();
      expect(response.body.data.document.status).toBe('pending');

      // Cleanup
      await prisma.document.delete({
        where: { id: response.body.data.document.id }
      });
    });

    it('rejects document upload without authentication', async () => {
      const response = await request(app)
        .post('/api/v1/documents')
        .send({
          title: 'Test Document',
          content: 'Test content',
        });

      expect(response.status).toBe(401);
    });
  });

  describe('RAG Query with Memory', () => {
    it('queries RAG with conversation memory', async () => {
      const response = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          question: 'What is the refund policy?',
          documentId: testDocumentId,
          conversationId: testConversationId,
          maxChunks: 5,
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.answer).toBeDefined();
      expect(response.body.data.sources).toBeDefined();
      expect(response.body.data.metadata.hasMemory).toBe(true);
    });

    it('creates new conversation when conversationId not provided', async () => {
      const response = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          question: 'How many vacation days do I get?',
          documentId: testDocumentId,
          maxChunks: 5,
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.conversationId).toBeDefined();
      expect(response.body.data.conversationId).toMatch(/^[0-9a-f-]{36}$/);

      // Cleanup
      await prisma.conversation.delete({
        where: { id: response.body.data.conversationId }
      });
    });

    it('includes sources in response', async () => {
      const response = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          question: 'What is the refund policy?',
          documentId: testDocumentId,
          conversationId: testConversationId,
          maxChunks: 5,
        });

      expect(response.status).toBe(200);
      expect(response.body.data.sources).toBeInstanceOf(Array);
      
      if (response.body.data.sources.length > 0) {
        expect(response.body.data.sources[0]).toHaveProperty('chunkId');
        expect(response.body.data.sources[0]).toHaveProperty('content');
        expect(response.body.data.sources[0]).toHaveProperty('similarity');
        expect(response.body.data.sources[0]).toHaveProperty('documentTitle');
      }
    });
  });

  describe('Ownership Isolation', () => {
    it('prevents user A from retrieving user B\'s documents', async () => {
      // Create another user
      const bcrypt = await import('bcryptjs');
      const otherUser = await prisma.user.create({
        data: {
          email: `other-user-${Date.now()}@example.com`,
          name: 'Other User',
          passwordHash: await bcrypt.hash('password', 10),
        },
      });

      const otherToken = generateTestToken(otherUser.id);

      // Try to query testUser's document
      const response = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({
          question: 'What is the refund policy?',
          documentId: testDocumentId,
          maxChunks: 5,
        });

      // Should return no results due to ownership isolation
      expect(response.status).toBe(200);
      expect(response.body.data.sources).toEqual([]);
      expect(response.body.data.answer).toContain('could not find');

      // Cleanup
      await prisma.user.delete({ where: { id: otherUser.id } });
    });
  });

  describe('Conversation Memory Flow', () => {
    it('maintains context across multiple questions', async () => {
      // First question
      const response1 = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          question: 'How many vacation days do I get?',
          documentId: testDocumentId,
          conversationId: testConversationId,
          maxChunks: 5,
        });

      expect(response1.status).toBe(200);

      // Follow-up question referencing previous answer
      const response2 = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          question: 'Can I carry over unused days?',
          documentId: testDocumentId,
          conversationId: testConversationId,
          maxChunks: 5,
        });

      expect(response2.status).toBe(200);
      expect(response2.body.data.metadata.hasMemory).toBe(true);
      expect(response2.body.data.answer).toBeDefined();
    });
  });

  describe('Error Handling', () => {
    it('handles invalid document ID gracefully', async () => {
      const response = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          question: 'Test question',
          documentId: '00000000-0000-0000-0000-000000000000',
          maxChunks: 5,
        });

      expect(response.status).toBe(200);
      expect(response.body.data.sources).toEqual([]);
    });

    it('handles empty question with validation error', async () => {
      const response = await request(app)
        .post('/api/v1/rag/query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          question: '',
          documentId: testDocumentId,
          maxChunks: 5,
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
