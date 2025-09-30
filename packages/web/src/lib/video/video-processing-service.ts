/**
 * Production-grade Video Processing Service for AlphaEdit
 * 
 * Orchestrates between FFmpeg and WebCodecs processors:
 * - Intelligent engine selection
 * - Job queue management
 * - Performance monitoring
 * - Storage integration
 * - Error handling and recovery
 */

import { 
  VideoProcessingJob, 
  VideoOperation, 
  VideoMetadata, 
  VideoFrame,
  ProcessingProgress,
  VideoProcessingCapabilities,
  IVideoProcessor,
  VideoProcessingEvent,
  ProcessingEngine
} from '@alphaedit/shared/types/video';
import { 
  VIDEO_CONSTANTS, 
  VIDEO_ERRORS 
} from '@alphaedit/shared/constants/video';
import { 
  MediaAsset, 
  IStorageManager 
} from '@alphaedit/shared/types/storage';
import { createStorageError, generateUUID } from '@alphaedit/shared/utils/storage-utils';
import { FFmpegProcessor } from './ffmpeg-processor';
import { WebCodecsProcessor } from './webcodecs-processor';

interface QueuedJob {
  job: VideoProcessingJob;
  resolve: (result: string) => void;
  reject: (error: Error) => void;
  priority: number;
  createdAt: Date;
}

interface ProcessingMetrics {
  totalJobs: number;
  completedJobs: number;
  failedJobs: number;
  averageProcessingTime: number;
  currentLoad: number;
  enginePerformance: Map<string, number>;
}

export class VideoProcessingService {
  private ffmpegProcessor: FFmpegProcessor;
  private webCodecsProcessor: WebCodecsProcessor;
  private storageManager: IStorageManager;
  
  private jobQueue: QueuedJob[] = [];
  private activeJobs: Map<string, VideoProcessingJob> = new Map();
  private eventListeners: Map<string, Array<(data: any) => void>> = new Map();
  
  private isInitialized = false;
  private isProcessing = false;
  private metrics: ProcessingMetrics;
  private initializingPromise: Promise<void> | null = null;
  
  constructor(storageManager: IStorageManager) {
    this.storageManager = storageManager;
    // Wire FFmpeg to resolve blobs via storage manager
    this.ffmpegProcessor = new FFmpegProcessor(async (id: string) => {
      const asset = await this.storageManager.getMediaAsset(id);
      if (!asset) throw new Error(`Media asset not found: ${id}`);
      const possible = (asset as any).blob;
      if (possible instanceof Blob) return possible as Blob;
      throw new Error(`Asset blob missing for ${id}`);
    });
    this.webCodecsProcessor = new WebCodecsProcessor();
    
    this.metrics = {
      totalJobs: 0,
      completedJobs: 0,
      failedJobs: 0,
      averageProcessingTime: 0,
      currentLoad: 0,
      enginePerformance: new Map(),
    };
    
    this.setupEventHandlers();
  }

  /**
   * Initialize video processing service
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    if (this.initializingPromise) {
      return this.initializingPromise;
    }
 
    this.initializingPromise = (async () => {
      try {
        console.log('🚀 Initializing video processing service...');
        
        // Initialize processors in parallel
        const initPromises: Promise<void>[] = [];
        
        // Always try to initialize WebCodecs (non-blocking)
        if (this.webCodecsProcessor.capabilities.hasWebCodecs) {
          initPromises.push(
            this.webCodecsProcessor.initialize().catch(error => {
              console.warn('WebCodecs initialization failed:', error);
            })
          );
        }
        
        // Initialize FFmpeg (essential)
        initPromises.push(this.ffmpegProcessor.initialize());
        
        await Promise.allSettled(initPromises);
        
        this.isInitialized = true;
        this.startProcessingQueue();
        
        console.log('✅ Video processing service initialized');
        this.emit('engine_ready', { 
          engines: this.getAvailableEngines() 
        });
      } catch (error) {
        const errorMessage = `Failed to initialize video processing service: ${error}`;
        console.error('❌', errorMessage);
        throw createStorageError(
          VIDEO_ERRORS.ENGINE_NOT_READY,
          errorMessage,
          'VideoProcessingService.initialize'
        );
      } finally {
        this.initializingPromise = null;
      }
    })();

    return this.initializingPromise;
  }

  /**
   * Dispose of all processors and clean up
   */
  async dispose(): Promise<void> {
    this.isProcessing = false;
    
    // Cancel all queued jobs
    for (const queuedJob of this.jobQueue) {
      queuedJob.reject(new Error('Service shutting down'));
    }
    this.jobQueue.length = 0;
    
    // Wait for active jobs to complete or timeout
    const activeJobIds = Array.from(this.activeJobs.keys());
    if (activeJobIds.length > 0) {
      console.log(`⏳ Waiting for ${activeJobIds.length} active jobs to complete...`);
      await new Promise(resolve => setTimeout(resolve, 5000)); // 5 second grace period
    }
    
    // Dispose processors
    await Promise.allSettled([
      this.ffmpegProcessor.dispose(),
      this.webCodecsProcessor.dispose(),
    ]);
    
    this.activeJobs.clear();
    this.eventListeners.clear();
    this.isInitialized = false;
    
    console.log('🧹 Video processing service disposed');
  }

  /**
   * Queue video processing job with intelligent engine selection
   */
  async queueVideoProcessing(
    operations: VideoOperation[],
    options: Partial<VideoProcessingJob>
  ): Promise<string> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    const job: VideoProcessingJob = {
      id: generateUUID(),
      projectId: options.projectId || '',
      operations,
      options: options.options || { quality: 'medium', format: 'mp4', codec: 'h264' },
      outputPath: options.outputPath || `output_${Date.now()}.mp4`,
      status: 'queued',
      progress: 0,
      currentStage: 'queued',
      ...options,
    };

    return new Promise((resolve, reject) => {
      const queuedJob: QueuedJob = {
        job,
        resolve,
        reject,
        priority: this.calculateJobPriority(job),
        createdAt: new Date(),
      };

      this.jobQueue.push(queuedJob);
      this.jobQueue.sort((a, b) => b.priority - a.priority); // Higher priority first
      
      this.metrics.totalJobs++;
      this.emit('job_queued', { job });
      
      console.log(`📋 Queued job ${job.id} with priority ${queuedJob.priority}`);
    });
  }

  /**
   * Extract frame using the most appropriate engine
   */
  async extractFrame(mediaAssetId: string, timestamp: number): Promise<VideoFrame> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    // Try FFmpeg first; fall back to browser decode if needed
    try {
      return await this.ffmpegProcessor.extractFrame(mediaAssetId, timestamp);
    } catch (_err) {
      return await this.extractFrameViaBrowser(mediaAssetId, timestamp);
    }
  }

  private async extractFrameViaBrowser(mediaAssetId: string, timestamp: number): Promise<VideoFrame> {
    const asset = await this.storageManager.getMediaAsset(mediaAssetId);
    if (!asset) {
      throw createStorageError(
        VIDEO_ERRORS.FRAME_EXTRACTION_FAILED,
        `Asset not found: ${mediaAssetId}`,
        'VideoProcessingService.extractFrameViaBrowser'
      );
    }

    const blob: Blob | undefined = (asset as any).blob as Blob | undefined;
    if (!blob) {
      throw createStorageError(
        VIDEO_ERRORS.FRAME_EXTRACTION_FAILED,
        `Asset blob missing for ${mediaAssetId}`,
        'VideoProcessingService.extractFrameViaBrowser'
      );
    }

    return await new Promise<VideoFrame>((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const video = document.createElement('video');
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      (video as any).playsInline = true;
      video.muted = true;
      const cleanup = () => {
        video.src = '';
        URL.revokeObjectURL(url);
      };

      video.onloadedmetadata = () => {
        const clampTime = Math.min(
          Math.max(0, timestamp),
          Math.max(0.01, (isFinite(video.duration) ? video.duration : timestamp + 0.01) - 0.01)
        );
        const onSeeked = async () => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth || 1;
            canvas.height = video.videoHeight || 1;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas context unavailable');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const bitmap = await createImageBitmap(canvas);
            cleanup();
            resolve({
              timestamp: clampTime,
              data: bitmap,
              width: bitmap.width,
              height: bitmap.height,
              format: 'rgba',
            });
          } catch (e) {
            cleanup();
            reject(
              createStorageError(
                VIDEO_ERRORS.FRAME_EXTRACTION_FAILED,
                `Failed to capture frame: ${e}`,
                'VideoProcessingService.extractFrameViaBrowser'
              )
            );
          }
        };
        video.addEventListener('seeked', onSeeked, { once: true } as any);
        try {
          video.currentTime = clampTime;
        } catch {
          video.play().then(() => {
            setTimeout(() => { video.pause(); onSeeked(); }, 100);
          }).catch(() => onSeeked());
        }
      };
      video.onerror = () => {
        cleanup();
        reject(
          createStorageError(
            VIDEO_ERRORS.FRAME_EXTRACTION_FAILED,
            'Browser failed to decode video',
            'VideoProcessingService.extractFrameViaBrowser'
          )
        );
      };
      video.src = url;
    });
  }

  /**
   * Extract metadata using the most appropriate engine
   */
  async extractMetadata(file: File | Blob): Promise<VideoMetadata> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    // Prefer FFmpeg for comprehensive metadata (more complete)
    const processor = this.selectProcessor(['extractMetadata'], 'batch');
    return processor.extractMetadata(file);
  }

  /**
   * Create real-time preview stream
   */
  async createPreviewStream(mediaAssetId: string): Promise<ReadableStream<VideoFrame> | null> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    // Only WebCodecs supports real-time streaming
    if (this.webCodecsProcessor.createPreviewStream) {
      return this.webCodecsProcessor.createPreviewStream(mediaAssetId);
    }
    
    return null;
  }

  /**
   * Get current processing metrics
   */
  getMetrics(): ProcessingMetrics {
    return {
      ...this.metrics,
      currentLoad: this.activeJobs.size / VIDEO_CONSTANTS.MAX_CONCURRENT_JOBS,
    };
  }

  /**
   * Get available processing engines
   */
  getAvailableEngines(): ProcessingEngine[] {
    const engines: ProcessingEngine[] = [];
    
    if (this.ffmpegProcessor.capabilities.hasFFmpeg) {
      engines.push({
        name: 'ffmpeg',
        version: '0.12.4', // FFmpeg.wasm version
        capabilities: this.ffmpegProcessor.capabilities,
      });
    }
    
    if (this.webCodecsProcessor.capabilities.hasWebCodecs) {
      engines.push({
        name: 'webcodecs',
        version: 'native',
        capabilities: this.webCodecsProcessor.capabilities,
      });
    }
    
    return engines;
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
    // Forward events from processors
    const forwardEvents = ['job_started', 'job_progress', 'job_completed', 'job_failed'];
    
    for (const event of forwardEvents) {
      this.ffmpegProcessor.on(event, (data) => this.emit(event, data));
      this.webCodecsProcessor.on(event, (data) => this.emit(event, data));
    }
    
    // Handle job completion for metrics
    this.on('job_completed', (data) => {
      this.metrics.completedJobs++;
      this.activeJobs.delete(data.jobId);
    });
    
    this.on('job_failed', (data) => {
      this.metrics.failedJobs++;
      this.activeJobs.delete(data.jobId);
    });
  }

  private selectProcessor(
    requiredFeatures: string[], 
    preferredMode: 'realtime' | 'batch' = 'batch'
  ): IVideoProcessor {
    // Decision logic for processor selection
    
    // For real-time operations, prefer WebCodecs
    if (preferredMode === 'realtime' && this.webCodecsProcessor.capabilities.hasWebCodecs) {
      return this.webCodecsProcessor;
    }
    
    // For batch operations or when WebCodecs unavailable, use FFmpeg
    if (this.ffmpegProcessor.capabilities.hasFFmpeg) {
      return this.ffmpegProcessor;
    }
    
    // Fallback to WebCodecs if FFmpeg fails
    if (this.webCodecsProcessor.capabilities.hasWebCodecs) {
      return this.webCodecsProcessor;
    }
    
    throw createStorageError(
      VIDEO_ERRORS.ENGINE_NOT_READY,
      'No suitable video processor available',
      'VideoProcessingService.selectProcessor'
    );
  }

  private calculateJobPriority(job: VideoProcessingJob): number {
    let priority = 50; // Base priority
    
    // Higher priority for simpler operations
    const simpleOps = ['trim', 'extractFrame'];
    if (job.operations.every(op => simpleOps.includes(op.type))) {
      priority += 20;
    }
    
    // Higher priority for real-time operations
    if (job.operations.some(op => op.parameters?.realtime)) {
      priority += 30;
    }
    
    // Lower priority for large files
    if (job.operations.some(op => op.parameters?.fileSize > VIDEO_CONSTANTS.MAX_MOBILE_FILE_SIZE)) {
      priority -= 10;
    }
    
    return Math.max(0, Math.min(100, priority));
  }

  private async startProcessingQueue(): Promise<void> {
    if (this.isProcessing) return;
    
    this.isProcessing = true;
    
    while (this.isProcessing) {
      // Check if we can process more jobs
      if (this.activeJobs.size >= VIDEO_CONSTANTS.MAX_CONCURRENT_JOBS || this.jobQueue.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
        continue;
      }
      
      const queuedJob = this.jobQueue.shift();
      if (!queuedJob) continue;
      
      try {
        this.activeJobs.set(queuedJob.job.id, queuedJob.job);
        
        const processor = this.selectProcessorForJob(queuedJob.job);
        const startTime = Date.now();
        
        const result = await processor.processVideo(queuedJob.job);
        
        const duration = Date.now() - startTime;
        this.updatePerformanceMetrics(processor.name, duration);
        
        queuedJob.resolve(result);
        
      } catch (error) {
        console.error(`❌ Job ${queuedJob.job.id} failed:`, error);
        queuedJob.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  private selectProcessorForJob(job: VideoProcessingJob): IVideoProcessor {
    // Complex operations require FFmpeg
    const complexOps = ['merge', 'filter', 'transition', 'overlay'];
    const hasComplexOp = job.operations.some(op => complexOps.includes(op.type));
    
    if (hasComplexOp) {
      return this.ffmpegProcessor;
    }
    
    // For simple operations, prefer WebCodecs if available
    return this.selectProcessor([], 'realtime');
  }

  private updatePerformanceMetrics(engineName: string, duration: number): void {
    const current = this.metrics.enginePerformance.get(engineName) || 0;
    const updated = (current + duration) / 2; // Simple moving average
    this.metrics.enginePerformance.set(engineName, updated);
    
    // Update overall average
    const totalDuration = Array.from(this.metrics.enginePerformance.values()).reduce((a, b) => a + b, 0);
    this.metrics.averageProcessingTime = totalDuration / this.metrics.enginePerformance.size;
  }
}
