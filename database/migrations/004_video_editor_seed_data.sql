-- Video Editor Service Seed Data
-- Run this after the video editor schema

-- Insert sample project templates
INSERT INTO project_templates (
    name,
    description,
    thumbnail_url,
    category,
    subcategory,
    tags,
    template_data,
    required_assets,
    customizable_elements,
    duration_ms,
    resolution_width,
    resolution_height,
    fps,
    is_featured,
    is_premium
) VALUES 
(
    'TikTok Vertical Video',
    'Perfect template for TikTok and Instagram Reels with trendy animations',
    '/templates/tiktok-vertical.jpg',
    'social_media',
    'tiktok',
    '["vertical", "social", "trendy", "mobile"]',
    '{
        "timeline": {
            "tracks": [
                {
                    "type": "video",
                    "name": "Main Video",
                    "clips": []
                },
                {
                    "type": "text",
                    "name": "Title",
                    "clips": [
                        {
                            "text": "Your Title Here",
                            "style": "bold",
                            "animation": "slide_up"
                        }
                    ]
                }
            ]
        },
        "canvas": {
            "background_color": "#000000"
        }
    }',
    '["video"]',
    '["title_text", "background_color", "animation_style"]',
    15000,
    1080,
    1920,
    30,
    true,
    false
),
(
    'YouTube Intro',
    'Professional YouTube intro template with logo animation',
    '/templates/youtube-intro.jpg',
    'social_media',
    'youtube',
    '["intro", "logo", "professional", "youtube"]',
    '{
        "timeline": {
            "tracks": [
                {
                    "type": "video",
                    "name": "Background",
                    "clips": []
                },
                {
                    "type": "overlay",
                    "name": "Logo",
                    "clips": [
                        {
                            "animation": "zoom_in",
                            "duration": 3000
                        }
                    ]
                },
                {
                    "type": "text",
                    "name": "Channel Name",
                    "clips": [
                        {
                            "text": "Your Channel",
                            "style": "title",
                            "animation": "fade_in"
                        }
                    ]
                }
            ]
        }
    }',
    '["logo_image"]',
    '["channel_name", "logo", "background_video", "colors"]',
    8000,
    1920,
    1080,
    30,
    true,
    true
),
(
    'Product Showcase',
    'Clean and modern product showcase template for e-commerce',
    '/templates/product-showcase.jpg',
    'business',
    'product',
    '["product", "showcase", "ecommerce", "clean"]',
    '{
        "timeline": {
            "tracks": [
                {
                    "type": "video",
                    "name": "Product Video",
                    "clips": []
                },
                {
                    "type": "text",
                    "name": "Product Name",
                    "clips": [
                        {
                            "text": "Product Name",
                            "style": "modern",
                            "position": "bottom_center"
                        }
                    ]
                },
                {
                    "type": "text",
                    "name": "Price",
                    "clips": [
                        {
                            "text": "$99",
                            "style": "price",
                            "animation": "pulse"
                        }
                    ]
                }
            ]
        }
    }',
    '["product_video", "product_images"]',
    '["product_name", "price", "description", "brand_colors"]',
    20000,
    1920,
    1080,
    30,
    false,
    true
),
(
    'Podcast Intro',
    'Professional podcast intro with waveform animation',
    '/templates/podcast-intro.jpg',
    'audio',
    'podcast',
    '["podcast", "audio", "waveform", "professional"]',
    '{
        "timeline": {
            "tracks": [
                {
                    "type": "audio",
                    "name": "Intro Music",
                    "clips": []
                },
                {
                    "type": "video",
                    "name": "Waveform Background",
                    "clips": [
                        {
                            "effect": "waveform_visualization",
                            "style": "bars"
                        }
                    ]
                },
                {
                    "type": "text",
                    "name": "Podcast Title",
                    "clips": [
                        {
                            "text": "Podcast Title",
                            "style": "podcast_title"
                        }
                    ]
                }
            ]
        }
    }',
    '["intro_music"]',
    '["podcast_title", "host_name", "episode_number", "colors"]',
    12000,
    1920,
    1080,
    30,
    true,
    false
);

-- Insert effect presets for common video effects
CREATE TABLE effect_presets (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    effect_type VARCHAR(50) NOT NULL,
    category VARCHAR(50) NOT NULL,
    parameters JSONB NOT NULL,
    thumbnail_url TEXT,
    is_premium BOOLEAN DEFAULT FALSE,
    usage_count INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO effect_presets (name, description, effect_type, category, parameters, is_premium) VALUES
(
    'Cinematic Color Grade',
    'Professional cinematic color grading with teal and orange tones',
    'color_correction',
    'color',
    '{
        "shadows": {"r": 0.8, "g": 0.9, "b": 1.2},
        "highlights": {"r": 1.3, "g": 1.1, "b": 0.8},
        "saturation": 1.2,
        "contrast": 1.15,
        "brightness": 0.05,
        "gamma": 0.95
    }',
    true
),
(
    'Vintage Film Look',
    'Classic vintage film aesthetic with grain and warm tones',
    'color_correction',
    'color',
    '{
        "temperature": 200,
        "tint": 15,
        "saturation": 0.85,
        "contrast": 1.1,
        "film_grain": 0.3,
        "vignette": 0.2
    }',
    false
),
(
    'Instagram Filter',
    'Popular social media filter with boosted contrast and saturation',
    'color_correction',
    'color',
    '{
        "saturation": 1.4,
        "contrast": 1.25,
        "brightness": 0.1,
        "vibrance": 1.2,
        "clarity": 0.15
    }',
    false
),
(
    'Motion Blur',
    'Smooth motion blur effect for dynamic scenes',
    'blur',
    'motion',
    '{
        "blur_amount": 5.0,
        "angle": 0,
        "motion_detection": true,
        "quality": "high"
    }',
    false
),
(
    'Zoom Transition',
    'Dynamic zoom transition between clips',
    'transition',
    'movement',
    '{
        "zoom_factor": 1.5,
        "easing": "ease_in_out",
        "center_x": 0.5,
        "center_y": 0.5,
        "blur_during_zoom": true
    }',
    true
);

-- Insert common text styles/presets
CREATE TABLE text_presets (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    category VARCHAR(50) NOT NULL,
    style_data JSONB NOT NULL,
    thumbnail_url TEXT,
    is_premium BOOLEAN DEFAULT FALSE,
    usage_count INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO text_presets (name, description, category, style_data, is_premium) VALUES
(
    'Modern Title',
    'Clean and modern title style for professional videos',
    'titles',
    '{
        "font_family": "Montserrat",
        "font_size": 48,
        "font_weight": "bold",
        "text_color": "#FFFFFF",
        "text_transform": "uppercase",
        "letter_spacing": 2,
        "shadow_enabled": true,
        "shadow_color": "#000000",
        "shadow_blur": 8,
        "animation_type": "fade_in"
    }',
    false
),
(
    'Retro Neon',
    'Retro neon sign style with glowing effects',
    'titles',
    '{
        "font_family": "Orbitron",
        "font_size": 36,
        "font_weight": "bold",
        "text_color": "#FF00FF",
        "border_enabled": true,
        "border_color": "#00FFFF",
        "border_width": 2,
        "shadow_enabled": true,
        "shadow_color": "#FF00FF",
        "shadow_blur": 15,
        "animation_type": "flicker"
    }',
    true
),
(
    'Minimal Subtitle',
    'Clean subtitle style for better readability',
    'subtitles',
    '{
        "font_family": "Open Sans",
        "font_size": 24,
        "font_weight": "normal",
        "text_color": "#FFFFFF",
        "background_enabled": true,
        "background_color": "#000000",
        "background_opacity": 0.7,
        "background_padding": 12,
        "background_radius": 4
    }',
    false
),
(
    'Call to Action',
    'Eye-catching style for call-to-action text',
    'cta',
    '{
        "font_family": "Roboto",
        "font_size": 32,
        "font_weight": "bold",
        "text_color": "#FFFFFF",
        "background_enabled": true,
        "background_color": "#FF4444",
        "background_padding": 16,
        "background_radius": 8,
        "animation_type": "pulse",
        "text_transform": "uppercase"
    }',
    false
);

-- Create sample AI generation templates
CREATE TABLE ai_prompt_templates (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    generation_type VARCHAR(50) NOT NULL,
    category VARCHAR(50) NOT NULL,
    prompt_template TEXT NOT NULL,
    example_inputs JSONB DEFAULT '{}',
    example_outputs JSONB DEFAULT '{}',
    usage_count INTEGER DEFAULT 0,
    is_featured BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO ai_prompt_templates (name, description, generation_type, category, prompt_template, example_inputs, is_featured) VALUES
(
    'Product Demo Script',
    'Generate engaging product demonstration scripts',
    'script_generation',
    'ecommerce',
    'Create a compelling {duration}-second product demo script for {product_name}. The product is {product_description}. Target audience: {target_audience}. Tone: {tone}. Include a strong call-to-action.',
    '{
        "duration": "30",
        "product_name": "Wireless Headphones",
        "product_description": "noise-cancelling bluetooth headphones with 30-hour battery",
        "target_audience": "young professionals",
        "tone": "energetic and professional"
    }',
    true
),
(
    'Social Media Hook',
    'Generate attention-grabbing hooks for social media videos',
    'script_generation',
    'social_media',
    'Create 5 different attention-grabbing hooks for a {video_type} video about {topic}. Each hook should be under 10 words and create curiosity. Target platform: {platform}.',
    '{
        "video_type": "educational",
        "topic": "productivity tips",
        "platform": "TikTok"
    }',
    true
),
(
    'Background Music Prompt',
    'Generate prompts for AI music generation',
    'music_generation',
    'audio',
    'Create {duration}-second background music for a {video_mood} {video_type} video. Style: {music_style}. Tempo: {tempo}. Key elements: {elements}. No vocals.',
    '{
        "duration": "60",
        "video_mood": "inspiring",
        "video_type": "corporate",
        "music_style": "modern electronic",
        "tempo": "medium",
        "elements": "piano, strings, subtle drums"
    }',
    false
),
(
    'Motion Graphics Concept',
    'Generate concepts for Remotion-based motion graphics',
    'motion_graphics',
    'animation',
    'Create a {duration}-second motion graphics animation showing {concept}. Style: {style}. Colors: {colors}. Animation should include: {elements}. Export as React component.',
    '{
        "duration": "5",
        "concept": "company growth over time",
        "style": "minimalist",
        "colors": "blue and white",
        "elements": "charts, icons, smooth transitions"
    }',
    true
);

-- Insert keyboard shortcuts configuration
CREATE TABLE keyboard_shortcuts (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    action VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL,
    default_shortcut VARCHAR(50) NOT NULL,
    description TEXT,
    is_customizable BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO keyboard_shortcuts (action, category, default_shortcut, description, is_customizable) VALUES
-- Timeline controls
('play_pause', 'playback', 'Space', 'Play or pause timeline playback', true),
('play_pause_alt', 'playback', 'K', 'Alternative play/pause shortcut', true),
('step_forward', 'playback', 'Right', 'Step forward one frame', true),
('step_backward', 'playback', 'Left', 'Step backward one frame', true),
('jump_forward', 'playback', 'Shift+Right', 'Jump forward 10 frames', true),
('jump_backward', 'playback', 'Shift+Left', 'Jump backward 10 frames', true),
('go_to_start', 'playback', 'Home', 'Go to timeline start', true),
('go_to_end', 'playback', 'End', 'Go to timeline end', true),

-- Editing
('cut', 'editing', 'Ctrl+X', 'Cut selected clips', false),
('copy', 'editing', 'Ctrl+C', 'Copy selected clips', false),
('paste', 'editing', 'Ctrl+V', 'Paste clips', false),
('delete', 'editing', 'Delete', 'Delete selected clips', true),
('undo', 'editing', 'Ctrl+Z', 'Undo last action', false),
('redo', 'editing', 'Ctrl+Y', 'Redo last action', false),
('select_all', 'editing', 'Ctrl+A', 'Select all clips', false),
('split_clip', 'editing', 'S', 'Split clip at playhead', true),

-- Timeline navigation
('zoom_in', 'timeline', 'Ctrl+=', 'Zoom in timeline', true),
('zoom_out', 'timeline', 'Ctrl+-', 'Zoom out timeline', true),
('zoom_to_fit', 'timeline', 'Ctrl+0', 'Zoom timeline to fit', true),
('scroll_up', 'timeline', 'Ctrl+Up', 'Scroll timeline up', true),
('scroll_down', 'timeline', 'Ctrl+Down', 'Scroll timeline down', true),

-- Tools
('selection_tool', 'tools', 'V', 'Select selection tool', true),
('cut_tool', 'tools', 'C', 'Select cut tool', true),
('text_tool', 'tools', 'T', 'Select text tool', true),
('hand_tool', 'tools', 'H', 'Select hand tool', true),

-- Export and save
('save', 'file', 'Ctrl+S', 'Save project', false),
('save_as', 'file', 'Ctrl+Shift+S', 'Save project as', false),
('export', 'file', 'Ctrl+E', 'Export video', true),
('new_project', 'file', 'Ctrl+N', 'Create new project', false),
('open_project', 'file', 'Ctrl+O', 'Open project', false),

-- Preview and render
('toggle_preview', 'preview', 'Enter', 'Toggle preview quality', true),
('fullscreen_preview', 'preview', 'F', 'Toggle fullscreen preview', true),
('toggle_safe_zones', 'preview', 'G', 'Toggle safe zones', true);

-- Create function to initialize default user preferences
CREATE OR REPLACE FUNCTION initialize_user_preferences(user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO users (id, preferences) VALUES (
        user_id,
        '{
            "theme": "dark",
            "auto_save_interval": 30,
            "default_resolution": "1920x1080",
            "default_fps": 30,
            "timeline_zoom": 1.0,
            "snap_to_grid": true,
            "show_waveforms": true,
            "preview_quality": "medium",
            "keyboard_shortcuts": {},
            "ui_layout": {
                "timeline_height": 200,
                "sidebar_width": 300,
                "preview_size": "medium"
            }
        }'
    ) ON CONFLICT (id) DO UPDATE SET
        preferences = users.preferences || EXCLUDED.preferences;
END;
$$;

-- Create indexes for the new tables
CREATE INDEX idx_project_templates_category ON project_templates(category, subcategory);
CREATE INDEX idx_project_templates_featured ON project_templates(is_featured, usage_count DESC);
CREATE INDEX idx_effect_presets_type ON effect_presets(effect_type, category);
CREATE INDEX idx_text_presets_category ON text_presets(category);
CREATE INDEX idx_ai_prompt_templates_type ON ai_prompt_templates(generation_type, category);
CREATE INDEX idx_keyboard_shortcuts_category ON keyboard_shortcuts(category);

-- Comments for documentation
COMMENT ON TABLE project_templates IS 'Pre-built project templates for quick video creation';
COMMENT ON TABLE effect_presets IS 'Saved effect configurations for easy reuse';
COMMENT ON TABLE text_presets IS 'Pre-configured text styles and animations';
COMMENT ON TABLE ai_prompt_templates IS 'Template prompts for AI content generation';
COMMENT ON TABLE keyboard_shortcuts IS 'Default keyboard shortcuts configuration';