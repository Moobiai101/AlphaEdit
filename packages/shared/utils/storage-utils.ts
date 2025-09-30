/**
 * Shared storage utilities for AlphaEdit
 * Used across web (IndexedDB) and Android (Room) implementations
 */

import { MediaAsset, SyncStatus, StorageError } from '../types/storage';

/**
 * Generate a unique ID for storage entities
 */
export const generateId = (): string => {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
};

/**
 * Generate UUID v4
 */
export const generateUUID = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  
  // Fallback for environments without crypto.randomUUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

/**
 * Generate a checksum for data integrity verification
 */
export const generateChecksum = async (data: any): Promise<string> => {
  const jsonString = JSON.stringify(data, Object.keys(data).sort());
  
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const dataBuffer = encoder.encode(jsonString);
    const hashBuffer = await crypto.subtle.digest('SHA-256', dataBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  // Fallback simple hash for environments without crypto.subtle
  let hash = 0;
  for (let i = 0; i < jsonString.length; i++) {
    const char = jsonString.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(16);
};

/**
 * Validate file type for video editor
 */
export const validateFileType = (file: File | Blob, fileName?: string): { valid: boolean; fileType?: MediaAsset['fileType']; error?: string } => {
  const name = fileName || (file as File).name || '';
  const mimeType = file.type;
  
  // Video files
  const videoTypes = [
    'video/mp4', 'video/webm', 'video/ogg', 'video/avi', 'video/mov', 
    'video/wmv', 'video/flv', 'video/mkv', 'video/3gp'
  ];
  
  // Audio files
  const audioTypes = [
    'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/flac',
    'audio/m4a', 'audio/wma', 'audio/opus'
  ];
  
  // Image files
  const imageTypes = [
    'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/bmp',
    'image/webp', 'image/svg+xml', 'image/tiff'
  ];
  
  if (videoTypes.includes(mimeType) || /\.(mp4|webm|ogg|avi|mov|wmv|flv|mkv|3gp)$/i.test(name)) {
    return { valid: true, fileType: 'video' };
  }
  
  if (audioTypes.includes(mimeType) || /\.(mp3|wav|ogg|aac|flac|m4a|wma|opus)$/i.test(name)) {
    return { valid: true, fileType: 'audio' };
  }
  
  if (imageTypes.includes(mimeType) || /\.(jpg|jpeg|png|gif|bmp|webp|svg|tiff)$/i.test(name)) {
    return { valid: true, fileType: 'image' };
  }
  
  return { 
    valid: false, 
    error: `Unsupported file type: ${mimeType || 'unknown'}` 
  };
};

/**
 * Format file size for display
 */
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes';
  
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

/**
 * Format duration for display
 */
export const formatDuration = (seconds: number): string => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
};

/**
 * Generate safe file name for storage
 */
export const generateSafeFileName = (originalName: string, id: string, extension?: string): string => {
  // Remove unsafe characters
  const safeName = originalName
    .replace(/[^a-zA-Z0-9.-]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_|_$/g, '');
  
  const ext = extension || originalName.split('.').pop() || '';
  const nameWithoutExt = safeName.replace(/\.[^/.]+$/, '');
  
  return `${nameWithoutExt}_${id.substring(0, 8)}.${ext}`;
};

/**
 * Validate project data structure
 */
export const validateProjectData = (data: any): { valid: boolean; errors: string[] } => {
  const errors: string[] = [];
  
  if (!data || typeof data !== 'object') {
    return { valid: false, errors: ['Project data must be an object'] };
  }
  
  // Required fields
  if (!data.name || typeof data.name !== 'string') {
    errors.push('Project name is required and must be a string');
  }
  
  if (!data.settings || typeof data.settings !== 'object') {
    errors.push('Project settings are required');
  } else {
    if (!data.settings.resolution || 
        typeof data.settings.resolution.width !== 'number' || 
        typeof data.settings.resolution.height !== 'number') {
      errors.push('Project resolution is required with valid width and height');
    }
    
    if (typeof data.settings.frameRate !== 'number' || data.settings.frameRate <= 0) {
      errors.push('Project frame rate is required and must be positive');
    }
  }
  
  if (!data.timeline || typeof data.timeline !== 'object') {
    errors.push('Project timeline is required');
  } else {
    if (!Array.isArray(data.timeline.tracks)) {
      errors.push('Timeline tracks must be an array');
    }
  }
  
  if (!Array.isArray(data.mediaAssets)) {
    errors.push('Media assets must be an array');
  }
  
  return { valid: errors.length === 0, errors };
};

/**
 * Calculate sync priority based on data type and age
 */
export const calculateSyncPriority = (
  syncStatus: SyncStatus,
  lastModified: Date,
  dataType: 'project' | 'asset' | 'thumbnail'
): number => {
  const now = Date.now();
  const age = now - lastModified.getTime();
  
  // Base priority by type
  let priority = 0;
  switch (dataType) {
    case 'project': priority = 100; break;
    case 'asset': priority = 50; break;
    case 'thumbnail': priority = 10; break;
  }
  
  // Adjust by sync status
  switch (syncStatus) {
    case 'conflict': return priority + 1000; // Highest priority
    case 'failed': return priority + 500;
    case 'pending': return priority + (age > 300000 ? 100 : 0); // +100 if older than 5 min
    case 'syncing': return 0; // Don't sync if already syncing
    default: return 0;
  }
};

/**
 * Compress data for storage
 */
export const compressData = async (data: any): Promise<Uint8Array> => {
  const jsonString = JSON.stringify(data);
  const encoder = new TextEncoder();
  const uint8Array = encoder.encode(jsonString);
  
  // Use CompressionStream if available (modern browsers)
  if (typeof CompressionStream !== 'undefined') {
    const stream = new CompressionStream('gzip');
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    
    writer.write(uint8Array);
    writer.close();
    
    const chunks: Uint8Array[] = [];
    let result = await reader.read();
    
    while (!result.done) {
      chunks.push(result.value);
      result = await reader.read();
    }
    
    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const compressed = new Uint8Array(totalLength);
    let offset = 0;
    
    for (const chunk of chunks) {
      compressed.set(chunk, offset);
      offset += chunk.length;
    }
    
    return compressed;
  }
  
  // Fallback: return uncompressed data
  return uint8Array;
};

/**
 * Decompress data from storage
 */
export const decompressData = async (compressedData: Uint8Array): Promise<any> => {
  // Use DecompressionStream if available
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const stream = new DecompressionStream('gzip');
      const writer = stream.writable.getWriter();
      const reader = stream.readable.getReader();
      
      // Write ArrayBuffer to stream
      writer.write(compressedData.buffer as ArrayBuffer);
      writer.close();
      
      const chunks: Uint8Array[] = [];
      let result = await reader.read();
      
      while (!result.done) {
        chunks.push(result.value);
        result = await reader.read();
      }
      
      const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const decompressed = new Uint8Array(totalLength);
      let offset = 0;
      
      for (const chunk of chunks) {
        decompressed.set(chunk, offset);
        offset += chunk.length;
      }
      
      const decoder = new TextDecoder();
      const jsonString = decoder.decode(decompressed);
      return JSON.parse(jsonString);
    } catch (error) {
      console.warn('Decompression failed, trying as uncompressed data:', error);
    }
  }
  
  // Fallback: treat as uncompressed data
  const decoder = new TextDecoder();
  const jsonString = decoder.decode(compressedData);
  return JSON.parse(jsonString);
};

/**
 * Create storage error with consistent format
 */
export const createStorageError = (
  code: string,
  message: string,
  operation: string,
  retryable: boolean = false,
  details?: any
): StorageError => {
  return {
    code,
    message,
    operation,
    retryable,
    details
  };
};

/**
 * Throttle function execution
 */
export const throttle = <T extends (...args: any[]) => any>(
  func: T,
  delay: number
): ((...args: Parameters<T>) => void) => {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Parameters<T> | null = null;

  return (...args: Parameters<T>) => {
    lastArgs = args;

    if (timeoutId === null) {
      timeoutId = setTimeout(() => {
        if (lastArgs) {
          func(...lastArgs);
        }
        timeoutId = null;
      }, delay);
    }
  };
};

/**
 * Debounce function execution
 */
export const debounce = <T extends (...args: any[]) => any>(
  func: T,
  delay: number
): ((...args: Parameters<T>) => void) => {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  return (...args: Parameters<T>) => {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }

    timeoutId = setTimeout(() => {
      func(...args);
    }, delay);
  };
};

/**
 * Retry operation with exponential backoff
 */
export const retryWithBackoff = async <T>(
  operation: () => Promise<T>,
  maxRetries: number = 3,
  baseDelay: number = 1000
): Promise<T> => {
  let lastError: Error;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error as Error;
      
      if (attempt === maxRetries) {
        break;
      }
      
      const delay = baseDelay * Math.pow(2, attempt);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  throw lastError!;
};
