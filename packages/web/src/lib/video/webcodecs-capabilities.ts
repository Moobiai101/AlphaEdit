import { VIDEO_CONSTANTS, WEBCODECS_SUPPORT } from '@alphaedit/shared/constants/video';
import type { VideoProcessingCapabilities } from '@alphaedit/shared/types/video';

export interface VideoDecoderConfigSupport {
  codec: string;
  supported: boolean;
  config?: VideoDecoderConfig;
  error?: unknown;
}

const DEFAULT_DECODER_CONFIGS: readonly VideoDecoderConfig[] = WEBCODECS_SUPPORT.PREFERRED_VIDEO_CODECS.map(
  (codec) => ({
    codec,
    optimizeForLatency: true,
  })
);

export function detectWebCodecsCapabilities(): VideoProcessingCapabilities {
  const hasWebCodecs = WEBCODECS_SUPPORT.FEATURES.every((feature) => feature in globalThis);

  return {
    hasWebCodecs,
    hasFFmpeg: false,
    maxFileSize: VIDEO_CONSTANTS.MAX_MOBILE_FILE_SIZE,
    supportedFormats: hasWebCodecs ? ['mp4', 'webm'] : [],
    supportedCodecs: hasWebCodecs ? [...WEBCODECS_SUPPORT.PREFERRED_VIDEO_CODECS] : [],
    hardwareAcceleration: hasWebCodecs,
    estimatedPerformance: hasWebCodecs ? 'high' : 'low',
  };
}

export async function probeVideoDecoderSupport(
  configs: readonly VideoDecoderConfig[] = DEFAULT_DECODER_CONFIGS
): Promise<VideoDecoderConfigSupport[]> {
  if (!('VideoDecoder' in globalThis)) {
    return configs.map((config) => ({ codec: config.codec, supported: false }));
  }

  const results: VideoDecoderConfigSupport[] = [];
  for (const config of configs) {
    try {
      const support = await VideoDecoder.isConfigSupported(config);
      const supported = Boolean(support.supported);
      results.push({ codec: config.codec, supported, config: support.config });
    } catch (error) {
      results.push({ codec: config.codec, supported: false, error });
    }
  }

  return results;
}

export function createVideoDecoderConfig(codec: string, overrides?: Partial<VideoDecoderConfig>): VideoDecoderConfig {
  return {
    codec,
    optimizeForLatency: true,
    ...overrides,
  };
}

export function isWebCodecsSupported(): boolean {
  return WEBCODECS_SUPPORT.FEATURES.every((feature) => feature in globalThis);
}

