/**
 * Timeline library exports
 */

export { default as AdvancedTimeline } from './AdvancedTimeline';
export { RemotionTimelineClipThumbnails, useRemotionTimelineThumbnails } from './remotion-timeline-thumbnails';

// Re-export types for convenience
export type {
  TimelineUIState,
  TimelineUIData,
  TimelineAction,
  TimelineSelection,
  TimelineDragState,
  TimelineUIClip,
  TimelineUITrack,
  TimelineTheme,
  TimelineComponentProps,
  TimelineKeyboardShortcuts,
  TimelineContextValue,
  TimelineHistoryState,
  SnapGuide
} from '@alphaedit/shared/types/timeline-ui';
