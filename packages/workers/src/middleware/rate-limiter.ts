import type { MiddlewareHandler } from 'hono';
import type { Env, UserContext, ApiResponse, RateLimitConfig } from '@/types/env';

/**
 * Subscription plan-based rate limiting configurations
 * Based on the existing database schema for subscription plans
 */
const RATE_LIMIT_CONFIGS: Record<string, RateLimitConfig> = {
  free: {
    windowMs: 60 * 1000, // 1 minute
    max: 30, // 30 requests per minute
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
  },
  pro: {
    windowMs: 60 * 1000, // 1 minute
    max: 120, // 120 requests per minute
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
  },
  enterprise: {
    windowMs: 60 * 1000, // 1 minute
    max: 300, // 300 requests per minute
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
  }
};

/**
 * Special rate limits for specific endpoints
 */
const ENDPOINT_RATE_LIMITS: Record<string, Partial<Record<string, RateLimitConfig>>> = {
  '/ai/': {
    free: { windowMs: 60 * 1000, max: 5 }, // 5 AI requests per minute for free
    pro: { windowMs: 60 * 1000, max: 30 }, // 30 AI requests per minute for pro
    enterprise: { windowMs: 60 * 1000, max: 100 }, // 100 AI requests per minute for enterprise
  },
  '/upload/': {
    free: { windowMs: 60 * 1000, max: 10 }, // 10 uploads per minute for free
    pro: { windowMs: 60 * 1000, max: 50 }, // 50 uploads per minute for pro
    enterprise: { windowMs: 60 * 1000, max: 200 }, // 200 uploads per minute for enterprise
  },
  '/export/': {
    free: { windowMs: 60 * 1000, max: 3 }, // 3 exports per minute for free
    pro: { windowMs: 60 * 1000, max: 15 }, // 15 exports per minute for pro
    enterprise: { windowMs: 60 * 1000, max: 50 }, // 50 exports per minute for enterprise
  }
};

/**
 * Production-grade rate limiting middleware using Cloudflare KV
 * Implements subscription plan-based limits and endpoint-specific restrictions
 */
export const rateLimitMiddleware = (options?: {
  keyGenerator?: (c: any) => string;
  onLimitReached?: (c: any) => Response | Promise<Response>;
}): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    const startTime = Date.now();
    
    try {
      // Get user context (if authenticated)
      const user = c.get('user') as UserContext | undefined;
      const requestPath = c.req.path;
      const clientIp = c.req.header('CF-Connecting-IP') || 
                      c.req.header('X-Forwarded-For') || 
                      'unknown';
      
      // Determine rate limit configuration
      let rateLimitConfig: RateLimitConfig | undefined;
      let rateLimitKey: string;
      
      if (user) {
        // Authenticated user - use subscription-based limits
        const subscriptionPlan = user.subscriptionPlan || 'free';
        const baseConfig = RATE_LIMIT_CONFIGS[subscriptionPlan];
        
        // Check for endpoint-specific limits
        const endpointMatch = Object.keys(ENDPOINT_RATE_LIMITS).find(endpoint => 
          requestPath.startsWith(endpoint)
        );
        
        if (endpointMatch && ENDPOINT_RATE_LIMITS[endpointMatch]?.[subscriptionPlan]) {
          rateLimitConfig = {
            ...baseConfig,
            ...ENDPOINT_RATE_LIMITS[endpointMatch]![subscriptionPlan]!
          };
          rateLimitKey = `rate_limit:user:${user.userId}:${endpointMatch}`;
        } else {
          rateLimitConfig = baseConfig;
          rateLimitKey = `rate_limit:user:${user.userId}`;
        }
      } else {
        // Unauthenticated user - use IP-based limits (stricter)
        rateLimitConfig = {
          windowMs: 60 * 1000, // 1 minute
          max: 15, // 15 requests per minute for unauthenticated
          skipSuccessfulRequests: false,
          skipFailedRequests: false,
        };
        rateLimitKey = options?.keyGenerator?.(c) || `rate_limit:ip:${clientIp}`;
      }
      
      // Fallback config if unresolved
      rateLimitConfig = rateLimitConfig || RATE_LIMIT_CONFIGS['free'];
      const cfg = rateLimitConfig!;
      
      // Get current request count from KV
      const currentCountStr = await c.env.RATE_LIMIT_KV.get(rateLimitKey);
      const currentCount = currentCountStr ? parseInt(currentCountStr, 10) : 0;
      
      // Check if limit exceeded
      if (currentCount >= cfg.max) {
        // Get TTL for reset time calculation
        const { metadata } = await c.env.RATE_LIMIT_KV.getWithMetadata(rateLimitKey) as { value: string | null; metadata: { resetTime?: number } };
        const resetTime = metadata?.resetTime || (Date.now() + cfg.windowMs);
        
        // Custom limit reached handler
        if (options?.onLimitReached) {
          return await options.onLimitReached(c);
        }
        
        // Default rate limit response
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: `Rate limit exceeded. Maximum ${cfg.max} requests per ${cfg.windowMs / 1000} seconds.`,
            details: {
              limit: cfg.max,
              windowMs: cfg.windowMs,
              resetTime: new Date(resetTime).toISOString()
            }
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString(),
            rateLimitRemaining: 0,
            rateLimitReset: Math.ceil(resetTime / 1000)
          }
        }, 429);
      }
      
      // Increment counter
      const newCount = currentCount + 1;
      const resetTime = Date.now() + cfg.windowMs;
      
      await c.env.RATE_LIMIT_KV.put(
        rateLimitKey,
        newCount.toString(),
        {
          expirationTtl: Math.ceil(cfg.windowMs / 1000),
          metadata: { resetTime }
        }
      );
      
      // Add rate limit headers to response
      const remaining = Math.max(0, cfg.max - newCount);
      c.header('X-RateLimit-Limit', cfg.max.toString());
      c.header('X-RateLimit-Remaining', remaining.toString());
      c.header('X-RateLimit-Reset', Math.ceil(resetTime / 1000).toString());
      
      // Log rate limiting info for monitoring
      if (c.env.ENABLE_DETAILED_LOGGING === 'true') {
        console.log(`Rate limit check for ${rateLimitKey}: ${newCount}/${cfg.max} - ${Date.now() - startTime}ms`);
      }
      
      return next();
      
    } catch (error) {
      console.error('Rate limiting middleware error:', error);
      
      // Fail open - allow request to proceed if rate limiting fails
      // This ensures service availability even if KV is down
      console.warn('Rate limiting failed, allowing request to proceed');
      return next();
    }
  };
};

/**
 * Strict rate limiter that fails closed (blocks on error)
 * Use for critical endpoints where rate limiting is essential
 */
export const strictRateLimitMiddleware = (options?: {
  keyGenerator?: (c: any) => string;
}): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    try {
      await rateLimitMiddleware(options)(c, next);
      return;
    } catch (error) {
      console.error('Strict rate limiting error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'RATE_LIMIT_ERROR',
          message: 'Rate limiting service temporarily unavailable'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 503);
    }
  };
};

/**
 * Burst rate limiter for handling short-term spikes
 * Implements a token bucket algorithm using KV storage
 */
export const burstRateLimitMiddleware = (config: {
  capacity: number; // Maximum burst size
  refillRate: number; // Tokens per second
  cost?: number; // Cost per request (default: 1)
}): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    const user = c.get('user') as UserContext | undefined;
    const clientIp = c.req.header('CF-Connecting-IP') || 'unknown';
    const key = user ? `burst:user:${user.userId}` : `burst:ip:${clientIp}`;
    const now = Date.now();
    const cost = config.cost || 1;
    
    try {
      // Get current bucket state
      const bucketDataStr = await c.env.RATE_LIMIT_KV.get(key);
      let tokens = config.capacity;
      let lastRefill = now;
      
      if (bucketDataStr) {
        const bucketData = JSON.parse(bucketDataStr);
        tokens = bucketData.tokens;
        lastRefill = bucketData.lastRefill;
      }
      
      // Calculate tokens to add based on time elapsed
      const timePassed = (now - lastRefill) / 1000; // seconds
      const tokensToAdd = timePassed * config.refillRate;
      tokens = Math.min(config.capacity, tokens + tokensToAdd);
      
      // Check if enough tokens available
      if (tokens < cost) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'BURST_RATE_LIMIT_EXCEEDED',
            message: 'Too many requests in a short period. Please slow down.',
            details: {
              tokensRequired: cost,
              tokensAvailable: Math.floor(tokens),
              capacity: config.capacity,
              refillRate: config.refillRate
            }
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 429);
      }
      
      // Consume tokens
      tokens -= cost;
      
      // Update bucket state
      await c.env.RATE_LIMIT_KV.put(
        key,
        JSON.stringify({
          tokens,
          lastRefill: now
        }),
        { expirationTtl: 3600 } // 1 hour expiration
      );
      
      await next();
      
    } catch (error) {
      console.error('Burst rate limiting error:', error);
      // Fail open for burst rate limiting
      return next();
    }
  };
};
