/**
 * Production-Grade Thumbnail Worker
 * Offloads thumbnail generation from main thread
 * Reuses existing thumbnail generation logic from web-storage-manager.ts
 */

import type {
  WorkerMessage,
  WorkerCommand,
  WorkerEvent,
  ThumbnailJob,
  ThumbnailResult,
  ThumbnailProgress,
  ThumbnailFrame
} from '@alphaedit/shared/types/thumbnail';
import { createDemuxer, buildVideoDecoderConfig, type DemuxBatch } from '../lib/video/mp4-demuxer';
import { createVideoDecoderConfig } from '../lib/video/webcodecs-capabilities';

// Worker-compatible constants (reusing from storage constants)
const THUMBNAIL_WIDTH = 160;
const THUMBNAIL_HEIGHT = 90;
const THUMBNAIL_QUALITY = 0.8;

/**
 * Worker state management with circuit breaker
 */
interface WorkerState {
  activeJobs: Map<string, ThumbnailJob>;
  cancelled: Set<string>;
  paused: Set<string>;
  failedJobs: Map<string, number>; // Track failure count per job
  circuitBreakerOpen: boolean;
  lastFailureTime: number;
}

// Circuit breaker configuration
const MAX_FAILURES_PER_JOB = 3;
const CIRCUIT_BREAKER_TIMEOUT = 30000; // 30 seconds
const MAX_CONCURRENT_JOBS = 2; // Limit concurrent processing

const state: WorkerState = {
  activeJobs: new Map(),
  cancelled: new Set(),
  paused: new Set(),
  failedJobs: new Map(),
  circuitBreakerOpen: false,
  lastFailureTime: 0
};

/**
 * Send event to main thread
 */
function sendEvent(event: WorkerEvent): void {
  const message: WorkerMessage = {
    id: generateId(),
    event,
    timestamp: Date.now()
  };
  self.postMessage(message);
}

/**
 * Generate unique ID (reusing pattern from storage utils)
 */
function generateId(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

/**
 * Create video thumbnail using WebCodecs API (worker-compatible)
 * 
 * Production-grade pipeline:
 * 1. Extracts video frame at specified timestamp using WebCodecs decoder
 * 2. Renders frame to OffscreenCanvas with proper letterboxing
 * 3. Converts to PNG blob for storage
 * 
 * @param blob - Video file blob
 * @param timestamp - Target timestamp in seconds
 * @param targetSize - Output dimensions (width x height)
 * @returns PNG thumbnail blob, or fallback placeholder on failure
 */
async function createVideoThumbnailWithWebCodecs(
  blob: Blob, 
  timestamp: number, 
  targetSize: { width: number; height: number }
): Promise<Blob> {
  try {
    // Extract video frame at target timestamp
    const videoBitmap = await createVideoThumbnailFromBlob(blob, timestamp);
    
    if (videoBitmap) {
      // Render to OffscreenCanvas with letterboxing
      const canvas = new OffscreenCanvas(targetSize.width, targetSize.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        videoBitmap.close();
        throw new Error('Failed to acquire 2D rendering context');
      }
      
      // Black letterbox background
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      
      // Calculate aspect-ratio-preserving dimensions
      const aspect = videoBitmap.width / videoBitmap.height;
      const targetAspect = canvas.width / canvas.height;
      let dw = canvas.width;
      let dh = canvas.height;
      let dx = 0;
      let dy = 0;
      
      if (aspect > targetAspect) {
        // Video is wider than target - fit to width
        dh = Math.round(canvas.width / aspect);
        dy = Math.floor((canvas.height - dh) / 2);
      } else {
        // Video is taller than target - fit to height
        dw = Math.round(canvas.height * aspect);
        dx = Math.floor((canvas.width - dw) / 2);
      }
      
      // Draw video frame centered with letterboxing
      ctx.drawImage(videoBitmap, dx, dy, dw, dh);
      videoBitmap.close();
      
      // Convert to PNG blob
      return await canvas.convertToBlob({ 
        type: 'image/png',
        quality: THUMBNAIL_QUALITY 
      });
    }
  } catch (error) {
    console.error('[Worker] Video thumbnail extraction failed:', error);
  }
  
  // Fallback to placeholder if WebCodecs fails
  return await createVideoThumbnailFallback(blob, timestamp, targetSize);
}

/**
 * Production-grade video thumbnail extraction using WebCodecs
 * Streams MP4, decodes with VideoDecoder, finds frame closest to target timestamp
 */
async function createVideoThumbnailFromBlob(blob: Blob, timestamp: number): Promise<ImageBitmap | null> {
  // Circuit breaker: if we've had too many failures, don't even try
  if (state.circuitBreakerOpen) {
    const now = Date.now();
    if (now - state.lastFailureTime < CIRCUIT_BREAKER_TIMEOUT) {
      console.warn('[Worker] Circuit breaker open, skipping video processing');
      return null;
    } else {
      // Reset circuit breaker after timeout
      state.circuitBreakerOpen = false;
      state.failedJobs.clear();
    }
  }

  // Validate WebCodecs availability
  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') {
    console.warn('[Worker] WebCodecs API not available');
    return null;
  }

  let demuxer: Awaited<ReturnType<typeof createDemuxer>> | null = null;
  let decoder: VideoDecoder | null = null;
  const frameState: { best: VideoFrame | null; delta: number; converted: boolean } = {
    best: null,
    delta: Number.POSITIVE_INFINITY,
    converted: false
  };

  const targetTimestampUs = Math.max(0, Math.round(timestamp * 1_000_000));
  const toleranceUs = Math.floor(1_000_000 / 30); // ~33ms tolerance

  try {
    // Step 1: Open demuxer and stream MP4
    demuxer = await createDemuxer(blob, { 
      batchSize: 30,
      maxQueueSize: 60,
      enableMetrics: false 
    });

    // Step 2: Get initial batch to configure decoder
    const initialBatch = await demuxer.getNextBatch();
    if (!initialBatch || initialBatch.samples.length === 0) {
      console.warn('[Worker] No samples available from demuxer');
      return null;
    }

    // Step 3: Build decoder config from track metadata
    const decoderConfig = buildVideoDecoderConfig(initialBatch.init.track);
    if (!decoderConfig) {
      console.warn(`[Worker] Unable to build decoder config for codec: ${initialBatch.init.track.codec}`);
      return null;
    }

    // Step 4: Validate decoder config support
    const support = await VideoDecoder.isConfigSupported(decoderConfig);
    if (!support.supported) {
      console.warn(`[Worker] Decoder config not supported: ${JSON.stringify(decoderConfig)}`);
      return null;
    }

    // Step 5: Initialize VideoDecoder
    decoder = new VideoDecoder({
      output: (frame: VideoFrame) => {
        const frameTimestampUs = frame.timestamp ?? 0;
        const delta = Math.abs(frameTimestampUs - targetTimestampUs);
        
        if (delta < frameState.delta) {
          // Found a closer frame
          if (frameState.best) {
            frameState.best.close(); // Release previous best frame
          }
          frameState.best = frame;
          frameState.delta = delta;
        } else {
          // Not better than current best, release immediately
          frame.close();
        }
      },
      error: (err) => {
        console.error('[Worker] VideoDecoder error:', err);
      }
    });

    decoder.configure(decoderConfig);

    // Step 6: Feed samples to decoder
    const feedSamples = (batch: DemuxBatch) => {
      for (const sample of batch.samples) {
        try {
          const chunk = new EncodedVideoChunk({
            type: sample.keyframe ? 'key' : 'delta',
            timestamp: Math.round(sample.timestamp * 1_000_000),
            duration: Math.round(sample.duration * 1_000_000),
            data: sample.data
          });
          decoder!.decode(chunk);
        } catch (chunkError) {
          console.warn('[Worker] Failed to decode chunk:', chunkError);
        }
      }
    };

    // Feed initial batch
    feedSamples(initialBatch);

    // Step 7: Continue feeding until we find a frame within tolerance or exhaust samples
    while (frameState.delta > toleranceUs) {
      const nextBatch = await demuxer.getNextBatch();
      if (!nextBatch || nextBatch.samples.length === 0) {
        break; // No more samples
      }
      feedSamples(nextBatch);
    }

    // Step 8: Flush decoder to process remaining frames
    await decoder.flush();

    // Step 9: Convert best VideoFrame to ImageBitmap
    if (!frameState.best) {
      console.warn('[Worker] No video frame decoded');
      return null;
    }

    // Create ImageBitmap from VideoFrame
    const bitmap = await createImageBitmap(frameState.best);
    frameState.converted = true;
    
    return bitmap;

  } catch (error) {
    console.error('[Worker] Video thumbnail extraction failed:', error);
    
    // Update circuit breaker state
    state.lastFailureTime = Date.now();
    const totalFailures = Array.from(state.failedJobs.values()).reduce((sum, count) => sum + count, 0);
    
    if (totalFailures > 10) {
      state.circuitBreakerOpen = true;
      console.error('[Worker] Circuit breaker opened due to excessive failures');
    }
    
    return null;
  } finally {
    // Step 10: Cleanup resources
    if (decoder && decoder.state !== 'closed') {
      try {
        decoder.close();
      } catch (closeError) {
        console.warn('[Worker] Error closing decoder:', closeError);
      }
    }
    if (demuxer) {
      try {
        await demuxer.close();
      } catch (closeError) {
        console.warn('[Worker] Error closing demuxer:', closeError);
      }
    }
    // Only close frame if we didn't convert it to bitmap (bitmap takes ownership)
    if (frameState.best && !frameState.converted) {
      frameState.best.close();
    }
  }
}

/**
 * Fallback video thumbnail generation without DOM APIs
 * Uses basic canvas rendering for worker compatibility
 */
async function createVideoThumbnailFallback(
  blob: Blob,
  timestamp: number, 
  targetSize: { width: number; height: number }
): Promise<Blob> {
  const canvas = new OffscreenCanvas(targetSize.width, targetSize.height);
  const ctx = canvas.getContext('2d')!;
  
  // Create a placeholder thumbnail
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  // Add video icon placeholder
  ctx.fillStyle = '#666';
  ctx.fillRect(canvas.width / 4, canvas.height / 4, canvas.width / 2, canvas.height / 2);
  
  // Add timestamp
  ctx.fillStyle = '#fff';
  ctx.font = '10px Arial';
  ctx.textAlign = 'center';
  ctx.fillText(`${timestamp.toFixed(1)}s`, canvas.width / 2, canvas.height - 10);
  
  return await canvas.convertToBlob({ type: 'image/png' });
}

/**
 * Create thumbnail from blob (reused from web-storage-manager.ts)
 * Adapted for OffscreenCanvas when available
 */
async function createThumbnailFromBlob(blob: Blob, timestamp: number, targetSize: { width: number; height: number }): Promise<Blob> {
  const type = blob.type || '';
  
  // Image thumbnail: simple scale
  if (type.startsWith('image/')) {
    const bitmap = await createImageBitmap(blob);
    
    // Use OffscreenCanvas if available (better performance in worker)
    const canvas = new OffscreenCanvas(targetSize.width, targetSize.height);
    const ctx = canvas.getContext('2d')!;
    
    // Letterbox scaling (reused logic)
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    const aspect = bitmap.width / bitmap.height;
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
    
    ctx.drawImage(bitmap, dx, dy, dw, dh);
    bitmap.close(); // Free memory
    
    return await canvas.convertToBlob({ type: 'image/png' });
  }
  
  // Video thumbnail: use WebCodecs API for worker-compatible processing
  if (type.startsWith('video/')) {
    return await createVideoThumbnailWithWebCodecs(blob, timestamp, targetSize);
  }
  
  return new Blob(); // Unsupported type
}

/**
 * Process thumbnail job
 */
async function processJob(job: ThumbnailJob): Promise<void> {
  const { id: jobId, mediaAssetId, timestamps, targetSize, blobData } = job;
  
  // Circuit breaker check
  if (state.circuitBreakerOpen) {
    sendEvent({
      type: 'error',
      jobId,
      error: 'Circuit breaker open - too many failures'
    });
    return;
  }
  
  // Limit concurrent jobs to prevent system overload
  if (state.activeJobs.size >= MAX_CONCURRENT_JOBS) {
    sendEvent({
      type: 'error', 
      jobId,
      error: 'Too many concurrent jobs - system protection'
    });
    return;
  }
  
  if (!blobData) {
    sendEvent({
      type: 'error',
      jobId,
      error: 'No blob data provided to worker'
    });
    return;
  }
  
  // Track job failure count
  const currentFailures = state.failedJobs.get(jobId) || 0;
  if (currentFailures >= MAX_FAILURES_PER_JOB) {
    sendEvent({
      type: 'error',
      jobId,
      error: `Job failed too many times (${currentFailures}/${MAX_FAILURES_PER_JOB})`
    });
    return;
  }
  
  try {
    sendEvent({ type: 'job_started', jobId });
    
    const frames: ThumbnailFrame[] = [];
    
    for (let i = 0; i < timestamps.length; i++) {
      // Check if job was cancelled or paused
      if (state.cancelled.has(jobId)) {
        sendEvent({ type: 'job_cancelled', jobId });
        return;
      }
      
      while (state.paused.has(jobId)) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      
      const timestamp = timestamps[i];
      
      try {
        const blob = await createThumbnailFromBlob(blobData, timestamp, targetSize);
        
        frames.push({
          timestamp,
          blob,
          width: targetSize.width,
          height: targetSize.height
        });
        
        // Send progress update
        sendEvent({
          type: 'progress',
          data: {
            jobId,
            completed: i + 1,
            total: timestamps.length,
            currentTimestamp: timestamp,
            estimatedTimeRemaining: timestamps.length > i + 1 ? 
              ((timestamps.length - i - 1) * 100) : 0 // Rough estimate
          }
        });
        
      } catch (error) {
        console.warn(`Failed to generate thumbnail at ${timestamp}s:`, error);
        // Continue with other timestamps
      }
    }
    
    // Send final result
    const result: ThumbnailResult = {
      jobId,
      mediaAssetId,
      frames,
      completed: true
    };
    
    sendEvent({
      type: 'result',
      data: result
    });
    
    sendEvent({ type: 'job_completed', jobId });
    
  } catch (error) {
    // Track failure for circuit breaker
    const currentFailures = state.failedJobs.get(jobId) || 0;
    state.failedJobs.set(jobId, currentFailures + 1);
    
    // Check if we should open circuit breaker
    const totalFailures = Array.from(state.failedJobs.values()).reduce((sum, count) => sum + count, 0);
    if (totalFailures > 10) {
      state.circuitBreakerOpen = true;
      state.lastFailureTime = Date.now();
      console.error('Circuit breaker opened due to excessive failures');
    }
    
    sendEvent({
      type: 'error',
      jobId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  } finally {
    // Cleanup
    state.activeJobs.delete(jobId);
    state.cancelled.delete(jobId);
    state.paused.delete(jobId);
  }
}

/**
 * Handle commands from main thread
 */
async function handleCommand(command: WorkerCommand): Promise<void> {
  switch (command.type) {
    case 'start': {
      const job = command.job;
      state.activeJobs.set(job.id, job);
      
      // Process job asynchronously
      processJob(job).catch(error => {
        sendEvent({
          type: 'error',
          jobId: job.id,
          error: error instanceof Error ? error.message : 'Job processing failed'
        });
      });
      break;
    }
    
    case 'cancel': {
      const { jobId } = command;
      state.cancelled.add(jobId);
      state.paused.delete(jobId); // Remove from paused if it was paused
      break;
    }
    
    case 'pause': {
      const { jobId } = command;
      state.paused.add(jobId);
      break;
    }
    
    case 'resume': {
      const { jobId } = command;
      state.paused.delete(jobId);
      break;
    }
    
    case 'priority_change': {
      // Priority changes are handled by the worker pool, not individual workers
      // This is a no-op in the worker itself
      break;
    }
  }
}

/**
 * Message handler
 */
self.onmessage = (event: MessageEvent<WorkerMessage>) => {
  const message = event.data;
  
  if (message.command) {
    handleCommand(message.command).catch(error => {
      console.error('Worker command handling failed:', error);
    });
  }
};

/**
 * Send ready signal
 */
sendEvent({ type: 'ready' });
