'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { AbsoluteFill, Video, staticFile } from 'remotion';
import { getVideoMetadata } from '@remotion/media-utils';
import type { MediaAsset, ThumbnailData } from '@alphaedit/shared/types/storage';
import { webStorageManager } from '@/lib/storage/web-storage-manager';

// NEW WORKER-BASED SYSTEM (Phase 2)
import { useWorkerTimelineThumbnails } from '@/lib/thumbnail/use-worker-thumbnails';

export interface TimelineClipThumbnailProps {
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
}

export interface TimelineThumbnailData {
  url: string;
  timestamp: number;
  width: number;
}

/**
 * Remotion Video Thumbnail Component
 * Renders a single frame at a specific timestamp
 */
const RemotionThumbnailComposition: React.FC<{
  src: string;
  timestamp: number;
}> = ({ src, timestamp }) => {
  return (
    <AbsoluteFill>
      <Video
        src={src}
        startFrom={Math.floor(timestamp * 60)} // Assuming 60fps
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
        }}
        muted
      />
    </AbsoluteFill>
  );
};

/**
 * Production-Grade Timeline Thumbnails (Worker-based) 
 * 
 * ✅ PHASE 2 COMPLETED - Progressive Migration Status:
 * - ✅ NEW: TimelineClipThumbnails component (worker-based)
 * - ✅ NEW: useTimelineThumbnails hook (worker-based)  
 * - ✅ MIGRATED: Viewport tracking → ViewportIndex class
 * - ✅ MIGRATED: Thumbnail planning → TimelineThumbnailPlanner  
 * - ✅ MIGRATED: Generation → Worker pool with priority queue
 * - 🔄 DEPRECATED: Legacy components marked for Phase 8 removal
 * 
 * ✅ PHASE 3 COMPLETED - Memory Management Integration:
 * - ✅ NEW: LRU cache with 256MB budget and intelligent eviction
 * - ✅ NEW: URL manager with reference counting and automatic cleanup  
 * - ✅ NEW: Enhanced IndexedDB schema with quality/tier tracking
 * - ✅ INTEGRATED: Cache + URL manager with worker system
 * 
 * ✅ PHASE 5 COMPLETED - Timeline Integration and UI/UX:
 * - ✅ NEW: Instant thumbnail generation on media drop (eliminates 3-min delay)
 * - ✅ NEW: ZoomScrollManager with debounced interactions and smart job management
 * - ✅ NEW: Smooth zoom/scroll with stable keys (no image flicker)
 * - ✅ INTEGRATED: Adaptive priority based on viewport visibility and zoom level
 * 
 * PHASE 8 CLEANUP TARGET - The following will be removed:
 * - globalThumbnailCache → Already replaced by ThumbnailLRUCache
 * - pendingRequests → Already replaced by worker job deduplication  
 * - assetVideoCache → Already replaced by worker-based blob management
 * - calculateOptimalThumbnailCount → Already replaced by TimelineThumbnailPlanner
 * - generateOptimizedThumbnail → Already replaced by thumbnail-worker.ts
 * - useRemotionTimelineThumbnails → Already replaced by useWorkerTimelineThumbnails
 * - RemotionTimelineClipThumbnails → Already replaced by TimelineClipThumbnails
 */

// LEGACY CODE - TO BE REMOVED IN PHASE 8
// Global cache and request deduplication for performance
const globalThumbnailCache = new Map<string, TimelineThumbnailData[]>();
const pendingRequests = new Map<string, Promise<TimelineThumbnailData[]>>();

// LEGACY CODE - TO BE REMOVED IN PHASE 8  
// New: Stable per-asset video cache so we don't recreate <video> or blob URLs per frame
const assetVideoCache = new Map<string, { video: HTMLVideoElement; url: string; ready: Promise<void> }>();

function getOrCreateAssetVideo(mediaAsset: MediaAsset): { video: HTMLVideoElement; url: string; ready: Promise<void> } {
	const assetId = mediaAsset.id;
	const existing = assetVideoCache.get(assetId);
	if (existing) {
		return existing;
	}

	const blob = (mediaAsset as any)?.blob as Blob | undefined;
	if (!blob) {
		throw new Error('No blob available for media asset');
	}
	const url = URL.createObjectURL(blob);
	const video = document.createElement('video');
	video.preload = 'auto';
	video.muted = true;
	video.crossOrigin = 'anonymous';

	const ready = new Promise<void>((resolve, reject) => {
		const cleanup = () => {
			video.removeEventListener('loadedmetadata', onLoaded);
			video.removeEventListener('error', onError);
		};
		const onLoaded = () => { cleanup(); resolve(); };
		const onError = () => { cleanup(); reject(new Error('Failed to load video metadata')); };
		video.addEventListener('loadedmetadata', onLoaded);
		video.addEventListener('error', onError);
		video.src = url;
	});

	const entry = { video, url, ready };
	assetVideoCache.set(assetId, entry);
	return entry;
}

function releaseAssetVideo(assetId: string) {
	const entry = assetVideoCache.get(assetId);
	if (!entry) return;
	try { entry.video.src = ''; } catch {}
	try { URL.revokeObjectURL(entry.url); } catch {}
	assetVideoCache.delete(assetId);
}

// LEGACY CODE - TO BE REMOVED IN PHASE 8
// This logic has been moved to TimelineThumbnailPlanner
/**
 * DEPRECATED: Intelligent thumbnail count calculation 
 * MIGRATED TO: packages/web/src/lib/thumbnail/thumbnail-planner.ts
 * 
 * This function is kept temporarily for backward compatibility
 * and will be removed in Phase 8 cleanup
 */
function calculateOptimalThumbnailCount(clipWidthPx: number, clipDuration: number, thumbnailWidth: number): number {
  // Industry-standard zoom levels and frame rates
  const SINGLE_FRAME_THRESHOLD = 300; // px per second where we show individual frames
  const MIN_THUMBNAILS = 1;
  const MAX_THUMBNAILS = 120; // Reasonable limit for performance (2 minutes at 60fps)
  
  // Calculate zoom level (pixels per second)
  const zoomLevel = clipWidthPx / clipDuration;
  
  // Intelligent thumbnail density based on zoom level
  let thumbnailDensity: number;
  
  if (zoomLevel >= SINGLE_FRAME_THRESHOLD) {
    // Ultra-high zoom: Show individual frames (assuming 30fps as standard)
    thumbnailDensity = Math.min(30, 60); // Cap at 60fps for performance
  } else if (zoomLevel >= 200) {
    // High zoom: 10-15 thumbnails per second
    thumbnailDensity = 12;
  } else if (zoomLevel >= 100) {
    // Medium-high zoom: 4-6 thumbnails per second
    thumbnailDensity = 5;
  } else if (zoomLevel >= 50) {
    // Medium zoom: 2-3 thumbnails per second
    thumbnailDensity = 2.5;
  } else if (zoomLevel >= 25) {
    // Low-medium zoom: 1 thumbnail per second
    thumbnailDensity = 1;
  } else {
    // Low zoom: Based on clip width to maintain visual continuity
    thumbnailDensity = Math.max(0.5, clipWidthPx / (thumbnailWidth * 2));
  }
  
  // Calculate final count with intelligent bounds
  let count = Math.ceil(clipDuration * thumbnailDensity);
  
  // Apply performance-aware limits
  count = Math.max(MIN_THUMBNAILS, Math.min(MAX_THUMBNAILS, count));
  
  // Ensure we don't exceed what can be visually useful
  const maxVisuallyUseful = Math.floor(clipWidthPx / (thumbnailWidth * 0.5)); // Allow 50% overlap
  count = Math.min(count, maxVisuallyUseful);
  
  return count;
}

// LEGACY CODE - TO BE REMOVED IN PHASE 8
// This logic has been moved to the worker thread
let cachedVideoElement: HTMLVideoElement | null = null;
let cachedVideoSrc: string | null = null;

/**
 * DEPRECATED: Optimized thumbnail generation on main thread
 * MIGRATED TO: packages/web/src/workers/thumbnail-worker.ts
 * 
 * This function is kept temporarily for fallback compatibility
 * and will be removed in Phase 8 cleanup
 */
async function generateOptimizedThumbnail(
  mediaAsset: MediaAsset, 
  timestamp: number
): Promise<ThumbnailData> {
  const { video, url, ready } = getOrCreateAssetVideo(mediaAsset);

  // Ensure video metadata is loaded exactly once
  await ready;

  // Generate thumbnail at timestamp
  const canvas = document.createElement('canvas');
  canvas.width = 80; // Standard thumbnail width
  canvas.height = 45; // 16:9 aspect ratio
  const ctx = canvas.getContext('2d')!;
  
  // Seek to timestamp with safe clamping
  const clampedTime = Math.min(
    Math.max(0, timestamp),
    Math.max(0.01, video.duration - 0.01)
  );

  if (video.currentTime !== clampedTime) {
    video.currentTime = clampedTime;
    // Wait for seek to complete
    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
    });
  }
  
  // Draw frame to canvas
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  const aspect = video.videoWidth / video.videoHeight;
  const targetAspect = canvas.width / canvas.height;
  let dw = canvas.width;
  let dh = canvas.height;
  let dx = 0;
  let dy = 0;
  
  if (aspect > targetAspect) {
    dh = Math.round(canvas.width / aspect);
    dy = Math.floor((canvas.height - dh) / 2);
  } else {
    dw = Math.round(canvas.height * aspect);
    dx = Math.floor((canvas.width - dw) / 2);
  }
  
  ctx.drawImage(video, dx, dy, dw, dh);
  
  // Convert to blob
  const thumbnailBlob = await new Promise<Blob>((resolve) => {
    canvas.toBlob((blob) => resolve(blob || new Blob()), 'image/png');
  });
  
  return {
    id: `thumb_${mediaAsset.id}_${timestamp}`,
    clipId: '',
    mediaAssetId: mediaAsset.id,
    timestamp,
    blob: thumbnailBlob,
    width: 80,
    height: 45,
    createdAt: new Date(),
  };
}

// NEW PRODUCTION-GRADE HOOK (Phase 2 Implementation)
export const useTimelineThumbnails = useWorkerTimelineThumbnails;

// LEGACY HOOK - DEPRECATED (Phase 8 Removal)  
export const useRemotionTimelineThumbnails = ({
  mediaAsset,
  clipDuration,
  startTime,
  endTime,
  clipWidthPx,
  thumbnailWidth = 80,
  onError,
}: TimelineClipThumbnailProps) => {
  const [thumbnails, setThumbnails] = useState<TimelineThumbnailData[]>([]);
  const [loading, setLoading] = useState(true);
  const [isVisible, setIsVisible] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const elementRef = useRef<HTMLDivElement>(null);

  // Intersection Observer for performance (only generate visible thumbnails)
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { rootMargin: '100px' } // Load thumbnails 100px before they become visible
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const generateThumbnails = useCallback(async () => {
    if (!mediaAsset || clipDuration <= 0 || !isVisible) {
      setLoading(false);
      return;
    }

    // Create intelligent cache key that includes zoom-aware thumbnail count
    const zoomLevel = clipWidthPx / clipDuration;
    const thumbnailCount = calculateOptimalThumbnailCount(clipWidthPx, clipDuration, thumbnailWidth);
    const cacheKey = `${mediaAsset.id}-${startTime}-${endTime}-${thumbnailWidth}-zoom${Math.round(zoomLevel)}-count${thumbnailCount}`;
    
    // Check global cache first (performance optimization)
    if (globalThumbnailCache.has(cacheKey)) {
      setThumbnails(globalThumbnailCache.get(cacheKey) || []);
      setLoading(false);
      return;
    }

    // Check if request is already pending (deduplication)
    if (pendingRequests.has(cacheKey)) {
      try {
        const cachedThumbnails = await pendingRequests.get(cacheKey);
        setThumbnails(cachedThumbnails || []);
        setLoading(false);
        return;
      } catch (error) {
        console.warn('Pending thumbnail request failed:', error);
      }
    }

    // Cancel previous generation
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    
    abortControllerRef.current = new AbortController();
    const { signal } = abortControllerRef.current;

    setLoading(true);

    // Create promise for deduplication
    const thumbnailPromise = (async (): Promise<TimelineThumbnailData[]> => {
      try {
        // Calculate number of thumbnails needed with intelligent zoom-aware logic
        const count = calculateOptimalThumbnailCount(clipWidthPx, clipDuration, thumbnailWidth);
        const interval = clipDuration / count;

        const newThumbnails: TimelineThumbnailData[] = [];

        // Batch thumbnail generation for efficiency
        const existingThumbnails = await webStorageManager.getThumbnails(mediaAsset.id);
        
        // Intelligent threshold based on zoom level for better accuracy vs performance
        let threshold: number;
        if (zoomLevel >= 300) {
          threshold = 0.033; // ~1 frame at 30fps for ultra-precise editing
        } else if (zoomLevel >= 100) {
          threshold = 0.1; // Higher precision for detailed editing
        } else {
          threshold = 0.3; // Larger threshold to reuse more thumbnails for overview
        }
        
        for (let i = 0; i < count; i++) {
          if (signal.aborted) break;

          // Intelligent timestamp calculation for better frame representation
          let timestamp: number;
          
          if (count === 1) {
            // Single thumbnail: use middle of clip
            timestamp = startTime + clipDuration / 2;
          } else if (zoomLevel >= 300) {
            // Ultra-high zoom: precise frame extraction with offset for better representation
            timestamp = startTime + (i * interval);
          } else {
            // Standard behavior: offset by half interval for better representation
            timestamp = startTime + i * interval + interval / 2;
          }
          
          // Ensure timestamp is within bounds
          timestamp = Math.min(Math.max(timestamp, startTime), endTime);
          
          // Try to reuse existing thumbnail first (major performance improvement)
          let thumbnail = existingThumbnails.find(t => Math.abs(t.timestamp - timestamp) <= threshold);
          
          if (!thumbnail) {
            try {
              // Use optimized thumbnail generation that doesn't create new video elements
              const generated = await generateOptimizedThumbnail(mediaAsset, timestamp);
              // Convert to timeline format
              const url = URL.createObjectURL(generated.blob);
              newThumbnails.push({ url, timestamp: generated.timestamp, width: thumbnailWidth });
            } catch (error) {
              console.warn(`Failed to generate thumbnail at ${timestamp}s:`, error);
              continue;
            }
          } else {
            // Create object URL for existing thumbnail blob from storage
            const url = URL.createObjectURL((thumbnail as any).blob);
            newThumbnails.push({ url, timestamp: thumbnail.timestamp, width: thumbnailWidth });
          }

          // Removed artificial delay to maximize throughput
        }

        // Cache the results globally
        globalThumbnailCache.set(cacheKey, newThumbnails);
        return newThumbnails;
      } catch (error) {
        console.error('Thumbnail generation failed:', error);
        throw error;
      }
    })();

    // Store promise for deduplication
    pendingRequests.set(cacheKey, thumbnailPromise);

    try {
      const result = await thumbnailPromise;
      if (!signal.aborted) {
        setThumbnails(result);
      }
    } catch (error) {
      if (!signal.aborted) {
        console.error('Thumbnail generation failed:', error);
        onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    } finally {
      // Clean up pending request
      pendingRequests.delete(cacheKey);
      if (!signal.aborted) {
        setLoading(false);
      }
    }
  }, [mediaAsset, clipDuration, startTime, endTime, clipWidthPx, thumbnailWidth, isVisible, onError]);

  useEffect(() => {
    generateThumbnails();

    return () => {
      // Cleanup abort controller
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      // Release per-asset cached video resources
      try { if (mediaAsset?.id) { releaseAssetVideo(mediaAsset.id); } } catch {}
    };
  }, [generateThumbnails]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Clean up all thumbnail URLs to prevent memory leaks
      thumbnails.forEach(thumb => {
        try {
          URL.revokeObjectURL(thumb.url);
        } catch (e) {
          // Ignore cleanup errors
        }
      });
    };
  }, []);

  return { thumbnails, loading, elementRef };
};

/**
 * Remotion-enhanced Timeline Clip Thumbnail Display
 * Production-grade component for displaying video clip thumbnails
 */
// NEW PRODUCTION-GRADE COMPONENT (Phase 2 Implementation)
export const TimelineClipThumbnails: React.FC<{
  mediaAsset: MediaAsset;
  clipDuration: number;
  startTime: number;
  endTime: number;
  clipWidthPx: number;
  style?: React.CSSProperties;
  className?: string;
  priority?: 'high' | 'medium' | 'low';
  progressive?: boolean;
}> = ({
  mediaAsset,
  clipDuration,
  startTime,
  endTime,
  clipWidthPx,
  style,
  className,
  priority = 'medium',
  progressive = true,
}) => {
  const { thumbnails, loading, progress, elementRef, stats } = useWorkerTimelineThumbnails({
    mediaAsset,
    clipDuration,
    startTime,
    endTime,
    clipWidthPx,
    priority,
    progressive,
    // PHASE 5: Zoom/scroll integration
    zoomLevel: clipWidthPx / clipDuration, // Calculate zoom level from pixels per second
    onZoomChange: (newZoom) => {
      // Optional: Add zoom change callback for external components
      if (process.env.NODE_ENV === 'development') {
        console.log(`Clip ${mediaAsset.id} zoom changed to ${newZoom}`);
      }
    },
    onViewportChange: () => {
      // Optional: Add viewport change callback for external components
      if (process.env.NODE_ENV === 'development') {
        console.log(`Clip ${mediaAsset.id} viewport changed`);
      }
    }
  });

  if (loading) {
    return (
      <div 
        ref={elementRef}
        style={{ 
          width: '100%', 
          height: '100%', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.1)',
          color: '#fff',
          fontSize: '11px',
          fontWeight: 500,
          borderRadius: '4px',
          ...style 
        }}
        className={className}
      >
        Generating... {Math.round(progress * 100)}%
      </div>
    );
  }

  if (thumbnails.length === 0) {
    return (
      <div 
        ref={elementRef}
        style={{ 
          width: '100%', 
          height: '100%', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.1)',
          color: '#fff',
          fontSize: '16px',
          borderRadius: '4px',
          ...style 
        }}
        className={className}
      >
        📹
      </div>
    );
  }

  return (
    <div 
      ref={elementRef}
      style={{ 
        width: '100%', 
        height: '100%', 
        display: 'flex',
        overflow: 'hidden',
        ...style 
      }}
      className={className}
    >
      {thumbnails.map((thumbnail, index) => (
        <img
          key={`${mediaAsset.id}-${thumbnail.timestamp}-${index}`}
          src={thumbnail.url}
          alt={`Thumbnail at ${thumbnail.timestamp.toFixed(1)}s`}
          style={{
            width: `${thumbnail.width}px`,
            height: '100%',
            objectFit: 'cover',
            flex: '0 0 auto',
            borderRight: index < thumbnails.length - 1 ? '1px solid rgba(255,255,255,0.2)' : 'none',
            opacity: 1,
            filter: 'contrast(1.1) brightness(1.05)', // Enhance visibility slightly
          }}
          loading="lazy"
          onError={() => {
            console.warn('Thumbnail image failed to load:', thumbnail.url);
          }}
        />
      ))}
      {/* Development stats (remove in production) */}
      {process.env.NODE_ENV === 'development' && stats && (
        <div style={{
          position: 'absolute',
          top: 0,
          right: 0,
          background: 'rgba(0,0,0,0.8)',
          color: 'white',
          fontSize: '9px',
          padding: '2px 4px',
          borderRadius: '2px',
          maxWidth: '120px',
          lineHeight: '1.2'
        }}>
          <div>Jobs: {stats.activeJobs}</div>
          {stats.cacheStats && (
            <div>Hit: {Math.round(stats.cacheStats.hitRate * 100)}%</div>
          )}
          {stats.zoomScrollStats && (
            <div>Z: {Math.round(stats.zoomScrollStats.lastZoomLevel)}</div>
          )}
        </div>
      )}
    </div>
  );
};

// LEGACY COMPONENT - DEPRECATED (Phase 8 Removal)
export const RemotionTimelineClipThumbnails: React.FC<{
  mediaAsset: MediaAsset;
  clipDuration: number;
  startTime: number;
  endTime: number;
  clipWidthPx: number;
  style?: React.CSSProperties;
  className?: string;
}> = ({
  mediaAsset,
  clipDuration,
  startTime,
  endTime,
  clipWidthPx,
  style,
  className,
}) => {
  const { thumbnails, loading, elementRef } = useRemotionTimelineThumbnails({
    mediaAsset,
    clipDuration,
    startTime,
    endTime,
    clipWidthPx,
  });

  if (loading) {
    return (
      <div 
        ref={elementRef}
        style={{ 
          width: '100%', 
          height: '100%', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.1)',
          color: '#fff',
          fontSize: '11px',
          fontWeight: 500,
          borderRadius: '4px',
          ...style 
        }}
        className={className}
      >
        Generating...
      </div>
    );
  }

  if (thumbnails.length === 0) {
    return (
      <div 
        ref={elementRef}
        style={{ 
          width: '100%', 
          height: '100%', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.1)',
          color: '#fff',
          fontSize: '16px',
          borderRadius: '4px',
          ...style 
        }}
        className={className}
      >
        📹
      </div>
    );
  }

  return (
    <div 
      ref={elementRef}
      style={{ 
        width: '100%', 
        height: '100%', 
        display: 'flex',
        overflow: 'hidden',
        ...style 
      }}
      className={className}
    >
      {thumbnails.map((thumbnail, index) => (
        <img
          key={`${mediaAsset.id}-${thumbnail.timestamp}-${index}`}
          src={thumbnail.url}
          alt={`Thumbnail at ${thumbnail.timestamp.toFixed(1)}s`}
          style={{
            width: `${thumbnail.width}px`,
            height: '100%',
            objectFit: 'cover',
            flex: '0 0 auto',
            borderRight: index < thumbnails.length - 1 ? '1px solid rgba(255,255,255,0.2)' : 'none',
            opacity: 1,
            filter: 'contrast(1.1) brightness(1.05)', // Enhance visibility slightly
          }}
          loading="lazy"
          onError={() => {
            console.warn('Thumbnail image failed to load:', thumbnail.url);
          }}
        />
      ))}
    </div>
  );
};
