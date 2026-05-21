# DocuChat MCP Server

The Model Context Protocol (MCP) server enables external AI clients (Claude Desktop, Cursor, etc.) to access DocuChat's document search, retrieval, and analysis capabilities programmatically.

## Architecture

```
External Client (Claude Desktop, Cursor, etc.)
         ↓
    HTTP POST /mcp
         ↓
   [JWT Authentication]
         ↓
  [MCP Request Handler]
   ├─ Tools (search, list, retrieve)
   ├─ Resources (document content)
   └─ Prompts (research templates)
         ↓
  [DocuChat Services]
   ├─ Semantic Search (embeddings)
   ├─ Document Retrieval (Prisma)
   └─ User Authorization
         ↓
    JSON Response
```

## Setup

### 1. Server Mounting

The MCP endpoint is automatically mounted in `src/app.ts`:

```typescript
import { mountMCPTransport } from './mcp/transport';

// Mount MCP endpoint (must be before error handler)
mountMCPTransport(app);
```

### 2. Environment Variables

Ensure these are set in `.env`:

```
JWT_ACCESS_SECRET=your_secret_key
DATABASE_URL=postgresql://...
```

## Capabilities

### Tools

#### `search_documents`

Search across all user documents for relevant information.

**Input:**
```json
{
  "query": "string (min 3 chars)",
  "documentId": "string (UUID, optional)",
  "topK": "integer (1-10, default 5)"
}
```

**Output:**
```json
{
  "results": [
    {
      "document": "Document Title",
      "content": "Relevant excerpt",
      "score": "0.8234",
      "chunkIndex": 5
    }
  ],
  "totalResults": 1
}
```

#### `list_documents`

List all documents owned by the authenticated user.

**Input:** None

**Output:**
```json
[
  {
    "id": "uuid",
    "title": "Document Name",
    "status": "completed",
    "chunkCount": 42,
    "createdAt": "2026-05-19T..."
  }
]
```

#### `get_document_content`

Retrieve the full text content of a specific document.

**Input:**
```json
{
  "documentId": "uuid"
}
```

**Output:** Full document text as plain text

### Prompts

#### `research-query`

Generate a research instruction that uses the search tools.

**Arguments:**
- `topic` (required): The topic to research

**Generated Instruction:**
```
Please research the following topic across my uploaded documents:

Topic: {topic}

Use the search_documents tool to find relevant information.
Synthesize the findings and cite which documents you found the information in.
```

#### `analyze-document`

Generate an analysis instruction for a specific document.

**Arguments:**
- `documentId` (required): UUID of document to analyze
- `aspect` (required): What aspect to analyze (e.g., "summary", "key points")

**Generated Instruction:**
```
Please analyze the following document in depth:

Document ID: {documentId}
Aspect to analyze: {aspect}

Use the get_document_content tool to retrieve the full document text.
Then provide a comprehensive analysis focusing on the requested aspect.
```

## API Usage

### HTTP Endpoint

```
POST /mcp
Headers:
  Authorization: Bearer <JWT_TOKEN>
  Content-Type: application/json

Body (MCP Request):
{
  "method": "tools/list" | "tools/call" | "prompts/list" | "prompts/get",
  "params": { ... }
}
```

### Example: List Documents

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIs..." \
  -H "Content-Type: application/json" \
  -d '{
    "method": "tools/call",
    "params": {
      "name": "list_documents",
      "arguments": {}
    }
  }'
```

### Example: Search Documents

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIs..." \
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

## Client Configuration

### Claude Desktop

Add to `~/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "docuchat": {
      "command": "curl",
      "args": ["post", "http://localhost:3000/mcp"],
      "env": {
        "DOCUCHAT_TOKEN": "your_jwt_token_here"
      }
    }
  }
}
```

### Cursor

Configure in Cursor settings to connect to `http://localhost:3000/mcp` with Bearer token authentication.

## Security

### Authentication

- All MCP requests require a valid JWT token in the `Authorization: Bearer <token>` header
- Tokens are verified against the blacklist in the database
- Invalid or expired tokens return HTTP 401

### Authorization

- Users can only search and access their own documents
- Document ownership is verified at the service layer
- All queries include `userId` filters

### Rate Limiting

MCP requests inherit the application's rate limiting middleware.

## Implementation Details

### File Structure

```
src/mcp/
├── index.ts          # Public exports
├── server.ts         # MCP handler logic
├── transport.ts      # HTTP transport & authentication
└── utils.ts          # Helper functions
```

### User Context

The MCP handler maintains a thread-local user context:

```typescript
import { setMcpUserId } from './mcp/server';

// During request processing
setMcpUserId(userId);
// ... handler executes with access to getCurrentUserId()
// ... context is automatically cleared after request
```

## Logging

All MCP operations are logged with structured logging:

```json
{
  "level": "info",
  "message": "MCP tool: search_documents",
  "query": "machine learning",
  "results": 3,
  "documentId": null
}
```

## Error Handling

Errors are returned with descriptive messages:

```json
{
  "isError": true,
  "content": [
    {
      "type": "text",
      "text": "Query must be at least 3 characters long"
    }
  ]
}
```

## Testing

### Health Check

```bash
# Check MCP endpoint is registered
curl http://localhost:3000/health
```

### List Tools

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"method": "tools/list"}'
```

## Future Enhancements

- [ ] WebSocket transport for real-time streaming
- [ ] Resource templates for URI-based document access
- [ ] Custom resource types (e.g., `docuchat://documents/{id}`)
- [ ] Subscription-based tool execution
- [ ] Rate limiting per user
- [ ] Audit logging for all MCP operations

## References

- [Model Context Protocol Specification](https://modelcontextprotocol.io/)
- [Claude Desktop Integration](https://modelcontextprotocol.io/clients/claude-desktop)
- [MCP SDK Documentation](https://github.com/modelcontextprotocol/sdk-typescript)
