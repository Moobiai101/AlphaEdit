import type { MiddlewareHandler } from 'hono';
import type { Env } from '@/types/env';

/**
 * Production-grade CORS middleware for Cloudflare Workers
 * Implements secure CORS policies with environment-based configuration
 */
export const corsMiddleware = (): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    const origin = c.req.header('Origin');
    const allowedOrigins = c.env.CORS_ORIGINS?.split(',').map(o => o.trim()) || [];
    
    // Handle preflight requests
    if (c.req.method === 'OPTIONS') {
      // Check if origin is allowed
      if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
        c.header('Access-Control-Allow-Origin', origin);
      } else if (allowedOrigins.includes('*')) {
        c.header('Access-Control-Allow-Origin', '*');
      }
      
      // Set preflight headers
      c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
      c.header('Access-Control-Allow-Headers', 
        'Content-Type, Authorization, X-Requested-With, X-Request-ID, X-API-Version'
      );
      c.header('Access-Control-Allow-Credentials', 'true');
      c.header('Access-Control-Max-Age', '86400'); // 24 hours
      
      return c.body(null, 204);
    }
    
    // Set CORS headers for actual requests
    if (origin) {
      if (allowedOrigins.includes('*')) {
        c.header('Access-Control-Allow-Origin', '*');
      } else if (allowedOrigins.includes(origin)) {
        c.header('Access-Control-Allow-Origin', origin);
      }
    }
    
    // Additional security headers
    c.header('Access-Control-Allow-Credentials', 'true');
    c.header('Access-Control-Expose-Headers', 
      'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Request-ID'
    );
    
    return next();
  };
};

/**
 * Strict CORS middleware for sensitive endpoints
 * Only allows specific origins, no wildcards
 */
export const strictCorsMiddleware = (allowedOrigins: string[]): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    const origin = c.req.header('Origin');
    
    // Handle preflight requests
    if (c.req.method === 'OPTIONS') {
      if (origin && allowedOrigins.includes(origin)) {
        c.header('Access-Control-Allow-Origin', origin);
        c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH');
        c.header('Access-Control-Allow-Headers', 
          'Content-Type, Authorization, X-Requested-With, X-Request-ID'
        );
        c.header('Access-Control-Allow-Credentials', 'true');
        c.header('Access-Control-Max-Age', '3600'); // 1 hour only
        
        return c.body(null, 204);
      } else {
        return c.text('Forbidden', 403);
      }
    }
    
    // Check origin for actual requests
    if (origin && allowedOrigins.includes(origin)) {
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Access-Control-Allow-Credentials', 'true');
    } else if (origin) {
      // Origin present but not allowed
      return c.json({
        success: false,
        error: {
          code: 'FORBIDDEN_ORIGIN',
          message: 'Origin not allowed'
        }
      }, 403);
    }
    
    return next();
  };
};

/**
 * Development CORS middleware - very permissive
 * Only use in development environments
 */
export const devCorsMiddleware = (): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    // Allow all origins in development
    c.header('Access-Control-Allow-Origin', '*');
    c.header('Access-Control-Allow-Methods', '*');
    c.header('Access-Control-Allow-Headers', '*');
    c.header('Access-Control-Allow-Credentials', 'true');
    c.header('Access-Control-Max-Age', '86400');
    
    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204);
    }
    
    return next();
  };
};
