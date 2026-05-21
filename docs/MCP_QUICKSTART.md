# MCP Server Quick Start

## For Claude Desktop Users

### 1. Get Your JWT Token

First, authenticate with DocuChat and get your JWT token:

```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "your@email.com",
    "password": "your_password"
  }'

# Response:
# {
#   "accessToken": "eyJhbGciOiJIUzI1NiI...",
#   "refreshToken": "..."
# }
```

Save the `accessToken` - you'll need this.

### 2. Configure Claude Desktop

Edit your Claude Desktop configuration file:

**macOS/Linux:**
```
~/.config/Claude/claude_desktop_config.json
```

**Windows:**
```
%APPDATA%\Claude\claude_desktop_config.json
```

Add the DocuChat MCP server:

```json
{
  "mcpServers": {
    "docuchat": {
      "command": "npx",
      "args": ["@modelcontextprotocol/sdk-typescript"],
      "env": {
        "MCP_SERVER_URL": "http://localhost:3000/mcp",
        "MCP_AUTH_TOKEN": "your_jwt_token_here"
      }
    }
  }
}
```

Or, for a direct HTTP approach, save this as `docuchat-mcp.js`:

```javascript
#!/usr/bin/env node
const http = require('http');

const token = process.env.DOCUCHAT_TOKEN;
const serverUrl = 'http://localhost:3000/mcp';

process.stdin.on('data', (data) => {
  const request = JSON.parse(data.toString());
  
  const postData = JSON.stringify(request);
  
  const options = {
    hostname: 'localhost',
    port: 3000,
    path: '/mcp',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData),
      'Authorization': `Bearer ${token}`
    }
  };
  
  const req = http.request(options, (res) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => {
      process.stdout.write(JSON.stringify(JSON.parse(data)) + '\n');
    });
  });
  
  req.write(postData);
  req.end();
});
```

Then update config:

```json
{
  "mcpServers": {
    "docuchat": {
      "command": "node",
      "args": ["path/to/docuchat-mcp.js"],
      "env": {
        "DOCUCHAT_TOKEN": "your_jwt_token_here"
      }
    }
  }
}
```

### 3. Restart Claude Desktop

Close and reopen Claude Desktop. You should see DocuChat tools available.

### 4. Use the Tools

In Claude conversation:

**Search your documents:**
> Search my documents for information about machine learning

**Analyze a document:**
> Please analyze document {documentId} focusing on key findings

**Research a topic:**
> Research the topic of artificial intelligence across my documents

## For Cursor IDE Users

### 1. Get Your JWT Token

Same as above:

```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "your@email.com", "password": "your_password"}'
```

### 2. Configure Cursor

In Cursor Settings (Cmd+, or Ctrl+,):

Search for "MCP" and configure:

```json
{
  "mcp": {
    "servers": {
      "docuchat": {
        "url": "http://localhost:3000/mcp",
        "auth": {
          "type": "bearer",
          "token": "your_jwt_token_here"
        }
      }
    }
  }
}
```

### 3. Use in Cursor

Type `@docuchat` in Cursor chat or compose window to access tools.

## For Custom Applications

### Python Example

```python
import requests
import json
from typing import Any

class DocuChatMCP:
    def __init__(self, token: str, base_url: str = "http://localhost:3000"):
        self.token = token
        self.base_url = base_url
        self.headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json"
        }
    
    def search(self, query: str, top_k: int = 5, document_id: str = None) -> dict:
        """Search documents"""
        response = requests.post(
            f"{self.base_url}/mcp",
            headers=self.headers,
            json={
                "method": "tools/call",
                "params": {
                    "name": "search_documents",
                    "arguments": {
                        "query": query,
                        "topK": top_k,
                        "documentId": document_id
                    }
                }
            }
        )
        return response.json()
    
    def list_documents(self) -> dict:
        """List user documents"""
        response = requests.post(
            f"{self.base_url}/mcp",
            headers=self.headers,
            json={
                "method": "tools/call",
                "params": {
                    "name": "list_documents",
                    "arguments": {}
                }
            }
        )
        return response.json()
    
    def get_document(self, document_id: str) -> str:
        """Get full document content"""
        response = requests.post(
            f"{self.base_url}/mcp",
            headers=self.headers,
            json={
                "method": "tools/call",
                "params": {
                    "name": "get_document_content",
                    "arguments": {
                        "documentId": document_id
                    }
                }
            }
        )
        return response.json()

# Usage
mcp = DocuChatMCP("your_jwt_token_here")

# Search
results = mcp.search("quantum computing", top_k=10)
print(f"Found {results['totalResults']} results")

# List documents
docs = mcp.list_documents()
print(f"You have {len(docs)} documents")

# Get full document
content = mcp.get_document(docs[0]['id'])
print(content)
```

### JavaScript/Node.js Example

```typescript
import axios from 'axios';

class DocuChatMCP {
  private token: string;
  private baseUrl: string;

  constructor(token: string, baseUrl = 'http://localhost:3000') {
    this.token = token;
    this.baseUrl = baseUrl;
  }

  private getHeaders() {
    return {
      'Authorization': `Bearer ${this.token}`,
      'Content-Type': 'application/json'
    };
  }

  async search(
    query: string,
    topK: number = 5,
    documentId?: string
  ) {
    const response = await axios.post(`${this.baseUrl}/mcp`, {
      method: 'tools/call',
      params: {
        name: 'search_documents',
        arguments: { query, topK, documentId }
      }
    }, {
      headers: this.getHeaders()
    });
    return response.data;
  }

  async listDocuments() {
    const response = await axios.post(`${this.baseUrl}/mcp`, {
      method: 'tools/call',
      params: {
        name: 'list_documents',
        arguments: {}
      }
    }, {
      headers: this.getHeaders()
    });
    return response.data;
  }

  async getDocument(documentId: string) {
    const response = await axios.post(`${this.baseUrl}/mcp`, {
      method: 'tools/call',
      params: {
        name: 'get_document_content',
        arguments: { documentId }
      }
    }, {
      headers: this.getHeaders()
    });
    return response.data;
  }
}

// Usage
const mcp = new DocuChatMCP('your_jwt_token_here');
const results = await mcp.search('machine learning');
console.log(`Found ${results.totalResults} results`);
```

### cURL Examples

**Search documents:**
```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer YOUR_TOKEN" \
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

**List documents:**
```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "method": "tools/call",
    "params": {
      "name": "list_documents",
      "arguments": {}
    }
  }'
```

**Get document content:**
```bash
curl -X POST http://localhost:3000/mcp \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "method": "tools/call",
    "params": {
      "name": "get_document_content",
      "arguments": {
        "documentId": "document-uuid-here"
      }
    }
  }'
```

## Troubleshooting

### "Unauthorized" Error

- Ensure JWT token is valid (not expired)
- Check token starts with `eyJ...`
- Try getting a new token from `/api/v1/auth/login`

### "Query must be at least 3 characters long"

- Search queries need 3+ characters
- Try: "AI" → "machine learning" ✓

### "Document not found"

- Verify document ID from `list_documents`
- Ensure document status is "completed"
- Check document hasn't been deleted

### Connection Refused

- Ensure DocuChat server is running on port 3000
- Check: `curl http://localhost:3000/health`
- Verify `MCP_SERVER_URL` in config points to correct address

## Next Steps

1. **Explore Tools**: Try all available MCP tools
2. **Create Workflows**: Build automations using multiple tools
3. **Provide Feedback**: Report issues or feature requests
4. **Scale Usage**: Configure for production deployment

## Support

- Documentation: [MCP_SERVER.md](./MCP_SERVER.md)
- Implementation: [MCP_IMPLEMENTATION_GUIDE.md](./MCP_IMPLEMENTATION_GUIDE.md)
- Issues: Check error messages in DocuChat server logs

