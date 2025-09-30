/**
 * Production-Grade LRU Cache for Thumbnails
 * Memory-safe caching with byte budget tracking and URL lifecycle management
 * Reuses existing patterns from web-storage-manager.ts for memory optimization
 */

import type { ThumbnailQuality, ThumbnailSizeTier } from '@alphaedit/shared/types/thumbnail';

export interface CacheEntry {
  key: string;
  blob: Blob;
  url: string;
  timestamp: number;
  mediaAssetId: string;
  frameTimestamp: number;
  quality: ThumbnailQuality;
  sizeTier: ThumbnailSizeTier;
  width: number;
  height: number;
  lastAccessed: number;
  accessCount: number;
}

export interface CacheConfig {
  maxSizeBytes: number; // Total memory budget in bytes
  maxEntries: number; // Maximum number of entries
  evictionRatio: number; // Fraction to evict when over budget (0.1 = 10%)
  defaultTTL: number; // Time to live in milliseconds
}

export interface CacheStats {
  totalEntries: number;
  totalSizeBytes: number;
  hitRate: number;
  evictionCount: number;
  oldestEntryAge: number;
  averageEntrySize: number;
}

/**
 * Production-grade LRU cache with byte budget tracking
 * Follows the memory cache patterns from web-storage-manager.ts
 */
export class ThumbnailLRUCache {
  private cache = new Map<string, CacheEntry>();
  private accessOrder = new Set<string>(); // Maintains LRU order
  private config: CacheConfig;
  private totalSizeBytes = 0;
  private hitCount = 0;
  private missCount = 0;
  private evictionCount = 0;

  constructor(config: Partial<CacheConfig> = {}) {
    this.config = {
      maxSizeBytes: config.maxSizeBytes ?? 256 * 1024 * 1024, // 256MB default
      maxEntries: config.maxEntries ?? 1000, // 1000 entries max
      evictionRatio: config.evictionRatio ?? 0.1, // Evict 10% when over budget
      defaultTTL: config.defaultTTL ?? 30 * 60 * 1000, // 30 minutes
      ...config
    };

    console.log('ThumbnailLRUCache initialized', {
      maxSizeMB: this.config.maxSizeBytes / 1024 / 1024,
      maxEntries: this.config.maxEntries,
      evictionRatio: this.config.evictionRatio,
      ttlMinutes: this.config.defaultTTL / 1000 / 60
    });
  }

  /**
   * Generate cache key (reuses existing key patterns from storage)
   */
  private generateKey(
    mediaAssetId: string, 
    frameTimestamp: number, 
    quality: ThumbnailQuality,
    sizeTier: ThumbnailSizeTier
  ): string {
    return `${mediaAssetId}|${frameTimestamp.toFixed(3)}|${quality}|${sizeTier}`;
  }

  /**
   * Estimate blob size in bytes (conservative approximation)
   */
  private estimateBlobSize(blob: Blob): number {
    // Use actual blob size if available, otherwise estimate
    if (blob.size > 0) {
      return blob.size;
    }
    
    // Fallback estimation for canvas blobs (rough approximation)
    // PNG thumbnails are typically 2-10KB for small sizes
    return 5 * 1024; // 5KB average estimate
  }

  /**
   * Update access order for LRU tracking
   */
  private updateAccessOrder(key: string): void {
    // Remove from current position and add to end (most recently used)
    this.accessOrder.delete(key);
    this.accessOrder.add(key);
  }

  /**
   * Check if entry is expired
   */
  private isExpired(entry: CacheEntry): boolean {
    return Date.now() - entry.timestamp > this.config.defaultTTL;
  }

  /**
   * Evict entries to stay within memory budget
   */
  private evictIfNecessary(): void {
    // Check size constraint
    if (this.totalSizeBytes <= this.config.maxSizeBytes && 
        this.cache.size <= this.config.maxEntries) {
      return;
    }

    const targetEvictionCount = Math.max(
      Math.ceil(this.cache.size * this.config.evictionRatio),
      this.cache.size - this.config.maxEntries + 1
    );

    console.log(`Cache eviction triggered: ${targetEvictionCount} entries to remove`);

    let evicted = 0;
    const keysToRemove: string[] = [];

    // First pass: remove expired entries
    for (const key of this.accessOrder) {
      if (evicted >= targetEvictionCount) break;
      
      const entry = this.cache.get(key);
      if (entry && this.isExpired(entry)) {
        keysToRemove.push(key);
        evicted++;
      }
    }

    // Second pass: remove LRU entries if still over budget
    if (evicted < targetEvictionCount) {
      const accessOrderArray = Array.from(this.accessOrder);
      for (let i = 0; i < accessOrderArray.length && evicted < targetEvictionCount; i++) {
        const key = accessOrderArray[i];
        if (!keysToRemove.includes(key)) {
          keysToRemove.push(key);
          evicted++;
        }
      }
    }

    // Actually remove the entries
    for (const key of keysToRemove) {
      this.evictEntry(key);
    }

    this.evictionCount += evicted;
    console.log(`Cache eviction completed: ${evicted} entries removed, ${this.cache.size} remaining`);
  }

  /**
   * Evict a specific entry and clean up resources
   */
  private evictEntry(key: string): void {
    const entry = this.cache.get(key);
    if (!entry) return;

    try {
      // Revoke object URL to prevent memory leaks (critical for blob URLs)
      URL.revokeObjectURL(entry.url);
    } catch (error) {
      console.warn('Failed to revoke URL during eviction:', error);
    }

    // Update size tracking
    this.totalSizeBytes -= this.estimateBlobSize(entry.blob);

    // Remove from cache and access order
    this.cache.delete(key);
    this.accessOrder.delete(key);
  }

  /**
   * Store thumbnail in cache
   */
  public set(
    mediaAssetId: string,
    frameTimestamp: number,
    quality: ThumbnailQuality,
    sizeTier: ThumbnailSizeTier,
    blob: Blob,
    width: number,
    height: number
  ): string {
    const key = this.generateKey(mediaAssetId, frameTimestamp, quality, sizeTier);
    
    // Check if entry already exists (avoid duplicates)
    if (this.cache.has(key)) {
      // Update access order and return existing URL
      this.updateAccessOrder(key);
      const entry = this.cache.get(key)!;
      entry.lastAccessed = Date.now();
      entry.accessCount++;
      return entry.url;
    }

    // Create object URL for the blob
    const url = URL.createObjectURL(blob);
    const now = Date.now();
    const blobSize = this.estimateBlobSize(blob);

    const entry: CacheEntry = {
      key,
      blob,
      url,
      timestamp: now,
      mediaAssetId,
      frameTimestamp,
      quality,
      sizeTier,
      width,
      height,
      lastAccessed: now,
      accessCount: 1
    };

    // Add to cache
    this.cache.set(key, entry);
    this.updateAccessOrder(key);
    this.totalSizeBytes += blobSize;

    // Evict if necessary
    this.evictIfNecessary();

    return url;
  }

  /**
   * Retrieve thumbnail from cache
   */
  public get(
    mediaAssetId: string,
    frameTimestamp: number,
    quality: ThumbnailQuality,
    sizeTier: ThumbnailSizeTier
  ): CacheEntry | null {
    const key = this.generateKey(mediaAssetId, frameTimestamp, quality, sizeTier);
    const entry = this.cache.get(key);

    if (!entry) {
      this.missCount++;
      return null;
    }

    // Check if expired
    if (this.isExpired(entry)) {
      this.evictEntry(key);
      this.missCount++;
      return null;
    }

    // Update access tracking
    this.updateAccessOrder(key);
    entry.lastAccessed = Date.now();
    entry.accessCount++;
    this.hitCount++;

    return entry;
  }

  /**
   * Check if thumbnail exists in cache
   */
  public has(
    mediaAssetId: string,
    frameTimestamp: number,
    quality: ThumbnailQuality,
    sizeTier: ThumbnailSizeTier
  ): boolean {
    const key = this.generateKey(mediaAssetId, frameTimestamp, quality, sizeTier);
    const entry = this.cache.get(key);
    return entry ? !this.isExpired(entry) : false;
  }

  /**
   * Remove thumbnail from cache
   */
  public delete(
    mediaAssetId: string,
    frameTimestamp: number,
    quality: ThumbnailQuality,
    sizeTier: ThumbnailSizeTier
  ): boolean {
    const key = this.generateKey(mediaAssetId, frameTimestamp, quality, sizeTier);
    
    if (this.cache.has(key)) {
      this.evictEntry(key);
      return true;
    }
    
    return false;
  }

  /**
   * Clear all thumbnails for a specific media asset
   */
  public clearMediaAsset(mediaAssetId: string): number {
    const keysToRemove: string[] = [];
    
    for (const entry of this.cache.values()) {
      if (entry.mediaAssetId === mediaAssetId) {
        keysToRemove.push(entry.key);
      }
    }

    for (const key of keysToRemove) {
      this.evictEntry(key);
    }

    return keysToRemove.length;
  }

  /**
   * Find thumbnails near a timestamp (for reuse optimization)
   */
  public findNearby(
    mediaAssetId: string,
    frameTimestamp: number,
    tolerance: number,
    quality?: ThumbnailQuality,
    sizeTier?: ThumbnailSizeTier
  ): CacheEntry[] {
    const matches: CacheEntry[] = [];
    
    for (const entry of this.cache.values()) {
      if (entry.mediaAssetId !== mediaAssetId) continue;
      if (Math.abs(entry.frameTimestamp - frameTimestamp) > tolerance) continue;
      if (quality && entry.quality !== quality) continue;
      if (sizeTier && entry.sizeTier !== sizeTier) continue;
      if (this.isExpired(entry)) continue;
      
      matches.push(entry);
    }

    return matches.sort((a, b) => 
      Math.abs(a.frameTimestamp - frameTimestamp) - 
      Math.abs(b.frameTimestamp - frameTimestamp)
    );
  }

  /**
   * Get cache statistics
   */
  public getStats(): CacheStats {
    const totalRequests = this.hitCount + this.missCount;
    const entries = Array.from(this.cache.values());
    
    return {
      totalEntries: this.cache.size,
      totalSizeBytes: this.totalSizeBytes,
      hitRate: totalRequests > 0 ? this.hitCount / totalRequests : 0,
      evictionCount: this.evictionCount,
      oldestEntryAge: entries.length > 0 ? 
        Math.max(...entries.map(e => Date.now() - e.timestamp)) : 0,
      averageEntrySize: this.cache.size > 0 ? this.totalSizeBytes / this.cache.size : 0
    };
  }

  /**
   * Clear entire cache
   */
  public clear(): void {
    // Revoke all URLs to prevent memory leaks
    for (const entry of this.cache.values()) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch (error) {
        console.warn('Failed to revoke URL during cache clear:', error);
      }
    }

    this.cache.clear();
    this.accessOrder.clear();
    this.totalSizeBytes = 0;
    this.hitCount = 0;
    this.missCount = 0;
    
    console.log('Thumbnail cache cleared');
  }

  /**
   * Cleanup expired entries (background maintenance)
   */
  public cleanup(): number {
    const keysToRemove: string[] = [];
    
    for (const [key, entry] of this.cache.entries()) {
      if (this.isExpired(entry)) {
        keysToRemove.push(key);
      }
    }

    for (const key of keysToRemove) {
      this.evictEntry(key);
    }

    return keysToRemove.length;
  }

  /**
   * Get cache configuration
   */
  public getConfig(): CacheConfig {
    return { ...this.config };
  }

  /**
   * Update cache configuration
   */
  public updateConfig(newConfig: Partial<CacheConfig>): void {
    this.config = { ...this.config, ...newConfig };
    
    // Trigger eviction if new limits are smaller
    this.evictIfNecessary();
  }
}
