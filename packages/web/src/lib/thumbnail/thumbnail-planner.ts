/**
 * Timeline Thumbnail Planner
 * Centralized timestamp calculation and adaptive density management
 * Extracts and enhances calculateOptimalThumbnailCount from remotion-timeline-thumbnails.tsx
 */

import type { ThumbnailQuality, ThumbnailPriority } from '@alphaedit/shared/types/thumbnail';
import type { ClipSegment, VisibleClipData } from './viewport-index';

export interface ThumbnailPlan {
  mediaAssetId: string;
  clipId: string;
  timestamps: number[];
  targetSize: { width: number; height: number };
  quality: ThumbnailQuality;
  priority: ThumbnailPriority;
  zoomLevel: number;
  adaptive: boolean;
  progressive: boolean;
}

export interface PlanningOptions {
  progressive?: boolean; // Generate low-res first, then high-res
  adaptive?: boolean; // Adapt quality based on zoom level
  maxThumbnails?: number; // Override max thumbnail limit
  minThumbnails?: number; // Override min thumbnail limit
}

/**
 * Timeline Thumbnail Planner
 * Reuses and enhances the existing calculateOptimalThumbnailCount logic
 */
export class TimelineThumbnailPlanner {
  // Industry-standard zoom levels and frame rates (from existing code)
  private static readonly SINGLE_FRAME_THRESHOLD = 300; // px per second for individual frames
  private static readonly MIN_THUMBNAILS = 1;
  private static readonly MAX_THUMBNAILS = 120; // 2 minutes at 60fps limit

  // Progressive quality tiers
  private static readonly QUALITY_TIERS: Array<{
    quality: ThumbnailQuality;
    size: { width: number; height: number };
    zoomThreshold: number;
  }> = [
    { quality: 'low', size: { width: 48, height: 27 }, zoomThreshold: 0 },    // Always available
    { quality: 'medium', size: { width: 80, height: 45 }, zoomThreshold: 25 }, // 25px per second
    { quality: 'high', size: { width: 160, height: 90 }, zoomThreshold: 100 }  // 100px per second
  ];

  /**
   * Create thumbnail plans for visible clips
   * This is the main entry point that replaces the existing generation logic
   */
  public static createPlansForVisibleClips(
    visibleClips: VisibleClipData[],
    options: PlanningOptions = {}
  ): ThumbnailPlan[] {
    const plans: ThumbnailPlan[] = [];

    for (const clipData of visibleClips) {
      const { segment } = clipData;
      
      // Calculate optimal thumbnail count (reused from existing logic)
      const thumbnailCount = this.calculateOptimalThumbnailCount(
        segment.clipWidthPx,
        segment.endTime - segment.startTime,
        this.getTargetThumbnailWidth(segment.zoomLevel), // Adaptive width
        options
      );

      // Generate timestamps for visible portion
      const timestamps = this.generateTimestamps(
        segment.startTime,
        segment.endTime,
        clipData.visibleStartTime,
        clipData.visibleEndTime,
        thumbnailCount,
        segment.zoomLevel
      );

      if (timestamps.length === 0) continue;

      // Determine quality and size based on zoom level
      const qualityTier = this.selectQualityTier(segment.zoomLevel, options);
      
      // Create plan (can create multiple for progressive loading)
      if (options.progressive) {
        // Create low-res plan first
        const lowResPlan = this.createPlan(segment, timestamps, 'low', qualityTier.size, options);
        if (lowResPlan) plans.push(lowResPlan);

        // Create higher quality plan if zoom warrants it
        if (qualityTier.quality !== 'low') {
          const highResPlan = this.createPlan(segment, timestamps, qualityTier.quality, qualityTier.size, options);
          if (highResPlan) {
            highResPlan.priority = segment.priority === 'high' ? 'high' : 'medium'; // Lower priority for high-res
            plans.push(highResPlan);
          }
        }
      } else {
        // Single quality plan
        const plan = this.createPlan(segment, timestamps, qualityTier.quality, qualityTier.size, options);
        if (plan) plans.push(plan);
      }
    }

    return plans.sort((a, b) => {
      // Sort by priority: high > medium > low
      const priorityOrder = { high: 3, medium: 2, low: 1 };
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    });
  }

  /**
   * Enhanced calculateOptimalThumbnailCount (from remotion-timeline-thumbnails.tsx)
   * Improved with additional intelligence and options
   */
  private static calculateOptimalThumbnailCount(
    clipWidthPx: number,
    clipDuration: number,
    thumbnailWidth: number,
    options: PlanningOptions = {}
  ): number {
    // Use options or fallback to constants
    const MIN_THUMBNAILS = options.minThumbnails ?? this.MIN_THUMBNAILS;
    const MAX_THUMBNAILS = options.maxThumbnails ?? this.MAX_THUMBNAILS;
    
    // Calculate zoom level (pixels per second)
    const zoomLevel = clipWidthPx / clipDuration;
    
    // Intelligent thumbnail density based on zoom level (enhanced from existing)
    let thumbnailDensity: number;
    
    if (zoomLevel >= this.SINGLE_FRAME_THRESHOLD) {
      // Ultra-high zoom: Show individual frames (enhanced with adaptive fps)
      thumbnailDensity = Math.min(30, Math.max(15, zoomLevel / 10)); // More intelligent scaling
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

  /**
   * Generate timestamps for thumbnail generation
   * Enhanced version of the existing timestamp logic
   */
  private static generateTimestamps(
    clipStartTime: number,
    clipEndTime: number,
    visibleStartTime: number,
    visibleEndTime: number,
    count: number,
    zoomLevel: number
  ): number[] {
    const timestamps: number[] = [];
    const clipDuration = clipEndTime - clipStartTime;
    const visibleDuration = visibleEndTime - visibleStartTime;
    
    if (count === 1) {
      // Single thumbnail: use middle of visible area
      timestamps.push(visibleStartTime + visibleDuration / 2);
    } else {
      // Multiple thumbnails
      const interval = visibleDuration / count;
      
      for (let i = 0; i < count; i++) {
        let timestamp: number;
        
        if (zoomLevel >= this.SINGLE_FRAME_THRESHOLD) {
          // Ultra-high zoom: precise frame extraction
          timestamp = visibleStartTime + (i * interval);
        } else {
          // Standard behavior: offset by half interval for better representation
          timestamp = visibleStartTime + i * interval + interval / 2;
        }
        
        // Ensure timestamp is within bounds
        timestamp = Math.min(Math.max(timestamp, clipStartTime), clipEndTime);
        timestamps.push(timestamp);
      }
    }
    
    // Remove duplicates and sort
    return [...new Set(timestamps)].sort((a, b) => a - b);
  }

  /**
   * Select appropriate quality tier based on zoom level
   */
  private static selectQualityTier(
    zoomLevel: number, 
    options: PlanningOptions
  ): typeof TimelineThumbnailPlanner.QUALITY_TIERS[0] {
    if (!options.adaptive) {
      // Non-adaptive: use medium quality
      return this.QUALITY_TIERS[1];
    }

    // Find the highest quality tier that meets the zoom threshold
    for (let i = this.QUALITY_TIERS.length - 1; i >= 0; i--) {
      const tier = this.QUALITY_TIERS[i];
      if (zoomLevel >= tier.zoomThreshold) {
        return tier;
      }
    }

    // Fallback to lowest quality
    return this.QUALITY_TIERS[0];
  }

  /**
   * Get adaptive thumbnail width based on zoom level
   */
  private static getTargetThumbnailWidth(zoomLevel: number): number {
    if (zoomLevel >= 200) return 160; // High detail
    if (zoomLevel >= 100) return 80;  // Medium detail
    if (zoomLevel >= 25) return 48;   // Low detail
    return 32; // Very low detail for overview
  }

  /**
   * Create a thumbnail plan
   */
  private static createPlan(
    segment: ClipSegment,
    timestamps: number[],
    quality: ThumbnailQuality,
    targetSize: { width: number; height: number },
    options: PlanningOptions
  ): ThumbnailPlan | null {
    if (timestamps.length === 0) return null;

    return {
      mediaAssetId: segment.mediaAssetId,
      clipId: segment.clipId,
      timestamps,
      targetSize,
      quality,
      priority: segment.priority,
      zoomLevel: segment.zoomLevel,
      adaptive: options.adaptive ?? true,
      progressive: options.progressive ?? false
    };
  }

  /**
   * Update existing plans when zoom level changes
   * Used for dynamic replanning during user interaction
   */
  public static updatePlansForZoomChange(
    existingPlans: ThumbnailPlan[],
    newZoomLevel: number,
    clipWidthPx: number
  ): ThumbnailPlan[] {
    return existingPlans.map(plan => {
      // Recalculate timestamps for new zoom level
      const clipDuration = Math.max(...plan.timestamps) - Math.min(...plan.timestamps);
      const thumbnailCount = this.calculateOptimalThumbnailCount(
        clipWidthPx,
        clipDuration,
        this.getTargetThumbnailWidth(newZoomLevel)
      );

      // Select new quality tier
      const qualityTier = this.selectQualityTier(newZoomLevel, { adaptive: plan.adaptive });

      return {
        ...plan,
        zoomLevel: newZoomLevel,
        quality: qualityTier.quality,
        targetSize: qualityTier.size,
        // Note: timestamps stay the same unless we trigger a full replan
      };
    });
  }

  /**
   * Get planning statistics for monitoring
   */
  public static getPlanningStats(plans: ThumbnailPlan[]) {
    return {
      totalPlans: plans.length,
      totalThumbnails: plans.reduce((sum, plan) => sum + plan.timestamps.length, 0),
      qualityDistribution: {
        low: plans.filter(p => p.quality === 'low').length,
        medium: plans.filter(p => p.quality === 'medium').length,
        high: plans.filter(p => p.quality === 'high').length
      },
      priorityDistribution: {
        high: plans.filter(p => p.priority === 'high').length,
        medium: plans.filter(p => p.priority === 'medium').length,
        low: plans.filter(p => p.priority === 'low').length
      },
      progressivePlans: plans.filter(p => p.progressive).length,
      adaptivePlans: plans.filter(p => p.adaptive).length
    };
  }
}
