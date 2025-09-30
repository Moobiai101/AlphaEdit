# WebCodecs Video Thumbnail Implementation

## Overview

Production-grade video thumbnail extraction system using the WebCodecs API for hardware-accelerated, frame-accurate thumbnail generation.

## Architecture

### Core Components

1. **MP4 Demuxer** (`src/lib/video/mp4-demuxer.ts`)
   - Streaming MP4 parser using `mp4box.js`
   - Incremental chunk processing with backpressure management
   - Delivers `EncodedVideoChunk` batches for decoding
   - Memory-efficient with sample queue and cleanup

2. **WebCodecs Capabilities** (`src/lib/video/webcodecs-capabilities.ts`)
   - Centralized feature detection
   - Codec support probing
   - VideoDecoderConfig factory functions
   - Shared between workers and main thread

3. **Thumbnail Worker** (`src/workers/thumbnail-worker.ts`)
   - Offloads thumbnail generation from main thread
   - Integrates demuxer → decoder → canvas pipeline
   - Circuit breaker for failure resilience
   - Proper resource cleanup (VideoFrames, decoders, demuxers)

4. **WebCodecs Processor** (`src/lib/video/webcodecs-processor.ts`)
   - Main-thread video processing
   - Reuses shared demuxer and decoder utilities
   - Handles real-time preview streams and seeking

## Implementation Details

### Demuxing Pipeline

```typescript
// 1. Open streaming demuxer
const demuxer = await createDemuxer(blob, {
  batchSize: 30,
  maxQueueSize: 60,
  enableMetrics: false
});

// 2. Get initial batch for decoder configuration
const batch = await demuxer.getNextBatch();
const decoderConfig = buildVideoDecoderConfig(batch.init.track);

// 3. Validate and configure decoder
const support = await VideoDecoder.isConfigSupported(decoderConfig);
decoder.configure(decoderConfig);

// 4. Feed samples until target frame found
for (const sample of batch.samples) {
  const chunk = new EncodedVideoChunk({
    type: sample.keyframe ? 'key' : 'delta',
    timestamp: Math.round(sample.timestamp * 1_000_000),
    duration: Math.round(sample.duration * 1_000_000),
    data: sample.data
  });
  decoder.decode(chunk);
}
```

### Frame Extraction Strategy

1. **Timestamp Seeking**: Converts target timestamp to microseconds
2. **Tolerance Window**: ~33ms (1 frame at 30fps) for acceptable matches
3. **Best Frame Selection**: Tracks closest frame by timestamp delta
4. **Resource Management**: Closes non-selected frames immediately

### Memory Management

- **VideoFrame Cleanup**: Explicitly calls `.close()` on all frames
- **Sample Release**: `mp4box.releaseUsedSamples()` after processing
- **Decoder State**: Checks `decoder.state !== 'closed'` before operations
- **Demuxer Cleanup**: Cancels stream reader and clears queues

## Usage

### Worker-Based Thumbnails

```typescript
import { ThumbnailWorkerPool } from '@/lib/thumbnail';

const pool = new ThumbnailWorkerPool({
  maxWorkers: 2,
  workerScript: '/workers/thumbnail-worker.js'
});

await pool.initialize();

const job = {
  id: 'thumb-1',
  assetId: 'video-123',
  videoBlob: blob,
  timestamps: [0, 1, 2, 3, 4, 5],
  width: 160,
  height: 90
};

await pool.submitJob(job);
```

### Direct Extraction

```typescript
import { createDemuxer, buildVideoDecoderConfig } from '@/lib/video/mp4-demuxer';

const demuxer = await createDemuxer(videoBlob);
const batch = await demuxer.getNextBatch();
const config = buildVideoDecoderConfig(batch.init.track);

const decoder = new VideoDecoder({
  output: (frame) => {
    // Process frame
    frame.close();
  },
  error: (err) => console.error(err)
});

decoder.configure(config);
// Feed samples...
await decoder.flush();
await demuxer.close();
decoder.close();
```

## Performance Characteristics

### Throughput
- **Batch Size**: 30 samples (configurable)
- **Queue Depth**: 60 samples max (backpressure)
- **Target Latency**: <100ms for first frame

### Memory
- **Sample Queue**: ~120 samples × avg sample size (~10KB) = ~1.2MB
- **VideoFrame Buffer**: Single frame kept (best match)
- **Decoder State**: Minimal (hardware-accelerated)

### Scalability
- **Worker Pool**: 2 concurrent workers (configurable)
- **Job Deduplication**: Prevents redundant processing
- **Circuit Breaker**: Auto-disables after 10 failures

## Browser Compatibility

### Required APIs
- `VideoDecoder` / `EncodedVideoChunk` (WebCodecs)
- `OffscreenCanvas` (worker rendering)
- `ReadableStream` (blob streaming)
- `createImageBitmap` (frame conversion)

### Fallback Strategy
If WebCodecs unavailable:
1. Worker returns `null` from extraction
2. Falls back to `createVideoThumbnailFallback`
3. Generates colored placeholder with timestamp

### Supported Codecs
- **H.264 (AVC)**: `avc1.*` variants
- **H.265 (HEVC)**: `hvc1.*` variants (Chrome 107+)
- **VP9**: `vp09.*` variants
- **VP8**: `vp8` (legacy)
- **AV1**: `av01.*` (Chrome 90+)

## Error Handling

### Circuit Breaker
- **Threshold**: 10 total failures across all jobs
- **Timeout**: 30 seconds cooldown
- **Reset**: Automatic after cooldown period

### Graceful Degradation
- Invalid codec → logs warning, returns `null`
- Demux error → logs error, closes resources, returns `null`
- Decode error → logs warning, continues with next sample
- Frame timeout → uses best frame available

## Testing

### Manual Testing
1. Start dev server: `npm run dev`
2. Upload video file to editor
3. Observe thumbnail generation in Network tab
4. Check console for `[Worker]` log messages

### Codec Support Test
```typescript
import { probeVideoDecoderSupport } from '@/lib/video/webcodecs-capabilities';

const results = await probeVideoDecoderSupport();
console.table(results);
```

## Future Enhancements

### Phase 1 (Current)
- ✅ Streaming MP4 demuxer
- ✅ Worker-based thumbnail generation
- ✅ Main-thread demuxer integration
- ✅ Proper resource cleanup

### Phase 2 (Planned)
- [ ] WebM/MKV support (additional demuxer)
- [ ] HDR/10-bit color handling
- [ ] Thumbnail sprite sheets (single image, multiple frames)
- [ ] Adaptive quality (resolution-based sizing)

### Phase 3 (Future)
- [ ] Hardware decode metrics (detect GPU usage)
- [ ] Multi-threaded demuxing (SharedArrayBuffer)
- [ ] Incremental thumbnail updates (streaming UI)
- [ ] Custom codec implementations (WASM fallback)

## References

- [WebCodecs API Spec](https://www.w3.org/TR/webcodecs/)
- [MP4Box.js Documentation](https://github.com/gpac/mp4box.js)
- [Chrome WebCodecs Samples](https://github.com/GoogleChromeLabs/webcodecs-samples)
- [MDN VideoDecoder](https://developer.mozilla.org/en-US/docs/Web/API/VideoDecoder)

## Key Files

| File | Purpose |
|------|---------|
| `src/lib/video/mp4-demuxer.ts` | Streaming MP4 parser |
| `src/lib/video/webcodecs-capabilities.ts` | Feature detection |
| `src/workers/thumbnail-worker.ts` | Worker pipeline |
| `src/lib/video/webcodecs-processor.ts` | Main-thread processor |
| `src/types/mp4box.d.ts` | TypeScript declarations |
| `src/types/globals.d.ts` | WebCodecs type extensions |

---

**Status**: ✅ Production-ready
**Last Updated**: 2025-09-30
**Contributors**: AI Assistant
