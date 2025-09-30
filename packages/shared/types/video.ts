/**
 * Video processing types for AlphaEdit
 * Used across web (FFmpeg.wasm + WebCodecs) and Android (FFmpeg Mobile)
 */

export interface VideoProcessingOptions {
  quality: 'low' | 'medium' | 'high' | 'original';
  format: 'mp4' | 'webm' | 'mov' | 'avi';
  codec: 'h264' | 'h265' | 'vp8' | 'vp9' | 'av1';
  bitrate?: number; // kbps
  fps?: number;
  resolution?: {
    width: number;
    height: number;
  };
  audioCodec?: 'aac' | 'mp3' | 'opus' | 'vorbis';
  audioBitrate?: number; // kbps
}

export interface VideoOperation {
  type: 'trim' | 'split' | 'merge' | 'resize' | 'crop' | 'filter' | 'transition' | 'overlay';
  id: string;
  startTime?: number; // seconds
  endTime?: number; // seconds
  position?: number; // seconds
  parameters?: Record<string, any>;
  mediaAssetId?: string;
  priority: number; // 0-100, higher = more priority
}

export interface VideoProcessingJob {
  id: string;
  projectId: string;
  operations: VideoOperation[];
  options: VideoProcessingOptions;
  outputPath: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  progress: number; // 0-100
  currentStage: string;
  errorMessage?: string;
  startTime?: Date;
  endTime?: Date;
  estimatedDuration?: number; // seconds
  actualDuration?: number; // seconds
}

export interface VideoProcessingCapabilities {
  hasWebCodecs: boolean;
  hasFFmpeg: boolean;
  maxFileSize: number;
  supportedFormats: string[];
  supportedCodecs: string[];
  hardwareAcceleration: boolean;
  estimatedPerformance: 'low' | 'medium' | 'high';
}

export interface VideoFrame {
  timestamp: number; // seconds
  data: any; // ImageBitmap | HTMLCanvasElement | Uint8Array | OffscreenCanvas
  width: number;
  height: number;
  format: 'rgba' | 'yuv420p' | 'rgb24';
}

export interface VideoMetadata {
  duration: number; // seconds
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  codec: string;
  format: string;
  hasAudio: boolean;
  audioCodec?: string;
  audioSampleRate?: number;
  audioChannels?: number;
  colorSpace?: string;
  pixelFormat?: string;
}

export interface ProcessingProgress {
  jobId: string;
  stage: string;
  progress: number; // 0-100
  currentOperation?: VideoOperation;
  framesProcessed?: number;
  totalFrames?: number;
  eta?: number; // seconds remaining
  throughput?: number; // frames per second
}

// WebCodecs specific types
export interface WebCodecsConfig {
  codec: string;
  width: number;
  height: number;
  bitrate?: number;
  framerate?: number;
  latencyMode?: 'quality' | 'realtime';
  hardwareAcceleration?: 'no-preference' | 'prefer-hardware' | 'prefer-software';
}

// FFmpeg specific types
export interface FFmpegCommand {
  inputs: string[];
  outputs: string[];
  filters: string[];
  arguments: string[];
  expectedDuration?: number;
}

export interface ProcessingEngine {
  name: 'webcodecs' | 'ffmpeg' | 'native';
  version: string;
  capabilities: VideoProcessingCapabilities;
}

// Event types for processing pipeline
export type VideoProcessingEvent = 
  | { type: 'job_queued'; job: VideoProcessingJob }
  | { type: 'job_started'; jobId: string }
  | { type: 'job_progress'; jobId: string; progress: ProcessingProgress }
  | { type: 'job_completed'; jobId: string; outputPath: string }
  | { type: 'job_failed'; jobId: string; error: string }
  | { type: 'job_cancelled'; jobId: string }
  | { type: 'engine_ready'; engine: ProcessingEngine }
  | { type: 'engine_error'; engine: string; error: string };

// Processing strategy interface
export interface IVideoProcessor {
  readonly name: string;
  readonly capabilities: VideoProcessingCapabilities;
  
  initialize(): Promise<void>;
  dispose(): Promise<void>;
  
  processVideo(job: VideoProcessingJob): Promise<string>;
  extractFrame(mediaAssetId: string, timestamp: number): Promise<VideoFrame>;
  extractMetadata(file: File | Blob | string): Promise<VideoMetadata>;
  
  // Real-time operations (WebCodecs preferred)
  createPreviewStream?(mediaAssetId: string): Promise<ReadableStream<VideoFrame>>;
  seekToTimestamp?(mediaAssetId: string, timestamp: number): Promise<VideoFrame>;
  
  // Batch operations (FFmpeg preferred)
  applyOperations?(operations: VideoOperation[], inputPath: string, outputPath: string): Promise<void>;
  
  on(event: string, callback: (data: any) => void): void;
  off(event: string, callback: (data: any) => void): void;
}
