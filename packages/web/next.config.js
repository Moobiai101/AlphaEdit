/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable experimental features for video processing
  experimental: {
    // Enable WebAssembly support
    webpackBuildWorker: true,
  },

  // Configure headers for FFmpeg.wasm and WebCodecs
  async headers() {
    return [
      {
        // Apply CORS and security headers to all routes
        source: '/(.*)',
        headers: [
          // Enable SharedArrayBuffer for FFmpeg.wasm
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
          {
            key: 'Cross-Origin-Embedder-Policy', 
            value: 'require-corp',
          },
          // Allow WebCodecs and related APIs
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), web-share=()',
          },
        ],
      },
      {
        // Specific headers for video processing pages
        source: '/editor',
        headers: [
          {
            key: 'Cross-Origin-Resource-Policy',
            value: 'cross-origin',
          },
        ],
      },
    ];
  },

  // Webpack configuration for video processing libraries
  webpack: (config, { dev, isServer }) => {
    // Configure FFmpeg.wasm
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      path: false,
      crypto: false,
    };

    // Handle WebAssembly files
    config.experiments = {
      ...config.experiments,
      asyncWebAssembly: true,
      layers: true,
    };

    // Configure worker support for video processing
    config.module.rules.push({
      test: /\.worker\.(js|ts)$/,
      use: {
        loader: 'worker-loader',
        options: {
          filename: 'static/[hash].worker.js',
          publicPath: '/_next/',
        },
      },
    });

    // Handle video file extensions
    config.module.rules.push({
      test: /\.(mp4|webm|ogg|mp3|wav|flac|aac)$/,
      use: {
        loader: 'file-loader',
        options: {
          publicPath: '/_next/static/media/',
          outputPath: 'static/media/',
        },
      },
    });

    // Optimize for production
    if (!dev && !isServer) {
      // Configure bundle splitting for video libraries
      config.optimization.splitChunks.cacheGroups = {
        ...config.optimization.splitChunks.cacheGroups,
        ffmpeg: {
          test: /[\\/]node_modules[\\/]@ffmpeg[\\/]/,
          name: 'ffmpeg',
          chunks: 'all',
          priority: 10,
        },
        video: {
          test: /[\\/]src[\\/]lib[\\/]video[\\/]/,
          name: 'video-processing',
          chunks: 'all',
          priority: 5,
        },
      };
    }

    return config;
  },

  // Enable static file serving for WebAssembly
  async rewrites() {
    return [
      {
        source: '/ffmpeg-core.js',
        destination: '/node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js',
      },
      {
        source: '/ffmpeg-core.wasm',
        destination: '/node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm',
      },
    ];
  },

  // Configure image optimization
  images: {
    domains: [],
    formats: ['image/webp', 'image/avif'],
  },

  // Enable source maps in development
  productionBrowserSourceMaps: false,

  // Configure output
  output: 'standalone',
  
  // Performance optimizations
  swcMinify: true,
  
  // Configure TypeScript
  typescript: {
    ignoreBuildErrors: false,
  },

  // Configure ESLint
  eslint: {
    ignoreDuringBuilds: false,
  },

  // Configure redirects for better UX
  async redirects() {
    return [
      {
        source: '/',
        destination: '/projects',
        permanent: false,
        has: [
          {
            type: 'query',
            key: 'redirect',
            value: 'editor',
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
