/**
 * Shared storage types for AlphaEdit
 * Used across web (IndexedDB), Android (Room), and Workers
 */

export interface MediaAsset {
  id: string;
  projectId: string;
  fileName: string;
  originalName: string;
  fileType: 'video' | 'audio' | 'image';
  mimeType: string;
  fileSize: number;
  duration?: number; // for video/audio in seconds
  width?: number; // for video/image
  height?: number; // for video/image
  localPath: string; // path in local storage
  cloudUrl?: string; // optional cloud storage URL
  thumbnailPath?: string; // local thumbnail path
  waveformData?: Float32Array; // audio waveform data
  createdAt: Date;
  updatedAt: Date;
  syncStatus: SyncStatus;
  metadata?: Record<string, any>;
}

export interface ProjectCache {
  id: string;
  projectId: string;
  data: ProjectData;
  lastSync: Date;
  syncStatus: SyncStatus;
  version: number;
  checksum: string; // for conflict detection
}

export interface ProjectData {
  name: string;
  description?: string;
  settings: ProjectSettings;
  timeline: TimelineData;
  mediaAssets: string[]; // Array of media asset IDs
  lastModified: Date;
}

export interface ProjectSettings {
  resolution: {
    width: number;
    height: number;
  };
  frameRate: number;
  duration: number;
  audioSampleRate: number;
  backgroundColor: string;
}

export interface TimelineData {
  tracks: TimelineTrack[];
  duration: number;
  zoom: number;
  playheadPosition: number;
}

export interface TimelineTrack {
  id: string;
  type: 'video' | 'audio' | 'text' | 'overlay';
  name: string;
  clips: TimelineClip[];
  isLocked: boolean;
  isVisible: boolean;
  height: number;
  order: number;
}

export interface TimelineClip {
  id: string;
  mediaAssetId: string;
  startTime: number; // in seconds
  endTime: number; // in seconds
  duration: number; // in seconds
  offset: number; // offset in original media
  trackPosition: number; // position on timeline track
  transformations: ClipTransformations;
  effects: ClipEffect[];
  transitions: ClipTransition[];
  keyframes: Keyframe[];
}

export interface ClipTransformations {
  scale: { x: number; y: number };
  position: { x: number; y: number };
  rotation: number;
  opacity: number;
  volume?: number; // for audio clips
}

export interface ClipEffect {
  id: string;
  type: string;
  name: string;
  parameters: Record<string, any>;
  enabled: boolean;
}

export interface ClipTransition {
  id: string;
  type: string;
  duration: number;
  parameters: Record<string, any>;
}

export interface Keyframe {
  id: string;
  time: number; // timestamp in seconds
  property: string; // which property is being animated
  value: any; // the value at this keyframe
  easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';
}

export interface ThumbnailData {
  id: string;
  clipId: string;
  mediaAssetId: string;
  timestamp: number; // timestamp in video
  blob: Blob;
  width: number;
  height: number;
  createdAt: Date;
  // PHASE 3: Enhanced schema with quality tiers (non-breaking additions)
  qualityTier?: 'low' | 'medium' | 'high'; // Quality level for adaptive loading
  sizeTier?: 'small' | 'medium' | 'large'; // Size category for different zoom levels
  zoomBucket?: string; // Zoom level bucket for efficient cache invalidation
  generatedByWorker?: boolean; // Indicates worker-generated vs main-thread generated
}

export interface WaveformData {
  id: string;
  mediaAssetId: string;
  sampleRate: number;
  channels: number;
  data: Float32Array;
  peaks: number[]; // downsampled peaks for visualization
  duration: number;
  createdAt: Date;
}

export interface ProcessedChunk {
  id: string;
  mediaAssetId: string;
  chunkIndex: number;
  startTime: number;
  endTime: number;
  blob: Blob;
  processingStatus: 'pending' | 'processing' | 'completed' | 'failed';
  createdAt: Date;
}

export interface AutoSaveData {
  id: string;
  projectId: string;
  data: ProjectData;
  timestamp: Date;
  triggerType: 'timer' | 'user_action' | 'before_exit';
  changesSinceLastSave: string[]; // array of change descriptions
}

export type SyncStatus = 
  | 'synced'          // data is up to date with server
  | 'pending'         // waiting to sync to server
  | 'syncing'         // currently syncing
  | 'conflict'        // sync conflict needs resolution
  | 'failed'          // sync failed, will retry
  | 'local_only';     // not intended to sync (temp files, etc)

export interface StorageError {
  code: string;
  message: string;
  operation: string;
  retryable: boolean;
  details?: any;
}

export interface StorageStats {
  totalSpace: number;
  usedSpace: number;
  availableSpace: number;
  fileCount: number;
  projectCount: number;
  lastCleanup: Date;
}

// Storage operation interfaces
export interface IStorageManager {
  // Media asset operations
  storeMediaAsset(file: File | Blob, metadata: Partial<MediaAsset>): Promise<string>;
  getMediaAsset(id: string): Promise<MediaAsset | null>;
  deleteMediaAsset(id: string): Promise<void>;
  listMediaAssets(projectId?: string): Promise<MediaAsset[]>;
  
  // Project operations
  saveProject(projectData: ProjectData): Promise<string>;
  getProject(id: string): Promise<ProjectCache | null>;
  deleteProject(id: string): Promise<void>;
  listProjects(): Promise<ProjectCache[]>;
  
  // Thumbnail operations
  generateThumbnail(mediaAssetId: string, timestamp: number): Promise<ThumbnailData>;
  getThumbnails(mediaAssetId: string): Promise<ThumbnailData[]>;
  
  // Waveform operations
  generateWaveform(mediaAssetId: string): Promise<WaveformData>;
  getWaveform(mediaAssetId: string): Promise<WaveformData | null>;
  
  // Auto-save operations
  autoSave(projectId: string, data: ProjectData, triggerType: AutoSaveData['triggerType']): Promise<void>;
  getAutoSaves(projectId: string): Promise<AutoSaveData[]>;
  
  // Sync operations
  syncToCloud(projectId: string): Promise<void>;
  syncFromCloud(projectId: string): Promise<void>;
  getSyncStatus(projectId: string): Promise<SyncStatus>;
  
  // Maintenance operations
  cleanup(): Promise<void>;
  getStorageStats(): Promise<StorageStats>;
  exportProject(projectId: string): Promise<Blob>;
  importProject(data: Blob): Promise<string>;
}

// Platform-specific storage configurations
export interface WebStorageConfig {
  dbName: string;
  version: number;
  maxFileSize: number; // in bytes
  maxTotalSize: number; // in bytes
  enableCompression: boolean;
  compressionLevel: number;
  enableEncryption: boolean;
}

export interface AndroidStorageConfig {
  databaseName: string;
  version: number;
  maxFileSize: number;
  maxTotalSize: number;
  cacheDirectory: string;
  enableEncryption: boolean;
  backupEnabled: boolean;
}

// Event types for storage operations
export interface StorageEvent {
  type: 'sync_started' | 'sync_completed' | 'sync_failed' | 'storage_full' | 'cleanup_completed' | 
        'text_element_created' | 'text_element_updated' | 'text_element_deleted' |
        'effect_applied' | 'transition_added';
  projectId?: string;
  details?: any;
  timestamp: Date;
}
