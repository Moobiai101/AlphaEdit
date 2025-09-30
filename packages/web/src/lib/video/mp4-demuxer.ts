// @ts-check
import type MP4Box from 'mp4box';
import { detectWebCodecsCapabilities, createVideoDecoderConfig } from './webcodecs-capabilities';

const MAX_SAMPLE_QUEUE_DEPTH = 120;
const DEFAULT_BATCH_SIZE = 60;

class SampleQueue {
  private queue: DemuxedSample[] = [];
  private pendingResolvers: Array<(value: void) => void> = [];
  private resolveDrain: (() => void) | null = null;
  private readonly maxDepth: number;

  constructor(maxDepth: number = MAX_SAMPLE_QUEUE_DEPTH) {
    this.maxDepth = maxDepth;
  }

  enqueue(samples: DemuxedSample[]): void {
    this.queue.push(...samples);
    if (this.pendingResolvers.length > 0) {
      const resolvers = [...this.pendingResolvers];
      this.pendingResolvers.length = 0;
      resolvers.forEach((resolve) => resolve());
    }
  }

  async dequeueBatch(maxItems: number): Promise<DemuxedSample[] | null> {
    while (this.queue.length === 0) {
      await new Promise<void>((resolve) => {
        this.pendingResolvers.push(resolve);
      });
    }

    const batch = this.queue.splice(0, maxItems);
    if (this.resolveDrain && this.queue.length < this.maxDepth) {
      this.resolveDrain();
      this.resolveDrain = null;
    }
    return batch;
  }

  async waitForCapacity(): Promise<void> {
    if (this.queue.length >= this.maxDepth) {
      await new Promise<void>((resolve) => {
        this.resolveDrain = resolve;
      });
    }
  }

  clear(): void {
    this.queue.length = 0;
    this.pendingResolvers.length = 0;
    this.resolveDrain = null;
  }

  get length(): number {
    return this.queue.length;
  }
}

export interface DemuxedSample {
  timestamp: number;
  duration: number;
  keyframe: boolean;
  data: ArrayBuffer;
  description?: MP4Box.SampleDescription;
}

export interface DemuxVideoTrack {
  id: number;
  codec: string;
  timescale: number;
  width: number;
  height: number;
  sampleDescription?: MP4Box.SampleDescription;
}

export interface DemuxInitSegment {
  track: DemuxVideoTrack;
  buffer: ArrayBuffer;
}

export interface DemuxBatch {
  init: DemuxInitSegment;
  samples: DemuxedSample[];
  metrics?: DemuxMetrics;
}

export interface DemuxMetrics {
  totalSamples: number;
  bytesProcessed: number;
  lastTimestamp?: number;
}

export interface DemuxerConfig {
  maxQueueSize?: number;
  batchSize?: number;
  enableMetrics?: boolean;
}

export class Mp4Demuxer {
  private mp4box: MP4Box.MP4File;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private offset = 0;
  private videoTrack: DemuxVideoTrack | null = null;
  private initSegment: ArrayBuffer | null = null;
  private sampleQueue: SampleQueue;
  private readiness: Promise<void> | null = null;
  private resolveReady: (() => void) | null = null;
  private closed = false;
  private readonly batchSize: number;
  private readonly metricsEnabled: boolean;
  private metrics: DemuxMetrics = { totalSamples: 0, bytesProcessed: 0 };

  constructor(config: DemuxerConfig = {}) {
    const mp4box = require('mp4box') as typeof MP4Box;
    this.mp4box = mp4box.createFile();
    this.setupCallbacks();

    const maxQueue = config.maxQueueSize ?? MAX_SAMPLE_QUEUE_DEPTH;
    this.batchSize = config.batchSize ?? DEFAULT_BATCH_SIZE;
    this.metricsEnabled = Boolean(config.enableMetrics);
    this.sampleQueue = new SampleQueue(maxQueue);
  }

  async open(blob: Blob): Promise<void> {
    if (this.closed) {
      throw new Error('Demuxer already closed');
    }
    if (!detectWebCodecsCapabilities().hasWebCodecs) {
      throw new Error('WebCodecs not supported');
    }

    const stream = blob.stream();
    this.reader = stream.getReader();
    this.readiness = new Promise<void>((resolve) => {
      this.resolveReady = resolve;
    });

    await this.pump();
  }

  async getNextBatch(): Promise<DemuxBatch | null> {
    await this.ensureReady();
    if (!this.initSegment) {
      await this.pump();
      if (!this.initSegment) {
        return null;
      }
    }

    const batch = await this.sampleQueue.dequeueBatch(this.batchSize);
    if (!batch || batch.length === 0) {
      return null;
    }

    const response: DemuxBatch = {
      init: {
        track: this.videoTrack!,
        buffer: this.initSegment,
      },
      samples: batch,
    };

    if (this.metricsEnabled) {
      response.metrics = { ...this.metrics };
    }

    return response;
  }

  private async ensureReady(): Promise<void> {
    if (this.readiness) {
      await this.readiness;
      this.readiness = null;
    }
  }

  private setupCallbacks(): void {
    this.mp4box.onReady = (info: MP4Box.Mp4Info) => {
      const video = info.tracks.find((track) => track.type === 'video');
      if (!video) {
        throw new Error('No video track found');
      }

      this.videoTrack = {
        id: video.id,
        codec: video.codec,
        timescale: video.timescale,
        width: video.video?.width ?? 0,
        height: video.video?.height ?? 0,
        sampleDescription: video.sampleDescriptions?.[0],
      };

      this.mp4box.setExtractionOptions(video.id, this, { nbSamples: this.batchSize, rapAlignement: true });
      this.mp4box.start();

      if (this.resolveReady) {
        this.resolveReady();
      }
    };

    this.mp4box.onSamples = (id: number, user: unknown, samples: MP4Box.Sample[]) => {
      if (!this.videoTrack || id !== this.videoTrack.id) {
        return;
      }

      const demuxed = samples.map((sample) => this.mapSample(sample));
      this.sampleQueue.enqueue(demuxed);
      const last = samples[samples.length - 1];
      this.mp4box.releaseUsedSamples(id, last.number + 1);
    };

    this.mp4box.onError = (error: unknown) => {
      console.error('MP4 demux error', error);
    };

    this.mp4box.onSegment = (id, user, buffer) => {
      if (!this.videoTrack || id !== this.videoTrack.id) return;
      this.initSegment = buffer;
    };
  }

  private mapSample(sample: MP4Box.Sample): DemuxedSample {
    if (!this.videoTrack) {
      throw new Error('Video track not initialized');
    }

    const timestamp = sample.cts / this.videoTrack.timescale;
    const duration = sample.duration / this.videoTrack.timescale;
    const data = cloneBuffer(sample.data);

    if (this.metricsEnabled) {
      this.metrics.totalSamples += 1;
      this.metrics.bytesProcessed += data.byteLength;
      this.metrics.lastTimestamp = timestamp;
    }

    return {
      timestamp,
      duration,
      keyframe: sample.is_sync,
      data,
      description: sample.description,
    };
  }

  private async pump(): Promise<void> {
    if (!this.reader) return;

    while (true) {
      const chunk = await this.reader.read();
      if (chunk.done) {
        this.mp4box.flush();
        return;
      }

      const { value } = chunk;
      await this.sampleQueue.waitForCapacity();

      const buffer = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      const mp4Buffer = buffer as MP4Box.ArrayBufferLike;
      mp4Buffer.fileStart = this.offset;
      this.offset += buffer.byteLength;

      this.mp4box.appendBuffer(mp4Buffer);

      if (this.videoTrack && this.sampleQueue.length > 0) {
        return;
      }
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.reader?.cancel();
    if (this.videoTrack) {
      this.mp4box.unsetExtractionOptions(this.videoTrack.id);
    }
    this.sampleQueue.clear();
  }
}

export async function createDemuxer(blob: Blob, config?: DemuxerConfig): Promise<Mp4Demuxer> {
  const demuxer = new Mp4Demuxer(config);
  await demuxer.open(blob);
  return demuxer;
}

export function cloneBuffer(source: ArrayBuffer | SharedArrayBuffer | ArrayBufferView): ArrayBuffer {
  let view: Uint8Array;

  if (source instanceof ArrayBuffer) {
    view = new Uint8Array(source);
  } else if (typeof SharedArrayBuffer !== 'undefined' && source instanceof SharedArrayBuffer) {
    view = new Uint8Array(source);
  } else {
    const bufferView = source as ArrayBufferView;
    view = new Uint8Array(bufferView.buffer, bufferView.byteOffset, bufferView.byteLength);
  }

  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer as ArrayBuffer;
}

export function buildVideoDecoderConfig(track: DemuxVideoTrack): VideoDecoderConfig | null {
  if (!track.codec) {
    return null;
  }

  const baseConfig = createVideoDecoderConfig(track.codec, {
    codedWidth: track.width,
    codedHeight: track.height,
  });

  const descriptionSource = track.sampleDescription?.avcC?.getData?.() ??
    track.sampleDescription?.hvcC?.getData?.() ??
    track.sampleDescription?.vpcC?.getData?.();

  if (descriptionSource) {
    baseConfig.description = cloneBuffer(descriptionSource as ArrayBuffer | SharedArrayBuffer | ArrayBufferView);
  }

  return baseConfig;
}

