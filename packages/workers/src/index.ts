import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { Env, Variables } from './types/env';
import { requestIdMiddleware, timingMiddleware } from './utils/request-id';
import { rateLimitMiddleware } from './middleware/rate-limiter';

// Import routes - using default imports
import healthRoutes from './routes/health';
import authRoutes from './routes/auth';
import projectRoutes from './routes/projects';

// Create Hono app with proper typing
const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// Global Middleware
app.use('*', requestIdMiddleware());
app.use('*', timingMiddleware());

// Apply CORS middleware
app.use('*', async (c, next) => {
  const corsOrigins = c.env.CORS_ORIGINS.split(',');
  const corsHandler = cors({
    origin: corsOrigins,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
    credentials: true,
  });
  return corsHandler(c, next);
});

// Apply global rate limiting
app.use('*', rateLimitMiddleware());

// API Versioning - Routes prefixed with /api/:apiVersion
const api = app.basePath('/api/:apiVersion');

// Validate API version middleware
api.use('*', async (c, next) => {
  const apiVersion = c.req.param('apiVersion');
  if (apiVersion !== c.env.API_VERSION) {
    return c.json({
      success: false,
      error: {
        code: 'BAD_REQUEST',
        message: 'Unsupported API version'
      }
    }, 400);
  }
  return next();
});

// Register routes
api.route('/health', healthRoutes);
api.route('/auth', authRoutes);
api.route('/projects', projectRoutes);

// Global Error Handler
app.onError((err, c) => {
  console.error(`API Error for Request ${c.get('requestId')}:`, err);
  
  return c.json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
      details: c.env.ENVIRONMENT === 'development' ? err.message : undefined
    },
    meta: {
      requestId: c.get('requestId'),
      timestamp: new Date().toISOString()
    }
  }, 500);
});

// 404 Handler
app.notFound((c) => {
  return c.json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'Endpoint not found.'
    },
    meta: {
      requestId: c.get('requestId'),
      timestamp: new Date().toISOString()
    }
  }, 404);
});

export default app;
