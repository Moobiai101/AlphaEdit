/**
 * Production-Grade Blob URL Lifecycle Manager
 * Centralized management of object URLs to prevent memory leaks
 * Follows existing cleanup patterns from remotion-timeline-thumbnails.tsx
 */

export interface URLEntry {
  url: string;
  blob: Blob;
  mediaAssetId: string;
  timestamp: number;
  createdAt: number;
  lastAccessed: number;
  refCount: number;
  metadata?: Record<string, any>;
}

export interface URLManagerStats {
  totalURLs: number;
  totalSizeBytes: number;
  oldestURL: number;
  averageRefCount: number;
  totalRevoked: number;
}

/**
 * Centralized blob URL lifecycle manager
 * Prevents memory leaks and manages URL reference counting
 */
export class BlobURLManager {
  private urls = new Map<string, URLEntry>();
  private revokedCount = 0;
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  constructor(autoCleanupInterval = 5 * 60 * 1000) { // 5 minutes
    this.startAutoCleanup(autoCleanupInterval);
    console.log('BlobURLManager initialized with auto-cleanup every', autoCleanupInterval / 1000, 'seconds');
  }

  /**
   * Create object URL with reference counting
   */
  public createURL(
    blob: Blob, 
    mediaAssetId: string, 
    timestamp: number,
    metadata?: Record<string, any>
  ): string {
    const url = URL.createObjectURL(blob);
    const now = Date.now();

    const entry: URLEntry = {
      url,
      blob,
      mediaAssetId,
      timestamp,
      createdAt: now,
      lastAccessed: now,
      refCount: 1,
      metadata
    };

    this.urls.set(url, entry);
    return url;
  }

  /**
   * Get existing URL for a blob (avoids duplicate URL creation)
   */
  public getExistingURL(
    mediaAssetId: string, 
    timestamp: number, 
    tolerance = 0.1
  ): string | null {
    for (const entry of this.urls.values()) {
      if (entry.mediaAssetId === mediaAssetId && 
          Math.abs(entry.timestamp - timestamp) <= tolerance) {
        // Update access tracking
        entry.lastAccessed = Date.now();
        entry.refCount++;
        return entry.url;
      }
    }
    return null;
  }

  /**
   * Increment reference count for URL
   */
  public addRef(url: string): boolean {
    const entry = this.urls.get(url);
    if (entry) {
      entry.refCount++;
      entry.lastAccessed = Date.now();
      return true;
    }
    return false;
  }

  /**
   * Decrement reference count for URL
   */
  public removeRef(url: string): boolean {
    const entry = this.urls.get(url);
    if (entry) {
      entry.refCount = Math.max(0, entry.refCount - 1);
      
      // Auto-revoke when ref count reaches 0
      if (entry.refCount === 0) {
        this.revokeURL(url);
        return true;
      }
    }
    return false;
  }

  /**
   * Revoke a specific URL
   */
  public revokeURL(url: string): boolean {
    const entry = this.urls.get(url);
    if (!entry) return false;

    try {
      URL.revokeObjectURL(url);
      this.urls.delete(url);
      this.revokedCount++;
      return true;
    } catch (error) {
      console.warn('Failed to revoke URL:', url, error);
      // Still remove from tracking even if revoke failed
      this.urls.delete(url);
      return false;
    }
  }

  /**
   * Revoke all URLs for a specific media asset
   */
  public revokeMediaAssetURLs(mediaAssetId: string): number {
    let revokedCount = 0;
    const urlsToRevoke: string[] = [];

    // Collect URLs to revoke
    for (const [url, entry] of this.urls.entries()) {
      if (entry.mediaAssetId === mediaAssetId) {
        urlsToRevoke.push(url);
      }
    }

    // Revoke them
    for (const url of urlsToRevoke) {
      if (this.revokeURL(url)) {
        revokedCount++;
      }
    }

    console.log(`Revoked ${revokedCount} URLs for media asset ${mediaAssetId}`);
    return revokedCount;
  }

  /**
   * Find URLs near a timestamp (for deduplication)
   */
  public findNearbyURLs(
    mediaAssetId: string, 
    timestamp: number, 
    tolerance: number
  ): URLEntry[] {
    const nearby: URLEntry[] = [];
    
    for (const entry of this.urls.values()) {
      if (entry.mediaAssetId === mediaAssetId && 
          Math.abs(entry.timestamp - timestamp) <= tolerance) {
        nearby.push(entry);
      }
    }

    return nearby.sort((a, b) => 
      Math.abs(a.timestamp - timestamp) - Math.abs(b.timestamp - timestamp)
    );
  }

  /**
   * Cleanup old or unused URLs
   */
  public cleanup(maxAge = 30 * 60 * 1000): number { // 30 minutes default
    const now = Date.now();
    const urlsToRevoke: string[] = [];

    for (const [url, entry] of this.urls.entries()) {
      // Revoke URLs that are too old or have no references
      if (entry.refCount === 0 || (now - entry.lastAccessed) > maxAge) {
        urlsToRevoke.push(url);
      }
    }

    let cleanedUp = 0;
    for (const url of urlsToRevoke) {
      if (this.revokeURL(url)) {
        cleanedUp++;
      }
    }

    if (cleanedUp > 0) {
      console.log(`URL cleanup: revoked ${cleanedUp} old/unused URLs`);
    }

    return cleanedUp;
  }

  /**
   * Start automatic cleanup timer
   */
  private startAutoCleanup(interval: number): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, interval);
  }

  /**
   * Stop automatic cleanup
   */
  public stopAutoCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  /**
   * Get URL statistics
   */
  public getStats(): URLManagerStats {
    const entries = Array.from(this.urls.values());
    const totalSizeBytes = entries.reduce((sum, entry) => sum + (entry.blob.size || 5000), 0);
    const now = Date.now();
    
    return {
      totalURLs: this.urls.size,
      totalSizeBytes,
      oldestURL: entries.length > 0 ? Math.max(...entries.map(e => now - e.createdAt)) : 0,
      averageRefCount: entries.length > 0 ? 
        entries.reduce((sum, e) => sum + e.refCount, 0) / entries.length : 0,
      totalRevoked: this.revokedCount
    };
  }

  /**
   * Get URL entry information
   */
  public getURLInfo(url: string): URLEntry | null {
    return this.urls.get(url) || null;
  }

  /**
   * Check if URL is managed by this manager
   */
  public hasURL(url: string): boolean {
    return this.urls.has(url);
  }

  /**
   * Clear all URLs (typically called on app shutdown)
   */
  public clear(): number {
    const count = this.urls.size;
    
    // Revoke all URLs
    for (const url of this.urls.keys()) {
      try {
        URL.revokeObjectURL(url);
      } catch (error) {
        console.warn('Failed to revoke URL during clear:', error);
      }
    }

    this.urls.clear();
    this.revokedCount += count;
    this.stopAutoCleanup();
    
    console.log(`BlobURLManager cleared: revoked ${count} URLs`);
    return count;
  }

  /**
   * Transfer URL management to another manager (for migration)
   */
  public transferTo(otherManager: BlobURLManager): number {
    let transferred = 0;

    for (const [url, entry] of this.urls.entries()) {
      // Add to other manager without creating new URL
      otherManager.urls.set(url, { ...entry });
      transferred++;
    }

    // Clear this manager without revoking URLs (they're now managed elsewhere)
    this.urls.clear();
    this.stopAutoCleanup();

    console.log(`Transferred ${transferred} URLs to another manager`);
    return transferred;
  }
}
