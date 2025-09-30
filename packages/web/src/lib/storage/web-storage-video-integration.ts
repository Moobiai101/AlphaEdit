/**
 * Integration layer between WebStorageManager and Video Processing Service
 * 
 * Handles:
 * - Loading media assets for video processing
 * - Storing processed video outputs
 * - Managing video processing jobs in storage
 * - Caching video frames and metadata
 */

import { WebStorageManager } from './web-storage-manager';
import { getVideoProcessingService } from '../video';
import { 
  MediaAsset, 
  ProjectData,
  TimelineData,
  TimelineClip 
} from '@alphaedit/shared/types/storage';
import { 
  VideoProcessingJob, 
  VideoOperation, 
  VideoFrame,
  VideoMetadata 
} from '@alphaedit/shared/types/video';
import { generateUUID } from '@alphaedit/shared/utils/storage-utils';

export class WebStorageVideoIntegration {
  private storageManager: WebStorageManager;
  private videoProcessingService = getVideoProcessingService();
  private frameCache: Map<string, VideoFrame> = new Map();
  private metadataCache: Map<string, VideoMetadata> = new Map();

  constructor(storageManager: WebStorageManager) {
    this.storageManager = storageManager;
  }

  /**
   * Initialize the video processing integration
   */
  async initialize(): Promise<void> {
    await this.videoProcessingService.initialize();
    
    // Set up event handlers for caching
    this.videoProcessingService.on('job_completed', this.handleJobCompleted.bind(this));
    
    console.log('✅ Video processing integration initialized');
  }

  /**
   * Dispose of video processing resources
   */
  async dispose(): Promise<void> {
    await this.videoProcessingService.dispose();
    this.frameCache.clear();
    this.metadataCache.clear();
  }

  /**
   * Process timeline data to create video export job
   */
  async exportTimeline(
    projectData: ProjectData,
    exportOptions: {
      quality: 'low' | 'medium' | 'high' | 'original';
      format: 'mp4' | 'webm' | 'mov';
      resolution?: { width: number; height: number };
    }
  ): Promise<string> {
    const operations = await this.timelineToOperations(projectData.timeline);
    
    const job: Partial<VideoProcessingJob> = {
      projectId: generateUUID(),
      operations,
      options: {
        quality: exportOptions.quality,
        format: exportOptions.format,
        codec: 'h264',
        resolution: exportOptions.resolution || projectData.settings.resolution,
        fps: projectData.settings.frameRate,
      },
      outputPath: `export_${Date.now()}.${exportOptions.format}`,
    };

    return this.videoProcessingService.queueVideoProcessing(operations, job);
  }

  /**
   * Get video frame for timeline preview
   */
  async getTimelineFrame(
    mediaAssetId: string, 
    timestamp: number,
    useCache: boolean = true
  ): Promise<VideoFrame> {
    const cacheKey = `${mediaAssetId}_${timestamp}`;
    
    if (useCache && this.frameCache.has(cacheKey)) {
      return this.frameCache.get(cacheKey)!;
    }

    const frame = await this.videoProcessingService.extractFrame(mediaAssetId, timestamp);
    
    if (useCache) {
      this.frameCache.set(cacheKey, frame);
      
      // Limit cache size
      if (this.frameCache.size > 100) {
        const firstKey = this.frameCache.keys().next().value as string | undefined;
        if (firstKey) {
          const oldFrame = this.frameCache.get(firstKey);
          if (oldFrame?.data instanceof ImageBitmap) {
            oldFrame.data.close();
          }
          this.frameCache.delete(firstKey);
        }
      }
    }

    return frame;
  }

  /**
   * Get enhanced video metadata with caching
   */
  async getVideoMetadata(
    mediaAssetId: string,
    useCache: boolean = true
  ): Promise<VideoMetadata> {
    if (useCache && this.metadataCache.has(mediaAssetId)) {
      return this.metadataCache.get(mediaAssetId)!;
    }

    const mediaAsset = await this.storageManager.getMediaAsset(mediaAssetId);
    if (!mediaAsset) {
      throw new Error(`Media asset ${mediaAssetId} not found`);
    }

    // Get the file from storage
    const file = await this.getMediaAssetFile(mediaAsset);
    const metadata = await this.videoProcessingService.extractMetadata(file);
    
    if (useCache) {
      this.metadataCache.set(mediaAssetId, metadata);
    }

    return metadata;
  }

  /**
   * Create real-time preview stream for timeline playback
   */
  async createTimelinePreviewStream(
    timeline: TimelineData
  ): Promise<ReadableStream<VideoFrame> | null> {
    // For now, create preview for the first video clip
    const videoTrack = timeline.tracks.find(track => track.type === 'video');
    if (!videoTrack?.clips.length) {
      return null;
    }

    const firstClip = videoTrack.clips[0];
    return this.videoProcessingService.createPreviewStream(firstClip.mediaAssetId);
  }

  /**
   * Process video file on upload for metadata and thumbnails
   */
  async processUploadedVideo(
    file: File,
    projectId: string
  ): Promise<{ mediaAsset: MediaAsset; metadata: VideoMetadata }> {
    // Store the media asset first
    const mediaAssetId = await this.storageManager.storeMediaAsset(file, {
      projectId,
      fileType: 'video',
    });

    // Extract comprehensive metadata
    const metadata = await this.videoProcessingService.extractMetadata(file);
    
    // Update media asset with extracted metadata
    const mediaAsset = await this.storageManager.getMediaAsset(mediaAssetId);
    if (mediaAsset) {
      mediaAsset.duration = metadata.duration;
      mediaAsset.width = metadata.width;
      mediaAsset.height = metadata.height;
      mediaAsset.metadata = {
        ...mediaAsset.metadata,
        fps: metadata.fps,
        codec: metadata.codec,
        bitrate: metadata.bitrate,
        hasAudio: metadata.hasAudio,
        audioCodec: metadata.audioCodec,
      };
      
      // Save updated metadata
      await this.updateMediaAssetMetadata(mediaAssetId, mediaAsset.metadata);
    }

    // Generate thumbnails in the background
    this.generateThumbnailsInBackground(mediaAssetId, metadata.duration);

    return { mediaAsset: mediaAsset!, metadata };
  }

  /**
   * Get processing service metrics
   */
  getProcessingMetrics() {
    return this.videoProcessingService.getMetrics();
  }

  /**
   * Get available processing engines
   */
  getAvailableEngines() {
    return this.videoProcessingService.getAvailableEngines();
  }

  // Private helper methods

  private async timelineToOperations(timeline: TimelineData): Promise<VideoOperation[]> {
    const operations: VideoOperation[] = [];
    let operationIndex = 0;

    for (const track of timeline.tracks) {
      if (track.type !== 'video') continue;

      for (const clip of track.clips) {
        // Add trim operation
        if (clip.startTime !== 0 || clip.endTime !== clip.duration) {
          operations.push({
            type: 'trim',
            id: `trim_${operationIndex++}`,
            startTime: clip.startTime,
            endTime: clip.endTime,
            position: clip.trackPosition,
            mediaAssetId: clip.mediaAssetId,
            priority: 90,
          });
        }

        // Add transformation operations
        if (clip.transformations.scale.x !== 1 || clip.transformations.scale.y !== 1) {
          operations.push({
            type: 'resize',
            id: `resize_${operationIndex++}`,
            parameters: {
              scaleX: clip.transformations.scale.x,
              scaleY: clip.transformations.scale.y,
            },
            mediaAssetId: clip.mediaAssetId,
            priority: 80,
          });
        }

        // Add effects
        for (const effect of clip.effects) {
          operations.push({
            type: 'filter',
            id: `effect_${operationIndex++}`,
            parameters: {
              filter: effect.type,
              settings: effect,
            },
            mediaAssetId: clip.mediaAssetId,
            priority: 70,
          });
        }
      }
    }

    return operations;
  }

  private async getMediaAssetFile(mediaAsset: MediaAsset): Promise<File | Blob> {
    // This would retrieve the actual file data from IndexedDB
    // For now, return a placeholder
    throw new Error('File retrieval from storage not implemented yet');
  }

  private async updateMediaAssetMetadata(
    mediaAssetId: string, 
    metadata: Record<string, any>
  ): Promise<void> {
    // This would update the media asset metadata in storage
    // Implementation depends on the storage manager's update method
    console.log(`Updating metadata for ${mediaAssetId}:`, metadata);
  }

  private async generateThumbnailsInBackground(
    mediaAssetId: string, 
    duration: number
  ): Promise<void> {
    // Generate thumbnails at 10%, 25%, 50%, 75%, 90% of video duration
    const thumbnailPositions = [0.1, 0.25, 0.5, 0.75, 0.9];
    
    for (const position of thumbnailPositions) {
      const timestamp = duration * position;
      
      try {
        // This would use the storage manager's thumbnail generation
        await this.storageManager.generateThumbnail(mediaAssetId, timestamp);
      } catch (error) {
        console.warn(`Failed to generate thumbnail at ${timestamp}s:`, error);
      }
    }
  }

  private async handleJobCompleted(data: { jobId: string; outputPath: string }): Promise<void> {
    console.log(`✅ Video processing job ${data.jobId} completed: ${data.outputPath}`);
    
    // Here we could store the output file back to the storage manager
    // and update any related project data
  }
}
