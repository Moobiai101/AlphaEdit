import { createClient } from '@supabase/supabase-js';
import { jwtVerify } from 'jose';
import type { MiddlewareHandler } from 'hono';
import type { Env, UserContext, ApiResponse } from '@/types/env';

/**
 * Production-grade authentication middleware for Cloudflare Workers
 * Validates JWT tokens and populates user context
 */
export const authMiddleware = (): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    const startTime = Date.now();
    
    try {
      // Extract Authorization header
      const authHeader = c.req.header('Authorization');
      if (!authHeader?.startsWith('Bearer ')) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'MISSING_TOKEN',
            message: 'Authorization header is required'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 401);
      }

      const token = authHeader.split(' ')[1] || '';
      if (!token) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'INVALID_TOKEN_FORMAT',
            message: 'Bearer token is required'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 401);
      }

      // Verify JWT using jose library for security
      const secret = new TextEncoder().encode(c.env.JWT_SECRET);
      let payload: UserContext;
      
      try {
        const { payload: jwtPayload } = await jwtVerify(token, secret, {
          issuer: c.env.JWT_ISSUER,
          algorithms: ['HS256']
        });
        
        payload = jwtPayload as UserContext;
      } catch (jwtError) {
        console.error('JWT verification failed:', jwtError);
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'INVALID_TOKEN',
            message: 'Token verification failed'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 401);
      }

      // Additional validation with Supabase for active session
      const supabase = createClient(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // Check if user session is still active
      const { data: session } = await supabase
        .from('user_sessions')
        .select('id, expires_at, is_active')
        .eq('user_id', payload.userId)
        .eq('is_active', true)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();

      if (!session) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'SESSION_EXPIRED',
            message: 'User session has expired or is invalid'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 401);
      }

      // Get user's current subscription plan for rate limiting
      const { data: userSubscription } = await supabase
        .from('user_subscriptions')
        .select(`
          subscription_plans (
            plan_name,
            limits,
            features
          )
        `)
        .eq('user_id', payload.userId)
        .eq('is_active', true)
        .maybeSingle();

      const plan = (userSubscription as any)?.subscription_plans;

      // Update user context with current subscription info
      const enrichedUser: UserContext = {
        ...payload,
        subscriptionPlan: plan?.plan_name || 'free'
      };

      // Set user context in Hono context
      c.set('user', enrichedUser);
      
      // Log authentication success for monitoring
      if (c.env.ENABLE_DETAILED_LOGGING === 'true') {
        console.log(`Authentication successful for user ${payload.userId} - ${Date.now() - startTime}ms`);
      }

      return next();
      
    } catch (error) {
      console.error('Authentication middleware error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'AUTH_ERROR',
          message: 'Authentication processing failed'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 500);
    }
  };
};

/**
 * Optional auth middleware that doesn't require authentication
 * but populates user context if token is present
 */
export const optionalAuthMiddleware = (): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    const authHeader = c.req.header('Authorization');
    
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const token = authHeader.split(' ')[1] || '';
        const secret = new TextEncoder().encode(c.env.JWT_SECRET);
        
        const { payload } = await jwtVerify(token, secret, {
          issuer: c.env.JWT_ISSUER,
          algorithms: ['HS256']
        });
        
        c.set('user', payload as UserContext);
      } catch (error) {
        // Silently fail for optional auth
        console.log('Optional auth failed:', error);
      }
    }
    
    return next();
  };
};

/**
 * Admin-only authentication middleware
 * Requires user to have admin role
 */
export const adminAuthMiddleware = (): MiddlewareHandler<{ Bindings: Env }> => {
  return async (c, next) => {
    // First run standard auth
    await authMiddleware()(c, async () => {});
    
    const user = c.get('user') as UserContext;
    
    if (!user || user.role !== 'admin') {
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'INSUFFICIENT_PERMISSIONS',
          message: 'Admin access required'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 403);
    }
    
    return next();
  };
};
