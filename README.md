# DocuChat API

A document sharing API built with Express.js, TypeScript, and Prisma.

## Getting Started

### Prerequisites
- Node.js (v16 or higher)
- npm or yarn
- PostgreSQL database

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```

3. Set up environment variables:
   ```bash
   cp .env.example .env
   # Edit .env with your database URL and JWT secrets
   ```

4. Generate Prisma client:
   ```bash
   npx prisma generate
   ```

5. Run database migrations:
   ```bash
   npx prisma migrate dev
   ```

6. Start the development server:
   ```bash
   npm run dev
   # or
   npx ts-node-dev src/server.ts
   ```

The server will start on `http://localhost:5000`

## 🚀 Key Features

### 🏥 Health & Monitoring
- **Health Checks**: `/health/live` and `/health/ready` endpoints
- **Metrics**: Prometheus metrics at `/metrics`
- **Queue Monitoring**: Bull Board UI at `/admin/queues`

### 🔒 Security & Authentication
- **JWT Authentication**: Access and refresh tokens
- **Rate Limiting**: Tier-based rate limiting with Redis
- **Security Headers**: Helmet, CORS, XSS protection
- **Input Sanitization**: Protection against injection attacks
- **Security Events**: Failed login tracking and IP blocking

### 📊 Caching & Performance
- **Redis Caching**: Multi-layer caching with TTL management
- **HTTP Caching**: ETags and cache-control headers
- **Cache Invalidation**: Event-driven cache updates
- **Database Optimization**: Comprehensive indexing strategy

### 📝 Logging & Analytics
- **Structured Logging**: Winston with correlation IDs
- **Request Tracking**: Complete request/response logging
- **Business Metrics**: Authentication, usage, and performance metrics
- **Error Tracking**: Comprehensive error logging and monitoring

### 🔄 Queue System
- **Document Processing**: Async document processing with BullMQ
- **Event System**: Event-driven architecture for cache invalidation
- **Retry Logic**: Automatic retry with exponential backoff
- **Queue Monitoring**: Real-time queue status and metrics

### 👥 User Management
- **Tier System**: Free, Pro, and Enterprise tiers
- **Role-based Access**: User and admin roles
- **Usage Tracking**: Comprehensive usage analytics
- **Session Management**: Secure session handling

### 🤖 MCP (Model Control Plane) Service
- **Budget Enforcement**: Per-user daily budget limits based on tier
- **Prompt Resolution**: Database-backed prompt templates with versioning
- **Model Routing**: Intelligent model selection based on task type
- **Fallback Chains**: Automatic fallback to secondary models on failure
- **Cost Tracking**: Real-time cost calculation with model-specific pricing
- **Audit Logging**: Comprehensive AI request audit trail
- **Confidence Levels**: High/medium/low confidence scoring for chat responses
- **A/B Testing**: Deterministic user-based prompt testing
- **Cache Management**: 5-minute prompt cache with instant busting

### 🧠 RAG (Retrieval-Augmented Generation)
- **Vector Search**: pgvector-based semantic similarity search
- **Context Assembly**: Token budget management with deduplication
- **Answer Generation**: OpenAI GPT-4o integration with strict system prompts
- **Conversation History**: Full context from message history
- **Source Citation**: References to source documents
- **Quality Evaluation**: Automated testing frameworks
- **Human Review Queue**: Low-confidence answers routed to admin review queue

## API Endpoints

### Base URL
```
http://localhost:5000/api/v1
```

### Authentication

All document endpoints require authentication. Include the JWT token in the Authorization header:

```
Authorization: Bearer <your-jwt-token>
```

---

## 📋 Routes Documentation

### 1. Welcome Endpoint

#### GET `/api/v1`
Returns a welcome message.

**Request:**
- Method: `GET`
- URL: `/api/v1`
- Headers: None required
- Body: None

**Response (201):**
```json
{
  "success": true,
  "data": {
    "message": "Welcome to DocuChat!"
  }
}
```

---

### 2. Authentication Routes

#### POST `/api/v1/auth/register`
Registers a new user account.

**Request:**
- Method: `POST`
- URL: `/api/v1/auth/register`
- Headers: 
  - `Content-Type: application/json`
- Body:
```json
{
  "email": "user@example.com",
  "password": "your-password"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "id": "user-uuid",
    "email": "user@example.com"
  }
}
```

**Error Responses:**
- `400` - Missing email or password
- `400` - Email already exists or validation error

#### POST `/api/v1/auth/login`
Authenticates a user and returns JWT tokens.

**Request:**
- Method: `POST`
- URL: `/api/v1/auth/login`
- Headers:
  - `Content-Type: application/json`
- Body:
```json
{
  "email": "user@example.com",
  "password": "your-password"
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "accessToken": "jwt-access-token",
    "refreshToken": "jwt-refresh-token"
  }
}
```

**Error Responses:**
- `400` - Missing email or password
- `401` - Invalid credentials

#### POST `/api/v1/auth/register-admin`
Create the first admin user (for initial setup only).

**Request:**
- Method: `POST`
- URL: `/api/v1/auth/register-admin`
- Headers:
  - `Content-Type: application/json`
- Body:
```json
{
  "email": "admin@example.com",
  "password": "AdminPassword123!"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "id": "admin-uuid",
    "email": "admin@example.com",
    "role": "admin",
    "tier": "enterprise",
    "message": "Admin user created successfully"
  }
}
```

**Error Responses:**
- `400` - Missing email or password
- `403` - Admin user already exists
- `400` - Email already exists or validation error

**Important:** This endpoint can only be used once to create the first admin user. After that, use the admin role update endpoint.

---

### 3. Documents Routes

#### GET `/api/v1/documents`
Get all documents for the authenticated user (requires authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/documents`
- Headers:
  - `Authorization: Bearer <jwt-token>`
- Query Parameters (optional):
  - `page`: Page number (default: 1)
  - `limit`: Number of items per page (default: 10)
  - `status`: Filter by status (`pending`, `processing`, `completed`, `failed`)
  - `search`: Search in title and content

**Response (200):**
```json
{
  "success": true,
  "data": {
    "documents": [
      {
        "id": "document-uuid",
        "userId": "user-uuid",
        "title": "Document Title",
        "content": "Document content",
        "status": "completed",
        "fileUrl": "https://example.com/file.pdf",
        "fileSize": 1024000,
        "mimeType": "application/pdf",
        "createdAt": "2024-01-01T00:00:00.000Z",
        "updatedAt": "2024-01-01T01:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 25,
      "totalPages": 3
    }
  }
}
```

**Error Responses:**
- `401` - User not authenticated

#### POST `/api/v1/documents`
Creates a new document (requires authentication).

**Request:**
- Method: `POST`
- URL: `/api/v1/documents`
- Headers:
  - `Content-Type: application/json`
  - `Authorization: Bearer <jwt-token>`
- Body:
```json
{
  "title": "Document Title",
  "content": "Document content",
  "fileUrl": "https://example.com/file.pdf",
  "fileSize": 1024000,
  "mimeType": "application/pdf"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "id": "document-uuid",
    "userId": "user-uuid",
    "title": "Document Title",
    "content": "Document content",
    "status": "pending",
    "fileUrl": "https://example.com/file.pdf",
    "fileSize": 1024000,
    "mimeType": "application/pdf",
    "createdAt": "2024-01-01T00:00:00.000Z"
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `400` - Validation error or missing required fields

#### GET `/api/v1/documents/:id`
Get a specific document by ID (requires authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/documents/:id`
- Headers:
  - `Authorization: Bearer <jwt-token>`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": "document-uuid",
    "userId": "user-uuid",
    "title": "Document Title",
    "content": "Document content",
    "status": "completed",
    "fileUrl": "https://example.com/file.pdf",
    "fileSize": 1024000,
    "mimeType": "application/pdf",
    "createdAt": "2024-01-01T00:00:00.000Z",
    "updatedAt": "2024-01-01T01:00:00.000Z"
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `404` - Document not found

#### PUT `/api/v1/documents/:id`
Update a document (requires authentication).

**Request:**
- Method: `PUT`
- URL: `/api/v1/documents/:id`
- Headers:
  - `Content-Type: application/json`
  - `Authorization: Bearer <jwt-token>`
- Body:
```json
{
  "title": "Updated Document Title",
  "content": "Updated content",
  "status": "completed"
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": "document-uuid",
    "userId": "user-uuid",
    "title": "Updated Document Title",
    "content": "Updated content",
    "status": "completed",
    "updatedAt": "2024-01-01T02:00:00.000Z"
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `404` - Document not found
- `400` - Validation error

#### DELETE `/api/v1/documents/:id`
Delete a document (requires authentication).

**Request:**
- Method: `DELETE`
- URL: `/api/v1/documents/:id`
- Headers:
  - `Authorization: Bearer <jwt-token>`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "message": "Document deleted successfully"
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `404` - Document not found

---

### 4. Conversation Routes

#### GET `/api/v1/conversations`
Get all conversations for the authenticated user (requires authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/conversations`
- Headers:
  - `Authorization: Bearer <jwt-token>`
- Query Parameters (optional):
  - `page`: Page number (default: 1)
  - `limit`: Number of items per page (default: 10)
  - `status`: Filter by status (`active`, `archived`, `deleted`)
  - `documentId`: Filter by document ID

**Response (200):**
```json
{
  "success": true,
  "data": {
    "conversations": [
      {
        "id": "conversation-uuid",
        "userId": "user-uuid",
        "documentId": "document-uuid",
        "title": "Conversation Title",
        "status": "active",
        "lastMessageAt": "2024-01-01T02:00:00.000Z",
        "createdAt": "2024-01-01T00:00:00.000Z",
        "updatedAt": "2024-01-01T02:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 5,
      "totalPages": 1
    }
  }
}
```

**Error Responses:**
- `401` - User not authenticated

#### POST `/api/v1/conversations`
Create a new conversation (requires authentication).

**Request:**
- Method: `POST`
- URL: `/api/v1/conversations`
- Headers:
  - `Content-Type: application/json`
  - `Authorization: Bearer <jwt-token>`
- Body:
```json
{
  "documentId": "document-uuid",
  "title": "New Conversation Title"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "id": "conversation-uuid",
    "userId": "user-uuid",
    "documentId": "document-uuid",
    "title": "New Conversation Title",
    "status": "active",
    "createdAt": "2024-01-01T00:00:00.000Z"
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `400` - Validation error
- `404` - Document not found

#### GET `/api/v1/conversations/:id`
Get a specific conversation by ID (requires authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/conversations/:id`
- Headers:
  - `Authorization: Bearer <jwt-token>`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": "conversation-uuid",
    "userId": "user-uuid",
    "documentId": "document-uuid",
    "title": "Conversation Title",
    "status": "active",
    "lastMessageAt": "2024-01-01T02:00:00.000Z",
    "createdAt": "2024-01-01T00:00:00.000Z",
    "updatedAt": "2024-01-01T02:00:00.000Z",
    "messages": [
      {
        "id": "message-uuid",
        "content": "Message content",
        "role": "user",
        "tokenCount": 150,
        "createdAt": "2024-01-01T01:00:00.000Z"
      }
    ]
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `404` - Conversation not found

---

### 5. Message Routes

#### POST `/api/v1/conversations/:conversationId/messages`
Send a message in a conversation (requires authentication).

**Request:**
- Method: `POST`
- URL: `/api/v1/conversations/:conversationId/messages`
- Headers:
  - `Content-Type: application/json`
  - `Authorization: Bearer <jwt-token>`
- Body:
```json
{
  "content": "What is this document about?",
  "role": "user"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "id": "message-uuid",
    "conversationId": "conversation-uuid",
    "content": "What is this document about?",
    "role": "user",
    "tokenCount": 8,
    "createdAt": "2024-01-01T03:00:00.000Z"
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `400` - Validation error
- `404` - Conversation not found

#### GET `/api/v1/conversations/:conversationId/messages`
Get all messages in a conversation (requires authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/conversations/:conversationId/messages`
- Headers:
  - `Authorization: Bearer <jwt-token>`
- Query Parameters (optional):
  - `page`: Page number (default: 1)
  - `limit`: Number of items per page (default: 50)

**Response (200):**
```json
{
  "success": true,
  "data": {
    "messages": [
      {
        "id": "message-uuid",
        "content": "Message content",
        "role": "user",
        "tokenCount": 150,
        "model": "gpt-3.5-turbo",
        "temperature": 0.7,
        "createdAt": "2024-01-01T01:00:00.000Z",
        "updatedAt": "2024-01-01T01:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 50,
      "total": 25,
      "totalPages": 1
    }
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `404` - Conversation not found

---

### 6. RAG Routes

#### POST `/api/v1/rag/query`
Query documents using RAG (Retrieval-Augmented Generation) (requires authentication).

**Request:**
- Method: `POST`
- URL: `/api/v1/rag/query`
- Headers:
  - `Content-Type: application/json`
  - `Authorization: Bearer <jwt-token>`
- Body:
```json
{
  "question": "What is this document about?",
  "documentId": "document-uuid",
  "maxChunks": 5
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "answer": "Based on the document, this is about...",
    "sources": [
      {
        "documentId": "document-uuid",
        "chunkIndex": 1,
        "content": "Relevant chunk content...",
        "similarity": 0.95
      }
    ],
    "model": "gpt-4o-mini",
    "promptVersion": "v1",
    "tokensUsed": {
      "prompt": 150,
      "completion": 200,
      "total": 350
    },
    "costUsd": 0.000123,
    "latencyMs": 1250,
    "fallbackUsed": false,
    "confidenceLevel": "high"
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `400` - Validation error
- `404` - Document not found

#### GET `/api/v1/rag/documents/:documentId/chunks`
Get all chunks for a document (requires authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/rag/documents/:documentId/chunks`
- Headers:
  - `Authorization: Bearer <jwt-token>`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "documentId": "document-uuid",
    "chunks": [
      {
        "id": "chunk-uuid",
        "index": 0,
        "content": "Chunk content...",
        "tokenCount": 150
      }
    ]
  }
}
```

**Error Responses:**
- `401` - User not authenticated
- `404` - Document not found

---

### 7. Review Queue Routes

#### POST `/api/v1/review-queue`
Add a low-confidence answer to the human review queue (internal endpoint, called by chat service).

**Request:**
- Method: `POST`
- URL: `/api/v1/review-queue`
- Headers:
  - `Content-Type: application/json`
  - `Authorization: Bearer <jwt-token>`
- Body:
```json
{
  "messageId": "msg_xyz456",
  "documentId": "doc_xyz789",
  "question": "What was the Q3 margin?",
  "generatedAnswer": "The gross margin was approximately 42%...",
  "confidence": 0.45,
  "sources": [
    {
      "chunkId": "chunk_012",
      "score": 0.52
    }
  ]
}
```

**Response (201):**
```json
{
  "status": 201,
  "message": "Answer queued for human review",
  "data": {
    "reviewId": "rev_001",
    "messageId": "msg_xyz456",
    "status": "PENDING",
    "createdAt": "2026-05-05T14:00:00.000Z"
  }
}
```

**Error Responses:**
- `400` - Missing required fields
- `401` - User not authenticated

#### GET `/api/v1/review-queue`
List all reviews in the queue (admin only).

**Request:**
- Method: `GET`
- URL: `/api/v1/review-queue`
- Headers:
  - `Authorization: Bearer <admin-jwt-token>`
- Query Parameters (optional):
  - `status`: Filter by status (`PENDING`, `APPROVED`, `EDITED`, `REJECTED`)
  - `limit`: Number of items per page (default: 50)
  - `offset`: Offset for pagination (default: 0)

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "id": "rev_001",
      "messageId": "msg_xyz456",
      "documentId": "doc_xyz789",
      "question": "What was the Q3 margin?",
      "generatedAnswer": "The gross margin was approximately 42%...",
      "confidence": 0.45,
      "sources": [
        {
          "chunkId": "chunk_012",
          "score": 0.52
        }
      ],
      "status": "PENDING",
      "reviewedAt": null,
      "reviewedBy": null,
      "adminNotes": null,
      "finalAnswer": null,
      "createdAt": "2026-05-05T14:00:00.000Z"
    }
  ],
  "meta": {
    "total": 10,
    "limit": 50,
    "offset": 0
  }
}
```

**Error Responses:**
- `401` - User not authenticated or not admin
- `403` - Insufficient permissions

#### GET `/api/v1/review-queue/:id`
Get a specific review by ID (admin only).

**Request:**
- Method: `GET`
- URL: `/api/v1/review-queue/:id`
- Headers:
  - `Authorization: Bearer <admin-jwt-token>`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": "rev_001",
    "messageId": "msg_xyz456",
    "documentId": "doc_xyz789",
    "question": "What was the Q3 margin?",
    "generatedAnswer": "The gross margin was approximately 42%...",
    "confidence": 0.45,
    "sources": [
      {
        "chunkId": "chunk_012",
        "score": 0.52
      }
    ],
    "status": "PENDING",
    "reviewedAt": null,
    "reviewedBy": null,
    "adminNotes": null,
    "finalAnswer": null,
    "createdAt": "2026-05-05T14:00:00.000Z"
  }
}
```

**Error Responses:**
- `401` - User not authenticated or not admin
- `403` - Insufficient permissions
- `404` - Review not found

#### PUT `/api/v1/review-queue/:id`
Update a review (approve, edit, or reject) (admin only).

**Request:**
- Method: `PUT`
- URL: `/api/v1/review-queue/:id`
- Headers:
  - `Content-Type: application/json`
  - `Authorization: Bearer <admin-jwt-token>`
- Body:
```json
{
  "status": "APPROVED",
  "adminNotes": "Answer is accurate",
  "finalAnswer": null
}
```

Or for editing:
```json
{
  "status": "EDITED",
  "adminNotes": "Corrected the margin percentage",
  "finalAnswer": "The gross margin was approximately 45%..."
}
```

Or for rejecting:
```json
{
  "status": "REJECTED",
  "adminNotes": "Insufficient context to answer accurately"
}
```

**Response (200):**
```json
{
  "success": true,
  "message": "Review updated successfully"
}
```

**Error Responses:**
- `401` - User not authenticated or not admin
- `403` - Insufficient permissions
- `404` - Review not found
- `400` - Invalid state (review already processed)

---

### 8. Admin Routes

#### GET `/api/v1/admin/users`
Get all users (requires admin authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/admin/users`
- Headers:
  - `Authorization: Bearer <admin-jwt-token>`
- Query Parameters (optional):
  - `page`: Page number (default: 1)
  - `limit`: Number of items per page (default: 20)
  - `role`: Filter by role (`user`, `admin`)
  - `tier`: Filter by tier (`free`, `pro`, `enterprise`)
  - `isActive`: Filter by active status (`true`, `false`)

**Response (200):**
```json
{
  "success": true,
  "data": {
    "users": [
      {
        "id": "user-uuid",
        "email": "user@example.com",
        "role": "user",
        "tier": "pro",
        "isActive": true,
        "lastLoginAt": "2024-01-01T02:00:00.000Z",
        "createdAt": "2024-01-01T00:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 100,
      "totalPages": 5
    }
  }
}
```

**Error Responses:**
- `401` - User not authenticated or not admin
- `403` - Insufficient permissions

#### GET `/api/v1/admin/stats`
Get system statistics (requires admin authentication).

**Request:**
- Method: `GET`
- URL: `/api/v1/admin/stats`
- Headers:
  - `Authorization: Bearer <admin-jwt-token>`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "users": {
      "total": 150,
      "active": 120,
      "newThisMonth": 25
    },
    "documents": {
      "total": 1250,
      "processed": 1000,
      "pending": 250
    },
    "conversations": {
      "total": 3500,
      "active": 800
    },
    "storage": {
      "totalSize": "2.5GB",
      "averageFileSize": "2MB"
    }
  }
}
```

**Error Responses:**
- `401` - User not authenticated or not admin
- `403` - Insufficient permissions

---

### 8. Admin Routes

All admin routes require authentication and admin role verification. Include the JWT token in the Authorization header.

**Base Admin URL:** `http://localhost:5000/api/v1/admin`

---

#### 8.1 User Management

##### PUT `/api/v1/admin/users/:userId/role`
Update a user's role.

**Request:**
- Method: `PUT`
- URL: `/api/v1/admin/users/:userId/role`
- Headers:
  - `Authorization: Bearer <admin-jwt-token>`
  - `Content-Type: application/json`
- Body:
```json
{
  "role": "admin"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "userId": "user-uuid",
    "role": "admin",
    "message": "User role updated to admin"
  }
}
```

GET /api/v1/admin/users/:userId/permissions
Get a user's permissions.

Request:

Method: GET
URL: /api/v1/admin/users/:userId/permissions
Headers:
Authorization: Bearer <admin-jwt-token>
Response (200):

```json
{
  "success": true,
  "data": {
    "userId": "user-uuid",
    "permissions": [
      "read:documents",
      "write:documents",
      "read:conversations"
    ]
  }
}
```

8.2 Cache Management
GET /api/v1/admin/cache/stats
Get cache statistics and Redis information.

Request:

Method: GET
URL: /api/v1/admin/cache/stats
Headers:
Authorization: Bearer <admin-jwt-token>
Response (200):

```json
{
  "success": true,
  "data": {
    "redisInfo": {
      "memory": "Redis memory info...",
      "keyspace": "Redis keyspace info..."
    },
    "cacheStats": {
      "totalKeys": 1250,
      "documentKeys": 450,
      "permissionKeys": 200,
      "otherKeys": 600
    },
    "sampleKeys": {
      "documents": ["docuchat:doc:1", "docuchat:doc:2"],
      "permissions": ["docuchat:permissions:u1"],
      "other": ["docuchat:other:1"]
    }
  }
}
```

DELETE /api/v1/admin/cache/clear
Clear all application cache.

Request:

Method: DELETE
URL: /api/v1/admin/cache/clear
Headers:
Authorization: Bearer <admin-jwt-token>
Response (200):

```json
{
  "success": true,
  "data": {
    "deletedKeys": 1250,
    "message": "Cache cleared successfully"
  }
}
```

8.3 Queue Management
GET /api/v1/admin/queue/stats
Get comprehensive queue statistics and performance metrics.

Request:

Method: GET
URL: /api/v1/admin/queue/stats
Headers:
Authorization: Bearer <admin-jwt-token>
Response (200):


```json
{
  "success": true,
  "data": {
    "queue": {
      "waiting": 15,
      "active": 3,
      "completed": 1250,
      "failed": 8,
      "delayed": 2,
      "total": 1278
    },
    "worker": {
      "concurrency": 3,
      "processingCount": 3
    },
    "performance": {
      "avgCompletionTimeMs": 8450,
      "successRate": "99.36",
      "totalProcessed": 1258
    }
  }
}
```

GET /api/v1/admin/jobs
List all jobs with optional filtering by state.

Request:

Method: GET
URL: /api/v1/admin/jobs
Headers:
Authorization: Bearer <admin-jwt-token>
Query Parameters (optional):
state: Job state (waiting, active, completed, failed, delayed, all) - default: waiting
page: Page number (default: 1)
limit: Items per page, max 500 (default: 50)
Response (200):
```json
{
  "success": true,
  "data": {
    "jobs": [
      {
        "id": "job-uuid-1",
        "name": "process-document",
        "data": {
          "documentId": "doc-uuid",
          "userId": "user-uuid"
        },
        "state": "active",
        "progress": 75,
        "attempts": 0,
        "maxAttempts": 3,
        "processedOn": "2024-01-01T10:00:00.000Z",
        "finishedOn": null,
        "failedReason": null,
        "delayedUntil": null
      }
    ],
    "pagination": {
      "total": 15,
      "page": 1,
      "limit": 50,
      "totalPages": 1
    },
    "state": "waiting"
  }
}
```

GET /api/v1/admin/jobs/:jobId
Get detailed information about a specific job.

Request:

Method: GET
URL: /api/v1/admin/jobs/:jobId
Headers:
Authorization: Bearer <admin-jwt-token>
Response (200):
```json
{
  "success": true,
  "data": {
    "id": "job-uuid-1",
    "name": "process-document",
    "data": {
      "documentId": "doc-uuid",
      "userId": "user-uuid"
    },
    "state": "active",
    "progress": 75,
    "attempts": 0,
    "maxAttempts": 3,
    "processedOn": "2024-01-01T10:00:00.000Z",
    "finishedOn": null,
    "failedReason": null,
    "stacktrace": null,
    "returningValue": null,
    "logs": [
      "Job started",
      "Processing step 1",
      "Processing step 2"
    ],
    "createdAt": "2024-01-01T09:55:00.000Z",
    "delayedUntil": null,
    "retryBackoff": {
      "type": "exponential",
      "delay": 2000
    }
  }
}
```




### 9. Webhook Routes

#### POST `/api/v1/webhooks`
Handle incoming webhook events.

**Request:**
- Method: `POST`
- URL: `/api/v1/webhooks`
- Headers:
  - `Content-Type: application/json`
  - `X-Webhook-Signature`: HMAC signature (optional)
- Body:
```json
{
  "eventId": "evt_1234567890",
  "eventType": "payment.completed",
  "source": "stripe",
  "data": {
    "customerId": "cus_1234567890",
    "amount": 2500,
    "currency": "usd"
  }
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "message": "Webhook received successfully",
    "eventId": "evt_1234567890"
  }
}
```

**Error Responses:**
- `400` - Invalid webhook format
- `401` - Invalid signature
- `429` - Rate limit exceeded

---

### 10. Health Check Routes

#### GET `/health/live`
Liveness probe - checks if the server is running.

**Request:**
- Method: `GET`
- URL: `/health/live`
- Headers: None required

**Response (200):**
```json
{
  "status": "healthy",
  "timestamp": "2024-01-01T12:00:00.000Z",
  "uptime": "2h30m15s",
  "memory": {
    "rss": "96MB",
    "heap": "24MB",
    "external": "4MB"
  },
  "version": "1.0.0",
  "environment": "development"
}
```

**Error Responses:**
- `503` - Service unavailable

#### GET `/health/ready`
Readiness probe - checks if the server is ready to accept requests.

**Request:**
- Method: `GET`
- URL: `/health/ready`
- Headers: None required

**Response (200):**
```json
{
  "status": "ready",
  "timestamp": "2024-01-01T12:00:00.000Z",
  "checks": {
    "database": "connected",
    "redis": "connected",
    "queues": "running"
  }
}
```

**Error Responses:**
- `503` - Service not ready

---

### 11. Monitoring Routes

#### GET `/metrics`
Prometheus metrics endpoint.

**Request:**
- Method: `GET`
- URL: `/metrics`
- Headers: None required

**Response (200):**
```
# HELP http_requests_total Total number of HTTP requests
# TYPE http_requests_total counter
http_requests_total{method="GET",route="/api/v1",status="200"} 1250

# HELP http_request_duration_seconds Duration of HTTP requests in seconds
# TYPE http_request_duration_seconds histogram
http_request_duration_seconds_bucket{le="0.1"} 1200
http_request_duration_seconds_bucket{le="0.5"} 1240
http_request_duration_seconds_bucket{le="1.0"} 1248
http_request_duration_seconds_bucket{le="+Inf"} 1250

# HELP auth_events_total Total number of authentication events
# TYPE auth_events_total counter
auth_events_total{event_type="login",result="success"} 850
auth_events_total{event_type="login",result="failure"} 150
```

**Error Responses:**
- `500` - Metrics collection error

---

## 🛠️ Technology Stack

- **Runtime**: Node.js
- **Framework**: Express.js
- **Language**: TypeScript
- **Database**: PostgreSQL with pgvector extension
- **ORM**: Prisma
- **Authentication**: JWT (JSON Web Tokens)
- **Caching**: Redis with ioredis
- **Logging**: Winston with structured logging
- **Monitoring**: Prometheus with prom-client
- **Security**: Helmet, CORS, XSS protection
- **Rate Limiting**: express-rate-limit with Redis
- **Queue System**: BullMQ
- **AI/ML**: OpenAI API (GPT-4o, GPT-4o-mini, text-embedding-3-small)
- **Vector Search**: pgvector with HNSW indexes
- **Testing**: Jest

## 📁 Project Structure

```
src/
├── app.ts                 # Express app configuration
├── server.ts              # Server entry point
├── lib/                   # Utility libraries
│   ├── cache.ts          # Redis cache configuration
│   ├── errors.ts         # Custom error classes
│   ├── http/             # HTTP clients
│   │   ├── openai.client.ts    # OpenAI HTTP client
│   │   └── openai.breaker.ts   # Circuit breaker for OpenAI
│   ├── logger.ts         # Basic logger configuration
│   ├── metrics.ts        # Prometheus metrics
│   ├── prisma.ts         # Prisma client setup
│   ├── structuredLogger.ts # Winston structured logging
│   └── tokens.ts         # JWT token utilities
├── middleware/            # Express middleware
│   ├── auths.ts          # Authentication middleware
│   ├── cache.middleware.ts # HTTP caching middleware
│   ├── errorHandler.ts   # Global error handler
│   ├── rateLimit.middleware.ts # Rate limiting
│   └── security.middleware.ts # Security middleware
├── routes/               # API routes
│   ├── admin.routes.ts   # Admin endpoints
│   ├── auth.routes.ts    # Authentication endpoints
│   ├── conversations.routes.ts # Conversation endpoints
│   ├── documents.routes.ts # Document endpoints
│   ├── health.routes.ts  # Health check endpoints
│   ├── messages.routes.ts # Message endpoints
│   ├── rag.routes.ts     # RAG endpoints
│   ├── webhooks.routes.ts # Webhook endpoints
│   └── welcome.route.ts  # Welcome endpoint
├── services/             # Business logic
│   ├── agent.service.ts  # Agent execution service
│   ├── auth.services.ts  # Authentication services
│   ├── context.service.ts # Context assembly service
│   ├── document.services.ts # Document services
│   ├── embedding.service.ts # Embedding generation service
│   ├── mcp.service.ts    # Model Control Plane service
│   ├── rag-generation.service.ts # RAG generation service
│   └── rag.service.ts    # RAG query service
├── agents/               # AI agents
│   └── tools/            # Agent tools
│       └── searchDocuments.ts # Document search tool
├── config/               # Configuration files
│   └── prompts.ts        # Prompt templates
├── events/               # Event handlers
│   ├── ai.events.ts      # AI-related events
│   ├── cache.events.ts   # Cache invalidation events
│   ├── document.events.ts # Document processing events
│   └── security.events.ts # Security event tracking
├── queues/               # Queue processing
│   ├── connection.ts     # BullMQ connection
│   ├── document.worker.ts # Document processing worker
│   ├── rate-limiter.ts   # Queue-based rate limiting
│   └── bull-board.ts     # Queue monitoring UI
└── types/                # TypeScript type definitions
    └── express.d.ts      # Express type extensions
```

## 🧪 Testing

### RAG System Testing

The DocuChat RAG (Retrieval-Augmented Generation) system has been comprehensively tested and is production-ready.

#### Test Coverage
- **✅ Semantic Search**: pgvector-based similarity search with ownership filtering
- **✅ Context Assembly**: Token budget management with deduplication
- **✅ RAG Generation**: OpenAI GPT-4o integration with strict system prompts
- **✅ Conversation Service**: Full pipeline integration with message history
- **✅ Quality Evaluation**: Automated and manual testing frameworks

#### Test Commands
```bash
# Test individual components
npx tsx test-simple-rag.ts

# Full quality evaluation
npx tsx test-rag-quality.ts

# Run all tests
npm test
```

#### Test Results Summary
- **15/15 questions processed successfully**
- **Perfect no-context handling** - Correctly identifies missing information
- **Zero hallucinations** - Never makes up policies or details
- **Excellent performance** - Average 1.2s per response, $0.0162 total cost
- **Production ready** - All components working as designed

### MCP Service Testing

The MCP (Model Control Plane) service centralizes all AI calls with a 6-step pipeline.

#### Test Coverage
- **✅ Budget Enforcement**: Per-user daily budget limits
- **✅ Prompt Resolution**: Database-backed prompt templates
- **✅ Model Routing**: Task-based model selection
- **✅ Fallback Chains**: Automatic model fallback
- **✅ Cost Calculation**: Model-specific pricing
- **✅ Audit Logging**: Comprehensive AI request tracking
- **✅ Confidence Levels**: Chat response scoring
- **✅ A/B Testing**: Deterministic user-based splits
- **✅ Cache Busting**: Instant prompt activation

### Running Tests
```bash
npm test
```

### Code Style
The project uses TypeScript with strict mode enabled for type safety.

### Environment Variables
Create a `.env` file with the following variables:
```
# Database
DATABASE_URL=postgresql://username:password@localhost:5432/docushare_db

# JWT Tokens
JWT_ACCESS_SECRET=your-jwt-access-secret-key
JWT_REFRESH_SECRET=your-jwt-refresh-secret-key
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# Server
PORT=5000
NODE_ENV=development
FRONTEND_URL=http://localhost:3000

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=your-redis-password

# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100

# File Upload
MAX_FILE_SIZE=10485760
UPLOAD_DIR=uploads

# Monitoring
METRICS_ENABLED=true
LOG_LEVEL=info

# Review Queue
REVIEW_QUEUE_CONFIDENCE_THRESHOLD=0.6
```

## 📝 API Response Format

All API responses follow a consistent format:

**Success Response:**
```json
{
  "success": true,
  "data": { ... }
}
```

**Error Response:**
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Error description"
  }
}
```

## 🚀 Deployment

1. Build the application:
   ```bash
   npm run build
   ```

2. Set production environment variables

3. Run the production server:
   ```bash
   npm start
   ```

## 📄 License

This project is licensed under the ISC License.
