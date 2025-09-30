/**
 * Android SQLite Database Manager for AlphaEdit
 * 
 * Implements the same data structures as the web IndexedDB implementation
 * but using SQLite for native Android storage performance
 */

import SQLite from 'react-native-sqlite-storage';
import { 
  MediaAsset, 
  ProjectCache, 
  ThumbnailData, 
  WaveformData, 
  ProcessedChunk, 
  AutoSaveData,
  StorageError 
} from '@alphaedit/shared/types/storage';
import { 
  STORAGE_CONSTANTS, 
  STORAGE_ERRORS 
} from '@alphaedit/shared/constants/storage';
import { createStorageError } from '@alphaedit/shared/utils/storage-utils';

// Enable debugging in development
SQLite.DEBUG(true);
SQLite.enablePromise(true);

export class DatabaseManager {
  private db: SQLite.SQLiteDatabase | null = null;
  private isInitialized = false;

  /**
   * Initialize the SQLite database with the schema
   */
  async initialize(): Promise<void> {
    if (this.isInitialized && this.db) {
      return;
    }

    try {
      this.db = await SQLite.openDatabase({
        name: STORAGE_CONSTANTS.ANDROID_DB_NAME,
        location: 'default',
        createFromLocation: '~alphaedit_db.db'
      });

      await this.createTables();
      await this.createIndexes();
      
      this.isInitialized = true;
      console.log('Database initialized successfully');
    } catch (error) {
      console.error('Failed to initialize database:', error);
      throw createStorageError(
        STORAGE_ERRORS.DB_OPEN_FAILED,
        'Failed to initialize SQLite database',
        'initialize',
        true,
        error
      );
    }
  }

  /**
   * Create all required tables matching the IndexedDB schema and Supabase schema
   * Includes timeline, AI, and complex editing features
   */
  private async createTables(): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const createTableStatements = [
      // Media Assets table
      `CREATE TABLE IF NOT EXISTS media_assets (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        original_name TEXT NOT NULL,
        file_type TEXT NOT NULL CHECK (file_type IN ('video', 'audio', 'image')),
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        duration REAL,
        width INTEGER,
        height INTEGER,
        local_path TEXT NOT NULL,
        cloud_url TEXT,
        thumbnail_path TEXT,
        waveform_data BLOB,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL CHECK (sync_status IN ('synced', 'pending', 'syncing', 'conflict', 'failed', 'local_only')),
        metadata TEXT
      )`,

      // Project Cache table
      `CREATE TABLE IF NOT EXISTS project_cache (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        data TEXT NOT NULL,
        last_sync TEXT NOT NULL,
        sync_status TEXT NOT NULL CHECK (sync_status IN ('synced', 'pending', 'syncing', 'conflict', 'failed', 'local_only')),
        version INTEGER NOT NULL,
        checksum TEXT NOT NULL
      )`,

      // Timeline Tracks table (Complex editing feature)
      `CREATE TABLE IF NOT EXISTS timeline_tracks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        track_name TEXT NOT NULL DEFAULT 'Track',
        track_type TEXT NOT NULL CHECK (track_type IN ('video', 'audio', 'text', 'overlay', 'effect', 'adjustment')),
        track_order INTEGER NOT NULL,
        is_visible BOOLEAN DEFAULT TRUE,
        is_locked BOOLEAN DEFAULT FALSE,
        is_muted BOOLEAN DEFAULT FALSE,
        is_solo BOOLEAN DEFAULT FALSE,
        height INTEGER DEFAULT 80,
        color TEXT DEFAULT '#4A90E2',
        volume REAL DEFAULT 1.0,
        pan REAL DEFAULT 0.0,
        audio_effects TEXT DEFAULT '[]',
        send_levels TEXT DEFAULT '{}',
        settings TEXT DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // Timeline Clips table (Complex editing feature)
      `CREATE TABLE IF NOT EXISTS timeline_clips (
        id TEXT PRIMARY KEY,
        track_id TEXT NOT NULL,
        media_asset_id TEXT,
        start_time_ms INTEGER NOT NULL,
        end_time_ms INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        source_start_ms INTEGER DEFAULT 0,
        source_end_ms INTEGER,
        position_x REAL DEFAULT 0.0,
        position_y REAL DEFAULT 0.0,
        scale_x REAL DEFAULT 1.0,
        scale_y REAL DEFAULT 1.0,
        rotation REAL DEFAULT 0.0,
        anchor_x REAL DEFAULT 0.5,
        anchor_y REAL DEFAULT 0.5,
        opacity REAL DEFAULT 1.0,
        blend_mode TEXT DEFAULT 'normal',
        crop_left REAL DEFAULT 0.0,
        crop_right REAL DEFAULT 0.0,
        crop_top REAL DEFAULT 0.0,
        crop_bottom REAL DEFAULT 0.0,
        volume REAL DEFAULT 1.0,
        fade_in_ms INTEGER DEFAULT 0,
        fade_out_ms INTEGER DEFAULT 0,
        audio_offset_ms INTEGER DEFAULT 0,
        speed REAL DEFAULT 1.0,
        is_reversed BOOLEAN DEFAULT FALSE,
        time_remapping TEXT,
        is_enabled BOOLEAN DEFAULT TRUE,
        is_locked BOOLEAN DEFAULT FALSE,
        clip_name TEXT,
        color TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (track_id) REFERENCES timeline_tracks (id) ON DELETE CASCADE,
        FOREIGN KEY (media_asset_id) REFERENCES media_assets (id) ON DELETE SET NULL
      )`,

      // Keyframes table (Complex editing feature)
      `CREATE TABLE IF NOT EXISTS keyframes (
        id TEXT PRIMARY KEY,
        clip_id TEXT NOT NULL,
        property TEXT NOT NULL,
        time_ms INTEGER NOT NULL,
        value REAL NOT NULL,
        easing_type TEXT DEFAULT 'linear',
        easing_params TEXT,
        hold_interpolation BOOLEAN DEFAULT FALSE,
        keyframe_type TEXT DEFAULT 'smooth',
        created_at TEXT NOT NULL,
        FOREIGN KEY (clip_id) REFERENCES timeline_clips (id) ON DELETE CASCADE,
        UNIQUE(clip_id, property, time_ms)
      )`,

      // Clip Effects table (Complex editing feature)
      `CREATE TABLE IF NOT EXISTS clip_effects (
        id TEXT PRIMARY KEY,
        clip_id TEXT NOT NULL,
        effect_type TEXT NOT NULL,
        effect_name TEXT NOT NULL,
        effect_category TEXT,
        effect_version TEXT DEFAULT 'v1.0',
        parameters TEXT NOT NULL DEFAULT '{}',
        is_enabled BOOLEAN DEFAULT TRUE,
        effect_order INTEGER DEFAULT 0,
        animated_parameters TEXT DEFAULT '{}',
        preset_name TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (clip_id) REFERENCES timeline_clips (id) ON DELETE CASCADE
      )`,

      // Transitions table (Complex editing feature)
      `CREATE TABLE IF NOT EXISTS transitions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        transition_type TEXT NOT NULL,
        transition_name TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        parameters TEXT DEFAULT '{}',
        is_enabled BOOLEAN DEFAULT TRUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // Text Elements table (Complex editing feature)
      `CREATE TABLE IF NOT EXISTS text_elements (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        text_content TEXT NOT NULL,
        font_family TEXT DEFAULT 'Arial',
        font_size REAL DEFAULT 24.0,
        font_weight TEXT DEFAULT 'normal',
        font_style TEXT DEFAULT 'normal',
        text_color TEXT DEFAULT '#FFFFFF',
        background_color TEXT,
        position_x REAL DEFAULT 0.0,
        position_y REAL DEFAULT 0.0,
        width REAL,
        height REAL,
        rotation REAL DEFAULT 0.0,
        opacity REAL DEFAULT 1.0,
        alignment TEXT DEFAULT 'center',
        line_height REAL DEFAULT 1.2,
        letter_spacing REAL DEFAULT 0.0,
        text_shadow TEXT,
        stroke_color TEXT,
        stroke_width REAL DEFAULT 0.0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // AI Generations table (AI editing feature)
      `CREATE TABLE IF NOT EXISTS ai_generations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        generation_type TEXT NOT NULL,
        input_prompt TEXT,
        input_data TEXT,
        ai_service TEXT NOT NULL,
        model_used TEXT,
        api_version TEXT DEFAULT 'v1',
        output_data TEXT,
        output_files TEXT,
        confidence_score REAL,
        status TEXT DEFAULT 'pending',
        progress INTEGER DEFAULT 0,
        error_message TEXT,
        error_code TEXT,
        processing_time_ms INTEGER,
        tokens_used INTEGER,
        compute_units INTEGER,
        cost_credits INTEGER DEFAULT 0,
        user_rating INTEGER,
        user_feedback TEXT,
        was_applied BOOLEAN DEFAULT FALSE,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        expires_at TEXT
      )`,

      // Thumbnails table
      `CREATE TABLE IF NOT EXISTS thumbnails (
        id TEXT PRIMARY KEY,
        clip_id TEXT NOT NULL,
        media_asset_id TEXT NOT NULL,
        timestamp REAL NOT NULL,
        blob_path TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (media_asset_id) REFERENCES media_assets (id) ON DELETE CASCADE
      )`,

      // Waveforms table
      `CREATE TABLE IF NOT EXISTS waveforms (
        id TEXT PRIMARY KEY,
        media_asset_id TEXT NOT NULL,
        sample_rate INTEGER NOT NULL,
        channels INTEGER NOT NULL,
        data_path TEXT NOT NULL,
        peaks TEXT NOT NULL,
        duration REAL NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (media_asset_id) REFERENCES media_assets (id) ON DELETE CASCADE
      )`,

      // Processed Chunks table
      `CREATE TABLE IF NOT EXISTS processed_chunks (
        id TEXT PRIMARY KEY,
        media_asset_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        start_time REAL NOT NULL,
        end_time REAL NOT NULL,
        blob_path TEXT NOT NULL,
        processing_status TEXT NOT NULL CHECK (processing_status IN ('pending', 'processing', 'completed', 'failed')),
        created_at TEXT NOT NULL,
        FOREIGN KEY (media_asset_id) REFERENCES media_assets (id) ON DELETE CASCADE
      )`,

      // Auto Saves table
      `CREATE TABLE IF NOT EXISTS auto_saves (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        data TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        trigger_type TEXT NOT NULL CHECK (trigger_type IN ('timer', 'user_action', 'before_exit')),
        changes_since_last_save TEXT
      )`
    ];

    for (const statement of createTableStatements) {
      await this.db.executeSql(statement);
    }
  }

  /**
   * Create indexes for performance optimization
   */
  private async createIndexes(): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const indexStatements = [
      // Media assets indexes
      'CREATE INDEX IF NOT EXISTS idx_media_assets_project_id ON media_assets (project_id)',
      'CREATE INDEX IF NOT EXISTS idx_media_assets_file_type ON media_assets (file_type)',
      'CREATE INDEX IF NOT EXISTS idx_media_assets_sync_status ON media_assets (sync_status)',
      'CREATE INDEX IF NOT EXISTS idx_media_assets_created_at ON media_assets (created_at)',
      
      // Project cache indexes
      'CREATE INDEX IF NOT EXISTS idx_project_cache_project_id ON project_cache (project_id)',
      'CREATE INDEX IF NOT EXISTS idx_project_cache_last_sync ON project_cache (last_sync)',
      
      // Timeline tracks indexes
      'CREATE INDEX IF NOT EXISTS idx_timeline_tracks_project_id ON timeline_tracks (project_id, track_order)',
      'CREATE INDEX IF NOT EXISTS idx_timeline_tracks_type ON timeline_tracks (track_type)',
      
      // Timeline clips indexes
      'CREATE INDEX IF NOT EXISTS idx_timeline_clips_track_id ON timeline_clips (track_id)',
      'CREATE INDEX IF NOT EXISTS idx_timeline_clips_time_range ON timeline_clips (start_time_ms, end_time_ms)',
      'CREATE INDEX IF NOT EXISTS idx_timeline_clips_media_asset ON timeline_clips (media_asset_id)',
      
      // Keyframes indexes
      'CREATE INDEX IF NOT EXISTS idx_keyframes_clip_property ON keyframes (clip_id, property)',
      'CREATE INDEX IF NOT EXISTS idx_keyframes_time ON keyframes (clip_id, time_ms)',
      
      // Clip effects indexes
      'CREATE INDEX IF NOT EXISTS idx_clip_effects_clip_id ON clip_effects (clip_id, effect_order)',
      'CREATE INDEX IF NOT EXISTS idx_clip_effects_type ON clip_effects (effect_type)',
      
      // Transitions indexes
      'CREATE INDEX IF NOT EXISTS idx_transitions_project_id ON transitions (project_id)',
      'CREATE INDEX IF NOT EXISTS idx_transitions_type ON transitions (transition_type)',
      
      // Text elements indexes
      'CREATE INDEX IF NOT EXISTS idx_text_elements_project_id ON text_elements (project_id)',
      
      // AI generations indexes
      'CREATE INDEX IF NOT EXISTS idx_ai_generations_project_id ON ai_generations (project_id)',
      'CREATE INDEX IF NOT EXISTS idx_ai_generations_type ON ai_generations (generation_type)',
      'CREATE INDEX IF NOT EXISTS idx_ai_generations_status ON ai_generations (status)',
      
      // Thumbnails indexes
      'CREATE INDEX IF NOT EXISTS idx_thumbnails_media_asset_id ON thumbnails (media_asset_id)',
      'CREATE INDEX IF NOT EXISTS idx_thumbnails_timestamp ON thumbnails (timestamp)',
      
      // Waveforms indexes
      'CREATE INDEX IF NOT EXISTS idx_waveforms_media_asset_id ON waveforms (media_asset_id)',
      
      // Processed chunks indexes
      'CREATE INDEX IF NOT EXISTS idx_processed_chunks_media_asset_id ON processed_chunks (media_asset_id)',
      
      // Auto saves indexes
      'CREATE INDEX IF NOT EXISTS idx_auto_saves_project_id ON auto_saves (project_id)',
      'CREATE INDEX IF NOT EXISTS idx_auto_saves_timestamp ON auto_saves (timestamp)'
    ];

    for (const statement of indexStatements) {
      await this.db.executeSql(statement);
    }
  }

  /**
   * Insert media asset record
   */
  async insertMediaAsset(asset: MediaAsset): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      INSERT INTO media_assets (
        id, project_id, file_name, original_name, file_type, mime_type, file_size,
        duration, width, height, local_path, cloud_url, thumbnail_path, waveform_data,
        created_at, updated_at, sync_status, metadata
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      asset.id,
      asset.projectId,
      asset.fileName,
      asset.originalName,
      asset.fileType,
      asset.mimeType,
      asset.fileSize,
      asset.duration || null,
      asset.width || null,
      asset.height || null,
      asset.localPath,
      asset.cloudUrl || null,
      asset.thumbnailPath || null,
      asset.waveformData ? JSON.stringify(Array.from(asset.waveformData)) : null,
      asset.createdAt.toISOString(),
      asset.updatedAt.toISOString(),
      asset.syncStatus,
      JSON.stringify(asset.metadata || {})
    ];

    await this.db.executeSql(sql, params);
  }

  /**
   * Get media asset by ID
   */
  async getMediaAsset(id: string): Promise<MediaAsset | null> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'SELECT * FROM media_assets WHERE id = ?';
    const result = await this.db.executeSql(sql, [id]);

    if (result[0].rows.length === 0) {
      return null;
    }

    const row = result[0].rows.item(0);
    return this.mapRowToMediaAsset(row);
  }

  /**
   * Update media asset
   */
  async updateMediaAsset(asset: MediaAsset): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      UPDATE media_assets SET
        project_id = ?, file_name = ?, original_name = ?, file_type = ?, mime_type = ?,
        file_size = ?, duration = ?, width = ?, height = ?, local_path = ?, cloud_url = ?,
        thumbnail_path = ?, waveform_data = ?, updated_at = ?, sync_status = ?, metadata = ?
      WHERE id = ?
    `;

    const params = [
      asset.projectId,
      asset.fileName,
      asset.originalName,
      asset.fileType,
      asset.mimeType,
      asset.fileSize,
      asset.duration || null,
      asset.width || null,
      asset.height || null,
      asset.localPath,
      asset.cloudUrl || null,
      asset.thumbnailPath || null,
      asset.waveformData ? JSON.stringify(Array.from(asset.waveformData)) : null,
      asset.updatedAt.toISOString(),
      asset.syncStatus,
      JSON.stringify(asset.metadata || {}),
      asset.id
    ];

    await this.db.executeSql(sql, params);
  }

  /**
   * Delete media asset
   */
  async deleteMediaAsset(id: string): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'DELETE FROM media_assets WHERE id = ?';
    await this.db.executeSql(sql, [id]);
  }

  /**
   * List media assets with optional project filtering
   */
  async listMediaAssets(projectId?: string): Promise<MediaAsset[]> {
    if (!this.db) throw new Error('Database not initialized');

    let sql = 'SELECT * FROM media_assets';
    const params: any[] = [];

    if (projectId) {
      sql += ' WHERE project_id = ?';
      params.push(projectId);
    }

    sql += ' ORDER BY created_at DESC';

    const result = await this.db.executeSql(sql, params);
    const assets: MediaAsset[] = [];

    for (let i = 0; i < result[0].rows.length; i++) {
      const row = result[0].rows.item(i);
      assets.push(this.mapRowToMediaAsset(row));
    }

    return assets;
  }

  /**
   * Insert project cache
   */
  async insertProjectCache(project: ProjectCache): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      INSERT INTO project_cache (id, project_id, data, last_sync, sync_status, version, checksum)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      project.id,
      project.projectId,
      JSON.stringify(project.data),
      project.lastSync.toISOString(),
      project.syncStatus,
      project.version,
      project.checksum
    ];

    await this.db.executeSql(sql, params);
  }

  /**
   * Get project cache by ID
   */
  async getProjectCache(id: string): Promise<ProjectCache | null> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'SELECT * FROM project_cache WHERE id = ?';
    const result = await this.db.executeSql(sql, [id]);

    if (result[0].rows.length === 0) {
      return null;
    }

    const row = result[0].rows.item(0);
    return {
      id: row.id,
      projectId: row.project_id,
      data: JSON.parse(row.data),
      lastSync: new Date(row.last_sync),
      syncStatus: row.sync_status,
      version: row.version,
      checksum: row.checksum
    };
  }

  /**
   * Update project cache
   */
  async updateProjectCache(project: ProjectCache): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      UPDATE project_cache SET
        project_id = ?, data = ?, last_sync = ?, sync_status = ?, version = ?, checksum = ?
      WHERE id = ?
    `;

    const params = [
      project.projectId,
      JSON.stringify(project.data),
      project.lastSync.toISOString(),
      project.syncStatus,
      project.version,
      project.checksum,
      project.id
    ];

    await this.db.executeSql(sql, params);
  }

  /**
   * Delete project cache
   */
  async deleteProjectCache(id: string): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'DELETE FROM project_cache WHERE id = ?';
    await this.db.executeSql(sql, [id]);
  }

  /**
   * List all projects
   */
  async listProjectCache(): Promise<ProjectCache[]> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'SELECT * FROM project_cache ORDER BY last_sync DESC';
    const result = await this.db.executeSql(sql);
    const projects: ProjectCache[] = [];

    for (let i = 0; i < result[0].rows.length; i++) {
      const row = result[0].rows.item(i);
      projects.push({
        id: row.id,
        projectId: row.project_id,
        data: JSON.parse(row.data),
        lastSync: new Date(row.last_sync),
        syncStatus: row.sync_status,
        version: row.version,
        checksum: row.checksum
      });
    }

    return projects;
  }

  /**
   * Transaction support for batch operations
   */
  async executeTransaction<T>(operations: (db: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
    if (!this.db) throw new Error('Database not initialized');

    return await this.db.transaction(async (tx: any) => {
      return await operations(tx as any);
    });
  }

  /**
   * Close database connection
   */
  async close(): Promise<void> {
    if (this.db) {
      await this.db.close();
      this.db = null;
      this.isInitialized = false;
    }
  }

  // Timeline Tracks Operations
  async insertTimelineTrack(track: any): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      INSERT INTO timeline_tracks (
        id, project_id, track_name, track_type, track_order, is_visible, is_locked,
        is_muted, is_solo, height, color, volume, pan, audio_effects, send_levels,
        settings, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      track.id,
      track.projectId,
      track.trackName,
      track.trackType,
      track.trackOrder,
      track.isVisible ? 1 : 0,
      track.isLocked ? 1 : 0,
      track.isMuted ? 1 : 0,
      track.isSolo ? 1 : 0,
      track.height,
      track.color,
      track.volume,
      track.pan,
      JSON.stringify(track.audioEffects || []),
      JSON.stringify(track.sendLevels || {}),
      JSON.stringify(track.settings || {}),
      new Date().toISOString(),
      new Date().toISOString()
    ];

    await this.db.executeSql(sql, params);
  }

  async getTimelineTracks(projectId: string): Promise<any[]> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'SELECT * FROM timeline_tracks WHERE project_id = ? ORDER BY track_order';
    const result = await this.db.executeSql(sql, [projectId]);

    const tracks = [];
    for (let i = 0; i < result[0].rows.length; i++) {
      const row = result[0].rows.item(i);
      tracks.push({
        id: row.id,
        projectId: row.project_id,
        trackName: row.track_name,
        trackType: row.track_type,
        trackOrder: row.track_order,
        isVisible: Boolean(row.is_visible),
        isLocked: Boolean(row.is_locked),
        isMuted: Boolean(row.is_muted),
        isSolo: Boolean(row.is_solo),
        height: row.height,
        color: row.color,
        volume: row.volume,
        pan: row.pan,
        audioEffects: JSON.parse(row.audio_effects || '[]'),
        sendLevels: JSON.parse(row.send_levels || '{}'),
        settings: JSON.parse(row.settings || '{}'),
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at)
      });
    }

    return tracks;
  }

  // Timeline Clips Operations
  async insertTimelineClip(clip: any): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      INSERT INTO timeline_clips (
        id, track_id, media_asset_id, start_time_ms, end_time_ms, duration_ms,
        source_start_ms, source_end_ms, position_x, position_y, scale_x, scale_y,
        rotation, anchor_x, anchor_y, opacity, blend_mode, crop_left, crop_right,
        crop_top, crop_bottom, volume, fade_in_ms, fade_out_ms, audio_offset_ms,
        speed, is_reversed, time_remapping, is_enabled, is_locked, clip_name,
        color, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      clip.id,
      clip.trackId,
      clip.mediaAssetId,
      clip.startTimeMs,
      clip.endTimeMs,
      clip.durationMs,
      clip.sourceStartMs || 0,
      clip.sourceEndMs,
      clip.positionX || 0.0,
      clip.positionY || 0.0,
      clip.scaleX || 1.0,
      clip.scaleY || 1.0,
      clip.rotation || 0.0,
      clip.anchorX || 0.5,
      clip.anchorY || 0.5,
      clip.opacity || 1.0,
      clip.blendMode || 'normal',
      clip.cropLeft || 0.0,
      clip.cropRight || 0.0,
      clip.cropTop || 0.0,
      clip.cropBottom || 0.0,
      clip.volume || 1.0,
      clip.fadeInMs || 0,
      clip.fadeOutMs || 0,
      clip.audioOffsetMs || 0,
      clip.speed || 1.0,
      clip.isReversed ? 1 : 0,
      clip.timeRemapping ? JSON.stringify(clip.timeRemapping) : null,
      clip.isEnabled ? 1 : 0,
      clip.isLocked ? 1 : 0,
      clip.clipName,
      clip.color,
      clip.notes,
      new Date().toISOString(),
      new Date().toISOString()
    ];

    await this.db.executeSql(sql, params);
  }

  async getTimelineClips(trackId: string): Promise<any[]> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'SELECT * FROM timeline_clips WHERE track_id = ? ORDER BY start_time_ms';
    const result = await this.db.executeSql(sql, [trackId]);

    const clips = [];
    for (let i = 0; i < result[0].rows.length; i++) {
      const row = result[0].rows.item(i);
      clips.push({
        id: row.id,
        trackId: row.track_id,
        mediaAssetId: row.media_asset_id,
        startTimeMs: row.start_time_ms,
        endTimeMs: row.end_time_ms,
        durationMs: row.duration_ms,
        sourceStartMs: row.source_start_ms,
        sourceEndMs: row.source_end_ms,
        positionX: row.position_x,
        positionY: row.position_y,
        scaleX: row.scale_x,
        scaleY: row.scale_y,
        rotation: row.rotation,
        anchorX: row.anchor_x,
        anchorY: row.anchor_y,
        opacity: row.opacity,
        blendMode: row.blend_mode,
        cropLeft: row.crop_left,
        cropRight: row.crop_right,
        cropTop: row.crop_top,
        cropBottom: row.crop_bottom,
        volume: row.volume,
        fadeInMs: row.fade_in_ms,
        fadeOutMs: row.fade_out_ms,
        audioOffsetMs: row.audio_offset_ms,
        speed: row.speed,
        isReversed: Boolean(row.is_reversed),
        timeRemapping: row.time_remapping ? JSON.parse(row.time_remapping) : null,
        isEnabled: Boolean(row.is_enabled),
        isLocked: Boolean(row.is_locked),
        clipName: row.clip_name,
        color: row.color,
        notes: row.notes,
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at)
      });
    }

    return clips;
  }

  // Keyframes Operations
  async insertKeyframe(keyframe: any): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      INSERT INTO keyframes (
        id, clip_id, property, time_ms, value, easing_type, easing_params,
        hold_interpolation, keyframe_type, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      keyframe.id,
      keyframe.clipId,
      keyframe.property,
      keyframe.timeMs,
      keyframe.value,
      keyframe.easingType || 'linear',
      keyframe.easingParams ? JSON.stringify(keyframe.easingParams) : null,
      keyframe.holdInterpolation ? 1 : 0,
      keyframe.keyframeType || 'smooth',
      new Date().toISOString()
    ];

    await this.db.executeSql(sql, params);
  }

  async getKeyframes(clipId: string): Promise<any[]> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'SELECT * FROM keyframes WHERE clip_id = ? ORDER BY time_ms';
    const result = await this.db.executeSql(sql, [clipId]);

    const keyframes = [];
    for (let i = 0; i < result[0].rows.length; i++) {
      const row = result[0].rows.item(i);
      keyframes.push({
        id: row.id,
        clipId: row.clip_id,
        property: row.property,
        timeMs: row.time_ms,
        value: row.value,
        easingType: row.easing_type,
        easingParams: row.easing_params ? JSON.parse(row.easing_params) : null,
        holdInterpolation: Boolean(row.hold_interpolation),
        keyframeType: row.keyframe_type,
        createdAt: new Date(row.created_at)
      });
    }

    return keyframes;
  }

  // AI Generations Operations
  async insertAIGeneration(generation: any): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = `
      INSERT INTO ai_generations (
        id, project_id, generation_type, input_prompt, input_data, ai_service,
        model_used, api_version, output_data, output_files, confidence_score,
        status, progress, error_message, error_code, processing_time_ms,
        tokens_used, compute_units, cost_credits, user_rating, user_feedback,
        was_applied, created_at, completed_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      generation.id,
      generation.projectId,
      generation.generationType,
      generation.inputPrompt,
      generation.inputData ? JSON.stringify(generation.inputData) : null,
      generation.aiService,
      generation.modelUsed,
      generation.apiVersion || 'v1',
      generation.outputData ? JSON.stringify(generation.outputData) : null,
      generation.outputFiles ? JSON.stringify(generation.outputFiles) : null,
      generation.confidenceScore,
      generation.status || 'pending',
      generation.progress || 0,
      generation.errorMessage,
      generation.errorCode,
      generation.processingTimeMs,
      generation.tokensUsed,
      generation.computeUnits,
      generation.costCredits || 0,
      generation.userRating,
      generation.userFeedback,
      generation.wasApplied ? 1 : 0,
      new Date().toISOString(),
      generation.completedAt ? new Date(generation.completedAt).toISOString() : null,
      generation.expiresAt ? new Date(generation.expiresAt).toISOString() : null
    ];

    await this.db.executeSql(sql, params);
  }

  async getAIGenerations(projectId: string): Promise<any[]> {
    if (!this.db) throw new Error('Database not initialized');

    const sql = 'SELECT * FROM ai_generations WHERE project_id = ? ORDER BY created_at DESC';
    const result = await this.db.executeSql(sql, [projectId]);

    const generations = [];
    for (let i = 0; i < result[0].rows.length; i++) {
      const row = result[0].rows.item(i);
      generations.push({
        id: row.id,
        projectId: row.project_id,
        generationType: row.generation_type,
        inputPrompt: row.input_prompt,
        inputData: row.input_data ? JSON.parse(row.input_data) : null,
        aiService: row.ai_service,
        modelUsed: row.model_used,
        apiVersion: row.api_version,
        outputData: row.output_data ? JSON.parse(row.output_data) : null,
        outputFiles: row.output_files ? JSON.parse(row.output_files) : null,
        confidenceScore: row.confidence_score,
        status: row.status,
        progress: row.progress,
        errorMessage: row.error_message,
        errorCode: row.error_code,
        processingTimeMs: row.processing_time_ms,
        tokensUsed: row.tokens_used,
        computeUnits: row.compute_units,
        costCredits: row.cost_credits,
        userRating: row.user_rating,
        userFeedback: row.user_feedback,
        wasApplied: Boolean(row.was_applied),
        createdAt: new Date(row.created_at),
        completedAt: row.completed_at ? new Date(row.completed_at) : null,
        expiresAt: row.expires_at ? new Date(row.expires_at) : null
      });
    }

    return generations;
  }

  /**
   * Map database row to MediaAsset object
   */
  private mapRowToMediaAsset(row: any): MediaAsset {
    return {
      id: row.id,
      projectId: row.project_id,
      fileName: row.file_name,
      originalName: row.original_name,
      fileType: row.file_type,
      mimeType: row.mime_type,
      fileSize: row.file_size,
      duration: row.duration,
      width: row.width,
      height: row.height,
      localPath: row.local_path,
      cloudUrl: row.cloud_url,
      thumbnailPath: row.thumbnail_path,
      waveformData: row.waveform_data ? new Float32Array(JSON.parse(row.waveform_data)) : undefined,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      syncStatus: row.sync_status,
      metadata: JSON.parse(row.metadata || '{}')
    };
  }
}

// Export singleton instance
export const databaseManager = new DatabaseManager();
