/**
 * Type definitions for FFmpeg.wasm
 */

declare module '@ffmpeg/ffmpeg' {
  interface FFmpegProgressData {
    ratio: number;
    time: number;
  }

  interface FFmpegLoadOptions {
    coreURL?: string;
    wasmURL?: string;
    workerURL?: string;
  }

  interface FFmpegFileInfo {
    name: string;
    isDir: boolean;
  }

  export class FFmpeg {
    constructor();
    
    on(event: 'progress', callback: (data: FFmpegProgressData) => void): void;
    on(event: 'log', callback: (data: { type: string; message: string }) => void): void;
    on(event: string, callback: (data: any) => void): void;
    
    load(options?: FFmpegLoadOptions): Promise<void>;
    exec(args: string[]): Promise<void>;
    writeFile(name: string, data: Uint8Array | ArrayBuffer | string): void;
    readFile(name: string): Uint8Array;
    deleteFile(name: string): void;
    listDir(path: string): FFmpegFileInfo[];
    terminate(): Promise<void>;
  }
}

declare module '@ffmpeg/util' {
  export function fetchFile(file: File | Blob | string | ArrayBuffer): Promise<Uint8Array>;
  export function toBlobURL(url: string, mimeType: string): Promise<string>;
}
