// Environment types for Cloudflare Workers
export interface Env {
  // Supabase Configuration
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  
  // JWT Configuration  
  JWT_SECRET: string;
  JWT_ISSUER: string;
  
  // External API Keys
  OPENAI_API_KEY: string;
  ASSEMBLYAI_API_KEY: string;
  REMOTION_API_KEY?: string;
  
  // KV Storage Bindings
  RATE_LIMIT_KV: KVNamespace;
  CACHE_KV: KVNamespace;
  
  // D1 Database (optional for caching)
  CACHE_DB?: D1Database;
  
  // Environment Configuration
  ENVIRONMENT: 'development' | 'staging' | 'production';
  API_VERSION: string;
  CORS_ORIGINS: string;
  
  // Rate Limiting Configuration
  DEFAULT_RATE_LIMIT_WINDOW: string; // in seconds
  DEFAULT_RATE_LIMIT_MAX: string; // max requests per window
  
  // Security Configuration
  BCRYPT_ROUNDS: string;
  SESSION_TIMEOUT: string; // in seconds
  
  // Feature Flags
  ENABLE_AI_FEATURES: string; // 'true' | 'false'
  ENABLE_REMOTION: string; // 'true' | 'false'
  ENABLE_DETAILED_LOGGING: string; // 'true' | 'false'
  [key: string]: any; // Allow dynamic access for environment variables
}

// Rate limiting configuration per subscription plan
export interface RateLimitConfig {
  windowMs: number;
  max: number;
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
}

// User context from validated JWT
export interface UserContext {
  userId: string;
  organizationId: string | null;
  subscriptionPlan: 'free' | 'pro' | 'enterprise';
  email: string;
  role: string;
  iat: number;
  exp: number;
  [key: string]: any; // Allow any additional properties for JWT compatibility
}

// Standardized API response format
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
  meta?: {
    requestId: string;
    timestamp: string;
    rateLimitRemaining?: number;
    rateLimitReset?: number;
  };
}

// Hono context variables for the new version
export interface Variables {
  user?: UserContext;
  requestId: string;
  startTime: number;
}

// Legacy type for backward compatibility
export interface HonoContext extends Variables {}

// Declare global context variables for better type inference
declare module 'hono' {
  interface ContextVariableMap {
    user?: UserContext;
    requestId: string;
    startTime: number;
  }
}
