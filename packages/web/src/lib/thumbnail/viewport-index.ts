/**
 * Viewport Index for Timeline Thumbnails
 * Tracks visible clip segments and manages viewport-aware generation priorities
 * Production-grade implementation for optimal thumbnail loading
 */

import type { MediaAsset } from '@alphaedit/shared/types/storage';

export interface ClipSegment {
  mediaAssetId: string;
  clipId: string;
  startTime: number;
  endTime: number;
  clipWidthPx: number;
  zoomLevel: number;
  priority: 'high' | 'medium' | 'low';
}

export interface ViewportBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface VisibleClipData {
  segment: ClipSegment;
  visibleStartTime: number;
  visibleEndTime: number;
  visibilityRatio: number; // 0-1, how much of clip is visible
  intersectionRatio: number; // 0-1, intersection observer ratio
}

/**
 * Viewport Index - tracks visible clips and manages generation priorities
 * Reuses existing intersection observer patterns from remotion-timeline-thumbnails.tsx
 */
export class ViewportIndex {
  private visibleClips = new Map<string, VisibleClipData>();
  private preloadMargin = 200; // pixels to preload beyond viewport
  private intersectionObserver?: IntersectionObserver;
  private onVisibilityChange?: (visibleClips: VisibleClipData[]) => void;

  constructor(
    margin = 200,
    onVisibilityChange?: (visibleClips: VisibleClipData[]) => void
  ) {
    this.preloadMargin = margin;
    this.onVisibilityChange = onVisibilityChange;
    this.initializeIntersectionObserver();
  }

  /**
   * Initialize intersection observer (reuses existing patterns)
   */
  private initializeIntersectionObserver(): void {
    // Reuse the intersection observer pattern from remotion-timeline-thumbnails.tsx
    this.intersectionObserver = new IntersectionObserver(
      (entries) => {
        let changed = false;
        
        for (const entry of entries) {
          const clipId = entry.target.getAttribute('data-clip-id');
          if (!clipId) continue;

          if (entry.isIntersecting) {
            // Calculate visibility details
            const rect = entry.boundingClientRect;
            const rootRect = entry.rootBounds || { 
              left: 0, 
              right: window.innerWidth, 
              top: 0, 
              bottom: window.innerHeight 
            };

            const visibleLeft = Math.max(rect.left, rootRect.left);
            const visibleRight = Math.min(rect.right, rootRect.right);
            const visibilityRatio = Math.max(0, visibleRight - visibleLeft) / rect.width;

            // Get stored clip data
            const existingClip = this.visibleClips.get(clipId);
            if (existingClip) {
              // Update visibility data
              existingClip.visibilityRatio = visibilityRatio;
              existingClip.intersectionRatio = entry.intersectionRatio;
              
              // Calculate visible time range based on intersection
              const clipDuration = existingClip.segment.endTime - existingClip.segment.startTime;
              const leftRatio = Math.max(0, (visibleLeft - rect.left) / rect.width);
              const rightRatio = Math.min(1, (visibleRight - rect.left) / rect.width);
              
              existingClip.visibleStartTime = existingClip.segment.startTime + (leftRatio * clipDuration);
              existingClip.visibleEndTime = existingClip.segment.startTime + (rightRatio * clipDuration);
              
              changed = true;
            }
          } else {
            // Remove from visible clips
            if (this.visibleClips.has(clipId)) {
              this.visibleClips.delete(clipId);
              changed = true;
            }
          }
        }

        if (changed && this.onVisibilityChange) {
          this.onVisibilityChange(Array.from(this.visibleClips.values()));
        }
      },
      {
        // Expanded root margin for preloading (production optimization)
        rootMargin: `${this.preloadMargin}px`,
        // Multiple thresholds for fine-grained visibility tracking
        threshold: [0, 0.1, 0.25, 0.5, 0.75, 1.0]
      }
    );
  }

  /**
   * Register a clip element for viewport tracking
   */
  public observeClipElement(element: HTMLElement, segment: ClipSegment): void {
    element.setAttribute('data-clip-id', segment.clipId);
    
    // Store clip data
    this.visibleClips.set(segment.clipId, {
      segment,
      visibleStartTime: segment.startTime,
      visibleEndTime: segment.endTime,
      visibilityRatio: 0,
      intersectionRatio: 0
    });

    this.intersectionObserver?.observe(element);
  }

  /**
   * Stop observing a clip element
   */
  public unobserveClipElement(element: HTMLElement): void {
    const clipId = element.getAttribute('data-clip-id');
    if (clipId) {
      this.visibleClips.delete(clipId);
      element.removeAttribute('data-clip-id');
    }
    this.intersectionObserver?.unobserve(element);
  }

  /**
   * Get currently visible clips sorted by priority
   */
  public getVisibleClips(): VisibleClipData[] {
    return Array.from(this.visibleClips.values())
      .sort((a, b) => {
        // Sort by priority: high > medium > low
        const priorityOrder = { high: 3, medium: 2, low: 1 };
        const aPriority = priorityOrder[a.segment.priority];
        const bPriority = priorityOrder[b.segment.priority];
        
        if (aPriority !== bPriority) {
          return bPriority - aPriority;
        }
        
        // Secondary sort by visibility ratio
        return b.visibilityRatio - a.visibilityRatio;
      });
  }

  /**
   * Get clips that need preloading (near viewport)
   */
  public getPreloadClips(): VisibleClipData[] {
    return this.getVisibleClips().filter(clip => 
      clip.visibilityRatio > 0 || clip.intersectionRatio > 0
    );
  }

  /**
   * Update clip priority based on user interactions (zoom, scroll)
   */
  public updateClipPriority(clipId: string, priority: 'high' | 'medium' | 'low'): void {
    const clip = this.visibleClips.get(clipId);
    if (clip) {
      clip.segment.priority = priority;
    }
  }

  /**
   * Update zoom level for visible clips (for adaptive quality)
   */
  public updateZoomLevel(zoomLevel: number): void {
    for (const clip of this.visibleClips.values()) {
      clip.segment.zoomLevel = zoomLevel;
    }
    
    // Trigger priority recalculation based on zoom
    if (this.onVisibilityChange) {
      this.onVisibilityChange(Array.from(this.visibleClips.values()));
    }
  }

  /**
   * Get viewport statistics for monitoring
   */
  public getStats() {
    const clips = Array.from(this.visibleClips.values());
    return {
      totalTracked: this.visibleClips.size,
      fullyVisible: clips.filter(c => c.visibilityRatio >= 0.9).length,
      partiallyVisible: clips.filter(c => c.visibilityRatio > 0 && c.visibilityRatio < 0.9).length,
      preloadReady: clips.filter(c => c.intersectionRatio > 0).length,
      highPriority: clips.filter(c => c.segment.priority === 'high').length,
      averageVisibility: clips.length > 0 ? 
        clips.reduce((sum, c) => sum + c.visibilityRatio, 0) / clips.length : 0
    };
  }

  /**
   * Clean up resources
   */
  public dispose(): void {
    this.intersectionObserver?.disconnect();
    this.visibleClips.clear();
  }
}
