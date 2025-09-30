'use client';

import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import WaveSurfer from 'wavesurfer.js';
import type { ProjectCache, MediaAsset } from '@alphaedit/shared/types/storage';
import type { TextElementUIState, OverlayUIState } from '@alphaedit/shared/types/timeline-ui';
import { webStorageManager } from '@/lib/storage/web-storage-manager';
import { useWorkerTimelineThumbnails } from '../thumbnail/use-worker-thumbnails';

/**
 * Worker-based Timeline Clip Thumbnails (Production-Grade)
 * Replaces the old main-thread thumbnail generation system
 */
const WorkerTimelineClipThumbnails: React.FC<{
	mediaAsset: MediaAsset;
	clipDuration: number;
	startTime: number;
	endTime: number;
	clipWidthPx: number;
	style?: React.CSSProperties;
}> = ({ mediaAsset, clipDuration, startTime, endTime, clipWidthPx, style }) => {
	const { thumbnails, loading, elementRef } = useWorkerTimelineThumbnails({
		mediaAsset,
		clipDuration,
		startTime,
		endTime,
		clipWidthPx,
		priority: 'high', // High priority for visible clips
		progressive: true, // Enable progressive loading
		onError: (error) => {
			console.warn('Worker thumbnail generation failed:', error);
		}
	});

	return (
		<div 
			ref={elementRef}
			style={{
				...style,
				display: 'flex',
				alignItems: 'center',
				background: '#1a1a1a',
				borderRadius: '4px',
				overflow: 'hidden'
			}}
		>
			{loading ? (
				<div style={{
					width: '100%',
					height: '100%',
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
					color: '#666',
					fontSize: '11px'
				}}>
					Generating...
				</div>
			) : thumbnails.length > 0 ? (
				thumbnails.map((thumbnail, index) => (
					<img
						key={`${thumbnail.timestamp}-${index}`}
						src={thumbnail.url}
						alt={`Thumbnail at ${thumbnail.timestamp}s`}
						style={{
							height: '100%',
							width: `${thumbnail.width}px`,
							objectFit: 'cover',
							flexShrink: 0
						}}
						onError={(e) => {
							console.warn('Thumbnail image failed to load:', e);
						}}
					/>
				))
			) : (
				<div style={{
					width: '100%',
					height: '100%',
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
					color: '#666',
					fontSize: '20px'
				}}>
					📹
				</div>
			)}
		</div>
	);
};

/**
 * Wrapper component to handle async media asset loading for timeline clips
 */
const TimelineClipThumbnailWrapper: React.FC<{
	clipId: string;
	mediaAssetId: string;
	clipDuration: number;
	startTime: number;
	endTime: number;
	clipWidthPx: number;
}> = ({ clipId, mediaAssetId, clipDuration, startTime, endTime, clipWidthPx }) => {
	const [mediaAsset, setMediaAsset] = useState<MediaAsset | null>(null);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;
		
		const loadAsset = async () => {
			try {
				const asset = await webStorageManager.getMediaAsset(mediaAssetId);
				if (!cancelled) {
					setMediaAsset(asset);
					setLoading(false);
				}
			} catch (error) {
				console.warn(`Failed to load media asset ${mediaAssetId}:`, error);
				if (!cancelled) {
					setLoading(false);
				}
			}
		};

		loadAsset();
		
		return () => {
			cancelled = true;
		};
	}, [mediaAssetId]);

	if (loading || !mediaAsset) {
		return (
			<div style={{ 
				width: '100%', 
				height: '100%', 
				display: 'flex', 
				alignItems: 'center', 
				justifyContent: 'center',
				color: '#fff',
				fontSize: '12px',
				background: 'rgba(255,255,255,0.1)',
				borderRadius: '4px'
			}}>
				{loading ? 'Loading...' : '📹'}
			</div>
		);
	}

	return (
		<WorkerTimelineClipThumbnails
			mediaAsset={mediaAsset}
			clipDuration={clipDuration}
			startTime={startTime}
			endTime={endTime}
			clipWidthPx={clipWidthPx}
			style={{ width: '100%', height: '100%' }}
		/>
	);
};

export interface TimelineClip {
	id: string;
	mediaAssetId: string;
	startTime: number;
	endTime: number;
	duration: number;
	trackPosition: number;
	ui?: { 
		selected?: boolean;
		isHovered?: boolean;
		isDragging?: boolean;
		isResizing?: 'start' | 'end' | false;
	};
	// Enhanced clip properties for CapCut-style functionality
	layer?: number; // Z-index for overlays
	opacity?: number; // 0-1 for blending
	transform?: {
		scale?: number;
		rotation?: number;
		x?: number;
		y?: number;
	};
}

export interface TimelineTrack {
	id: string;
	type: 'video' | 'audio' | 'text' | 'effect' | 'overlay';
	name: string;
	clips: TimelineClip[];
	height: number;
	isMuted?: boolean;
	isLocked?: boolean;
	// Enhanced track properties for professional timeline
	isSolo?: boolean;
	isVisible?: boolean;
	volume?: number; // 0-1
	layer?: number; // Track layer order
	color?: string; // Track color coding
}

// Enhanced snap guide for magnetic snapping
export interface SnapGuide {
	time: number;
	type: 'clip-start' | 'clip-end' | 'track-boundary' | 'grid' | 'keyframe' | 'playhead';
	trackId?: string;
	clipId?: string;
	position: number; // Pixel position for rendering
}

export interface AdvancedTimelineProps {
	tracks: TimelineTrack[];
	currentTime: number;
	duration: number;
	// Enhanced props for CapCut-style functionality
	zoomLevel?: number; // Pixels per second (default 80)
	snapEnabled?: boolean;
	snapThreshold?: number; // In seconds
	selectedClipIds?: string[];
	onTimeChange?: (time: number) => void;
	onTracksChange?: (tracks: TimelineTrack[]) => void;
	onClipSelect?: (clipId: string | null, multiSelect?: boolean) => void;
	onClipResize?: (clipId: string, newStartTime: number, newDuration: number) => void;
	onClipSplit?: (clipId: string, splitTime: number) => void;
	onDrop?: (e: React.DragEvent) => void;
	onDragOver?: (e: React.DragEvent) => void;
	onDragLeave?: (e: React.DragEvent) => void;
	// Keyboard shortcuts
	onKeyDown?: (e: React.KeyboardEvent) => void;
	// Production-grade scrubbing callbacks
	onScrubStart?: (time: number) => void;
	onScrubbing?: (time: number) => void;
	onScrubEnd?: (time: number) => void;
	// Enterprise-grade overlay system
	overlays?: OverlayUIState[];
	selectedOverlayId?: string | null;
	onOverlaySelect?: (overlayId: string | null) => void;
	// Performance monitoring
	enablePerformanceMonitoring?: boolean;
	// Phase 3: Text Overlay Props
	textElements?: TextElementUIState[];
	selectedTextElementId?: string | null;
	onTextElementSelect?: (textElementId: string | null) => void;
	onTextElementUpdate?: (textElementId: string, changes: Partial<TextElementUIState>) => void;
	onTextElementDelete?: (textElementId: string) => void;
	onTextElementCreate?: (clipId: string, position: { x: number; y: number }) => void;
	textToolActive?: boolean;
	// New: Zoom control callback to enable Alt+Wheel zoom from inside the timeline
	onZoomChange?: (newZoomLevel: number) => void;
	// Drag context from parent: what asset is currently being dragged (for ghost indicators)
	draggingAsset?: { type: 'video' | 'audio' | 'image'; duration: number } | null;
}

/**
 * CapCut-Style Advanced Timeline
 * Extended from basic timeline with professional features:
 * - Multi-layer track system with z-ordering
 * - Magnetic snapping with visual guides  
 * - Professional clip manipulation (resize, split, multi-select)
 * - Precision controls and keyboard shortcuts
 * - Performance optimization for large projects
 */
const AdvancedTimeline: React.FC<AdvancedTimelineProps> = ({
	tracks,
	currentTime,
	duration,
	zoomLevel = 80, // Constrained zoom level (pixels per second, min: 10, max: 400)
	snapEnabled = true,
	snapThreshold = 0.1,
	selectedClipIds = [],
	onTimeChange,
	onTracksChange,
	onClipSelect,
	onClipResize,
	onClipSplit,
	onDrop,
	onDragOver,
	onDragLeave,
	onKeyDown,
	onScrubStart,
	onScrubbing,
	onScrubEnd,
	enablePerformanceMonitoring = false,
	// Phase 3: Text Overlay Props
	textElements = [],
	selectedTextElementId = null,
	onTextElementSelect,
	onTextElementUpdate,
	onTextElementDelete,
	onTextElementCreate,
	textToolActive = false,
	onZoomChange,
	// Enterprise-grade overlay system
	overlays = [],
	selectedOverlayId = null,
	onOverlaySelect,
	// Drag context
	draggingAsset,
}) => {
	// Industry-standard zoom constraints based on research
	const ZOOM_CONSTRAINTS = {
		MIN: 10,   // Minimum zoom for overview (industry standard: 5-15px/sec)
		MAX: 400,  // Maximum zoom for frame-level editing (industry standard: 300-500px/sec)
		SINGLE_FRAME_THRESHOLD: 300, // When to switch to single-frame precision
		DEFAULT: 80 // Sweet spot for most editing tasks
	} as const;
	
	// Apply intelligent zoom constraints
	const constrainedZoomLevel = Math.max(ZOOM_CONSTRAINTS.MIN, Math.min(ZOOM_CONSTRAINTS.MAX, zoomLevel));
	
	const containerRef = useRef<HTMLDivElement>(null);
	const waveRefMap = useRef<Map<string, WaveSurfer>>(new Map());
	const [dragState, setDragState] = useState<{
		type: 'clip' | 'playhead' | 'resize-start' | 'resize-end' | null;
		clipId?: string;
		startX?: number;
		startTime?: number;
		originalClip?: TimelineClip;
	}>({ type: null });
	const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
	const [hoveredClip, setHoveredClip] = useState<string | null>(null);
	
	// CapCut-style drag ghost indicators (moved from editor page)
	const [dragGhost, setDragGhost] = useState<{
		visible: boolean;
		x: number;
		y: number;
		width: number;
		height: number;
		trackType: 'video' | 'audio' | 'overlay';
		assetType: 'video' | 'audio' | 'image';
		duration: number;
	} | null>(null);

	const [dropZoneHighlight, setDropZoneHighlight] = useState<{
		visible: boolean;
		trackType: 'video' | 'audio' | 'overlay';
		y: number;
		height: number;
	} | null>(null);
	
	// Production-grade scrubbing state
	const [isScrubbing, setIsScrubbing] = useState(false);
	const [scrubPreviewTime, setScrubPreviewTime] = useState<number | null>(null);
	const scrubDebounceRef = useRef<NodeJS.Timeout | null>(null);
	const lastScrubTimeRef = useRef<number>(0);
	const scrubPerformanceRef = useRef({ frameCount: 0, startTime: 0 });
	// New: Panning (sliding) state using middle mouse button
	const panStateRef = useRef<{ active: boolean; startX: number; startTime: number } | null>(null);

	// Measure viewport for fixed playhead implementation
	const headerWidth = 0; // Remove header width - CapCut style has no track labels
	const [viewportWidth, setViewportWidth] = useState<number>(0);
	useEffect(() => {
		const el = containerRef.current;
		if (!el) return;
		const update = () => setViewportWidth(el.clientWidth);
		update();
		const ro = new ResizeObserver(() => update());
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	const contentWidth = Math.max(0, viewportWidth - headerWidth);
	const playheadAnchorRatio = 0.22; // CapCut-style playhead positioning (left-biased for more timeline lookahead)
	const playheadFixedPx = headerWidth + Math.floor(contentWidth * playheadAnchorRatio);

	// Performance: Memoize time conversion functions
	const timeToPx = useCallback((time: number) => Math.floor(time * constrainedZoomLevel), [constrainedZoomLevel]);
	const pxToTime = useCallback((px: number) => px / constrainedZoomLevel, [constrainedZoomLevel]);
	
	// Compute translation so content moves under a fixed playhead
	const translateX = useMemo(() => playheadFixedPx - headerWidth - timeToPx(currentTime), [playheadFixedPx, headerWidth, currentTime, timeToPx]);
	const movingStyle: React.CSSProperties = useMemo(() => ({ transform: `translateX(${Math.round(translateX)}px)`, willChange: 'transform' }), [translateX]);

	// Enhanced overlay drag state
	const [overlayDragState, setOverlayDragState] = useState<{
		type: 'overlay' | 'overlay-resize-start' | 'overlay-resize-end' | null;
		overlayId?: string;
		startX?: number;
		startTime?: number;
		originalOverlay?: any;
	}>({ type: null });



	// Professional timecode formatting (HH:MM:SS.FF)
	const formatTimecode = useCallback((seconds: number): string => {
		const hours = Math.floor(seconds / 3600);
		const minutes = Math.floor((seconds % 3600) / 60);
		const secs = Math.floor(seconds % 60);
		const frames = Math.floor((seconds % 1) * 30); // Assuming 30fps
		
		if (hours > 0) {
			return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${frames.toString().padStart(2, '0')}`;
		} else {
			return `${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${frames.toString().padStart(2, '0')}`;
		}
	}, []);

	// Timeline-friendly time formatting (MM:SS for < 1 hour, HH:MM:SS for >= 1 hour)
	const formatTimelineTime = useCallback((seconds: number): string => {
		const hours = Math.floor(seconds / 3600);
		const minutes = Math.floor((seconds % 3600) / 60);
		const secs = Math.floor(seconds % 60);
		
		if (hours > 0) {
			return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
		} else {
			return `${minutes}:${secs.toString().padStart(2, '0')}`;
		}
	}, []);

	// Enhanced snap detection system
	const calculateSnapGuides = useCallback(() => {
		if (!snapEnabled) return [];
		
		const guides: SnapGuide[] = [];
		
		// Add playhead snap guide
		guides.push({
			time: currentTime,
			type: 'playhead',
			position: timeToPx(currentTime)
		});
		
		// Add clip start/end snap guides
		tracks.forEach(track => {
			track.clips.forEach(clip => {
				guides.push({
					time: clip.trackPosition,
					type: 'clip-start',
					trackId: track.id,
					clipId: clip.id,
					position: timeToPx(clip.trackPosition)
				});
				guides.push({
					time: clip.trackPosition + clip.duration,
					type: 'clip-end',
					trackId: track.id,
					clipId: clip.id,
					position: timeToPx(clip.trackPosition + clip.duration)
				});
			});
		});
		
		// Add grid snap guides (every second when zoomed in)
		if (zoomLevel > 40) {
			for (let i = 0; i <= Math.ceil(duration); i++) {
				guides.push({
					time: i,
					type: 'grid',
					position: timeToPx(i)
				});
			}
		}
		
		return guides;
	}, [tracks, currentTime, duration, snapEnabled, zoomLevel, timeToPx]);

	// Find nearest snap point
	const findSnapTime = useCallback((targetTime: number) => {
		if (!snapEnabled) return targetTime;
		
		const guides = calculateSnapGuides();
		const threshold = snapThreshold;
		
		for (const guide of guides) {
			if (Math.abs(guide.time - targetTime) <= threshold) {
				return guide.time;
			}
		}
		
		return targetTime;
	}, [calculateSnapGuides, snapEnabled, snapThreshold]);

	// Production-grade scrubbing implementation with performance optimization
	const handleScrubStart = useCallback((e: React.MouseEvent, isRuler: boolean = false) => {
		if (!containerRef.current) return;
		
		setIsScrubbing(true);
		const rect = containerRef.current.getBoundingClientRect();
		const x = e.clientX - rect.left - headerWidth; // position within content viewport
		const contentX = x - translateX; // account for moving content offset
		const time = Math.max(0, Math.min(pxToTime(contentX), duration));
		const snappedTime = findSnapTime(time);
		
		// Initialize performance monitoring
		if (enablePerformanceMonitoring) {
			scrubPerformanceRef.current = { frameCount: 0, startTime: Date.now() };
		}
		
		setScrubPreviewTime(snappedTime);
		onScrubStart?.(snappedTime);
		
		// Set up global mouse event handlers for smooth scrubbing
		const handleMouseMove = (e: MouseEvent) => {
			requestAnimationFrame(() => {
				if (!containerRef.current) return;
				
				const rect = containerRef.current.getBoundingClientRect();
				const x = e.clientX - rect.left - headerWidth;
				const contentX = x - translateX;
				const time = Math.max(0, Math.min(pxToTime(contentX), duration));
				const snappedTime = findSnapTime(time);
				
				// Performance optimization: Skip if time hasn't changed significantly (5ms)
				const timeDiff = Math.abs(snappedTime - lastScrubTimeRef.current);
				if (timeDiff < 0.005) return; 
				
				lastScrubTimeRef.current = snappedTime;
				setScrubPreviewTime(snappedTime);
				
				// Immediate visual feedback
				onTimeChange?.(snappedTime);
				
				// Debounced preview update
				if (scrubDebounceRef.current) {
					clearTimeout(scrubDebounceRef.current);
				}
				scrubDebounceRef.current = setTimeout(() => {
					onScrubbing?.(snappedTime);
				}, 16); // ~60fps
				
				// Performance monitoring
				if (enablePerformanceMonitoring) {
					scrubPerformanceRef.current.frameCount++;
				}
			});
		};
		
		const handleMouseUp = () => {
			setIsScrubbing(false);
			setScrubPreviewTime(null);
			
			// Clear debounce
			if (scrubDebounceRef.current) {
				clearTimeout(scrubDebounceRef.current);
			}
			
			// Final time update
			const finalTime = lastScrubTimeRef.current;
			onTimeChange?.(finalTime);
			onScrubEnd?.(finalTime);
			
			// Performance report
			if (enablePerformanceMonitoring) {
				const elapsed = Date.now() - scrubPerformanceRef.current.startTime;
				const fps = (scrubPerformanceRef.current.frameCount / elapsed) * 1000;
			}
			
			// Cleanup
			document.removeEventListener('mousemove', handleMouseMove);
			document.removeEventListener('mouseup', handleMouseUp);
		};
		
		document.addEventListener('mousemove', handleMouseMove);
		document.addEventListener('mouseup', handleMouseUp);
	}, [containerRef, pxToTime, duration, findSnapTime, onScrubStart, onTimeChange, onScrubbing, onScrubEnd, enablePerformanceMonitoring, translateX]);

	// Optimized playhead dragging
	const handlePlayheadDrag = useCallback((e: React.MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		
		setDragState({
			type: 'playhead',
			startX: e.clientX,
			startTime: currentTime
		});
		
		handleScrubStart(e, false);
	}, [currentTime, handleScrubStart]);

	// Middle-mouse panning (sliding the timeline under fixed playhead)
	const handlePanMouseDown = useCallback((e: React.MouseEvent) => {
		if (e.button !== 1) return; // Only middle mouse
		if (!containerRef.current) return;
		e.preventDefault();
		const startX = e.clientX;
		panStateRef.current = { active: true, startX, startTime: currentTime };
		
		const onMove = (ev: MouseEvent) => {
			if (!panStateRef.current || !panStateRef.current.active) return;
			requestAnimationFrame(() => {
				const dx = ev.clientX - panStateRef.current!.startX;
				const deltaTime = pxToTime(dx);
				const newTime = Math.max(0, Math.min(duration, panStateRef.current!.startTime - deltaTime));
				onTimeChange?.(newTime);
			});
		};
		const onUp = () => {
			panStateRef.current = null;
			document.removeEventListener('mousemove', onMove);
			document.removeEventListener('mouseup', onUp);
		};
		document.addEventListener('mousemove', onMove);
		document.addEventListener('mouseup', onUp);
	}, [currentTime, duration, onTimeChange, pxToTime]);

	// CapCut-style drag over handler with ghost indicators
	const handleTimelineDragOver = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
		
		// Prefer parent-provided draggingAsset (reliable across drag boundaries)
		const assetType = draggingAsset?.type;
		const assetDuration = draggingAsset?.duration ?? 3;
		if (!assetType || !containerRef.current) {
			setDragGhost(null);
			setDropZoneHighlight(null);
			return;
		}

		const rect = containerRef.current.getBoundingClientRect();
		const x = e.clientX - rect.left;
		const y = e.clientY - rect.top;
		
		// Determine which track zone we're over (CapCut-style)
		const relativeY = y - 32; // Account for ruler height
		let trackType: 'video' | 'audio' | 'overlay';
		let trackY: number;
		let trackHeight: number;
		
		if (relativeY < 34) {
			trackType = 'overlay';
			trackY = 42;
			trackHeight = 24;
		} else if (relativeY < 78) {
			trackType = 'video';
			trackY = 72;
			trackHeight = 44;
		} else {
			trackType = 'audio';
			trackY = 122;
			trackHeight = 24;
		}
		
		// Calculate precise drop position
		const contentX = x - translateX;
		const dropTime = Math.max(0, pxToTime(contentX));
		const ghostWidth = Math.max(60, assetDuration * constrainedZoomLevel);
		// Important: place ghost in the same moving coordinate space as content
		const ghostX = translateX + Math.floor(constrainedZoomLevel * dropTime);
		
		// Show ghost indicator
		setDragGhost({
			visible: true,
			x: ghostX,
			y: trackY,
			width: ghostWidth,
			height: trackHeight,
			trackType,
			assetType: assetType,
			duration: assetDuration
		});
		
		// Show track highlight
		setDropZoneHighlight({
			visible: true,
			trackType,
			y: trackY,
			height: trackHeight
		});
		
		// Call parent handler if provided
		onDragOver?.(e);
	}, [constrainedZoomLevel, translateX, pxToTime, onDragOver, draggingAsset]);

	const handleTimelineDragLeave = useCallback((e: React.DragEvent) => {
		if (!containerRef.current) return;
		
		const rect = containerRef.current.getBoundingClientRect();
		const x = e.clientX;
		const y = e.clientY;
		
		// Only clear if actually leaving the timeline
		if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
			setDragGhost(null);
			setDropZoneHighlight(null);
		}
		
		onDragLeave?.(e);
	}, [onDragLeave]);

	// Clear indicators when an actual drop happens
	useEffect(() => {
		const handleDrop = () => {
			setDragGhost(null);
			setDropZoneHighlight(null);
		};
		const el = containerRef.current;
		if (!el) return;
		el.addEventListener('drop', handleDrop);
		return () => el.removeEventListener('drop', handleDrop);
	}, []);

	// Wheel: Alt+wheel zoom, otherwise scrub. Shift = fine control
	const handleWheel = useCallback((e: React.WheelEvent) => {
		if (!containerRef.current) return;
		e.preventDefault();
		if (e.altKey) {
			const factor = e.deltaY < 0 ? 1.1 : 0.9;
			const next = Math.max(ZOOM_CONSTRAINTS.MIN, Math.min(ZOOM_CONSTRAINTS.MAX, zoomLevel * factor));
			onZoomChange?.(next);
			return;
		}
		// Scrub with wheel
		const scale = e.shiftKey ? 0.5 : 1.0; // Fine control when Shift
		const deltaPx = e.deltaY; // deltaMode==0 means pixel units
		const deltaSeconds = pxToTime(deltaPx) * scale;
		const newTime = Math.max(0, Math.min(duration, currentTime + deltaSeconds));
		onTimeChange?.(newTime);
	}, [containerRef, currentTime, duration, onTimeChange, onZoomChange, pxToTime, zoomLevel]);

	// Clip dragging/resizing handlers
	useEffect(() => {
		if (dragState.type === 'clip' || dragState.type === 'resize-start' || dragState.type === 'resize-end') {
			const original = dragState.originalClip!;
			const startX = dragState.startX!;
			const minClipDuration = 0.05; // 50ms minimum to avoid zero-length clips
			let rafId: number | null = null;
			
			const onMove = (e: MouseEvent) => {
				if (rafId) return; // throttle to next frame
				rawUpdate();
				function rawUpdate() {
					rafId = requestAnimationFrame(() => {
						rafId = null;
						const dx = e.clientX - startX;
						const deltaTime = pxToTime(dx);
						let updatedTracks: TimelineTrack[] = tracks.map((t) => ({ ...t, clips: t.clips.map(c => ({ ...c })) }));
						for (const track of updatedTracks) {
							const idx = track.clips.findIndex(c => c.id === original.id);
							if (idx === -1) continue;
							const clip = track.clips[idx];
							if (dragState.type === 'clip') {
								let newPos = (dragState.startTime || 0) + deltaTime;
								newPos = Math.max(0, Math.min(duration - clip.duration, newPos));
								const snapped = findSnapTime(newPos);
								clip.trackPosition = snapped;
								// Keep media in/out the same
								clip.startTime = original.startTime;
								clip.endTime = original.endTime;
							} else if (dragState.type === 'resize-start') {
								// Trim from start: move trackPosition and increase startTime, reduce duration
								let delta = deltaTime;
								let newStartTime = Math.max(0, original.startTime + delta);
								let newDuration = Math.max(minClipDuration, original.duration - (newStartTime - original.startTime));
								let newTrackPos = original.trackPosition + (newStartTime - original.startTime);
								// Snap trackPosition
								newTrackPos = findSnapTime(newTrackPos);
								clip.trackPosition = newTrackPos;
								clip.startTime = newStartTime;
								clip.duration = newDuration;
								clip.endTime = clip.startTime + clip.duration;
							} else if (dragState.type === 'resize-end') {
								// Trim from end: adjust duration and end time
								let newDuration = Math.max(minClipDuration, original.duration + deltaTime);
								// Limit to timeline duration window
								newDuration = Math.min(newDuration, duration - original.trackPosition);
								clip.duration = newDuration;
								clip.endTime = clip.startTime + clip.duration;
							}
							break;
						}
						onTracksChange?.(updatedTracks);
					});
				}
			};
			const onUp = () => {
				if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
				// Final callback for resize
				if ((dragState.type === 'resize-start' || dragState.type === 'resize-end') && dragState.clipId) {
					const track = tracks.find(t => t.clips.some(c => c.id === dragState.clipId));
					const clip = track?.clips.find(c => c.id === dragState.clipId);
					if (clip) {
						onClipResize?.(clip.id, clip.startTime, clip.duration);
					}
				}
				setDragState({ type: null });
				document.removeEventListener('mousemove', onMove);
				document.removeEventListener('mouseup', onUp);
			};
			document.addEventListener('mousemove', onMove);
			document.addEventListener('mouseup', onUp);
			return () => {
				document.removeEventListener('mousemove', onMove);
				document.removeEventListener('mouseup', onUp);
				if (rafId) { cancelAnimationFrame(rafId); }
			};
		}
	}, [dragState, duration, findSnapTime, onClipResize, onTracksChange, pxToTime, tracks]);

	// Initialize waveforms for audio clips
	useEffect(() => {
		tracks.forEach((track) => {
			if (track.type !== 'audio') return;
			track.clips.forEach((clip) => {
				if (waveRefMap.current.has(clip.id)) return;
				const containerId = `waveform-${clip.id}`;
				const container = document.getElementById(containerId);
				if (!container) return;
				const wf = WaveSurfer.create({
					container,
					waveColor: '#7dd3fc',
					progressColor: '#22c55e',
					cursorColor: '#ffffff',
					height: 56,
					normalize: true,
					backend: 'WebAudio',
				});
				waveRefMap.current.set(clip.id, wf);

				// Load audio blob for visualization
				(async () => {
					try {
						const asset = await webStorageManager.getMediaAsset(clip.mediaAssetId);
						const blob: Blob | undefined = (asset as any)?.blob as Blob | undefined;
						if (blob) {
							await wf.loadBlob(blob);
						}
					} catch (e) {
						console.warn('Failed to load audio blob for waveform', e);
					}
				})();
			});
		});

		return () => {
			waveRefMap.current.forEach((wf) => {
				try { wf.destroy(); } catch {}
			});
			waveRefMap.current.clear();
		};
	}, [tracks]);

	// Enhanced clip rendering with CapCut-style design
	const renderClip = useCallback((clip: TimelineClip, track: TimelineTrack, trackIndex: number) => {
		const clipWidthPx = Math.max(30, timeToPx(clip.duration)); // Minimum width for visibility
		const isSelected = selectedClipIds.includes(clip.id);
		const isHovered = hoveredClip === clip.id;
		
		// CapCut-style intelligent clip colors
		const getClipColor = () => {
			const baseColors = {
				video: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', // Purple gradient
				audio: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)', // Green gradient
				text: 'linear-gradient(135deg, #ffeaa7 0%, #fab1a0 100%)', // Orange gradient
				effect: 'linear-gradient(135deg, #a8edea 0%, #fed6e3 100%)', // Soft gradient
				overlay: 'linear-gradient(135deg, #ff9a9e 0%, #fecfef 100%)' // Pink gradient
			};
			
			return baseColors[track.type] || baseColors.video;
		};

	return (
		<div 
				key={clip.id}
				className="timeline-clip"
				style={{
					position: 'absolute',
					left: timeToPx(clip.trackPosition),
					top: 4, // Compact spacing
					height: track.height - 8, // Proportional to track
					width: clipWidthPx,
					borderRadius: 8, // More rounded like CapCut
					background: track.type === 'video' 
						? 'rgba(17, 24, 33, 0.9)' // Dark semi-transparent background to provide contrast for thumbnails
						: getClipColor(), // Keep gradients for other types
					border: isSelected 
						? '2px solid #00d4ff' 
						: track.type === 'video' 
							? '1px solid rgba(255,255,255,0.2)' // More visible border for video clips
							: 'none', // CapCut-style selection color
					overflow: 'hidden',
					cursor: 'grab',
					transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)', // Smooth CapCut-style animation
					boxShadow: isSelected 
						? '0 0 0 3px rgba(0, 212, 255, 0.3), 0 8px 24px rgba(0,0,0,0.4)'
						: isHovered 
							? '0 4px 16px rgba(0,0,0,0.3)'
							: '0 2px 8px rgba(0,0,0,0.2)',
					zIndex: isSelected ? 15 : track.type === 'video' ? 5 : track.type === 'audio' ? 2 : 10, // Smart layering
					transform: isHovered ? 'translateY(-1px)' : 'translateY(0)', // Subtle hover lift
					opacity: clip.opacity !== undefined ? clip.opacity : 1, // Ensure full opacity by default
				}}
				onMouseEnter={() => setHoveredClip(clip.id)}
				onMouseLeave={() => setHoveredClip(null)}
				onMouseDown={(e) => handleClipMouseDown(e, clip, track)}
				onClick={(e) => handleClipClick(e, clip)}
			>
				{/* Clip Content with CapCut styling */}
											{track.type === 'audio' ? (
												<div id={`waveform-${clip.id}`} style={{ 
													width: '100%', 
													height: '100%',
													background: 'rgba(255,255,255,0.1)',
													borderRadius: '6px'
												}} />
											) : (
												<div style={{ 
													width: '100%', 
													height: '100%', 
													borderRadius: '6px',
													overflow: 'hidden',
													position: 'relative',
													mixBlendMode: 'normal' // Ensure thumbnails display properly over background
												}}>
													<TimelineClipThumbnailWrapper
														clipId={clip.id}
														mediaAssetId={clip.mediaAssetId}
														clipDuration={clip.duration}
														startTime={clip.startTime}
														endTime={clip.endTime}
														clipWidthPx={clipWidthPx}
													/>
												</div>
											)}
				
				{/* CapCut-style clip label */}
				<div style={{
					position: 'absolute',
					bottom: 0,
					left: 0,
					right: 0,
					height: '18px',
					background: 'linear-gradient(to top, rgba(0,0,0,0.8), transparent)',
					display: 'flex',
					alignItems: 'center',
					paddingLeft: 6,
					fontSize: 8,
					color: 'rgba(255,255,255,0.9)',
					fontWeight: 500,
					whiteSpace: 'nowrap',
					overflow: 'hidden',
					textOverflow: 'ellipsis',
					textShadow: '0 1px 2px rgba(0,0,0,0.8)'
				}}>
					{Math.round(clip.duration)}s
				</div>
				
				{/* CapCut-style resize handles */}
				{isSelected && (
					<>
						<div
							className="resize-handle resize-handle-start"
							style={{
								position: 'absolute',
								left: -3,
								top: '50%',
								transform: 'translateY(-50%)',
								width: 6,
								height: 20,
								backgroundColor: '#00d4ff',
								cursor: 'ew-resize',
								borderRadius: 2,
								opacity: 0.9,
								boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
							}}
							onMouseDown={(e) => handleResizeStart(e, clip, 'start')}
						/>
						<div
							className="resize-handle resize-handle-end"
							style={{
								position: 'absolute',
								right: -3,
								top: '50%',
								transform: 'translateY(-50%)',
								width: 6,
								height: 20,
								backgroundColor: '#00d4ff',
								cursor: 'ew-resize',
								borderRadius: 2,
								opacity: 0.9,
								boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
							}}
							onMouseDown={(e) => handleResizeStart(e, clip, 'end')}
						/>
					</>
										)}
								</div>
							);
	}, [timeToPx, selectedClipIds, hoveredClip]);

	// Enhanced overlay rendering for enterprise-grade overlay system
	const renderOverlay = useCallback((overlay: OverlayUIState) => {
		const overlayWidthPx = Math.max(20, timeToPx(overlay.durationMs / 1000));
		const isSelected = selectedOverlayId === overlay.id;
		
		// Overlay colors based on type
		const getOverlayColor = () => {
			const overlayColors: Record<string, string> = {
				text: 'linear-gradient(135deg, #ffd89b 0%, #19547b 100%)',
				image: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
				video: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
				shape: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
				graphic: 'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
				effect: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
				sticker: 'linear-gradient(135deg, #a8edea 0%, #fed6e3 100%)',
				watermark: 'linear-gradient(135deg, #d299c2 0%, #fef9d7 100%)',
				lower_third: 'linear-gradient(135deg, #89f7fe 0%, #66a6ff 100%)',
				callout: 'linear-gradient(135deg, #fdbb2d 0%, #22c1c3 100%)'
			};
			return overlayColors[overlay.overlayType] || overlayColors.text;
		};

		return (
			<div
				key={overlay.id}
				className="timeline-overlay"
				style={{
					position: 'absolute',
					left: timeToPx(overlay.startTimeMs / 1000),
					top: 2, // Overlay track positioning
					height: 24, // Compact overlay height
					width: overlayWidthPx,
					borderRadius: 4,
					background: getOverlayColor(),
					border: isSelected ? '2px solid #ffff00' : '1px solid rgba(255,255,255,0.3)',
					overflow: 'hidden',
					cursor: 'grab',
					transition: 'all 0.15s ease',
					boxShadow: isSelected 
						? '0 0 0 2px rgba(255,255,0,0.4), 0 4px 12px rgba(0,0,0,0.3)'
						: '0 1px 4px rgba(0,0,0,0.2)',
					zIndex: isSelected ? 25 : 20, // Higher than clips
					opacity: overlay.opacity,
				}}
				onClick={(e) => {
					e.stopPropagation();
					onOverlaySelect?.(isSelected ? null : overlay.id);
				}}
				onMouseDown={(e) => handleOverlayMouseDown(e, overlay)}
			>
				{/* Overlay content preview */}
				<div style={{
					width: '100%',
					height: '100%',
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
					padding: '0 4px',
					fontSize: 8,
					color: 'white',
					fontWeight: 600,
					textShadow: '0 1px 2px rgba(0,0,0,0.8)',
					whiteSpace: 'nowrap',
					overflow: 'hidden',
					textOverflow: 'ellipsis'
				}}>
					{overlay.overlayType === 'text' && (overlay as any).textContent 
						? (overlay as any).textContent.substring(0, 10) + ((overlay as any).textContent.length > 10 ? '...' : '')
						: overlay.overlayType.toUpperCase()}
				</div>

				{/* Resize handles for selected overlay */}
				{isSelected && (
					<>
						<div
							style={{
								position: 'absolute',
								left: -2,
								top: 0,
								bottom: 0,
								width: 4,
								backgroundColor: '#ffff00',
								cursor: 'ew-resize',
								borderRadius: 2
							}}
							onMouseDown={(e) => handleOverlayResizeStart(e, overlay, 'start')}
						/>
						<div
							style={{
								position: 'absolute',
								right: -2,
								top: 0,
								bottom: 0,
								width: 4,
								backgroundColor: '#ffff00',
								cursor: 'ew-resize',
								borderRadius: 2
							}}
							onMouseDown={(e) => handleOverlayResizeStart(e, overlay, 'end')}
						/>
					</>
				)}
			</div>
		);
	}, [timeToPx, selectedOverlayId]);

	// Overlay mouse interaction handlers
	const handleOverlayMouseDown = useCallback((e: React.MouseEvent, overlay: OverlayUIState) => {
		e.preventDefault();
		e.stopPropagation();
		setOverlayDragState({
			type: 'overlay',
			overlayId: overlay.id,
			startX: e.clientX,
			startTime: overlay.startTimeMs / 1000,
			originalOverlay: { ...overlay }
		});
	}, []);

	const handleOverlayResizeStart = useCallback((e: React.MouseEvent, overlay: OverlayUIState, side: 'start' | 'end') => {
		e.stopPropagation();
		e.preventDefault();
		setOverlayDragState({
			type: side === 'start' ? 'overlay-resize-start' : 'overlay-resize-end',
			overlayId: overlay.id,
			startX: e.clientX,
			startTime: overlay.startTimeMs / 1000,
			originalOverlay: { ...overlay }
		});
	}, []);

	// Overlay drag effect
	useEffect(() => {
		if (overlayDragState.type && overlayDragState.type.startsWith('overlay')) {
			const original = overlayDragState.originalOverlay!;
			const startX = overlayDragState.startX!;
			
			const onMove = (e: MouseEvent) => {
				// Overlay drag handling - for now just prevent issues
				// TODO: Implement proper overlay drag handling via callbacks
				e.preventDefault();
			};
			
			const onUp = () => {
				setOverlayDragState({ type: null });
				document.removeEventListener('mousemove', onMove);
				document.removeEventListener('mouseup', onUp);
				
				// TODO: Save changes to storage manager
			};
			
			document.addEventListener('mousemove', onMove);
			document.addEventListener('mouseup', onUp);
			
			return () => {
				document.removeEventListener('mousemove', onMove);
				document.removeEventListener('mouseup', onUp);
			};
		}
	}, [overlayDragState, pxToTime]);

	// Event handlers
	const handleClipClick = useCallback((e: React.MouseEvent, clip: TimelineClip) => {
		e.stopPropagation();
		const multiSelect = e.ctrlKey || e.metaKey;
		onClipSelect?.(clip.id, multiSelect);
	}, [onClipSelect]);

	const handleClipMouseDown = useCallback((e: React.MouseEvent, clip: TimelineClip, track: TimelineTrack) => {
		e.preventDefault();
		setDragState({
			type: 'clip',
			clipId: clip.id,
			startX: e.clientX,
			startTime: clip.trackPosition,
			originalClip: { ...clip }
		});
	}, []);

	const handleResizeStart = useCallback((e: React.MouseEvent, clip: TimelineClip, side: 'start' | 'end') => {
		e.stopPropagation();
		e.preventDefault();
		setDragState({
			type: side === 'start' ? 'resize-start' : 'resize-end',
			clipId: clip.id,
			startX: e.clientX,
			startTime: clip.trackPosition,
			originalClip: { ...clip }
		});
	}, []);

	// Enhanced track header with professional controls
	const renderTrackHeader = useCallback((track: TimelineTrack, index: number) => (
		<div style={{
			position: 'absolute',
			left: 0,
			top: 0,
			bottom: 0,
			width: 200, // Increased width for more controls
			background: 'linear-gradient(90deg, var(--surface-2), var(--surface-1))',
			borderRight: '1px solid var(--line)',
			display: 'flex',
			alignItems: 'center',
			padding: '0 12px',
			gap: 8,
			zIndex: 25 // Ensure headers are above ruler lines
		}}>
			{/* Track Type Icon */}
			<div style={{
				width: 20,
				height: 20,
				borderRadius: 3,
				background: track.color || 'var(--accent)',
				display: 'flex',
				alignItems: 'center',
				justifyContent: 'center',
				fontSize: 10
			}}>
				{track.type === 'video' ? '🎬' : 
				 track.type === 'audio' ? '🔊' :
				 track.type === 'text' ? '🔤' :
				 track.type === 'effect' ? '✨' : '📺'}
			</div>
			
			{/* Track Name */}
			<div style={{
				flex: 1,
				fontSize: 11,
				fontWeight: 600,
				color: track.isLocked ? 'var(--ink-muted)' : 'var(--ink)',
				overflow: 'hidden',
				textOverflow: 'ellipsis',
				whiteSpace: 'nowrap'
			}}>
				{track.name}
			</div>
			
			{/* Track Controls */}
			<div style={{ display: 'flex', gap: 3 }}>
				{/* Solo Button */}
				<button
					className={`track-control ${track.isSolo ? 'active' : ''}`}
					style={{
						width: 18,
						height: 18,
						border: 'none',
						borderRadius: 2,
						background: track.isSolo ? 'var(--warning)' : 'transparent',
						color: track.isSolo ? 'var(--bg)' : 'var(--ink-muted)',
						fontSize: 9,
						cursor: 'pointer',
						transition: 'all 0.15s ease'
					}}
					title="Solo Track"
				>
					S
				</button>
				
				{/* Mute Button */}
				<button
					className={`track-control ${track.isMuted ? 'active' : ''}`}
					style={{
						width: 18,
						height: 18,
						border: 'none',
						borderRadius: 2,
						background: track.isMuted ? 'var(--danger)' : 'transparent',
						color: track.isMuted ? 'var(--bg)' : 'var(--ink-muted)',
						fontSize: 9,
						cursor: 'pointer',
						transition: 'all 0.15s ease'
					}}
					title="Mute Track"
				>
					M
				</button>
				
				{/* Lock Button */}
				<button
					className={`track-control ${track.isLocked ? 'active' : ''}`}
					style={{
						width: 18,
						height: 18,
						border: 'none',
						borderRadius: 2,
						background: track.isLocked ? 'var(--ink-muted)' : 'transparent',
						color: track.isLocked ? 'var(--bg)' : 'var(--ink-muted)',
						fontSize: 7,
						cursor: 'pointer',
						transition: 'all 0.15s ease'
					}}
					title="Lock Track"
				>
					🔒
				</button>
			</div>
		</div>
	), []);

	// Empty state detection
	const isEmpty = useMemo(() => tracks.every(t => (t.clips || []).length === 0), [tracks]);

	// Intelligent ruler time intervals based on constrained zoom level
	const getRulerIntervals = useCallback(() => {
		if (constrainedZoomLevel >= 200) {
			// Very zoomed in: show every 0.1 second
			return { major: 1, minor: 0.1, labelEvery: 10 };
		} else if (constrainedZoomLevel >= 100) {
			// Zoomed in: show every 0.5 second
			return { major: 1, minor: 0.5, labelEvery: 2 };
		} else if (constrainedZoomLevel >= 50) {
			// Medium zoom: show every second
			return { major: 1, minor: 1, labelEvery: 1 };
		} else if (constrainedZoomLevel >= 25) {
			// Medium zoom out: show every 5 seconds
			return { major: 5, minor: 1, labelEvery: 5 };
		} else if (constrainedZoomLevel >= 10) {
			// Zoomed out: show every 10 seconds
			return { major: 10, minor: 5, labelEvery: 10 };
		} else {
			// Very zoomed out: show every 30 seconds
			return { major: 30, minor: 10, labelEvery: 30 };
		}
	}, [constrainedZoomLevel]);

	// Generate time markers for intelligent ruler
	const timeMarkers = useMemo(() => {
		const intervals = getRulerIntervals();
		const markers = [];
		
		for (let i = 0; i <= Math.ceil(duration); i += intervals.minor) {
			const isMajor = i % intervals.major === 0;
			const shouldLabel = i % intervals.labelEvery === 0;
			
			markers.push({
				time: i,
				isMajor,
				shouldLabel,
				position: timeToPx(i)
			});
		}
		
		return markers;
	}, [duration, getRulerIntervals, timeToPx]);

	// Calculate total content width for scroll detection
	const totalContentWidth = useMemo(() => {
		const maxTime = Math.max(duration, ...tracks.flatMap(t => t.clips.map(c => c.trackPosition + c.duration)));
		return Math.max(viewportWidth, timeToPx(maxTime + 2)); // +2s padding
	}, [duration, tracks, timeToPx, viewportWidth]);

	const needsHorizontalScroll = totalContentWidth > viewportWidth;

	// Calculate dynamic timeline height based on content
	const calculateTimelineHeight = useMemo(() => {
		const baseHeight = 32; // Ruler height
		const trackCount = Math.max(3, tracks.length); // Minimum 3 tracks (overlay, video, audio)
		const trackHeight = 50; // Height per track including spacing
		const scrollbarHeight = needsHorizontalScroll ? 20 : 0;
		const calculatedHeight = baseHeight + (trackCount * trackHeight) + scrollbarHeight;
		
		// Constrain between min and max heights
		return Math.max(180, Math.min(400, calculatedHeight));
	}, [tracks.length, needsHorizontalScroll]);

	return (
		<div 
			ref={containerRef} 
			className="advanced-timeline"
			style={{
				position: 'relative',
				width: '100%',
				height: calculateTimelineHeight,
				background: '#1a1d21',
				borderRadius: 8,
				overflow: 'hidden',
				border: '1px solid rgba(255,255,255,0.08)'
			}}
			onDrop={onDrop}
			onDragOver={handleTimelineDragOver}
			onDragLeave={handleTimelineDragLeave}
			onKeyDown={onKeyDown}
			onWheel={handleWheel}
			tabIndex={0}
		>
			{/* Clean CapCut-Style Time Ruler */}
			<div
				style={{
					position: 'absolute',
					left: 0,
					right: 0,
					top: 0,
					height: 32,
					background: '#1a1d21',
					borderBottom: '1px solid rgba(255,255,255,0.08)',
					zIndex: 20,
					overflow: 'hidden'
				}}
				onMouseDown={(e) => {
					e.preventDefault();
					handleScrubStart(e, true);
				}}
			>
				{/* Time Markers */}
				<div style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, ...movingStyle }}>
					{timeMarkers.map((marker, index) => (
						<div key={index} style={{
							position: 'absolute',
							left: marker.position,
							top: 0,
							height: '100%',
							width: 1,
							background: marker.isMajor ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)',
							zIndex: 1
						}}>
							{marker.shouldLabel && marker.isMajor && (
								<div style={{
									position: 'absolute',
									top: 8,
									left: '50%',
									transform: 'translateX(-50%)',
									color: 'rgba(255,255,255,0.6)',
									fontSize: 11,
									fontWeight: 400,
									whiteSpace: 'nowrap',
									zIndex: 10 
								}}>
									{formatTimelineTime(marker.time)}
								</div>
							)}
						</div>
					))}
				</div>
			</div>

			{/* CapCut-Style Clean Timeline Area */}
			<div style={{ 
				position: 'absolute', 
				top: 32, 
				left: 0, 
				right: 0, 
				bottom: needsHorizontalScroll ? 20 : 0,
				background: '#1a1d21',
				overflowX: needsHorizontalScroll ? 'auto' : 'hidden',
				overflowY: 'hidden'
			}}>
				{/* Scrollable Content Container */}
				<div style={{
					position: 'relative',
					width: totalContentWidth,
					height: '100%',
					minWidth: '100%',
					backgroundImage: `repeating-linear-gradient(
						90deg,
						transparent,
						transparent calc(${timeToPx(1)}px - 1px),
						rgba(255,255,255,0.03) calc(${timeToPx(1)}px - 1px),
						rgba(255,255,255,0.03) ${timeToPx(1)}px
					)`,
					backgroundSize: `${timeToPx(1)}px 100%`
				}} onMouseDown={handlePanMouseDown}>

					{/* Content Track */}
					<div style={{
						position: 'absolute',
						left: 0,
						top: 0,
						width: '100%',
						height: '100%'
					}}>
						{/* Moving Content Layer */}
						<div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', ...movingStyle }}>
							{/* Render all clips in clean CapCut style */}
							{tracks.flatMap(track => track.clips).map((clip, index) => {
								const track = tracks.find(t => t.clips.includes(clip));
								if (!track) return null;
								
								// CapCut-style track positioning: stacked vertically with clean spacing
								const getTrackY = (trackType: string) => {
									switch(trackType) {
										case 'overlay': return 10;
										case 'video': return 40; 
										case 'audio': return 90;
										default: return 40;
									}
								};
								
								const getTrackHeight = (trackType: string) => {
									switch(trackType) {
										case 'overlay': return 24;
										case 'audio': return 24;
										default: return 44;
									}
								};
								
								return (
									<div key={clip.id} style={{ 
										position: 'absolute',
										left: timeToPx(clip.trackPosition),
										top: getTrackY(track.type),
										height: getTrackHeight(track.type),
										width: Math.max(40, timeToPx(clip.duration)),
										borderRadius: 6,
										background: track.type === 'video' 
											? '#3b82f6' 
											: track.type === 'audio' 
												? '#10b981' 
												: track.type === 'overlay'
													? '#ec4899'
													: '#f59e0b',
										border: selectedClipIds.includes(clip.id) ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.1)',
										overflow: 'hidden',
										cursor: 'grab',
										boxShadow: selectedClipIds.includes(clip.id) ? '0 0 0 1px #ffffff22' : '0 1px 3px rgba(0,0,0,0.3)',
										transition: 'all 0.15s ease'
									}}
									onMouseDown={(e) => handleClipMouseDown(e, clip, track)}
									onClick={(e) => handleClipClick(e, clip)}
									>
										{/* Clip Thumbnail/Content */}
										{track.type === 'video' && (
											<TimelineClipThumbnailWrapper
												clipId={clip.id}
												mediaAssetId={clip.mediaAssetId}
												clipDuration={clip.duration}
												startTime={clip.startTime}
												endTime={clip.endTime}
												clipWidthPx={Math.max(40, timeToPx(clip.duration))}
											/>
										)}
										
										{/* Resize Handles */}
										{selectedClipIds.includes(clip.id) && (
											<>
												<div
													style={{
														position: 'absolute',
														left: -2,
														top: '50%',
														transform: 'translateY(-50%)',
														width: 4,
														height: 16,
														backgroundColor: '#ffffff',
														cursor: 'ew-resize',
														borderRadius: 2,
														boxShadow: '0 0 4px rgba(0,0,0,0.3)'
													}}
													onMouseDown={(e) => handleResizeStart(e, clip, 'start')}
												/>
												<div
													style={{
														position: 'absolute',
														right: -2,
														top: '50%',
														transform: 'translateY(-50%)',
														width: 4,
														height: 16,
														backgroundColor: '#ffffff',
														cursor: 'ew-resize',
														borderRadius: 2,
														boxShadow: '0 0 4px rgba(0,0,0,0.3)'
													}}
													onMouseDown={(e) => handleResizeStart(e, clip, 'end')}
												/>
											</>
										)}
									</div>
								);
							})}

							{/* Render Overlays */}
							{overlays.map(overlay => (
								<div key={overlay.id} style={{ position: 'absolute', top: 10 }}>
									{renderOverlay(overlay)}
								</div>
							))}
						</div>
					</div>
				</div>
			</div>

			{/* Empty State - Clean CapCut Style */}
			{isEmpty && (
				<div style={{
					position: 'absolute',
					top: '50%',
					left: '50%',
					transform: 'translate(-50%, -50%)',
					textAlign: 'center',
					color: 'rgba(255,255,255,0.4)',
					fontSize: 14,
					fontWeight: 400,
					pointerEvents: 'none'
				}}>
					Drag and drop media here
				</div>
			)}

			{/* CapCut-Style Drop Zone Highlight */}
			{dropZoneHighlight?.visible && (
				<div style={{
					position: 'absolute',
					left: 8,
					right: 8,
					top: dropZoneHighlight.y - 2,
					height: dropZoneHighlight.height + 4,
					background: dropZoneHighlight.trackType === 'overlay' 
						? 'rgba(236,72,153,0.15)' 
						: dropZoneHighlight.trackType === 'audio' 
							? 'rgba(16,185,129,0.15)' 
							: 'rgba(59,130,246,0.15)',
					border: dropZoneHighlight.trackType === 'overlay' 
						? '2px dashed rgba(236,72,153,0.6)' 
						: dropZoneHighlight.trackType === 'audio' 
							? '2px dashed rgba(16,185,129,0.6)' 
							: '2px dashed rgba(59,130,246,0.6)',
					borderRadius: 8,
					pointerEvents: 'none',
					zIndex: 35,
					transition: 'all 0.2s ease'
				}}>
					<div style={{
						position: 'absolute',
						top: 4,
						left: 8,
						fontSize: 10,
						fontWeight: 600,
						color: dropZoneHighlight.trackType === 'overlay' 
							? 'rgba(236,72,153,0.9)' 
							: dropZoneHighlight.trackType === 'audio' 
								? 'rgba(16,185,129,0.9)' 
								: 'rgba(59,130,246,0.9)',
						textTransform: 'uppercase',
						letterSpacing: '0.5px'
					}}>
						{dropZoneHighlight.trackType} TRACK
					</div>
				</div>
			)}

			{/* CapCut-Style Ghost Clip */}
			{dragGhost?.visible && (
				<div style={{
					position: 'absolute',
					left: dragGhost.x,
					top: dragGhost.y,
					width: dragGhost.width,
					height: dragGhost.height,
					borderRadius: 8,
					background: dragGhost.trackType === 'overlay' 
						? 'linear-gradient(135deg, rgba(236,72,153,0.8), rgba(236,72,153,0.6))'
						: dragGhost.trackType === 'audio' 
							? 'linear-gradient(135deg, rgba(16,185,129,0.8), rgba(16,185,129,0.6))'
							: 'linear-gradient(135deg, rgba(59,130,246,0.8), rgba(59,130,246,0.6))',
					border: dragGhost.trackType === 'overlay' 
						? '2px solid rgba(236,72,153,0.9)'
						: dragGhost.trackType === 'audio' 
							? '2px solid rgba(16,185,129,0.9)'
							: '2px solid rgba(59,130,246,0.9)',
					pointerEvents: 'none',
					zIndex: 40,
					boxShadow: '0 4px 16px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.2)',
					transform: 'scale(1.05) translateY(-2px)',
					transition: 'all 0.15s cubic-bezier(0.4, 0, 0.2, 1)'
				}}>
					{/* Ghost clip content */}
					<div style={{
						width: '100%',
						height: '100%',
						display: 'flex',
						alignItems: 'center',
						justifyContent: 'center',
						color: 'rgba(255,255,255,0.9)',
						fontSize: 12,
						fontWeight: 600,
						textShadow: '0 1px 2px rgba(0,0,0,0.7)'
					}}>
						{dragGhost.assetType === 'audio' ? '🔊' : 
						 dragGhost.assetType === 'image' ? '🖼️' : '🎞️'}
					</div>
					
					{/* Duration indicator */}
					<div style={{
						position: 'absolute',
						bottom: 2,
						right: 4,
						fontSize: 8,
						color: 'rgba(255,255,255,0.9)',
						fontWeight: 500,
						textShadow: '0 1px 2px rgba(0,0,0,0.8)'
					}}>
						{dragGhost.duration}s
					</div>
				</div>
			)}

			{/* CapCut-Style Playhead */}
			{!isEmpty && (
				<div style={{
					position: 'absolute',
					top: 0,
					bottom: 0,
					width: 2,
					background: 'var(--ink)',
					left: playheadFixedPx,
					zIndex: 30,
					boxShadow: '0 0 4px rgba(0,0,0,0.25)'
				}}>
					<div 
						style={{
							position: 'absolute',
							top: -4,
							left: -4,
							width: 10,
							height: 10,
							background: 'var(--ink)',
							borderRadius: '50%',
							cursor: isScrubbing ? 'grabbing' : 'grab',
							boxShadow: '0 2px 4px rgba(0,0,0,0.3)'
						}}
						onMouseDown={handlePlayheadDrag}
					/>
				</div>
			)}
		</div>
	);
};

export default AdvancedTimeline;
