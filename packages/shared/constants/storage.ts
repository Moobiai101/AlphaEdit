/**
 * Shared storage constants for AlphaEdit
 * Used across web (IndexedDB) and Android (Room) implementations
 */

/**
 * DB Versioning Automation
 *
 * - When you change the DB schema (add/remove tables/indexes),
 *   append the new version (previous + 1) to WEB_DB_VERSION_HISTORY.
 * - The current version is always the last element in the array.
 * - This prevents accidental downgrades and makes version bumps auditable.
 * - Used by all Dexie/IndexedDB code.
 */
export const WEB_DB_VERSION_HISTORY = [
  1, // Initial version
  2, // First migration
  3,  // (example) Add text overlays, effects, etc.
  4, // added index for text elements
  5, // Comprehensive schema migration system
  6, // Add comprehensive overlay system with all overlay types
  7, // PHASE 3: Enhanced thumbnail schema with quality tiers, size tiers, and worker tracking
];

export const STORAGE_CONSTANTS = {
  // Database versions
  WEB_DB_VERSION: WEB_DB_VERSION_HISTORY[WEB_DB_VERSION_HISTORY.length - 1],
  ANDROID_DB_VERSION: 3,
  
  // Database names
  WEB_DB_NAME: 'alphaedit_web_db',
  ANDROID_DB_NAME: 'alphaedit_android_db',
  
  // File size limits (in bytes)
  MAX_FILE_SIZE: 2 * 1024 * 1024 * 1024, // 2GB per file
  MAX_TOTAL_STORAGE: 10 * 1024 * 1024 * 1024, // 10GB total storage
  MAX_PROJECT_SIZE: 5 * 1024 * 1024 * 1024, // 5GB per project
  
  // Thumbnail configuration
  THUMBNAIL_WIDTH: 160,
  THUMBNAIL_HEIGHT: 90,
  THUMBNAIL_QUALITY: 0.8,
  MAX_THUMBNAILS_PER_CLIP: 50,
  
  // Waveform configuration
  WAVEFORM_SAMPLE_RATE: 8000, // Downsampled for visualization
  WAVEFORM_PEAKS_COUNT: 1000, // Number of peaks for timeline display
  
  // Auto-save configuration
  AUTO_SAVE_INTERVAL: 30000, // 30 seconds
  MAX_AUTO_SAVES: 10, // Keep last 10 auto-saves
  
  // Sync configuration
  SYNC_BATCH_SIZE: 5, // Number of items to sync in one batch
  SYNC_RETRY_DELAY: 5000, // 5 seconds
  SYNC_MAX_RETRIES: 3,
  
  // Cache configuration
  MEMORY_CACHE_SIZE: 100, // Number of items to keep in memory
  CACHE_EXPIRY_TIME: 3600000, // 1 hour in milliseconds
  
  // Cleanup configuration
  CLEANUP_THRESHOLD: 0.9, // Start cleanup when 90% full
  CLEANUP_TARGET: 0.7, // Clean up to 70% usage
  OLD_FILE_THRESHOLD: 7 * 24 * 60 * 60 * 1000, // 7 days
  
  // Processing configuration
  CHUNK_SIZE: 1024 * 1024, // 1MB chunks for processing
  MAX_CONCURRENT_OPERATIONS: 3,
  
  // Performance thresholds
  LARGE_FILE_THRESHOLD: 100 * 1024 * 1024, // 100MB
  SLOW_OPERATION_THRESHOLD: 5000, // 5 seconds
} as const;

export const STORAGE_ERRORS = {
  // Generic errors
  STORAGE_FULL: 'STORAGE_FULL',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  INVALID_FILE_TYPE: 'INVALID_FILE_TYPE',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  
  // Database errors
  DB_OPEN_FAILED: 'DB_OPEN_FAILED',
  DB_VERSION_ERROR: 'DB_VERSION_ERROR',
  DB_TRANSACTION_FAILED: 'DB_TRANSACTION_FAILED',
  DB_QUOTA_EXCEEDED: 'DB_QUOTA_EXCEEDED',
  
  // File system errors
  FILE_NOT_FOUND: 'FILE_NOT_FOUND',
  FILE_CORRUPT: 'FILE_CORRUPT',
  FILE_ACCESS_DENIED: 'FILE_ACCESS_DENIED',
  DIRECTORY_NOT_FOUND: 'DIRECTORY_NOT_FOUND',
  
  // Sync errors
  SYNC_FAILED: 'SYNC_FAILED',
  SYNC_CONFLICT: 'SYNC_CONFLICT',
  NETWORK_ERROR: 'NETWORK_ERROR',
  SERVER_ERROR: 'SERVER_ERROR',
  
  // Processing errors
  THUMBNAIL_GENERATION_FAILED: 'THUMBNAIL_GENERATION_FAILED',
  WAVEFORM_GENERATION_FAILED: 'WAVEFORM_GENERATION_FAILED',
  COMPRESSION_FAILED: 'COMPRESSION_FAILED',
  DECOMPRESSION_FAILED: 'DECOMPRESSION_FAILED',
} as const;

export const MIME_TYPES = {
  VIDEO: [
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/avi',
    'video/mov',
    'video/wmv',
    'video/flv',
    'video/mkv',
    'video/3gp',
    'video/m4v',
    'video/quicktime'
  ],
  AUDIO: [
    'audio/mp3',
    'audio/mpeg',
    'audio/wav',
    'audio/ogg',
    'audio/aac',
    'audio/flac',
    'audio/m4a',
    'audio/wma',
    'audio/opus',
    'audio/webm'
  ],
  IMAGE: [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/bmp',
    'image/webp',
    'image/svg+xml',
    'image/tiff',
    'image/ico'
  ]
} as const;

export const FILE_EXTENSIONS = {
  VIDEO: [
    '.mp4', '.webm', '.ogg', '.avi', '.mov', '.wmv', 
    '.flv', '.mkv', '.3gp', '.m4v', '.qt'
  ],
  AUDIO: [
    '.mp3', '.wav', '.ogg', '.aac', '.flac', '.m4a', 
    '.wma', '.opus', '.webm'
  ],
  IMAGE: [
    '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', 
    '.svg', '.tiff', '.ico'
  ]
} as const;

export const STORAGE_PATHS = {
  // Web paths (IndexedDB object stores)
  WEB: {
    MEDIA_ASSETS: 'mediaAssets',
    PROJECT_CACHE: 'projectCache',
    THUMBNAILS: 'thumbnails',
    WAVEFORMS: 'waveforms',
    PROCESSED_CHUNKS: 'processedChunks',
    AUTO_SAVES: 'autoSaves',
  },
  
  // Android paths (relative to app internal storage)
  ANDROID: {
    MEDIA_DIRECTORY: 'media',
    THUMBNAILS_DIRECTORY: 'thumbnails',
    WAVEFORMS_DIRECTORY: 'waveforms',
    CHUNKS_DIRECTORY: 'chunks',
    CACHE_DIRECTORY: 'cache',
    TEMP_DIRECTORY: 'temp',
  }
} as const;

export const SYNC_PRIORITIES = {
  CRITICAL: 1000,  // Conflicts, failures
  HIGH: 500,       // Recent changes, user-initiated
  MEDIUM: 100,     // Regular sync
  LOW: 50,         // Background optimization
  VERY_LOW: 10     // Thumbnails, metadata
} as const;

export const PERFORMANCE_THRESHOLDS = {
  // Operation time thresholds (in milliseconds)
  FAST_OPERATION: 100,
  NORMAL_OPERATION: 1000,
  SLOW_OPERATION: 5000,
  VERY_SLOW_OPERATION: 10000,
  
  // File size thresholds (in bytes)
  SMALL_FILE: 1024 * 1024,      // 1MB
  MEDIUM_FILE: 10 * 1024 * 1024, // 10MB
  LARGE_FILE: 100 * 1024 * 1024, // 100MB
  HUGE_FILE: 1024 * 1024 * 1024,  // 1GB
  
  // Memory usage thresholds
  LOW_MEMORY: 0.5,    // 50% of available memory
  HIGH_MEMORY: 0.8,   // 80% of available memory
  CRITICAL_MEMORY: 0.95, // 95% of available memory
} as const;

export const DEFAULT_PROJECT_SETTINGS = {
  resolution: {
    width: 1920,
    height: 1080
  },
  frameRate: 30,
  duration: 60,
  audioSampleRate: 48000,
  backgroundColor: '#000000'
} as const;

export const DEFAULT_TIMELINE_SETTINGS = {
  trackHeight: 60,
  minimumClipDuration: 0.1, // 100ms
  snapThreshold: 10, // pixels
  zoomLevels: [0.1, 0.25, 0.5, 1, 2, 4, 8, 16],
  defaultZoom: 1
} as const;

export const COMPRESSION_SETTINGS = {
  ENABLED: true,
  ALGORITHM: 'gzip',
  LEVEL: 6, // Compression level (1-9)
  MIN_SIZE: 1024, // Don't compress files smaller than 1KB
  MAX_SIZE: 10 * 1024 * 1024 // Don't compress files larger than 10MB
} as const;
