# MCP Server Implementation Guide

## Overview

The MCP Server for DocuChat enables any MCP-compatible client (Claude Desktop, Cursor IDE, custom applications) to access DocuChat's intelligent document search, retrieval, and analysis capabilities through a standardized protocol.

### What is MCP?

The Model Context Protocol (MCP) is an open standard for connecting AI models to data sources and tools. Instead of building separate integrations for each AI tool, MCP provides a universal interface that any MCP client can use.

### Why DocuChat Needs MCP

Before MCP, users had to:
- Copy & paste document content into Claude
- Use DocuChat's REST API directly
- Recreate authentication and integration logic for each tool

With MCP, users can:
- Search DocuChat documents directly from Claude Desktop
- Get intelligent analysis without leaving their IDE
- Maintain document security and user isolation

## Architecture

### Request Flow

```
External Client (Claude Desktop, Cursor)
    │
    ├─→ POST /mcp
    │   Headers: Authorization: Bearer <JWT>
    │   Body: {method, params}
    │
    └─→ DocuChat Express Server
        │
        ├─ extractUserFromRequest()
        │   ├─ Verify JWT signature
        │   ├─ Check token blacklist
        │   └─ Extract userId
        │
        ├─ setMcpUserId(userId)
        │   └─ Store in thread context
        │
        ├─ createMCPHandler()
        │   ├─ tools/list
        │   ├─ tools/call ← Executes with user's documents
        │   ├─ prompts/list
        │   └─ prompts/get
        │
        ├─ Service Layer
        │   ├─ semanticSearch()     [search_documents tool]
        │   ├─ prisma.document.findMany()  [list_documents tool]
        │   └─ prisma.document.findUnique() [get_document_content tool]
        │
        └─→ Return JSON Response
            │
            └─→ Client displays results
```

### File Structure

```
src/mcp/
├── index.ts          # Public API - what clients import
├── server.ts         # Core: tools, prompts, handlers
├── transport.ts      # HTTP endpoint, auth, middleware
└── utils.ts          # Helpers: response builders
```

## Implementation Details

### 1. Server Handler (`src/mcp/server.ts`)

Implements the three MCP request types:

#### `tools/list`
Returns list of available tools with their schemas.

```typescript
// Request
{ method: "tools/list" }

// Response
{
  tools: [
    {
      name: "search_documents",
      description: "Search across uploaded documents...",
      inputSchema: { ... }
    },
    ...
  ]
}
```

#### `tools/call`
Executes a tool with the user's authenticated context.

```typescript
// Request
{
  method: "tools/call",
  params: {
    name: "search_documents",
    arguments: { query: "machine learning", topK: 5 }
  }
}

// Response
{
  content: [{
    type: "text",
    text: JSON.stringify({results: [...]})
  }]
}
```

#### `prompts/list` & `prompts/get`
Returns prompt templates that guide users through workflows.

### 2. Transport Layer (`src/mcp/transport.ts`)

Handles HTTP transport and security:

```typescript
// 1. Extract JWT from Authorization header
const token = req.headers.authorization?.substring(7);

// 2. Verify token isn't blacklisted
const blacklistedToken = await prisma.blacklistedToken.findUnique({
  where: { token }
});

// 3. Verify JWT signature
const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);

// 4. Set user context for request handlers
setMcpUserId(decoded.sub);

// 5. Process MCP request
const response = await mcpHandler(req.body);

// 6. Clear context after request
clearMcpUserId();
```

### 3. User Context Management

Since HTTP is stateless, we use thread-local storage:

```typescript
// Global variable
let currentUserId: string | null = null;

// Set during request
export function setMcpUserId(userId: string) {
  currentUserId = userId;
}

// Access in handlers
function getCurrentUserId(): string {
  if (!currentUserId) throw new Error("Not authenticated");
  return currentUserId;
}

// Clear after request
export function clearMcpUserId() {
  currentUserId = null;
}
```

**Note**: This works because Express is single-threaded. For multi-threaded servers, use context-local storage (AsyncLocalStorage in Node.js).

## Tools Reference

### Tool 1: `search_documents`

Semantic search across user's documents.

**Input Schema:**
```json
{
  "query": "string (min 3 chars, required)",
  "documentId": "UUID (optional, single doc)",
  "topK": "integer 1-10 (default 5)"
}
```

**Output:**
```json
{
  "results": [
    {
      "document": "Document Name",
      "content": "Relevant excerpt...",
      "score": "0.8234",
      "chunkIndex": 5,
      "chunkId": "uuid"
    }
  ],
  "totalResults": 1
}
```

**Implementation:**
- Calls `semanticSearch()` from search.service
- Generates embedding for query
- Uses pgvector similarity search
- Filters by user ID (ownership)
- Returns top K results by similarity score

### Tool 2: `list_documents`

List all documents owned by user.

**Input Schema:**
```json
{}  // No parameters
```

**Output:**
```json
[
  {
    "id": "uuid",
    "title": "Annual Report 2025",
    "status": "completed",
    "chunkCount": 42,
    "createdAt": "2026-05-19T10:30:00Z"
  },
  ...
]
```

**Implementation:**
- Queries Prisma Document model
- Filters by userId (ownership)
- Filters out soft-deleted documents (deletedAt IS NULL)
- Counts related chunks for chunk count
- Returns in reverse chronological order

### Tool 3: `get_document_content`

Retrieve full document text.

**Input Schema:**
```json
{
  "documentId": "UUID (required)"
}
```

**Output:**
```
Full document text as plain text
```

**Implementation:**
- Retrieves document from Prisma
- Verifies ownership (document.userId === getCurrentUserId())
- Returns raw content text
- Errors if not found or unauthorized

## Prompts Reference

### Prompt 1: `research-query`

Guides Claude through researching a topic.

**Arguments:**
```json
{
  "topic": "string (required)"
}
```

**Generated Instruction:**
```
Please research the following topic across my uploaded documents:

Topic: {topic}

Use the search_documents tool to find relevant information.
Synthesize the findings and cite which documents you found 
the information in. If the documents don't contain relevant 
information, say so clearly.
```

### Prompt 2: `analyze-document`

Guides Claude through analyzing a specific document.

**Arguments:**
```json
{
  "documentId": "UUID (required)",
  "aspect": "string (required, e.g., 'summary', 'key points')"
}
```

**Generated Instruction:**
```
Please analyze the following document in depth:

Document ID: {documentId}
Aspect to analyze: {aspect}

Use the get_document_content tool to retrieve the full document text.
Then provide a comprehensive analysis focusing on the requested aspect.
```

## Security Model

### Authentication

1. **Bearer Token Required**
   ```
   Authorization: Bearer eyJhbGciOiJIUzI1NiI...
   ```

2. **Token Validation**
   - Verify JWT signature using `JWT_ACCESS_SECRET`
   - Check token hasn't expired
   - Check token isn't blacklisted (optional logout)

3. **Failure Response**
   ```json
   {
     "error": {
       "code": "UNAUTHORIZED",
       "message": "Token has expired"
     }
   }
   ```

### Authorization

1. **User Isolation**
   - All queries include `WHERE userId = currentUserId`
   - Users cannot access other users' documents
   - userId extracted from JWT token claims

2. **Document Ownership**
   ```typescript
   // In handlers
   if (doc.userId !== userId) {
     return errorResponse("Access denied: document belongs to another user");
   }
   ```

3. **Token Blacklist**
   - When user logs out, token is added to blacklist
   - MCP endpoint rejects blacklisted tokens
   - Prevents use of leaked/stolen tokens

## Integration Examples

### Example 1: Search in Claude Desktop

1. User adds DocuChat MCP server to Claude Desktop config
2. User asks Claude: "Search my documents for machine learning frameworks"
3. Claude calls `search_documents` tool
4. Results are returned and analyzed by Claude
5. Claude provides synthesis with document citations

### Example 2: Document Analysis in Cursor

1. Developer uses Cursor with MCP integration
2. Runs prompt: "analyze-document" with document ID
3. Cursor calls `get_document_content` to retrieve full text
4. Claude analyzes and returns findings
5. Results appear in Cursor's editor

### Example 3: Custom Application

```python
import requests
import json

# Get JWT token (from DocuChat auth)
token = "eyJhbGciOiJIUzI1NiI..."

# Call MCP endpoint
response = requests.post(
    "http://localhost:3000/mcp",
    headers={"Authorization": f"Bearer {token}"},
    json={
        "method": "tools/call",
        "params": {
            "name": "search_documents",
            "arguments": {
                "query": "quantum computing",
                "topK": 10
            }
        }
    }
)

results = response.json()
print(f"Found {results['totalResults']} results")
```

## Testing

### 1. Health Check

```bash
curl http://localhost:3000/health
```

### 2. List Tools

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer <JWT>" \
  -H "Content-Type: application/json" \
  -d '{"method": "tools/list"}'
```

### 3. Search Documents

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer <JWT>" \
  -H "Content-Type: application/json" \
  -d '{
    "method": "tools/call",
    "params": {
      "name": "search_documents",
      "arguments": {
        "query": "machine learning",
        "topK": 5
      }
    }
  }'
```

### 4. Error Handling

```bash
# Missing auth header
curl -X POST http://localhost:3000/mcp \
  -H "Content-Type: application/json" \
  -d '{"method": "tools/list"}'

# Expected: 401 Unauthorized
```

## Performance Considerations

### Caching
- Embeddings are cached via `generateEmbeddingCached()`
- Reduces API calls for repeated queries
- Embeddings stored in Prisma with TTL

### Query Optimization
- pgvector uses HNSW index for fast similarity search
- Only searches "completed" documents
- Filters by user ID before vector search
- Limits topK to 10 max results per request

### Rate Limiting
- MCP requests use Express rate limit middleware
- Default: 100 requests per 15 minutes per IP
- Can be customized per user tier

## Monitoring & Logging

### Logged Events

```json
{
  "level": "info",
  "message": "MCP tool: search_documents",
  "query": "machine learning",
  "results": 3,
  "documentId": null
}
```

```json
{
  "level": "error",
  "message": "MCP endpoint error",
  "error": "Token has expired"
}
```

### Metrics to Track

- Requests per user
- Average query latency
- Top searched terms
- Tool usage distribution
- Error rates by error type

## Future Enhancements

### Short Term
- [ ] Add rate limiting per user tier
- [ ] Add tool result caching
- [ ] Add request/response validation
- [ ] Add audit logging

### Medium Term
- [ ] WebSocket transport for streaming
- [ ] Resource templates (URI-based)
- [ ] Tool subscriptions
- [ ] Custom resource types

### Long Term
- [ ] Multi-language LLM support
- [ ] Tool versioning
- [ ] Server capability negotiation
- [ ] Federation (connect multiple servers)

## Troubleshooting

### Issue: "Missing or invalid Authorization header"

**Cause:** Client not sending Bearer token

**Solution:** Ensure token is in Authorization header:
```
Authorization: Bearer <your_jwt_token>
```

### Issue: "Token has expired"

**Cause:** JWT token expired

**Solution:** User needs to re-authenticate and get new token

### Issue: "Access denied: document belongs to another user"

**Cause:** Trying to access another user's document

**Solution:** Only access documents from list_documents

### Issue: "Query must be at least 3 characters long"

**Cause:** Search query too short

**Solution:** Use search terms with 3+ characters

## References

- [MCP Specification](https://modelcontextprotocol.io/)
- [Claude Desktop Integration](https://modelcontextprotocol.io/clients/claude-desktop)
- [MCP SDK Documentation](https://github.com/modelcontextprotocol/sdk-typescript)
- [DocuChat Architecture](./README.md)
