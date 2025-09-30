# AlphaEdit API - Cloudflare Workers

Production-grade serverless API for the AlphaEdit AI-powered video editor platform.

## 🚀 Quick Start

### Prerequisites
- Node.js 18+ 
- npm or yarn
- Cloudflare account with Workers access
- Supabase project (for database)

### Development Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp env.example .env.local
   # Edit .env.local with your actual values
   ```

3. **Start development server**
   ```bash
   npm run dev
   ```

4. **Test the API**
   ```bash
   curl http://localhost:8787/v1/health
   ```

## 📚 API Documentation

### Base URL
- **Development**: `http://localhost:8787`
- **Staging**: `https://api-staging.alphaEdit.app`
- **Production**: `https://api.alphaEdit.app`

### Authentication
All protected endpoints require a JWT token in the Authorization header:
```
Authorization: Bearer <jwt-token>
```

### Core Endpoints

#### Health & Status
- `GET /v1/health` - Basic health check
- `GET /v1/health/detailed` - Detailed health with dependency checks
- `GET /v1/health/ready` - Readiness probe
- `GET /v1/health/live` - Liveness probe

#### Authentication
- `POST /v1/auth/register` - User registration
- `POST /v1/auth/login` - User login
- `POST /v1/auth/logout` - User logout (requires auth)
- `GET /v1/auth/me` - Get current user profile (requires auth)

#### Projects
- `GET /v1/projects` - List user projects (requires auth)
- `POST /v1/projects` - Create new project (requires auth)
- `GET /v1/projects/:id` - Get project details (requires auth)
- `PUT /v1/projects/:id` - Update project (requires auth)
- `DELETE /v1/projects/:id` - Delete project (requires auth)

### Rate Limiting

Rate limits are enforced based on subscription plans:

| Plan       | General API | AI Requests | Uploads | Exports |
|------------|-------------|-------------|---------|---------|
| Free       | 30/min      | 5/min       | 10/min  | 3/min   |
| Pro        | 120/min     | 30/min      | 50/min  | 15/min  |
| Enterprise | 300/min     | 100/min     | 200/min | 50/min  |

Rate limit headers are included in responses:
- `X-RateLimit-Limit` - Maximum requests allowed
- `X-RateLimit-Remaining` - Requests remaining in current window
- `X-RateLimit-Reset` - Time when limit resets (Unix timestamp)

### Error Handling

All API responses follow a consistent format:

**Success Response:**
```json
{
  "success": true,
  "data": { /* response data */ },
  "meta": {
    "requestId": "abc123",
    "timestamp": "2024-01-15T10:30:00Z"
  }
}
```

**Error Response:**
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human readable error message",
    "details": { /* additional error context */ }
  },
  "meta": {
    "requestId": "abc123",
    "timestamp": "2024-01-15T10:30:00Z"
  }
}
```

## 🏗️ Architecture

### Technology Stack
- **Runtime**: Cloudflare Workers (V8 isolates)
- **Framework**: Hono.js with TypeScript
- **Authentication**: JWT with Supabase integration
- **Rate Limiting**: KV storage with sliding window
- **Database**: Supabase (PostgreSQL)
- **Storage**: Cloudflare KV for caching and rate limits

### Middleware Stack
1. **Request ID** - Generates unique request identifiers
2. **Timing** - Measures request processing time
3. **CORS** - Handles cross-origin requests
4. **Rate Limiting** - Enforces subscription-based limits
5. **Authentication** - Validates JWT tokens and sessions

### Security Features
- JWT token validation with signature verification
- Session validation against database
- Subscription plan-based rate limiting
- CORS protection with environment-specific origins
- Request/response sanitization
- Comprehensive error handling without data leakage

## 🚀 Deployment

### Environment Setup

1. **Create KV namespaces**
   ```bash
   # Production
   wrangler kv:namespace create "RATE_LIMIT_KV"
   wrangler kv:namespace create "CACHE_KV"
   
   # Preview (staging)
   wrangler kv:namespace create "RATE_LIMIT_KV" --preview
   wrangler kv:namespace create "CACHE_KV" --preview
   ```

2. **Update wrangler.toml with KV IDs**
   Replace the placeholder IDs in `wrangler.toml` with actual namespace IDs.

3. **Configure secrets**
   ```bash
   # Set production secrets
   wrangler secret put SUPABASE_URL
   wrangler secret put SUPABASE_ANON_KEY
   wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   wrangler secret put JWT_SECRET
   wrangler secret put OPENAI_API_KEY
   wrangler secret put ASSEMBLYAI_API_KEY
   ```

### Deployment Commands

```bash
# Deploy to staging
npm run deploy:staging

# Deploy to production
npm run deploy:production

# Deploy to development
npm run deploy
```

### Custom Domains

1. **Add custom domain in Cloudflare Dashboard**
   - Go to Workers > your-worker > Settings > Triggers
   - Add custom domain: `api.alphaEdit.app`

2. **Update wrangler.toml routes**
   ```toml
   routes = [
     { pattern = "api.alphaEdit.app/*", zone_name = "alphaEdit.app" }
   ]
   ```

## 🔧 Development

### Project Structure
```
src/
├── index.ts              # Main application entry point
├── types/
│   └── env.ts           # Environment and type definitions
├── middleware/
│   ├── auth.ts          # Authentication middleware
│   ├── rate-limiter.ts  # Rate limiting middleware
│   └── cors.ts          # CORS middleware
├── routes/
│   ├── health.ts        # Health check endpoints
│   ├── auth.ts          # Authentication endpoints
│   └── projects.ts      # Project management endpoints
└── utils/
    └── request-id.ts    # Request tracking utilities
```

### Scripts
- `npm run dev` - Start development server
- `npm run deploy` - Deploy to development
- `npm run deploy:staging` - Deploy to staging
- `npm run deploy:production` - Deploy to production
- `npm run test` - Run tests
- `npm run type-check` - Type checking
- `npm run lint` - Lint code

### Environment Variables
See `env.example` for complete list of required environment variables.

## 📊 Monitoring

### Health Checks
- **Basic**: `GET /v1/health` - Simple status check
- **Detailed**: `GET /v1/health/detailed` - Includes dependency checks
- **Readiness**: `GET /v1/health/ready` - K8s readiness probe
- **Liveness**: `GET /v1/health/live` - K8s liveness probe

### Logging
- Structured JSON logging with request IDs
- Performance monitoring for slow requests (>1s)
- Detailed logging in development mode
- Error tracking with context

### Metrics
- Request processing time in response headers
- Rate limit status in response headers
- Dependency health status in detailed health check

## 🔐 Security

### Authentication Flow
1. User registers/logs in with email/password
2. Server validates credentials against Supabase
3. JWT token generated with user context
4. Client includes token in Authorization header
5. Middleware validates JWT and checks active session

### Rate Limiting Strategy
- Subscription plan-based limits
- Per-endpoint specific limits for expensive operations
- IP-based limits for unauthenticated requests
- Burst protection with token bucket algorithm
- Fail-open design for service availability

### Data Protection
- No sensitive data in logs (production)
- JWT tokens with expiration
- Session validation on each request
- CORS protection
- Input validation with Zod schemas

## 🤝 Contributing

1. Follow TypeScript strict mode
2. Add comprehensive error handling
3. Include request ID in all responses
4. Add appropriate rate limiting for new endpoints
5. Maintain API response consistency
6. Add tests for new functionality
7. Update this documentation for new features

## 📝 License

MIT License - see LICENSE file for details
