/**
 * Thumbnail generation module exports
 * Production-grade worker-based thumbnail generation
 */

// Core worker system
export { ThumbnailWorkerPool } from './worker-pool';

// Viewport tracking and planning
export { ViewportIndex } from './viewport-index';
export { TimelineThumbnailPlanner } from './thumbnail-planner';

// PHASE 3: Memory management system
export { ThumbnailLRUCache } from './cache';
export { BlobURLManager } from './url-manager';

// PHASE 5: Zoom/scroll management system
export { ZoomScrollManager } from './zoom-scroll-manager';

// React hooks
export { useWorkerTimelineThumbnails } from './use-worker-thumbnails';

// Types
export type {
  ThumbnailJob,
  ThumbnailResult,
  ThumbnailProgress,
  ThumbnailPriority,
  ThumbnailQuality,
  WorkerThumbnailData,
  ThumbnailGenerationOptions,
  WorkerPoolConfig,
  JobStatus,
  JobTracker
} from '@alphaedit/shared/types/thumbnail';

export type {
  ClipSegment,
  ViewportBounds,
  VisibleClipData
} from './viewport-index';

export type {
  ThumbnailPlan,
  PlanningOptions
} from './thumbnail-planner';

export type {
  CacheEntry,
  CacheConfig,
  CacheStats
} from './cache';

export type {
  URLEntry,
  URLManagerStats
} from './url-manager';

export type {
  ZoomScrollConfig,
  ActiveJobsMap
} from './zoom-scroll-manager';
