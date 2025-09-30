/**
 * Thumbnail Worker Wrapper for Next.js
 * Follows Next.js worker-loader naming convention
 */

// Re-export all the worker functionality
export * from './thumbnail-worker';

// For Next.js worker-loader compatibility
if (typeof self !== 'undefined') {
  // This code runs in the worker context
  require('./thumbnail-worker');
}
