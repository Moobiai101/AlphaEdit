/**
 * Production-Grade Thumbnail Worker Types
 * Extends existing ThumbnailData interface with worker-specific types
 */

import type { ThumbnailData } from './storage';

export type ThumbnailPriority = 'high' | 'medium' | 'low';
export type ThumbnailQuality = 'low' | 'medium' | 'high';
export type ThumbnailSizeTier = 'small' | 'medium' | 'large';

/**
 * Job specification for thumbnail worker
 */
export interface ThumbnailJob {
  id: string;
  mediaAssetId: string;
  timestamps: number[]; // Array of timestamps to generate
  targetSize: {
    width: number;
    height: number;
  };
  quality: ThumbnailQuality;
  priority: ThumbnailPriority;
  zoomLevel: number; // Current timeline zoom level
  clipRange: {
    startTime: number;
    endTime: number;
  };
  // Worker-specific payload
  blobData?: Blob; // Video/image data transferred to worker
  blobUrl?: string; // Alternative: URL for worker to fetch
}

/**
 * Result from thumbnail worker
 */
export interface ThumbnailResult {
  jobId: string;
  mediaAssetId: string;
  frames: ThumbnailFrame[];
  completed: boolean;
  error?: string;
}

export interface ThumbnailFrame {
  timestamp: number;
  blob?: Blob; // Generated thumbnail blob
  imageData?: ImageData; // Raw image data (for transfer)
  width: number;
  height: number;
}

/**
 * Progress updates from worker
 */
export interface ThumbnailProgress {
  jobId: string;
  completed: number;
  total: number;
  currentTimestamp: number;
  estimatedTimeRemaining?: number; // in milliseconds
}

/**
 * Worker command types
 */
export type WorkerCommand = 
  | { type: 'start'; job: ThumbnailJob }
  | { type: 'cancel'; jobId: string }
  | { type: 'pause'; jobId: string }
  | { type: 'resume'; jobId: string }
  | { type: 'priority_change'; jobId: string; newPriority: ThumbnailPriority };

/**
 * Worker event types  
 */
export type WorkerEvent =
  | { type: 'progress'; data: ThumbnailProgress }
  | { type: 'result'; data: ThumbnailResult }
  | { type: 'error'; jobId: string; error: string }
  | { type: 'ready' }
  | { type: 'job_started'; jobId: string }
  | { type: 'job_completed'; jobId: string }
  | { type: 'job_cancelled'; jobId: string };

/**
 * Worker message protocol
 */
export interface WorkerMessage {
  id: string; // Message ID for correlation
  command?: WorkerCommand;
  event?: WorkerEvent;
  timestamp: number;
}

/**
 * Extended ThumbnailData with worker-specific fields
 * Reuses existing ThumbnailData interface
 */
export interface WorkerThumbnailData extends ThumbnailData {
  qualityTier?: ThumbnailQuality;
  sizeTier?: ThumbnailSizeTier;
  zoomBucket?: string; // For zoom-level based caching
  generatedByWorker: boolean;
}

/**
 * Thumbnail generation options
 */
export interface ThumbnailGenerationOptions {
  priority: ThumbnailPriority;
  quality: ThumbnailQuality;
  progressive: boolean; // Generate low-res first, then high-res
  viewport: boolean; // Only generate for visible/near-visible areas
  adaptive: boolean; // Adapt quality based on zoom level
}

/**
 * Worker pool configuration
 */
export interface WorkerPoolConfig {
  maxWorkers: number;
  workerScript: string;
  timeout: number; // Job timeout in milliseconds
  retries: number; // Max retry attempts
  priority: {
    high: number; // Max concurrent high-priority jobs
    medium: number;
    low: number;
  };
}

/**
 * Job status tracking
 */
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface JobTracker {
  id: string;
  job: ThumbnailJob;
  status: JobStatus;
  startTime?: number;
  endTime?: number;
  retryCount: number;
  workerId?: string;
  result?: ThumbnailResult;
  error?: string;
}
