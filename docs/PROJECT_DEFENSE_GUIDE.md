# Project Defense Guide

## Table of Contents
1. [System Architecture Overview](#system-architecture-overview)
2. [Core Services](#core-services)
3. [Agent System](#agent-system)
4. [MCP Service](#mcp-service)
5. [Database & Data Models](#database--data-models)
6. [API Routes & Middleware](#api-routes--middleware)
7. [Queue System](#queue-system)
8. [Security & Authentication](#security--authentication)
9. [Monitoring & Logging](#monitoring--logging)

---

## System Architecture Overview

### High-Level Architecture
```
Client → API Routes → Middleware → Services → Database/External APIs
                    ↓
                 Queue System (BullMQ)
                    ↓
                 Workers (Async Processing)
```

### Key Architectural Decisions

#### 1. **Service-Oriented Architecture**
**Decision**: Separated business logic into distinct services (RAG, Search, Embedding, Conversation, etc.)

**Rationale**:
- **Single Responsibility**: Each service handles one domain (e.g., `rag.service.ts` handles RAG queries only)
- **Testability**: Services can be unit tested in isolation
- **Reusability**: Services can be used across multiple routes (e.g., `semanticSearch` used by RAG, conversations, and agents)
- **Maintainability**: Changes to one service don't affect others

**Example**:
```typescript
// semanticSearch is used by:
// 1. RAG service for document queries
// 2. Conversation service for message context
// 3. Agent tools for document search
```

#### 2. **Layered Architecture**
**Decision**: Clear separation between routes, middleware, services, and data access

**Rationale**:
- **Routes**: Handle HTTP concerns (validation, parsing, response formatting)
- **Middleware**: Cross-cutting concerns (auth, rate limiting, sanitization)
- **Services**: Business logic and orchestration
- **Data Access**: Prisma ORM for database operations

**Benefits**:
- Easy to swap implementations (e.g., change ORM without affecting services)
- Clear boundaries for testing
- Follows industry best practices (Clean Architecture)

#### 3. **Event-Driven Architecture**
**Decision**: Implemented event system for agent operations and audit trails

**Rationale**:
- **Decoupling**: Components communicate via events without direct dependencies
- **Extensibility**: New listeners can be added without modifying core logic
- **Observability**: Events provide hooks for monitoring and analytics

---

## Core Services

### 1. RAG Service (`rag.service.ts`)

#### Purpose
Implements the complete Retrieval-Augmented Generation pipeline for document Q&A.

#### Key Components

**a) Semantic Search Integration**
```typescript
const searchResults = await semanticSearch({
  query: query.question,
  userId: query.userId,
  documentId: query.documentId,
  topK: maxChunks
});
```

**Why semantic search?**
- Vector similarity captures semantic meaning, not just keyword matching
- pgvector provides efficient cosine similarity search
- Enables finding relevant content even with different wording

**b) Context Assembly**
```typescript
const context = assembleContext(searchResults);
```

**Why assemble context?**
- LLMs have token limits; we need to fit chunks within context window
- Prioritizes chunks by similarity score
- Includes chunk metadata for citations

**c) Conversation Memory**
```typescript
const memory = await ConversationMemoryService.getMemory(
  query.conversationId,
  query.userId
);
```

**Why conversation memory?**
- Enables multi-turn conversations with context awareness
- Reduces repetitive information
- Improves answer quality by remembering previous exchanges

**d) Confidence Scoring**
```typescript
const confidenceScore = this.determineConfidenceScore(assembledContext);
const confidenceLevel = this.getConfidenceLevel(confidenceScore);
```

**Why confidence scoring?**
- Not all answers are equally reliable
- Low confidence answers need human review
- Helps users understand answer reliability
- Thresholds (0.6 high, 0.4 medium) based on semantic search realities

**e) Review Queue Integration**
```typescript
if (confidenceScore < confidenceThreshold) {
  await addToReviewQueue({...});
}
```

**Why review queue?**
- Human-in-the-loop for low-confidence answers
- Prevents hallucinations from reaching users
- Enables continuous improvement of the system

#### Design Decisions

**1. Transaction Timeout (30 seconds)**
```typescript
await prisma.$transaction(async (tx) => {
  // RAG pipeline
}, { timeout: 30000 });
```

**Why 30 seconds?**
- RAG involves: DB queries → embedding generation → vector search → LLM call → DB writes
- OpenAI calls can take 2-5 seconds
- Default 5-second timeout was too short
- 30 seconds provides buffer while preventing runaway transactions

**2. Confidence Threshold (0.4 default)**
```typescript
const confidenceThreshold = parseFloat(
  process.env.REVIEW_QUEUE_CONFIDENCE_THRESHOLD || '0.4'
);
```

**Why 0.4?**
- Semantic search scores often 0.3-0.5 for relevant content
- Boosts applied for chunk count and top score
- Balances false positives vs false negatives
- Configurable via environment variable

---

### 2. Search Service (`search.service.ts`)

#### Purpose
Performs semantic vector search on document chunks using pgvector.

#### Key Implementation

**a) Vector Embedding**
```typescript
const queryEmbedding = await generateEmbeddingCached(query, userId);
const vectorStr = `[${queryEmbedding.join(',')}]`;
```

**Why embedding generation?**
- Converts text to vector representation
- Captures semantic meaning
- Enables similarity search

**b) pgvector Integration**
```typescript
results = await prisma.$queryRaw`
  SELECT
    c.id AS "chunkId",
    c."documentId",
    d.title AS "documentTitle",
    c.content,
    c.index AS "chunkIndex",
    1 - (c.embedding <=> ${vectorStr}::vector) AS score
  FROM chunks c
  JOIN documents d ON c."documentId" = d.id
  WHERE d."userId" = ${userId}
  ORDER BY score DESC
  LIMIT ${topK}
`;
```

**Why raw SQL with pgvector?**
- Prisma doesn't support pgvector operators natively
- Raw SQL provides full vector search capabilities
- `<=>` operator for cosine distance (1 - cosine similarity)
- Efficient for large datasets

**c) Ownership Filtering**
```typescript
WHERE d."userId" = ${userId}
```

**Why ownership filtering?**
- Multi-tenant security requirement
- Users can only search their own documents
- Prevents data leakage between users

**d) Document-Specific Search**
```typescript
if (documentId) {
  // Search within specific document
} else {
  // Search across all user documents
}
```

**Why optional documentId?**
- Flexibility for different use cases
- Document-specific search for focused queries
- Cross-document search for broader queries

---

### 3. Embedding Service (`embedding.service.ts`)

#### Purpose
Generates text embeddings using OpenAI's embedding models with caching.

#### Key Features

**a) Caching Layer**
```typescript
export async function generateEmbeddingCached(
  text: string,
  userId: string
): Promise<number[]> {
  const cacheKey = `embedding:${hashText(text)}`;
  const cached = await redisConnection.get(cacheKey);
  if (cached) return JSON.parse(cached);
  
  const embedding = await generateEmbedding(text);
  await redisConnection.set(cacheKey, JSON.stringify(embedding), 'EX', 86400);
  return embedding;
}
```

**Why caching?**
- Embeddings are deterministic (same text → same vector)
- Reduces API costs (OpenAI charges per token)
- Improves latency (cache hit ~1ms vs API call ~500ms)
- 24-hour TTL balances freshness vs cost

**b) Hash-Based Cache Keys**
```typescript
const cacheKey = `embedding:${hashText(text)}`;
```

**Why hash-based keys?**
- Text can be long (up to 8192 tokens)
- Hash produces fixed-length key
- Reduces Redis memory usage
- Fast lookup

**c) Model Selection**
```typescript
const model = 'text-embedding-3-small'; // Cost-effective
```

**Why text-embedding-3-small?**
- $0.02 per 1M tokens (vs $0.13 for large)
- 1536 dimensions (sufficient for semantic search)
- Good performance for most use cases
- Cost optimization without significant quality loss

---

### 4. Conversation Service (`conversation.services.ts`)

#### Purpose
Manages conversations and messages with RAG-powered responses.

#### Key Implementation

**a) Transaction-Based Message Creation**
```typescript
return await prisma.$transaction(async (tx) => {
  // 1. Save user message
  const userMessage = await tx.message.create({...});
  
  // 2. Load conversation history
  const history = await tx.message.findMany({...});
  
  // 3. Semantic search
  const searchResults = await semanticSearch({...});
  
  // 4. Generate RAG response
  const ragResponse = await generateRAGResponse({...});
  
  // 5. Save assistant message
  const assistantMessage = await tx.message.create({...});
  
  // 6. Log usage
  await tx.usageLog.create({...});
  
  // 7. Update conversation
  await tx.conversation.update({...});
  
  return { userMessage, assistantMessage };
}, { timeout: 30000 });
```

**Why transaction?**
- **Atomicity**: All operations succeed or fail together
- **Consistency**: Prevents partial state (e.g., user message saved but assistant message failed)
- **Isolation**: Concurrent requests don't interfere
- **Durability**: Committed changes persist

**b) Confidence Scoring for Messages**
```typescript
const confidenceScore = determineConfidenceScore(context);
const confidenceLevel = getConfidenceLevel(confidenceScore);
```

**Why confidence in conversations?**
- Users need to know answer reliability
- Enables UI indicators (e.g., confidence badges)
- Helps users decide when to verify answers

**c) No Review Queue for Messages**
```typescript
// Removed review queue integration per user request
// Only confidence scoring retained
```

**Why no review queue?**
- Conversations are real-time; review queue adds latency
- User can see confidence and decide
- Reduces operational overhead
- Different use case from RAG queries (research vs chat)

---

## Agent System

### Purpose
Autonomous agent that uses tools to answer complex queries through multi-step reasoning.

### Architecture

**1. Tool Registry**
```typescript
export const TOOL_REGISTRY: Record<string, ToolDefinition> = {
  search_documents: searchDocumentsTool,
  final_answer: finalAnswerTool,
};
```

**Why tool registry?**
- Centralized tool management
- Easy to add new tools
- Type-safe tool definitions
- Enables action whitelisting

**2. Agent Loop**
```typescript
while (iteration < config.maxIterations) {
  // THINK: Ask model what to do
  const response = await openaiWithBreaker.chatCompletion(...);
  
  if (!assistantMessage.tool_calls) {
    // Model wants to respond directly
    return buildResult(...);
  }
  
  // ACT: Execute tools
  for (const toolCall of assistantMessage.tool_calls) {
    const result = await tool.handler(...);
    messages.push({ role: 'tool', content: JSON.stringify(result) });
  }
  
  // Continue to next iteration
}
```

**Why iterative loop?**
- Complex queries may require multiple tool calls
- Model can reason about tool results
- Enables multi-step problem solving
- Prevents infinite loops with maxIterations

**3. Kill Switch**
```typescript
const currentExecution = await prisma.agentExecution.findUnique({...});
if (currentExecution?.cancelled) {
  return buildResult('cancelled', ...);
}
```

**Why kill switch?**
- Long-running agents can be stopped
- User control over expensive operations
- Prevents runaway costs
- Safety mechanism

**4. Cost Ceiling**
```typescript
if (totalCostUsd >= config.costCeilingUsd) {
  return buildResult('cost_limit', ...);
}
```

**Why cost ceiling?**
- Prevents unexpected charges
- Budget control per request
- Default $0.50 ceiling
- Configurable per request

**5. Sources Extraction**
```typescript
const sourcesSet = new Set<string>();
if (toolName === 'search_documents' && result.data?.results) {
  result.data.results.forEach((r: any) => {
    if (r.document) {
      sourcesSet.add(r.document);
    }
  });
}
```

**Why extract sources?**
- Transparency in agent reasoning
- Users can verify information sources
- Deduplication via Set prevents duplicates
- Similar to RAG citations

**6. Trace Logging**
```typescript
trace.push({
  step: iteration,
  phase: 'think' | 'act' | 'observe',
  tool: toolName,
  input: toolArgs,
  output: result.data,
  durationMs: Date.now() - stepStart,
  costUsd: stepCost,
});
```

**Why trace logging?**
- Debugging agent behavior
- Understanding reasoning chain
- Cost analysis per step
- Performance optimization

---

## MCP Service

### Purpose
Centralized Model Context Protocol service for all LLM calls with budget enforcement, model routing, and audit logging.

### Architecture

**1. Six-Step Pipeline**
```typescript
export async function mcpComplete(options: {
  taskType: 'chat' | 'embedding' | 'agent' | 'summary';
  userId: string;
  prompt: string;
  ...
}): Promise<MCPResult> {
  // 1. Budget Enforcement
  await enforceBudget(userId, taskType);
  
  // 2. Prompt Version Resolution
  const { content, version } = await resolvePrompt(taskType);
  
  // 3. Model Routing
  const model = routeModel(taskType);
  
  // 4. Call with Fallback
  const { response, fallbackUsed, usage } = await callWithFallback(...);
  
  // 5. Cost Tracking
  const costUsd = calculateCost(usage, model);
  
  // 6. Audit Logging
  await auditLog({...});
  
  return { response, costUsd, model, ... };
}
```

**Why six-step pipeline?**
- **Separation of concerns**: Each step handles one responsibility
- **Testability**: Steps can be unit tested independently
- **Flexibility**: Easy to add new steps (e.g., rate limiting)
- **Observability**: Each step logs for debugging

**2. Budget Enforcement**
```typescript
async function enforceBudget(userId: string, taskType: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const tier = user.tier || 'free';
  const dailyLimit = TIER_BUDGETS[tier];
  
  const todaySpend = await getDailySpend(userId);
  if (todaySpend >= dailyLimit) {
    throw new Error('Budget exceeded');
  }
}
```

**Why budget enforcement?**
- Prevents unexpected charges
- Tier-based limits (free: $1, pro: $10, enterprise: $100)
- Protects both user and provider
- Enforced before any API call

**3. Prompt Versioning**
```typescript
async function resolvePrompt(taskType: string) {
  const cacheKey = `prompt:${taskType}`;
  const cached = await promptCache.get(cacheKey);
  if (cached) return cached;
  
  const prompt = await prisma.promptTemplate.findFirst({
    where: { taskType, isActive: true }
  });
  
  promptCache.set(cacheKey, prompt, 300000); // 5-minute TTL
  return { content: prompt.content, version: prompt.version };
}
```

**Why database-backed prompts?**
- No deployment required to update prompts
- Rollback by activating previous version
- A/B testing capability
- Changelog tracking
- 5-minute cache for performance

**4. Model Routing with Fallback**
```typescript
const MODEL_ROUTING = {
  chat: 'gpt-4o-mini',
  embedding: 'text-embedding-3-small',
  agent: 'gpt-4o',
  summary: 'gpt-4o-mini',
};

const FALLBACK_CHAINS = {
  'gpt-4o': ['gpt-4o', 'gpt-4o-mini'],
  'gpt-4o-mini': ['gpt-4o-mini', 'gpt-4o'],
};
```

**Why model routing?**
- **Cost optimization**: Use cheaper models for simple tasks
- **Quality**: Use best models for complex reasoning
- **Fallback**: Automatic degradation on failures
- **Centralized config**: Easy to update models

**Why fallback chains?**
- Resilience against model outages
- Graceful degradation
- Tracks fallback usage for monitoring
- Prevents complete failures

**5. Cost Tracking**
```typescript
function calculateCost(usage: Usage, model: string): number {
  const config = MODELS[model];
  const inputCost = (usage.inputTokens / 1_000_000) * config.costPerMillionInput;
  const outputCost = (usage.outputTokens / 1_000_000) * config.costPerMillionOutput;
  return inputCost + outputCost;
}
```

**Why accurate cost tracking?**
- Uses actual model used (not intended)
- Reflects fallback model pricing
- Single source of truth for pricing
- Enables budget enforcement

**6. AI Audit Log**
```typescript
await prisma.aIAuditLog.create({
  data: {
    userId,
    correlationId,
    taskType,
    model,
    promptVersion,
    inputTokens,
    outputTokens,
    costUsd,
    latencyMs,
    fallbackUsed,
    inputSummary: prompt.substring(0, 500),
    outputSummary: response.substring(0, 500),
  }
});
```

Why dedicated AI audit log?
- Separate from general usage logs
- Searchable input/output summaries for debugging
- Fallback tracking for monitoring degradation
- Token-level cost analysis
- Queryable by user, task type, model, and time

---

## Database & Data Models

### Prisma Schema Design

**1. Document Model**
```prisma
model Document {
  id          String   @id @default(uuid())
  userId      String
  title       String
  content     String   @db.Text
  status      String   @default("processing")
  chunks      Chunk[]
  conversations Conversation[]
  
  @@index([userId])
  @@index([status])
}
```

**Why this design?**
- `userId` index for fast user-specific queries
- `status` index for processing queue filtering
- `@db.Text` for large content (PostgreSQL text type)
- Relations to chunks and conversations

**2. Chunk Model**
```prisma
model Chunk {
  id         String   @id @default(uuid())
  documentId String
  content    String   @db.Text
  embedding  Unsupported("vector(1536)")?
  index      Int
  document   Document @relation(fields: [documentId], references: [id])
  
  @@index([documentId])
}
```

**Why pgvector for embeddings?**
- Native PostgreSQL extension
- Efficient vector similarity search
- No external vector database needed
- ACID compliance with other data

**3. Message Model**
```prisma
model Message {
  id             String   @id @default(uuid())
  conversationId String
  role           String
  content        String   @db.Text
  tokenCount     Int?
  model          String?
  temperature    Float?
  confidence     String?
  
  conversation   Conversation @relation(fields: [conversationId], references: [id])
  
  @@index([conversationId])
}
```

**Why confidence field?**
- Tracks answer reliability
- Enables UI indicators
- Helps with review queue decisions
- Separate from metadata for querying

**4. AgentExecution Model**
```prisma
model AgentExecution {
  id                String   @id @default(uuid())
  executionId       String   @unique
  userId            String
  question          String   @db.Text
  status            String
  cancelled         Boolean  @default(false)
  cancelledAt       DateTime?
  cancelledBy       String?
  iterations        Int
  totalCostUsd      Float
  terminationReason String
  trace             Json
  completedAt       DateTime
  
  @@index([executionId])
  @@index([userId])
  @@index([status])
}
```

**Why this model?**
- `executionId` for external tracking (kill switch)
- `cancelled` flag for stop capability
- `trace` JSON for debugging
- Multiple indexes for various query patterns

**5. AIAuditLog Model**
```prisma
model AIAuditLog {
  id            String   @id @default(uuid())
  userId        String
  correlationId String
  taskType      String
  model         String
  promptVersion String
  inputTokens   Int
  outputTokens  Int
  costUsd       Float
  latencyMs     Int
  fallbackUsed  Boolean
  inputSummary  String   @db.Text
  outputSummary String   @db.Text
  createdAt     DateTime @default(now())
  
  @@index([userId, createdAt])
  @@index([taskType, createdAt])
  @@index([model, createdAt])
}
```

**Why dedicated audit log?**
- Separate from operational logs
- Optimized for analytics queries
- Input/output summaries for debugging
- Multiple indexes for different query patterns

---

## API Routes & Middleware

### Route Organization

**1. RAG Routes (`rag.routes.ts`)**
```typescript
router.post('/query', authenticate, async (req, res) => {
  const result = await RAGService.query({...});
  res.json({ success: true, data: result });
});
```

**Why separate RAG routes?**
- Clear API boundary for RAG functionality
- Easy to version (e.g., /api/v1/rag)
- Separate rate limiting policies
- Independent authentication/authorization

**2. Conversation Routes (`conversations.routes.ts`)**
```typescript
router.post('/:id/messages', authenticate, sanitizeInput, async (req, res) => {
  const result = await sendMessage({...});
  res.json({ success: true, data: result });
});
```

**Why sanitizeInput middleware?**
- Prevents XSS attacks
- Sanitizes request body, query, and params
- Populates `sanitizedParams` and `sanitizedBody`
- Applied before validation

**3. Document Routes (`documents.routes.ts`)**
```typescript
router.post('/', authenticate, uploadLimiter, upload.single('file'), async (req, res) => {
  // File upload or direct text
});
```

**Why multer for uploads?**
- Handles multipart/form-data
- Memory storage for processing
- File size limits (10MB)
- MIME type filtering

### Middleware Stack

**1. Authentication (`authenticate`)**
```typescript
export function authenticate(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  req.user = decoded;
  next();
}
```

**Why JWT authentication?**
- Stateless (no session storage)
- Scalable across multiple servers
- Standard industry practice
- Easy to integrate with frontend

**2. Rate Limiting (`uploadLimiter`, `chatLimiter`)**
```typescript
const TIER_LIMITS = {
  api: {
    free: { windowMs: 60 * 1000, max: 100 },
    pro: { windowMs: 60 * 1000, max: 500 },
    enterprise: { windowMs: 60 * 1000, max: 2000 },
  },
};
```

**Why tier-based rate limiting?**
- Fair resource allocation
- Prevents abuse
- Incentivizes upgrades
- Redis-backed for distributed systems

**3. Input Sanitization (`sanitizeInput`)**
```typescript
export function sanitizeInput(req: Request, res: Response, next: NextFunction) {
  (req as any).sanitizedBody = sanitize(req.body);
  (req as any).sanitizedParams = sanitize(req.params);
  (req as any).sanitizedQuery = sanitize(req.query);
  next();
}
```

**Why input sanitization?**
- Prevents XSS attacks
- Removes malicious content
- Applied before validation
- Separate from validation (defense in depth)

**4. Validation with Zod**
```typescript
const ragQuerySchema = z.object({
  question: z.string().min(1).max(2000),
  documentId: z.string().uuid().optional(),
  conversationId: z.string().uuid().optional(),
  maxChunks: z.number().min(1).max(20).optional(),
});
```

**Why Zod validation?**
- Type-safe schemas
- Automatic TypeScript inference
- Clear error messages
- Easy to maintain

---

## Queue System

### BullMQ Integration

**1. Document Processing Queue**
```typescript
export const documentQueue = new Queue('document-processing', {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
  },
});
```

**Why BullMQ?**
- Redis-backed (fast, reliable)
- Job retries with exponential backoff
- Job priorities
- Dead letter queue for failed jobs
- Web UI for monitoring

**2. Async Processing**
```typescript
router.post('/', async (req, res) => {
  const document = await createDocument({...});
  await queueDocumentForProcessing(document.id);
  res.json({ success: true, data: document });
});
```

**Why async processing?**
- Fast response to user (don't wait for processing)
- Handles large documents without timeout
- Scales horizontally (multiple workers)
- Resilient to failures (retries)

**3. Worker Implementation**
```typescript
worker.process(async (job) => {
  const document = await prisma.document.findUnique({...});
  const chunks = await chunkDocument(document.content);
  const embeddings = await generateEmbeddings(chunks);
  await saveChunksWithEmbeddings(chunks, embeddings);
  await updateDocumentStatus(document.id, 'ready');
});
```

**Why worker pattern?**
- Separates API from processing
- Can run on different servers
- Independent scaling
- Error isolation

---

## Security & Authentication

### Security Measures

**1. JWT Authentication**
```typescript
const token = req.headers.authorization?.replace('Bearer ', '');
const decoded = jwt.verify(token, process.env.JWT_SECRET);
```

**Why JWT?**
- Stateless authentication
- No server-side session storage
- Easy to scale
- Standard industry practice

**2. Authorization Middleware**
```typescript
export function authorize(resource: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const resource = await prisma[resource].findUnique({...});
    if (resource.userId !== req.user.sub) {
      return res.status(403).json({ error: 'Access denied' });
    }
    next();
  };
}
```

**Why authorization middleware?**
- Resource-level access control
- Prevents unauthorized access
- Reusable across routes
- Clear security boundary

**3. Input Sanitization**
```typescript
export function sanitizeInput(req: Request, res: Response, next: NextFunction) {
  const sanitize = (obj: any) => {
    // Remove XSS, SQL injection, etc.
  };
  (req as any).sanitizedBody = sanitize(req.body);
  next();
}
```

**Why input sanitization?**
- Defense in depth
- Prevents XSS attacks
- Removes malicious content
- Applied before validation

**4. SQL Injection Prevention**
```typescript
// Prisma ORM prevents SQL injection
const document = await prisma.document.findUnique({
  where: { id: documentId }
});
```

**Why Prisma ORM?**
- Parameterized queries by default
- Type-safe queries
- Prevents SQL injection
- Easy to maintain

**5. Ownership Filtering**
```typescript
WHERE d."userId" = ${userId}
```

**Why ownership filtering?**
- Multi-tenant security
- Users can only access their data
- Prevents data leakage
- Applied at database level

---

## Monitoring & Logging

### Logging Strategy

**1. Structured Logging**
```typescript
customLogger.info('RAG query initiated', {
  userId: query.userId,
  documentId: query.documentId,
  question: query.question.substring(0, 100),
});
```

**Why structured logging?**
- Queryable logs (JSON format)
- Easy to parse and analyze
- Consistent log format
- Enables log aggregation

**2. Correlation IDs**
```typescript
const correlationId = `rag-${Date.now()}-${randomBytes(8).toString('hex')}`;
```

**Why correlation IDs?**
- Trace requests across services
- Debug distributed systems
- Link logs to specific requests
- Performance analysis

**3. AI Audit Log**
```typescript
await prisma.aIAuditLog.create({
  data: {
    userId,
    correlationId,
    taskType,
    model,
    inputTokens,
    outputTokens,
    costUsd,
    latencyMs,
    inputSummary: prompt.substring(0, 500),
    outputSummary: response.substring(0, 500),
  }
});
```

**Why AI audit log?**
- Track all AI interactions
- Cost analysis per user/model
- Performance monitoring
- Debugging AI behavior

**4. Event System**
```typescript
appEvents.emitAgentEvent({
  type: 'agent_completed',
  data: result,
  correlationId,
  userId
});
```

**Why event system?**
- Decouples components
- Enables monitoring hooks
- Extensible architecture
- Real-time notifications

---

## Performance Optimizations

**1. Embedding Caching**
```typescript
const cached = await redisConnection.get(cacheKey);
if (cached) return JSON.parse(cached);
```

**Why cache embeddings?**
- Reduces API costs
- Improves latency (1ms vs 500ms)
- Embeddings are deterministic
- 24-hour TTL balances freshness

**2. Prompt Caching**
```typescript
promptCache.set(cacheKey, prompt, 300000); // 5-minute TTL
```

**Why cache prompts?**
- Reduces database queries
- Fast prompt resolution
- Short TTL for quick updates
- Improves response time

**3. Vector Search Indexing**
```sql
CREATE INDEX ON chunks USING ivfflat (embedding vector_cosine_ops);
```

**Why IVFFlat index?**
- Fast vector similarity search
- Scales to millions of vectors
- Approximate search (trades accuracy for speed)
- Standard for pgvector

**4. Database Indexes**
```prisma
@@index([userId])
@@index([status])
@@index([conversationId])
```

**Why multiple indexes?**
- Optimizes common query patterns
- Fast lookups by userId, status, etc.
- Prevents full table scans
- Improves overall performance

---

## Scalability Considerations

**1. Stateless Architecture**
- JWT authentication (no sessions)
- Redis for shared state (rate limiting, caching)
- Horizontal scaling ready

**2. Queue-Based Processing**
- Async document processing
- Workers can scale independently
- Resilient to failures

**3. Database Connection Pooling**
- Prisma manages connection pool
- Efficient resource usage
- Handles concurrent requests

**4. Rate Limiting**
- Prevents abuse
- Fair resource allocation
- Tier-based limits

---

## Testing Strategy

**1. Unit Tests**
- Test services in isolation
- Mock external dependencies
- Fast feedback loop

**2. Integration Tests**
- Test service interactions
- Use test database
- Verify end-to-end flows

**3. API Tests**
- Test route handlers
- Validate request/response
- Test authentication/authorization

---

## Deployment Considerations

**1. Environment Variables**
- Sensitive data in env vars
- Different configs per environment
- Easy to rotate secrets

**2. Database Migrations**
- Prisma migrate for schema changes
- Version-controlled schema
- Rollback capability

**3. Health Checks**
- Endpoint for monitoring
- Checks database, Redis, etc.
- Enables load balancer health checks

---

## Summary

This project demonstrates:
- **Service-oriented architecture** for maintainability
- **Event-driven design** for extensibility
- **Security-first approach** with multiple layers
- **Performance optimizations** (caching, indexing)
- **Scalability** (stateless, queue-based)
- **Observability** (logging, audit trails)
- **Cost management** (budget enforcement, caching)
- **User experience** (confidence scoring, review queue)

Each design decision balances trade-offs between:
- Performance vs cost
- Security vs usability
- Complexity vs maintainability
- Speed vs accuracy

The architecture is production-ready with proper error handling, logging, and monitoring.
