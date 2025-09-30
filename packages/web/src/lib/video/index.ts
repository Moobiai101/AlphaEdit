/**
 * Video processing library exports
 */
import { webStorageManager } from '../storage/web-storage-manager';
import { VideoProcessingService } from './video-processing-service';

export { FFmpegProcessor } from './ffmpeg-processor';
export { WebCodecsProcessor } from './webcodecs-processor';
export { VideoProcessingService } from './video-processing-service';
// VideoPlayer removed - replaced by RemotionPlayerWrapper

// New Remotion-based video preview components
export { default as RemotionPlayerWrapper } from './remotion-player-wrapper';
export { 
  RemotionVideoComposition, 
  RemotionErrorBoundary,
  getRemotionComposition,
  timelineToRemotionDuration 
} from './remotion-video-preview';
export type { RemotionVideoPreviewProps } from './remotion-video-preview';

// Re-export types for convenience
export type {
  VideoProcessingJob,
  VideoOperation,
  VideoMetadata,
  VideoFrame,
  ProcessingProgress,
  VideoProcessingCapabilities,
  IVideoProcessor,
  VideoProcessingEvent,
  ProcessingEngine,
  WebCodecsConfig,
  FFmpegCommand
} from '@alphaedit/shared/types/video';

let _videoService: VideoProcessingService | null = null;
export const getVideoProcessingService = (): VideoProcessingService => {
  if (!_videoService) {
    _videoService = new VideoProcessingService(webStorageManager);
  }
  return _videoService;
};
