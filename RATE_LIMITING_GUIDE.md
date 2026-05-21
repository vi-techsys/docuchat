# Rate Limiting Implementation Guide

## Overview

The rate limiting system has been comprehensively redesigned to provide robust protection against abuse while maintaining fair access for legitimate users based on their subscription tier.

## Key Improvements

### 1. Redis-Based Sliding Window Algorithm
- **Storage**: Uses Redis `INCR` and `EXPIRE` commands for efficient counter management
- **Accuracy**: Implements sliding window algorithm instead of fixed windows
- **Distributed**: Works across multiple server instances with Redis backing
- **Reliability**: Fails open - allows requests if Redis is unavailable

### 2. Tier-Based Rate Limiting

#### Auth Endpoints (5 attempts/15 min)
- **Endpoint**: `POST /api/v1/auth/login`, `POST /api/v1/auth/register`
- **Limit**: 5 requests per 15 minutes
- **Key**: IP-based (not user-tied, applies before authentication)
- **Purpose**: Prevents brute force attacks

#### General API Endpoints (100-2000 req/min by tier)
- **Endpoints**: Documents, RAG, Users, Admin, Conversations
- **Limits**:
  - Free tier: 100 requests/minute
  - Pro tier: 500 requests/minute
  - Enterprise tier: 2000 requests/minute
- **Key**: User ID for authenticated requests, IP for anonymous

#### Chat/AI Endpoints (10-1000 req/hour by tier)
- **Endpoint**: `/api/v1/agent/*`
- **Limits**:
  - Free tier: 10 requests/hour
  - Pro tier: 100 requests/hour
  - Enterprise tier: 1000 requests/hour
- **Key**: User ID for authenticated requests
- **Purpose**: Prevents abuse of expensive AI operations

#### Webhook Endpoints (1000 req/minute)
- **Endpoint**: `/api/v1/webhooks/*`
- **Limit**: 1000 requests/minute (very generous)
- **Purpose**: Webhooks must never be blocked to avoid breaking integrations

### 3. Response Headers

Every response includes standard rate limit headers:
- `X-RateLimit-Limit`: Maximum requests allowed in window
- `X-RateLimit-Remaining`: Requests remaining in current window
- `X-RateLimit-Reset`: Unix timestamp when limit resets
- `Retry-After`: Seconds to wait before retrying (when limited)

### 4. Comprehensive Logging

Rate limit violations are logged with:
- User ID (if authenticated)
- Subscription tier
- Endpoint path and method
- Request count and limit
- Client IP address
- User Agent

Example log entry:
```json
{
  "level": "warn",
  "message": "Rate limit exceeded",
  "userId": "user:123",
  "tier": "pro",
  "endpoint": "/api/v1/agent/chat",
  "method": "POST",
  "endpointType": "chat",
  "requestCount": 101,
  "limit": 100,
  "ip": "192.168.1.1",
  "timestamp": "2026-05-21T12:34:56.789Z"
}
```

## Architecture

### Redis Keys
Rate limit counters are stored in Redis with the following key pattern:
```
rate-limit:{type}:{identifier}
```

Examples:
- `rate-limit:auth:ip:192.168.1.1` - Auth attempts from IP
- `rate-limit:api:user:user123` - API requests by user
- `rate-limit:chat:user:user123` - Chat requests by user

### Middleware Chain

1. **Webhook middleware** (early, lenient)
   - Least restrictive to prevent breaking integrations
   - Applied before general API limiter

2. **Auth middleware** (strict)
   - Applied to authentication endpoints only
   - IP-based for pre-authentication protection

3. **API middleware** (moderate)
   - Applied to most endpoints
   - Tier-based scaling
   - User/IP-based tracking

4. **Chat middleware** (moderate)
   - Applied to AI/agent endpoints
   - Tier-based scaling
   - Hourly window

## Configuration

To customize rate limits, edit the `TIER_LIMITS` constant in `src/middleware/rateLimit.middleware.ts`:

```typescript
const TIER_LIMITS = {
  auth: { windowMs: 15 * 60 * 1000, max: 5 },
  api: {
    free: { windowMs: 60 * 1000, max: 100 },
    pro: { windowMs: 60 * 1000, max: 500 },
    enterprise: { windowMs: 60 * 1000, max: 2000 },
  },
  chat: {
    free: { windowMs: 60 * 60 * 1000, max: 10 },
    pro: { windowMs: 60 * 60 * 1000, max: 100 },
    enterprise: { windowMs: 60 * 60 * 1000, max: 1000 },
  },
};
```

## User Tier Detection

User tier is determined from the authenticated user object:
- Uses `req.user.tier` or `req.user.role` from JWT token
- Defaults to `'free'` for unauthenticated requests
- Maps to: `'free'`, `'pro'`, `'enterprise'`

## Error Responses

When rate limit is exceeded, the response includes:

```json
{
  "status": 429,
  "error": "Too many requests",
  "message": "Rate limit exceeded. N requests remaining.",
  "retryAfter": 60,
  "tier": "pro",
  "headers": {
    "X-RateLimit-Limit": "500",
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": "1716288896",
    "Retry-After": "60"
  }
}
```

## Testing

### Test Rate Limiting Locally
```bash
# Auth endpoint (5/15min)
for i in {1..10}; do
  curl -X POST http://localhost:3000/api/v1/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"test@example.com","password":"pass"}'
  sleep 1
done

# Check rate limit headers
curl -v http://localhost:3000/api/v1/documents
```

### Monitoring
Watch Redis keys to verify rate limiting is working:
```bash
redis-cli
KEYS rate-limit:*
TTL rate-limit:auth:ip:127.0.0.1
```

## Webhook Signature Verification

The Stripe webhook handler implements:
- HMAC-SHA256 signature verification
- Timing-safe comparison to prevent timing attacks
- Raw body capture for signature validation
- Idempotency checking via event ID
- Structured error logging

### Webhook Error Handling
- All errors return 200 OK to prevent Stripe retries
- Errors are logged for investigation
- Failed events are stored in database for manual processing

## Migration from Old System

The old `express-rate-limit` based system has been replaced with Redis-backed implementation:

### Removed
- In-memory rate limit store
- Legacy `RateLimit-*` headers (non-standard)
- Old tire functions (`tieredApiLimiter`, etc.)

### Added
- Redis-backed `INCR`/`EXPIRE` implementation
- Standard `X-RateLimit-*` headers
- New factory function: `createRateLimiter(config)`
- Comprehensive structured logging
- Per-tier rate limits

## Performance Considerations

- **Redis Latency**: Each rate limit check makes one Redis call
- **Fail-Safe**: Requests always succeed if Redis is down (monitored)
- **Key Expiration**: Automatic TTL cleanup via Redis EXPIRE
- **Memory**: Efficient key storage with automatic cleanup

## Future Enhancements

1. **Distributed Tracing**: Add correlation IDs to rate limit logs
2. **Custom Rules**: Per-user/endpoint rate limit overrides
3. **Metrics**: Prometheus metrics for rate limit hits
4. **Dashboard**: Rate limit monitoring dashboard
5. **Adaptive Limiting**: Machine learning for anomaly detection
6. **Cost-Based**: Different limits based on computational cost

## Troubleshooting

### Rate limits too strict?
Check Redis keys to verify TTL expiration:
```bash
redis-cli TTL rate-limit:api:user:123
```

### Missing rate limit headers?
Verify middleware is applied to route:
```bash
grep -n "apiLimiter" src/app.ts
```

### Redis connection issues?
Check logs for connection errors:
```bash
grep "Redis" logs/error.log
```

## References

- [Redis INCR command](https://redis.io/commands/incr/)
- [Redis EXPIRE command](https://redis.io/commands/expire/)
- [HTTP Rate Limiting Headers (RFC 6585)](https://tools.ietf.org/html/rfc6585)
- [Stripe Webhook Best Practices](https://stripe.com/docs/webhooks/best-practices)
