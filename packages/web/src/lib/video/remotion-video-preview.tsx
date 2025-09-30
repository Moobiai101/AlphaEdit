'use client';

import React, { useMemo, useCallback, useEffect } from 'react';
import { AbsoluteFill, Video, useCurrentFrame, useVideoConfig, staticFile } from 'remotion';
import type { MediaAsset } from '@alphaedit/shared/types/storage';

export interface RemotionVideoPreviewProps {
  /** Current video source (blob URL or static file path) */
  src: string | null;
  /** Current asset metadata for timeline integration */
  currentAsset: MediaAsset | null;
  /** Current time in seconds for seeking */
  currentTime: number;
  /** Whether video should be playing */
  isPlaying: boolean;
  /** Playback rate (1.0 = normal speed) */
  playbackRate?: number;
  /** Timeline clip start time for offset calculations */
  clipStartTime?: number;
  /** Timeline clip duration for bounds checking */
  clipDuration?: number;
  /** Error handler for production resilience */
  onError?: (error: Error) => void;
  /** Loading state handler */
  onLoadingChange?: (loading: boolean) => void;
}

/**
 * Production-grade Remotion Video Composition
 * Handles dynamic video sources with timeline integration
 */
export const RemotionVideoComposition: React.FC<Record<string, unknown>> = (props) => {
  const {
    src,
    currentAsset,
    currentTime,
    isPlaying,
    clipStartTime = 0,
    clipDuration,
    onError,
    onLoadingChange,
  } = props as unknown as RemotionVideoPreviewProps;
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  
  // Calculate video seek time based on timeline position
  const videoSeekTime = useMemo(() => {
    const timelineTime = currentTime - clipStartTime;
    if (clipDuration) {
      return Math.max(0, Math.min(timelineTime, clipDuration));
    }
    return Math.max(0, timelineTime);
  }, [currentTime, clipStartTime, clipDuration]);

  // Error boundary for production resilience
  const handleVideoError = useCallback((error: any) => {
    console.error('Remotion video error:', error);
    const videoError = new Error(`Video playback failed: ${error?.message || 'Unknown error'}`);
    onError?.(videoError);
  }, [onError]);

  // Notify loading changes
  useEffect(() => {
    onLoadingChange?.(false); // Remotion handles loading internally
  }, [src, onLoadingChange]);

  if (!src) {
    return (
      <AbsoluteFill
        style={{
          backgroundColor: '#000',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#fff',
          fontSize: '18px',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🎞️</div>
          <div>Drop a video to preview</div>
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill>
      <Video
        src={src}
        startFrom={0}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
        }}
        onError={handleVideoError}
        muted={false}
        volume={1}
        crossOrigin="anonymous"
        preload="metadata"
      />
      
      {/* Debug overlay for development */}
      {process.env.NODE_ENV === 'development' && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: 8,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            color: 'white',
            padding: '4px 8px',
            fontSize: '10px',
            fontFamily: 'monospace',
            borderRadius: '4px',
            zIndex: 9999,
          }}
        >
          Frame: {frame} | Time: {videoSeekTime.toFixed(2)}s | Asset: {currentAsset?.originalName}
        </div>
      )}
    </AbsoluteFill>
  );
};

/**
 * Remotion Composition Registration
 * Defines video composition for Player component
 */
export const getRemotionComposition = (
  durationInFrames: number = 1800, // 30 seconds at 60fps default
  fps: number = 60,
  width: number = 1920,
  height: number = 1080
) => ({
  id: 'video-preview',
  component: RemotionVideoComposition,
  durationInFrames,
  fps,
  width,
  height,
});

/**
 * Utility to calculate Remotion duration from timeline duration
 */
export const timelineToRemotionDuration = (
  timelineDurationSeconds: number,
  fps: number = 60
): number => {
  return Math.max(30, Math.ceil(timelineDurationSeconds * fps)); // Minimum 30 frames
};

/**
 * Production-grade error boundary for Remotion components
 */
export class RemotionErrorBoundary extends React.Component<
  React.PropsWithChildren<{
    onError?: (error: Error) => void;
  }>,
  { hasError: boolean; error: Error | null }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Remotion Error Boundary caught an error:', error, errorInfo);
    this.props.onError?.(error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#000',
            color: '#fff',
            fontFamily: 'system-ui, sans-serif',
            textAlign: 'center',
            padding: '20px',
          }}
        >
          <div>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
            <div style={{ fontSize: '18px', marginBottom: '8px' }}>
              Video Preview Error
            </div>
            <div style={{ fontSize: '14px', opacity: 0.7 }}>
              {this.state.error?.message || 'Unknown video error occurred'}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
