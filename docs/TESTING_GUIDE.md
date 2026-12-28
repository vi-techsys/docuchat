# DocuChat Testing Guide

## 🚀 Ready for Testing

The core RAG functionality and MCP service are now implemented and ready for testing. Here's what's available:

## ✅ Completed Features

### 1. **pgvector Setup**
- PostgreSQL with pgvector extension configured
- Vector columns (1536 dimensions for text-embedding-3-small)
- HNSW indexes for efficient cosine similarity search

### 2. **Embedding Service**
- OpenAI text-embedding-3-small integration
- Batch processing with caching
- Content hashing for cache optimization
- Cost tracking and event emission
- MCP service integration for centralized AI calls

### 3. **Advanced Document Processing**
- Text extraction service (PDF, Markdown, text files)
- Recursive chunking with overlap (500 tokens, 50 overlap)
- Format detection from file extensions
- Metadata preservation
- Real-time processing with cost tracking
- Queue-based asynchronous processing
- Job status tracking and monitoring

### 4. **RAG Pipeline**
- Vector similarity search
- Context assembly
- Answer generation with MCP service
- Source citation
- Conversation summary generation
- Conversation memory support
- Rolling summaries for long conversations

### 5. **Conversation Memory System**
- Automatic context inclusion in RAG queries
- Rolling conversation summaries
- Token budget management
- Newest-first message retention
- Configurable memory thresholds
- Summary generation via MCP service

### 6. **Agent System**
- Tool-calling AI agent with iteration loop
- Tool registry (web search, document read, etc.)
- Kill switch for admin to cancel running agents
- Execution tracking (iterations, cost, trace logs)
- Confidence scoring for agent responses
- Timeout and cost enforcement
- Agent execution database model

### 7. **Review Queue**
- Human-in-the-loop for low-confidence answers
- Approve/Edit/Reject workflow
- Admin and moderator access
- Confidence-based filtering
- Audit trail for review actions
- Automatic message updates on approval/edit

### 8. **Queue Management**
- BullMQ for document processing
- Dead-letter queue for failed jobs
- Job retry mechanisms
- Real-time queue statistics
- Admin endpoints for queue monitoring
- Job cancellation and retry capabilities

### 9. **Admin Tools**
- User management (list, update role, soft delete)
- Role management (user, moderator, admin)
- Cache statistics and clearing
- Permission testing endpoints
- Queue monitoring dashboard
- Dead-letter queue management

### 10. **MCP (Model Control Plane) Service**
- **Budget Enforcement**: Per-user daily budget limits based on tier (free: $1, pro: $10, enterprise: $100)
- **Prompt Resolution**: Database-backed prompt templates with versioning
- **Model Routing**: Intelligent model selection based on task type
- **Fallback Chains**: Automatic fallback to secondary models on failure
- **Cost Tracking**: Real-time cost calculation with model-specific pricing
- **Audit Logging**: Comprehensive AI request audit trail
- **Confidence Levels**: High/medium/low confidence scoring for chat responses

### 11. **Database-Backed Prompt System**
- Prompt templates stored in database
- Version control with changelog tracking
- A/B testing capability for prompt variants
- 5-minute cache for performance
- Instant activation via cache busting
- No deployment required for prompt updates

### 12. **AI Audit Log**
- Dedicated audit table for AI requests
- Input/output summaries (first 500 chars) for debugging
- Token-level cost tracking
- Fallback usage monitoring
- Queryable by user, task type, model, and time

### 13. **Testing Infrastructure**
- Unit tests for chunking, conversation memory, MCP service
- Integration tests for RAG retrieval and ownership
- E2E tests with Supertest for full pipeline
- Manual evaluation framework with scoring rubric
- Test helpers for JWT token generation

## 🧪 Testing Endpoints

### 1. **Document Management**

#### Upload Document (File or Text)
```bash
POST /api/v1/documents
Content-Type: multipart/form-data (for file) or application/json (for text)
Authorization: Bearer <your-jwt-token>

# File Upload
file: [binary file data]
title: "Test Document"

# Direct Text
{
  "title": "Test Document",
  "content": "Document content here"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Document queued for processing",
  "data": {
    "documentId": "uuid",
    "title": "Test Document",
    "status": "queued",
    "jobId": "job-uuid"
  }
}
```

**Supported File Formats:**
- `.txt` - Plain text files
- `.md` - Markdown files  
- `.pdf` - PDF documents
- `.doc` - Word documents (older format)
- `.docx` - Word documents (newer format)

#### List Documents
```bash
GET /api/v1/documents?page=1&limit=20&status=completed&search=query
Authorization: Bearer <your-jwt-token>
```

#### Get Document
```bash
GET /api/v1/documents/:id
Authorization: Bearer <your-jwt-token>
```

#### Update Document
```bash
PUT /api/v1/documents/:id
Content-Type: multipart/form-data or application/json
Authorization: Bearer <your-jwt-token>

# Update content (queues for re-processing)
{
  "content": "Updated content"
}

# Update metadata only
{
  "title": "New title"
}
```

#### Delete Document
```bash
DELETE /api/v1/documents/:id
Authorization: Bearer <your-jwt-token>
```

#### Get Document Status
```bash
GET /api/v1/documents/:id/status
Authorization: Bearer <your-jwt-token>
```

**Response:**
```json
{
  "success": true,
  "data": {
    "documentId": "uuid",
    "status": "completed",
    "jobStatus": {
      "jobId": "job-uuid",
      "state": "completed",
      "progress": 100
    }
  }
}
```

### 2. **RAG Query with Conversation Memory**

#### Query Documents
```bash
POST /api/v1/rag/query
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "question": "What is the refund policy?",
  "documentId": "uuid", // optional - auto-creates conversation if provided
  "conversationId": "uuid", // optional - continues existing conversation
  "maxChunks": 5 // for maxi
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "answer": "The refund policy allows...",
    "sources": [
      {
        "chunkId": "uuid",
        "content": "Refund Policy: ...",
        "similarity": 0.95,
        "documentTitle": "Company Policies"
      }
    ],
    "metadata": {
      "model": "gpt-4o-mini",
      "promptVersion": "v1",
      "tokensUsed": { "prompt": 150, "completion": 80, "total": 230 },
      "costUsd": 0.0005,
      "latencyMs": 1200,
      "fallbackUsed": false,
      "confidenceLevel": "high",
      "hasMemory": true
    },
    "conversationId": "uuid"
  }
}
```

#### Get Document Chunks
```bash
GET /api/v1/rag/documents/:documentId/chunks
Authorization: Bearer <your-jwt-token>
```

#### Search Similar Documents
```bash
POST /api/v1/rag/search
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "query": "refund policy",
  "limit": 10
}
```

### 3. **Conversations**

#### Create Conversation
```bash
POST /api/v1/conversations
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "documentId": "uuid",
  "title": "Conversation about refund policy"
}
```

#### List Conversations
```bash
GET /api/v1/conversations?page=1&limit=20&status=active
Authorization: Bearer <your-jwt-token>
```

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "title": "Conversation about refund policy",
      "status": "active",
      "lastMessageAt": "2024-01-15T10:00:00Z",
      "messageCount": 5,
      "lastMessagePreview": "What about..."
    }
  ],
  "meta": {
    "total": 10,
    "page": 1,
    "limit": 20
  }
}
```

#### Get Conversation
```bash
GET /api/v1/conversations/:id
Authorization: Bearer <your-jwt-token>
```

#### Update Conversation
```bash
PUT /api/v1/conversations/:id
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "title": "Updated title",
  "status": "archived"
}
```

#### Delete Conversation
```bash
DELETE /api/v1/conversations/:id
Authorization: Bearer <your-jwt-token>
```

#### Send Message to Conversation
```bash
POST /api/v1/conversations/:id/messages
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "message": "What is the refund policy?"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "userMessage": {
      "id": "uuid",
      "role": "user",
      "content": "What is the refund policy?"
    },
    "assistantMessage": {
      "id": "uuid",
      "role": "assistant",
      "content": "The refund policy allows...",
      "sources": [...]
    }
  }
}
```

### 4. **Agent System**

#### Run Agent Chat
```bash
POST /api/v1/agent/chat
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "question": "Research the latest AI trends",
  "documentId": "uuid", // optional
  "conversationId": "uuid" // optional
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "answer": "Based on my research...",
    "sources": [...],
    "confidence": 0.85,
    "metadata": {
      "iterations": 3,
      "costUsd": 0.015,
      "terminationReason": "completed",
      "toolsUsed": ["web_search", "read_document"],
      "durationMs": 5000
    }
  }
}
```

#### Kill Agent Execution (Admin Only)
```bash
POST /api/v1/agents/:executionId/kill
Authorization: Bearer <your-jwt-token>
```

**Response:**
```json
{
  "success": true,
  "message": "Agent execution marked for cancellation",
  "data": {
    "executionId": "uuid",
    "status": "cancelling"
  }
}
```

### 5. **Review Queue**

#### Add to Review Queue
```bash
POST /api/v1/review-queue
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "messageId": "uuid",
  "documentId": "uuid",
  "question": "What is the refund policy?",
  "generatedAnswer": "The refund policy allows...",
  "confidence": 0.75,
  "sources": [
    { "chunkId": "uuid", "score": 0.95 }
  ]
}
```

#### List Reviews (Admin/Moderator Only)
```bash
GET /api/v1/review-queue?status=PENDING&limit=20&page=1&minConfidence=0.5
Authorization: Bearer <your-jwt-token>
```

#### Get Review (Admin Only)
```bash
GET /api/v1/review-queue/:id
Authorization: Bearer <your-jwt-token>
```

#### Process Review (Approve/Edit/Reject)
```bash
PUT /api/v1/review-queue/:reviewId
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

# Approve
{
  "action": "approve"
}

# Edit
{
  "action": "edit",
  "editedAnswer": "Corrected answer",
  "reviewerNotes": "Fixed hallucination"
}

# Reject
{
  "action": "reject",
  "reviewerNotes": "Incorrect answer"
}
```

### 6. **Admin Endpoints**

#### Update User Role (Admin Only)
```bash
PUT /api/v1/admin/users/:userId/role
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "role": "moderator" // or "admin", "user"
}
```

#### List Users (Admin Only)
```bash
GET /api/v1/admin/users?page=1&limit=20&role=user&tier=pro&search=john
Authorization: Bearer <your-jwt-token>
```

#### Get User Permissions (Admin Only)
```bash
GET /api/v1/admin/users/:userId/permissions
Authorization: Bearer <your-jwt-token>
```

#### Get User Profile (Admin Only)
```bash
GET /api/v1/admin/users/:id
Authorization: Bearer <your-jwt-token>
```

#### Soft Delete User (Admin Only)
```bash
DELETE /api/v1/admin/users/:id
Authorization: Bearer <your-jwt-token>
```

#### Get Cache Statistics (Admin Only)
```bash
GET /api/v1/admin/cache/stats
Authorization: Bearer <your-jwt-token>
```

#### Clear Cache (Admin Only)
```bash
DELETE /api/v1/admin/cache/clear
Authorization: Bearer <your-jwt-token>
```

### 7. **Queue Management (Admin Only)**

#### Get Queue Statistics
```bash
GET /api/v1/admin/queue/stats
Authorization: Bearer <your-jwt-token>
```

**Response:**
```json
{
  "success": true,
  "data": {
    "queue": {
      "waiting": 5,
      "active": 3,
      "completed": 150,
      "failed": 2,
      "delayed": 0,
      "total": 160
    },
    "worker": {
      "concurrency": 3,
      "processingCount": 3
    },
    "performance": {
      "avgCompletionTimeMs": 2500,
      "successRate": "98.75",
      "totalProcessed": 152
    }
  }
}
```

#### List Jobs
```bash
GET /api/v1/admin/jobs?state=waiting&limit=50&page=1
Authorization: Bearer <your-jwt-token>
```

**States:** `waiting`, `active`, `completed`, `failed`, `delayed`, `all`

#### Get Job Details
```bash
GET /api/v1/admin/jobs/:jobId
Authorization: Bearer <your-jwt-token>
```

#### Get Job Logs
```bash
GET /api/v1/admin/jobs/:jobId/logs
Authorization: Bearer <your-jwt-token>
```

#### Remove/Cancel Job
```bash
DELETE /api/v1/admin/jobs/:jobId
Authorization: Bearer <your-jwt-token>
```

### 8. **Dead-Letter Queue (Admin Only)**

#### List Dead-Letter Jobs
```bash
GET /api/v1/admin/dead-letter?limit=50&page=1
Authorization: Bearer <your-jwt-token>
```

#### Retry Dead-Letter Job
```bash
POST /api/v1/admin/dead-letter/:jobId/retry
Authorization: Bearer <your-jwt-token>
```

#### Remove Dead-Letter Job
```bash
DELETE /api/v1/admin/dead-letter/:jobId
Authorization: Bearer <your-jwt-token>
```

### 9. **Document Chat (Legacy)**

#### Chat with Document
```bash
POST /api/v1/documents/:id/chat
Content-Type: application/json
Authorization: Bearer <your-jwt-token>

{
  "question": "What is the refund policy?",
  "conversationId": "uuid" // optional
}
```

#### Get Document Chat History
```bash
GET /api/v1/documents/:id/chat/history?limit=20&cursor=uuid
Authorization: Bearer <your-jwt-token>
```

### 10. **Prompt Management (Database Operations)**
Prompt templates are managed directly in the database. Use SQL or a database client to manage prompts.

**View Active Prompts:**
```sql
SELECT * FROM prompt_templates WHERE isActive = true;
```

**Create New Prompt Version:**
```sql
INSERT INTO prompt_templates (taskType, version, name, content, isActive, metadata)
VALUES ('chat', 'v2', 'RAG Chat - Improved', 'Your new prompt content here', true, '{"author": "admin", "changelog": "Improved context handling"}');
```

**Activate Different Version:**
```sql
-- Deactivate old version
UPDATE prompt_templates SET isActive = false WHERE taskType = 'chat' AND version = 'v1';

-- Activate new version
UPDATE prompt_templates SET isActive = true WHERE taskType = 'chat' AND version = 'v2';
```

**A/B Testing Setup:**
```sql
-- Mark multiple versions as active for A/B testing
UPDATE prompt_templates SET isActive = true WHERE taskType = 'chat' AND version IN ('v1', 'v2');
```

**Bust Prompt Cache (via code):**
```typescript
import { bustPromptCache } from './src/services/mcp.service';
await bustPromptCache('chat'); // Instant activation
```

### 11. **AI Audit Log Queries**
Query the audit log to analyze AI usage and performance.

**Query by User:**
```sql
SELECT * FROM ai_audit_logs WHERE userId = 'user-id' ORDER BY createdAt DESC LIMIT 10;
```

**Query by Task Type:**
```sql
SELECT taskType, model, COUNT(*) as request_count, AVG(costUsd) as avg_cost, AVG(latencyMs) as avg_latency
FROM ai_audit_logs
WHERE createdAt >= NOW() - INTERVAL '24 hours'
GROUP BY taskType, model;
```

**Query Fallback Usage:**
```sql
SELECT model, COUNT(*) as fallback_count, COUNT(*) * 100.0 / (SELECT COUNT(*) FROM ai_audit_logs) as percentage
FROM ai_audit_logs
WHERE fallbackUsed = true
GROUP BY model;
```

**Query High-Cost Requests:**
```sql
SELECT * FROM ai_audit_logs
WHERE costUsd > 0.01
ORDER BY costUsd DESC
LIMIT 20;
```

**Query by Model Performance:**
```sql
SELECT model, AVG(latencyMs) as avg_latency, AVG(costUsd) as avg_cost, COUNT(*) as total_requests
FROM ai_audit_logs
WHERE createdAt >= NOW() - INTERVAL '7 days'
GROUP BY model
ORDER BY avg_latency;
```

## 🔧 Setup Instructions

### 1. **Start Services**
Make sure your Docker containers are running:
```bash
# PostgreSQL with pgvector
docker run -d \
  --name docuchat-postgres \
  -e POSTGRES_USER=docuchat \
  -e POSTGRES_PASSWORD=docuchat_dev \
  -e POSTGRES_DB=docuchat \
  -p 5432:5432 \
  pgvector/pgvector:pg16

# Redis (if not already running)
docker run -d \
  --name docuchat-redis \
  -p 6379:6379 \
  redis:alpine
```

### 2. **Database Setup**
```bash
# Enable pgvector extension
docker exec -it docuchat-postgres psql -U docuchat -d docuchat -c "CREATE EXTENSION IF NOT EXISTS vector;"

# Run migrations
cd c:\docuchat
npx prisma db push

# Create HNSW index
docker exec -it docuchat-postgres psql -U docuchat -d docuchat -c "CREATE INDEX ON \"Chunk\" USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);"

# Seed initial prompt templates
npx ts-node prisma/seed.ts
```

### 3. **Start Server**
```bash
cd c:\docuchat
npm run dev
```

## 🧪 Testing Workflow

### 1. **Register/Login**
```bash
# Register user
POST /api/v1/auth/register
{
  "email": "test@example.com",
  "password": "password123"
}

# Login
POST /api/v1/auth/login
{
  "email": "test@example.com",
  "password": "password123"
}
```

### 2. **Upload Document**
Use the document upload endpoint (file or text) to test document processing and queueing.

```bash
POST /api/v1/documents
{
  "title": "Test Document",
  "content": "Document content for testing RAG functionality..."
}
```

Check processing status:
```bash
GET /api/v1/documents/:id/status
```

### 3. **Query with Conversation Memory**
Test the RAG functionality with conversation memory support.

```bash
# First question (creates conversation)
POST /api/v1/rag/query
{
  "question": "What is the refund policy?",
  "documentId": "uuid",
  "maxChunks": 5
}

# Follow-up question (uses conversation memory)
POST /api/v1/rag/query
{
  "question": "How long do I have to return?",
  "conversationId": "uuid-from-first-response",
  "maxChunks": 5
}
```

### 4. **Test Conversation API**
Create and manage conversations independently.

```bash
# Create conversation
POST /api/v1/conversations
{
  "documentId": "uuid",
  "title": "Refund Policy Discussion"
}

# List conversations
GET /api/v1/conversations

# Send message
POST /api/v1/conversations/:id/messages
{
  "message": "What is the refund policy?"
}
```

### 5. **Test Agent System**
Test the agent with tool calling capabilities.

```bash
POST /api/v1/agent/chat
{
  "question": "Research the latest AI trends",
  "conversationId": "uuid" // optional
}
```

Monitor agent execution and use kill switch if needed:
```bash
POST /api/v1/agents/:executionId/kill
```

### 6. **Test Review Queue**
Add low-confidence answers to review queue and process them.

```bash
# Add to review queue
POST /api/v1/review-queue
{
  "messageId": "uuid",
  "documentId": "uuid",
  "question": "...",
  "generatedAnswer": "...",
  "confidence": 0.6,
  "sources": [...]
}

# List reviews (admin/moderator)
GET /api/v1/review-queue?status=PENDING

# Approve/edit/reject
PUT /api/v1/review-queue/:reviewId
{
  "action": "approve"
}
```

### 7. **Test Admin Queue Management**
Monitor and manage document processing queues.

```bash
# Get queue stats
GET /api/v1/admin/queue/stats

# List jobs
GET /api/v1/admin/jobs?state=waiting

# Get job details
GET /api/v1/admin/jobs/:jobId

# Cancel job
DELETE /api/v1/admin/jobs/:jobId
```

### 8. **Test Dead-Letter Queue**
Handle failed jobs.

```bash
# List dead-letter jobs
GET /api/v1/admin/dead-letter

# Retry failed job
POST /api/v1/admin/dead-letter/:jobId/retry
```

### 9. **Test MCP Service**
Make a RAG query and observe the MCP response fields (model, cost, latency, fallback, confidence).

### 10. **Run Unit Tests**
```bash
npm run test:unit
```
Tests chunking, conversation memory, and MCP service logic.

### 11. **Run Integration Tests**
```bash
npm run test:integration
```
Tests RAG retrieval quality and ownership isolation.

### 12. **Run E2E Tests**
```bash
npm run test:e2e
```
Tests full pipeline with Supertest including authentication.

### 13. **Run Manual Evaluation**
```bash
npm run test:evaluation
```
Runs the manual RAG evaluation with scoring rubric.

### 14. **Check Audit Logs**
Query the ai_audit_logs table to verify audit logging is working correctly.

### 15. **Test Prompt Management**
Create a new prompt version in the database and test cache busting.

## 🔍 Current Limitations

### **File Upload**
- PDF processing may have dependency issues with pdf-parse
- Some file formats may not be fully supported

### **Dependencies**
Some npm packages (multer, pdf-parse) need manual installation:
```bash
npm install multer pdf-parse @types/multer @types/pdf-parse
```

### **MCP Service**
- Requires valid OpenAI API key in environment variables
- Budget enforcement is per-day, not per-request
- Prompt cache has 5-minute TTL (can be busted for instant activation)

## 📝 Next Steps

### **Enhancements**
1. Add complexity-based model routing (query length, keywords)
2. Implement LLM-classified routing (use cheap model to classify complexity)
3. Add prompt performance metrics and A/B test analysis
4. Implement prompt rollback UI or admin interface
5. Add real-time budget alerts
6. Implement rate limiting per user tier

### **Monitoring**
1. Set up Prometheus metrics dashboard
2. Create alerting for high fallback usage
3. Monitor cost per user tier
4. Track prompt version performance

## 🎯 What You Can Test Now

### **Core Features**
1. **Document Upload** (text-based and file-based with queue processing)
2. **Chunking** (intelligent text splitting with overlap)
3. **Vector Storage** (pgvector integration with HNSW indexes)
4. **Similarity Search** (cosine similarity search)
5. **RAG Queries** (context retrieval + answer generation)
6. **Caching** (content hashing for embeddings)
7. **Cost Tracking** (token usage logging)
8. **Conversation Memory** (context across multiple questions)
9. **Rolling Summaries** (automatic conversation summarization)

### **Conversation API**
1. **Create Conversations** (standalone or linked to documents)
2. **List Conversations** (with pagination and filtering)
3. **Send Messages** (creates user and assistant messages)
4. **Update Conversations** (title, status)
5. **Delete Conversations** (soft delete)
6. **Message History** (cursor-based pagination)

### **Agent System**
1. **Agent Chat** (tool-calling AI agent)
2. **Tool Registry** (web search, document read, etc.)
3. **Kill Switch** (admin can cancel running agents)
4. **Execution Tracking** (iterations, cost, trace logs)
5. **Confidence Scoring** (agent response confidence)

### **Review Queue**
1. **Add to Queue** (low-confidence answers)
2. **List Reviews** (admin/moderator access)
3. **Approve/Edit/Reject** (human-in-the-loop)
4. **Audit Trail** (review actions logged)
5. **Confidence Filtering** (filter by confidence range)

### **Queue Management**
1. **Queue Statistics** (waiting, active, completed, failed)
2. **Job Listing** (filter by state, pagination)
3. **Job Details** (progress, logs, errors)
4. **Job Cancellation** (remove waiting jobs)
5. **Dead-Letter Queue** (failed job handling)
6. **Job Retry** (re-queue failed jobs)

### **Admin Features**
1. **User Management** (list, update role, soft delete)
2. **Role Management** (user, moderator, admin)
3. **Cache Management** (stats, clear cache)
4. **Permission Testing** (cache-based permissions)
5. **Queue Monitoring** (real-time queue stats)

### **MCP Service Features**
1. **Budget Enforcement** (per-user daily limits)
2. **Prompt Resolution** (database-backed with versioning)
3. **Model Routing** (task-based model selection)
4. **Fallback Chains** (automatic model fallback)
5. **Cost Calculation** (model-specific pricing)
6. **Audit Logging** (comprehensive AI request tracking)
7. **Confidence Levels** (chat response scoring)
8. **Prompt A/B Testing** (deterministic user-based splits)
9. **Cache Busting** (instant prompt activation)

### **Testing Infrastructure**
1. **Unit Tests** (chunking, memory, MCP service)
2. **Integration Tests** (RAG retrieval, ownership)
3. **E2E Tests** (full pipeline with Supertest)
4. **Manual Evaluation** (scoring rubric 1-5)
5. **Test Helpers** (JWT token generation)

The complete pipeline is functional with production-ready MCP service integration, conversation memory, agent system, and comprehensive admin tools!
