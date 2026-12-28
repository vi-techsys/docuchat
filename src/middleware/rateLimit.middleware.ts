import { Request, Response, NextFunction } from 'express';
import { cacheRedis } from '../lib/cache';
import { logger as structuredLogger } from '../lib/structuredLogger';

/**
 * Rate Limiter Configuration
 * Uses Redis for persistent counters with sliding window algorithm
 * Implements INCR and EXPIRE for efficient tracking
 */

export type UserTier = 'free' | 'pro' | 'enterprise';

// Rate limit configurations by tier and endpoint type
const TIER_LIMITS = {
  auth: { windowMs: 15 * 60 * 1000, max: 5 },        // 5 attempts per 15 minutes
  api: {
    free: { windowMs: 60 * 1000, max: 100 },         // 100 requests per minute
    pro: { windowMs: 60 * 1000, max: 500 },          // 500 requests per minute
    enterprise: { windowMs: 60 * 1000, max: 2000 },  // 2000 requests per minute
  },
  chat: {
    free: { windowMs: 60 * 60 * 1000, max: 10 },      // 10 per hour
    pro: { windowMs: 60 * 60 * 1000, max: 100 },      // 100 per hour
    enterprise: { windowMs: 60 * 60 * 1000, max: 1000 }, // 1000 per hour
  },
  upload: {
    free: { windowMs: 60 * 60 * 1000, max: 5 },
    pro: { windowMs: 60 * 60 * 1000, max: 50 },
    enterprise: { windowMs: 60 * 60 * 1000, max: 500 },
  },
};

/**
 * Get user tier from authenticated request
 */
function getUserTier(req: Request): UserTier {
  const user = (req as any).user;
  if (!user) return 'free';

  // Check user subscription tier
  switch (user.tier || user.role) {
    case 'enterprise':
      return 'enterprise';
    case 'pro':
      return 'pro';
    default:
      return 'free';
  }
}

/**
 * Get unique key for rate limiting
 * Uses user ID if authenticated, IP address otherwise
 */
function getKeyIdentifier(req: Request): string {
  const user = (req as any).user;
  return user ? `user:${user.id}` : `ip:${req.ip}`;
}

/**
 * Create a rate limiter for a specific endpoint type
 * Uses Redis for distributed rate limiting with sliding window
 */
export interface RateLimiterConfig {
  window: number;          // Time window in milliseconds
  maxRequests: number;     // Max requests per window
  keyPrefix: string;       // Redis key prefix
  endpointType?: 'auth' | 'api' | 'chat' | 'upload' | 'webhook';  // For logging
}

/**
 * Core rate limiter implementation using Redis
 * Implements sliding window with INCR and EXPIRE
 */
async function checkRateLimit(
  identifier: string,
  config: RateLimiterConfig,
  tier: UserTier = 'free'
): Promise<{
  allowed: boolean;
  current: number;
  limit: number;
  remaining: number;
  resetTime: number;
  retryAfter?: number;
}> {
  const key = `${config.keyPrefix}:${identifier}`;
  const now = Date.now();
  const windowSeconds = Math.ceil(config.window / 1000);

  try {
    // Increment counter with timeout to prevent hanging
    const current = await Promise.race([
      cacheRedis.incr(key),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Redis timeout')), 3000)),
    ]) as number;

    // Set expiration on first request in window
    if (current === 1) {
      await Promise.race([
        cacheRedis.expire(key, windowSeconds),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Redis timeout')), 3000)),
      ]);
    }

    const remaining = Math.max(0, config.maxRequests - current);
    const resetTime = now + config.window;
    const allowed = current <= config.maxRequests;

    return {
      allowed,
      current,
      limit: config.maxRequests,
      remaining,
      resetTime,
      retryAfter: allowed ? undefined : windowSeconds,
    };
  } catch (error) {
    structuredLogger.error('Redis rate limit check failed', {
      error,
      key,
      identifier,
    });
    // Fail open - allow request if Redis is unavailable
    return {
      allowed: true,
      current: 0,
      limit: config.maxRequests,
      remaining: config.maxRequests,
      resetTime: now + config.window,
    };
  }
}

/**
 * Log rate limit violations
 */
function logRateLimitViolation(
  req: Request,
  tier: UserTier,
  endpointType: string,
  current: number,
  limit: number
): void {
  const user = (req as any).user;
  const userId = user?.id || 'anonymous';

  structuredLogger.warn('Rate limit exceeded', {
    userId,
    tier,
    endpoint: req.path,
    method: req.method,
    endpointType,
    requestCount: current,
    limit,
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });
}

/**
 * Add rate limit headers to response
 */
function addRateLimitHeaders(
  res: Response,
  limit: number,
  remaining: number,
  resetTime: number,
  retryAfter?: number
): void {
  res.set('X-RateLimit-Limit', limit.toString());
  res.set('X-RateLimit-Remaining', remaining.toString());
  res.set('X-RateLimit-Reset', Math.ceil(resetTime / 1000).toString());

  if (retryAfter) {
    res.set('Retry-After', retryAfter.toString());
  }
}

/**
 * Create a rate limiter middleware factory
 * Accepts custom configuration (window, maxRequests, keyPrefix)
 */
export function createRateLimiter(config: RateLimiterConfig) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const identifier = getKeyIdentifier(req);
    const tier = getUserTier(req);

    // Check Redis-backed rate limit
    const result = await checkRateLimit(identifier, config, tier);

    // Add headers to every response
    addRateLimitHeaders(res, result.limit, result.remaining, result.resetTime, result.retryAfter);

    if (!result.allowed) {
      logRateLimitViolation(req, tier, config.endpointType || 'unknown', result.current, result.limit);

      return res.status(429).json({
        error: 'Too many requests',
        message: `Rate limit exceeded. ${result.remaining} requests remaining.`,
        retryAfter: result.retryAfter,
        tier,
      });
    }

    next();
  };
}

/**
 * Auth limiter - strict limits (5/15min, IP-based)
 */
export async function authLimiter(req: Request, res: Response, next: NextFunction): Promise<void> {
  // Auth endpoints are NOT tied to user tier
  const identifier = `ip:${req.ip}`; // Always IP-based for auth
  const config: RateLimiterConfig = {
    window: TIER_LIMITS.auth.windowMs,
    maxRequests: TIER_LIMITS.auth.max,
    keyPrefix: 'rate-limit:auth',
    endpointType: 'auth',
  };

  try {
    const result = await checkRateLimit(identifier, config);
    addRateLimitHeaders(res, result.limit, result.remaining, result.resetTime, result.retryAfter);

    if (!result.allowed) {
      logRateLimitViolation(req, 'free', 'auth', result.current, result.limit);
      res.status(429).json({
        error: 'Too many authentication attempts',
        message: 'Too many authentication attempts. Please try again later.',
        retryAfter: result.retryAfter,
      });
      return;
    }

    next();
  } catch (error) {
    structuredLogger.error('Auth rate limit middleware error', { error });
    next(); // Fail open on error
  }
}

/**
 * Tier-based API limiter (100/min base, scales by tier)
 */
export async function apiLimiter(req: Request, res: Response, next: NextFunction): Promise<void> {
  const identifier = getKeyIdentifier(req);
  const tier = getUserTier(req);
  const limits = TIER_LIMITS.api[tier];

  const config: RateLimiterConfig = {
    window: limits.windowMs,
    maxRequests: limits.max,
    keyPrefix: 'rate-limit:api',
    endpointType: 'api',
  };

  try {
    const result = await checkRateLimit(identifier, config, tier);
    addRateLimitHeaders(res, result.limit, result.remaining, result.resetTime, result.retryAfter);

    if (!result.allowed) {
      logRateLimitViolation(req, tier, 'api', result.current, result.limit);
      res.status(429).json({
        error: 'Too many requests',
        message: `API rate limit exceeded (${tier} tier). ${result.remaining} requests remaining.`,
        retryAfter: result.retryAfter,
        tier,
      });
      return;
    }

    next();
  } catch (error) {
    structuredLogger.error('API rate limit middleware error', { error });
    next(); // Fail open on error
  }
}

/**
 * Chat/AI endpoint limiter (10-1000/hour by tier)
 */
export async function chatLimiter(req: Request, res: Response, next: NextFunction): Promise<void> {
  const identifier = getKeyIdentifier(req);
  const tier = getUserTier(req);
  const limits = TIER_LIMITS.chat[tier];

  const config: RateLimiterConfig = {
    window: limits.windowMs,
    maxRequests: limits.max,
    keyPrefix: 'rate-limit:chat',
    endpointType: 'chat',
  };

  try {
    const result = await checkRateLimit(identifier, config, tier);
    addRateLimitHeaders(res, result.limit, result.remaining, result.resetTime, result.retryAfter);

    if (!result.allowed) {
      logRateLimitViolation(req, tier, 'chat', result.current, result.limit);
      res.status(429).json({
        error: 'Chat rate limit exceeded',
        message: `Chat rate limit exceeded (${tier} tier). ${result.remaining} requests remaining.`,
        retryAfter: result.retryAfter,
        tier,
      });
      return;
    }

    next();
  } catch (error) {
    structuredLogger.error('Chat rate limit middleware error', { error });
    next(); // Fail open on error
  }
}

/**
 * Upload limiter (5-500/hour by tier)
 */
export async function uploadLimiter(req: Request, res: Response, next: NextFunction): Promise<void> {
  const identifier = getKeyIdentifier(req);
  const tier = getUserTier(req);
  const limits = TIER_LIMITS.upload[tier];

  const config: RateLimiterConfig = {
    window: limits.windowMs,
    maxRequests: limits.max,
    keyPrefix: 'rate-limit:upload',
    endpointType: 'upload',
  };

  try {
    const result = await checkRateLimit(identifier, config, tier);
    addRateLimitHeaders(res, result.limit, result.remaining, result.resetTime, result.retryAfter);

    if (!result.allowed) {
      logRateLimitViolation(req, tier, 'upload', result.current, result.limit);
      res.status(429).json({
        error: 'Upload rate limit exceeded',
        message: `Upload rate limit exceeded (${tier} tier). ${result.remaining} uploads remaining.`,
        retryAfter: result.retryAfter,
        tier,
      });
      return;
    }

    next();
  } catch (error) {
    structuredLogger.error('Upload rate limit middleware error', { error });
    next(); // Fail open on error
  }
}

/**
 * Webhook rate limiter (lenient, to avoid impacting critical integrations)
 */
export async function webhookLimiter(req: Request, res: Response, next: NextFunction): Promise<void> {
  const identifier = getKeyIdentifier(req);

  const config: RateLimiterConfig = {
    window: 60 * 1000, // 1 minute
    maxRequests: 1000, // Very generous for webhooks
    keyPrefix: 'rate-limit:webhook',
    endpointType: 'webhook',
  };

  try {
    const result = await checkRateLimit(identifier, config);
    addRateLimitHeaders(res, result.limit, result.remaining, result.resetTime, result.retryAfter);
    next();
  } catch (error) {
    structuredLogger.error('Webhook rate limit middleware error', { error });
    next(); // Always allow webhooks to prevent breaking integrations
  }
}

// Export configuration for external use
export const rateLimitConfig = {
  TIER_LIMITS,
  getUserTier,
  getKeyIdentifier,
  createRateLimiter,
};

export default {
  authLimiter,
  apiLimiter,
  chatLimiter,
  uploadLimiter,
  webhookLimiter,
  createRateLimiter,
  rateLimitConfig,
};
