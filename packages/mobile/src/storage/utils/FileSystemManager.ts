/**
 * Android File System Manager for AlphaEdit
 * 
 * Handles file storage operations using React Native FS
 * Follows the same patterns as the web blob storage but adapted for Android file system
 */

import RNFS from 'react-native-fs';
import { Platform } from 'react-native';
import { 
  MediaAsset,
  StorageError,
  StorageStats 
} from '@alphaedit/shared/types/storage';
import { 
  STORAGE_CONSTANTS, 
  STORAGE_ERRORS, 
  STORAGE_PATHS 
} from '@alphaedit/shared/constants/storage';
import { 
  generateSafeFileName,
  createStorageError,
  formatFileSize 
} from '@alphaedit/shared/utils/storage-utils';

export class FileSystemManager {
  private baseDirectory: string;
  private mediaDirPath: string;
  private thumbnailsDirPath: string;
  private waveformsDirPath: string;
  private chunksDirPath: string;
  private cacheDirPath: string;
  private tempDirPath: string;

  constructor() {
    // Use app's internal storage directory for security and reliability
    this.baseDirectory = RNFS.DocumentDirectoryPath;
    
    // Initialize directory paths based on shared constants
    this.mediaDirPath = `${this.baseDirectory}/${STORAGE_PATHS.ANDROID.MEDIA_DIRECTORY}`;
    this.thumbnailsDirPath = `${this.baseDirectory}/${STORAGE_PATHS.ANDROID.THUMBNAILS_DIRECTORY}`;
    this.waveformsDirPath = `${this.baseDirectory}/${STORAGE_PATHS.ANDROID.WAVEFORMS_DIRECTORY}`;
    this.chunksDirPath = `${this.baseDirectory}/${STORAGE_PATHS.ANDROID.CHUNKS_DIRECTORY}`;
    this.cacheDirPath = `${this.baseDirectory}/${STORAGE_PATHS.ANDROID.CACHE_DIRECTORY}`;
    this.tempDirPath = `${this.baseDirectory}/${STORAGE_PATHS.ANDROID.TEMP_DIRECTORY}`;
  }

  /**
   * Initialize file system directories
   */
  async initialize(): Promise<void> {
    try {
      const directories = [
        this.mediaDirPath,
        this.thumbnailsDirPath,
        this.waveformsDirPath,
        this.chunksDirPath,
        this.cacheDirPath,
        this.tempDirPath
      ];

      // Create all required directories
      for (const dirPath of directories) {
        const exists = await RNFS.exists(dirPath);
        if (!exists) {
          await RNFS.mkdir(dirPath);
          console.log(`Created directory: ${dirPath}`);
        }
      }

      console.log('File system initialized successfully');
    } catch (error) {
      console.error('Failed to initialize file system:', error);
      throw createStorageError(
        STORAGE_ERRORS.DIRECTORY_NOT_FOUND,
        'Failed to initialize file system directories',
        'initialize',
        true,
        error
      );
    }
  }

  /**
   * Store media file and return the local path
   */
  async storeMediaFile(fileUri: string, asset: MediaAsset): Promise<string> {
    try {
      // Validate file exists and get stats
      const fileExists = await RNFS.exists(fileUri);
      if (!fileExists) {
        throw createStorageError(
          STORAGE_ERRORS.FILE_NOT_FOUND,
          'Source file not found',
          'storeMediaFile'
        );
      }

      const stats = await RNFS.stat(fileUri);
      
      // Check file size limits
      if (stats.size > STORAGE_CONSTANTS.MAX_FILE_SIZE) {
        throw createStorageError(
          STORAGE_ERRORS.FILE_TOO_LARGE,
          `File size ${formatFileSize(stats.size)} exceeds maximum allowed size`,
          'storeMediaFile'
        );
      }

      // Generate safe file name and destination path
      const safeFileName = generateSafeFileName(asset.originalName, asset.id, asset.fileType);
      const destinationPath = `${this.mediaDirPath}/${safeFileName}`;

      // Copy file to our managed storage
      await RNFS.copyFile(fileUri, destinationPath);
      
      // Verify the copy was successful
      const copiedExists = await RNFS.exists(destinationPath);
      if (!copiedExists) {
        throw createStorageError(
          STORAGE_ERRORS.FILE_ACCESS_DENIED,
          'Failed to copy file to storage',
          'storeMediaFile'
        );
      }

      console.log(`Stored media file: ${destinationPath}`);
      return destinationPath;
    } catch (error) {
      console.error('Failed to store media file:', error);
      if (error instanceof Error && 'code' in error) {
        throw error;
      }
      throw createStorageError(
        STORAGE_ERRORS.FILE_ACCESS_DENIED,
        'Failed to store media file',
        'storeMediaFile',
        true,
        error
      );
    }
  }

  /**
   * Read media file as base64 for processing
   */
  async readMediaFile(filePath: string): Promise<string> {
    try {
      const exists = await RNFS.exists(filePath);
      if (!exists) {
        throw createStorageError(
          STORAGE_ERRORS.FILE_NOT_FOUND,
          'Media file not found',
          'readMediaFile'
        );
      }

      return await RNFS.readFile(filePath, 'base64');
    } catch (error) {
      console.error('Failed to read media file:', error);
      throw createStorageError(
        STORAGE_ERRORS.FILE_ACCESS_DENIED,
        'Failed to read media file',
        'readMediaFile',
        true,
        error
      );
    }
  }

  /**
   * Get file URI for React Native components
   */
  getFileUri(filePath: string): string {
    if (Platform.OS === 'android') {
      return `file://${filePath}`;
    }
    return filePath;
  }

  /**
   * Delete media file and associated files
   */
  async deleteMediaFile(filePath: string): Promise<void> {
    try {
      const exists = await RNFS.exists(filePath);
      if (exists) {
        await RNFS.unlink(filePath);
        console.log(`Deleted media file: ${filePath}`);
      }
    } catch (error) {
      console.error('Failed to delete media file:', error);
      throw createStorageError(
        STORAGE_ERRORS.FILE_ACCESS_DENIED,
        'Failed to delete media file',
        'deleteMediaFile',
        true,
        error
      );
    }
  }

  /**
   * Store thumbnail image
   */
  async storeThumbnail(imageData: string, thumbnailId: string): Promise<string> {
    try {
      const fileName = `thumbnail_${thumbnailId}.jpg`;
      const filePath = `${this.thumbnailsDirPath}/${fileName}`;
      
      await RNFS.writeFile(filePath, imageData, 'base64');
      console.log(`Stored thumbnail: ${filePath}`);
      return filePath;
    } catch (error) {
      console.error('Failed to store thumbnail:', error);
      throw createStorageError(
        STORAGE_ERRORS.THUMBNAIL_GENERATION_FAILED,
        'Failed to store thumbnail',
        'storeThumbnail',
        true,
        error
      );
    }
  }

  /**
   * Store waveform data
   */
  async storeWaveform(waveformData: Float32Array, waveformId: string): Promise<string> {
    try {
      const fileName = `waveform_${waveformId}.json`;
      const filePath = `${this.waveformsDirPath}/${fileName}`;
      
      // Convert Float32Array to JSON for storage
      const dataJson = JSON.stringify({
        data: Array.from(waveformData),
        timestamp: new Date().toISOString()
      });
      
      await RNFS.writeFile(filePath, dataJson, 'utf8');
      console.log(`Stored waveform: ${filePath}`);
      return filePath;
    } catch (error) {
      console.error('Failed to store waveform:', error);
      throw createStorageError(
        STORAGE_ERRORS.WAVEFORM_GENERATION_FAILED,
        'Failed to store waveform',
        'storeWaveform',
        true,
        error
      );
    }
  }

  /**
   * Read waveform data
   */
  async readWaveform(filePath: string): Promise<Float32Array> {
    try {
      const exists = await RNFS.exists(filePath);
      if (!exists) {
        throw createStorageError(
          STORAGE_ERRORS.FILE_NOT_FOUND,
          'Waveform file not found',
          'readWaveform'
        );
      }

      const dataJson = await RNFS.readFile(filePath, 'utf8');
      const parsed = JSON.parse(dataJson);
      return new Float32Array(parsed.data);
    } catch (error) {
      console.error('Failed to read waveform:', error);
      throw createStorageError(
        STORAGE_ERRORS.WAVEFORM_GENERATION_FAILED,
        'Failed to read waveform',
        'readWaveform',
        true,
        error
      );
    }
  }

  /**
   * Store processed chunk
   */
  async storeProcessedChunk(chunkData: string, chunkId: string): Promise<string> {
    try {
      const fileName = `chunk_${chunkId}.mp4`;
      const filePath = `${this.chunksDirPath}/${fileName}`;
      
      await RNFS.writeFile(filePath, chunkData, 'base64');
      console.log(`Stored processed chunk: ${filePath}`);
      return filePath;
    } catch (error) {
      console.error('Failed to store processed chunk:', error);
      throw createStorageError(
        STORAGE_ERRORS.FILE_ACCESS_DENIED,
        'Failed to store processed chunk',
        'storeProcessedChunk',
        true,
        error
      );
    }
  }

  /**
   * Get storage statistics
   */
  async getStorageStats(): Promise<StorageStats> {
    try {
      const [totalSpace, freeSpace] = await Promise.all([
        RNFS.getFSInfo(),
        this.calculateDirectorySize(this.baseDirectory)
      ]);

      const usedSpace = await this.calculateDirectorySize(this.baseDirectory);
      
      // Count files in media directory
      const mediaFiles = await RNFS.readdir(this.mediaDirPath);
      
      return {
        totalSpace: totalSpace.totalSpace,
        usedSpace,
        availableSpace: totalSpace.freeSpace,
        fileCount: mediaFiles.length,
        projectCount: 0, // Will be filled by database manager
        lastCleanup: new Date()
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
   * Cleanup old temporary files
   */
  async cleanup(): Promise<void> {
    try {
      console.log('Starting file system cleanup...');

      // Clean temporary directory
      const tempFiles = await RNFS.readdir(this.tempDirPath);
      let deletedCount = 0;

      for (const fileName of tempFiles) {
        const filePath = `${this.tempDirPath}/${fileName}`;
        const stats = await RNFS.stat(filePath);
        
        // Delete files older than the threshold
        const fileAge = Date.now() - new Date(stats.mtime).getTime();
        if (fileAge > STORAGE_CONSTANTS.OLD_FILE_THRESHOLD) {
          await RNFS.unlink(filePath);
          deletedCount++;
        }
      }

      console.log(`Cleanup completed. Deleted ${deletedCount} temporary files.`);
    } catch (error) {
      console.error('Failed to cleanup file system:', error);
    }
  }

  /**
   * Copy file to temporary directory for processing
   */
  async copyToTemp(sourcePath: string, tempFileName: string): Promise<string> {
    try {
      const tempPath = `${this.tempDirPath}/${tempFileName}`;
      await RNFS.copyFile(sourcePath, tempPath);
      return tempPath;
    } catch (error) {
      console.error('Failed to copy to temp:', error);
      throw createStorageError(
        STORAGE_ERRORS.FILE_ACCESS_DENIED,
        'Failed to copy file to temporary storage',
        'copyToTemp',
        true,
        error
      );
    }
  }

  /**
   * Move file between directories
   */
  async moveFile(sourcePath: string, destinationPath: string): Promise<void> {
    try {
      await RNFS.moveFile(sourcePath, destinationPath);
      console.log(`Moved file from ${sourcePath} to ${destinationPath}`);
    } catch (error) {
      console.error('Failed to move file:', error);
      throw createStorageError(
        STORAGE_ERRORS.FILE_ACCESS_DENIED,
        'Failed to move file',
        'moveFile',
        true,
        error
      );
    }
  }

  /**
   * Check if file exists
   */
  async fileExists(filePath: string): Promise<boolean> {
    try {
      return await RNFS.exists(filePath);
    } catch (error) {
      return false;
    }
  }

  /**
   * Get file information
   */
  async getFileInfo(filePath: string): Promise<{ size: number; mtime: Date } | null> {
    try {
      const exists = await RNFS.exists(filePath);
      if (!exists) {
        return null;
      }

      const stats = await RNFS.stat(filePath);
      return {
        size: stats.size,
        mtime: new Date(stats.mtime)
      };
    } catch (error) {
      console.error('Failed to get file info:', error);
      return null;
    }
  }

  /**
   * Calculate total size of directory recursively
   */
  private async calculateDirectorySize(dirPath: string): Promise<number> {
    try {
      const items = await RNFS.readdir(dirPath);
      let totalSize = 0;

      for (const item of items) {
        const itemPath = `${dirPath}/${item}`;
        const stats = await RNFS.stat(itemPath);
        
        if (stats.isDirectory()) {
          totalSize += await this.calculateDirectorySize(itemPath);
        } else {
          totalSize += stats.size;
        }
      }

      return totalSize;
    } catch (error) {
      console.error('Failed to calculate directory size:', error);
      return 0;
    }
  }

  /**
   * Get directory paths for external access
   */
  getDirectoryPaths() {
    return {
      base: this.baseDirectory,
      media: this.mediaDirPath,
      thumbnails: this.thumbnailsDirPath,
      waveforms: this.waveformsDirPath,
      chunks: this.chunksDirPath,
      cache: this.cacheDirPath,
      temp: this.tempDirPath
    };
  }
}

// Export singleton instance
export const fileSystemManager = new FileSystemManager();
