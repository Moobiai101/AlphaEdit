'use client';

import React, { useRef, useCallback, useMemo, useEffect, forwardRef, useImperativeHandle } from 'react';
import { Player, PlayerRef } from '@remotion/player';
import { 
  RemotionVideoComposition, 
  RemotionErrorBoundary, 
  getRemotionComposition, 
  timelineToRemotionDuration,
  type RemotionVideoPreviewProps 
} from './remotion-video-preview';
import type { MediaAsset } from '@alphaedit/shared/types/storage';
import type { OverlayUIState } from '@alphaedit/shared/types/timeline-ui';
import { webStorageManager } from '@/lib/storage/web-storage-manager';

export interface RemotionPlayerWrapperProps {
  /** Current video source (blob URL) from storage system */
  src: string | null;
  /** Current asset metadata */
  currentAsset: MediaAsset | null;
  /** Current timeline time in seconds */
  currentTime: number;
  /** Whether video should be playing */
  isPlaying: boolean;
  /** Playback rate (1.0 = normal speed) */
  playbackRate?: number;
  /** Total timeline duration in seconds */
  duration: number;
  /** Clip-specific timeline properties */
  clipStartTime?: number;
  clipDuration?: number;
  /** Event handlers matching existing VideoPlayer interface */
  onTimeUpdate?: (time: number) => void;
  onDurationChange?: (duration: number) => void;
  onEnded?: () => void;
  onError?: (error: Error) => void;
  onLoadingChange?: (loading: boolean) => void;
  /** Player styling */
  style?: React.CSSProperties;
  className?: string;
  /** Overlays to render on top of video */
  overlays?: OverlayUIState[];
}

export interface RemotionPlayerHandle {
  play: () => void;
  pause: () => void;
  seekTo: (timeSeconds: number) => void;
  setVolume: (volume: number) => void;
}

/**
 * Production-grade Remotion Player Wrapper
 * Replaces existing VideoPlayer with Remotion-based preview
 */
const RemotionPlayerWrapper = forwardRef<RemotionPlayerHandle, RemotionPlayerWrapperProps>(({
  src,
  currentAsset,
  currentTime,
  isPlaying,
  playbackRate = 1,
  duration,
  clipStartTime = 0,
  clipDuration,
  onTimeUpdate,
  onDurationChange,
  onEnded,
  onError,
  onLoadingChange,
  style,
  className,
  overlays = [],
}, ref) => {
  const playerRef = useRef<PlayerRef>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastFrameRef = useRef<number>(-1);
  const animationFrameRef = useRef<number | null>(null);
  const seekTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSeekTimeRef = useRef<number>(currentTime);

  // NEW: Stable refs for callbacks and values to avoid effect restarts
  const onTimeUpdateRef = useRef<typeof onTimeUpdate | null>(onTimeUpdate);
  const onEndedRef = useRef<typeof onEnded | null>(onEnded);
  const fpsRef = useRef<number>(60);
  const clipStartTimeRef = useRef<number>(clipStartTime);

  useEffect(() => { onTimeUpdateRef.current = onTimeUpdate; }, [onTimeUpdate]);
  useEffect(() => { onEndedRef.current = onEnded; }, [onEnded]);
  useEffect(() => { clipStartTimeRef.current = clipStartTime; }, [clipStartTime]);

  // Runtime container size
  const [containerSize, setContainerSize] = React.useState<{ width: number; height: number }>({ width: 0, height: 0 });

  useEffect(() => {
    const updateSize = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      setContainerSize({ width: Math.max(0, rect.width), height: Math.max(0, rect.height) });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Calculate Remotion composition properties
  const composition = useMemo(() => {
    const fps = 60; // High FPS for smooth scrubbing
    const effectiveDuration = clipDuration || duration || 30;
    const durationInFrames = timelineToRemotionDuration(effectiveDuration, fps);
    
    return getRemotionComposition(durationInFrames, fps, 1920, 1080);
  }, [duration, clipDuration]);

  // Keep fps ref in sync with composition
  useEffect(() => { fpsRef.current = composition.fps; }, [composition.fps]);

  // Compute the fitted render rect inside the container matching Remotion's letterboxing (contain)
  const fittedRect = useMemo(() => {
    const { width: cw, height: ch } = containerSize;
    const vw = composition.width;
    const vh = composition.height;
    if (cw <= 0 || ch <= 0 || vw <= 0 || vh <= 0) return { left: 0, top: 0, width: 0, height: 0, scale: 1 };
    const scale = Math.min(cw / vw, ch / vh);
    const width = Math.round(vw * scale);
    const height = Math.round(vh * scale);
    const left = Math.round((cw - width) / 2);
    const top = Math.round((ch - height) / 2);
    return { left, top, width, height, scale };
  }, [containerSize, composition.width, composition.height]);

  // Asset URL cache for overlays (image/video)
  const overlayUrlMapRef = useRef<Map<string, string>>(new Map());
  const [overlayUrlVersion, setOverlayUrlVersion] = React.useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const promises: Promise<void>[] = [];
      for (const ov of overlays) {
        if ((ov.overlayType === 'image' || ov.overlayType === 'video') && ov.mediaAssetId) {
          if (!overlayUrlMapRef.current.has(ov.id)) {
            promises.push((async () => {
              try {
                const asset = await webStorageManager.getMediaAsset(ov.mediaAssetId);
                const blob: Blob | undefined = (asset as any)?.blob as Blob | undefined;
                if (blob && blob.size > 0) {
                  const url = URL.createObjectURL(blob);
                  overlayUrlMapRef.current.set(ov.id, url);
                }
              } catch {
                // Ignore individual failures; keep going
              }
            })());
          }
        }
      }
      if (promises.length > 0) {
        await Promise.all(promises);
        if (!cancelled) setOverlayUrlVersion(v => v + 1);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [overlays]);

  // Cleanup blob URLs when overlays change significantly
  useEffect(() => {
    return () => {
      for (const url of overlayUrlMapRef.current.values()) {
        try { URL.revokeObjectURL(url); } catch {}
      }
      overlayUrlMapRef.current.clear();
    };
  }, []);

  // Calculate current frame based on timeline time
  const currentFrame = useMemo(() => {
    const timelineTime = currentTime - clipStartTime;
    const frame = Math.max(0, Math.round(timelineTime * composition.fps));
    return frame;
  }, [currentTime, clipStartTime, composition.fps]);

  // Derive input props for Remotion composition
  const inputProps = useMemo(() => ({
    src,
    currentAsset,
    currentTime,
    isPlaying,
    playbackRate,
    onTimeUpdate,
    onDurationChange,
    onEnded,
    onError,
    onLoadingChange,
  } as Record<string, unknown>), [src, currentAsset, currentTime, isPlaying, playbackRate, onTimeUpdate, onDurationChange, onEnded, onError, onLoadingChange]);

  const handlePlayerError = useCallback((error: Error) => {
    onError?.(error);
  }, [onError]);

  // PRODUCTION-GRADE: Add readiness validation  
  const isPlayerReady = useMemo(() => {
    const ready = !!(src && composition.durationInFrames > 0);
    return ready;
  }, [src, composition.durationInFrames]);

  // PRODUCTION-GRADE: Enhanced imperative API with proper error handling and logging
  useImperativeHandle(ref, () => ({
    play: async () => {
      if (!isPlayerReady) {
        throw new Error('Player not ready');
      }
      
      const player = playerRef.current;
      if (!player) {
        throw new Error('Player ref not available');
      }
      
      try {
        const result = await player.play?.();
        return result;
      } catch (error) {
        throw error;
      }
    },
    pause: async () => {
      const player = playerRef.current;
      if (!player) {
        return;
      }
      try {
        await player.pause?.();
      } catch (error) {
        throw error;
      }
    },
    seekTo: (timeSeconds: number) => {
      const player = playerRef.current;
      if (!player) {
        return;
      }
      try { 
        const frame = Math.max(0, Math.round(timeSeconds * fpsRef.current));
        player.seekTo?.(frame); 
      } catch (error) {
        // Silent fail for seek operations
      }
    },
    setVolume: (vol: number) => {
      try { playerRef.current?.setVolume?.(vol); } catch {}
    },
  }), [isPlayerReady]);

  // Keep the underlying Remotion Player in sync with isPlaying and currentTime
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !src) return;
    try {
      if (isPlaying) {
        // When starting/resuming playback, seek once to the correct frame
        const effectiveDuration = typeof clipDuration === 'number' ? clipDuration : duration;
        let relativeTime = Math.max(0, currentTime - clipStartTime);
        if (typeof effectiveDuration === 'number') {
          relativeTime = Math.min(relativeTime, Math.max(0, effectiveDuration));
        }
        const relativeFrame = Math.max(0, Math.round(relativeTime * fpsRef.current));
        try { player.seekTo?.(relativeFrame); } catch {}
        player.play?.();
      } else {
        player.pause?.();
      }
    } catch (e) {
      // Silent fail for playback sync errors
    }
  }, [isPlaying, src, clipStartTime, clipDuration, duration]);

  // Sync player frame/time only when NOT playing (avoid feedback loop during playback)
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying) return; // Do not seek while playing
    
    if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
    if (Math.abs(currentTime - lastSeekTimeRef.current) < 0.008) return;
    seekTimeoutRef.current = setTimeout(() => {
      try {
        player.seekTo(currentFrame);
        lastSeekTimeRef.current = currentTime;
      } catch {}
    }, 0);
  }, [currentTime, isPlaying]);

  // PRODUCTION-GRADE: Enhanced frame updates with better error handling and debugging
  const handleFrameUpdate = useCallback((frame: number) => {
    if (frame === lastFrameRef.current) return;
    lastFrameRef.current = frame;
    const timeSec = frame / fpsRef.current + clipStartTimeRef.current;
    onTimeUpdateRef.current?.(timeSec);
  }, []);

  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    
    let lastUpdateTime = 0;
    const throttleMs = 16; // ~60fps for smoother updates
    let updateCount = 0;

    const updateLoop = (rafTime: number) => {
      if (rafTime - lastUpdateTime >= throttleMs) {
        const player = playerRef.current;
        if (!player) {
          animationFrameRef.current = requestAnimationFrame(updateLoop);
          return;
        }
        
        try {
          const frame = player.getCurrentFrame?.();
          if (typeof frame === 'number' && !Number.isNaN(frame)) {
            handleFrameUpdate(frame);
            updateCount++;
            
            // Check if we've reached the end
            if (frame >= composition.durationInFrames - 1) {
              onEndedRef.current?.();
              return;
            }
          }
        } catch (error) {
          // Silent fail for frame update errors
        }
        
        lastUpdateTime = rafTime;
      }
      
      animationFrameRef.current = requestAnimationFrame(updateLoop);
    };

    animationFrameRef.current = requestAnimationFrame(updateLoop);
    
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [isPlaying, composition.durationInFrames, handleFrameUpdate]);

  return (
    <RemotionErrorBoundary onError={handlePlayerError}>
      <div 
        ref={containerRef}
        style={{ 
          position: 'relative', 
          width: '100%', 
          height: '100%', 
          minHeight: '200px',
          backgroundColor: '#000',
          ...style 
        }}
        className={className}
      >
        {/* Show loading state only when a source exists but player is still preparing */}
        {src && !isPlayerReady && (
          <div style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontSize: '16px',
            background: 'rgba(0,0,0,0.8)',
            zIndex: 5
          }}>
            <div>
              <div style={{ fontSize: '24px', marginBottom: '8px' }}>🎬</div>
              <div>Initializing player...</div>
            </div>
          </div>
        )}
        
        {/* Video player */}
        <Player
          ref={playerRef}
          component={RemotionVideoComposition}
          inputProps={inputProps}
          durationInFrames={composition.durationInFrames}
          compositionWidth={composition.width}
          compositionHeight={composition.height}
          fps={composition.fps}
          controls={false}
          style={{
            width: '100%',
            height: '100%',
            opacity: src ? (isPlayerReady ? 1 : 0.5) : 1,
          }}
          loop={false}
          autoPlay={false}
          allowFullscreen={false}
          clickToPlay={false}
          doubleClickToFullscreen={false}
          acknowledgeRemotionLicense
        />

        {/* Overlay Rendering Layer - aligned to fitted video rectangle */}
        {overlays.length > 0 && fittedRect.width > 0 && fittedRect.height > 0 && (
          <div style={{
            position: 'absolute',
            top: fittedRect.top,
            left: fittedRect.left,
            width: fittedRect.width,
            height: fittedRect.height,
            pointerEvents: 'none',
            zIndex: 10,
          }}>
            {overlays.map((overlay) => {
              const timeMs = currentTime * 1000;
              const visible = timeMs >= overlay.startTimeMs && timeMs <= overlay.endTimeMs && overlay.isVisible !== false;
              if (!visible) return null;

              // Map editor coordinates (1920x1080 space) to fitted rect
              const scale = fittedRect.width / composition.width; // same for height due to contain-fit
              const ow = ('originalWidth' in overlay ? (overlay as any).originalWidth : 200);
              const oh = ('originalHeight' in overlay ? (overlay as any).originalHeight : 120);
              // Ensure we center using anchor and then apply overlay scale after mapping
              const left = overlay.positionX * scale - (overlay.anchorX * (ow * scale * Math.max(0.001, overlay.scaleX)));
              const top = overlay.positionY * scale - (overlay.anchorY * (oh * scale * Math.max(0.001, overlay.scaleY)));
              const transform = `translate(0,0) scale(${overlay.scaleX}, ${overlay.scaleY}) rotate(${overlay.rotation}deg)`;
              const baseStyle: React.CSSProperties = {
                position: 'absolute',
                left,
                top,
                transformOrigin: `${overlay.anchorX * 100}% ${overlay.anchorY * 100}%`,
                transform,
                opacity: overlay.opacity,
                zIndex: overlay.zIndex,
                pointerEvents: 'none'
              };

              if (overlay.overlayType === 'image') {
                const url = overlayUrlMapRef.current.get(overlay.id);
                const imgWidth = (overlay as any).originalWidth || 320;
                const imgHeight = (overlay as any).originalHeight || 180;
                const displayWidth = Math.max(16, Math.round(imgWidth * scale * Math.max(0.001, overlay.scaleX)));
                const displayHeight = Math.max(12, Math.round(imgHeight * scale * Math.max(0.001, overlay.scaleY)));
                return (
                  <img
                    key={overlay.id}
                    src={url || undefined}
                    alt="overlay"
                    style={{
                      ...baseStyle,
                      width: displayWidth,
                      height: displayHeight,
                      objectFit: 'contain',
                      borderRadius: 6,
                      boxShadow: '0 2px 6px rgba(0,0,0,0.4)'
                    }}
                  />
                );
              }

              if (overlay.overlayType === 'video') {
                const url = overlayUrlMapRef.current.get(overlay.id);
                const vidWidth = (overlay as any).originalWidth || 320;
                const vidHeight = (overlay as any).originalHeight || 180;
                const displayWidth = Math.max(16, Math.round(vidWidth * scale * Math.max(0.001, overlay.scaleX)));
                const displayHeight = Math.max(12, Math.round(vidHeight * scale * Math.max(0.001, overlay.scaleY)));
                return (
                  <video
                    key={overlay.id}
                    src={url || undefined}
                    style={{
                      ...baseStyle,
                      width: displayWidth,
                      height: displayHeight,
                      objectFit: 'contain',
                      borderRadius: 6,
                      boxShadow: '0 2px 6px rgba(0,0,0,0.4)'
                    }}
                    muted
                    playsInline
                    autoPlay={false}
                  />
                );
              }

              // Non-media overlays: simple badges for now
              const badgeStyle: React.CSSProperties = {
                ...baseStyle,
                width: Math.round(150 * scale),
                height: Math.round(80 * scale),
                background: 'rgba(0,0,0,0.5)',
                color: '#fff',
                borderRadius: 8,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: Math.max(10, Math.round(14 * scale)),
                fontWeight: 700,
                textShadow: '0 1px 2px rgba(0,0,0,0.8)'
              };

              return (
                <div key={overlay.id} style={badgeStyle}>
                  {overlay.overlayType.toUpperCase()}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </RemotionErrorBoundary>
  );
});

RemotionPlayerWrapper.displayName = 'RemotionPlayerWrapper';

export default RemotionPlayerWrapper;
