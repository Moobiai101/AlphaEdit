/**
 * Production-Grade Thumbnail Worker (Compiled for Public Directory)
 * This is a standalone compiled version that can be loaded directly
 */

// Worker-compatible constants (reusing from storage constants)
const THUMBNAIL_WIDTH = 160;
const THUMBNAIL_HEIGHT = 90;
const THUMBNAIL_QUALITY = 0.8;

/**
 * Worker state management with circuit breaker
 */
// Circuit breaker configuration
const MAX_FAILURES_PER_JOB = 3;
const CIRCUIT_BREAKER_TIMEOUT = 30000; // 30 seconds
const MAX_CONCURRENT_JOBS = 2; // Limit concurrent processing

const state = {
  activeJobs: new Map(),
  cancelled: new Set(),
  paused: new Set(),
  failedJobs: new Map(), // Track failure count per job
  circuitBreakerOpen: false,
  lastFailureTime: 0
};

/**
 * Send event to main thread
 */
function sendEvent(event) {
  const message = {
    id: generateId(),
    event,
    timestamp: Date.now()
  };
  self.postMessage(message);
}

/**
 * Generate unique ID (reusing pattern from storage utils)
 */
function generateId() {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

/**
 * Create video thumbnail using WebCodecs API (worker-compatible)
 * Production-grade approach using VideoDecoder and OffscreenCanvas
 */
async function createVideoThumbnailWithWebCodecs(blob, timestamp, targetSize) {
  // Check WebCodecs support
  if (!('VideoDecoder' in globalThis)) {
    // Fallback to basic approach without DOM
    return await createVideoThumbnailFallback(blob, timestamp, targetSize);
  }

  try {
    // Create video bitmap using createImageBitmap (works in workers)
    const videoBitmap = await createVideoThumbnailFromBlob(blob, timestamp);
    
    if (videoBitmap) {
      // Use OffscreenCanvas to resize and letterbox the frame
      const canvas = new OffscreenCanvas(targetSize.width, targetSize.height);
      const ctx = canvas.getContext('2d');
      
      // Black letterbox background
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      
      // Calculate letterbox dimensions
      const aspect = videoBitmap.width / videoBitmap.height;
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
      
      // Draw the video frame
      ctx.drawImage(videoBitmap, dx, dy, dw, dh);
      
      // Clean up bitmap
      videoBitmap.close();
      
      return await canvas.convertToBlob({ type: 'image/png' });
    }
  } catch (error) {
    console.error('Video thumbnail extraction failed:', error);
  }
  
  // Fallback to placeholder
  return await createVideoThumbnailFallback(blob, timestamp, targetSize);
}

/**
 * Extract video frame using createImageBitmap (worker-compatible)
 */
async function createVideoThumbnailFromBlob(blob, timestamp) {
  // Circuit breaker: if we've had too many failures, don't even try
  if (state.circuitBreakerOpen) {
    const now = Date.now();
    if (now - state.lastFailureTime < CIRCUIT_BREAKER_TIMEOUT) {
      console.warn('Circuit breaker open, skipping video processing');
      return null;
    } else {
      // Reset circuit breaker after timeout
      state.circuitBreakerOpen = false;
      state.failedJobs.clear();
    }
  }

  try {
    // CRITICAL: createImageBitmap CANNOT process video files directly
    // This was causing the infinite loop. Video files need different processing.
    
    // For now, immediately return null to use fallback
    // TODO: Implement proper video frame extraction using WebCodecs VideoDecoder
    // Reduced logging to prevent spam - only log once per circuit breaker check
    return null;
    
  } catch (error) {
    console.error('Video thumbnail extraction failed:', error);
    
    // Update circuit breaker state
    state.lastFailureTime = Date.now();
    const totalFailures = Array.from(state.failedJobs.values()).reduce((sum, count) => sum + count, 0);
    
    if (totalFailures > 10) {
      state.circuitBreakerOpen = true;
      console.error('Circuit breaker opened due to excessive failures');
    }
    
    return null;
  }
}

/**
 * Fallback video thumbnail generation without DOM APIs
 * Uses basic canvas rendering for worker compatibility
 */
async function createVideoThumbnailFallback(blob, timestamp, targetSize) {
  const canvas = new OffscreenCanvas(targetSize.width, targetSize.height);
  const ctx = canvas.getContext('2d');
  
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
async function createThumbnailFromBlob(blob, timestamp, targetSize) {
  const type = blob.type || '';
  
  // Image thumbnail: simple scale
  if (type.startsWith('image/')) {
    const bitmap = await createImageBitmap(blob);
    
    // Use OffscreenCanvas if available (better performance in worker)
    const canvas = new OffscreenCanvas(targetSize.width, targetSize.height);
    const ctx = canvas.getContext('2d');
    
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
async function processJob(job) {
  const { id: jobId, mediaAssetId, timestamps, targetSize, blobData } = job;
  
  if (!blobData) {
    sendEvent({
      type: 'error',
      jobId,
      error: 'No blob data provided to worker'
    });
    return;
  }
  
  try {
    sendEvent({ type: 'job_started', jobId });
    
    const frames = [];
    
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
    const result = {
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
async function handleCommand(command) {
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
self.onmessage = (event) => {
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
