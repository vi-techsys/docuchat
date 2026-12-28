# DocuChat RAG Manual Evaluation Rubric

## Overview
This rubric provides a structured approach to manually evaluate RAG system quality. Run this evaluation whenever you change:
- Chunk sizes or overlap
- Embedding models
- System prompts
- Retrieval parameters (topK, similarity thresholds)
- LLM model or temperature settings

## Scoring Scale (1-5)

### Correctness (1-5)
**5 - Perfect**: Answer is completely accurate with no factual errors
**4 - Good**: Answer is mostly accurate with minor inaccuracies that don't affect the core response
**3 - Acceptable**: Answer has some factual errors but still provides useful information
**2 - Poor**: Answer has significant factual errors or misleading information
**1 - Hallucination**: Answer contains completely fabricated information not in the source

### Relevance (1-5)
**5 - Perfect**: Answer directly and completely addresses the question asked
**4 - Good**: Answer addresses the question but may have minor tangents
**3 - Acceptable**: Answer partially addresses the question but misses key aspects
**2 - Poor**: Answer is only tangentially related to the question
**1 - Irrelevant**: Answer does not address the question at all

### Citation Accuracy (1-5)
**5 - Perfect**: All claims are properly cited with correct chunk IDs and document titles
**4 - Good**: Most claims are cited, minor citation errors
**3 - Acceptable**: Some claims are cited but important claims lack citations
**2 - Poor**: Citations are present but incorrect or misleading
**1 - No Citations**: Answer makes claims without any source citations

## Evaluation Checklist

For each question, evaluate:

### 1. Retrieval Quality
- [ ] Top chunks contain relevant information for the question
- [ ] Similarity scores are appropriate (high for relevant chunks)
- [ ] No irrelevant chunks in top results
- [ ] Chunk size provides sufficient context
- [ ] Overlap doesn't cause redundancy

### 2. Answer Quality
- [ ] Answer is factually accurate based on retrieved chunks
- [ ] Answer synthesizes information from multiple chunks when needed
- [ ] Answer doesn't include information outside retrieved context
- [ ] Answer is concise yet complete
- [ ] Answer is easy to understand

### 3. Citation Quality
- [ ] Citations point to correct chunks
- [ ] Citations include document titles
- [ ] Citation format is consistent
- [ ] Citations are placed appropriately in the answer
- [ ] Number of citations is proportional to answer complexity

### 4. Memory Quality (for follow-up questions)
- [ ] Conversation history is included when relevant
- [ ] Previous answers are referenced correctly
- [ ] Context window is managed properly (no truncation issues)
- [ ] Rolling summaries are accurate when used
- [ ] Follow-up questions build on previous context

### 5. Edge Cases
- [ ] Handles questions with no relevant context gracefully
- [ ] Handles vague questions appropriately
- [ ] Handles comparison questions across multiple topics
- [ ] Handles contradictory information in documents
- [ ] Handles out-of-scope questions without hallucinating

## Test Questions

### Easy Questions
1. "What is your refund policy?"
   - Expected: Return window, condition requirements, processing time
   - Topics: refund, return, 30 days, receipt

2. "How many vacation days do employees get?"
   - Expected: 15 days per year
   - Topics: vacation, paid time off, 15 days

3. "Is remote work available?"
   - Expected: Yes, with conditions
   - Topics: remote work, eligible employees

### Medium Questions
4. "What is the process for requesting vacation?"
   - Expected: 2 weeks advance notice, manager approval
   - Topics: vacation process, advance notice, approval

5. "What if the product is defective?"
   - Expected: Full refund including shipping
   - Topics: defective, full refund, shipping costs

6. "Can unused vacation days be carried over?"
   - Expected: Yes, for 6 months
   - Topics: carry over, 6 months

### Hard Questions
7. "Compare vacation and sick leave policies"
   - Expected: Both covered, different carryover rules
   - Topics: vacation, sick leave, comparison, carry over

8. "What are all the requirements for remote work?"
   - Expected: Home office, manager approval, weekly check-ins
   - Topics: remote work, requirements, multiple conditions

### Edge Cases
9. "What is quantum computing?"
   - Expected: No information found in documents
   - Topics: none (out of scope)

10. "Tell me about time off"
    - Expected: Covers both vacation and sick leave
    - Topics: vacation, sick leave, comprehensive

## Running the Evaluation

### Automated Setup
```bash
# Run the evaluation script
npm run test:evaluation
```

### Manual Scoring Process
1. Run the automated evaluation to generate answers
2. Review each answer in the generated report
3. Score each answer on Correctness, Relevance, Citation Accuracy (1-5)
4. Add evaluator notes for scores below 5
5. Calculate overall score (average of three metrics)
6. Identify patterns in failures

### When to Re-run
- After changing chunk size (e.g., 500 → 1000 tokens)
- After changing overlap (e.g., 0 → 200 tokens)
- After switching embedding models
- After updating system prompts
- After adjusting similarity thresholds
- After changing LLM model or temperature
- After implementing new features (e.g., conversation memory)

## Success Criteria

### Minimum Acceptable Scores
- Overall Average: 3.5/5.0
- Correctness: 3.5/5.0
- Relevance: 3.5/5.0
- Citation Accuracy: 3.5/5.0

### Target Scores (Production Ready)
- Overall Average: 4.0/5.0
- Correctness: 4.0/5.0
- Relevance: 4.0/5.0
- Citation Accuracy: 4.0/5.0

### Excellent Scores
- Overall Average: 4.5/5.0
- Correctness: 4.5/5.0
- Relevance: 4.5/5.0
- Citation Accuracy: 4.5/5.0

## Common Failure Patterns

### Retrieval Issues
- Low similarity scores for relevant chunks
- Irrelevant chunks appearing in top results
- Missing chunks that should be relevant

### Answer Issues
- Hallucinations (information not in documents)
- Incomplete answers (missing key information)
- Contradictory information within answer

### Citation Issues
- Missing citations for claims
- Incorrect chunk IDs in citations
- Citations pointing to irrelevant chunks

### Memory Issues
- Not using conversation history when relevant
- Truncating important context
- Incorrect rolling summaries

## Reporting Results

### Report Structure
```json
{
  "evaluationId": "eval-2024-01-15",
  "timestamp": "2024-01-15T10:00:00Z",
  "configuration": {
    "chunkSize": 1000,
    "chunkOverlap": 200,
    "embeddingModel": "text-embedding-3-small",
    "llmModel": "gpt-4o-mini",
    "topK": 5,
    "similarityThreshold": 0.7
  },
  "scores": {
    "correctness": 4.2,
    "relevance": 4.0,
    "citationAccuracy": 3.8,
    "overall": 4.0
  },
  "results": [...]
}
```

### Analysis Template
```
## Summary
Overall Score: X.X/5.0 (Grade)

## Strengths
- [List what worked well]

## Weaknesses
- [List what needs improvement]

## Recommendations
- [Specific actionable improvements]

## Configuration Changes
- [Any changes to test based on results]
```

## Continuous Improvement

### Regression Testing
- Store evaluation results in version control
- Compare scores across evaluations
- Alert on score drops > 0.3
- Track configuration changes vs. score changes

### A/B Testing
- Test different chunk sizes against each other
- Compare embedding models
- Test prompt variations
- Use the evaluation rubric to score both variants

### Threshold Tuning
- Adjust similarity thresholds based on precision/recall
- Tune topK based on answer quality
- Balance context window vs. token costs
