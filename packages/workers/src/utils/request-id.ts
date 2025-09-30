import { nanoid } from 'nanoid';
import type { MiddlewareHandler } from 'hono';
import type { Env } from '@/types/env';

/**
 * Generate a unique request ID for tracing and monitoring
 * Uses nanoid for URL-safe, collision-resistant IDs
 */
export const generateRequestId = (): string => {
  return nanoid(12); // 12 characters = ~6 million years to have 1% collision probability at 1K IDs/hour
};

/**
 * Middleware to add request ID to context and response headers
 * Essential for production debugging and request tracing
 */
export const requestIdMiddleware = (): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    // Check if request ID is already provided in headers
    let requestId = c.req.header('X-Request-ID') || c.req.header('x-request-id');
    
    // Generate new ID if not provided
    if (!requestId) {
      requestId = generateRequestId();
    }
    
    // Validate request ID format (alphanumeric, 8-20 characters)
    const requestIdRegex = /^[a-zA-Z0-9_-]{8,20}$/;
    if (!requestIdRegex.test(requestId)) {
      requestId = generateRequestId();
    }
    
    // Set in context for use throughout the request lifecycle
    c.set('requestId', requestId);
    
    // Add to response headers for client tracking
    c.header('X-Request-ID', requestId);
    
    await next();
  };
};

/**
 * Extract request metadata for logging and monitoring
 */
export const extractRequestMetadata = (c: any) => {
  const userAgent = c.req.header('User-Agent') || 'unknown';
  const clientIP = c.req.header('CF-Connecting-IP') || 
                   c.req.header('X-Forwarded-For') || 
                   'unknown';
  const cfRay = c.req.header('CF-Ray') || 'unknown';
  const method = c.req.method;
  const path = c.req.path;
  const query = c.req.query();
  
  return {
    requestId: c.get('requestId'),
    method,
    path,
    query,
    userAgent,
    clientIP,
    cfRay,
    timestamp: new Date().toISOString()
  };
};

/**
 * Create structured log entry for request processing
 */
export const createLogEntry = (
  level: 'info' | 'warn' | 'error',
  message: string,
  metadata: Record<string, any> = {}
) => {
  return {
    level,
    message,
    timestamp: new Date().toISOString(),
    service: 'alphaEdit-api',
    ...metadata
  };
};

/**
 * Performance timing middleware
 * Measures request processing time
 */
export const timingMiddleware = (): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    const startTime = Date.now();
    c.set('startTime', startTime);
    
    await next();
    
    const endTime = Date.now();
    const duration = endTime - startTime;
    
    // Add timing headers
    c.header('X-Response-Time', `${duration}ms`);
    c.header('X-Processing-Time', duration.toString());
    
    // Log slow requests (>1 second)
    if (duration > 1000) {
      const metadata = extractRequestMetadata(c);
      console.warn(JSON.stringify(createLogEntry('warn', 'Slow request detected', {
        ...metadata,
        duration,
        slowRequest: true
      })));
    }
    
    // Log all requests in development
    if (c.env.ENVIRONMENT === 'development' || c.env.ENABLE_DETAILED_LOGGING === 'true') {
      const metadata = extractRequestMetadata(c);
      console.log(JSON.stringify(createLogEntry('info', 'Request processed', {
        ...metadata,
        duration
      })));
    }
  };
};
