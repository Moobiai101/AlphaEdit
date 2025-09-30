/**
 * Video processing constants for AlphaEdit
 */

export const VIDEO_CONSTANTS = {
  // File size limits (in bytes)
  MAX_FILE_SIZE: 10 * 1024 * 1024 * 1024, // 10GB
  MAX_MOBILE_FILE_SIZE: 2 * 1024 * 1024 * 1024, // 2GB on mobile
  
  // Quality presets
  QUALITY_PRESETS: {
    low: { bitrate: 1000, width: 854, height: 480, fps: 24 },
    medium: { bitrate: 3000, width: 1280, height: 720, fps: 30 },
    high: { bitrate: 8000, width: 1920, height: 1080, fps: 30 },
    ultra: { bitrate: 20000, width: 3840, height: 2160, fps: 30 },
  },
  
  // Supported formats
  SUPPORTED_VIDEO_FORMATS: ['mp4', 'webm', 'mov', 'avi', 'mkv', '3gp'] as const,
  SUPPORTED_AUDIO_FORMATS: ['mp3', 'wav', 'aac', 'ogg', 'flac'] as const,
  SUPPORTED_IMAGE_FORMATS: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'] as const,
  
  // Supported codecs
  VIDEO_CODECS: {
    h264: { name: 'H.264', mimeType: 'video/mp4; codecs="avc1.42E01E"' },
    h265: { name: 'H.265/HEVC', mimeType: 'video/mp4; codecs="hev1.1.6.L93.B0"' },
    vp8: { name: 'VP8', mimeType: 'video/webm; codecs="vp8"' },
    vp9: { name: 'VP9', mimeType: 'video/webm; codecs="vp9"' },
    av1: { name: 'AV1', mimeType: 'video/mp4; codecs="av01.0.04M.08"' },
  },
  
  AUDIO_CODECS: {
    aac: { name: 'AAC', mimeType: 'audio/mp4; codecs="mp4a.40.2"' },
    mp3: { name: 'MP3', mimeType: 'audio/mpeg' },
    opus: { name: 'Opus', mimeType: 'audio/webm; codecs="opus"' },
    vorbis: { name: 'Vorbis', mimeType: 'audio/webm; codecs="vorbis"' },
  },
  
  // Processing settings
  DEFAULT_FPS: 30,
  MAX_FPS: 120,
  MIN_FPS: 1,
  
  DEFAULT_BITRATE: 3000, // kbps
  MAX_BITRATE: 50000, // kbps
  MIN_BITRATE: 100, // kbps
  
  // Frame extraction settings
  THUMBNAIL_TIMESTAMPS: [0.1, 0.25, 0.5, 0.75, 0.9], // Relative positions
  PREVIEW_FRAME_INTERVAL: 0.5, // seconds
  
  // Processing timeouts
  OPERATION_TIMEOUT: 30 * 60 * 1000, // 30 minutes
  FRAME_EXTRACTION_TIMEOUT: 10 * 1000, // 10 seconds
  METADATA_EXTRACTION_TIMEOUT: 5 * 1000, // 5 seconds
  
  // Memory limits
  MAX_CONCURRENT_JOBS: 3,
  MAX_FRAMES_IN_MEMORY: 100,
  
  // Performance thresholds
  PERFORMANCE_THRESHOLDS: {
    high: { framesPerSecond: 30, memoryUsage: 0.5 },
    medium: { framesPerSecond: 15, memoryUsage: 0.7 },
    low: { framesPerSecond: 5, memoryUsage: 0.9 },
  },
} as const;

export const VIDEO_ERRORS = {
  UNSUPPORTED_FORMAT: 'UNSUPPORTED_FORMAT',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  PROCESSING_FAILED: 'PROCESSING_FAILED',
  ENGINE_NOT_READY: 'ENGINE_NOT_READY',
  OPERATION_TIMEOUT: 'OPERATION_TIMEOUT',
  INSUFFICIENT_MEMORY: 'INSUFFICIENT_MEMORY',
  INVALID_OPERATION: 'INVALID_OPERATION',
  CODEC_NOT_SUPPORTED: 'CODEC_NOT_SUPPORTED',
  FRAME_EXTRACTION_FAILED: 'FRAME_EXTRACTION_FAILED',
  METADATA_EXTRACTION_FAILED: 'METADATA_EXTRACTION_FAILED',
} as const;

export const WEBCODECS_SUPPORT = {
  // Feature detection keys
  FEATURES: [
    'VideoEncoder',
    'VideoDecoder', 
    'AudioEncoder',
    'AudioDecoder',
    'VideoFrame',
    'AudioData',
    'EncodedVideoChunk',
    'EncodedAudioChunk',
  ],
  
  // Preferred codecs for WebCodecs (ordered by preference)
  PREFERRED_VIDEO_CODECS: ['avc1.42E01E', 'vp09.00.10.08', 'vp8'],
  PREFERRED_AUDIO_CODECS: ['mp4a.40.2', 'opus'],
} as const;

export const FFMPEG_PATHS = {
  CORE_JS: 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js',
  CORE_WASM: 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.wasm',
} as const;
