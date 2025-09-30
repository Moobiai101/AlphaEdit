# AI Video Editor Database Schema

This directory contains the complete database schema for the AI Video Editor platform, designed for production-grade performance, security, and scalability.

## Architecture Overview

The system uses a **microservices architecture** with two separate databases:

1. **Authentication Service** - Independent auth system that can serve multiple applications
2. **Video Editor Service** - Core video editing functionality with comprehensive metadata

## Quick Setup

### 1. Authentication Service (Required First)

```bash
# 1. Create new Supabase project for Authentication
# 2. Run the auth schema
psql -h your-auth-db-host -U postgres -d postgres -f migrations/001_auth_service_schema.sql

# 3. Populate with initial data
psql -h your-auth-db-host -U postgres -d postgres -f migrations/002_auth_service_seed_data.sql
```

### 2. Video Editor Service

```bash
# 1. Create new Supabase project for Video Editor (or use same project with different schema)
# 2. Run the editor schema
psql -h your-editor-db-host -U postgres -d postgres -f migrations/003_video_editor_schema.sql

# 3. Populate with templates and presets
psql -h your-editor-db-host -U postgres -d postgres -f migrations/004_video_editor_seed_data.sql
```

## Migration Files

| File | Description | Purpose |
|------|-------------|---------|
| `001_auth_service_schema.sql` | Authentication service database | Users, orgs, subscriptions, rate limiting |
| `002_auth_service_seed_data.sql` | Auth service initial data | Subscription plans, rate limits, functions |
| `003_video_editor_schema.sql` | Video editor core database | Projects, timeline, media, AI features |
| `004_video_editor_seed_data.sql` | Editor templates and presets | Project templates, effects, text styles |

## Key Features

### 🔐 Authentication Service

- **Independent microservice** - Can serve multiple applications
- **Enterprise-grade security** - JWT rotation, session management, MFA ready
- **Flexible subscription system** - JSON-based limits, easily expandable
- **Advanced rate limiting** - Per-service, per-endpoint controls
- **Stripe integration** - Complete billing and subscription management
- **Audit logging** - Enterprise security compliance

### 🎬 Video Editor Database

- **Frame-accurate editing** - Millisecond precision for all timing
- **Complete state management** - Every edit, keyframe, effect stored
- **Professional timeline** - Multi-track, transitions, keyframes
- **AI integration ready** - Transcription, motion graphics, analysis
- **Local-first storage** - Works with IndexedDB/Internal Storage
- **Auto-save system** - Never lose work, version control
- **Collaboration ready** - Real-time editing, permissions

## Database Design Principles

### Performance Optimized
- **Strategic indexing** - Optimized for common query patterns
- **Efficient JSON storage** - Flexible schema with fast lookups
- **Bulk operations** - Designed for timeline operations
- **Connection pooling** - Ready for high concurrency

### Security First
- **Row Level Security** - Data isolation by default
- **Audit trails** - Complete action logging
- **Input validation** - Database-level constraints
- **Secure by design** - No data leakage possible

### Scalability Built-in
- **Horizontal scaling** - Microservices architecture
- **Efficient queries** - Minimized N+1 problems
- **Caching friendly** - Structured for Redis integration
- **Resource isolation** - Services don't interfere

## Schema Highlights

### Authentication Service Tables

```sql
-- Core Tables
organizations           -- Companies using the service
user_profiles          -- Extended user data
user_sessions          -- JWT session management with rotation
organization_memberships -- User roles in organizations
subscription_plans      -- Flexible subscription tiers
user_subscriptions     -- Active subscriptions with usage tracking
api_usage_logs         -- Rate limiting and analytics
service_integrations   -- Multi-service support
```

### Video Editor Tables

```sql
-- Core Editing
projects               -- Main project container
project_versions       -- Complete version control
media_assets          -- Local files with metadata
timeline_tracks       -- Multi-track timeline
timeline_clips        -- Individual clips with transforms
keyframes             -- Animation system

-- Advanced Features
clip_effects          -- Effects and filters
transitions           -- Clip transitions
text_elements         -- Typography system
ai_generations        -- AI content and analysis
export_jobs          -- Rendering system
project_templates     -- Template system
```

## Local Storage Strategy

### Why Local Storage?

Instead of expensive cloud storage, we use a **local-first approach**:

- **Web**: IndexedDB for video files, metadata in database
- **Android**: Internal storage for files, SQLite cache + cloud sync
- **Cost Effective**: No massive S3 bills for user media
- **Performance**: Instant file access, no network delays
- **Offline Ready**: Works without internet connection

### Data Sync Strategy

```
Local Files (IndexedDB/Internal) + Cloud Metadata (Supabase)
                    ↓
        Complete editing experience
                    ↓
     Only export/share requires upload
```

## Subscription Plans

The system includes three built-in plans with expandable JSON limits:

### Free Plan
- 5 video exports/month
- 10-minute max video length
- 10 AI generations/month
- 1GB storage
- Watermarked exports

### Pro Plan ($19.99/month)
- 100 video exports/month
- 60-minute max video length
- 500 AI generations/month
- 50GB storage
- No watermark
- Advanced effects
- Team collaboration (5 members)

### Enterprise Plan ($99.99/month)
- Unlimited exports
- Unlimited video length
- Unlimited AI generations
- 500GB storage
- White-label options
- SSO integration
- Audit logs
- Dedicated support

## Rate Limiting

Built-in rate limiting prevents abuse and ensures fair usage:

```sql
-- Example rate limits
'api_calls': 1000/hour (Pro), 100/hour (Free)
'ai_generations': 500/day (Pro), 10/day (Free)
'exports': 100/day (Pro), 5/day (Free)
'uploads': 100/hour (Pro), 10/hour (Free)
```

## AI Integration

The schema is designed for comprehensive AI features:

### Supported AI Services
- **Transcription**: AssemblyAI, Whisper
- **Motion Graphics**: Remotion + OpenAI
- **Music Generation**: Various AI music services
- **Voice Synthesis**: ElevenLabs, etc.
- **Video Analysis**: Scene detection, face detection

### AI Data Structure
```json
{
  "transcription": {
    "text": "Full transcript...",
    "words": [{"word": "Hello", "start": 0.0, "end": 0.5}],
    "confidence": 0.98
  },
  "scene_detection": [
    {"start": 0, "end": 5000, "type": "talking_head"}
  ],
  "face_detection": [...],
  "audio_analysis": {...}
}
```

## Deployment Notes

### Supabase Configuration

1. **Enable Row Level Security** - All tables have RLS enabled
2. **Set up Auth Triggers** - Auto-create user profiles
3. **Configure Realtime** - For collaboration features
4. **Set up Edge Functions** - For heavy processing

### Environment Variables

```bash
# Authentication Service
SUPABASE_AUTH_URL=your-auth-supabase-url
SUPABASE_AUTH_ANON_KEY=your-auth-anon-key
SUPABASE_AUTH_SERVICE_KEY=your-auth-service-key

# Video Editor Service  
SUPABASE_EDITOR_URL=your-editor-supabase-url
SUPABASE_EDITOR_ANON_KEY=your-editor-anon-key
SUPABASE_EDITOR_SERVICE_KEY=your-editor-service-key

# Stripe Integration
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

## Development Workflow

### Making Schema Changes

1. **Create migration file** - Follow naming convention
2. **Test locally** - Validate schema changes
3. **Update seed data** - If needed
4. **Deploy to staging** - Test with real data
5. **Deploy to production** - With rollback plan

### Testing

```bash
# Test schema creation
psql -f migrations/001_auth_service_schema.sql

# Test with sample data
psql -f migrations/002_auth_service_seed_data.sql

# Verify constraints and indexes
psql -c "\d+ projects" # Check table structure
```

## Performance Tips

### Query Optimization
- Use covering indexes for timeline queries
- Batch operations for keyframe updates
- Use JSON operators for metadata queries
- Implement pagination for large result sets

### Storage Optimization
- Regular cleanup of old autosaves
- Compress JSON data where possible
- Archive old projects
- Monitor storage usage per user

## Security Considerations

### Data Protection
- All sensitive data encrypted at rest
- JWT tokens have short expiration
- Rate limiting prevents abuse
- Audit logs track all changes

### Access Control
- Row Level Security enforced
- Multi-tenant data isolation
- Role-based permissions
- API key rotation

## Monitoring & Maintenance

### Key Metrics to Monitor
- Database connection pool usage
- Query performance (slow query log)
- Storage usage per user/organization
- API rate limit violations
- Export job success rates

### Maintenance Tasks
- Weekly cleanup of expired sessions
- Monthly cleanup of old autosaves
- Quarterly index maintenance
- Regular backup verification

---

## Getting Help

This schema is production-ready and has been designed based on industry best practices from:
- Adobe Premiere Pro data structures
- CapCut mobile architecture  
- Professional video editing workflows
- Enterprise authentication systems
- Modern SaaS billing patterns

For questions or issues, check the inline SQL comments or create an issue in the repository.