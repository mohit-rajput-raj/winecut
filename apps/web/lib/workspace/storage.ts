import type {
  AppSettings,
  DirectoryHealth,
  EditorProject,
  MediaAsset,
  MediaStorageMode,
  MediaType,
  NativeMediaImportResult,
  PixabayKeyStatus,
  ProjectBackupInfo,
  StockMediaCategory,
  StockSearchResponse,
  StorageBootstrapStatus,
  StorageMigrationResult,
  VerifiedAssetStatus,
} from '../editor/types';

type TauriInvokeFn = <T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
  options?: { headers?: Record<string, string> }
) => Promise<T>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  dataRootPath: '',
  projectsPath: '',
  mediaPath: '',
  stockMediaPath: '',
  proxiesPath: '',
  thumbnailsPath: '',
  waveformsPath: '',
  cachePath: '',
  downloadsPath: '',
  presetsPath: '',
  pluginsPath: '',
  backupsPath: '',
  defaultImportMode: 'referenced',
  setupCompleted: false,
  defaultResolution: '1080p',
  defaultFps: 30,
  hardwareAcceleration: 'auto',
  autoSaveIntervalMs: 15000,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  autoCaptionEngine: 'whisper-local',
  authUser: {
    isSignedIn: false,
    name: 'Local Studio User',
    email: 'local@winecut.desktop',
    plan: 'Studio Free',
    provider: 'guest',
  },
};

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    '__TAURI_INTERNALS__' in window ||
    '__TAURI__' in window ||
    Boolean((window as unknown as { __TAURI_IPC__?: unknown }).__TAURI_IPC__)
  );
}

async function getInvoke(): Promise<TauriInvokeFn> {
  if (!isTauriRuntime()) {
    throw new Error('This action requires the Winecut Native Desktop Application.');
  }
  const mod = await import('@tauri-apps/api/core');
  return mod.invoke as unknown as TauriInvokeFn;
}

export function normalizeJoin(base: string, ...parts: string[]): string {
  const sep = base.includes('\\') ? '\\' : '/';
  const cleanedBase = base.replace(/[\\/]+$/, '');
  const cleanedParts = parts.map((p) => p.replace(/^[\\/]+|[\\/]+$/g, '')).filter(Boolean);
  return [cleanedBase, ...cleanedParts].join(sep);
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : val >= 100 ? 0 : 1)} ${units[i]}`;
}

export function encodePathHex(path: string): string {
  const bytes = new TextEncoder().encode(path);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export async function writeBinaryToDisk(targetPath: string, bytes: Uint8Array): Promise<string> {
  const invoke = await getInvoke();
  const payload =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? (bytes.buffer as ArrayBuffer)
      : bytes.slice().buffer;
  return invoke<string>(
    'save_raw_binary_file',
    payload as unknown as Record<string, unknown>,
    {
      headers: {
        'x-path-hex': encodePathHex(targetPath),
      },
    }
  );
}

export async function getDefaultAppPaths(): Promise<{
  dataRoot?: string;
  cachePath: string;
  downloadsPath: string;
  separator: string;
}> {
  if (isTauriRuntime()) {
    try {
      const invoke = await getInvoke();
      const res = await invoke<{
        dataRoot?: string;
        cachePath: string;
        downloadsPath: string;
        separator: string;
      }>('get_default_app_paths');
      if (res && res.cachePath && res.downloadsPath) return res;
    } catch {
      // Fallback safely
    }
  }
  return {
    dataRoot: '',
    cachePath: '',
    downloadsPath: '',
    separator: '/',
  };
}

export async function getStorageBootstrap(): Promise<StorageBootstrapStatus> {
  const invoke = await getInvoke();
  return invoke<StorageBootstrapStatus>('get_storage_bootstrap');
}

export async function inspectDirectoryHealth(path: string): Promise<DirectoryHealth> {
  const invoke = await getInvoke();
  return invoke<DirectoryHealth>('inspect_directory_health', { path });
}

export async function initializeApplicationDataDir(
  rootPath: string
): Promise<StorageBootstrapStatus> {
  const invoke = await getInvoke();
  return invoke<StorageBootstrapStatus>('initialize_application_data_dir', {
    rootPath,
  });
}

export async function selectDirectoryDialog(options?: {
  title?: string;
  defaultPath?: string;
  saveAsExportDir?: boolean;
  saveAsStockDir?: boolean;
}): Promise<string | null> {
  const invoke = await getInvoke();
  return invoke<string | null>('select_directory_dialog', {
    title: options?.title ?? null,
    defaultPath: options?.defaultPath ?? null,
    saveAsExportDir: options?.saveAsExportDir ?? false,
    saveAsStockDir: options?.saveAsStockDir ?? false,
  });
}

export async function resetStockMediaDirToDefault(): Promise<string> {
  const invoke = await getInvoke();
  return invoke<string>('reset_stock_media_dir_to_default');
}

export async function readManagedTextFile(path: string): Promise<string> {
  const invoke = await getInvoke();
  return invoke<string>('read_text_file', { path });
}

export async function writeManagedTextFile(path: string, content: string): Promise<void> {
  const invoke = await getInvoke();
  await invoke('write_text_file', { path, content });
}

export async function saveEncryptedPixabayKey(apiKey: string): Promise<PixabayKeyStatus> {
  const invoke = await getInvoke();
  return invoke<PixabayKeyStatus>('save_encrypted_pixabay_key', { apiKey });
}

export async function getPixabayKeyStatus(): Promise<PixabayKeyStatus> {
  const invoke = await getInvoke();
  return invoke<PixabayKeyStatus>('get_pixabay_key_status');
}

export async function deletePixabayKey(): Promise<void> {
  const invoke = await getInvoke();
  await invoke('delete_pixabay_key');
}

export async function searchPixabayStock(params: {
  category: StockMediaCategory;
  query: string;
  page?: number;
  perPage?: number;
}): Promise<StockSearchResponse> {
  const invoke = await getInvoke();
  return invoke<StockSearchResponse>('search_pixabay_stock', {
    category: params.category,
    query: params.query,
    page: params.page ?? 1,
    perPage: params.perPage ?? 5,
  });
}

export async function downloadStockMediaToProject(params: {
  itemId: string;
  title: string;
  downloadUrl: string;
  mediaType: MediaType;
  fileExt?: string;
}): Promise<NativeMediaImportResult> {
  const invoke = await getInvoke();
  return invoke<NativeMediaImportResult>('download_stock_media_to_project', {
    itemId: params.itemId,
    title: params.title,
    downloadUrl: params.downloadUrl,
    mediaType: params.mediaType,
    fileExt: params.fileExt ?? null,
  });
}

export function nativeResultToMediaAsset(res: NativeMediaImportResult): MediaAsset {
  return {
    id: res.assetId,
    name: res.name,
    type: res.hasVideo ? 'video' : res.hasAudio && res.width === 0 ? 'audio' : 'image',
    url: res.streamUrl,
    thumbnailUrl: res.thumbnailStreamUrl || undefined,
    duration: res.duration || 5,
    width: res.width || undefined,
    height: res.height || undefined,
    fps: res.fps || undefined,
    hasAudio: res.hasAudio,
    audioChannels: res.audioChannels,
    audioSampleRate: res.audioSampleRate,
    pixFmt: res.pixFmt || undefined,
    fileSizeBytes: res.fileSizeBytes,
    fileSize: formatStorageBytes(res.fileSizeBytes),
    lastModifiedMs: res.lastModifiedMs,
    originalPath: res.originalPath,
    managedPath: res.managedPath || undefined,
    storageMode: res.storageMode,
    cachedFilePath: res.activePath,
    thumbnailPath: res.thumbnailPath || undefined,
    waveformPath: res.waveformPath || undefined,
    waveformPeaks: res.waveformPeaks || undefined,
    missing: false,
  };
}

export async function selectMediaFilesDialog(options?: {
  multiple?: boolean;
  mediaFilter?: MediaType;
}): Promise<string[]> {
  const invoke = await getInvoke();
  return invoke<string[]>('select_media_files_dialog', {
    multiple: options?.multiple ?? true,
    mediaFilter: options?.mediaFilter ?? null,
  });
}

export async function migrateApplicationDataDir(
  newRoot: string,
  removeSourceManaged = false
): Promise<StorageMigrationResult> {
  const invoke = await getInvoke();
  return invoke<StorageMigrationResult>('migrate_application_data_dir', {
    newRoot,
    removeSourceManaged,
  });
}

export async function loadAppSettings(): Promise<AppSettings> {
  const defaults = await getDefaultAppPaths();
  const base: AppSettings = {
    ...DEFAULT_APP_SETTINGS,
    dataRootPath: defaults.dataRoot || '',
    projectsPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Projects') : '',
    mediaPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Media') : '',
    stockMediaPath: defaults.dataRoot
      ? normalizeJoin(defaults.dataRoot, 'Media', 'Stock')
      : '',
    proxiesPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Proxies') : '',
    thumbnailsPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Thumbnails') : '',
    waveformsPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Waveforms') : '',
    cachePath: defaults.cachePath,
    downloadsPath: defaults.downloadsPath,
    presetsPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Presets') : '',
    pluginsPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Plugins') : '',
    backupsPath: defaults.dataRoot ? normalizeJoin(defaults.dataRoot, 'Backups') : '',
  };

  if (!isTauriRuntime()) {
    return base;
  }

  try {
    const bootstrap = await getStorageBootstrap();
    if (bootstrap.paths) {
      base.setupCompleted = bootstrap.setupCompleted;
      base.dataRootPath = bootstrap.paths.dataRoot;
      base.projectsPath = bootstrap.paths.projectsDir;
      base.mediaPath = bootstrap.paths.mediaDir;
      base.stockMediaPath =
        bootstrap.paths.stockMediaDir || normalizeJoin(bootstrap.paths.mediaDir, 'Stock');
      base.proxiesPath = bootstrap.paths.proxiesDir;
      base.thumbnailsPath = bootstrap.paths.thumbnailsDir;
      base.waveformsPath = bootstrap.paths.waveformsDir;
      base.cachePath = bootstrap.paths.cacheDir;
      base.downloadsPath = defaults.downloadsPath || bootstrap.paths.exportsDir;
      base.presetsPath = bootstrap.paths.presetsDir;
      base.pluginsPath = bootstrap.paths.pluginsDir;
      base.backupsPath = bootstrap.paths.backupsDir;

      const settingsFile = normalizeJoin(bootstrap.paths.cacheDir, 'app_settings.json');
      try {
        const invoke = await getInvoke();
        const raw = await invoke<string>('read_text_file', { path: settingsFile });
        const saved = JSON.parse(raw) as Partial<AppSettings>;
        return {
          ...base,
          ...saved,
          authUser: {
            ...base.authUser,
            ...(saved.authUser || {}),
          },
          // Always bind managed paths cleanly to active ApplicationData root
          dataRootPath: bootstrap.paths.dataRoot,
          projectsPath: bootstrap.paths.projectsDir,
          mediaPath: bootstrap.paths.mediaDir,
          stockMediaPath:
            bootstrap.paths.stockMediaDir ||
            saved.stockMediaPath ||
            normalizeJoin(bootstrap.paths.mediaDir, 'Stock'),
          proxiesPath: bootstrap.paths.proxiesDir,
          thumbnailsPath: bootstrap.paths.thumbnailsDir,
          waveformsPath: bootstrap.paths.waveformsDir,
          cachePath: bootstrap.paths.cacheDir,
          presetsPath: bootstrap.paths.presetsDir,
          pluginsPath: bootstrap.paths.pluginsDir,
          backupsPath: bootstrap.paths.backupsDir,
          downloadsPath: saved.downloadsPath || defaults.downloadsPath || bootstrap.paths.exportsDir,
          setupCompleted: bootstrap.setupCompleted,
        };
      } catch {
        return base;
      }
    }
  } catch {
    // Bootstrap not initialized yet
  }

  return base;
}

export async function saveAppSettings(settings: AppSettings): Promise<void> {
  if (!isTauriRuntime() || !settings.cachePath) return;
  const invoke = await getInvoke();
  const settingsFile = normalizeJoin(settings.cachePath, 'app_settings.json');
  await invoke('write_text_file', {
    path: settingsFile,
    content: JSON.stringify(settings, null, 2),
  });
}

export async function importMediaAssetNative(params: {
  sourcePath: string;
  projectId: string;
  assetId: string;
  kind: MediaType;
  importMode?: MediaStorageMode;
}): Promise<NativeMediaImportResult> {
  const invoke = await getInvoke();
  return invoke<NativeMediaImportResult>('import_media_asset_native', {
    sourcePath: params.sourcePath,
    projectId: params.projectId,
    assetId: params.assetId,
    kind: params.kind,
    importMode: params.importMode ?? 'referenced',
  });
}

export async function unregisterMediaAssetNative(assetId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  const invoke = await getInvoke();
  await invoke('unregister_media_asset', { assetId }).catch(() => {});
}

export async function verifyAndRegisterProjectAssets(
  assets: MediaAsset[]
): Promise<VerifiedAssetStatus[]> {
  const invoke = await getInvoke();
  const inputs = assets.map((a) => ({
    assetId: a.id,
    name: a.name,
    kind: a.type,
    originalPath: a.originalPath ?? a.cachedFilePath ?? null,
    managedPath: a.managedPath ?? null,
    proxyPath: a.proxyPath ?? null,
    thumbnailPath: a.thumbnailPath ?? null,
    waveformPath: a.waveformPath ?? null,
    expectedSizeBytes: a.fileSizeBytes ?? null,
  }));
  return invoke<VerifiedAssetStatus[]>('verify_and_register_project_assets', {
    assets: inputs,
  });
}

export async function relinkMissingAssetNative(params: {
  assetId: string;
  kind: MediaType;
  newPath: string;
}): Promise<NativeMediaImportResult> {
  const invoke = await getInvoke();
  return invoke<NativeMediaImportResult>('relink_missing_asset', {
    assetId: params.assetId,
    kind: params.kind,
    newPath: params.newPath,
  });
}

export async function scanFolderForRelinkNative(
  searchDir: string,
  missingAssets: Array<{ assetId: string; fileName: string; expectedSizeBytes?: number }>
): Promise<Array<{ assetId: string; matchedPath: string }>> {
  const invoke = await getInvoke();
  return invoke<Array<{ assetId: string; matchedPath: string }>>('scan_folder_for_relink', {
    searchDir,
    missingAssets: missingAssets.map((m) => ({
      assetId: m.assetId,
      fileName: m.fileName,
      expectedSizeBytes: m.expectedSizeBytes ?? null,
    })),
  });
}

export async function generateProxyMediaNative(
  assetId: string,
  sourcePath: string
): Promise<{ proxyPath: string; proxyStreamUrl: string }> {
  const invoke = await getInvoke();
  return invoke<{ proxyPath: string; proxyStreamUrl: string }>('generate_proxy_media', {
    assetId,
    sourcePath,
  });
}

function serializeProjectForDisk(project: EditorProject): EditorProject {
  // Persist stable assetIds and OS filesystem paths only; strip ephemeral loopback tokens & blob URLs.
  const sanitizedMediaLibrary: MediaAsset[] = (project.mediaLibrary || []).map((asset) => {
    const activeDiskPath = asset.managedPath || asset.originalPath || asset.cachedFilePath;
    return {
      id: asset.id,
      name: asset.name,
      type: asset.type,
      url: '',
      thumbnailUrl: '',
      duration: asset.duration,
      width: asset.width,
      height: asset.height,
      fps: asset.fps,
      hasAudio: asset.hasAudio,
      audioChannels: asset.audioChannels,
      audioSampleRate: asset.audioSampleRate,
      pixFmt: asset.pixFmt,
      fileSize: asset.fileSize,
      fileSizeBytes: asset.fileSizeBytes,
      lastModifiedMs: asset.lastModifiedMs,
      originalPath: asset.originalPath || asset.cachedFilePath,
      managedPath: asset.managedPath,
      storageMode: asset.storageMode || 'referenced',
      cachedFilePath: activeDiskPath,
      proxyPath: asset.proxyPath,
      proxyUrl: undefined,
      useProxyForPreview: asset.useProxyForPreview,
      thumbnailPath: asset.thumbnailPath,
      waveformPath: asset.waveformPath,
      waveformPeaks: undefined,
      mimeType: asset.mimeType,
    };
  });

  return {
    ...project,
    mediaLibrary: sanitizedMediaLibrary,
  };
}

export async function saveProjectJson(
  project: EditorProject,
  createBackup = false
): Promise<void> {
  if (!isTauriRuntime()) return;
  const invoke = await getInvoke();
  const payload = serializeProjectForDisk(project);
  await invoke('save_project_json_native', {
    projectId: project.id,
    jsonContent: JSON.stringify(payload, null, 2),
    createBackup,
  });
}

export async function loadAllSavedProjects(): Promise<EditorProject[]> {
  if (!isTauriRuntime()) return [];
  try {
    const invoke = await getInvoke();
    const rawList = await invoke<string[]>('list_projects_native');
    const projects: EditorProject[] = [];
    for (const raw of rawList) {
      try {
        projects.push(JSON.parse(raw) as EditorProject);
      } catch {
        // Ignore corrupted file safely
      }
    }
    return projects.sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
  } catch {
    return [];
  }
}

export async function deleteSavedProject(
  projectId: string,
  deleteManagedCopies = false
): Promise<void> {
  if (!isTauriRuntime()) return;
  const invoke = await getInvoke();
  await invoke('delete_project_native', {
    projectId,
    deleteManagedCopies,
  });
}

export async function listProjectBackups(projectId: string): Promise<ProjectBackupInfo[]> {
  if (!isTauriRuntime()) return [];
  const invoke = await getInvoke();
  return invoke<ProjectBackupInfo[]>('list_project_backups_native', { projectId });
}

export async function restoreProjectBackup(
  projectId: string,
  backupFileName: string
): Promise<EditorProject> {
  const invoke = await getInvoke();
  const raw = await invoke<string>('restore_project_backup_native', {
    projectId,
    backupFileName,
  });
  return JSON.parse(raw) as EditorProject;
}

export async function rehydrateProjectMedia(project: EditorProject): Promise<{
  project: EditorProject;
  missingAssets: MediaAsset[];
  disconnectedDrives: boolean;
}> {
  if (!isTauriRuntime() || !project.mediaLibrary?.length) {
    return { project, missingAssets: [], disconnectedDrives: false };
  }

  const statuses = await verifyAndRegisterProjectAssets(project.mediaLibrary);
  const byId = new Map(statuses.map((s) => [s.assetId, s]));
  const missingAssets: MediaAsset[] = [];
  let disconnectedDrives = false;

  const updatedAssets: MediaAsset[] = project.mediaLibrary.map((asset) => {
    const st = byId.get(asset.id);
    if (!st) return asset;
    if (st.driveDisconnected) disconnectedDrives = true;

    const nextAsset: MediaAsset = {
      ...asset,
      url: st.streamUrl || '',
      proxyUrl: st.proxyStreamUrl || undefined,
      thumbnailUrl: st.thumbnailStreamUrl || undefined,
      waveformPeaks: st.waveformPeaks || undefined,
      cachedFilePath: st.resolvedPath || asset.managedPath || asset.originalPath || asset.cachedFilePath,
      fileSizeBytes: st.fileSizeBytes || asset.fileSizeBytes,
      fileSize: st.fileSizeBytes ? formatStorageBytes(st.fileSizeBytes) : asset.fileSize,
      lastModifiedMs: st.lastModifiedMs || asset.lastModifiedMs,
      missing: st.missing,
      missingReason: st.missingReason || undefined,
    };
    if (st.missing) {
      missingAssets.push(nextAsset);
    }
    return nextAsset;
  });

  return {
    project: {
      ...project,
      mediaLibrary: updatedAssets,
    },
    missingAssets,
    disconnectedDrives,
  };
}

export async function fetchCacheStats(): Promise<{
  bytes: number;
  files: number;
  freeBytes: number;
  totalBytes: number;
}> {
  if (!isTauriRuntime()) {
    return { bytes: 0, files: 0, freeBytes: 0, totalBytes: 0 };
  }
  try {
    const bootstrap = await getStorageBootstrap();
    return {
      bytes: bootstrap.health.usedBytes || 0,
      files: 0,
      freeBytes: bootstrap.health.freeBytes || 0,
      totalBytes: bootstrap.health.totalBytes || 0,
    };
  } catch {
    return { bytes: 0, files: 0, freeBytes: 0, totalBytes: 0 };
  }
}

export async function saveExportedVideoToDisk(options: {
  blob: Blob;
  fileName: string;
  settings: AppSettings;
  preferredFolderPath?: string;
  transcodeArgs?: string[];
  targetCodec?: 'h264' | 'hevc' | 'prores';
}): Promise<{ savedPath: string; directory: string }> {
  const { blob, fileName, settings, preferredFolderPath, targetCodec = 'h264' } = options;
  const invoke = await getInvoke();

  const saveFolderPath =
    preferredFolderPath || settings.downloadsPath || settings.backupsPath;
  if (!saveFolderPath) {
    throw new Error('Export output directory is not configured.');
  }

  await invoke('ensure_directory', { path: saveFolderPath });
  const finalOutputPath = normalizeJoin(saveFolderPath, fileName);
  const rawBuffer = await blob.arrayBuffer();
  const uint8 = new Uint8Array(rawBuffer);

  if (options.transcodeArgs && options.transcodeArgs.length > 0) {
    const tempBase = settings.cachePath || saveFolderPath;
    await invoke('ensure_directory', { path: tempBase });
    const tempPath = normalizeJoin(tempBase, `_tmp_${Date.now()}_${fileName}.webm`);
    await writeBinaryToDisk(tempPath, uint8);

    const outputExt = targetCodec === 'prores' ? '.mov' : '.mp4';
    const cleanOut = finalOutputPath.replace(/\.[^.]+$/, '') + outputExt;

    const codecArgs =
      targetCodec === 'prores'
        ? [
            '-c:v',
            'prores_ks',
            '-profile:v',
            '3',
            '-pix_fmt',
            'yuv422p10le',
            '-c:a',
            'pcm_s16le',
          ]
        : targetCodec === 'hevc'
          ? [
              '-c:v',
              'libx265',
              '-preset',
              'medium',
              '-crf',
              '18',
              '-pix_fmt',
              'yuv420p',
              '-tag:v',
              'hvc1',
              '-c:a',
              'aac',
              '-b:a',
              '256k',
              '-movflags',
              '+faststart',
            ]
          : [
              '-c:v',
              'libx264',
              '-preset',
              'slow',
              '-crf',
              '16',
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              '256k',
              '-movflags',
              '+faststart',
            ];

    try {
      const ffmpegArgs = [
        '-y',
        '-i',
        tempPath,
        ...options.transcodeArgs,
        ...codecArgs,
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-colorspace',
        'bt709',
        cleanOut,
      ];
      await invoke('run_ffmpeg_export', { args: ffmpegArgs });
      await invoke('delete_temp_file', { path: tempPath }).catch(() => {});
      return { savedPath: cleanOut, directory: saveFolderPath };
    } catch (err) {
      await invoke('delete_temp_file', { path: tempPath }).catch(() => {});
      throw new Error(`FFmpeg export failed: ${err}`, { cause: err });
    }
  }

  await writeBinaryToDisk(finalOutputPath, uint8);
  return { savedPath: finalOutputPath, directory: saveFolderPath };
}

export async function openPathInExplorer(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const invoke = await getInvoke();
    await invoke('open_in_explorer', { path });
  } catch (err) {
    console.warn('Could not open explorer:', err);
  }
}

export async function registerExportedPreviewStream(filePath: string): Promise<string | null> {
  if (!isTauriRuntime() || !filePath) return null;
  try {
    const invoke = await getInvoke();
    return await invoke<string>('register_exported_preview_stream', { filePath });
  } catch (err) {
    console.warn('Could not register exported video preview stream:', err);
    return null;
  }
}
