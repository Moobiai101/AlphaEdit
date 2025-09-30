-- Video Editor Service Database Schema
-- Run this in Supabase for the Video Editor Service

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";

-- Users (synced from auth service)
CREATE TABLE users (
    id UUID PRIMARY KEY, -- Same ID as auth service
    email VARCHAR(255) NOT NULL,
    display_name VARCHAR(255),
    avatar_url TEXT,
    
    -- Editor Preferences
    preferences JSONB DEFAULT '{}',
    /* Example preferences:
    {
      "theme": "dark",
      "auto_save_interval": 30,
      "default_resolution": "1920x1080",
      "default_fps": 30,
      "keyboard_shortcuts": {...},
      "timeline_zoom": 1.0,
      "snap_to_grid": true,
      "show_waveforms": true
    }
    */
    
    -- Statistics
    total_projects INTEGER DEFAULT 0,
    total_exports INTEGER DEFAULT 0,
    total_edit_time_minutes INTEGER DEFAULT 0,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Projects (Main container for all editing work)
CREATE TABLE projects (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    organization_id UUID, -- For team projects (links to auth service)
    
    -- Project Identity
    name VARCHAR(255) NOT NULL,
    description TEXT,
    thumbnail_url TEXT, -- Generated thumbnail
    
    -- Video Settings
    resolution_width INTEGER DEFAULT 1920,
    resolution_height INTEGER DEFAULT 1080,
    fps INTEGER DEFAULT 30,
    duration_ms INTEGER DEFAULT 0, -- Total project duration
    aspect_ratio VARCHAR(10) DEFAULT '16:9', -- '16:9', '9:16', '1:1', '4:3', 'custom'
    
    -- Project Configuration
    background_color VARCHAR(7) DEFAULT '#000000', -- Background color for transparent areas
    sample_rate INTEGER DEFAULT 44100, -- Audio sample rate
    audio_channels INTEGER DEFAULT 2, -- Stereo by default
    
    -- Project State (Complete timeline and settings)
    project_data JSONB NOT NULL DEFAULT '{}',
    /* Example project_data structure:
    {
      "timeline": {
        "zoom_level": 1.0,
        "playhead_position": 0,
        "selection": {"start": 0, "end": 0}
      },
      "canvas": {
        "background_type": "color", // "color", "image", "video"
        "background_value": "#000000"
      },
      "audio_settings": {
        "master_volume": 1.0,
        "audio_enabled": true
      },
      "export_settings": {
        "format": "mp4",
        "quality": "high",
        "bitrate": 8000
      }
    }
    */
    
    -- Version Control
    version INTEGER DEFAULT 1,
    parent_project_id UUID REFERENCES projects(id), -- For project templates/copies
    
    -- Template System
    is_template BOOLEAN DEFAULT FALSE,
    template_category VARCHAR(100), -- 'social_media', 'presentations', 'music_videos'
    template_tags JSONB DEFAULT '[]', -- ['tiktok', 'vertical', 'modern']
    
    -- Collaboration
    is_shared BOOLEAN DEFAULT FALSE,
    share_settings JSONB DEFAULT '{}',
    /* Example share_settings:
    {
      "public_link": "https://editor.com/share/abc123",
      "password_protected": false,
      "allow_comments": true,
      "allow_downloads": false,
      "expires_at": "2024-12-31T23:59:59Z"
    }
    */
    
    -- Project Status
    status VARCHAR(20) DEFAULT 'active', -- 'active', 'archived', 'deleted'
    
    -- Metadata
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    last_opened_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Constraints
    CONSTRAINT valid_resolution CHECK (resolution_width > 0 AND resolution_height > 0),
    CONSTRAINT valid_fps CHECK (fps > 0 AND fps <= 120),
    CONSTRAINT valid_duration CHECK (duration_ms >= 0)
);

-- Project Versions (Complete version control system)
CREATE TABLE project_versions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    
    -- Version Info
    version_number INTEGER NOT NULL,
    name VARCHAR(255),
    description TEXT,
    
    -- Complete Project State
    project_data JSONB NOT NULL,
    project_settings JSONB NOT NULL DEFAULT '{}',
    
    -- Version Metadata
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    file_size_bytes BIGINT, -- Estimated project size
    
    UNIQUE(project_id, version_number)
);

-- Media Assets (Local files with complete metadata)
CREATE TABLE media_assets (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    
    -- File Information
    filename VARCHAR(500) NOT NULL,
    original_filename VARCHAR(500) NOT NULL,
    file_type VARCHAR(50) NOT NULL, -- 'video', 'audio', 'image', 'font', 'subtitle', 'lut'
    mime_type VARCHAR(100),
    file_size BIGINT NOT NULL,
    file_hash VARCHAR(64), -- SHA-256 for deduplication
    
    -- Local Storage Paths (IndexedDB/Internal Storage)
    local_file_path TEXT NOT NULL, -- Primary file path
    thumbnail_path TEXT, -- Generated thumbnail
    proxy_path TEXT, -- Lower quality proxy for editing
    waveform_path TEXT, -- Audio waveform data
    
    -- Media Metadata
    duration_ms INTEGER, -- For video/audio
    width INTEGER, -- For video/images  
    height INTEGER, -- For video/images
    fps DECIMAL(10,3), -- For video
    sample_rate INTEGER, -- For audio
    channels INTEGER, -- For audio (1=mono, 2=stereo, etc.)
    bitrate INTEGER, -- Average bitrate
    codec VARCHAR(50), -- Video/audio codec
    color_profile VARCHAR(50), -- Color space information
    has_alpha BOOLEAN DEFAULT FALSE, -- Transparency support
    
    -- Advanced Video Metadata
    pixel_format VARCHAR(20), -- yuv420p, rgb24, etc.
    video_codec VARCHAR(50),
    audio_codec VARCHAR(50),
    container_format VARCHAR(20), -- mp4, mov, avi, etc.
    
    -- Processing Status
    processing_status VARCHAR(50) DEFAULT 'ready', -- 'uploading', 'processing', 'ready', 'error', 'analyzing'
    processing_progress INTEGER DEFAULT 100, -- 0-100
    processing_stages JSONB DEFAULT '{}', -- Track different processing stages
    error_message TEXT,
    
    -- AI Analysis Results
    ai_analysis JSONB DEFAULT '{}',
    /* Example ai_analysis:
    {
      "transcription": {
        "text": "Hello world...",
        "words": [{"word": "Hello", "start": 0.0, "end": 0.5, "confidence": 0.98}],
        "language": "en"
      },
      "scene_detection": [
        {"start": 0, "end": 5000, "type": "talking_head"},
        {"start": 5000, "end": 10000, "type": "b_roll"}
      ],
      "face_detection": [
        {"start": 0, "end": 3000, "faces": [{"x": 100, "y": 100, "width": 200, "height": 200}]}
      ],
      "audio_analysis": {
        "silence_periods": [{"start": 1000, "end": 1500}],
        "loudness": -23.0,
        "peaks": [500, 2000, 4500]
      }
    }
    */
    
    -- Usage Tracking
    usage_count INTEGER DEFAULT 0,
    last_used_at TIMESTAMPTZ,
    is_favorite BOOLEAN DEFAULT FALSE,
    
    -- Tags and Organization
    tags JSONB DEFAULT '[]', -- User-defined tags
    folder_path VARCHAR(500), -- Virtual folder organization
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Timeline Tracks (Layered editing structure)
CREATE TABLE timeline_tracks (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    
    -- Track Identity
    track_name VARCHAR(255) NOT NULL DEFAULT 'Track',
    track_type VARCHAR(20) NOT NULL CHECK (track_type IN ('video', 'audio', 'text', 'overlay', 'effect', 'adjustment')),
    track_order INTEGER NOT NULL, -- Layer order (higher = on top)
    
    -- Track State
    is_visible BOOLEAN DEFAULT TRUE,
    is_locked BOOLEAN DEFAULT FALSE,
    is_muted BOOLEAN DEFAULT FALSE, -- For audio tracks
    is_solo BOOLEAN DEFAULT FALSE, -- Solo audio track
    
    -- Visual Properties
    height INTEGER DEFAULT 80, -- Track height in timeline (pixels)
    color VARCHAR(7) DEFAULT '#4A90E2', -- Track color
    
    -- Audio Properties (for audio/video tracks)
    volume DECIMAL(5,2) DEFAULT 1.0, -- 0.0 to 2.0+
    pan DECIMAL(5,2) DEFAULT 0.0, -- -1.0 (left) to 1.0 (right)
    
    -- Advanced Audio
    audio_effects JSONB DEFAULT '[]', -- Track-level audio effects
    send_levels JSONB DEFAULT '{}', -- Send to other tracks/buses
    
    -- Track Settings
    settings JSONB DEFAULT '{}',
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Timeline Clips (Individual media pieces on timeline)
CREATE TABLE timeline_clips (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    track_id UUID REFERENCES timeline_tracks(id) ON DELETE CASCADE,
    media_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
    
    -- Timeline Position (in milliseconds)
    start_time_ms INTEGER NOT NULL, -- Position on timeline
    end_time_ms INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    
    -- Source Media Trimming
    source_start_ms INTEGER DEFAULT 0, -- Trim start of source media
    source_end_ms INTEGER, -- Trim end of source media (null = use full duration)
    
    -- Transform Properties (for video/images)
    position_x DECIMAL(10,3) DEFAULT 0.0, -- Position in frame
    position_y DECIMAL(10,3) DEFAULT 0.0,
    scale_x DECIMAL(10,3) DEFAULT 1.0, -- Scale factor
    scale_y DECIMAL(10,3) DEFAULT 1.0,
    rotation DECIMAL(10,3) DEFAULT 0.0, -- Rotation in degrees
    anchor_x DECIMAL(5,3) DEFAULT 0.5, -- Anchor point (0-1)
    anchor_y DECIMAL(5,3) DEFAULT 0.5,
    
    -- Visual Properties
    opacity DECIMAL(5,3) DEFAULT 1.0, -- 0.0 to 1.0
    blend_mode VARCHAR(20) DEFAULT 'normal', -- 'normal', 'multiply', 'screen', etc.
    
    -- Cropping
    crop_left DECIMAL(5,3) DEFAULT 0.0, -- 0-1
    crop_right DECIMAL(5,3) DEFAULT 0.0,
    crop_top DECIMAL(5,3) DEFAULT 0.0,
    crop_bottom DECIMAL(5,3) DEFAULT 0.0,
    
    -- Audio Properties
    volume DECIMAL(5,2) DEFAULT 1.0,
    fade_in_ms INTEGER DEFAULT 0,
    fade_out_ms INTEGER DEFAULT 0,
    audio_offset_ms INTEGER DEFAULT 0, -- Audio sync offset
    
    -- Speed & Time Manipulation
    speed DECIMAL(10,3) DEFAULT 1.0, -- Playback speed multiplier
    is_reversed BOOLEAN DEFAULT FALSE,
    time_remapping JSONB, -- For complex speed changes over time
    
    -- Clip State
    is_enabled BOOLEAN DEFAULT TRUE,
    is_locked BOOLEAN DEFAULT FALSE,
    
    -- Clip Metadata
    clip_name VARCHAR(255), -- Custom clip name
    color VARCHAR(7), -- Clip color in timeline
    notes TEXT, -- User notes
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Constraints
    CONSTRAINT valid_timeline_position CHECK (start_time_ms >= 0 AND end_time_ms > start_time_ms),
    CONSTRAINT valid_duration CHECK (duration_ms > 0),
    CONSTRAINT valid_opacity CHECK (opacity >= 0.0 AND opacity <= 1.0),
    CONSTRAINT valid_scale CHECK (scale_x > 0 AND scale_y > 0),
    CONSTRAINT valid_crop CHECK (
        crop_left >= 0 AND crop_left <= 1 AND
        crop_right >= 0 AND crop_right <= 1 AND
        crop_top >= 0 AND crop_top <= 1 AND
        crop_bottom >= 0 AND crop_bottom <= 1
    )
);

-- Keyframes (For property animation)
CREATE TABLE keyframes (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    clip_id UUID REFERENCES timeline_clips(id) ON DELETE CASCADE,
    
    -- Keyframe Properties
    property VARCHAR(50) NOT NULL, -- 'position_x', 'opacity', 'scale_x', 'volume', etc.
    time_ms INTEGER NOT NULL, -- Time relative to clip start
    value DECIMAL(15,6) NOT NULL, -- Keyframe value
    
    -- Interpolation
    easing_type VARCHAR(20) DEFAULT 'linear', -- 'linear', 'ease_in', 'ease_out', 'ease_in_out', 'bezier'
    easing_params JSONB, -- For custom bezier curves: {"x1": 0.1, "y1": 0.2, "x2": 0.8, "y2": 0.9}
    
    -- Advanced Keyframe Options
    hold_interpolation BOOLEAN DEFAULT FALSE, -- Hold value until next keyframe
    keyframe_type VARCHAR(20) DEFAULT 'smooth', -- 'smooth', 'linear', 'hold', 'auto'
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    
    UNIQUE(clip_id, property, time_ms)
);

-- Effects & Filters
CREATE TABLE clip_effects (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    clip_id UUID REFERENCES timeline_clips(id) ON DELETE CASCADE,
    
    -- Effect Identity
    effect_type VARCHAR(50) NOT NULL, -- 'blur', 'color_correction', 'crop', 'noise_reduction'
    effect_name VARCHAR(255) NOT NULL,
    effect_category VARCHAR(50), -- 'video', 'audio', 'color', 'distortion', 'utility'
    effect_version VARCHAR(20) DEFAULT 'v1.0',
    
    -- Effect Parameters (All effect settings stored as JSON)
    parameters JSONB NOT NULL DEFAULT '{}',
    /* Example parameters for color correction:
    {
      "brightness": 0.0,
      "contrast": 1.0,
      "saturation": 1.0,
      "hue": 0.0,
      "gamma": 1.0,
      "shadows": 0.0,
      "highlights": 0.0,
      "whites": 0.0,
      "blacks": 0.0
    }
    */
    
    -- Effect State
    is_enabled BOOLEAN DEFAULT TRUE,
    effect_order INTEGER DEFAULT 0, -- Order of effects on clip (0 = first)
    
    -- Effect Keyframes (for animated parameters)
    animated_parameters JSONB DEFAULT '{}',
    /* Example animated_parameters:
    {
      "brightness": [
        {"time": 0, "value": 0.0, "easing": "linear"},
        {"time": 1000, "value": 0.5, "easing": "ease_out"}
      ]
    }
    */
    
    -- Presets
    preset_name VARCHAR(100), -- Reference to saved preset
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Transitions (Between clips)
CREATE TABLE transitions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    from_clip_id UUID REFERENCES timeline_clips(id) ON DELETE CASCADE,
    to_clip_id UUID REFERENCES timeline_clips(id) ON DELETE CASCADE,
    track_id UUID REFERENCES timeline_tracks(id) ON DELETE CASCADE,
    
    -- Transition Properties
    transition_type VARCHAR(50) NOT NULL, -- 'fade', 'dissolve', 'slide', 'wipe', 'zoom'
    transition_name VARCHAR(255) NOT NULL,
    duration_ms INTEGER NOT NULL,
    
    -- Transition Position
    start_time_ms INTEGER NOT NULL, -- When transition starts on timeline
    
    -- Transition Parameters
    parameters JSONB DEFAULT '{}',
    /* Example parameters for slide transition:
    {
      "direction": "left_to_right",
      "easing": "ease_in_out",
      "feather": 0.1,
      "reverse": false
    }
    */
    
    -- State
    is_enabled BOOLEAN DEFAULT TRUE,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    
    CONSTRAINT valid_transition_duration CHECK (duration_ms > 0)
);

-- Text & Graphics Elements
CREATE TABLE text_elements (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    clip_id UUID REFERENCES timeline_clips(id) ON DELETE CASCADE,
    
    -- Text Content
    text_content TEXT NOT NULL,
    text_type VARCHAR(20) DEFAULT 'text', -- 'text', 'title', 'subtitle', 'caption', 'watermark'
    
    -- Typography
    font_family VARCHAR(255) DEFAULT 'Arial',
    font_size INTEGER DEFAULT 24,
    font_weight VARCHAR(20) DEFAULT 'normal', -- 'normal', 'bold', 'light', '100'-'900'
    font_style VARCHAR(20) DEFAULT 'normal', -- 'normal', 'italic', 'oblique'
    text_decoration VARCHAR(50) DEFAULT 'none', -- 'none', 'underline', 'line-through'
    
    -- Text Layout
    text_align VARCHAR(20) DEFAULT 'left', -- 'left', 'center', 'right', 'justify'
    vertical_align VARCHAR(20) DEFAULT 'top', -- 'top', 'middle', 'bottom'
    line_height DECIMAL(5,2) DEFAULT 1.2,
    letter_spacing DECIMAL(5,2) DEFAULT 0,
    word_spacing DECIMAL(5,2) DEFAULT 0,
    
    -- Colors & Styling
    text_color VARCHAR(7) DEFAULT '#FFFFFF', -- Hex color
    text_opacity DECIMAL(5,3) DEFAULT 1.0,
    
    -- Background
    background_enabled BOOLEAN DEFAULT FALSE,
    background_color VARCHAR(7) DEFAULT '#000000',
    background_opacity DECIMAL(5,3) DEFAULT 0.8,
    background_padding INTEGER DEFAULT 10,
    background_radius INTEGER DEFAULT 0, -- Border radius
    
    -- Border/Outline
    border_enabled BOOLEAN DEFAULT FALSE,
    border_color VARCHAR(7) DEFAULT '#000000',
    border_width INTEGER DEFAULT 1,
    border_opacity DECIMAL(5,3) DEFAULT 1.0,
    
    -- Shadow/Glow
    shadow_enabled BOOLEAN DEFAULT FALSE,
    shadow_color VARCHAR(7) DEFAULT '#000000',
    shadow_offset_x INTEGER DEFAULT 2,
    shadow_offset_y INTEGER DEFAULT 2,
    shadow_blur INTEGER DEFAULT 4,
    shadow_opacity DECIMAL(5,3) DEFAULT 0.8,
    
    -- Text Box Properties
    text_box_width INTEGER,
    text_box_height INTEGER,
    auto_size BOOLEAN DEFAULT TRUE, -- Auto-size to content
    word_wrap BOOLEAN DEFAULT TRUE,
    
    -- Padding
    padding_top INTEGER DEFAULT 0,
    padding_right INTEGER DEFAULT 0,
    padding_bottom INTEGER DEFAULT 0,
    padding_left INTEGER DEFAULT 0,
    
    -- Animation
    animation_type VARCHAR(50), -- 'fade_in', 'slide_up', 'typewriter', 'bounce'
    animation_duration_ms INTEGER,
    animation_delay_ms INTEGER DEFAULT 0,
    animation_params JSONB DEFAULT '{}',
    
    -- Advanced Typography
    character_spacing DECIMAL(5,2) DEFAULT 0,
    baseline_shift DECIMAL(5,2) DEFAULT 0,
    text_transform VARCHAR(20) DEFAULT 'none', -- 'none', 'uppercase', 'lowercase', 'capitalize'
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- AI Generations & Results
CREATE TABLE ai_generations (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    
    -- Generation Request
    generation_type VARCHAR(50) NOT NULL, -- 'transcription', 'motion_graphics', 'music', 'voiceover', 'scene_detection'
    input_prompt TEXT,
    input_data JSONB, -- Input parameters and references
    
    -- AI Service Details
    ai_service VARCHAR(50) NOT NULL, -- 'openai', 'assemblyai', 'remotion', 'elevenlabs'
    model_used VARCHAR(100), -- 'gpt-4', 'whisper-1', etc.
    api_version VARCHAR(20) DEFAULT 'v1',
    
    -- Generation Result
    output_data JSONB, -- Generated content/results
    output_files JSONB, -- Generated file paths and metadata
    confidence_score DECIMAL(5,3), -- AI confidence (0-1)
    
    -- Processing Status
    status VARCHAR(20) DEFAULT 'pending', -- 'pending', 'processing', 'completed', 'failed', 'cancelled'
    progress INTEGER DEFAULT 0, -- 0-100
    error_message TEXT,
    error_code VARCHAR(50),
    
    -- Performance Metrics
    processing_time_ms INTEGER,
    tokens_used INTEGER, -- For text-based AI
    compute_units INTEGER, -- For other AI services
    cost_credits INTEGER DEFAULT 0, -- Cost in internal credits
    
    -- Quality Metrics
    user_rating INTEGER, -- 1-5 rating from user
    user_feedback TEXT,
    was_applied BOOLEAN DEFAULT FALSE, -- Whether user used the result
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ -- When to clean up temp files
);

-- Auto-save & Backup System
CREATE TABLE project_autosaves (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    
    -- Save Data
    project_data JSONB NOT NULL,
    project_metadata JSONB DEFAULT '{}', -- Additional metadata
    save_type VARCHAR(20) DEFAULT 'autosave', -- 'autosave', 'manual', 'checkpoint', 'backup'
    
    -- Save Context
    session_id VARCHAR(255), -- Browser/app session ID
    device_info JSONB DEFAULT '{}', -- Device/browser information
    save_trigger VARCHAR(50), -- 'timer', 'user_action', 'before_export', etc.
    
    -- Data Size
    compressed_size BIGINT, -- Size of compressed save data
    uncompressed_size BIGINT,
    
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Collaboration System (Team editing)
CREATE TABLE project_collaborators (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    
    -- Collaboration Role
    role VARCHAR(20) DEFAULT 'viewer', -- 'owner', 'editor', 'reviewer', 'viewer'
    permissions JSONB DEFAULT '{}',
    /* Example permissions:
    {
      "can_edit": true,
      "can_export": false,
      "can_share": false,
      "can_delete": false,
      "can_invite": false,
      "sections": ["timeline", "effects"] // Restricted to certain parts
    }
    */
    
    -- Invitation Details
    invited_by UUID REFERENCES users(id),
    invitation_message TEXT,
    invited_at TIMESTAMPTZ DEFAULT NOW(),
    accepted_at TIMESTAMPTZ,
    last_accessed_at TIMESTAMPTZ,
    
    -- Collaboration Status
    is_active BOOLEAN DEFAULT TRUE,
    
    UNIQUE(project_id, user_id)
);

-- Real-time Collaboration Events
CREATE TABLE collaboration_events (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    
    -- Event Details
    event_type VARCHAR(50) NOT NULL, -- 'cursor_move', 'clip_select', 'property_change', 'comment'
    event_data JSONB NOT NULL,
    /* Example event_data:
    {
      "cursor_position": {"x": 100, "y": 200},
      "timeline_position": 5000,
      "selected_clips": ["clip-id-1", "clip-id-2"],
      "property": "opacity",
      "old_value": 0.5,
      "new_value": 0.8
    }
    */
    
    -- Event Context
    session_id VARCHAR(255),
    
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Export Jobs & Rendering
CREATE TABLE export_jobs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    
    -- Export Identity
    job_name VARCHAR(255),
    
    -- Export Settings
    export_format VARCHAR(20) NOT NULL, -- 'mp4', 'mov', 'webm', 'gif', 'wav', 'mp3'
    quality_preset VARCHAR(20) NOT NULL, -- 'draft', 'low', 'medium', 'high', 'ultra', '4k', '8k'
    
    -- Video Settings
    resolution_width INTEGER NOT NULL,
    resolution_height INTEGER NOT NULL,
    fps INTEGER NOT NULL,
    bitrate INTEGER, -- Video bitrate in kbps
    codec VARCHAR(50), -- h264, h265, vp9, etc.
    
    -- Audio Settings
    audio_bitrate INTEGER, -- Audio bitrate in kbps
    audio_sample_rate INTEGER, -- 44100, 48000, etc.
    audio_codec VARCHAR(50), -- aac, mp3, etc.
    
    -- Advanced Export Settings
    export_settings JSONB DEFAULT '{}',
    /* Example export_settings:
    {
      "color_space": "rec709",
      "pixel_format": "yuv420p",
      "gop_size": 30,
      "b_frames": 2,
      "profile": "high",
      "level": "4.1",
      "hardware_acceleration": true,
      "multi_pass": false,
      "watermark": {
        "enabled": true,
        "text": "Made with Editor",
        "position": "bottom_right"
      }
    }
    */
    
    -- Export Range
    start_time_ms INTEGER DEFAULT 0,
    end_time_ms INTEGER, -- null = full project
    
    -- Job Status
    status VARCHAR(20) DEFAULT 'queued', -- 'queued', 'processing', 'completed', 'failed', 'cancelled'
    progress INTEGER DEFAULT 0, -- 0-100
    current_stage VARCHAR(50), -- 'analyzing', 'rendering_video', 'encoding_audio', 'finalizing'
    error_message TEXT,
    error_details JSONB,
    
    -- Output Information
    output_file_path TEXT, -- Local file path
    output_file_size BIGINT,
    output_duration_ms INTEGER,
    
    -- Performance Metrics
    render_time_ms INTEGER, -- Total render time
    avg_fps DECIMAL(8,2), -- Average rendering FPS
    peak_memory_mb INTEGER,
    cpu_usage_percent DECIMAL(5,2),
    
    -- Timing
    queued_at TIMESTAMPTZ DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ, -- When to clean up output file
    
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Templates & Presets
CREATE TABLE project_templates (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_by UUID REFERENCES users(id),
    
    -- Template Identity
    name VARCHAR(255) NOT NULL,
    description TEXT,
    thumbnail_url TEXT,
    preview_video_url TEXT,
    
    -- Template Category
    category VARCHAR(100) NOT NULL, -- 'social_media', 'presentations', 'music_videos', 'ads'
    subcategory VARCHAR(100), -- 'tiktok', 'instagram_story', 'youtube_intro'
    tags JSONB DEFAULT '[]',
    
    -- Template Data
    template_data JSONB NOT NULL, -- Complete project structure
    required_assets JSONB DEFAULT '[]', -- List of required media types
    customizable_elements JSONB DEFAULT '[]', -- Elements users can customize
    
    -- Usage & Popularity
    usage_count INTEGER DEFAULT 0,
    average_rating DECIMAL(3,2) DEFAULT 0.0,
    is_featured BOOLEAN DEFAULT FALSE,
    is_premium BOOLEAN DEFAULT FALSE,
    
    -- Metadata
    duration_ms INTEGER,
    resolution_width INTEGER,
    resolution_height INTEGER,
    fps INTEGER,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Performance Indexes
CREATE INDEX idx_projects_user_id ON projects(user_id);
CREATE INDEX idx_projects_updated_at ON projects(updated_at DESC);
CREATE INDEX idx_projects_status ON projects(status);
CREATE INDEX idx_media_assets_project_id ON media_assets(project_id);
CREATE INDEX idx_media_assets_user_id ON media_assets(user_id);
CREATE INDEX idx_media_assets_file_hash ON media_assets(file_hash);
CREATE INDEX idx_media_assets_file_type ON media_assets(file_type);
CREATE INDEX idx_timeline_tracks_project_id ON timeline_tracks(project_id, track_order);
CREATE INDEX idx_timeline_clips_track_id ON timeline_clips(track_id);
CREATE INDEX idx_timeline_clips_time_range ON timeline_clips(start_time_ms, end_time_ms);
CREATE INDEX idx_timeline_clips_media_asset ON timeline_clips(media_asset_id);
CREATE INDEX idx_keyframes_clip_property ON keyframes(clip_id, property);
CREATE INDEX idx_keyframes_time ON keyframes(clip_id, time_ms);
CREATE INDEX idx_clip_effects_clip_id ON clip_effects(clip_id, effect_order);
CREATE INDEX idx_text_elements_project_id ON text_elements(project_id);
CREATE INDEX idx_text_elements_clip_id ON text_elements(clip_id);
CREATE INDEX idx_text_elements_type ON text_elements(text_type);
-- Phase 3: Enhanced indexes for text and effects
CREATE INDEX idx_text_elements_project_clip ON text_elements(project_id, clip_id);
CREATE INDEX idx_text_elements_updated_at ON text_elements(updated_at DESC);
CREATE INDEX idx_text_elements_sync_status ON text_elements(project_id, updated_at DESC) WHERE updated_at > (NOW() - INTERVAL '1 day');
CREATE INDEX idx_clip_effects_type_category ON clip_effects(effect_type, effect_category);
CREATE INDEX idx_transitions_timeline ON transitions(track_id, start_time_ms);
CREATE INDEX idx_keyframes_clip_time_property ON keyframes(clip_id, time_ms, property);
-- Performance index for real-time collaboration
CREATE INDEX idx_collaboration_events_recent ON collaboration_events(project_id, created_at DESC) WHERE created_at > (NOW() - INTERVAL '1 hour');
CREATE INDEX idx_ai_generations_user_id ON ai_generations(user_id, created_at DESC);
CREATE INDEX idx_ai_generations_project_id ON ai_generations(project_id);
CREATE INDEX idx_ai_generations_status ON ai_generations(status);
CREATE INDEX idx_project_autosaves_project_id ON project_autosaves(project_id, created_at DESC);
CREATE INDEX idx_export_jobs_user_id ON export_jobs(user_id, created_at DESC);
CREATE INDEX idx_export_jobs_status ON export_jobs(status);
CREATE INDEX idx_collaboration_events_project ON collaboration_events(project_id, created_at DESC);

-- Row Level Security
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeline_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeline_clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE export_jobs ENABLE ROW LEVEL SECURITY;

-- Basic RLS Policies
CREATE POLICY "Users can access their own data" ON users
    FOR ALL USING (id = auth.uid());

CREATE POLICY "Users can access their own projects" ON projects
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "Users can access shared projects" ON projects
    FOR SELECT USING (
        user_id = auth.uid() OR 
        id IN (
            SELECT project_id 
            FROM project_collaborators 
            WHERE user_id = auth.uid() AND is_active = true
        )
    );

CREATE POLICY "Users can access their project media" ON media_assets
    FOR ALL USING (
        user_id = auth.uid() OR 
        project_id IN (
            SELECT id FROM projects WHERE user_id = auth.uid()
            UNION
            SELECT project_id FROM project_collaborators 
            WHERE user_id = auth.uid() AND is_active = true
        )
    );

-- Utility Functions
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Triggers for updated_at
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_projects_updated_at BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_media_assets_updated_at BEFORE UPDATE ON media_assets FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_timeline_tracks_updated_at BEFORE UPDATE ON timeline_tracks FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_timeline_clips_updated_at BEFORE UPDATE ON timeline_clips FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_clip_effects_updated_at BEFORE UPDATE ON clip_effects FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_text_elements_updated_at BEFORE UPDATE ON text_elements FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Cleanup function for old autosaves
CREATE OR REPLACE FUNCTION cleanup_old_autosaves()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_deleted_count INTEGER;
BEGIN
    -- Keep last 10 autosaves per project, delete older ones
    WITH ranked_saves AS (
        SELECT id, 
               ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at DESC) as rn
        FROM project_autosaves 
        WHERE save_type = 'autosave'
    )
    DELETE FROM project_autosaves 
    WHERE id IN (
        SELECT id FROM ranked_saves WHERE rn > 10
    );
    
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
    RETURN v_deleted_count;
END;
$$;

-- Comments
COMMENT ON TABLE projects IS 'Main video editing projects with complete settings and state';
COMMENT ON TABLE media_assets IS 'Local media files with comprehensive metadata and AI analysis';
COMMENT ON TABLE timeline_tracks IS 'Timeline tracks for layered editing';
COMMENT ON TABLE timeline_clips IS 'Individual clips on timeline with full transform properties';
COMMENT ON TABLE keyframes IS 'Animation keyframes for any animatable property';
COMMENT ON TABLE clip_effects IS 'Effects and filters applied to clips';
COMMENT ON TABLE text_elements IS 'Text overlays with complete typography controls';
COMMENT ON TABLE ai_generations IS 'AI-generated content and analysis results';
COMMENT ON TABLE export_jobs IS 'Video export jobs with detailed progress tracking';

-- Enhanced Overlay System Tables
-- Supporting all overlay types: text, image, video, shape, graphic, effect, sticker, watermark, lower_third, callout

-- Base overlays table for common properties
CREATE TABLE overlays (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    clip_id UUID REFERENCES timeline_clips(id) ON DELETE CASCADE,
    track_id UUID REFERENCES timeline_tracks(id) ON DELETE CASCADE,
    
    -- Overlay identity
    overlay_type VARCHAR(20) NOT NULL CHECK (overlay_type IN ('text', 'image', 'video', 'shape', 'graphic', 'effect', 'sticker', 'watermark', 'lower_third', 'callout')),
    overlay_name VARCHAR(255),
    
    -- Timeline positioning (in milliseconds)
    start_time_ms INTEGER NOT NULL,
    end_time_ms INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    
    -- Transform properties
    position_x DECIMAL(10,3) DEFAULT 0.0,
    position_y DECIMAL(10,3) DEFAULT 0.0,
    scale_x DECIMAL(10,3) DEFAULT 1.0,
    scale_y DECIMAL(10,3) DEFAULT 1.0,
    rotation DECIMAL(10,3) DEFAULT 0.0,
    anchor_x DECIMAL(5,3) DEFAULT 0.5,
    anchor_y DECIMAL(5,3) DEFAULT 0.5,
    
    -- Visual properties
    opacity DECIMAL(5,3) DEFAULT 1.0,
    blend_mode VARCHAR(20) DEFAULT 'normal',
    z_index INTEGER DEFAULT 0,
    is_visible BOOLEAN DEFAULT TRUE,
    is_locked BOOLEAN DEFAULT FALSE,
    
    -- Animation support
    animations JSONB DEFAULT '[]',
    
    -- Metadata
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Constraints
    CONSTRAINT valid_overlay_times CHECK (start_time_ms >= 0 AND end_time_ms > start_time_ms),
    CONSTRAINT valid_overlay_duration CHECK (duration_ms > 0),
    CONSTRAINT valid_overlay_opacity CHECK (opacity >= 0.0 AND opacity <= 1.0),
    CONSTRAINT valid_overlay_scale CHECK (scale_x > 0 AND scale_y > 0)
);

-- Text overlays table (extends text_elements but as overlays)
CREATE TABLE text_overlays (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    overlay_id UUID REFERENCES overlays(id) ON DELETE CASCADE,
    
    -- Text content
    text_content TEXT NOT NULL,
    
    -- Typography
    font_family VARCHAR(255) DEFAULT 'Arial',
    font_size INTEGER DEFAULT 24,
    font_weight VARCHAR(20) DEFAULT 'normal',
    font_style VARCHAR(20) DEFAULT 'normal',
    text_decoration VARCHAR(50) DEFAULT 'none',
    text_align VARCHAR(20) DEFAULT 'center',
    vertical_align VARCHAR(20) DEFAULT 'middle',
    line_height DECIMAL(5,2) DEFAULT 1.2,
    letter_spacing DECIMAL(5,2) DEFAULT 0,
    word_spacing DECIMAL(5,2) DEFAULT 0,
    
    -- Colors & styling
    text_color VARCHAR(7) DEFAULT '#FFFFFF',
    text_opacity DECIMAL(5,3) DEFAULT 1.0,
    
    -- Background
    background_enabled BOOLEAN DEFAULT FALSE,
    background_color VARCHAR(7) DEFAULT '#000000',
    background_opacity DECIMAL(5,3) DEFAULT 0.8,
    background_padding INTEGER DEFAULT 10,
    background_radius INTEGER DEFAULT 0,
    
    -- Border/outline
    border_enabled BOOLEAN DEFAULT FALSE,
    border_color VARCHAR(7) DEFAULT '#000000',
    border_width INTEGER DEFAULT 1,
    border_opacity DECIMAL(5,3) DEFAULT 1.0,
    
    -- Shadow/glow
    shadow_enabled BOOLEAN DEFAULT FALSE,
    shadow_color VARCHAR(7) DEFAULT '#000000',
    shadow_offset_x INTEGER DEFAULT 2,
    shadow_offset_y INTEGER DEFAULT 2,
    shadow_blur INTEGER DEFAULT 4,
    shadow_opacity DECIMAL(5,3) DEFAULT 0.8,
    
    -- Text box properties
    text_box_width INTEGER,
    text_box_height INTEGER,
    auto_size BOOLEAN DEFAULT TRUE,
    word_wrap BOOLEAN DEFAULT TRUE,
    
    -- Advanced typography
    character_spacing DECIMAL(5,2) DEFAULT 0,
    baseline_shift DECIMAL(5,2) DEFAULT 0,
    text_transform VARCHAR(20) DEFAULT 'none',
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Image overlays table
CREATE TABLE image_overlays (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    overlay_id UUID REFERENCES overlays(id) ON DELETE CASCADE,
    media_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
    
    -- Image properties
    image_url TEXT,
    original_width INTEGER,
    original_height INTEGER,
    
    -- Cropping
    crop_left DECIMAL(5,3) DEFAULT 0.0,
    crop_right DECIMAL(5,3) DEFAULT 0.0,
    crop_top DECIMAL(5,3) DEFAULT 0.0,
    crop_bottom DECIMAL(5,3) DEFAULT 0.0,
    
    -- Filters
    filters JSONB DEFAULT '{}',
    /* Example filters:
    {
      "brightness": 1.0,
      "contrast": 1.0,
      "saturation": 1.0,
      "hue": 0.0,
      "blur": 0.0,
      "sepia": 0.0,
      "grayscale": 0.0
    }
    */
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Video overlays table (picture-in-picture)
CREATE TABLE video_overlays (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    overlay_id UUID REFERENCES overlays(id) ON DELETE CASCADE,
    media_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
    
    -- Video properties
    video_url TEXT,
    original_width INTEGER,
    original_height INTEGER,
    original_duration_ms INTEGER,
    
    -- Playback control
    playback_rate DECIMAL(5,3) DEFAULT 1.0,
    volume DECIMAL(5,2) DEFAULT 1.0,
    is_muted BOOLEAN DEFAULT FALSE,
    loop BOOLEAN DEFAULT FALSE,
    
    -- Video trimming
    source_start_ms INTEGER DEFAULT 0,
    source_end_ms INTEGER,
    
    -- Cropping
    crop_left DECIMAL(5,3) DEFAULT 0.0,
    crop_right DECIMAL(5,3) DEFAULT 0.0,
    crop_top DECIMAL(5,3) DEFAULT 0.0,
    crop_bottom DECIMAL(5,3) DEFAULT 0.0,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Shape overlays table
CREATE TABLE shape_overlays (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    overlay_id UUID REFERENCES overlays(id) ON DELETE CASCADE,
    
    -- Shape properties
    shape_type VARCHAR(20) NOT NULL CHECK (shape_type IN ('rectangle', 'circle', 'triangle', 'polygon', 'arrow', 'star', 'heart')),
    width DECIMAL(10,3) NOT NULL,
    height DECIMAL(10,3) NOT NULL,
    
    -- Styling
    fill_color VARCHAR(7) DEFAULT '#FFFFFF',
    fill_opacity DECIMAL(5,3) DEFAULT 1.0,
    stroke_color VARCHAR(7) DEFAULT '#000000',
    stroke_width DECIMAL(5,2) DEFAULT 0.0,
    stroke_opacity DECIMAL(5,3) DEFAULT 1.0,
    corner_radius DECIMAL(5,2) DEFAULT 0.0,
    
    -- Advanced properties
    gradient JSONB,
    /* Example gradient:
    {
      "type": "linear",
      "stops": [
        {"offset": 0, "color": "#ff0000", "opacity": 1},
        {"offset": 1, "color": "#0000ff", "opacity": 1}
      ],
      "angle": 45
    }
    */
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Graphic overlays table
CREATE TABLE graphic_overlays (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    overlay_id UUID REFERENCES overlays(id) ON DELETE CASCADE,
    media_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
    
    -- Graphic properties
    graphic_type VARCHAR(20) NOT NULL CHECK (graphic_type IN ('icon', 'illustration', 'chart', 'diagram', 'custom')),
    
    -- Graphic data
    svg_data TEXT,
    graphic_url TEXT,
    
    -- Styling
    primary_color VARCHAR(7) DEFAULT '#000000',
    secondary_color VARCHAR(7) DEFAULT '#FFFFFF',
    stroke_width DECIMAL(5,2) DEFAULT 1.0,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Overlay presets for quick application
CREATE TABLE overlay_presets (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    
    -- Preset identity
    name VARCHAR(255) NOT NULL,
    description TEXT,
    overlay_type VARCHAR(20) NOT NULL,
    category VARCHAR(50) NOT NULL,
    
    -- Preset data
    preset_data JSONB NOT NULL,
    thumbnail_url TEXT,
    
    -- Usage tracking
    usage_count INTEGER DEFAULT 0,
    is_premium BOOLEAN DEFAULT FALSE,
    is_featured BOOLEAN DEFAULT FALSE,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Overlay templates (complete overlay compositions)
CREATE TABLE overlay_templates (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_by UUID REFERENCES users(id),
    
    -- Template identity
    name VARCHAR(255) NOT NULL,
    description TEXT,
    thumbnail_url TEXT,
    preview_video_url TEXT,
    
    -- Template category
    category VARCHAR(100) NOT NULL,
    subcategory VARCHAR(100),
    tags JSONB DEFAULT '[]',
    
    -- Template data (complete overlay setup)
    template_data JSONB NOT NULL,
    required_assets JSONB DEFAULT '[]',
    customizable_elements JSONB DEFAULT '[]',
    
    -- Usage & popularity
    usage_count INTEGER DEFAULT 0,
    average_rating DECIMAL(3,2) DEFAULT 0.0,
    is_featured BOOLEAN DEFAULT FALSE,
    is_premium BOOLEAN DEFAULT FALSE,
    
    -- Metadata
    duration_ms INTEGER,
    resolution_width INTEGER,
    resolution_height INTEGER,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enhanced indexes for overlay system
CREATE INDEX idx_overlays_project_id ON overlays(project_id);
CREATE INDEX idx_overlays_clip_id ON overlays(clip_id);
CREATE INDEX idx_overlays_track_id ON overlays(track_id);
CREATE INDEX idx_overlays_type_zindex ON overlays(overlay_type, z_index);
CREATE INDEX idx_overlays_time_range ON overlays(start_time_ms, end_time_ms);
CREATE INDEX idx_overlays_updated_at ON overlays(updated_at DESC);

-- Text overlay indexes
CREATE INDEX idx_text_overlays_overlay_id ON text_overlays(overlay_id);

-- Image overlay indexes
CREATE INDEX idx_image_overlays_overlay_id ON image_overlays(overlay_id);
CREATE INDEX idx_image_overlays_media_asset ON image_overlays(media_asset_id);

-- Video overlay indexes
CREATE INDEX idx_video_overlays_overlay_id ON video_overlays(overlay_id);
CREATE INDEX idx_video_overlays_media_asset ON video_overlays(media_asset_id);

-- Shape overlay indexes
CREATE INDEX idx_shape_overlays_overlay_id ON shape_overlays(overlay_id);
CREATE INDEX idx_shape_overlays_type ON shape_overlays(shape_type);

-- Graphic overlay indexes
CREATE INDEX idx_graphic_overlays_overlay_id ON graphic_overlays(overlay_id);
CREATE INDEX idx_graphic_overlays_type ON graphic_overlays(graphic_type);

-- Preset and template indexes
CREATE INDEX idx_overlay_presets_type_category ON overlay_presets(overlay_type, category);
CREATE INDEX idx_overlay_presets_featured ON overlay_presets(is_featured, usage_count DESC);
CREATE INDEX idx_overlay_templates_category ON overlay_templates(category, subcategory);
CREATE INDEX idx_overlay_templates_featured ON overlay_templates(is_featured, usage_count DESC);

-- Triggers for updated_at
CREATE TRIGGER update_overlays_updated_at BEFORE UPDATE ON overlays FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_text_overlays_updated_at BEFORE UPDATE ON text_overlays FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_image_overlays_updated_at BEFORE UPDATE ON image_overlays FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_video_overlays_updated_at BEFORE UPDATE ON video_overlays FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_shape_overlays_updated_at BEFORE UPDATE ON shape_overlays FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_graphic_overlays_updated_at BEFORE UPDATE ON graphic_overlays FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_overlay_presets_updated_at BEFORE UPDATE ON overlay_presets FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_overlay_templates_updated_at BEFORE UPDATE ON overlay_templates FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Comments for overlay system
COMMENT ON TABLE overlays IS 'Base overlay table for all overlay types with common properties';
COMMENT ON TABLE text_overlays IS 'Text overlay properties with comprehensive typography controls';
COMMENT ON TABLE image_overlays IS 'Image overlay properties for logos, graphics, and static images';
COMMENT ON TABLE video_overlays IS 'Video overlay properties for picture-in-picture effects';
COMMENT ON TABLE shape_overlays IS 'Shape overlay properties for geometric shapes and drawings';
COMMENT ON TABLE graphic_overlays IS 'Graphic overlay properties for icons, charts, and custom graphics';
COMMENT ON TABLE overlay_presets IS 'Pre-configured overlay settings for quick application';
COMMENT ON TABLE overlay_templates IS 'Complete overlay compositions and templates';