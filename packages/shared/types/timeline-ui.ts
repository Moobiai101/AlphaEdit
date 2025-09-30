/**
 * Timeline UI types for AlphaEdit
 * Extends storage types with UI-specific properties for the timeline component
 */

import { 
  TimelineData, 
  TimelineTrack, 
  TimelineClip, 
  ClipEffect, 
  ClipTransition, 
  Keyframe 
} from './storage';

export interface TimelineUIState {
  timeline: TimelineUIData;
  viewportRange: { start: number; end: number }; // visible time range in seconds
  zoomLevel: number; // pixels per second
  pixelsPerSecond: number; // calculated from zoom
  scrollPosition: number; // horizontal scroll in pixels
  selection: TimelineSelection;
  dragState: TimelineDragState | null;
  playback: TimelinePlaybackState;
  snapToGrid: boolean;
  snapThreshold: number; // in seconds
  // Phase 3: Text & Effects State
  textElements: TextElementUIState[];
  activeTextTool: boolean;
  textEditingId: string | null;
  effectPresets: EffectPresetUIState[];
  transitionPresets: TransitionPresetUIState[];
  // New Overlay State
  overlays: OverlayUIState[];
  selectedOverlayId: string | null;
  activeOverlayTool: 'text' | 'image' | 'video' | 'shape' | 'graphic' | null;
  overlayEditingId: string | null;
  overlayClipboard: OverlayUIState | null; // For copy/paste
}

export interface TimelineSelection {
  type: 'none' | 'clip' | 'track' | 'range' | 'keyframe';
  clipIds: string[];
  trackIds: string[];
  keyframeIds: string[];
  rangeStart?: number; // for range selection
  rangeEnd?: number;
}

export interface TimelineDragState {
  type: 'clip' | 'playhead' | 'selection' | 'resize-start' | 'resize-end';
  targetId: string;
  startPosition: { x: number; y: number };
  startTime: number;
  originalClip?: TimelineClip;
  ghostElement?: HTMLElement;
  snapGuides: SnapGuide[];
}

export interface SnapGuide {
  time: number;
  type: 'clip-start' | 'clip-end' | 'track-boundary' | 'grid' | 'keyframe';
  trackId?: string;
  clipId?: string;
}

export interface TimelinePlaybackState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  loop: boolean;
  previewFrame?: any; // VideoFrame from video processing
}

export interface TimelineTheme {
  trackHeight: number;
  trackHeaderWidth: number;
  timelineHeaderHeight: number;
  clipBorderRadius: number;
  colors: {
    background: string;
    trackBackground: string;
    trackBorder: string;
    clipVideo: string;
    clipAudio: string;
    clipText: string;
    clipOverlay: string;
    playhead: string;
    selection: string;
    snapGuide: string;
    waveform: string;
    keyframe: string;
  };
  shadows: {
    clip: string;
    clipHover: string;
    clipSelected: string;
  };
}

// Phase 3: Text Element Types
export interface TextElementUIState {
  id: string;
  clipId: string;
  projectId: string;
  textContent: string;
  textType: 'text' | 'title' | 'subtitle' | 'caption' | 'watermark';
  
  // Typography
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  fontStyle: string;
  textDecoration: string;
  
  // Layout
  textAlign: 'left' | 'center' | 'right' | 'justify';
  verticalAlign: 'top' | 'middle' | 'bottom';
  lineHeight: number;
  letterSpacing: number;
  wordSpacing: number;
  
  // Colors & Styling
  textColor: string;
  textOpacity: number;
  
  // Background
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundPadding: number;
  backgroundRadius: number;
  
  // Border/Outline
  borderEnabled: boolean;
  borderColor: string;
  borderWidth: number;
  borderOpacity: number;
  
  // Shadow/Glow
  shadowEnabled: boolean;
  shadowColor: string;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
  shadowOpacity: number;
  
  // Text Box Properties
  textBoxWidth?: number;
  textBoxHeight?: number;
  autoSize: boolean;
  wordWrap: boolean;
  
  // Padding
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  
  // Animation
  animationType?: string;
  animationDuration?: number;
  animationDelay: number;
  animationParams: Record<string, any>;
  
  // Advanced Typography
  characterSpacing: number;
  baselineShift: number;
  textTransform: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  
  // UI State
  uiState: {
    isSelected: boolean;
    isEditing: boolean;
    isHovered: boolean;
    isDragging: boolean;
    position: { x: number; y: number };
    previewText?: string;
  };
  
  // Database sync
  syncStatus: 'synced' | 'pending' | 'error';
  createdAt: Date;
  updatedAt: Date;
}

// Effect & Transition Types for Phase 3.2
export interface EffectPresetUIState {
  id: string;
  name: string;
  description: string;
  effectType: string;
  category: string;
  parameters: Record<string, any>;
  thumbnailUrl?: string;
  isPremium: boolean;
  usageCount: number;
  
  // UI State
  uiState: {
    isSelected: boolean;
    isApplied: boolean;
    previewMode: boolean;
  };
}

export interface TransitionPresetUIState {
  id: string;
  name: string;
  description: string;
  transitionType: string;
  category: string;
  defaultDuration: number;
  parameters: Record<string, any>;
  thumbnailUrl?: string;
  isPremium: boolean;
  
  // UI State
  uiState: {
    isSelected: boolean;
    previewMode: boolean;
  };
}

// Enhanced Layer Management for Phase 3.3
export interface LayerBlendMode {
  mode: 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light' | 'color-dodge' | 'color-burn' | 'darken' | 'lighten' | 'difference' | 'exclusion';
  opacity: number; // 0-1
}

export interface TimelineUIClip extends TimelineClip {
  // UI-specific properties
  uiState: {
    x: number; // calculated position in pixels
    width: number; // calculated width in pixels
    trackIndex: number; // visual track index
    isSelected: boolean;
    isHovered: boolean;
    isDragging: boolean;
    thumbnail?: string; // base64 thumbnail for video clips
    waveformData?: Float32Array; // for audio visualization
    // Phase 3: Enhanced properties
    blendMode?: LayerBlendMode;
    textElements?: TextElementUIState[];
    appliedEffects?: EffectPresetUIState[];
    transitions?: {
      in?: TransitionPresetUIState;
      out?: TransitionPresetUIState;
    };
  };
}

export interface TimelineUITrack extends TimelineTrack {
  // UI-specific properties
  uiState: {
    y: number; // calculated position in pixels
    isExpanded: boolean;
    isMuted: boolean;
    isSolo: boolean;
    volume: number; // 0-1
    isSelected: boolean;
  };
  clips: TimelineUIClip[];
}

export interface TimelineUIData extends Omit<TimelineData, 'tracks'> {
  tracks: TimelineUITrack[];
}

// Timeline component props and events
export interface TimelineComponentProps {
  timeline: TimelineUIData;
  theme?: Partial<TimelineTheme>;
  width: number;
  height: number;
  onTimelineChange: (timeline: TimelineUIData) => void;
  onPlayheadChange: (time: number) => void;
  onSelectionChange: (selection: TimelineSelection) => void;
  onClipDoubleClick?: (clip: TimelineUIClip) => void;
  onTrackAdd?: (type: TimelineTrack['type']) => void;
  onTrackDelete?: (trackId: string) => void;
  onClipAdd?: (mediaAssetId: string, trackId: string, position: number) => void;
  onClipDelete?: (clipId: string) => void;
  onClipSplit?: (clipId: string, time: number) => void;
  onEffectAdd?: (clipId: string, effect: ClipEffect) => void;
  onTransitionAdd?: (clipId: string, transition: ClipTransition) => void;
  onKeyframeAdd?: (clipId: string, keyframe: Keyframe) => void;
  // Real-time preview integration
  onPreviewFrame?: (time: number) => Promise<any>; // Returns VideoFrame
  // Performance settings
  virtualization?: boolean;
  renderAhead?: number; // render frames ahead for smooth scrolling
  // Phase 3: Text Overlay Props (keeping for backward compatibility)
  textElements?: TextElementUIState[];
  selectedTextElementId?: string | null;
  onTextElementSelect?: (textElementId: string | null) => void;
  onTextElementUpdate?: (textElementId: string, changes: Partial<TextElementUIState>) => void;
  onTextElementDelete?: (textElementId: string) => void;
  onTextElementCreate?: (clipId: string, position: { x: number; y: number }) => void;
  textToolActive?: boolean;
  // New Overlay Props
  overlays?: OverlayUIState[];
  selectedOverlayId?: string | null;
  onOverlaySelect?: (overlayId: string | null) => void;
  onOverlayUpdate?: (overlayId: string, changes: Partial<OverlayUIState>) => void;
  onOverlayDelete?: (overlayId: string) => void;
  onOverlayCreate?: (clipId: string, overlayType: OverlayUIState['overlayType'], position: { x: number; y: number }) => void;
  onOverlayDuplicate?: (overlayId: string) => void;
  activeOverlayTool?: OverlayUIState['overlayType'] | null;
}

export interface TimelineKeyboardShortcuts {
  play: string; // 'Space'
  split: string; // 'S'
  delete: string; // 'Delete'
  undo: string; // 'Ctrl+Z'
  redo: string; // 'Ctrl+Y'
  copy: string; // 'Ctrl+C'
  paste: string; // 'Ctrl+V'
  selectAll: string; // 'Ctrl+A'
  zoomIn: string; // 'Ctrl+='
  zoomOut: string; // 'Ctrl+-'
  fitToWindow: string; // 'Ctrl+0'
}

// Action types for timeline state management
export type TimelineAction = 
  | { type: 'SET_TIMELINE'; payload: TimelineUIData }
  | { type: 'SET_PLAYHEAD'; payload: number }
  | { type: 'SET_ZOOM'; payload: number }
  | { type: 'SET_SCROLL'; payload: number }
  | { type: 'SET_SELECTION'; payload: TimelineSelection }
  | { type: 'START_DRAG'; payload: TimelineDragState }
  | { type: 'UPDATE_DRAG'; payload: Partial<TimelineDragState> }
  | { type: 'END_DRAG'; payload?: any }
  | { type: 'ADD_CLIP'; payload: { clip: TimelineClip; trackId: string } }
  | { type: 'UPDATE_CLIP'; payload: { clipId: string; changes: Partial<TimelineClip> } }
  | { type: 'DELETE_CLIP'; payload: string }
  | { type: 'SPLIT_CLIP'; payload: { clipId: string; time: number } }
  | { type: 'ADD_TRACK'; payload: { track: TimelineTrack; index?: number } }
  | { type: 'DELETE_TRACK'; payload: string }
  | { type: 'REORDER_TRACKS'; payload: { fromIndex: number; toIndex: number } }
  | { type: 'ADD_EFFECT'; payload: { clipId: string; effect: ClipEffect } }
  | { type: 'REMOVE_EFFECT'; payload: { clipId: string; effectId: string } }
  | { type: 'ADD_KEYFRAME'; payload: { clipId: string; keyframe: Keyframe } }
  | { type: 'UPDATE_KEYFRAME'; payload: { clipId: string; keyframeId: string; changes: Partial<Keyframe> } }
  | { type: 'DELETE_KEYFRAME'; payload: { clipId: string; keyframeId: string } }
  // Phase 3: Text Element Actions (keeping existing for backward compatibility)
  | { type: 'ADD_TEXT_ELEMENT'; payload: { clipId: string; textElement: TextElementUIState } }
  | { type: 'UPDATE_TEXT_ELEMENT'; payload: { textElementId: string; changes: Partial<TextElementUIState> } }
  | { type: 'DELETE_TEXT_ELEMENT'; payload: string }
  | { type: 'START_TEXT_EDITING'; payload: string }
  | { type: 'END_TEXT_EDITING' }
  | { type: 'SET_TEXT_TOOL'; payload: boolean }
  // New Overlay Actions
  | { type: 'ADD_OVERLAY'; payload: { clipId: string; overlay: OverlayUIState } }
  | { type: 'UPDATE_OVERLAY'; payload: { overlayId: string; changes: Partial<OverlayUIState> } }
  | { type: 'DELETE_OVERLAY'; payload: string }
  | { type: 'SELECT_OVERLAY'; payload: string | null }
  | { type: 'START_OVERLAY_EDITING'; payload: string }
  | { type: 'END_OVERLAY_EDITING' }
  | { type: 'DUPLICATE_OVERLAY'; payload: string }
  | { type: 'REORDER_OVERLAYS'; payload: { overlayId: string; newZIndex: number } }
  // Phase 3: Effect Actions
  | { type: 'APPLY_EFFECT_PRESET'; payload: { clipId: string; effectPreset: EffectPresetUIState } }
  | { type: 'REMOVE_EFFECT_PRESET'; payload: { clipId: string; effectId: string } }
  | { type: 'UPDATE_EFFECT_PARAMETERS'; payload: { clipId: string; effectId: string; parameters: Record<string, any> } }
  // Phase 3: Transition Actions
  | { type: 'ADD_TRANSITION'; payload: { fromClipId: string; toClipId: string; transition: TransitionPresetUIState } }
  | { type: 'REMOVE_TRANSITION'; payload: { transitionId: string } }
  | { type: 'UPDATE_TRANSITION'; payload: { transitionId: string; changes: Partial<TransitionPresetUIState> } }
  // Phase 3: Layer Management Actions
  | { type: 'SET_BLEND_MODE'; payload: { clipId: string; blendMode: LayerBlendMode } }
  | { type: 'SET_LAYER_OPACITY'; payload: { clipId: string; opacity: number } }
  | { type: 'REORDER_LAYERS'; payload: { clipId: string; newLayer: number } }
  | { type: 'UNDO' }
  | { type: 'REDO' };

// Timeline context for React components
export interface TimelineContextValue {
  state: TimelineUIState;
  dispatch: (action: TimelineAction) => void;
  
  // Utility functions
  timeToPixels: (time: number) => number;
  pixelsToTime: (pixels: number) => number;
  getClipAtPosition: (x: number, y: number) => TimelineUIClip | null;
  getTrackAtY: (y: number) => TimelineUITrack | null;
  snapToNearestGuide: (time: number) => number;
  
  // Performance optimization
  getVisibleClips: () => TimelineUIClip[];
  getVisibleTracks: () => TimelineUITrack[];
}

// For undo/redo functionality
export interface TimelineHistoryState {
  past: TimelineUIState[];
  present: TimelineUIState;
  future: TimelineUIState[];
  maxHistorySize: number;
}

// Enhanced overlay types for enterprise-grade overlay system
export interface BaseOverlayUIState {
  id: string;
  clipId: string;
  projectId: string;
  overlayType: 'text' | 'image' | 'video' | 'shape' | 'graphic' | 'effect' | 'sticker' | 'watermark' | 'lower_third' | 'callout';
  
  // Timeline positioning
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  trackId: string;
  
  // Transform properties
  positionX: number;
  positionY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  anchorX: number;
  anchorY: number;
  
  // Visual properties
  opacity: number;
  blendMode: LayerBlendMode['mode'];
  
  // Layer management
  zIndex: number;
  isVisible: boolean;
  isLocked: boolean;
  
  // Animation support
  animations?: OverlayAnimation[];
  
  // UI state
  uiState: {
    isSelected: boolean;
    isEditing: boolean;
    isHovered: boolean;
    isDragging: boolean;
    isResizing: boolean;
  };
  
  // Database sync
  syncStatus: 'synced' | 'pending' | 'error';
  createdAt: Date;
  updatedAt: Date;
}

// Text overlay extends the existing TextElementUIState but as an overlay
export interface TextOverlayUIState extends BaseOverlayUIState {
  overlayType: 'text';
  textContent: string;
  
  // Typography (reusing from TextElementUIState)
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  fontStyle: string;
  textDecoration: string;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  verticalAlign: 'top' | 'middle' | 'bottom';
  lineHeight: number;
  letterSpacing: number;
  wordSpacing: number;
  
  // Colors & styling
  textColor: string;
  textOpacity: number;
  
  // Background
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundPadding: number;
  backgroundRadius: number;
  
  // Border/outline
  borderEnabled: boolean;
  borderColor: string;
  borderWidth: number;
  borderOpacity: number;
  
  // Shadow/glow
  shadowEnabled: boolean;
  shadowColor: string;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
  shadowOpacity: number;
  
  // Text box properties
  textBoxWidth?: number;
  textBoxHeight?: number;
  autoSize: boolean;
  wordWrap: boolean;
  
  // Advanced typography
  characterSpacing: number;
  baselineShift: number;
  textTransform: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
}

// Image overlay for static images, logos, etc.
export interface ImageOverlayUIState extends BaseOverlayUIState {
  overlayType: 'image';
  mediaAssetId: string;
  
  // Image properties
  imageUrl: string;
  originalWidth: number;
  originalHeight: number;
  
  // Cropping
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
  
  // Filters
  filters?: {
    brightness: number;
    contrast: number;
    saturation: number;
    hue: number;
    blur: number;
    sepia: number;
    grayscale: number;
  };
}

// Video overlay for picture-in-picture effects
export interface VideoOverlayUIState extends BaseOverlayUIState {
  overlayType: 'video';
  mediaAssetId: string;
  
  // Video properties
  videoUrl: string;
  originalWidth: number;
  originalHeight: number;
  originalDuration: number;
  
  // Playback control
  playbackRate: number;
  volume: number;
  isMuted: boolean;
  loop: boolean;
  
  // Video trimming
  sourceStartMs: number;
  sourceEndMs: number;
  
  // Cropping
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
}

// Shape overlay for geometric shapes
export interface ShapeOverlayUIState extends BaseOverlayUIState {
  overlayType: 'shape';
  shapeType: 'rectangle' | 'circle' | 'triangle' | 'polygon' | 'arrow' | 'star' | 'heart';
  
  // Shape properties
  width: number;
  height: number;
  fillColor: string;
  fillOpacity: number;
  strokeColor: string;
  strokeWidth: number;
  strokeOpacity: number;
  cornerRadius?: number; // For rectangles
  
  // Advanced shape properties
  gradient?: {
    type: 'linear' | 'radial';
    stops: Array<{ offset: number; color: string; opacity: number }>;
    angle?: number; // For linear gradients
  };
}

// Graphic overlay for custom graphics and illustrations
export interface GraphicOverlayUIState extends BaseOverlayUIState {
  overlayType: 'graphic';
  graphicType: 'icon' | 'illustration' | 'chart' | 'diagram' | 'custom';
  
  // Graphic data
  svgData?: string;
  mediaAssetId?: string;
  graphicUrl?: string;
  
  // Styling
  primaryColor: string;
  secondaryColor: string;
  strokeWidth: number;
}

// Animation keyframe system for overlays
export interface OverlayAnimation {
  id: string;
  property: keyof BaseOverlayUIState | 'custom';
  keyframes: Array<{
    timeMs: number;
    value: any;
    easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'cubic-bezier';
    easingParams?: number[];
  }>;
  duration: number;
  delay: number;
  iterations: number;
  direction: 'normal' | 'reverse' | 'alternate' | 'alternate-reverse';
}

// Union type for all overlay types
export type OverlayUIState = 
  | TextOverlayUIState 
  | ImageOverlayUIState 
  | VideoOverlayUIState 
  | ShapeOverlayUIState 
  | GraphicOverlayUIState;
