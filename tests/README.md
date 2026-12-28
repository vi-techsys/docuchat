# DocuChat Testing Strategy

## Overview
DocuChat uses a three-tier testing strategy for AI components:
1. **Unit Tests** - Deterministic tests for non-AI logic
2. **Integration Tests** - Retrieval quality and ownership isolation
3. **Manual Evaluation** - Human scoring with rubric (1-5 scale)

## Test Structure

```
tests/
├── unit/                    # Deterministic unit tests
│   ├── chunking.test.ts    # Chunk size, overlap, metadata
│   ├── conversation-memory.test.ts  # Token counting, context assembly
│   └── mcp-service.test.ts # Prompt assembly, budget enforcement (mocked)
├── integration/             # Database-backed tests
│   ├── rag-retrieval.test.ts  # Retrieval quality, ownership
│   └── admin.users.test.ts     # Admin functionality
├── e2e/                     # End-to-end pipeline tests
│   └── rag-pipeline.test.ts  # Full pipeline with Supertest
├── evaluation/              # Manual evaluation framework
│   ├── manual-rag-evaluation.ts  # Evaluation runner
│   └── manual-evaluation-rubric.md # Scoring rubric
├── helpers.ts               # Test utilities (JWT generation)
└── setup.ts                 # Global test setup
```

## Running Tests

### All Tests
```bash
npm test
```

### Unit Tests Only
```bash
npm run test:unit
```

### Integration Tests Only
```bash
npm run test:integration
```

### End-to-End Tests Only
```bash
npm run test:e2e
```

### Manual Evaluation
```bash
npm run test:evaluation
```

### Test Coverage
```bash
npm run test:coverage
```

### Test UI
```bash
npm run test:ui
```

## Unit Tests

### Chunking Service (`chunking.test.ts`)
Tests deterministic chunking logic:
- Chunk size enforcement
- Overlap preservation
- Metadata preservation (indices, character ranges)
- Token count estimation
- Word boundary splitting
- Minimum chunk size filtering
- Empty text handling

### Conversation Memory Service (`conversation-memory.test.ts`)
Tests memory management logic:
- Token estimation (~4 chars per token)
- Message truncation by token limit
- Newest-first retention policy
- Summary formatting
- Context assembly
- Configuration defaults and overrides

### MCP Service (`mcp-service.test.ts`)
Tests LLM orchestration with mocked OpenAI:
- Prompt template assembly
- System prompt injection
- Conversation history inclusion
- Token limit enforcement
- Budget enforcement per user tier
- Model routing by task type
- Audit logging to AIAuditLog
- Input/output summaries (first 500 chars)

**Mocking Strategy**: OpenAI client is mocked using Vitest to return deterministic responses, testing code logic not model behavior.

## Integration Tests

### RAG Retrieval Quality (`rag-retrieval.test.ts`)
Tests semantic search and context assembly:
- Finds refund policy when asked about returns
- Finds vacation policy when asked about time off
- Finds sick leave policy when asked about illness
- Finds remote work policy when asked about WFH
- Returns low scores for irrelevant questions
- Respects document ownership (user isolation)
- Maintains score ordering by relevance
- Assembles context within token budget
- Applies deduplication correctly
- Generates proper citations
- End-to-end RAG with citations

### Ownership Isolation
- User A cannot retrieve user B's document chunks
- Cross-user queries return empty results

## End-to-End Tests

### RAG Pipeline (`rag-pipeline.test.ts`)
Full pipeline tests with Supertest:
- Document upload with authentication
- Document upload rejection without auth
- RAG query with conversation memory
- Auto-creates conversation when conversationId not provided
- Includes sources in response
- Ownership isolation between users
- Conversation memory flow across multiple questions
- Error handling for invalid document ID
- Validation error for empty question

**Authentication**: Uses `generateTestToken()` helper to create valid JWT tokens for test users.

## Manual Evaluation

### Evaluation Runner (`manual-rag-evaluation.ts`)
Automated evaluation framework that:
- Runs 15 test questions across difficulty levels
- Captures answers, citations, context, usage metrics
- Generates JSON and CSV reports
- Provides manual scoring checklist
- Calculates average scores and grades
- Generates recommendations based on scores

### Evaluation Rubric (`manual-evaluation-rubric.md`)
Scoring criteria (1-5 scale):
- **Correctness**: Factual accuracy of answer
- **Relevance**: How well answer addresses question
- **Citation Accuracy**: Proper source attribution

**When to Run**:
- After changing chunk sizes
- After changing overlap
- After switching embedding models
- After updating system prompts
- After adjusting similarity thresholds
- After changing LLM model/temperature

**Success Criteria**:
- Minimum: 3.5/5.0 overall
- Target: 4.0/5.0 overall
- Excellent: 4.5/5.0 overall

## Test Data

### Test Document Content
The integration and e2e tests use a "Company Policies Handbook" with known sections:
- Refund Policy (30 days, original condition, 5-7 business days)
- Vacation Policy (15 days, 2 weeks notice, 6-month carryover)
- Sick Leave (10 days, 2-hour notice, doctor note after 3 days)
- Remote Work (eligible employees, home office, $500 stipend)

This allows deterministic assertions about which chunks should be retrieved for specific questions.

## Mocking Strategy

### OpenAI Client Mock
```typescript
vi.mock('../../src/lib/http/openai.breaker', () => ({
  openaiWithBreaker: {
    chatCompletion: vi.fn().mockResolvedValue({
      data: {
        choices: [{ message: { content: 'Mock response' } }],
        usage: { prompt_tokens: 50, completion_tokens: 30, total_tokens: 80 }
      }
    })
  }
}));
```

### Prisma Mock
```typescript
vi.mock('../../src/lib/prisma', () => ({
  prisma: {
    conversation: { findUnique: vi.fn(), update: vi.fn() },
    message: { count: vi.fn(), findMany: vi.fn() }
  }
}));
```

## CI/CD Integration

### GitHub Actions Example
```yaml
- name: Run Unit Tests
  run: npm run test:unit

- name: Run Integration Tests
  run: npm run test:integration

- name: Run E2E Tests
  run: npm run test:e2e

- name: Generate Coverage
  run: npm run test:coverage
```

## Test Database

Tests use the same PostgreSQL database as development but:
- Create isolated test users with unique emails
- Clean up all test data in `afterAll` hooks
- Use correlation IDs for traceability
- Never delete production data

## Coverage Goals

- Unit tests: >80% coverage for non-AI logic
- Integration tests: All critical paths covered
- E2E tests: Main user flows covered
- Manual evaluation: Run before each production deployment

## Debugging Failed Tests

### Unit Tests
- Check mock configurations
- Verify input data matches expectations
- Use `console.log` for debugging (removed in production)

### Integration Tests
- Check database state before test
- Verify test data cleanup between runs
- Check for race conditions in async operations

### E2E Tests
- Check authentication tokens are valid
- Verify server is running
- Check for rate limiting issues
- Verify database migrations are applied

## Adding New Tests

### Unit Test Template
```typescript
describe('Service Name', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('functionName', () => {
    it('should do X', async () => {
      // Arrange
      const input = { /* test data */ };
      
      // Act
      const result = await service.functionName(input);
      
      // Assert
      expect(result).toEqual(expected);
    });
  });
});
```

### Integration Test Template
```typescript
describe('Feature Name', () => {
  let testUserId: string;
  
  beforeAll(async () => {
    // Setup test data
    testUserId = await createTestUser();
  });

  afterAll(async () => {
    // Cleanup test data
    await cleanupTestData(testUserId);
  });

  it('should do X', async () => {
    // Test implementation
  });
});
```

## Best Practices

1. **Isolation**: Each test should be independent
2. **Cleanup**: Always clean up test data in `afterAll`
3. **Determinism**: Use fixed test data, not random
4. **Speed**: Unit tests should be fast (<100ms each)
5. **Clarity**: Test names should describe what they test
6. **Mocking**: Mock external dependencies (OpenAI, database)
7. **Coverage**: Aim for high coverage on business logic
8. **Documentation**: Comment complex test scenarios

## Troubleshooting

### Tests Timeout
- Increase timeout in test config
- Check for infinite loops
- Verify database connections

### Database Lock Errors
- Ensure proper cleanup between tests
- Use transactions where appropriate
- Check for orphaned records

### Mock Not Working
- Verify mock path is correct
- Check mock is called before actual implementation
- Use `vi.mocked()` for type-safe mocking

### Port Conflicts
- Use different ports for test server
- Kill processes holding ports
- Check environment variables
