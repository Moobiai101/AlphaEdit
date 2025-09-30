-- Authentication Service Seed Data
-- Run this after the schema to populate initial data

-- Insert Default Subscription Plans
INSERT INTO subscription_plans (
    name, 
    display_name, 
    description, 
    price_monthly, 
    price_yearly, 
    limits, 
    features,
    is_popular,
    sort_order
) VALUES 
(
    'free',
    'Free',
    'Perfect for getting started with basic video editing',
    0,
    0,
    '{
        "video_exports_per_month": 5,
        "max_video_length_minutes": 10,
        "max_video_resolution": "1080p",
        "ai_generations_per_month": 10,
        "storage_gb": 1,
        "collaborators": 0,
        "projects": 3,
        "premium_templates": false,
        "priority_support": false,
        "custom_branding": false,
        "api_calls_per_month": 100,
        "export_formats": ["mp4"],
        "watermark": true,
        "advanced_effects": false,
        "motion_graphics": false
    }',
    '["basic_editing", "standard_templates", "watermarked_exports"]',
    false,
    1
),
(
    'pro',
    'Pro',
    'For professional creators and small teams',
    1999, -- $19.99
    19990, -- $199.90 (17% discount)
    '{
        "video_exports_per_month": 100,
        "max_video_length_minutes": 60,
        "max_video_resolution": "4k",
        "ai_generations_per_month": 500,
        "storage_gb": 50,
        "collaborators": 5,
        "projects": 50,
        "premium_templates": true,
        "priority_support": true,
        "custom_branding": true,
        "api_calls_per_month": 10000,
        "export_formats": ["mp4", "mov", "webm", "gif"],
        "watermark": false,
        "advanced_effects": true,
        "motion_graphics": true,
        "stock_media_access": true,
        "team_collaboration": true
    }',
    '["basic_editing", "advanced_effects", "ai_features", "hd_exports", "4k_exports", "collaboration", "premium_templates", "stock_media"]',
    true,
    2
),
(
    'enterprise',
    'Enterprise',
    'For large teams and organizations with advanced needs',
    9999, -- $99.99
    99990, -- $999.90 (17% discount)
    '{
        "video_exports_per_month": -1,
        "max_video_length_minutes": -1,
        "max_video_resolution": "8k",
        "ai_generations_per_month": -1,
        "storage_gb": 500,
        "collaborators": -1,
        "projects": -1,
        "premium_templates": true,
        "priority_support": true,
        "custom_branding": true,
        "api_calls_per_month": -1,
        "export_formats": ["mp4", "mov", "webm", "gif", "avi", "mkv"],
        "watermark": false,
        "advanced_effects": true,
        "motion_graphics": true,
        "stock_media_access": true,
        "team_collaboration": true,
        "sso": true,
        "audit_logs": true,
        "dedicated_support": true,
        "custom_integrations": true,
        "white_label": true,
        "advanced_analytics": true
    }',
    '["basic_editing", "advanced_effects", "ai_features", "hd_exports", "4k_exports", "8k_exports", "collaboration", "analytics", "api_access", "white_label", "sso", "audit_logs", "dedicated_support"]',
    false,
    3
);

-- Insert Example Organizations (for testing)
INSERT INTO organizations (name, slug, domain, settings) VALUES 
(
    'Acme Corporation',
    'acme-corp',
    'acme.com',
    '{
        "branding": {
            "primary_color": "#FF6B6B",
            "logo_url": "https://example.com/acme-logo.png"
        },
        "features": {
            "sso_enabled": false,
            "audit_logs": true
        }
    }'
),
(
    'Creative Studios',
    'creative-studios',
    'creativestudios.io',
    '{
        "branding": {
            "primary_color": "#4ECDC4",
            "logo_url": "https://example.com/creative-logo.png"
        },
        "features": {
            "sso_enabled": true,
            "audit_logs": true
        }
    }'
);

-- Create default rate limit configurations
-- These can be referenced when checking rate limits
CREATE TABLE rate_limit_configs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    plan_name VARCHAR(100) REFERENCES subscription_plans(name),
    service_name VARCHAR(100) NOT NULL,
    limit_key VARCHAR(100) NOT NULL, -- 'api_calls', 'ai_generations', 'exports'
    max_requests INTEGER NOT NULL,
    window_seconds INTEGER NOT NULL, -- Time window in seconds
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(plan_name, service_name, limit_key)
);

-- Insert rate limit configurations
INSERT INTO rate_limit_configs (plan_name, service_name, limit_key, max_requests, window_seconds, description) VALUES
-- Free Plan Limits
('free', 'video_editor', 'api_calls', 100, 3600, 'API calls per hour'),
('free', 'video_editor', 'exports', 5, 86400, 'Video exports per day'),
('free', 'ai_service', 'generations', 10, 86400, 'AI generations per day'),
('free', 'video_editor', 'uploads', 10, 3600, 'File uploads per hour'),

-- Pro Plan Limits  
('pro', 'video_editor', 'api_calls', 1000, 3600, 'API calls per hour'),
('pro', 'video_editor', 'exports', 100, 86400, 'Video exports per day'),
('pro', 'ai_service', 'generations', 500, 86400, 'AI generations per day'),
('pro', 'video_editor', 'uploads', 100, 3600, 'File uploads per hour'),

-- Enterprise Plan Limits (very high/unlimited)
('enterprise', 'video_editor', 'api_calls', 10000, 3600, 'API calls per hour'),
('enterprise', 'video_editor', 'exports', 1000, 86400, 'Video exports per day'),
('enterprise', 'ai_service', 'generations', 5000, 86400, 'AI generations per day'),
('enterprise', 'video_editor', 'uploads', 1000, 3600, 'File uploads per hour');

-- Create function to check rate limits
CREATE OR REPLACE FUNCTION check_rate_limit(
    p_user_id UUID,
    p_organization_id UUID,
    p_service_name VARCHAR(100),
    p_limit_key VARCHAR(100),
    p_increment INTEGER DEFAULT 1
)
RETURNS JSON
LANGUAGE plpgsql
AS $$
DECLARE
    v_plan_name VARCHAR(100);
    v_max_requests INTEGER;
    v_window_seconds INTEGER;
    v_current_count INTEGER;
    v_window_start TIMESTAMPTZ;
    v_expires_at TIMESTAMPTZ;
    v_bucket_record RECORD;
    v_result JSON;
BEGIN
    -- Get user's plan
    SELECT sp.name INTO v_plan_name
    FROM user_subscriptions us
    JOIN subscription_plans sp ON us.plan_id = sp.id
    WHERE us.user_id = p_user_id AND us.organization_id = p_organization_id
    AND us.status = 'active';
    
    -- Default to free plan if no subscription
    IF v_plan_name IS NULL THEN
        v_plan_name := 'free';
    END IF;
    
    -- Get rate limit config
    SELECT max_requests, window_seconds INTO v_max_requests, v_window_seconds
    FROM rate_limit_configs
    WHERE plan_name = v_plan_name 
    AND service_name = p_service_name 
    AND limit_key = p_limit_key;
    
    -- If no config found, allow unlimited
    IF v_max_requests IS NULL THEN
        RETURN json_build_object(
            'allowed', true,
            'limit', -1,
            'remaining', -1,
            'reset_at', null
        );
    END IF;
    
    -- Calculate window start and expiry
    v_window_start := NOW() - INTERVAL '1 second' * v_window_seconds;
    v_expires_at := NOW() + INTERVAL '1 second' * v_window_seconds;
    
    -- Get or create bucket
    SELECT * INTO v_bucket_record
    FROM rate_limit_buckets
    WHERE user_id = p_user_id 
    AND organization_id = p_organization_id
    AND bucket_key = p_limit_key
    AND service_name = p_service_name
    AND expires_at > NOW();
    
    IF v_bucket_record IS NULL THEN
        -- Create new bucket
        INSERT INTO rate_limit_buckets (
            user_id, organization_id, bucket_key, service_name,
            current_count, max_count, window_start, window_duration_seconds, expires_at
        ) VALUES (
            p_user_id, p_organization_id, p_limit_key, p_service_name,
            p_increment, v_max_requests, NOW(), v_window_seconds, v_expires_at
        );
        v_current_count := p_increment;
    ELSE
        -- Update existing bucket
        IF v_bucket_record.window_start < v_window_start THEN
            -- Reset window
            UPDATE rate_limit_buckets
            SET current_count = p_increment,
                window_start = NOW(),
                expires_at = v_expires_at,
                updated_at = NOW()
            WHERE id = v_bucket_record.id;
            v_current_count := p_increment;
        ELSE
            -- Increment count
            UPDATE rate_limit_buckets
            SET current_count = current_count + p_increment,
                updated_at = NOW()
            WHERE id = v_bucket_record.id;
            v_current_count := v_bucket_record.current_count + p_increment;
        END IF;
    END IF;
    
    -- Return result
    RETURN json_build_object(
        'allowed', v_current_count <= v_max_requests,
        'limit', v_max_requests,
        'remaining', GREATEST(0, v_max_requests - v_current_count),
        'reset_at', v_expires_at
    );
END;
$$;

-- Create function to get user plan limits
CREATE OR REPLACE FUNCTION get_user_plan_limits(
    p_user_id UUID,
    p_organization_id UUID
)
RETURNS JSON
LANGUAGE plpgsql
AS $$
DECLARE
    v_plan_record RECORD;
    v_subscription_record RECORD;
BEGIN
    -- Get user's subscription and plan
    SELECT us.*, sp.name, sp.limits, sp.features
    INTO v_subscription_record
    FROM user_subscriptions us
    JOIN subscription_plans sp ON us.plan_id = sp.id
    WHERE us.user_id = p_user_id 
    AND us.organization_id = p_organization_id
    AND us.status = 'active';
    
    -- If no subscription, return free plan limits
    IF v_subscription_record IS NULL THEN
        SELECT limits, features, name
        INTO v_plan_record
        FROM subscription_plans
        WHERE name = 'free';
        
        RETURN json_build_object(
            'plan', 'free',
            'status', 'free',
            'limits', v_plan_record.limits,
            'features', v_plan_record.features,
            'current_usage', '{}'::json
        );
    END IF;
    
    RETURN json_build_object(
        'plan', v_subscription_record.name,
        'status', v_subscription_record.status,
        'limits', v_subscription_record.limits,
        'features', v_subscription_record.features,
        'current_usage', v_subscription_record.current_usage,
        'current_period_end', v_subscription_record.current_period_end
    );
END;
$$;

-- Function to increment usage
CREATE OR REPLACE FUNCTION increment_usage(
    p_user_id UUID,
    p_organization_id UUID,
    p_usage_type VARCHAR(100),
    p_amount INTEGER DEFAULT 1
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_current_usage JSONB;
    v_new_usage JSONB;
BEGIN
    -- Get current usage
    SELECT current_usage INTO v_current_usage
    FROM user_subscriptions
    WHERE user_id = p_user_id 
    AND organization_id = p_organization_id
    AND status = 'active';
    
    -- If no subscription, don't track usage
    IF v_current_usage IS NULL THEN
        RETURN TRUE;
    END IF;
    
    -- Increment usage
    v_new_usage := v_current_usage || jsonb_build_object(
        p_usage_type, 
        COALESCE((v_current_usage->>p_usage_type)::integer, 0) + p_amount
    );
    
    -- Update subscription
    UPDATE user_subscriptions
    SET current_usage = v_new_usage,
        updated_at = NOW()
    WHERE user_id = p_user_id 
    AND organization_id = p_organization_id
    AND status = 'active';
    
    RETURN TRUE;
END;
$$;

-- Create indexes for the new tables
CREATE INDEX idx_rate_limit_configs_plan_service ON rate_limit_configs(plan_name, service_name);
CREATE INDEX idx_rate_limit_buckets_expires ON rate_limit_buckets(expires_at);

-- Add comments
COMMENT ON TABLE rate_limit_configs IS 'Rate limiting configurations per plan and service';
COMMENT ON FUNCTION check_rate_limit IS 'Check if user can make request within rate limits';
COMMENT ON FUNCTION get_user_plan_limits IS 'Get user subscription plan limits and current usage';
COMMENT ON FUNCTION increment_usage IS 'Increment usage counter for subscription tracking';

-- Create cleanup job for expired rate limit buckets
-- This should be run periodically (e.g., via cron or scheduled function)
CREATE OR REPLACE FUNCTION cleanup_expired_rate_limit_buckets()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_deleted_count INTEGER;
BEGIN
    DELETE FROM rate_limit_buckets WHERE expires_at < NOW() - INTERVAL '1 hour';
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
    RETURN v_deleted_count;
END;
$$;