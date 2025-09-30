/**
 * Production-Grade Zoom/Scroll Manager
 * Handles job cancellation, re-queuing, and priority updates during user interactions
 * PHASE 5.3: Smooth updates on zoom/scroll with stable keys
 */

import type { ThumbnailWorkerPool } from './worker-pool';
import type { ViewportIndex, VisibleClipData } from './viewport-index';
import type { TimelineThumbnailPlanner, ThumbnailPlan } from './thumbnail-planner';
import type { ThumbnailPriority } from '@alphaedit/shared/types/thumbnail';

export interface ZoomScrollConfig {
  debounceMs: number; // Debounce time for zoom/scroll events
  cancelThreshold: number; // Zoom ratio change threshold to cancel jobs
  reprioritizeThreshold: number; // Change threshold to reprioritize without cancelling
  stableKeyTolerance: number; // Timestamp tolerance for stable keys (seconds)
}

export interface ActiveJobsMap {
  [clipId: string]: {
    jobIds: string[];
    zoomLevel: number;
    priority: ThumbnailPriority;
    lastUpdate: number;
  };
}

/**
 * Manages thumbnail generation jobs during zoom/scroll interactions
 * Prevents flickering and optimizes performance during user interactions
 */
export class ZoomScrollManager {
  private workerPool: ThumbnailWorkerPool;
  private viewportIndex: ViewportIndex;
  private planner: typeof TimelineThumbnailPlanner;
  private config: ZoomScrollConfig;
  
  private activeJobs: ActiveJobsMap = {};
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastZoomLevel = 100; // Default zoom level
  private isUserInteracting = false;

  constructor(
    workerPool: ThumbnailWorkerPool,
    viewportIndex: ViewportIndex,
    planner: typeof TimelineThumbnailPlanner,
    config: Partial<ZoomScrollConfig> = {}
  ) {
    this.workerPool = workerPool;
    this.viewportIndex = viewportIndex;
    this.planner = planner;
    
    this.config = {
      debounceMs: config.debounceMs ?? 150, // 150ms debounce
      cancelThreshold: config.cancelThreshold ?? 2.0, // 2x zoom change triggers cancel
      reprioritizeThreshold: config.reprioritizeThreshold ?? 1.5, // 1.5x change triggers reprioritize
      stableKeyTolerance: config.stableKeyTolerance ?? 0.033, // ~1 frame at 30fps
      ...config
    };

    console.log('ZoomScrollManager initialized', this.config);
  }

  /**
   * Handle zoom level change
   */
  public onZoomChange(newZoomLevel: number): void {
    const zoomRatio = newZoomLevel / this.lastZoomLevel;
    
    // Set user interaction flag
    this.isUserInteracting = true;
    
    // Clear existing debounce timer
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    // Immediate actions for dramatic zoom changes
    if (zoomRatio >= this.config.cancelThreshold || zoomRatio <= (1 / this.config.cancelThreshold)) {
      console.log(`Dramatic zoom change detected (${zoomRatio.toFixed(2)}x), cancelling jobs`);
      this.cancelAllJobs('Dramatic zoom change');
      this.updateViewportZoom(newZoomLevel);
    } else if (zoomRatio >= this.config.reprioritizeThreshold || zoomRatio <= (1 / this.config.reprioritizeThreshold)) {
      console.log(`Moderate zoom change detected (${zoomRatio.toFixed(2)}x), reprioritizing`);
      this.reprioritizeJobs(newZoomLevel);
    }

    // Debounced actions
    this.debounceTimer = setTimeout(() => {
      this.handleZoomChangeDebounced(newZoomLevel);
    }, this.config.debounceMs);

    this.lastZoomLevel = newZoomLevel;
  }

  /**
   * Handle scroll/viewport change  
   */
  public onViewportChange(): void {
    this.isUserInteracting = true;
    
    // Clear existing debounce timer
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    // Debounced viewport update
    this.debounceTimer = setTimeout(() => {
      this.handleViewportChangeDebounced();
    }, this.config.debounceMs);
  }

  /**
   * Handle debounced zoom change (final zoom position)
   */
  private handleZoomChangeDebounced(finalZoomLevel: number): void {
    console.log(`Zoom stabilized at ${finalZoomLevel}, generating new thumbnails`);
    
    // Update viewport with final zoom level
    this.updateViewportZoom(finalZoomLevel);
    
    // Generate new thumbnail plans for current viewport
    this.generateThumbnailsForCurrentViewport(finalZoomLevel);
    
    // Reset interaction flag
    this.isUserInteracting = false;
  }

  /**
   * Handle debounced viewport change (final scroll position)
   */
  private handleViewportChangeDebounced(): void {
    console.log('Viewport stabilized, updating priorities');
    
    // Update job priorities based on new viewport
    this.updateJobPrioritiesForViewport();
    
    // Reset interaction flag
    this.isUserInteracting = false;
  }

  /**
   * Cancel all active jobs
   */
  private cancelAllJobs(reason: string): void {
    let cancelledCount = 0;
    
    for (const [clipId, jobData] of Object.entries(this.activeJobs)) {
      for (const jobId of jobData.jobIds) {
        if (this.workerPool.cancelJob(jobId, reason)) {
          cancelledCount++;
        }
      }
    }
    
    // Clear active jobs tracking
    this.activeJobs = {};
    
    if (cancelledCount > 0) {
      console.log(`Cancelled ${cancelledCount} jobs: ${reason}`);
    }
  }

  /**
   * Reprioritize existing jobs without cancelling
   */
  private reprioritizeJobs(newZoomLevel: number): void {
    const visibleClips = this.viewportIndex.getVisibleClips();
    let reprioritizedCount = 0;
    
    for (const clipData of visibleClips) {
      const clipId = clipData.segment.clipId;
      const jobData = this.activeJobs[clipId];
      
      if (jobData) {
        // Calculate new priority based on visibility and zoom
        const newPriority = this.calculatePriority(clipData, newZoomLevel);
        
        if (newPriority !== jobData.priority) {
          // Update job priorities in worker pool
          for (const jobId of jobData.jobIds) {
            if (this.workerPool.updateJobPriority(jobId, newPriority)) {
              reprioritizedCount++;
            }
          }
          
          // Update tracking
          jobData.priority = newPriority;
          jobData.zoomLevel = newZoomLevel;
        }
      }
    }
    
    if (reprioritizedCount > 0) {
      console.log(`Reprioritized ${reprioritizedCount} jobs for new zoom level`);
    }
  }

  /**
   * Update viewport index with new zoom level
   */
  private updateViewportZoom(zoomLevel: number): void {
    this.viewportIndex.updateZoomLevel(zoomLevel);
  }

  /**
   * Generate thumbnails for current viewport at specific zoom
   */
  private generateThumbnailsForCurrentViewport(zoomLevel: number): void {
    const visibleClips = this.viewportIndex.getVisibleClips();
    
    if (visibleClips.length === 0) {
      console.log('No visible clips, skipping thumbnail generation');
      return;
    }

    // Create thumbnail plans for visible clips
    const plans = this.planner.createPlansForVisibleClips(visibleClips, {
      progressive: true,
      adaptive: true,
      maxThumbnails: 50 // Limit during interactions
    });

    // Submit jobs and track them
    for (const plan of plans) {
      this.submitPlanAndTrack(plan, zoomLevel);
    }
  }

  /**
   * Submit plan and track the jobs
   */
  private submitPlanAndTrack(plan: ThumbnailPlan, zoomLevel: number): void {
    try {
      // Get media asset for blob data (simplified - would need proper integration)
      const mediaAsset = this.getMediaAssetFromGlobalCache(plan.mediaAssetId);
      if (!mediaAsset) {
        console.warn(`Media asset ${plan.mediaAssetId} not found in cache`);
        return;
      }

      const blob = (mediaAsset as any)?.blob as Blob;
      if (!blob) {
        console.warn(`No blob available for media asset ${plan.mediaAssetId}`);
        return;
      }

      // Create job
      const job = {
        id: this.generateStableJobId(plan, zoomLevel),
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
        blobData: blob
      };

      // Submit to worker pool
      const jobId = this.workerPool.submitJob(job);
      
      // Track the job
      const clipId = plan.clipId;
      if (!this.activeJobs[clipId]) {
        this.activeJobs[clipId] = {
          jobIds: [],
          zoomLevel,
          priority: plan.priority,
          lastUpdate: Date.now()
        };
      }
      
      this.activeJobs[clipId].jobIds.push(jobId);
      
    } catch (error) {
      console.error('Failed to submit plan:', error);
    }
  }

  /**
   * Generate stable job ID to prevent duplicate work
   */
  private generateStableJobId(plan: ThumbnailPlan, zoomLevel: number): string {
    // Create stable ID based on plan parameters
    const timestampsKey = plan.timestamps.map(ts => Math.round(ts / this.config.stableKeyTolerance)).join(',');
    const sizeKey = `${plan.targetSize.width}x${plan.targetSize.height}`;
    const zoomBucket = Math.floor(zoomLevel / 25) * 25; // 25px zoom buckets
    
    return `${plan.mediaAssetId}_${timestampsKey}_${sizeKey}_${plan.quality}_z${zoomBucket}`;
  }

  /**
   * Calculate priority based on clip visibility and zoom
   */
  private calculatePriority(clipData: VisibleClipData, zoomLevel: number): ThumbnailPriority {
    // High priority for fully visible clips at high zoom
    if (clipData.visibilityRatio >= 0.8 && zoomLevel >= 200) {
      return 'high';
    }
    
    // Medium priority for partially visible or medium zoom
    if (clipData.visibilityRatio >= 0.3 || zoomLevel >= 100) {
      return 'medium';
    }
    
    // Low priority for barely visible or low zoom
    return 'low';
  }

  /**
   * Update job priorities based on current viewport
   */
  private updateJobPrioritiesForViewport(): void {
    const visibleClips = this.viewportIndex.getVisibleClips();
    const visibleClipIds = new Set(visibleClips.map(clip => clip.segment.clipId));
    
    // Lower priority for jobs not in viewport
    for (const [clipId, jobData] of Object.entries(this.activeJobs)) {
      if (!visibleClipIds.has(clipId)) {
        // Clip is no longer visible, lower priority
        for (const jobId of jobData.jobIds) {
          this.workerPool.updateJobPriority(jobId, 'low');
        }
        jobData.priority = 'low';
      }
    }

    // Update priorities for visible clips
    for (const clipData of visibleClips) {
      const clipId = clipData.segment.clipId;
      const jobData = this.activeJobs[clipId];
      
      if (jobData) {
        const newPriority = this.calculatePriority(clipData, this.lastZoomLevel);
        
        if (newPriority !== jobData.priority) {
          for (const jobId of jobData.jobIds) {
            this.workerPool.updateJobPriority(jobId, newPriority);
          }
          jobData.priority = newPriority;
        }
      }
    }
  }

  /**
   * Check if user is currently interacting (for performance optimizations)
   */
  public isInteracting(): boolean {
    return this.isUserInteracting;
  }

  /**
   * Get active job statistics
   */
  public getStats() {
    const totalJobs = Object.values(this.activeJobs).reduce((sum, jobData) => sum + jobData.jobIds.length, 0);
    const clipsWithJobs = Object.keys(this.activeJobs).length;
    
    return {
      totalActiveJobs: totalJobs,
      clipsWithJobs,
      isInteracting: this.isUserInteracting,
      lastZoomLevel: this.lastZoomLevel,
      config: this.config
    };
  }

  /**
   * Cleanup all jobs (typically on component unmount)
   */
  public cleanup(): void {
    this.cancelAllJobs('Manager cleanup');
    
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    
    console.log('ZoomScrollManager cleaned up');
  }

  /**
   * Simple media asset cache lookup (would be replaced with proper integration)
   */
  private getMediaAssetFromGlobalCache(mediaAssetId: string): any {
    // This is a placeholder - in real implementation would use proper cache
    return (globalThis as any).__mediaAssetCache?.[mediaAssetId] || null;
  }
}
