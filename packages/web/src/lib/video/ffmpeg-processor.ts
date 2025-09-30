/**
 * Production-grade FFmpeg.wasm processor for AlphaEdit
 * 
 * Handles complex video operations using FFmpeg.wasm with:
 * - Memory management and cleanup
 * - Error handling and fallbacks
 * - Progress tracking
 * - Performance optimization
 */

import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { 
  VideoProcessingJob, 
  VideoOperation, 
  VideoMetadata, 
  VideoFrame,
  ProcessingProgress,
  VideoProcessingCapabilities,
  IVideoProcessor,
  VideoProcessingEvent
} from '@alphaedit/shared/types/video';
import { 
  VIDEO_CONSTANTS, 
  VIDEO_ERRORS, 
  FFMPEG_PATHS 
} from '@alphaedit/shared/constants/video';
import { createStorageError } from '@alphaedit/shared/utils/storage-utils';

interface FFmpegProgressData {
  ratio: number;
  time: number;
}

export class FFmpegProcessor implements IVideoProcessor {
  public readonly name = 'ffmpeg';
  private ffmpeg: FFmpeg;
  private isInitialized = false;
  private eventListeners: Map<string, Array<(data: any) => void>> = new Map();
  private currentJob: VideoProcessingJob | null = null;
  private abortController: AbortController | null = null;

  public readonly capabilities: VideoProcessingCapabilities = {
    hasWebCodecs: false,
    hasFFmpeg: true,
    maxFileSize: VIDEO_CONSTANTS.MAX_FILE_SIZE,
    supportedFormats: [...VIDEO_CONSTANTS.SUPPORTED_VIDEO_FORMATS],
    supportedCodecs: Object.keys(VIDEO_CONSTANTS.VIDEO_CODECS),
    hardwareAcceleration: false,
    estimatedPerformance: 'medium',
  };

  constructor(private readonly getAssetBlob?: (id: string) => Promise<Blob>) {
    this.ffmpeg = new FFmpeg();
    this.setupEventHandlers();
  }

  /**
   * Initialize FFmpeg.wasm with CDN fallback
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;

    try {
      // Modern FFmpeg.wasm only needs core JS and WASM files
      // Resolve URLs safely. If environment provides a base path, use it; otherwise use CDN
      const resolveUrl = (url: string) => {
        try {
          // If url is absolute, new URL will succeed
          return new URL(url, (globalThis as any).location?.origin || undefined).toString();
        } catch {
          return url; // Fallback to provided string
        }
      };

      const coreURL = await toBlobURL(resolveUrl(FFMPEG_PATHS.CORE_JS), 'text/javascript');
      const wasmURL = await toBlobURL(resolveUrl(FFMPEG_PATHS.CORE_WASM), 'application/wasm');

      await this.ffmpeg.load({
        coreURL,
        wasmURL,
      });

      this.isInitialized = true;
      this.emit('engine_ready', { engine: this });
      
      console.log('✅ FFmpeg.wasm initialized successfully');
    } catch (error) {
      const errorMessage = `Failed to initialize FFmpeg.wasm: ${error}`;
      console.error('❌', errorMessage);
      this.emit('engine_error', { engine: this.name, error: errorMessage });
      throw createStorageError(
        VIDEO_ERRORS.ENGINE_NOT_READY,
        errorMessage,
        'FFmpegProcessor.initialize'
      );
    }
  }

  /**
   * Clean up FFmpeg resources
   */
  async dispose(): Promise<void> {
    if (this.abortController) {
      this.abortController.abort();
    }
    
    if (this.isInitialized && this.ffmpeg) {
      try {
        await this.ffmpeg.terminate();
      } catch (error) {
        console.warn('Warning: Failed to terminate FFmpeg cleanly:', error);
      }
    }
    
    this.isInitialized = false;
    this.currentJob = null;
    this.eventListeners.clear();
    console.log('🧹 FFmpeg processor disposed');
  }

  /**
   * Process video with complete operation pipeline
   */
  async processVideo(job: VideoProcessingJob): Promise<string> {
    if (!this.isInitialized) {
      throw createStorageError(
        VIDEO_ERRORS.ENGINE_NOT_READY,
        'FFmpeg not initialized',
        'FFmpegProcessor.processVideo'
      );
    }

    this.currentJob = job;
    this.abortController = new AbortController();
    
    try {
      this.emit('job_started', { jobId: job.id });
      
      // Sort operations by priority and dependencies
      const sortedOperations = this.optimizeOperationOrder(job.operations);
      
      let currentInput = '';
      let finalOutput = job.outputPath;
      
      for (let i = 0; i < sortedOperations.length; i++) {
        const operation = sortedOperations[i];
        const isLastOperation = i === sortedOperations.length - 1;
        
        // Check for abort
        if (this.abortController?.signal.aborted) {
          throw new Error('Processing cancelled');
        }
        
        // Set up input/output paths
        const inputPath = i === 0 ? await this.loadMediaAsset(operation.mediaAssetId!) : currentInput;
        const outputPath = isLastOperation ? finalOutput : `temp_${i}_${operation.id}.mp4`;
        
        // Execute operation
        await this.executeOperation(operation, inputPath, outputPath, job);
        
        // Update progress
        const progress = Math.round(((i + 1) / sortedOperations.length) * 100);
        this.emitProgress(job.id, operation.type, progress);
        
        currentInput = outputPath;
      }
      
      this.emit('job_completed', { jobId: job.id, outputPath: finalOutput });
      return finalOutput;
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.emit('job_failed', { jobId: job.id, error: errorMessage });
      throw createStorageError(
        VIDEO_ERRORS.PROCESSING_FAILED,
        errorMessage,
        'FFmpegProcessor.processVideo'
      );
    } finally {
      this.currentJob = null;
      this.abortController = null;
      await this.cleanup();
    }
  }

  /**
   * Extract single frame at timestamp
   */
  async extractFrame(mediaAssetId: string, timestamp: number): Promise<VideoFrame> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    try {
      const inputPath = await this.loadMediaAsset(mediaAssetId);
      const outputPath = `frame_${Date.now()}.png`;
      
      // Extract frame using FFmpeg
      await this.ffmpeg.exec([
        '-i', inputPath,
        '-ss', timestamp.toString(),
        '-vframes', '1',
        '-f', 'image2',
        '-vcodec', 'png',
        outputPath
      ]);
      
      // Read the generated frame
      const frameData = this.ffmpeg.readFile(outputPath) as Uint8Array;
      
      // Convert to ImageBitmap for consistent interface
      const arrayBuffer = new ArrayBuffer(frameData.byteLength);
      new Uint8Array(arrayBuffer).set(frameData);
      const blob = new Blob([arrayBuffer as ArrayBuffer], { type: 'image/png' });
      const imageBitmap = await createImageBitmap(blob);
      
      // Clean up
      this.ffmpeg.deleteFile(outputPath);
      
      return {
        timestamp,
        data: imageBitmap,
        width: imageBitmap.width,
        height: imageBitmap.height,
        format: 'rgba'
      };
      
    } catch (error) {
      throw createStorageError(
        VIDEO_ERRORS.FRAME_EXTRACTION_FAILED,
        `Failed to extract frame: ${error}`,
        'FFmpegProcessor.extractFrame'
      );
    }
  }

  /**
   * Extract comprehensive video metadata
   */
  async extractMetadata(file: File | Blob | string): Promise<VideoMetadata> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    try {
      let inputPath: string;
      
      if (typeof file === 'string') {
        inputPath = file;
      } else {
        inputPath = `input_${Date.now()}.mp4`;
        await this.ffmpeg.writeFile(inputPath, await fetchFile(file));
      }
      
      // Use ffprobe to get detailed metadata
      await this.ffmpeg.exec([
        '-i', inputPath,
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        'metadata.json'
      ]);
      
      const metadataRaw = this.ffmpeg.readFile('metadata.json') as Uint8Array;
      const metadataStr = new TextDecoder().decode(metadataRaw);
      const metadata = JSON.parse(metadataStr);
      
      // Parse FFprobe output
      const videoStream = metadata.streams.find((s: any) => s.codec_type === 'video');
      const audioStream = metadata.streams.find((s: any) => s.codec_type === 'audio');
      
      if (!videoStream) {
        throw new Error('No video stream found');
      }
      
      const result: VideoMetadata = {
        duration: parseFloat(metadata.format.duration),
        width: videoStream.width,
        height: videoStream.height,
        fps: eval(videoStream.r_frame_rate), // e.g., "30/1" -> 30
        bitrate: parseInt(metadata.format.bit_rate),
        codec: videoStream.codec_name,
        format: metadata.format.format_name,
        hasAudio: !!audioStream,
        audioCodec: audioStream?.codec_name,
        audioSampleRate: audioStream ? parseInt(audioStream.sample_rate) : undefined,
        audioChannels: audioStream?.channels,
        colorSpace: videoStream.color_space,
        pixelFormat: videoStream.pix_fmt,
      };
      
      // Clean up
      this.ffmpeg.deleteFile('metadata.json');
      if (typeof file !== 'string') {
        this.ffmpeg.deleteFile(inputPath);
      }
      
      return result;
      
    } catch (error) {
      throw createStorageError(
        VIDEO_ERRORS.METADATA_EXTRACTION_FAILED,
        `Failed to extract metadata: ${error}`,
        'FFmpegProcessor.extractMetadata'
      );
    }
  }

  /**
   * Apply batch operations efficiently
   */
  async applyOperations(
    operations: VideoOperation[], 
    inputPath: string, 
    outputPath: string
  ): Promise<void> {
    const sortedOps = this.optimizeOperationOrder(operations);
    
    for (const operation of sortedOps) {
      await this.executeOperation(operation, inputPath, outputPath);
    }
  }

  // Event handling
  on(event: string, callback: (data: any) => void): void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, []);
    }
    this.eventListeners.get(event)!.push(callback);
  }

  off(event: string, callback: (data: any) => void): void {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      const index = listeners.indexOf(callback);
      if (index > -1) {
        listeners.splice(index, 1);
      }
    }
  }

  private emit(event: string, data: any): void {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.forEach(callback => callback(data));
    }
  }

  private setupEventHandlers(): void {
    this.ffmpeg.on('progress', (progress: FFmpegProgressData) => {
      if (this.currentJob) {
        const percentage = Math.round(progress.ratio * 100);
        this.emitProgress(this.currentJob.id, 'processing', percentage);
      }
    });

    this.ffmpeg.on('log', ({ type, message }: { type: string; message: string }) => {
      if (type === 'error') {
        console.error('FFmpeg error:', message);
      }
    });
  }

  private async executeOperation(
    operation: VideoOperation,
    inputPath: string,
    outputPath: string,
    job?: VideoProcessingJob
  ): Promise<void> {
    const args: string[] = ['-i', inputPath];
    
    switch (operation.type) {
      case 'trim':
        if (operation.startTime !== undefined) {
          args.push('-ss', operation.startTime.toString());
        }
        if (operation.endTime !== undefined) {
          args.push('-t', (operation.endTime - (operation.startTime || 0)).toString());
        }
        break;
        
      case 'resize':
        if (operation.parameters?.width && operation.parameters?.height) {
          args.push('-vf', `scale=${operation.parameters.width}:${operation.parameters.height}`);
        }
        break;
        
      case 'crop':
        if (operation.parameters) {
          const { x, y, width, height } = operation.parameters;
          args.push('-vf', `crop=${width}:${height}:${x}:${y}`);
        }
        break;
        
      case 'filter':
        if (operation.parameters?.filter) {
          args.push('-vf', operation.parameters.filter);
        }
        break;
    }
    
    // Add quality settings from job options
    if (job?.options) {
      if (job.options.codec) {
        args.push('-c:v', this.getFFmpegCodec(job.options.codec));
      }
      if (job.options.bitrate) {
        args.push('-b:v', `${job.options.bitrate}k`);
      }
      if (job.options.fps) {
        args.push('-r', job.options.fps.toString());
      }
    }
    
    args.push('-y', outputPath); // Overwrite output
    
    await this.ffmpeg.exec(args);
  }

  private optimizeOperationOrder(operations: VideoOperation[]): VideoOperation[] {
    // Sort by priority (higher first), then by dependency order
    return operations.sort((a, b) => {
      if (a.priority !== b.priority) {
        return b.priority - a.priority;
      }
      
      // Logical operation order for efficiency
      const operationOrder = ['trim', 'crop', 'resize', 'filter', 'overlay'];
      const aIndex = operationOrder.indexOf(a.type);
      const bIndex = operationOrder.indexOf(b.type);
      
      return aIndex - bIndex;
    });
  }

  private async loadMediaAsset(mediaAssetId: string): Promise<string> {
    if (!this.getAssetBlob) {
      throw new Error('No asset blob resolver configured');
    }
    const blob = await this.getAssetBlob(mediaAssetId);
    const ext = (blob as any).type?.includes('webm') ? 'webm' : (blob as any).type?.includes('mp4') ? 'mp4' : 'mp4';
    const inputPath = `input_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
    await this.ffmpeg.writeFile(inputPath, await fetchFile(blob));
    return inputPath;
  }

  private getFFmpegCodec(codec: string): string {
    const codecMap: Record<string, string> = {
      'h264': 'libx264',
      'h265': 'libx265', 
      'vp8': 'libvpx',
      'vp9': 'libvpx-vp9',
      'av1': 'libaom-av1',
    };
    return codecMap[codec] || 'libx264';
  }

  private emitProgress(jobId: string, stage: string, progress: number): void {
    const progressData: ProcessingProgress = {
      jobId,
      stage,
      progress,
      currentOperation: this.currentJob?.operations.find(op => op.type === stage),
    };
    
    this.emit('job_progress', { jobId, progress: progressData });
  }

  private async cleanup(): Promise<void> {
    // Clean up temporary files
    try {
      const files = this.ffmpeg.listDir('/');
      for (const file of files) {
        if (file.name.startsWith('temp_') || file.name.startsWith('frame_')) {
          try {
            this.ffmpeg.deleteFile(file.name);
          } catch (error) {
            // Ignore cleanup errors
          }
        }
      }
    } catch (error) {
      // Ignore if listDir fails
    }
  }
}
