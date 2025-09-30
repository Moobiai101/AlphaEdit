import { Hono } from 'hono';
import { createClient } from '@supabase/supabase-js';
import type { Env, ApiResponse } from '@/types/env';

export const healthRoutes = new Hono<{ Bindings: Env }>();

/**
 * Basic health check endpoint
 * Used by load balancers and monitoring systems
 */
healthRoutes.get('/', (c) => {
  return c.json<ApiResponse>({
    success: true,
    data: {
      status: 'healthy',
      service: 'alphaEdit-api',
      version: c.env.API_VERSION || 'v1',
      environment: c.env.ENVIRONMENT,
      timestamp: new Date().toISOString(),
      uptime: 'unknown'
    },
    meta: {
      requestId: c.get('requestId'),
      timestamp: new Date().toISOString()
    }
  });
});

/**
 * Detailed health check with dependency verification
 * Checks external services and databases
 */
healthRoutes.get('/detailed', async (c) => {
  const startTime = Date.now();
  const checks: Record<string, any> = {};
  let overallStatus = 'healthy';

  try {
    // Check Supabase connection
    try {
      const supabase = createClient(c.env.SUPABASE_URL, c.env.SUPABASE_ANON_KEY);
      const supabaseStart = Date.now();
      
      // Simple query to test connection
      const { error } = await supabase.from('organizations').select('count').limit(1);
      
      checks.supabase = {
        status: error ? 'unhealthy' : 'healthy',
        responseTime: Date.now() - supabaseStart,
        error: error?.message || null
      };
      
      if (error) overallStatus = 'degraded';
    } catch (supabaseError) {
      checks.supabase = {
        status: 'unhealthy',
        error: supabaseError instanceof Error ? supabaseError.message : 'Unknown error'
      };
      overallStatus = 'unhealthy';
    }

    // Check KV storage
    try {
      const kvStart = Date.now();
      const testKey = `health_check_${Date.now()}`;
      
      await c.env.RATE_LIMIT_KV.put(testKey, 'test', { expirationTtl: 60 });
      const value = await c.env.RATE_LIMIT_KV.get(testKey);
      await c.env.RATE_LIMIT_KV.delete(testKey);
      
      checks.rateLimitKV = {
        status: value === 'test' ? 'healthy' : 'unhealthy',
        responseTime: Date.now() - kvStart
      };
      
      if (value !== 'test') overallStatus = 'degraded';
    } catch (kvError) {
      checks.rateLimitKV = {
        status: 'unhealthy',
        error: kvError instanceof Error ? kvError.message : 'Unknown error'
      };
      overallStatus = 'degraded';
    }

    // Check cache KV
    try {
      const cacheStart = Date.now();
      const testKey = `cache_health_${Date.now()}`;
      
      await c.env.CACHE_KV.put(testKey, 'test', { expirationTtl: 60 });
      const value = await c.env.CACHE_KV.get(testKey);
      await c.env.CACHE_KV.delete(testKey);
      
      checks.cacheKV = {
        status: value === 'test' ? 'healthy' : 'unhealthy',
        responseTime: Date.now() - cacheStart
      };
      
      if (value !== 'test') overallStatus = 'degraded';
    } catch (cacheError) {
      checks.cacheKV = {
        status: 'unhealthy',
        error: cacheError instanceof Error ? cacheError.message : 'Unknown error'
      };
      overallStatus = 'degraded';
    }

  } catch (error) {
    overallStatus = 'unhealthy';
    console.error('Health check error:', error);
  }

  const totalTime = Date.now() - startTime;
  const httpStatus = overallStatus === 'healthy' ? 200 : 
                    overallStatus === 'degraded' ? 200 : 503;

  return c.json<ApiResponse>({
    success: overallStatus !== 'unhealthy',
    data: {
      status: overallStatus,
      service: 'alphaEdit-api',
      version: c.env.API_VERSION || 'v1',
      environment: c.env.ENVIRONMENT,
      timestamp: new Date().toISOString(),
      totalResponseTime: totalTime,
      checks
    },
    meta: {
      requestId: c.get('requestId'),
      timestamp: new Date().toISOString()
    }
  }, httpStatus);
});

/**
 * Readiness probe - checks if service is ready to handle traffic
 */
healthRoutes.get('/ready', (c) => {
  // Check if all required environment variables are present
  const requiredEnvVars = [
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'JWT_SECRET'
  ];
  
  const missingVars = requiredEnvVars.filter(varName => !c.env[varName]);
  
  if (missingVars.length > 0) {
    return c.json<ApiResponse>({
      success: false,
      error: {
        code: 'NOT_READY',
        message: 'Service not ready - missing configuration',
        details: { missingEnvironmentVariables: missingVars }
      },
      meta: {
        requestId: c.get('requestId'),
        timestamp: new Date().toISOString()
      }
    }, 503);
  }

  return c.json<ApiResponse>({
    success: true,
    data: {
      status: 'ready',
      message: 'Service is ready to handle requests'
    },
    meta: {
      requestId: c.get('requestId'),
      timestamp: new Date().toISOString()
    }
  });
});

/**
 * Liveness probe - basic check that service is running
 */
healthRoutes.get('/live', (c) => {
  return c.json<ApiResponse>({
    success: true,
    data: {
      status: 'alive',
      timestamp: new Date().toISOString()
    },
    meta: {
      requestId: c.get('requestId'),
      timestamp: new Date().toISOString()
    }
  });
});

export default healthRoutes;
