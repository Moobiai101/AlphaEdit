'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ProjectCache } from '@alphaedit/shared/types/storage';
import type { TextElementUIState, OverlayUIState } from '@alphaedit/shared/types/timeline-ui';
import { webStorageManager } from '@/lib/storage/web-storage-manager';
import { AdvancedTimeline } from '@/lib/timeline';
import { VideoProcessingService, getVideoProcessingService, RemotionPlayerWrapper } from '@/lib/video';
import { VideoFrame } from '@alphaedit/shared/types/video';
import type { MediaAsset } from '@alphaedit/shared/types/storage';

export default function EditorPage() {
  const params = useSearchParams();
  const projectId = params.get('projectId');
  const [project, setProject] = useState<ProjectCache | null>(null);
  const [videoService, setVideoService] = useState<VideoProcessingService | null>(null);
  const [currentFrame, setCurrentFrame] = useState<VideoFrame | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // UI State - CapCut style dynamic panels
  const [activePanel, setActivePanel] = useState<'media' | 'text' | 'audio' | 'effects' | 'overlays' | null>('media');
  const [selectedClip, setSelectedClip] = useState<string | null>(null);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [timeline, setTimeline] = useState<any>(null); // Track timeline state for UI
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [playerSrc, setPlayerSrc] = useState<string | null>(null);
  const [currentAsset, setCurrentAsset] = useState<MediaAsset | null>(null);
  const playerRef = useRef<any>(null);

  // Enhanced timeline state for CapCut-style functionality
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [zoomLevel, setZoomLevel] = useState(80); // Pixels per second
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [timelineHistory, setTimelineHistory] = useState<any[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  
  // Production-grade scrubbing state
  const [isScrubbing, setIsScrubbing] = useState(false);
  const scrubCacheRef = useRef<Map<number, any>>(new Map()); // Frame cache for performance
  const scrubRequestRef = useRef<number | null>(null);

  // Phase 3: Text overlay state
  const [textElements, setTextElements] = useState<TextElementUIState[]>([]);
  const [selectedTextElementId, setSelectedTextElementId] = useState<string | null>(null);
  const [textToolActive, setTextToolActive] = useState(false);
  const [textPresets, setTextPresets] = useState<any[]>([]);

  // Add a new state to track if text feature is available
  const [textFeaturesAvailable, setTextFeaturesAvailable] = useState(true);

  // ENTERPRISE-GRADE OVERLAY SYSTEM STATE
  const [overlays, setOverlays] = useState<OverlayUIState[]>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [activeOverlayTool, setActiveOverlayTool] = useState<OverlayUIState['overlayType'] | null>(null);

  // Track hover detection state for drop zone indication
  const [dropTarget, setDropTarget] = useState<{
    trackType: 'main' | 'overlay' | 'audio' | null;
    y: number;
  }>({ trackType: null, y: 0 });



  // Utility function for formatting time display in transport controls
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Global keyboard shortcuts for video playback - work everywhere except in inputs
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle shortcuts when not typing in inputs
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      // Check if this is a navigation key that should always work globally
      const isNavigationKey = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyJ', 'KeyK', 'KeyL', 'Space', 'Home', 'End'].includes(e.code);
      if (!isNavigationKey) {
        return; // Let other handlers deal with non-navigation keys
      }

      const fps = 30; // Frame stepping granularity for shortcuts
      const step = 1 / fps;
      const bigStep = 10 * step;

      const jumpToPrevEdit = () => {
        setCurrentTime(prevTime => {
          // Access current state via callback pattern
          const currentTimeline = timeline;
          if (!currentTimeline?.tracks) return prevTime;
          const points: number[] = [];
          currentTimeline.tracks.forEach((t: any) => {
            t.clips.forEach((c: any) => {
              points.push(c.trackPosition, c.trackPosition + c.duration);
            });
          });
          const currentDuration = duration || currentTimeline.duration || 3600;
          const unique = Array.from(new Set(points.filter((t: number) => t >= 0 && t <= currentDuration)))
            .sort((a, b) => a - b);
          const prev = unique.filter((t: number) => t < prevTime - 1e-6).pop();
          return prev !== undefined ? prev : 0;
        });
      };

      const jumpToNextEdit = () => {
        setCurrentTime(prevTime => {
          // Access current state via callback pattern
          const currentTimeline = timeline;
          if (!currentTimeline?.tracks) return prevTime;
          const points: number[] = [];
          currentTimeline.tracks.forEach((t: any) => {
            t.clips.forEach((c: any) => {
              points.push(c.trackPosition, c.trackPosition + c.duration);
            });
          });
          const currentDuration = duration || currentTimeline.duration || 3600;
          const unique = Array.from(new Set(points.filter((t: number) => t >= 0 && t <= currentDuration)))
            .sort((a, b) => a - b);
          const next = unique.find((t: number) => t > prevTime + 1e-6);
          return next !== undefined ? next : currentDuration;
        });
      };

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying((prev) => !prev);
          break;
        case 'KeyJ':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          setCurrentTime((t) => Math.max(0, t - (e.shiftKey ? bigStep : step)));
          break;
        case 'KeyK':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          break;
        case 'KeyL':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(true);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          setCurrentTime((t) => Math.max(0, t - (e.shiftKey ? bigStep : step)));
          break;
        case 'ArrowRight':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          setCurrentTime((t) => {
            // Get current duration dynamically - use a large fallback if duration is 0
            const currentDuration = duration || 3600; // 1 hour fallback
            return Math.min(currentDuration, t + (e.shiftKey ? bigStep : step));
          });
          break;
        case 'ArrowUp':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          jumpToPrevEdit();
          break;
        case 'ArrowDown':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          jumpToNextEdit();
          break;
        case 'Home':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          setCurrentTime(0);
          break;
        case 'End':
          e.preventDefault();
          e.stopPropagation();
          setIsPlaying(false);
          setCurrentTime(() => duration || timeline?.duration || 3600);
          break;
      }
    };

    // Use capture phase to ensure our handler runs before others
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []); // Remove dependencies to avoid stale closures

  // Initialize video service and database
  useEffect(() => {
    const initVideoService = async () => {
      try {
        console.log('Initializing video service...');
        const service = getVideoProcessingService();
        await service.initialize();
        setVideoService(service);
        console.log('Video service initialized successfully');
      } catch (error) {
        console.error('Failed to initialize video service:', error);
      }
    };

    const initializeEditor = async () => {
      try {
        // Ensure database is ready and upgraded safely
        await webStorageManager.initializeSafeUpgradeSystem();
        
        // Check if text features are available (Phase 3)
        try {
          await webStorageManager.getTextElementsForProject('test-check');
          setTextFeaturesAvailable(true);
        } catch (error) {
          console.warn('Text features not yet available:', error);
          setTextFeaturesAvailable(false);
        }

      } catch (error) {
        console.error('Failed to initialize editor:', error);
      }
    };

    initVideoService();
    initializeEditor();
  }, []);

  useEffect(() => {
    if (!projectId) return;
    webStorageManager.getProject(projectId).then(setProject).catch(console.error);
  }, [projectId]);

  // Load media assets
  const refreshAssets = useCallback(async () => {
    try {
      const items = await webStorageManager.listMediaAssets(projectId || undefined);
      setAssets(items);
    } catch (e) {
      console.error('Failed to load assets', e);
    }
  }, [projectId]);

  useEffect(() => {
    refreshAssets();
  }, [refreshAssets]);

  // Panel toggle handlers
  const handlePanelToggle = (panel: 'media' | 'text' | 'audio' | 'effects' | 'overlays') => {
    setActivePanel(activePanel === panel ? null : panel);
  };

  // =============================================================================
  // OVERLAY MANAGEMENT FUNCTIONS
  // =============================================================================

  /**
   * Create a new overlay at the current timeline position
   */
  const createOverlay = useCallback(async (overlayType: OverlayUIState['overlayType']) => {
    if (!timeline?.tracks || timeline.tracks.length === 0) {
      console.warn('No timeline tracks available');
      return;
    }

    try {
      // Find or create overlay track
      let overlayTrack = timeline.tracks.find((t: any) => t.type === 'overlay');
      if (!overlayTrack) {
        // Create a new overlay track
        overlayTrack = {
          id: `overlay-track-${Date.now()}`,
          type: 'overlay',
          name: 'Overlays',
          clips: [],
          height: 60,
          isVisible: true,
          isLocked: false,
          order: timeline.tracks.length
        };
        
        // Add the track to timeline
        const updatedTimeline = {
          ...timeline,
          tracks: [...timeline.tracks, overlayTrack]
        };
        setTimeline(updatedTimeline);
      }

      // Create base overlay data
      const startTimeMs = currentTime * 1000;
      const durationMs = 3000; // Default 3 seconds
      
      const overlayData = {
        clipId: `clip-${Date.now()}`,
        projectId: projectId || 'current-project',
        trackId: overlayTrack.id,
        overlayType,
        startTimeMs,
        endTimeMs: startTimeMs + durationMs,
        durationMs,
        positionX: 100,
        positionY: 100,
        scaleX: 1.0,
        scaleY: 1.0,
        rotation: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        opacity: 1.0,
        blendMode: 'normal' as const,
        zIndex: overlays.length,
        isVisible: true,
        isLocked: false,
        uiState: {
          isSelected: false,
          isEditing: false,
          isHovered: false,
          isDragging: false,
          isResizing: false
        }
      };

      // Create overlay in storage
      const newOverlay = await webStorageManager.createOverlay(overlayData);
      
      // Update local state
      setOverlays(prev => [...prev, newOverlay]);
      setSelectedOverlayId(newOverlay.id);
      
      console.log(`Created ${overlayType} overlay:`, newOverlay);
      
      return newOverlay;
    } catch (error) {
      console.error('Failed to create overlay:', error);
    }
  }, [timeline, currentTime, projectId, overlays]);

  // Load overlays for the current project
  useEffect(() => {
    if (!projectId) return;
    
    const loadOverlays = async () => {
      try {
        const projectOverlays = await webStorageManager.getOverlaysForProject(projectId);
        setOverlays(projectOverlays);
        console.log(`Loaded ${projectOverlays.length} overlays for project ${projectId}`);
      } catch (error) {
        console.error('Failed to load overlays:', error);
        // Don't break the UI if overlays can't be loaded
        setOverlays([]);
      }
    };

    loadOverlays();
  }, [projectId]);

  // Upload handlers
  const handleChooseFiles = () => fileInputRef.current?.click();

  const handleFilesSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    for (const file of files) {
      try {
        await webStorageManager.storeMediaAsset(file, {
          projectId: projectId || '',
          fileType: file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image',
        });
      } catch (e) {
        console.error('Failed to store asset', e);
      }
    }

    event.target.value = '';
    refreshAssets();
  };

  // Asset drag handler
  const [draggingAsset, setDraggingAsset] = useState<{ type: 'video' | 'audio' | 'image'; duration: number } | null>(null);

  const handleAssetDragStart = (asset: MediaAsset) => (e: React.DragEvent) => {
    // Keep dataTransfer for compatibility, but rely on React state for reliability
    try { e.dataTransfer.setData('application/x-alphaedit-asset-id', asset.id); } catch {}
    e.dataTransfer.effectAllowed = 'copy';
    setDraggingAsset({
      type: (asset.fileType === 'audio' ? 'audio' : asset.fileType === 'image' ? 'image' : 'video'),
      duration: typeof asset.duration === 'number' && Number.isFinite(asset.duration) ? asset.duration : 3
    });
  };

  const handleAssetDragEnd = () => {
    setDraggingAsset(null);
  };

  // Enhanced timeline selection handler with multi-select support
  const handleClipSelected = (clipId: string | null, multiSelect?: boolean) => {
    if (!clipId) {
      setSelectedClip(null);
      setSelectedClipIds([]);
      return;
    }

    if (multiSelect) {
      setSelectedClipIds(prev => {
        if (prev.includes(clipId)) {
          // Remove from selection
          const newSelection = prev.filter(id => id !== clipId);
          setSelectedClip(newSelection.length > 0 ? newSelection[newSelection.length - 1] : null);
          return newSelection;
        } else {
          // Add to selection
          const newSelection = [...prev, clipId];
          setSelectedClip(clipId);
          return newSelection;
        }
      });
    } else {
      // Single select
      setSelectedClip(clipId);
      setSelectedClipIds([clipId]);
    }
  };

  // Enhanced timeline change handler with history support
  const handleTimelineChanged = (timelineData: any) => {
    // Save to history for undo/redo
    setTimelineHistory(prev => {
      const newHistory = prev.slice(0, historyIndex + 1);
      newHistory.push(JSON.parse(JSON.stringify(timeline)));
      return newHistory.slice(-50); // Keep last 50 states
    });
    setHistoryIndex(prev => prev + 1);

    setTimeline(timelineData);
    // Update duration from timeline if available
    if (timelineData?.duration && timelineData.duration > duration) {
      setDuration(timelineData.duration);
    }
  };

  // Clip resize handler for professional editing
  const handleClipResize = (clipId: string, newStartTime: number, newDuration: number) => {
    if (!timeline) return;

    const updatedTimeline = { ...timeline };
    updatedTimeline.tracks = timeline.tracks.map((track: any) => ({
      ...track,
      clips: track.clips.map((clip: any) => 
        clip.id === clipId 
          ? { ...clip, startTime: newStartTime, duration: newDuration, endTime: newStartTime + newDuration }
          : clip
      )
    }));

    handleTimelineChanged(updatedTimeline);
  };

  // Clip split handler for precision editing
  const handleClipSplit = (clipId: string, splitTime: number) => {
    if (!timeline) return;

    const updatedTimeline = { ...timeline };
    updatedTimeline.tracks = timeline.tracks.map((track: any) => {
      const clipIndex = track.clips.findIndex((clip: any) => clip.id === clipId);
      if (clipIndex === -1) return track;

      const originalClip = track.clips[clipIndex];
      const splitPosition = splitTime - originalClip.trackPosition;

      if (splitPosition <= 0 || splitPosition >= originalClip.duration) return track;

      // Create two new clips from the split
      const firstClip = {
        ...originalClip,
        id: `${originalClip.id}-part1`,
        duration: splitPosition,
        endTime: originalClip.startTime + splitPosition
      };

      const secondClip = {
        ...originalClip,
        id: `${originalClip.id}-part2`,
        trackPosition: originalClip.trackPosition + splitPosition,
        startTime: originalClip.startTime + splitPosition,
        duration: originalClip.duration - splitPosition
      };

      const newClips = [...track.clips];
      newClips.splice(clipIndex, 1, firstClip, secondClip);

      return { ...track, clips: newClips };
    });

    handleTimelineChanged(updatedTimeline);
  };

  // Phase 3: Text overlay handlers
  const handleTextElementCreate = useCallback(async (clipId: string, position: { x: number; y: number }) => {
    if (!projectId) return;

    try {
      const newTextElement: Omit<TextElementUIState, 'id' | 'createdAt' | 'updatedAt' | 'syncStatus'> = {
        clipId,
        projectId,
        textContent: 'New Text',
        textType: 'text',
        
        // Typography defaults
        fontFamily: 'Inter, sans-serif',
        fontSize: 24,
        fontWeight: '500',
        fontStyle: 'normal',
        textDecoration: 'none',
        
        // Layout defaults
        textAlign: 'center',
        verticalAlign: 'middle',
        lineHeight: 1.2,
        letterSpacing: 0,
        wordSpacing: 0,
        
        // Colors & Styling
        textColor: '#FFFFFF',
        textOpacity: 1.0,
        
        // Background
        backgroundEnabled: false,
        backgroundColor: '#000000',
        backgroundOpacity: 0.8,
        backgroundPadding: 8,
        backgroundRadius: 4,
        
        // Border/Outline
        borderEnabled: false,
        borderColor: '#FFFFFF',
        borderWidth: 1,
        borderOpacity: 1.0,
        
        // Shadow/Glow
        shadowEnabled: true,
        shadowColor: '#000000',
        shadowOffsetX: 1,
        shadowOffsetY: 1,
        shadowBlur: 4,
        shadowOpacity: 0.8,
        
        // Text Box Properties
        autoSize: true,
        wordWrap: true,
        
        // Padding
        paddingTop: 8,
        paddingRight: 12,
        paddingBottom: 8,
        paddingLeft: 12,
        
        // Animation
        animationDelay: 0,
        animationParams: {},
        
        // Advanced Typography
        characterSpacing: 0,
        baselineShift: 0,
        textTransform: 'none',
        
        // UI State
        uiState: {
          isSelected: true,
          isEditing: true,
          isHovered: false,
          isDragging: false,
          position
        }
      };

      const createdElement = await webStorageManager.createTextElement(newTextElement);
      setTextElements(prev => [...prev, createdElement]);
      setSelectedTextElementId(createdElement.id);
      setActivePanel('text'); // Switch to text panel
    } catch (error) {
      console.error('Failed to create text element:', error);
    }
  }, [projectId]);

  const handleTextElementUpdate = useCallback(async (textElementId: string, changes: Partial<TextElementUIState>) => {
    try {
      await webStorageManager.updateTextElement(textElementId, changes);
      setTextElements(prev => 
        prev.map(element => 
          element.id === textElementId 
            ? { ...element, ...changes, updatedAt: new Date() }
            : element
        )
      );
    } catch (error) {
      console.error('Failed to update text element:', error);
    }
  }, []);

  const handleTextElementDelete = useCallback(async (textElementId: string) => {
    try {
      await webStorageManager.deleteTextElement(textElementId);
      setTextElements(prev => prev.filter(element => element.id !== textElementId));
      if (selectedTextElementId === textElementId) {
        setSelectedTextElementId(null);
      }
    } catch (error) {
      console.error('Failed to delete text element:', error);
    }
  }, [selectedTextElementId]);

  const handleTextElementSelect = useCallback((textElementId: string | null) => {
    setSelectedTextElementId(textElementId);
    if (textElementId) {
      setActivePanel('text');
    }
  }, []);



  // Initialize enhanced timeline structure with professional tracks
  useEffect(() => {
    if (!timeline) {
      setTimeline({
        id: 'default-timeline',
        tracks: [
          {
            id: 'main-video-track',
            type: 'video',
            name: 'Main Video',
            clips: [],
            height: 80,
            isMuted: false,
            isLocked: false,
            isSolo: false,
            isVisible: true,
            volume: 1.0,
            layer: 1,
            color: 'rgba(99, 102, 241, 0.8)'
          },
          {
            id: 'main-audio-track',
            type: 'audio',
            name: 'Main Audio',
            clips: [],
            height: 60,
            isMuted: false,
            isLocked: false,
            isSolo: false,
            isVisible: true,
            volume: 1.0,
            layer: 1,
            color: 'rgba(34, 197, 94, 0.8)'
          },
          {
            id: 'text-overlay-track',
            type: 'text',
            name: 'Text Overlays',
            clips: [],
            height: 60,
            isMuted: false,
            isLocked: false,
            isSolo: false,
            isVisible: true,
            volume: 1.0,
            layer: 2,
            color: 'rgba(236, 72, 153, 0.8)'
          }
        ],
        duration: 60,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  }, [timeline]);

  // Load text elements for the project
  useEffect(() => {
    if (!projectId) return;
    
    const loadTextElements = async () => {
      try {
        // First check if the DB is ready for text elements
        let elements: TextElementUIState[] = [];
        let dbSchemaReady = true;
        
        try {
          // Try counting first to check if table exists without triggering errors in UI
          elements = await webStorageManager.getTextElementsForProject(projectId);
        } catch (err) {
          dbSchemaReady = false;
          console.warn('Text elements feature not available - database needs upgrade:', err);
        }
        
        if (dbSchemaReady) {
          setTextElements(elements);
          setTextFeaturesAvailable(true);
        } else {
          // Gracefully handle missing schema
          setTextElements([]);
          setTextFeaturesAvailable(false);
        }
      } catch (error) {
        console.error('Failed to load text elements:', error);
        // Don't break the UI if text elements can't be loaded
        setTextElements([]);
        setTextFeaturesAvailable(false);
      }
    };

    loadTextElements();
  }, [projectId]);

  // =============================================================================
  // CAPCUT-STYLE DRAG & DROP WITH SMART TRACK DETECTION
  // =============================================================================

  // Enhanced timeline drop with CapCut-style track detection
  const handleTimelineDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const assetId = e.dataTransfer.getData('application/x-alphaedit-asset-id');
    if (!assetId || !timeline) return;

    const asset = assets.find(a => a.id === assetId);
    if (!asset) return;

    // Get drop coordinates for smart track detection
    const timelineElement = e.currentTarget as HTMLElement;
    const rect = timelineElement.getBoundingClientRect();
    const dropY = e.clientY - rect.top;
    const dropX = e.clientX - rect.left;

    // PRODUCTION-GRADE: Precise coordinate transformation matching AdvancedTimeline exactly
    const viewportWidth = rect.width;
    const playheadAnchorRatio = 0.22; // Must match AdvancedTimeline exactly
    const playheadFixedPx = Math.floor(viewportWidth * playheadAnchorRatio);
    
    // Precise translation calculation matching AdvancedTimeline.tsx line 264
    const translateX = playheadFixedPx - Math.floor(zoomLevel * currentTime);
    const contentX = dropX - translateX;

    // CapCut-style track zone detection
    const trackZone = getTrackZoneFromY(dropY);

    // PRECISION FIX: Direct pixel-to-time conversion with improved accuracy
    const rawTime = Math.max(0, contentX / zoomLevel);
    const cappedTime = Math.max(0, Math.min(rawTime, timeline.duration || 3600));
    
    // IMPROVED SNAPPING: More intelligent snap threshold based on zoom and proximity to existing clips
    let dropTime = cappedTime;
    
    // Smart snapping: snap to playhead if within 0.2s, otherwise use grid snapping when zoomed in
    const playheadDistance = Math.abs(cappedTime - currentTime);
    if (playheadDistance <= 0.2) {
      dropTime = currentTime; // Snap to playhead
    } else if (zoomLevel >= 100) {
      // Fine grid snapping when zoomed in (50ms precision)
      const snapThreshold = 0.05;
      dropTime = Math.round(cappedTime / snapThreshold) * snapThreshold;
    } else if (zoomLevel >= 50) {
      // Medium grid snapping (100ms precision)
      const snapThreshold = 0.1;
      dropTime = Math.round(cappedTime / snapThreshold) * snapThreshold;
    }
    // No snapping when zoomed out - use raw time for maximum flexibility

    console.log('Drop detected:', { 
      zone: trackZone, 
      time: dropTime, 
      asset: asset.fileName,
      fileType: asset.fileType 
    });

    if (trackZone === 'overlay') {
      // Handle overlay track drop - create overlay
      handleCreateOverlayFromAsset(asset, dropTime);
    } else {
      // Handle main/audio track drop - create regular clip
      handleCreateMainClipFromAsset(asset, dropTime, trackZone);
    }

    // Clear drop target indicator
    setDropTarget({ trackType: null, y: 0 });
  };

  // CapCut-style track zone detection based on Y coordinate  
  const getTrackZoneFromY = (y: number): 'main' | 'overlay' | 'audio' => {
    // Clean timeline layout zones to match CapCut
    // Ruler: 0-32px
    // Overlay: 32-66px (34px zone)
    // Main: 66-110px (44px zone) 
    // Audio: 110+ (24px zone)
    const relativeY = y - 32; // Subtract ruler height
    if (relativeY < 34) return 'overlay';   // Top zone = overlay track
    if (relativeY < 78) return 'main';      // Middle zone = main track  
    return 'audio';                         // Bottom zone = audio track
  };

  // Create overlay from dropped asset
  const handleCreateOverlayFromAsset = async (asset: MediaAsset, dropTime: number) => {
    try {
      // Ensure overlay track exists
      let overlayTrack = timeline.tracks.find((t: any) => t.type === 'overlay');
      if (!overlayTrack) {
        overlayTrack = {
          id: `overlay-track-${Date.now()}`,
          type: 'overlay',
          name: 'Overlays',
          clips: [],
          height: 60,
          isVisible: true,
          isLocked: false,
          order: 0 // Overlay track should be on top
        };
        timeline.tracks.unshift(overlayTrack); // Add to beginning
      }

      const startTimeMs = dropTime * 1000;
      const durationMs = Math.max(3000, (asset.duration || 3) * 1000); // Default 3s minimum
      const isVideoOverlay = asset.fileType === 'video';

      // Create overlay data structure
      const COMPOSITION_WIDTH = 1920;
      const COMPOSITION_HEIGHT = 1080;
      // Derive original media dimensions with sane fallbacks
      const originalWidth = isVideoOverlay ? (asset.width || 1280) : (asset.width || 1024);
      const originalHeight = isVideoOverlay ? (asset.height || 720) : (asset.height || 768);
      // CapCut-style initial fit: overlay centered and sized to ~40% of the viewport's shorter side
      const targetScaleByWidth = (COMPOSITION_WIDTH * 0.6) / originalWidth;
      const targetScaleByHeight = (COMPOSITION_HEIGHT * 0.6) / originalHeight;
      const initialUniformScale = Math.min(1, Math.min(targetScaleByWidth, targetScaleByHeight));

      const overlayData = {
        clipId: `clip-${asset.id}-${Date.now()}`,
        projectId: projectId || 'current-project',
        trackId: overlayTrack.id,
        overlayType: isVideoOverlay ? 'video' : 'image',
        startTimeMs,
        endTimeMs: startTimeMs + durationMs,
        durationMs,
        // Center in composition coordinates
        positionX: COMPOSITION_WIDTH / 2,
        positionY: COMPOSITION_HEIGHT / 2,
        // Fit-to-view with safe margins
        scaleX: Number.isFinite(initialUniformScale) ? initialUniformScale : 1.0,
        scaleY: Number.isFinite(initialUniformScale) ? initialUniformScale : 1.0,
        rotation: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        opacity: 1.0,
        blendMode: 'normal' as const,
        zIndex: overlays.length,
        isVisible: true,
        isLocked: false,
        uiState: {
          isSelected: false,
          isEditing: false,
          isHovered: false,
          isDragging: false,
          isResizing: false
        },
        ...(isVideoOverlay ? {
          // Video overlay specific properties
          mediaAssetId: asset.id,
          videoUrl: '',
          originalWidth,
          originalHeight,
          originalDuration: asset.duration ? asset.duration * 1000 : durationMs,
          playbackRate: 1.0,
          volume: 1.0,
          isMuted: false,
          loop: false,
          sourceStartMs: 0,
          sourceEndMs: asset.duration ? asset.duration * 1000 : durationMs,
          cropLeft: 0,
          cropRight: 0,
          cropTop: 0,
          cropBottom: 0
        } : {
          // Image overlay specific properties  
          mediaAssetId: asset.id,
          imageUrl: '',
          originalWidth,
          originalHeight,
          cropLeft: 0,
          cropRight: 0,
          cropTop: 0,
          cropBottom: 0,
          filters: {
            brightness: 1.0,
            contrast: 1.0,
            saturation: 1.0,
            hue: 0.0,
            blur: 0.0,
            sepia: 0.0,
            grayscale: 0.0
          }
        })
      } as any;

      // Create overlay in storage and UI
      const newOverlay = await webStorageManager.createOverlay(overlayData);
      setOverlays(prev => [...prev, newOverlay]);
      setSelectedOverlayId(newOverlay.id);

      // Update timeline state to trigger re-render
      setTimeline({ ...timeline });

      console.log(`✅ Created ${isVideoOverlay ? 'video' : 'image'} overlay:`, {
        id: newOverlay.id,
        type: newOverlay.overlayType,
        startTime: dropTime,
        duration: durationMs / 1000
      });

    } catch (error) {
      console.error('Failed to create overlay from asset:', error);
    }
  };

  // Create regular clip from dropped asset  
  const handleCreateMainClipFromAsset = (asset: MediaAsset, dropTime: number, zone: 'main' | 'audio') => {
    // Determine track type based on asset and drop zone
    let trackType: string;
    if (zone === 'audio' || asset.fileType === 'audio') {
      trackType = 'audio';
    } else {
      trackType = asset.fileType === 'video' ? 'video' : 'video'; // Images go to video track as clips
    }
    
    // Find or create target track
    let targetTrack = timeline.tracks.find((t: any) => t.type === trackType);
    if (!targetTrack) {
      targetTrack = {
        id: `track-${trackType}-${Date.now()}`,
        type: trackType,
        name: `${trackType.charAt(0).toUpperCase() + trackType.slice(1)} Track`,
        clips: [],
        height: trackType === 'audio' ? 40 : 80,
        isMuted: false,
        isLocked: false,
        order: trackType === 'video' ? 1 : 2 // Video=1, Audio=2, Overlay=0
      };
      timeline.tracks.push(targetTrack);
    }

    // Snap drop position intelligently to playhead when close, otherwise to grid when zoomed in
    const playheadSnapThreshold = 0.15; // seconds
    const gridSnap = zoomLevel >= 120 ? 0.1 : 0; // 100ms when zoomed in
    const distanceToPlayhead = Math.abs(dropTime - currentTime);
    let snapTime = dropTime;
    if (distanceToPlayhead <= playheadSnapThreshold) {
      snapTime = currentTime;
    } else if (gridSnap > 0) {
      snapTime = Math.round(dropTime / gridSnap) * gridSnap;
    }

    // Create clip at drop position
    const newClip = {
      id: `clip-${asset.id}-${Date.now()}`,
      mediaAssetId: asset.id,
      startTime: 0,
      endTime: asset.duration || 10,
      duration: asset.duration || 10,
      trackPosition: Math.max(0, snapTime), // Position at drop time (snapped)
      ui: { selected: false }
    };

    targetTrack.clips.push(newClip);

    // Update timeline duration if needed
    const clipEnd = newClip.trackPosition + newClip.duration;
    if (clipEnd > timeline.duration) {
      timeline.duration = clipEnd;
    }

    // Update state
    setTimeline({ ...timeline });
    setSelectedClip(newClip.id);
    
    console.log(`✅ Created ${trackType} clip:`, {
      id: newClip.id,
      startTime: dropTime,
      duration: newClip.duration,
      trackType
    });
  };



  // Get current clip for video preview
  const getCurrentClip = () => {
    if (!timeline?.tracks || timeline.tracks.length === 0) return null;
    
    // Get all video clips from video tracks
    const videoClips = timeline.tracks
      .filter((track: any) => track.type === 'video')
      .flatMap((track: any) => track.clips);
    
    if (videoClips.length === 0) return null;
    
    // Find clip at current time
    const activeClip = videoClips.find((clip: any) => 
      currentTime >= clip.trackPosition && currentTime < clip.trackPosition + clip.duration
    );
    
    // If no clip at current time, use the first video clip
    const fallbackClip = videoClips[0];
    const selectedClip = activeClip || fallbackClip;
    
    if (selectedClip) {
      
      return {
        mediaAssetId: selectedClip.mediaAssetId,
        trackPosition: selectedClip.trackPosition,
        duration: selectedClip.duration
      };
    }
    
    return null;
  };

  // Determine active video clip's mediaAssetId for preview
  const activeMediaAssetId = (() => {
    if (!timeline?.tracks || timeline.tracks.length === 0) return null;
    const videoClips = timeline.tracks
      .filter((t: any) => t.type === 'video')
      .flatMap((t: any) => t.clips);
    if (videoClips.length === 0) return null;
    const active = videoClips.find((clip: any) => currentTime >= clip.trackPosition && currentTime < clip.trackPosition + clip.duration) || videoClips[0];
    return active?.mediaAssetId || null;
  })();

  const lastMediaAssetIdRef = useRef<string | null>(null);

  // Resolve Blob URL for current clip (used by VideoPlayer)
  useEffect(() => {
    const targetMediaId = activeMediaAssetId;
    if (!targetMediaId) {
      if (playerSrc) setPlayerSrc(null);
      setCurrentAsset(null);
      return;
    }

    // Only update when the media asset actually changes
    if (lastMediaAssetIdRef.current === targetMediaId) {
      return;
    }

    lastMediaAssetIdRef.current = targetMediaId;

    let revoked: string | null = null;
    (async () => {
      try {
        console.log('Resolving blob for media asset:', targetMediaId);
        const asset = await webStorageManager.getMediaAsset(targetMediaId);
        console.log('Retrieved asset:', { id: asset?.id, hasBlob: !!(asset as any)?.blob, mimeType: asset?.mimeType });

        const blob: Blob | undefined = (asset as any)?.blob as Blob | undefined;
        if (blob && blob.size > 0) {
          const url = URL.createObjectURL(blob);
          console.log('Created blob URL:', url, 'MIME type:', asset?.mimeType);
          setPlayerSrc((prev) => { revoked = prev || null; return url; });
          setCurrentAsset(asset);
        } else {
          console.warn('No valid blob found for asset:', targetMediaId);
          setPlayerSrc(null);
          setCurrentAsset(null);
        }
      } catch (e) {
        console.error('Failed to resolve media blob for preview', e);
        setPlayerSrc(null);
        setCurrentAsset(null);
      } finally {
        if (revoked) { try { URL.revokeObjectURL(revoked); } catch {} }
      }
    })();

    // Cleanup when timeline changes to different media
    return () => {};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMediaAssetId]);

  // Handle time updates from video preview (stable callback to avoid effect restarts)
  const handleVideoTimeUpdate = useCallback((time: number) => {
    setCurrentTime(time);
  }, []);

  // Stable onEnded handler
  const handlePreviewEnded = useCallback(() => {
    setIsPlaying(false);
  }, []);

  // Seek and playback handlers
  const handleSeek = (time: number) => {
    setCurrentTime(time);
  };

  const handlePlayPause = () => {
    setIsPlaying(!isPlaying);
  };

  // Production-grade scrubbing handlers with frame caching
  const handleScrubStart = useCallback((time: number) => {
    console.log('Scrubbing started at:', time);
    setIsScrubbing(true);
    setIsPlaying(false); // Pause during scrub
    
    // Clear any pending frame requests
    if (scrubRequestRef.current) {
      cancelAnimationFrame(scrubRequestRef.current);
    }
    
    // Initialize frame cache for this scrub session
    scrubCacheRef.current.clear();
  }, []);

  const handleScrubbing = useCallback((time: number) => {
    // Cancel any pending frame request
    if (scrubRequestRef.current) {
      cancelAnimationFrame(scrubRequestRef.current);
    }
    
    // Check frame cache first
    const cacheKey = Math.floor(time * 30); // Cache at 30fps granularity
    if (scrubCacheRef.current.has(cacheKey)) {
      console.log('Using cached frame for time:', time);
      return;
    }
    
    // Request new frame with RAF for smooth performance
    scrubRequestRef.current = requestAnimationFrame(() => {
      console.log('Scrubbing to time:', time);
      
      // Cache this frame request
      scrubCacheRef.current.set(cacheKey, true);
      
      // Limit cache size for memory efficiency
      if (scrubCacheRef.current.size > 300) { // ~10 seconds at 30fps
        const firstKey = scrubCacheRef.current.keys().next().value;
        if (firstKey !== undefined) {
          scrubCacheRef.current.delete(firstKey);
        }
      }
    });
  }, []);

  const handleScrubEnd = useCallback((time: number) => {
    console.log('Scrubbing ended at:', time);
    setIsScrubbing(false);
    
    // Clear frame cache after scrub
    setTimeout(() => {
      scrubCacheRef.current.clear();
    }, 1000); // Keep cache for 1 second in case of quick re-scrub
  }, []);

  // Timeline-specific keyboard shortcuts handler (for editing actions)
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // Handle timeline-specific editing shortcuts
    switch (e.code) {
      case 'KeyS':
        e.preventDefault();
        // Split clip at current time
        if (selectedClip && currentTime) {
          handleClipSplit(selectedClip, currentTime);
        }
        break;
      case 'Delete':
        e.preventDefault();
        // Delete selected clips
        if (selectedClipIds.length > 0) {
          const updatedTimeline = { ...timeline };
          updatedTimeline.tracks = timeline.tracks.map((track: any) => ({
            ...track,
            clips: track.clips.filter((clip: any) => !selectedClipIds.includes(clip.id))
          }));
          handleTimelineChanged(updatedTimeline);
          setSelectedClipIds([]);
          setSelectedClip(null);
        }
        break;
      case 'KeyZ':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          // Undo
          if (historyIndex > 0 && timelineHistory.length > 0) {
            setHistoryIndex(prev => prev - 1);
            setTimeline(timelineHistory[historyIndex - 1]);
          }
        }
        break;
      case 'KeyY':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          // Redo
          if (historyIndex < timelineHistory.length - 1) {
            setHistoryIndex(prev => prev + 1);
            setTimeline(timelineHistory[historyIndex + 1]);
          }
        }
        break;
      case 'KeyK':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          // Ctrl/Cmd+K to cut at playhead
          if (selectedClip && currentTime) {
            handleClipSplit(selectedClip, currentTime);
          }
        }
        break;
    }
  }, [selectedClip, selectedClipIds, currentTime, timeline, historyIndex, timelineHistory, handleClipSplit, handleTimelineChanged]);

  // Zoom controls for professional timeline navigation
  const handleZoomIn = () => setZoomLevel(prev => Math.min(prev * 1.5, 1000));
  const handleZoomOut = () => setZoomLevel(prev => Math.max(prev / 1.5, 10));
  const handleZoomFit = () => {
    if (timeline && timeline.duration > 0) {
      // Calculate zoom to fit timeline in view (assuming 800px timeline width)
      const targetWidth = 800;
      setZoomLevel(targetWidth / timeline.duration);
    }
  };

  // Compute CSS classes for dynamic grid
  const editorClasses = [
    'editor',
    activePanel ? 'media-open' : '',
    selectedClip ? 'inspector-open' : '',
    // Add has-content class when there are tracks/clips
    (timeline && timeline.tracks && timeline.tracks.length > 0) ? 'has-content' : '',
    // Add has-many-tracks for better space allocation
    (timeline && timeline.tracks && timeline.tracks.length > 2) ? 'has-many-tracks' : ''
  ].filter(Boolean).join(' ');

  return (
    <div className="container">
      {/* Top bar */}
      <header className="header">
        <div style={{display:'flex', alignItems:'center', gap:12}}>
          <button className="btn" onClick={() => history.back()}>← Back</button>
          <div className="brand">{project?.data?.name || 'Untitled Project'}</div>
        </div>
        <div style={{display:'flex', gap:8}}>
          <button className="btn">Autosave On</button>
          <button className="btn">Export</button>
        </div>
      </header>

      {/* Dynamic Editor Layout */}
      <div className={editorClasses}>
        {/* Left Sidebar - Tool Selection */}
        <div className="editor-sidebar">
          <button 
            className={`icon-btn ${activePanel === 'media' ? 'active' : ''}`}
            onClick={() => handlePanelToggle('media')}
            title="Media"
          >
            🎞️
          </button>
          <button 
            className={`icon-btn ${activePanel === 'text' ? 'active' : ''}`}
            onClick={() => handlePanelToggle('text')}
            title="Text"
          >
            🔤
          </button>
          <button 
            className={`icon-btn ${activePanel === 'audio' ? 'active' : ''}`}
            onClick={() => handlePanelToggle('audio')}
            title="Audio"
          >
            🔊
          </button>
          <button 
            className={`icon-btn ${activePanel === 'effects' ? 'active' : ''}`}
            onClick={() => handlePanelToggle('effects')}
            title="Effects"
          >
            ✨
          </button>
          <button 
            className={`icon-btn ${activePanel === 'overlays' ? 'active' : ''}`}
            onClick={() => handlePanelToggle('overlays')}
            title="Overlays"
          >
            🎨
          </button>
        </div>

        {/* Collapsible Media Panel */}
        {activePanel === 'media' && (
          <div className="editor-panel editor-media">
            <div className="media-header">
              <h3 style={{margin:0, fontSize:16}}>Media</h3>
              <button className="btn btn-primary" onClick={handleChooseFiles}>Upload</button>
              <input ref={fileInputRef} type="file" multiple accept="video/*,audio/*,image/*" style={{display:'none'}} onChange={handleFilesSelected} />
            </div>
            <div className="media-content">
              {assets.length > 0 ? (
                <div className="media-grid">
                  {assets.map((asset) => (
                    <div 
                      key={asset.id} 
                      className="media-item"
                      draggable 
                      onDragStart={handleAssetDragStart(asset)}
                      onDragEnd={handleAssetDragEnd}
                    >
                      <div style={{aspectRatio:'16/9', background:'#000', display:'grid', placeItems:'center', color:'#fff', fontSize:24}}>
                        {asset.fileType === 'audio' ? '🔊' : asset.fileType === 'image' ? '🖼️' : '🎞️'}
                      </div>
                      <div style={{padding:'8px', fontSize:11, textAlign:'center'}}>
                        <div style={{whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis'}}>
                          {asset.originalName || asset.fileName}
                        </div>
                        {typeof asset.duration === 'number' && (
                          <div style={{color:'var(--ink-muted)', marginTop:2}}>
                            {Math.round(asset.duration)}s
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-state-icon">📁</div>
                  <div style={{fontWeight:600, marginBottom:8}}>No media files</div>
                  <div className="small">Upload videos, images, or audio to get started</div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Enhanced Text Panel */}
        {activePanel === 'text' && (
          <div className="editor-panel editor-media">
            <div className="media-header">
              <h3 style={{margin:0, fontSize:16}}>Text Overlays</h3>
              {textFeaturesAvailable ? (
                <button 
                  className={`btn ${textToolActive ? 'btn-primary' : ''}`}
                  onClick={() => setTextToolActive(!textToolActive)}
                  style={{ padding: '4px 8px', fontSize: 12 }}
                  title="Text Tool - Click on timeline to add text"
                >
                  🔤 {textToolActive ? 'Active' : 'Tool'}
                </button>
              ) : (
                <button 
                  className="btn"
                  onClick={() => window.location.reload()}
                  style={{ padding: '4px 8px', fontSize: 12 }}
                >
                  🔄 Upgrade DB
                </button>
              )}
            </div>
            <div className="media-content">
              {!textFeaturesAvailable ? (
                <div className="empty-state">
                  <div className="empty-state-icon">⚠️</div>
                  <div style={{fontWeight:600, marginBottom:8}}>Database Update Required</div>
                  <div className="small">
                    Text overlay features require a database schema update. Please refresh the app or click "Upgrade DB" to continue.
                  </div>
                </div>
              ) : selectedTextElementId && textElements.find(t => t.id === selectedTextElementId) ? (
                <div className="text-inspector">
                  {(() => {
                    const selectedElement = textElements.find(t => t.id === selectedTextElementId)!;
                    return (
                      <div>
                        <div className="inspector-section">
                          <div className="inspector-section-title">Text Content</div>
                          <textarea
                            style={{
                              width: '100%',
                              padding: 8,
                              border: '1px solid var(--line)',
                              borderRadius: 4,
                              background: 'var(--surface-1)',
                              color: 'var(--ink)',
                              resize: 'vertical',
                              minHeight: 60
                            }}
                            value={selectedElement.textContent}
                            onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                              textContent: e.target.value
                            })}
                            placeholder="Enter text content..."
                          />
                        </div>
                        
                        <div className="inspector-section">
                          <div className="inspector-section-title">Typography</div>
                          <div className="inspector-control-group">
                            <label className="inspector-label">
                              Font Family
                              <select
                                style={{
                                  width: '100%',
                                  padding: 4,
                                  border: '1px solid var(--line)',
                                  borderRadius: 4,
                                  background: 'var(--surface-1)',
                                  color: 'var(--ink)'
                                }}
                                value={selectedElement.fontFamily}
                                onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                  fontFamily: e.target.value
                                })}
                              >
                                <option value="Inter, sans-serif">Inter</option>
                                <option value="Arial, sans-serif">Arial</option>
                                <option value="Georgia, serif">Georgia</option>
                                <option value="'Times New Roman', serif">Times</option>
                                <option value="'Courier New', monospace">Courier</option>
                                <option value="Impact, sans-serif">Impact</option>
                                <option value="'Comic Sans MS', cursive">Comic Sans</option>
                              </select>
                            </label>
                            
                            <label className="inspector-label">Font Size
                              <div className="inspector-slider-row">
                                <input 
                                  className="inspector-slider" 
                                  type="range" 
                                  min="8" 
                                  max="120" 
                                  step="1" 
                                  value={selectedElement.fontSize}
                                  onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                    fontSize: parseInt(e.target.value)
                                  })}
                                />
                                <span className="inspector-slider-value">{selectedElement.fontSize}px</span>
                              </div>
                            </label>
                            
                            <label className="inspector-label">
                              Font Weight
                              <select
                                style={{
                                  width: '100%',
                                  padding: 4,
                                  border: '1px solid var(--line)',
                                  borderRadius: 4,
                                  background: 'var(--surface-1)',
                                  color: 'var(--ink)'
                                }}
                                value={selectedElement.fontWeight}
                                onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                  fontWeight: e.target.value
                                })}
                              >
                                <option value="100">Thin</option>
                                <option value="300">Light</option>
                                <option value="400">Normal</option>
                                <option value="500">Medium</option>
                                <option value="600">Semi Bold</option>
                                <option value="700">Bold</option>
                                <option value="900">Black</option>
                              </select>
                            </label>
                          </div>
                        </div>
                        
                        <div className="inspector-section">
                          <div className="inspector-section-title">Colors</div>
                          <div className="inspector-control-group">
                            <label className="inspector-label">
                              Text Color
                              <input
                                type="color"
                                style={{ width: '100%', height: 32 }}
                                value={selectedElement.textColor}
                                onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                  textColor: e.target.value
                                })}
                              />
                            </label>
                            
                            <label className="inspector-label">Opacity
                              <div className="inspector-slider-row">
                                <input 
                                  className="inspector-slider" 
                                  type="range" 
                                  min="0" 
                                  max="1" 
                                  step="0.01" 
                                  value={selectedElement.textOpacity}
                                  onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                    textOpacity: parseFloat(e.target.value)
                                  })}
                                />
                                <span className="inspector-slider-value">{Math.round(selectedElement.textOpacity * 100)}%</span>
                              </div>
                            </label>
                          </div>
                        </div>
                        
                        <div className="inspector-section">
                          <div className="inspector-section-title">Background</div>
                          <div className="inspector-control-group">
                            <label className="inspector-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <input
                                type="checkbox"
                                checked={selectedElement.backgroundEnabled}
                                onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                  backgroundEnabled: e.target.checked
                                })}
                              />
                              Enable Background
                            </label>
                            
                            {selectedElement.backgroundEnabled && (
                              <>
                                <label className="inspector-label">
                                  Background Color
                                  <input
                                    type="color"
                                    style={{ width: '100%', height: 32 }}
                                    value={selectedElement.backgroundColor}
                                    onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                      backgroundColor: e.target.value
                                    })}
                                  />
                                </label>
                                
                                <label className="inspector-label">Background Opacity
                                  <div className="inspector-slider-row">
                                    <input 
                                      className="inspector-slider" 
                                      type="range" 
                                      min="0" 
                                      max="1" 
                                      step="0.01" 
                                      value={selectedElement.backgroundOpacity}
                                      onChange={(e) => handleTextElementUpdate(selectedElement.id, {
                                        backgroundOpacity: parseFloat(e.target.value)
                                      })}
                                    />
                                    <span className="inspector-slider-value">{Math.round(selectedElement.backgroundOpacity * 100)}%</span>
                                  </div>
                                </label>
                              </>
                            )}
                          </div>
                        </div>
                        
                        <div className="inspector-section">
                          <div className="inspector-section-title">Actions</div>
                          <button
                            className="btn btn-danger"
                            style={{ width: '100%', marginTop: 8 }}
                            onClick={() => handleTextElementDelete(selectedElement.id)}
                          >
                            Delete Text Element
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-state-icon">🔤</div>
                  <div style={{fontWeight:600, marginBottom:8}}>Text Tools</div>
                  <div className="small">
                    {textToolActive 
                      ? 'Click on a video clip in the timeline to add text'
                      : 'Activate text tool or select a text element to edit'
                    }
                  </div>
                  
                  {textElements.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Text Elements:</div>
                      {textElements.map(element => (
                        <div
                          key={element.id}
                          style={{
                            padding: 8,
                            border: '1px solid var(--line)',
                            borderRadius: 4,
                            marginBottom: 4,
                            cursor: 'pointer',
                            background: selectedTextElementId === element.id ? 'var(--accent-surface)' : 'var(--surface-1)'
                          }}
                          onClick={() => handleTextElementSelect(element.id)}
                        >
                          <div style={{ fontSize: 12, fontWeight: 600 }}>{element.textContent}</div>
                          <div style={{ fontSize: 10, color: 'var(--ink-muted)' }}>{element.textType}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {activePanel === 'audio' && (
          <div className="editor-panel editor-media">
            <div className="media-header">
              <h3 style={{margin:0, fontSize:16}}>Audio</h3>
            </div>
            <div className="media-content">
              <div className="empty-state">
                <div className="empty-state-icon">🔊</div>
                <div style={{fontWeight:600, marginBottom:8}}>Audio Tools</div>
                <div className="small">Add music, sound effects, and audio tracks</div>
              </div>
            </div>
          </div>
        )}

        {activePanel === 'effects' && (
          <div className="editor-panel editor-media">
            <div className="media-header">
              <h3 style={{margin:0, fontSize:16}}>Effects</h3>
            </div>
            <div className="media-content">
              <div className="empty-state">
                <div className="empty-state-icon">✨</div>
                <div style={{fontWeight:600, marginBottom:8}}>Effects Tools</div>
                <div className="small">Apply filters, transitions, and effects</div>
              </div>
            </div>
          </div>
        )}

        {/* Enterprise-Grade Overlay Panel */}
        {activePanel === 'overlays' && (
          <div className="editor-panel editor-media">
            <div className="media-header">
              <h3 style={{margin:0, fontSize:16}}>Overlays</h3>
            </div>
            <div className="media-content">
              <div className="overlay-tools">
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 14 }}>Add Overlay</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                    <button 
                      className="btn btn-secondary"
                      onClick={() => createOverlay('text')}
                      style={{ fontSize: 12, padding: '8px 12px' }}
                    >
                      📝 Text
                    </button>
                    <button 
                      className="btn btn-secondary"
                      onClick={() => createOverlay('image')}
                      style={{ fontSize: 12, padding: '8px 12px' }}
                    >
                      🖼️ Image
                    </button>
                    <button 
                      className="btn btn-secondary"
                      onClick={() => createOverlay('shape')}
                      style={{ fontSize: 12, padding: '8px 12px' }}
                    >
                      🔷 Shape
                    </button>
                    <button 
                      className="btn btn-secondary"
                      onClick={() => createOverlay('video')}
                      style={{ fontSize: 12, padding: '8px 12px' }}
                    >
                      🎥 Video
                    </button>
                    <button 
                      className="btn btn-secondary"
                      onClick={() => createOverlay('graphic')}
                      style={{ fontSize: 12, padding: '8px 12px' }}
                    >
                      🎨 Graphic
                    </button>
                                         <button 
                       className="btn btn-secondary"
                       onClick={() => createOverlay('graphic')}
                       style={{ fontSize: 12, padding: '8px 12px' }}
                     >
                       🎯 Effect
                     </button>
                  </div>
                </div>

                {overlays.length > 0 && (
                  <div>
                    <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 14 }}>Current Overlays</div>
                    <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                      {overlays.map(overlay => (
                        <div 
                          key={overlay.id}
                          style={{
                            padding: 8,
                            border: selectedOverlayId === overlay.id ? '2px solid var(--accent)' : '1px solid var(--line)',
                            borderRadius: 4,
                            marginBottom: 8,
                            cursor: 'pointer',
                            background: selectedOverlayId === overlay.id ? 'var(--surface-2)' : 'var(--surface-1)'
                          }}
                          onClick={() => setSelectedOverlayId(overlay.id)}
                        >
                          <div style={{ fontSize: 12, fontWeight: 500 }}>
                            {overlay.overlayType} overlay
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--ink-dull)', marginTop: 2 }}>
                            {(overlay.startTimeMs / 1000).toFixed(1)}s - {(overlay.endTimeMs / 1000).toFixed(1)}s
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {overlays.length === 0 && (
                  <div className="empty-state" style={{ marginTop: 20 }}>
                    <div className="empty-state-icon">🎨</div>
                    <div style={{fontWeight:600, marginBottom:8}}>No Overlays Yet</div>
                    <div className="small">Click the buttons above to add overlays to your timeline</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Preview Area (Remotion-based player for complex editing) */}
        <div className="editor-preview">
          <div style={{ position: 'relative', width: '100%', height: 'calc(100% - 60px)' }}>
            <RemotionPlayerWrapper
              ref={playerRef}
              src={playerSrc}
              currentAsset={currentAsset}
              currentTime={currentTime}
              isPlaying={isPlaying && !isScrubbing} // Pause during scrub
              duration={duration}
              clipStartTime={getCurrentClip()?.trackPosition || 0}
              clipDuration={getCurrentClip()?.duration}
              onTimeUpdate={handleVideoTimeUpdate}
              onDurationChange={setDuration}
              onEnded={handlePreviewEnded}
              onError={(error: Error) => {
                console.error('Video preview error:', error);
                // Fallback to black screen with error message
              }}
              onLoadingChange={(loading: boolean) => {
                
              }}
              overlays={overlays}
            />
          </div>

          {/* Production-Grade Video Transport Controls */}
          <div style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: 60,
            background: 'var(--surface-2)',
            borderTop: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            padding: '0 20px'
          }}>
            {/* Play/Pause Button */}
            <button
              onClick={async () => {
                const next = !isPlaying;
                console.log(`🎬 Play/Pause clicked: ${isPlaying} -> ${next}`);
                
                try {
                  // PRODUCTION FIX: Proper async player control sequence
                  if (next) {
                    // Start playing: Set state first, then trigger player
                    setIsPlaying(true);
                    await new Promise(resolve => setTimeout(resolve, 10)); // Allow state to update
                    console.log('🚀 Calling player.play()');
                    const result = await playerRef.current?.play?.();
                    console.log('✅ Player.play() result:', result);
                  } else {
                    // Stop playing: Pause player first, then update state
                    console.log('⏸️ Calling player.pause()');
                    await playerRef.current?.pause?.();
                    setIsPlaying(false);
                    console.log('✅ Player.pause() completed');
                  }
                } catch (error) {
                  console.error('❌ Player control error:', error);
                  // Reset state on error
                  setIsPlaying(false);
                }
              }}
              style={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                border: '2px solid var(--accent)',
                background: isPlaying ? 'var(--accent)' : 'transparent',
                color: isPlaying ? 'white' : 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                fontSize: 16,
                transition: 'all 0.2s ease'
              }}
                             title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
             >
               {isPlaying ? '⏸' : '▶'}
             </button>

            {/* Time Display */}
            <div style={{
              fontSize: 14,
              fontFamily: 'monospace',
              color: 'var(--ink)',
              minWidth: 120,
              textAlign: 'center'
            }}>
              {formatTime(currentTime)} / {formatTime(duration)}
            </div>

            {/* Skip Controls */}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => setCurrentTime(Math.max(0, currentTime - 10))}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 4,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink)',
                  cursor: 'pointer',
                  fontSize: 12,
                  transition: 'all 0.2s ease'
                }}
                                 title="Skip back 10s (←)"
               >
                 ⏪
               </button>
               <button
                 onClick={() => setCurrentTime(Math.min(duration, currentTime + 10))}
                 style={{
                   width: 32,
                   height: 32,
                   borderRadius: 4,
                   border: '1px solid var(--line)',
                   background: 'var(--surface-1)',
                   color: 'var(--ink)',
                   cursor: 'pointer',
                   fontSize: 12,
                   transition: 'all 0.2s ease'
                 }}
                 title="Skip forward 10s (→)"
              >
                ⏩
              </button>
            </div>

            {/* Playback Speed Control */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Speed:</span>
              <select
                value={1} // Default playback rate
                onChange={(e) => {
                  // Note: Playback rate control can be enhanced in future iterations
                  console.log('Playback rate:', e.target.value);
                }}
                style={{
                  background: 'var(--surface-1)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                  padding: '4px 8px',
                  borderRadius: 4,
                  fontSize: 12
                }}
              >
                <option value={0.25}>0.25x</option>
                <option value={0.5}>0.5x</option>
                <option value={1}>1x</option>
                <option value={1.25}>1.25x</option>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
              </select>
            </div>

            {/* Zoom and Snap Controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
              <button 
                onClick={handleZoomOut}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 4,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink)',
                  cursor: 'pointer',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease'
                }}
                title="Zoom Out"
              >
                🔍-
              </button>
              <span style={{ fontSize: 11, color: 'var(--ink-muted)', minWidth: 50, textAlign: 'center' }}>
                {Math.round(zoomLevel)}px/s
              </span>
              <button 
                onClick={handleZoomIn}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 4,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink)',
                  cursor: 'pointer',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease'
                }}
                title="Zoom In"
              >
                🔍+
              </button>
              <button 
                onClick={handleZoomFit}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 4,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink)',
                  cursor: 'pointer',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease'
                }}
                title="Fit to Timeline"
              >
                📏
              </button>
              <button 
                onClick={() => setSnapEnabled(!snapEnabled)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 4,
                  border: '1px solid var(--line)',
                  background: snapEnabled ? 'var(--accent)' : 'var(--surface-1)',
                  color: snapEnabled ? 'white' : 'var(--ink)',
                  cursor: 'pointer',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease'
                }}
                title="Toggle Magnetic Snapping"
              >
                🧲
              </button>
            </div>
          </div>
        </div>

        {/* Conditional Inspector Panel */}
        {selectedClip && (
          <div className="editor-panel editor-inspector">
            <div className="inspector-header">
              <h3 className="inspector-title">Properties</h3>
              <button className="btn btn-compact" onClick={() => setSelectedClip(null)} title="Close Inspector">✕</button>
            </div>
            <div className="inspector-content">
              <div className="inspector-section">
                <div className="inspector-section-title">Clip Settings</div>
                <div className="inspector-clip-id small">ID: {selectedClip}</div>
              </div>
              <hr className="inspector-divider" />
              <div className="inspector-section">
                <div className="inspector-section-title">Transform</div>
                <div className="inspector-control-group">
                  <label className="inspector-label">Scale
                    <div className="inspector-slider-row">
                      <input className="inspector-slider" type="range" min="0.1" max="3" step="0.1" defaultValue="1" />
                      <span className="inspector-slider-value">1.0</span>
                    </div>
                  </label>
                  <label className="inspector-label">Rotation
                    <div className="inspector-slider-row">
                      <input className="inspector-slider" type="range" min="-180" max="180" step="1" defaultValue="0" />
                      <span className="inspector-slider-value">0°</span>
                    </div>
                  </label>
                  <label className="inspector-label">Opacity
                    <div className="inspector-slider-row">
                      <input className="inspector-slider" type="range" min="0" max="1" step="0.01" defaultValue="1" />
                      <span className="inspector-slider-value">100%</span>
                    </div>
                  </label>
                </div>
              </div>
              <hr className="inspector-divider" />
              <div className="inspector-section">
                <div className="inspector-section-title">Color</div>
                <div className="inspector-control-group">
                  <label className="inspector-label">Brightness
                    <div className="inspector-slider-row">
                      <input className="inspector-slider" type="range" min="-100" max="100" step="1" defaultValue="0" />
                      <span className="inspector-slider-value">0</span>
                    </div>
                  </label>
                  <label className="inspector-label">Contrast
                    <div className="inspector-slider-row">
                      <input className="inspector-slider" type="range" min="-100" max="100" step="1" defaultValue="0" />
                      <span className="inspector-slider-value">0</span>
                    </div>
                  </label>
                  <label className="inspector-label">Saturation
                    <div className="inspector-slider-row">
                      <input className="inspector-slider" type="range" min="-100" max="100" step="1" defaultValue="0" />
                      <span className="inspector-slider-value">0</span>
                    </div>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Enhanced CapCut-Style Timeline */}
        <div className="editor-timeline" style={{ position: 'relative' }}>
          <AdvancedTimeline
            tracks={(timeline?.tracks || []).map((t: any, idx: number) => ({
              id: t.id,
              type: t.type,
              name: t.name || `Track ${idx + 1}`,
              clips: t.clips.map((c: any) => ({
                id: c.id,
                mediaAssetId: c.mediaAssetId,
                startTime: c.startTime || 0,
                endTime: c.endTime || c.duration,
                duration: c.duration,
                trackPosition: c.trackPosition || 0,
                ui: {
                  selected: selectedClipIds.includes(c.id)
                }
              })),
              height: t.height || 80,
              isMuted: t.isMuted || false,
              isLocked: t.isLocked || false,
              isSolo: t.isSolo || false,
              isVisible: t.isVisible !== false,
              volume: t.volume || 1.0,
              layer: t.layer || 1,
              color: t.color || 'var(--accent)'
            }))}
            currentTime={currentTime}
            duration={timeline?.duration || duration || 60}
            zoomLevel={zoomLevel}
            snapEnabled={snapEnabled}
            snapThreshold={0.1}
            selectedClipIds={selectedClipIds}
            onTimeChange={setCurrentTime}
            onTracksChange={(updatedTracks) => {
              const updatedTimeline = { ...timeline, tracks: updatedTracks };
              setTimeline(updatedTimeline);
            }}
            onClipSelect={handleClipSelected}
            onClipResize={handleClipResize}
            onClipSplit={handleClipSplit}
            onDrop={(e)=>{ handleTimelineDrop(e); setDraggingAsset(null); }}
            onKeyDown={handleKeyDown}
            onScrubStart={handleScrubStart}
            onScrubbing={handleScrubbing}
            onScrubEnd={handleScrubEnd}
            enablePerformanceMonitoring={true}
            // Phase 3: Text overlay props
            textElements={textElements}
            selectedTextElementId={selectedTextElementId}
            onTextElementSelect={handleTextElementSelect}
            onTextElementUpdate={handleTextElementUpdate}
            onTextElementDelete={handleTextElementDelete}
            onTextElementCreate={handleTextElementCreate}
            textToolActive={textToolActive}
            onZoomChange={(zl) => setZoomLevel(Math.max(10, Math.min(1000, Math.round(zl))))}
            // Enterprise-grade overlay system
            overlays={overlays}
            selectedOverlayId={selectedOverlayId}
            onOverlaySelect={(overlayId) => setSelectedOverlayId(overlayId)}
            draggingAsset={draggingAsset}
          />
        </div>
      </div>
    </div>
  );
}
