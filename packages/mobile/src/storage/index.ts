/**
 * AlphaEdit Mobile Storage Package
 * 
 * Exports the Android storage implementation that follows the same
 * IStorageManager interface as the web version for cross-platform consistency
 */

export { AndroidStorageManager, androidStorageManager } from './AndroidStorageManager';
export { DatabaseManager, databaseManager } from './database/DatabaseManager';
export { FileSystemManager, fileSystemManager } from './utils/FileSystemManager';

// Re-export shared types and utilities for convenience
export * from '@alphaedit/shared/types/storage';
export * from '@alphaedit/shared/constants/storage';
export * from '@alphaedit/shared/utils/storage-utils';
