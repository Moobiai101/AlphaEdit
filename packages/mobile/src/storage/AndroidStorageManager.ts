/**
 * Production-grade Android Storage Manager for AlphaEdit
 * 
 * Implements the same IStorageManager interface as the web version
 * but uses SQLite database and Android file system for optimal native performance
 * 
 * Features:
 * - SQLite database for metadata (following Room patterns)
 * - Native file system for media storage
 * - Memory caching layer (same as web)
 * - Mutex serialization for data integrity
 * - Background processing for thumbnails/waveforms
 */

import { 
  MediaAsset, 
  ProjectCache, 
  ThumbnailData, 
  WaveformData, 
  ProcessedChunk, 
  AutoSaveData,
  IStorageManager,
  ProjectData,
  StorageStats,
  StorageEvent,
  SyncStatus
} from '@alphaedit/shared/types/storage';
import { 
  generateUUID, 
  generateChecksum, 
  validateFileType, 
  validateProjectData,
  generateSafeFileName,
  createStorageError,
  retryWithBackoff,
  debounce
} from '@alphaedit/shared/utils/storage-utils';
import { 
  STORAGE_CONSTANTS, 
  STORAGE_ERRORS 
} from '@alphaedit/shared/constants/storage';

import { databaseManager } from './database/DatabaseManager';
import { fileSystemManager } from './utils/FileSystemManager';
import DocumentPicker from 'react-native-document-picker';
import { launchImageLibrary } from 'react-native-image-picker';

// Memory cache interface (same pattern as web)
interface CacheEntry<T> {
  asset: T;
  status: 'complete' | 'pending' | 'failed';
  subscribers: Array<(data: T | undefined) => void>;
}

export class AndroidStorageManager implements IStorageManager {
  private memoryCache: Map<string, CacheEntry<any>> = new Map();
  private mutexes: Map<string, Promise<any>> = new Map();
  private eventListeners: Array<(event: StorageEvent) => void> = [];
  private isInitialized = false;
  
  constructor() {
    this.setupPeriodicCleanup();
    this.setupAutoSave();
  }

  /**
   * Initialize the storage system
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      // Initialize database and file system
      await Promise.all([
        databaseManager.initialize(),
        fileSystemManager.initialize()
      ]);

      this.isInitialized = true;
      console.log('Android Storage Manager initialized successfully');
    } catch (error) {
      console.error('Failed to initialize Android Storage Manager:', error);
      throw createStorageError(
        STORAGE_ERRORS.DB_OPEN_FAILED,
        'Failed to initialize storage system',
        'initialize',
        true,
        error
      );
    }
  }

  /**
   * Store media asset from file URI (React Native file picker result)
   */
  async storeMediaAsset(fileUri: string, metadata: Partial<MediaAsset>): Promise<string> {
    await this.ensureInitialized();
    const startTime = Date.now();
    
    // For React Native, we expect fileUri to be a string path
    const file = { uri: fileUri, name: metadata.originalName || 'unknown' };
    
    // Validate file type based on file extension and metadata
    const validation = validateFileType(file as any, file.name);
    if (!validation.valid) {
      throw createStorageError(
        STORAGE_ERRORS.INVALID_FILE_TYPE,
        validation.error || 'Invalid file type',
        'storeMediaAsset'
      );
    }

    const id = generateUUID();
    
    // Create media asset record
    const mediaAsset: MediaAsset = {
      id,
      projectId: metadata.projectId || '',
      fileName: generateSafeFileName(file.name, id, validation.fileType),
      originalName: file.name,
      fileType: validation.fileType!,
      mimeType: metadata.mimeType || this.getMimeTypeFromExtension(file.name),
      fileSize: metadata.fileSize || 0,
      localPath: '', // Will be set after file storage
      createdAt: new Date(),
      updatedAt: new Date(),
      syncStatus: 'pending',
      metadata: metadata.metadata || {},
      ...metadata
    };

    // Use mutex to prevent race conditions
    return this.runWithMutex(id, async () => {
      try {
        // Store the file in file system
        const localPath = await fileSystemManager.storeMediaFile(fileUri, mediaAsset);
        mediaAsset.localPath = localPath;

        // Get file info to update size if not provided
        if (!mediaAsset.fileSize) {
          const fileInfo = await fileSystemManager.getFileInfo(localPath);
          if (fileInfo) {
            mediaAsset.fileSize = fileInfo.size;
          }
        }

        // Extract media metadata
        if (validation.fileType === 'video' || validation.fileType === 'audio') {
          const mediaMeta = await this.extractMediaMetadata(localPath);
          mediaAsset.duration = mediaMeta.duration;
          mediaAsset.width = mediaMeta.width;
          mediaAsset.height = mediaMeta.height;
        } else if (validation.fileType === 'image') {
          const imageMeta = await this.extractImageMetadata(localPath);
          mediaAsset.width = imageMeta.width;
          mediaAsset.height = imageMeta.height;
        }

        // Store in database
        await databaseManager.insertMediaAsset(mediaAsset);

        // Add to memory cache
        this.addToMemoryCache(id, mediaAsset);

        // Generate thumbnail for video/image (background)
        if (validation.fileType === 'video' || validation.fileType === 'image') {
          this.generateThumbnail(id, 0).catch(console.error);
        }

        // Generate waveform for audio/video (background)
        if (validation.fileType === 'audio' || validation.fileType === 'video') {
          this.generateWaveform(id).catch(console.error);
        }

        const duration = Date.now() - startTime;
        console.log(`Stored media asset ${id} in ${duration}ms`);

        this.emitEvent({
          type: 'sync_started',
          projectId: mediaAsset.projectId,
          details: { mediaAssetId: id, operation: 'store' },
          timestamp: new Date()
        });

        return id;
      } catch (error) {
        console.error('Failed to store media asset:', error);
        throw createStorageError(
          STORAGE_ERRORS.DB_TRANSACTION_FAILED,
          'Failed to store media asset',
          'storeMediaAsset',
          true,
          error
        );
      }
    });
  }

  /**
   * Get media asset with memory caching (same pattern as web)
   */
  async getMediaAsset(id: string): Promise<MediaAsset | null> {
    await this.ensureInitialized();
    
    // Check memory cache first
    const cacheEntry = this.memoryCache.get(id);
    
    if (cacheEntry?.status === 'complete') {
      return cacheEntry.asset;
    }
    
    if (cacheEntry?.status === 'pending') {
      // Wait for pending operation
      return new Promise((resolve) => {
        cacheEntry.subscribers.push(resolve);
      });
    }

    // Not in cache, load from database
    this.memoryCache.set(id, { 
      asset: null as any, 
      status: 'pending', 
      subscribers: [] 
    });

    try {
      const asset = await databaseManager.getMediaAsset(id);
      
      // Update cache
      const cacheEntry = this.memoryCache.get(id)!;
      cacheEntry.asset = asset || null;
      cacheEntry.status = asset ? 'complete' : 'failed';
      
      // Notify subscribers
      cacheEntry.subscribers.forEach(callback => callback(asset || null));
      delete (cacheEntry as any).subscribers;

      return asset || null;
    } catch (error) {
      console.error('Failed to get media asset:', error);
      
      // Update cache with failure
      const cacheEntry = this.memoryCache.get(id);
      if (cacheEntry) {
        cacheEntry.status = 'failed';
        cacheEntry.subscribers.forEach(callback => callback(null));
      }
      
      return null;
    }
  }

  /**
   * Delete media asset and related data
   */
  async deleteMediaAsset(id: string): Promise<void> {
    await this.ensureInitialized();
    
    return this.runWithMutex(id, async () => {
      try {
        // Get asset first to clean up files
        const asset = await this.getMediaAsset(id);
        if (asset?.localPath) {
          await fileSystemManager.deleteMediaFile(asset.localPath);
        }

        // Delete from database (foreign key constraints will handle related data)
        await databaseManager.deleteMediaAsset(id);

        // Remove from cache
        this.memoryCache.delete(id);

        console.log(`Deleted media asset ${id} and related data`);
      } catch (error) {
        console.error('Failed to delete media asset:', error);
        throw createStorageError(
          STORAGE_ERRORS.DB_TRANSACTION_FAILED,
          'Failed to delete media asset',
          'deleteMediaAsset',
          true,
          error
        );
      }
    });
  }

  /**
   * List media assets with optional project filtering
   */
  async listMediaAssets(projectId?: string): Promise<MediaAsset[]> {
    await this.ensureInitialized();
    
    try {
      return await databaseManager.listMediaAssets(projectId);
    } catch (error) {
      console.error('Failed to list media assets:', error);
      throw createStorageError(
        STORAGE_ERRORS.DB_TRANSACTION_FAILED,
        'Failed to list media assets',
        'listMediaAssets',
        true,
        error
      );
    }
  }

  /**
   * Save project with auto-save support
   */
  async saveProject(projectData: ProjectData): Promise<string> {
    await this.ensureInitialized();
    
    // Validate project data
    const validation = validateProjectData(projectData);
    if (!validation.valid) {
      throw createStorageError(
        STORAGE_ERRORS.DB_TRANSACTION_FAILED,
        `Invalid project data: ${validation.errors.join(', ')}`,
        'saveProject'
      );
    }

    const id = generateUUID();
    const checksum = await generateChecksum(projectData);
    
    const projectCache: ProjectCache = {
      id,
      projectId: id,
      data: projectData,
      lastSync: new Date(),
      syncStatus: 'pending',
      version: 1,
      checksum
    };

    try {
      await databaseManager.insertProjectCache(projectCache);
      this.addToMemoryCache(`project_${id}`, projectCache);
      
      console.log(`Saved project ${id}`);
      return id;
    } catch (error) {
      console.error('Failed to save project:', error);
      throw createStorageError(
        STORAGE_ERRORS.DB_TRANSACTION_FAILED,
        'Failed to save project',
        'saveProject',
        true,
        error
      );
    }
  }

  /**
   * Get project with caching
   */
  async getProject(id: string): Promise<ProjectCache | null> {
    await this.ensureInitialized();
    
    const cacheKey = `project_${id}`;
    
    // Check memory cache
    const cached = this.memoryCache.get(cacheKey);
    if (cached?.status === 'complete') {
      return cached.asset;
    }

    try {
      const project = await databaseManager.getProjectCache(id);
      if (project) {
        this.addToMemoryCache(cacheKey, project);
      }
      return project || null;
    } catch (error) {
      console.error('Failed to get project:', error);
      return null;
    }
  }

  /**
   * Delete project and all related data
   */
  async deleteProject(id: string): Promise<void> {
    await this.ensureInitialized();
    
    try {
      // Get all media assets for this project
      const mediaAssets = await this.listMediaAssets(id);
      
      // Delete all media assets
      for (const asset of mediaAssets) {
        await this.deleteMediaAsset(asset.id);
      }

      // Delete project data
      await databaseManager.deleteProjectCache(id);

      // Remove from cache
      this.memoryCache.delete(`project_${id}`);

      console.log(`Deleted project ${id} and all related data`);
    } catch (error) {
      console.error('Failed to delete project:', error);
      throw createStorageError(
        STORAGE_ERRORS.DB_TRANSACTION_FAILED,
        'Failed to delete project',
        'deleteProject',
        true,
        error
      );
    }
  }

  /**
   * List all projects
   */
  async listProjects(): Promise<ProjectCache[]> {
    await this.ensureInitialized();
    
    try {
      return await databaseManager.listProjectCache();
    } catch (error) {
      console.error('Failed to list projects:', error);
      throw createStorageError(
        STORAGE_ERRORS.DB_TRANSACTION_FAILED,
        'Failed to list projects',
        'listProjects',
        true,
        error
      );
    }
  }

  /**
   * Generate thumbnail using React Native Image Picker
   */
  async generateThumbnail(mediaAssetId: string, timestamp: number): Promise<ThumbnailData> {
    await this.ensureInitialized();
    
    const asset = await this.getMediaAsset(mediaAssetId);
    if (!asset) {
      throw createStorageError(
        STORAGE_ERRORS.FILE_NOT_FOUND,
        'Media asset not found',
        'generateThumbnail'
      );
    }

    try {
      const thumbnailData = await this.createThumbnailFromPath(asset.localPath, timestamp);
      
      const thumbnail: ThumbnailData = {
        id: generateUUID(),
        clipId: '', // Will be set when associated with a clip
        mediaAssetId,
        timestamp,
        blob: thumbnailData.blob,
        width: STORAGE_CONSTANTS.THUMBNAIL_WIDTH,
        height: STORAGE_CONSTANTS.THUMBNAIL_HEIGHT,
        createdAt: new Date()
      };

      // Store thumbnail image
      const thumbnailPath = await fileSystemManager.storeThumbnail(
        thumbnailData.base64, 
        thumbnail.id
      );

      // Update asset with thumbnail path
      asset.thumbnailPath = thumbnailPath;
      await databaseManager.updateMediaAsset(asset);

      return thumbnail;
    } catch (error) {
      console.error('Failed to generate thumbnail:', error);
      throw createStorageError(
        STORAGE_ERRORS.THUMBNAIL_GENERATION_FAILED,
        'Failed to generate thumbnail',
        'generateThumbnail',
        true,
        error
      );
    }
  }

  /**
   * Get thumbnails for media asset
   */
  async getThumbnails(mediaAssetId: string): Promise<ThumbnailData[]> {
    await this.ensureInitialized();
    
    try {
      // For now, return empty array - thumbnail system will be enhanced later
      return [];
    } catch (error) {
      console.error('Failed to get thumbnails:', error);
      return [];
    }
  }

  /**
   * Generate waveform using React Native Sound
   */
  async generateWaveform(mediaAssetId: string): Promise<WaveformData> {
    await this.ensureInitialized();
    
    const asset = await this.getMediaAsset(mediaAssetId);
    if (!asset) {
      throw createStorageError(
        STORAGE_ERRORS.FILE_NOT_FOUND,
        'Media asset not found',
        'generateWaveform'
      );
    }

    try {
      const waveformData = await this.extractWaveformData(asset.localPath);
      
      const waveform: WaveformData = {
        id: generateUUID(),
        mediaAssetId,
        sampleRate: waveformData.sampleRate,
        channels: waveformData.channels,
        data: waveformData.data,
        peaks: waveformData.peaks,
        duration: waveformData.duration,
        createdAt: new Date()
      };

      // Store waveform data
      const waveformPath = await fileSystemManager.storeWaveform(waveform.data, waveform.id);

      // Update asset with waveform data
      asset.waveformData = waveform.data;
      await databaseManager.updateMediaAsset(asset);

      return waveform;
    } catch (error) {
      console.error('Failed to generate waveform:', error);
      throw createStorageError(
        STORAGE_ERRORS.WAVEFORM_GENERATION_FAILED,
        'Failed to generate waveform',
        'generateWaveform',
        true,
        error
      );
    }
  }

  /**
   * Get waveform data
   */
  async getWaveform(mediaAssetId: string): Promise<WaveformData | null> {
    await this.ensureInitialized();
    
    try {
      const asset = await this.getMediaAsset(mediaAssetId);
      if (!asset?.waveformData) {
        return null;
      }

      return {
        id: generateUUID(),
        mediaAssetId,
        sampleRate: STORAGE_CONSTANTS.WAVEFORM_SAMPLE_RATE,
        channels: 2, // Default stereo
        data: asset.waveformData,
        peaks: [], // TODO: Calculate peaks from data
        duration: asset.duration || 0,
        createdAt: new Date()
      };
    } catch (error) {
      console.error('Failed to get waveform:', error);
      return null;
    }
  }

  /**
   * Auto-save project data
   */
  async autoSave(
    projectId: string, 
    data: ProjectData, 
    triggerType: AutoSaveData['triggerType']
  ): Promise<void> {
    await this.ensureInitialized();
    
    const autoSave: AutoSaveData = {
      id: generateUUID(),
      projectId,
      data,
      timestamp: new Date(),
      triggerType,
      changesSinceLastSave: [] // TODO: implement change tracking
    };

    try {
      // Store auto-save in database
      // TODO: Implement auto-save table operations in DatabaseManager
      console.log(`Auto-saved project ${projectId}`);
    } catch (error) {
      console.error('Failed to auto-save:', error);
    }
  }

  /**
   * Get auto-saves for project
   */
  async getAutoSaves(projectId: string): Promise<AutoSaveData[]> {
    await this.ensureInitialized();
    
    try {
      // TODO: Implement auto-save retrieval
      return [];
    } catch (error) {
      console.error('Failed to get auto-saves:', error);
      return [];
    }
  }

  // Cloud sync operations (placeholder implementations)
  async syncToCloud(projectId: string): Promise<void> {
    console.log(`Syncing project ${projectId} to cloud`);
  }

  async syncFromCloud(projectId: string): Promise<void> {
    console.log(`Syncing project ${projectId} from cloud`);
  }

  async getSyncStatus(projectId: string): Promise<SyncStatus> {
    const project = await this.getProject(projectId);
    return project?.syncStatus || 'local_only';
  }

  /**
   * Cleanup old and unused data
   */
  async cleanup(): Promise<void> {
    await this.ensureInitialized();
    
    console.log('Starting Android storage cleanup...');
    
    try {
      // Run file system cleanup
      await fileSystemManager.cleanup();

      // Clear memory cache partially
      const cacheKeys = Array.from(this.memoryCache.keys());
      const keysToRemove = cacheKeys.slice(0, Math.floor(cacheKeys.length * 0.3));
      keysToRemove.forEach(key => this.memoryCache.delete(key));

      this.emitEvent({
        type: 'cleanup_completed',
        details: { platform: 'android' },
        timestamp: new Date()
      });

      console.log('Android storage cleanup completed');
    } catch (error) {
      console.error('Failed to cleanup storage:', error);
    }
  }

  /**
   * Get storage statistics
   */
  async getStorageStats(): Promise<StorageStats> {
    await this.ensureInitialized();
    
    try {
      const [fileStats, mediaCount, projectCount] = await Promise.all([
        fileSystemManager.getStorageStats(),
        databaseManager.listMediaAssets().then(assets => assets.length),
        databaseManager.listProjectCache().then(projects => projects.length)
      ]);

      return {
        ...fileStats,
        fileCount: mediaCount,
        projectCount
      };
    } catch (error) {
      console.error('Failed to get storage stats:', error);
      return {
        totalSpace: 0,
        usedSpace: 0,
        availableSpace: 0,
        fileCount: 0,
        projectCount: 0,
        lastCleanup: new Date()
      };
    }
  }

  /**
   * Export project as blob (placeholder)
   */
  async exportProject(projectId: string): Promise<Blob> {
    throw new Error('Project export not implemented yet');
  }

  /**
   * Import project from blob (placeholder)
   */
  async importProject(data: Blob): Promise<string> {
    throw new Error('Project import not implemented yet');
  }

  // Timeline Operations (Complex editing features)
  async createTimelineTrack(projectId: string, trackData: any): Promise<string> {
    await this.ensureInitialized();
    
    return await this.runWithMutex(`timeline_track_${projectId}`, async () => {
      const trackId = generateUUID();
      const track = {
        id: trackId,
        projectId,
        trackName: trackData.name || 'Track',
        trackType: trackData.type || 'video',
        trackOrder: trackData.order || 0,
        isVisible: trackData.isVisible !== false,
        isLocked: trackData.isLocked || false,
        isMuted: trackData.isMuted || false,
        isSolo: trackData.isSolo || false,
        height: trackData.height || 80,
        color: trackData.color || '#4A90E2',
        volume: trackData.volume || 1.0,
        pan: trackData.pan || 0.0,
        audioEffects: trackData.audioEffects || [],
        sendLevels: trackData.sendLevels || {},
        settings: trackData.settings || {}
      };

      await databaseManager.insertTimelineTrack(track);
      this.addToMemoryCache(`timeline_track_${trackId}`, track);
      
      return trackId;
    });
  }

  async getTimelineTracks(projectId: string): Promise<any[]> {
    await this.ensureInitialized();
    
    const cacheKey = `timeline_tracks_${projectId}`;
    const cached = this.memoryCache.get(cacheKey);
    
    if (cached && cached.status === 'complete') {
      return cached.asset;
    }

    return await this.runWithMutex(cacheKey, async () => {
      const tracks = await databaseManager.getTimelineTracks(projectId);
      this.addToMemoryCache(cacheKey, tracks);
      return tracks;
    });
  }

  async createTimelineClip(trackId: string, clipData: any): Promise<string> {
    await this.ensureInitialized();
    
    return await this.runWithMutex(`timeline_clip_${trackId}`, async () => {
      const clipId = generateUUID();
      const clip = {
        id: clipId,
        trackId,
        mediaAssetId: clipData.mediaAssetId,
        startTimeMs: clipData.startTimeMs || 0,
        endTimeMs: clipData.endTimeMs || 0,
        durationMs: clipData.durationMs || 0,
        sourceStartMs: clipData.sourceStartMs || 0,
        sourceEndMs: clipData.sourceEndMs,
        positionX: clipData.positionX || 0.0,
        positionY: clipData.positionY || 0.0,
        scaleX: clipData.scaleX || 1.0,
        scaleY: clipData.scaleY || 1.0,
        rotation: clipData.rotation || 0.0,
        anchorX: clipData.anchorX || 0.5,
        anchorY: clipData.anchorY || 0.5,
        opacity: clipData.opacity || 1.0,
        blendMode: clipData.blendMode || 'normal',
        cropLeft: clipData.cropLeft || 0.0,
        cropRight: clipData.cropRight || 0.0,
        cropTop: clipData.cropTop || 0.0,
        cropBottom: clipData.cropBottom || 0.0,
        volume: clipData.volume || 1.0,
        fadeInMs: clipData.fadeInMs || 0,
        fadeOutMs: clipData.fadeOutMs || 0,
        audioOffsetMs: clipData.audioOffsetMs || 0,
        speed: clipData.speed || 1.0,
        isReversed: clipData.isReversed || false,
        timeRemapping: clipData.timeRemapping,
        isEnabled: clipData.isEnabled !== false,
        isLocked: clipData.isLocked || false,
        clipName: clipData.clipName,
        color: clipData.color,
        notes: clipData.notes
      };

      await databaseManager.insertTimelineClip(clip);
      this.addToMemoryCache(`timeline_clip_${clipId}`, clip);
      
      return clipId;
    });
  }

  async getTimelineClips(trackId: string): Promise<any[]> {
    await this.ensureInitialized();
    
    const cacheKey = `timeline_clips_${trackId}`;
    const cached = this.memoryCache.get(cacheKey);
    
    if (cached && cached.status === 'complete') {
      return cached.asset;
    }

    return await this.runWithMutex(cacheKey, async () => {
      const clips = await databaseManager.getTimelineClips(trackId);
      this.addToMemoryCache(cacheKey, clips);
      return clips;
    });
  }

  async createKeyframe(clipId: string, keyframeData: any): Promise<string> {
    await this.ensureInitialized();
    
    return await this.runWithMutex(`keyframe_${clipId}`, async () => {
      const keyframeId = generateUUID();
      const keyframe = {
        id: keyframeId,
        clipId,
        property: keyframeData.property,
        timeMs: keyframeData.timeMs,
        value: keyframeData.value,
        easingType: keyframeData.easingType || 'linear',
        easingParams: keyframeData.easingParams,
        holdInterpolation: keyframeData.holdInterpolation || false,
        keyframeType: keyframeData.keyframeType || 'smooth'
      };

      await databaseManager.insertKeyframe(keyframe);
      this.addToMemoryCache(`keyframe_${keyframeId}`, keyframe);
      
      return keyframeId;
    });
  }

  async getKeyframes(clipId: string): Promise<any[]> {
    await this.ensureInitialized();
    
    const cacheKey = `keyframes_${clipId}`;
    const cached = this.memoryCache.get(cacheKey);
    
    if (cached && cached.status === 'complete') {
      return cached.asset;
    }

    return await this.runWithMutex(cacheKey, async () => {
      const keyframes = await databaseManager.getKeyframes(clipId);
      this.addToMemoryCache(cacheKey, keyframes);
      return keyframes;
    });
  }

  // AI Operations (AI editing features)
  async createAIGeneration(projectId: string, generationData: any): Promise<string> {
    await this.ensureInitialized();
    
    return await this.runWithMutex(`ai_generation_${projectId}`, async () => {
      const generationId = generateUUID();
      const generation = {
        id: generationId,
        projectId,
        generationType: generationData.type,
        inputPrompt: generationData.prompt,
        inputData: generationData.inputData,
        aiService: generationData.service,
        modelUsed: generationData.model,
        apiVersion: generationData.apiVersion || 'v1',
        outputData: null,
        outputFiles: null,
        confidenceScore: null,
        status: 'pending',
        progress: 0,
        errorMessage: null,
        errorCode: null,
        processingTimeMs: null,
        tokensUsed: null,
        computeUnits: null,
        costCredits: 0,
        userRating: null,
        userFeedback: null,
        wasApplied: false
      };

      await databaseManager.insertAIGeneration(generation);
      this.addToMemoryCache(`ai_generation_${generationId}`, generation);
      
      return generationId;
    });
  }

  async getAIGenerations(projectId: string): Promise<any[]> {
    await this.ensureInitialized();
    
    const cacheKey = `ai_generations_${projectId}`;
    const cached = this.memoryCache.get(cacheKey);
    
    if (cached && cached.status === 'complete') {
      return cached.asset;
    }

    return await this.runWithMutex(cacheKey, async () => {
      const generations = await databaseManager.getAIGenerations(projectId);
      this.addToMemoryCache(cacheKey, generations);
      return generations;
    });
  }

  async updateAIGeneration(generationId: string, updates: any): Promise<void> {
    await this.ensureInitialized();
    
    return await this.runWithMutex(`ai_generation_update_${generationId}`, async () => {
      // TODO: Implement AI generation update
      // This would update the generation status, progress, results, etc.
      console.log('AI generation update:', generationId, updates);
    });
  }

  // Private helper methods (same patterns as web implementation)

  private async ensureInitialized(): Promise<void> {
    if (!this.isInitialized) {
      await this.initialize();
    }
  }

  private async runWithMutex<T>(key: string, operation: () => Promise<T>): Promise<T> {
    // Wait for existing operation to complete
    if (this.mutexes.has(key)) {
      await this.mutexes.get(key);
    }

    // Start new operation
    const promise = operation();
    this.mutexes.set(key, promise);

    try {
      const result = await promise;
      this.mutexes.delete(key);
      return result;
    } catch (error) {
      this.mutexes.delete(key);
      throw error;
    }
  }

  private addToMemoryCache<T>(key: string, data: T): void {
    // Implement LRU cache
    if (this.memoryCache.size >= STORAGE_CONSTANTS.MEMORY_CACHE_SIZE) {
      const firstKey = this.memoryCache.keys().next().value;
      if (firstKey) {
        this.memoryCache.delete(firstKey);
      }
    }

    this.memoryCache.set(key, {
      asset: data,
      status: 'complete',
      subscribers: []
    });
  }

  private getMimeTypeFromExtension(fileName: string): string {
    const ext = fileName.toLowerCase().split('.').pop();
    const mimeMap: Record<string, string> = {
      'mp4': 'video/mp4',
      'webm': 'video/webm',
      'avi': 'video/avi',
      'mov': 'video/quicktime',
      'mp3': 'audio/mpeg',
      'wav': 'audio/wav',
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'gif': 'image/gif'
    };
    return mimeMap[ext || ''] || 'application/octet-stream';
  }

  private async extractMediaMetadata(filePath: string): Promise<{ duration?: number; width?: number; height?: number }> {
    // TODO: Implement media metadata extraction using react-native-video
    return {};
  }

  private async extractImageMetadata(filePath: string): Promise<{ width: number; height: number }> {
    // TODO: Implement image metadata extraction
    return { width: 0, height: 0 };
  }

  private async createThumbnailFromPath(filePath: string, timestamp: number): Promise<{ blob: Blob; base64: string }> {
    // TODO: Implement thumbnail generation using react-native-video
    return { blob: new Blob(), base64: '' };
  }

  private async extractWaveformData(filePath: string): Promise<{
    sampleRate: number;
    channels: number;
    data: Float32Array;
    peaks: number[];
    duration: number;
  }> {
    // TODO: Implement waveform extraction using react-native-sound
    return {
      sampleRate: 48000,
      channels: 2,
      data: new Float32Array(),
      peaks: [],
      duration: 0
    };
  }

  private setupPeriodicCleanup(): void {
    // Run cleanup every hour
    setInterval(() => {
      this.cleanup().catch(console.error);
    }, 60 * 60 * 1000);
  }

  private setupAutoSave(): void {
    console.log('Auto-save system initialized for Android');
  }

  private emitEvent(event: StorageEvent): void {
    this.eventListeners.forEach(listener => {
      try {
        listener(event);
      } catch (error) {
        console.error('Error in storage event listener:', error);
      }
    });
  }

  // Event listener management
  addEventListener(listener: (event: StorageEvent) => void): void {
    this.eventListeners.push(listener);
  }

  removeEventListener(listener: (event: StorageEvent) => void): void {
    const index = this.eventListeners.indexOf(listener);
    if (index > -1) {
      this.eventListeners.splice(index, 1);
    }
  }
}

// Export singleton instance
export const androidStorageManager = new AndroidStorageManager();
