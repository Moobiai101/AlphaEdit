/**
 * Worker-Based Timeline Thumbnails Hook
 * Replaces main-thread generation with production-grade worker pool
 * Progressively removes old code from remotion-timeline-thumbnails.tsx
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import type { MediaAsset } from '@alphaedit/shared/types/storage';
import type { 
  ThumbnailJob, 
  ThumbnailResult, 
  ThumbnailProgress,
  ThumbnailPriority 
} from '@alphaedit/shared/types/thumbnail';
import { ThumbnailWorkerPool } from './worker-pool';
import { ViewportIndex, type ClipSegment } from './viewport-index';
import { TimelineThumbnailPlanner, type ThumbnailPlan } from './thumbnail-planner';
// PHASE 3: Memory management integration
import { ThumbnailLRUCache } from './cache';
import { BlobURLManager } from './url-manager';
// PHASE 5: Zoom/scroll management integration
import { ZoomScrollManager } from './zoom-scroll-manager';

// Reuse the existing interface for backward compatibility
export interface TimelineThumbnailData {
  url: string;
  timestamp: number;
  width: number;
}

export interface WorkerThumbnailProps {
  /** Media asset for the clip */
  mediaAsset: MediaAsset;
  /** Clip duration in seconds */
  clipDuration: number;
  /** Timeline start time */
  startTime: number;
  /** Timeline end time */
  endTime: number;
  /** Width of the clip container in pixels */
  clipWidthPx: number;
  /** Desired thumbnail width in pixels */
  thumbnailWidth?: number;
  /** Error handler */
  onError?: (error: Error) => void;
  /** Priority for this clip */
  priority?: ThumbnailPriority;
  /** Enable progressive loading (low-res first) */
  progressive?: boolean;
  // PHASE 5: Zoom/scroll integration
  /** Current zoom level for adaptive quality */
  zoomLevel?: number;
  /** Callback when zoom level changes */
  onZoomChange?: (zoomLevel: number) => void;
  /** Callback when viewport changes */
  onViewportChange?: () => void;
}

// Shared instances (singleton pattern from existing global cache)
let workerPool: ThumbnailWorkerPool | null = null;
let viewportIndex: ViewportIndex | null = null;
// PHASE 3: Memory management singletons
let lruCache: ThumbnailLRUCache | null = null;
let urlManager: BlobURLManager | null = null;
// PHASE 5: Zoom/scroll management singleton
let zoomScrollManager: ZoomScrollManager | null = null;

/**
 * Initialize shared resources (replaces global cache pattern)
 */
function initializeSharedResources(): {
  pool: ThumbnailWorkerPool;
  viewport: ViewportIndex;
  cache: ThumbnailLRUCache;
  urlManager: BlobURLManager;
  zoomScrollManager: ZoomScrollManager;
} {
  if (!workerPool) {
    workerPool = new ThumbnailWorkerPool();
    console.log('Thumbnail worker pool initialized');
  }

  // PHASE 3: Initialize memory management
  if (!lruCache) {
    lruCache = new ThumbnailLRUCache({
      maxSizeBytes: 128 * 1024 * 1024, // 128MB cache
      maxEntries: 500, // Max 500 thumbnail entries
      defaultTTL: 15 * 60 * 1000 // 15 minute TTL
    });
    console.log('Thumbnail LRU cache initialized');
  }

  if (!urlManager) {
    urlManager = new BlobURLManager(3 * 60 * 1000); // 3 minute cleanup interval
    console.log('Blob URL manager initialized');
  }

  if (!viewportIndex) {
    viewportIndex = new ViewportIndex(200, (visibleClips) => {
      // Handle visibility changes by creating thumbnail plans
      if (visibleClips.length > 0) {
        const plans = TimelineThumbnailPlanner.createPlansForVisibleClips(
          visibleClips,
          { progressive: true, adaptive: true }
        );
        
        // Submit high-priority plans to worker pool
        for (const plan of plans) {
          if (plan.priority === 'high') {
            submitThumbnailPlan(plan);
          }
        }
      }
    });
    console.log('Viewport index initialized');
  }

  // PHASE 5: Initialize zoom/scroll manager
  if (!zoomScrollManager && workerPool && viewportIndex) {
    zoomScrollManager = new ZoomScrollManager(
      workerPool,
      viewportIndex, 
      TimelineThumbnailPlanner,
      {
        debounceMs: 150,
        cancelThreshold: 2.0,
        reprioritizeThreshold: 1.5
      }
    );
    console.log('Zoom/scroll manager initialized');
  }

  return { 
    pool: workerPool, 
    viewport: viewportIndex,
    cache: lruCache,
    urlManager: urlManager,
    zoomScrollManager: zoomScrollManager!
  };
}

/**
 * Submit thumbnail plan to worker pool
 */
async function submitThumbnailPlan(plan: ThumbnailPlan): Promise<string> {
  if (!workerPool) {
    throw new Error('Worker pool not initialized');
  }

  // Production-grade job deduplication
  const jobSignature = generateJobSignature(plan);
  
  // Check if identical job is already being processed
  if (isJobAlreadyActive(jobSignature)) {
    console.log(`Skipping duplicate job for ${plan.mediaAssetId} (signature: ${jobSignature.substring(0, 20)}...)`);
    
    // Return existing promise if available
    const existingPromise = activeJobRequests.get(jobSignature);
    if (existingPromise) {
      return await existingPromise;
    }
    
    // Generate a placeholder job ID for UI consistency
    return `duplicate_${Date.now()}`;
  }

  // Mark job as active for deduplication
  jobDeduplicationKeys.add(jobSignature);

  // Get media asset blob data from storage manager
  const mediaAsset = getMediaAssetFromCache(plan.mediaAssetId);
  if (!mediaAsset) {
    jobDeduplicationKeys.delete(jobSignature);
    throw new Error(`Media asset ${plan.mediaAssetId} not found`);
  }

  // Create job submission promise for deduplication
  const jobPromise = (async () => {
    try {
      // Get the blob data using the storage manager's getBlob method
      let blob: Blob;
      try {
        // Import webStorageManager to access the getBlob method
        const { webStorageManager } = await import('../storage/web-storage-manager');
        blob = await (webStorageManager as any).getBlob(mediaAsset.localPath);
        
        if (!blob) {
          throw new Error(`No blob data retrieved for media asset ${plan.mediaAssetId}`);
        }
      } catch (error) {
        console.error(`Failed to get blob for media asset ${plan.mediaAssetId}:`, error);
        throw new Error(`No blob available for media asset ${plan.mediaAssetId}: ${error}`);
      }

      const job: ThumbnailJob = {
        id: `${plan.clipId}_${plan.quality}_${Date.now()}`,
        mediaAssetId: plan.mediaAssetId,
        timestamps: plan.timestamps,
        targetSize: plan.targetSize,
        quality: plan.quality,
        priority: plan.priority,
        zoomLevel: plan.zoomLevel,
        clipRange: {
          startTime: Math.min(...plan.timestamps),
          endTime: Math.max(...plan.timestamps)
        },
        blobData: blob // Transfer blob to worker
      };

      const jobId = await workerPool.submitJob(job);
      
      // Clean up deduplication tracking after job completes
      setTimeout(() => {
        jobDeduplicationKeys.delete(jobSignature);
        activeJobRequests.delete(jobSignature);
      }, 30000); // Clean up after 30 seconds
      
      return jobId;
      
    } catch (error) {
      // Clean up on error
      jobDeduplicationKeys.delete(jobSignature);
      activeJobRequests.delete(jobSignature);
      throw error;
    }
  })();

  // Store promise for deduplication
  activeJobRequests.set(jobSignature, jobPromise);
  
  return await jobPromise;
}

// Production-grade job deduplication and caching system
const mediaAssetCache = new Map<string, MediaAsset>();
const activeJobRequests = new Map<string, Promise<string>>(); // Prevent duplicate job submissions
const jobDeduplicationKeys = new Set<string>(); // Track unique job signatures

function getMediaAssetFromCache(mediaAssetId: string): MediaAsset | null {
  return mediaAssetCache.get(mediaAssetId) || null;
}

function cacheMediaAsset(asset: MediaAsset): void {
  mediaAssetCache.set(asset.id, asset);
}

/**
 * Generate unique job signature for deduplication
 */
function generateJobSignature(plan: ThumbnailPlan): string {
  const timestampHash = plan.timestamps.sort().join(',');
  const sizeHash = `${plan.targetSize.width}x${plan.targetSize.height}`;
  return `${plan.mediaAssetId}_${plan.quality}_${sizeHash}_${timestampHash}`;
}

/**
 * Check if job is already being processed
 */
function isJobAlreadyActive(signature: string): boolean {
  return jobDeduplicationKeys.has(signature) || activeJobRequests.has(signature);
}

/**
 * Worker-based thumbnail hook (replaces useRemotionTimelineThumbnails)
 */
export const useWorkerTimelineThumbnails = ({
  mediaAsset,
  clipDuration,
  startTime,
  endTime,
  clipWidthPx,
  thumbnailWidth = 80,
  onError,
  priority = 'medium',
  progressive = true,
  // PHASE 5: Zoom/scroll integration
  zoomLevel = 100,
  onZoomChange,
  onViewportChange
}: WorkerThumbnailProps) => {
  const [thumbnails, setThumbnails] = useState<TimelineThumbnailData[]>([]);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const elementRef = useRef<HTMLDivElement>(null);
  const jobIdsRef = useRef<Set<string>>(new Set());
  const clipIdRef = useRef<string>(`clip_${mediaAsset.id}_${startTime}_${endTime}`);

  // Cache media asset
  useEffect(() => {
    if (mediaAsset) {
      cacheMediaAsset(mediaAsset);
    }
  }, [mediaAsset]);

  // Initialize shared resources (client-side only to prevent SSR issues)
  const { pool, viewport, cache, urlManager, zoomScrollManager } = typeof window !== 'undefined' 
    ? initializeSharedResources() 
    : { pool: null, viewport: null, cache: null, urlManager: null, zoomScrollManager: null };

  // Setup viewport tracking (replaces existing intersection observer)
  useEffect(() => {
    if (typeof window === 'undefined') return; // Prevent SSR issues
    const element = elementRef.current;
    if (!element || !viewport) return;

    const segment: ClipSegment = {
      mediaAssetId: mediaAsset.id,
      clipId: clipIdRef.current,
      startTime,
      endTime,
      clipWidthPx,
      zoomLevel: clipWidthPx / clipDuration,
      priority
    };

    viewport.observeClipElement(element, segment);

    return () => {
      viewport.unobserveClipElement(element);
    };
  }, [mediaAsset.id, startTime, endTime, clipWidthPx, clipDuration, priority, viewport]);

  // Setup worker pool event listeners
  useEffect(() => {
    if (typeof window === 'undefined') return; // Prevent SSR issues
    if (!pool) return;

    const handleResult = (result: ThumbnailResult) => {
      // Check if this result belongs to our clip
      if (result.mediaAssetId === mediaAsset.id && jobIdsRef.current.has(result.jobId)) {
        const newThumbnails: TimelineThumbnailData[] = [];

        for (const frame of result.frames) {
          if (!frame.blob) continue;

          // PHASE 3: Check LRU cache first to avoid duplicate URLs
          const cachedEntry = cache.get(
            mediaAsset.id,
            frame.timestamp,
            'medium', // TODO: Get from job metadata
            'medium'  // TODO: Get from job metadata
          );

          if (cachedEntry) {
            // Use cached URL and update access
            newThumbnails.push({
              url: cachedEntry.url,
              timestamp: frame.timestamp,
              width: frame.width
            });
          } else {
            // Create new URL through URL manager
            const url = urlManager.createURL(
              frame.blob,
              mediaAsset.id,
              frame.timestamp,
              { jobId: result.jobId }
            );

            // Cache the thumbnail with URL
            cache.set(
              mediaAsset.id,
              frame.timestamp,
              'medium', // TODO: Get from job metadata
              'medium', // TODO: Get from job metadata  
              frame.blob,
              frame.width,
              frame.height
            );

            newThumbnails.push({
              url,
              timestamp: frame.timestamp,
              width: frame.width
            });
          }
        }

        setThumbnails(prev => {
          // Merge with existing thumbnails, removing duplicates
          const merged = [...prev];
          for (const newThumb of newThumbnails) {
            const existingIndex = merged.findIndex(
              t => Math.abs(t.timestamp - newThumb.timestamp) < 0.1
            );
            if (existingIndex >= 0) {
              // Remove reference to old URL
              urlManager.removeRef(merged[existingIndex].url);
              merged[existingIndex] = newThumb;
            } else {
              merged.push(newThumb);
            }
          }
          return merged.sort((a, b) => a.timestamp - b.timestamp);
        });

        setLoading(false);
        jobIdsRef.current.delete(result.jobId);
      }
    };

    const handleProgress = (progressData: ThumbnailProgress) => {
      if (jobIdsRef.current.has(progressData.jobId)) {
        setProgress(progressData.completed / progressData.total);
      }
    };

    const handleError = (errorData: { jobId: string; error: string }) => {
      if (jobIdsRef.current.has(errorData.jobId)) {
        console.error('Thumbnail generation error:', errorData.error);
        onError?.(new Error(errorData.error));
        jobIdsRef.current.delete(errorData.jobId);
        setLoading(false);
      }
    };

    pool.on('result', handleResult);
    pool.on('progress', handleProgress);
    pool.on('error', handleError);

    return () => {
      pool.off('result', handleResult);
      pool.off('progress', handleProgress);  
      pool.off('error', handleError);
    };
  }, [pool, mediaAsset.id, onError]);

  // Generate thumbnails when parameters change
  const generateThumbnails = useCallback(async () => {
    if (typeof window === 'undefined') return; // Prevent SSR issues
    if (!mediaAsset || clipDuration <= 0) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setProgress(0);

      // Create clip segment for planning
      const segment: ClipSegment = {
        mediaAssetId: mediaAsset.id,
        clipId: clipIdRef.current,
        startTime,
        endTime, 
        clipWidthPx,
        zoomLevel: clipWidthPx / clipDuration,
        priority
      };

      // Create thumbnail plans using the planner
      const plans = TimelineThumbnailPlanner.createPlansForVisibleClips(
        [{
          segment,
          visibleStartTime: startTime,
          visibleEndTime: endTime,
          visibilityRatio: 1.0,
          intersectionRatio: 1.0
        }],
        { progressive, adaptive: true }
      );

      // Submit jobs to worker pool
      for (const plan of plans) {
        try {
          const jobId = await submitThumbnailPlan(plan);
          jobIdsRef.current.add(jobId);
        } catch (error) {
          console.error('Failed to submit thumbnail plan:', error);
          onError?.(error instanceof Error ? error : new Error(String(error)));
        }
      }

      if (jobIdsRef.current.size === 0) {
        setLoading(false);
      }

    } catch (error) {
      console.error('Thumbnail generation setup failed:', error);
      onError?.(error instanceof Error ? error : new Error(String(error)));
      setLoading(false);
    }
  }, [mediaAsset, clipDuration, startTime, endTime, clipWidthPx, priority, progressive, onError]);

  // Trigger generation on mount and parameter changes
  useEffect(() => {
    generateThumbnails();
  }, [generateThumbnails]);

  // PHASE 5.3: Handle zoom level changes
  useEffect(() => {
    if (zoomScrollManager && typeof zoomLevel === 'number') {
      zoomScrollManager.onZoomChange(zoomLevel);
    }
    
    // Call external callback if provided
    onZoomChange?.(zoomLevel);
  }, [zoomLevel, zoomScrollManager, onZoomChange]);

  // PHASE 5.3: Handle viewport changes
  useEffect(() => {
    if (zoomScrollManager) {
      zoomScrollManager.onViewportChange();
    }
    
    // Call external callback if provided
    onViewportChange?.();
  }, [clipWidthPx, startTime, endTime, zoomScrollManager, onViewportChange]); // Viewport changes when these change

  // Cleanup on unmount (PHASE 3: Enhanced with URL manager)
  useEffect(() => {
    return () => {
      // PHASE 3: Use URL manager for proper cleanup
      thumbnails.forEach(thumb => {
        urlManager?.removeRef(thumb.url);
      });

      // Cancel any pending jobs
      for (const jobId of jobIdsRef.current) {
        pool?.cancelJob(jobId, 'Component unmounted');
      }
      jobIdsRef.current.clear();
    };
  }, []); // Run once on unmount

  return { 
    thumbnails, 
    loading, 
    progress, 
    elementRef,
    stats: {
      activeJobs: jobIdsRef.current.size,
      poolStats: pool?.getStats() || null,
      // PHASE 3: Cache and URL manager stats
      cacheStats: cache?.getStats() || null,
      urlStats: urlManager?.getStats() || null,
      // PHASE 5: Zoom/scroll manager stats
      zoomScrollStats: zoomScrollManager?.getStats() || null
    }
  };
};
