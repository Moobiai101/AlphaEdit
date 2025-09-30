declare module 'mp4box' {
  namespace MP4Box {
    interface ArrayBufferLike extends ArrayBuffer {
      fileStart: number;
    }

    interface SampleDescription {
      type: string;
      data?: ArrayBufferLike;
      avcC?: {
        getData(): ArrayBufferLike;
      };
      hvcC?: {
        getData(): ArrayBufferLike;
      };
      vpcC?: {
        getData(): ArrayBufferLike;
      };
    }

    interface Sample {
      number: number;
      track_id: number;
      is_sync: boolean;
      is_rap?: boolean;
      dts: number;
      cts: number;
      duration: number;
      size: number;
      timescale: number;
      data: Uint8Array;
      description?: SampleDescription;
    }

    interface Track {
      id: number;
      type: string;
      codec: string;
      bitrate?: number;
      duration?: number;
      timescale: number;
      language?: string;
      nb_samples?: number;
      video?: {
        width: number;
        height: number;
      };
      audio?: {
        sample_rate: number;
        channel_count: number;
      };
      samples?: Sample[];
      sampleDescriptions?: SampleDescription[];
    }

    interface SegmentInitialization {
      id: number;
      user: unknown;
      buffer: ArrayBuffer;
      sampleNumber: number;
      last: boolean;
    }

    interface Mp4Info {
      duration?: number;
      timescale?: number;
      fragment_duration?: number;
      isFragmented?: boolean;
      hasIOD?: boolean;
      created?: Date;
      partBrands?: string[];
      tracks: Track[];
    }

    interface MP4File {
      appendBuffer(buffer: ArrayBufferLike, endOfFile?: boolean): void;
      flush(): void;
      setExtractionOptions(
        trackId: number,
        user: unknown,
        options?: { nbSamples?: number; rapAlignement?: boolean }
      ): void;
      unsetExtractionOptions(trackId: number): void;
      setSegmentOptions(
        trackId: number,
        user: unknown,
        options?: { nbSamples?: number; rapAlignement?: boolean }
      ): void;
      unsetSegmentOptions(trackId: number): void;
      initializeSegmentation(): SegmentInitialization[];
      start(): void;
      stop(): void;
      seek(time: number, useRap?: boolean): number;
      releaseUsedSamples(trackId: number, sampleNumber: number): void;
      getInfo(): Mp4Info;
      onReady?: (info: Mp4Info) => void;
      onError?: (error: unknown) => void;
      onSamples?: (trackId: number, user: unknown, samples: Sample[]) => void;
      onSegment?: (
        trackId: number,
        user: unknown,
        buffer: ArrayBuffer,
        sampleNumber: number,
        last: boolean
      ) => void;
      onMoovStart?: () => void;
      onMoovEnd?: () => void;
      onSidx?: (...args: unknown[]) => void;
      destroy(): void;
    }

    function createFile(): MP4File;
  }

  export = MP4Box;
}
