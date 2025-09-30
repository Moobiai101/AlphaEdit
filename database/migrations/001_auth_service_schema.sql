-- Authentication Service Database Schema
-- Run this in Supabase for the Authentication Service

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";

-- Enable Row Level Security by default
ALTER DATABASE postgres SET row_security = on;

-- Organizations/Companies
CREATE TABLE organizations (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    domain VARCHAR(255),
    settings JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Users (extends Supabase auth.users)
CREATE TABLE public.user_profiles (
    id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    email_verified BOOLEAN DEFAULT FALSE,
    full_name VARCHAR(255),
    avatar_url TEXT,
    timezone VARCHAR(50) DEFAULT 'UTC',
    locale VARCHAR(10) DEFAULT 'en',
    last_sign_in_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- User Sessions (JWT management with refresh token rotation)
CREATE TABLE user_sessions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    session_token VARCHAR(512) UNIQUE NOT NULL,
    refresh_token VARCHAR(512) UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    refresh_expires_at TIMESTAMPTZ NOT NULL,
    device_info JSONB DEFAULT '{}',
    ip_address INET,
    user_agent TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Organization Memberships
CREATE TABLE organization_memberships (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    role VARCHAR(50) NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    permissions JSONB DEFAULT '{}',
    joined_at TIMESTAMPTZ DEFAULT NOW(),
    invited_by UUID REFERENCES auth.users(id),
    UNIQUE(user_id, organization_id)
);

-- Subscription Plans (Highly Expandable)
CREATE TABLE subscription_plans (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(255) NOT NULL,
    description TEXT,
    price_monthly INTEGER, -- in cents (e.g., 1999 = $19.99)
    price_yearly INTEGER, -- in cents
    
    -- Expandable limits structure
    limits JSONB NOT NULL DEFAULT '{}', 
    /* Example limits structure:
    {
      "video_exports_per_month": 100,
      "max_video_length_minutes": 60,
      "ai_generations_per_month": 500,
      "storage_gb": 50,
      "collaborators": 5,
      "api_calls_per_month": 10000,
      "premium_templates": true,
      "priority_support": true,
      "custom_branding": true,
      "advanced_analytics": true
    }
    */
    
    -- Feature flags array
    features JSONB NOT NULL DEFAULT '[]',
    /* Example features:
    ["basic_editing", "advanced_effects", "ai_features", "hd_exports", "4k_exports", "collaboration", "analytics", "api_access"]
    */
    
    -- Stripe Integration
    stripe_price_id_monthly VARCHAR(255),
    stripe_price_id_yearly VARCHAR(255),
    stripe_product_id VARCHAR(255),
    
    -- Plan Management
    is_active BOOLEAN DEFAULT TRUE,
    is_popular BOOLEAN DEFAULT FALSE,
    sort_order INTEGER DEFAULT 0,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- User Subscriptions
CREATE TABLE user_subscriptions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES subscription_plans(id),
    
    -- Subscription Status
    status VARCHAR(50) NOT NULL CHECK (status IN ('active', 'canceled', 'past_due', 'trialing', 'incomplete', 'paused')),
    
    -- Billing Integration (Stripe)
    stripe_customer_id VARCHAR(255),
    stripe_subscription_id VARCHAR(255),
    stripe_price_id VARCHAR(255),
    
    -- Subscription Periods
    current_period_start TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    trial_start TIMESTAMPTZ,
    trial_end TIMESTAMPTZ,
    canceled_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    
    -- Usage Tracking (Current period usage against limits)
    current_usage JSONB DEFAULT '{}',
    /* Example current_usage:
    {
      "video_exports_used": 15,
      "ai_generations_used": 120,
      "storage_used_gb": 12.5,
      "api_calls_used": 2500,
      "last_reset_at": "2024-01-01T00:00:00Z"
    }
    */
    
    -- Billing Details
    billing_email VARCHAR(255),
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- One active subscription per organization
    UNIQUE(organization_id)
);

-- API Usage Logs (For rate limiting and analytics)
CREATE TABLE api_usage_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    
    -- Service & Endpoint Info
    service_name VARCHAR(100) NOT NULL, -- 'video_editor', 'ai_service', 'auth_service'
    endpoint VARCHAR(255) NOT NULL,
    method VARCHAR(10) NOT NULL, -- GET, POST, PUT, DELETE
    
    -- Usage Details
    usage_count INTEGER DEFAULT 1,
    usage_type VARCHAR(50) NOT NULL, -- 'api_call', 'ai_generation', 'export', 'upload'
    
    -- Request Details
    request_size BIGINT, -- Request size in bytes
    response_size BIGINT, -- Response size in bytes
    response_time_ms INTEGER, -- Response time in milliseconds
    status_code INTEGER, -- HTTP status code
    
    -- Additional Metadata
    metadata JSONB DEFAULT '{}',
    /* Example metadata:
    {
      "export_format": "mp4",
      "video_duration": 120,
      "ai_model": "gpt-4",
      "user_agent": "Mozilla/5.0...",
      "ip_address": "192.168.1.1"
    }
    */
    
    -- Timestamp with timezone
    timestamp TIMESTAMPTZ DEFAULT NOW()
);

-- Service Integrations (For multiple services using this auth)
CREATE TABLE service_integrations (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    
    -- Service Details
    service_name VARCHAR(100) NOT NULL, -- 'video_editor', 'image_editor', 'ai_service'
    service_user_id VARCHAR(255), -- User ID in the specific service
    service_version VARCHAR(20) DEFAULT 'v1',
    
    -- Integration Settings
    permissions JSONB DEFAULT '{}',
    settings JSONB DEFAULT '{}',
    
    -- Status
    is_active BOOLEAN DEFAULT TRUE,
    last_sync_at TIMESTAMPTZ,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    UNIQUE(user_id, service_name)
);

-- Rate Limiting Buckets (For advanced rate limiting)
CREATE TABLE rate_limit_buckets (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    
    -- Rate Limit Identity
    bucket_key VARCHAR(255) NOT NULL, -- 'api_calls', 'ai_generations', 'exports'
    service_name VARCHAR(100) NOT NULL,
    
    -- Bucket State
    current_count INTEGER DEFAULT 0,
    max_count INTEGER NOT NULL,
    window_start TIMESTAMPTZ DEFAULT NOW(),
    window_duration_seconds INTEGER NOT NULL, -- e.g., 3600 for 1 hour
    
    -- Auto-cleanup
    expires_at TIMESTAMPTZ,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    UNIQUE(user_id, organization_id, bucket_key, service_name)
);

-- Audit Logs (For enterprise security)
CREATE TABLE audit_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    
    -- Action Details
    action VARCHAR(100) NOT NULL, -- 'user.login', 'project.create', 'subscription.change'
    resource_type VARCHAR(50), -- 'user', 'project', 'subscription'
    resource_id VARCHAR(255), -- ID of affected resource
    
    -- Context
    ip_address INET,
    user_agent TEXT,
    session_id VARCHAR(255),
    
    -- Details
    details JSONB DEFAULT '{}',
    
    timestamp TIMESTAMPTZ DEFAULT NOW()
);

-- Performance Indexes
CREATE INDEX idx_user_profiles_email ON public.user_profiles(email);
CREATE INDEX idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX idx_user_sessions_token ON user_sessions(session_token);
CREATE INDEX idx_user_sessions_refresh ON user_sessions(refresh_token);
CREATE INDEX idx_user_sessions_expires ON user_sessions(expires_at);
CREATE INDEX idx_organization_memberships_user ON organization_memberships(user_id);
CREATE INDEX idx_organization_memberships_org ON organization_memberships(organization_id);
CREATE INDEX idx_user_subscriptions_user_id ON user_subscriptions(user_id);
CREATE INDEX idx_user_subscriptions_org_id ON user_subscriptions(organization_id);
CREATE INDEX idx_user_subscriptions_status ON user_subscriptions(status);
CREATE INDEX idx_api_usage_logs_user_org_time ON api_usage_logs(user_id, organization_id, timestamp);
CREATE INDEX idx_api_usage_logs_service_time ON api_usage_logs(service_name, timestamp);
CREATE INDEX idx_api_usage_logs_usage_type ON api_usage_logs(usage_type, timestamp);
CREATE INDEX idx_rate_limit_buckets_lookup ON rate_limit_buckets(user_id, organization_id, bucket_key, service_name);
CREATE INDEX idx_audit_logs_org_time ON audit_logs(organization_id, timestamp);

-- Row Level Security Policies (Basic setup)
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Basic RLS Policies (Users can only access their own data)
CREATE POLICY "Users can access their own profile" ON public.user_profiles
    FOR ALL USING (auth.uid() = id);

CREATE POLICY "Users can access their organizations" ON organizations
    FOR ALL USING (
        id IN (
            SELECT organization_id 
            FROM organization_memberships 
            WHERE user_id = auth.uid()
        )
    );

CREATE POLICY "Users can access their organization memberships" ON organization_memberships
    FOR ALL USING (user_id = auth.uid() OR organization_id IN (
        SELECT organization_id 
        FROM organization_memberships 
        WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    ));

CREATE POLICY "Users can access their subscriptions" ON user_subscriptions
    FOR ALL USING (user_id = auth.uid() OR organization_id IN (
        SELECT organization_id 
        FROM organization_memberships 
        WHERE user_id = auth.uid()
    ));

CREATE POLICY "Users can access their usage logs" ON api_usage_logs
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "Users can access their service integrations" ON service_integrations
    FOR ALL USING (user_id = auth.uid());

-- Functions for automatic triggers
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Triggers for updated_at
CREATE TRIGGER update_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_organizations_updated_at BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_subscription_plans_updated_at BEFORE UPDATE ON subscription_plans FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_user_subscriptions_updated_at BEFORE UPDATE ON user_subscriptions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_service_integrations_updated_at BEFORE UPDATE ON service_integrations FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Function to automatically create user profile
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    INSERT INTO public.user_profiles (id, email, full_name, avatar_url)
    VALUES (
        NEW.id,
        NEW.email,
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'avatar_url'
    );
    RETURN NEW;
END;
$$;

-- Trigger for new user creation
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Comment documentation
COMMENT ON TABLE organizations IS 'Organizations/companies that use the service';
COMMENT ON TABLE public.user_profiles IS 'Extended user profiles linked to Supabase auth.users';
COMMENT ON TABLE user_sessions IS 'JWT session management with refresh token rotation';
COMMENT ON TABLE organization_memberships IS 'User membership in organizations with roles';
COMMENT ON TABLE subscription_plans IS 'Flexible subscription plans with JSON limits and features';
COMMENT ON TABLE user_subscriptions IS 'Active user subscriptions with usage tracking';
COMMENT ON TABLE api_usage_logs IS 'API usage logs for rate limiting and analytics';
COMMENT ON TABLE service_integrations IS 'Integration settings for multiple services';
COMMENT ON TABLE rate_limit_buckets IS 'Advanced rate limiting buckets';
COMMENT ON TABLE audit_logs IS 'Security audit logs for enterprise features';