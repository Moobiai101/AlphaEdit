/**
 * Global type definitions for AlphaEdit Web
 */

// Extend Window interface for video processing APIs
declare global {
  interface Window {
    VideoEncoder?: typeof VideoEncoder;
    VideoDecoder?: typeof VideoDecoder;
    AudioEncoder?: typeof AudioEncoder;
    AudioDecoder?: typeof AudioDecoder;
    VideoFrame?: typeof VideoFrame;
    AudioData?: typeof AudioData;
    EncodedVideoChunk?: typeof EncodedVideoChunk;
    EncodedAudioChunk?: typeof EncodedAudioChunk;
  }

  // WebCodecs API types (in case they're not available)
  var VideoEncoder: {
    new (config: any): VideoEncoder;
    isConfigSupported(config: any): Promise<{ supported: boolean }>;
  } | undefined;

  var VideoDecoder: {
    new (config: any): VideoDecoder;
    isConfigSupported(config: any): Promise<{ supported: boolean }>;
  } | undefined;

  var VideoFrame: {
    new (source: any, options?: any): VideoFrame;
  } | undefined;

  // For OffscreenCanvas if not available
  var OffscreenCanvas: {
    new (width: number, height: number): OffscreenCanvas;
  } | undefined;

  // ImageBitmap if not available
  var ImageBitmap: {
    prototype: ImageBitmap;
  } | undefined;

  var createImageBitmap: ((
    image: ImageBitmapSource,
    options?: ImageBitmapOptions
  ) => Promise<ImageBitmap>) | undefined;
}

// WebCodecs interfaces
interface VideoEncoder {
  configure(config: any): void;
  encode(frame: any, options?: any): void;
  flush(): Promise<void>;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
}

interface VideoDecoder {
  state: 'unconfigured' | 'configured' | 'closed';
  configure(config: any): void;
  decode(chunk: any): void;
  flush(): Promise<void>;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
}

interface VideoFrame {
  timestamp: number;
  codedWidth: number;
  codedHeight: number;
  displayWidth: number;
  displayHeight: number;
  close(): void;
}

// Module declarations
declare module '@ffmpeg/ffmpeg' {
  export class FFmpeg {
    on(event: string, callback: (data: any) => void): void;
    load(options?: any): Promise<void>;
    exec(args: string[]): Promise<void>;
    writeFile(name: string, data: Uint8Array | string): void;
    readFile(name: string): Uint8Array;
    deleteFile(name: string): void;
    listDir(path: string): Array<{ name: string; isDir: boolean }>;
    terminate(): Promise<void>;
  }
}

declare module '@ffmpeg/util' {
  export function fetchFile(file: File | Blob | string): Promise<Uint8Array>;
  export function toBlobURL(url: string, mimeType: string): Promise<string>;
}

export {};
