'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type {
  AppSettings,
  AspectRatio,
  EditorProject,
  MediaAsset,
  MediaStorageMode,
  MediaType,
  ProjectBackupInfo,
  ProjectMode,
  StorageBootstrapStatus,
  StorageMigrationResult,
} from '../editor/types';
import { DEFAULT_FRAMER_SETTINGS, INITIAL_TRACKS } from '../editor/sample-data';
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  saveAppSettings,
  loadAllSavedProjects,
  saveProjectJson,
  deleteSavedProject,
  rehydrateProjectMedia,
  fetchCacheStats,
  getStorageBootstrap,
  initializeApplicationDataDir,
  migrateApplicationDataDir,
  importMediaAssetNative,
  relinkMissingAssetNative,
  scanFolderForRelinkNative,
  generateProxyMediaNative,
  listProjectBackups,
  restoreProjectBackup,
  formatStorageBytes,
  isTauriRuntime,
} from './storage';
import { useStockMediaStore } from '../stock/store';

export type WorkspaceView = 'home' | 'workspace' | 'settings';

export interface CacheStatsSummary {
  bytes: number;
  files: number;
  freeBytes: number;
  totalBytes: number;
}

interface WorkspaceContextType {
  currentView: WorkspaceView;
  settings: AppSettings;
  savedProjects: EditorProject[];
  activeProject: EditorProject | null;
  isLoading: boolean;
  isOpeningProject: boolean;
  cacheStats: CacheStatsSummary;
  bootstrapStatus: StorageBootstrapStatus | null;
  needsInitialSetup: boolean;
  storageUnavailableReason: string | null;
  missingAssets: MediaAsset[];
  disconnectedDrivesInProject: boolean;

  isCreateModalOpen: boolean;
  openCreateModal: () => void;
  closeCreateModal: () => void;

  refreshBootstrap: () => Promise<void>;
  completeInitialSetup: (rootPath: string) => Promise<StorageBootstrapStatus>;
  migrateStorageDirectory: (
    newRoot: string,
    removeOldManaged?: boolean
  ) => Promise<StorageMigrationResult>;

  navigateToHome: () => Promise<void>;
  navigateToSettings: () => void;
  returnFromSettings: () => void;
  createProject: (options: {
    name: string;
    mode: ProjectMode;
    aspectRatio?: AspectRatio;
  }) => Promise<void>;
  openProject: (projectId: string) => Promise<void>;
  duplicateProject: (projectId: string) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  renameProject: (projectId: string, newName: string) => Promise<void>;
  saveProjectSnapshot: (project: EditorProject, createBackup?: boolean) => Promise<void>;
  switchActiveProjectMode: (mode: ProjectMode, updatedProject?: EditorProject) => Promise<void>;
  importMediaFromPath: (options: {
    sourcePath: string;
    kind: MediaType;
    assetId?: string;
    importMode?: MediaStorageMode;
  }) => Promise<MediaAsset>;
  relinkAssetInActiveProject: (assetId: string, newPath: string) => Promise<MediaAsset | null>;
  scanAndRelinkActiveProjectFolder: (folderPath: string) => Promise<number>;
  clearMissingAssetsBanner: () => void;
  generateProxyForAsset: (assetId: string) => Promise<MediaAsset | null>;
  toggleProxyPreviewForAsset: (assetId: string, enabled: boolean) => Promise<void>;
  listActiveProjectBackups: () => Promise<ProjectBackupInfo[]>;
  restoreActiveProjectFromBackup: (backupFileName: string) => Promise<void>;
  updateAppSettings: (updates: Partial<AppSettings>) => Promise<void>;
  refreshCacheStats: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextType | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [currentView, setCurrentView] = useState<WorkspaceView>('home');
  const [previousView, setPreviousView] = useState<'home' | 'workspace'>('home');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [savedProjects, setSavedProjects] = useState<EditorProject[]>([]);
  const [activeProject, setActiveProject] = useState<EditorProject | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isOpeningProject, setIsOpeningProject] = useState<boolean>(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [cacheStats, setCacheStats] = useState<CacheStatsSummary>({
    bytes: 0,
    files: 0,
    freeBytes: 0,
    totalBytes: 0,
  });
  const [bootstrapStatus, setBootstrapStatus] = useState<StorageBootstrapStatus | null>(null);
  const [needsInitialSetup, setNeedsInitialSetup] = useState<boolean>(false);
  const [storageUnavailableReason, setStorageUnavailableReason] = useState<string | null>(null);
  const [missingAssets, setMissingAssets] = useState<MediaAsset[]>([]);
  const [disconnectedDrivesInProject, setDisconnectedDrivesInProject] = useState<boolean>(false);

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const activeProjectRef = useRef(activeProject);
  useEffect(() => {
    activeProjectRef.current = activeProject;
  }, [activeProject]);

  const refreshCacheStats = useCallback(async () => {
    const stats = await fetchCacheStats();
    setCacheStats(stats);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    if (!isTauriRuntime()) {
      setIsLoading(false);
      return;
    }
    try {
      const status = await getStorageBootstrap();
      setBootstrapStatus(status);
      setNeedsInitialSetup(!status.setupCompleted);
      setStorageUnavailableReason(
        status.storageUnavailable ? status.unavailableReason || 'Storage folder unavailable.' : null
      );

      if (status.setupCompleted && !status.storageUnavailable) {
        const loadedSettings = await loadAppSettings();
        setSettings(loadedSettings);
        if (loadedSettings.cachePath) {
          void useStockMediaStore.getState().hydrateFromCacheDir(loadedSettings.cachePath);
        }
        const projects = await loadAllSavedProjects();
        setSavedProjects(projects);
        const stats = await fetchCacheStats();
        setCacheStats(stats);
      }
    } catch (err) {
      setStorageUnavailableReason(String(err));
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await refreshBootstrap();
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshBootstrap]);

  const completeInitialSetup = useCallback(
    async (rootPath: string) => {
      const status = await initializeApplicationDataDir(rootPath);
      setBootstrapStatus(status);
      setNeedsInitialSetup(!status.setupCompleted);
      setStorageUnavailableReason(
        status.storageUnavailable ? status.unavailableReason || null : null
      );

      const loadedSettings = await loadAppSettings();
      setSettings(loadedSettings);
      await saveAppSettings(loadedSettings);
      if (loadedSettings.cachePath) {
        void useStockMediaStore.getState().hydrateFromCacheDir(loadedSettings.cachePath);
      }

      const projects = await loadAllSavedProjects();
      setSavedProjects(projects);
      await refreshCacheStats();
      return status;
    },
    [refreshCacheStats]
  );

  const migrateStorageDirectory = useCallback(
    async (newRoot: string, removeOldManaged = false) => {
      const res = await migrateApplicationDataDir(newRoot, removeOldManaged);
      const loadedSettings = await loadAppSettings();
      const nextSettings: AppSettings = {
        ...loadedSettings,
        dataRootPath: res.paths.dataRoot,
        projectsPath: res.paths.projectsDir,
        mediaPath: res.paths.mediaDir,
        stockMediaPath: res.paths.stockMediaDir,
        proxiesPath: res.paths.proxiesDir,
        thumbnailsPath: res.paths.thumbnailsDir,
        waveformsPath: res.paths.waveformsDir,
        cachePath: res.paths.cacheDir,
        presetsPath: res.paths.presetsDir,
        pluginsPath: res.paths.pluginsDir,
        backupsPath: res.paths.backupsDir,
      };
      setSettings(nextSettings);
      await saveAppSettings(nextSettings);
      await refreshBootstrap();
      if (activeProjectRef.current) {
        const projects = await loadAllSavedProjects();
        const refreshed = projects.find((p) => p.id === activeProjectRef.current?.id);
        if (refreshed) {
          const hydrated = await rehydrateProjectMedia(refreshed);
          setActiveProject(hydrated.project);
          setMissingAssets(hydrated.missingAssets);
          setDisconnectedDrivesInProject(hydrated.disconnectedDrives);
        }
      }
      return res;
    },
    [refreshBootstrap]
  );

  const openCreateModal = useCallback(() => setIsCreateModalOpen(true), []);
  const closeCreateModal = useCallback(() => setIsCreateModalOpen(false), []);

  const saveProjectSnapshot = useCallback(
    async (project: EditorProject, createBackup = false) => {
      const now = new Date().toISOString();
      const updated: EditorProject = {
        ...project,
        updatedAt: now,
      };

      setSavedProjects((prev) => {
        const idx = prev.findIndex((p) => p.id === updated.id);
        const next =
          idx >= 0
            ? prev.map((p) => (p.id === updated.id ? updated : p))
            : [updated, ...prev];
        return [...next].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      });

      setActiveProject((prev) => (prev && prev.id === updated.id ? updated : prev));
      await saveProjectJson(updated, createBackup);
    },
    []
  );

  const navigateToHome = useCallback(async () => {
    const projects = await loadAllSavedProjects();
    setSavedProjects(projects);
    await refreshCacheStats();
    setActiveProject(null);
    setMissingAssets([]);
    setDisconnectedDrivesInProject(false);
    setCurrentView('home');
  }, [refreshCacheStats]);

  const navigateToSettings = useCallback(() => {
    if (currentView !== 'settings') {
      setPreviousView(currentView === 'workspace' ? 'workspace' : 'home');
      setCurrentView('settings');
      refreshCacheStats();
    }
  }, [currentView, refreshCacheStats]);

  const returnFromSettings = useCallback(() => {
    setCurrentView(previousView === 'workspace' && activeProject ? 'workspace' : 'home');
  }, [previousView, activeProject]);

  const createProject = useCallback(
    async ({
      name,
      mode,
      aspectRatio,
    }: {
      name: string;
      mode: ProjectMode;
      aspectRatio?: AspectRatio;
    }) => {
      const resolvedRatio: AspectRatio =
        aspectRatio || (mode === 'clipping' ? '9:16' : '16:9');
      let width: number;
      let height: number;
      if (resolvedRatio === '9:16') {
        width = 1080;
        height = 1920;
      } else if (resolvedRatio === '1:1') {
        width = 1080;
        height = 1080;
      } else if (resolvedRatio === '4:5') {
        width = 1080;
        height = 1350;
      } else {
        width = 1920;
        height = 1080;
      }

      const now = new Date().toISOString();
      const newProject: EditorProject = {
        id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim() || (mode === 'clipping' ? 'Podcast_Clip_01' : 'Video_Project_01'),
        version: '0.2.0',
        mode,
        status: 'in_progress',
        settings: {
          width,
          height,
          fps: settingsRef.current.defaultFps || 30,
          aspectRatio: resolvedRatio,
          duration: 30,
          sampleRate: 48000,
        },
        timeline: {
          tracks: structuredClone(INITIAL_TRACKS),
          duration: 30,
          fps: settingsRef.current.defaultFps || 30,
        },
        mediaLibrary: [],
        framerSettings: structuredClone(DEFAULT_FRAMER_SETTINGS),
        lastPlayheadTime: 0,
        createdAt: now,
        updatedAt: now,
      };

      await saveProjectSnapshot(newProject);
      setActiveProject(newProject);
      setMissingAssets([]);
      setDisconnectedDrivesInProject(false);
      setIsCreateModalOpen(false);
      setCurrentView('workspace');
    },
    [saveProjectSnapshot]
  );

  const openProject = useCallback(async (projectId: string) => {
    setIsOpeningProject(true);
    try {
      const projects = await loadAllSavedProjects();
      const target = projects.find((p) => p.id === projectId);
      if (!target) return;

      const hydrated = await rehydrateProjectMedia(target);
      setActiveProject(hydrated.project);
      setMissingAssets(hydrated.missingAssets);
      setDisconnectedDrivesInProject(hydrated.disconnectedDrives);
      setCurrentView('workspace');
    } finally {
      setIsOpeningProject(false);
    }
  }, []);

  const duplicateProject = useCallback(
    async (projectId: string) => {
      const src = savedProjects.find((p) => p.id === projectId);
      if (!src) return;
      const now = new Date().toISOString();
      const copy: EditorProject = {
        ...structuredClone(src),
        id: `proj-${Date.now()}-copy`,
        name: `${src.name} (Copy)`,
        createdAt: now,
        updatedAt: now,
      };
      await saveProjectSnapshot(copy);
    },
    [savedProjects, saveProjectSnapshot]
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      const target = savedProjects.find((p) => p.id === projectId);
      if (!target) return;
      await deleteSavedProject(target.id, true);
      setSavedProjects((prev) => prev.filter((p) => p.id !== projectId));
      if (activeProject?.id === projectId) {
        setActiveProject(null);
        setMissingAssets([]);
        setCurrentView('home');
      }
      await refreshCacheStats();
    },
    [savedProjects, activeProject, refreshCacheStats]
  );

  const renameProject = useCallback(
    async (projectId: string, newName: string) => {
      const clean = newName.trim();
      if (!clean) return;
      const target = savedProjects.find((p) => p.id === projectId);
      if (!target) return;
      await saveProjectSnapshot({ ...target, name: clean });
    },
    [savedProjects, saveProjectSnapshot]
  );

  const switchActiveProjectMode = useCallback(
    async (mode: ProjectMode, updatedProject?: EditorProject) => {
      const base = updatedProject || activeProject;
      if (!base) return;
      const nextProj: EditorProject = {
        ...base,
        mode,
        updatedAt: new Date().toISOString(),
      };
      await saveProjectSnapshot(nextProj);
      setActiveProject(nextProj);
      setCurrentView('workspace');
    },
    [activeProject, saveProjectSnapshot]
  );

  const importMediaFromPath = useCallback(
    async ({
      sourcePath,
      kind,
      assetId,
      importMode,
    }: {
      sourcePath: string;
      kind: MediaType;
      assetId?: string;
      importMode?: MediaStorageMode;
    }): Promise<MediaAsset> => {
      const pid = activeProjectRef.current?.id || 'default';
      const id =
        assetId || `asset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const res = await importMediaAssetNative({
        sourcePath,
        projectId: pid,
        assetId: id,
        kind,
        importMode: importMode ?? settingsRef.current.defaultImportMode ?? 'referenced',
      });

      await refreshCacheStats();

      return {
        id: res.assetId,
        name: res.name,
        type: kind,
        url: res.streamUrl,
        thumbnailUrl: res.thumbnailStreamUrl || undefined,
        duration: res.duration || (kind === 'image' ? 5 : 0),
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
    },
    [refreshCacheStats]
  );

  const relinkAssetInActiveProject = useCallback(
    async (assetId: string, newPath: string): Promise<MediaAsset | null> => {
      const proj = activeProjectRef.current;
      if (!proj) return null;
      const existing = proj.mediaLibrary.find((a) => a.id === assetId);
      if (!existing) return null;

      const relinked = await relinkMissingAssetNative({
        assetId,
        kind: existing.type,
        newPath,
      });

      const updatedAsset: MediaAsset = {
        ...existing,
        name: relinked.name,
        url: relinked.streamUrl,
        thumbnailUrl: relinked.thumbnailStreamUrl || existing.thumbnailUrl,
        duration: relinked.duration || existing.duration,
        width: relinked.width || existing.width,
        height: relinked.height || existing.height,
        fps: relinked.fps || existing.fps,
        hasAudio: relinked.hasAudio,
        audioChannels: relinked.audioChannels,
        audioSampleRate: relinked.audioSampleRate,
        pixFmt: relinked.pixFmt || existing.pixFmt,
        originalPath: relinked.originalPath,
        managedPath: relinked.managedPath || undefined,
        storageMode: relinked.storageMode,
        cachedFilePath: relinked.activePath,
        thumbnailPath: relinked.thumbnailPath || existing.thumbnailPath,
        waveformPath: relinked.waveformPath || existing.waveformPath,
        waveformPeaks: relinked.waveformPeaks || existing.waveformPeaks,
        fileSizeBytes: relinked.fileSizeBytes,
        fileSize: formatStorageBytes(relinked.fileSizeBytes),
        lastModifiedMs: relinked.lastModifiedMs,
        missing: false,
        missingReason: undefined,
      };

      const updatedProject: EditorProject = {
        ...proj,
        mediaLibrary: proj.mediaLibrary.map((a) => (a.id === assetId ? updatedAsset : a)),
        updatedAt: new Date().toISOString(),
      };

      setActiveProject(updatedProject);
      setMissingAssets((prev) => prev.filter((a) => a.id !== assetId));
      await saveProjectSnapshot(updatedProject);
      return updatedAsset;
    },
    [saveProjectSnapshot]
  );

  const scanAndRelinkActiveProjectFolder = useCallback(
    async (folderPath: string): Promise<number> => {
      const proj = activeProjectRef.current;
      if (!proj) return 0;
      const missingList = proj.mediaLibrary.filter((a) => a.missing);
      if (missingList.length === 0) return 0;

      const matches = await scanFolderForRelinkNative(
        folderPath,
        missingList.map((a) => ({
          assetId: a.id,
          fileName: a.name,
          expectedSizeBytes: a.fileSizeBytes,
        }))
      );

      let count = 0;
      for (const m of matches) {
        const res = await relinkAssetInActiveProject(m.assetId, m.matchedPath);
        if (res) count += 1;
      }
      return count;
    },
    [relinkAssetInActiveProject]
  );

  const clearMissingAssetsBanner = useCallback(() => {
    setMissingAssets([]);
    setDisconnectedDrivesInProject(false);
  }, []);

  const generateProxyForAsset = useCallback(
    async (assetId: string): Promise<MediaAsset | null> => {
      const proj = activeProjectRef.current;
      if (!proj) return null;
      const target = proj.mediaLibrary.find((a) => a.id === assetId);
      const sourceDiskPath =
        target?.managedPath || target?.originalPath || target?.cachedFilePath;
      if (!target || !sourceDiskPath || target.type !== 'video') return null;

      const res = await generateProxyMediaNative(assetId, sourceDiskPath);
      const updatedAsset: MediaAsset = {
        ...target,
        proxyPath: res.proxyPath,
        proxyUrl: res.proxyStreamUrl,
        useProxyForPreview: true,
      };
      const updatedProject: EditorProject = {
        ...proj,
        mediaLibrary: proj.mediaLibrary.map((a) => (a.id === assetId ? updatedAsset : a)),
      };
      setActiveProject(updatedProject);
      await saveProjectSnapshot(updatedProject);
      await refreshCacheStats();
      return updatedAsset;
    },
    [saveProjectSnapshot, refreshCacheStats]
  );

  const toggleProxyPreviewForAsset = useCallback(
    async (assetId: string, enabled: boolean) => {
      const proj = activeProjectRef.current;
      if (!proj) return;
      const target = proj.mediaLibrary.find((a) => a.id === assetId);
      if (!target) return;

      const updatedAsset: MediaAsset = { ...target, useProxyForPreview: enabled };
      const updatedProject: EditorProject = {
        ...proj,
        mediaLibrary: proj.mediaLibrary.map((a) => (a.id === assetId ? updatedAsset : a)),
      };
      setActiveProject(updatedProject);
      await saveProjectSnapshot(updatedProject);
    },
    [saveProjectSnapshot]
  );

  const listActiveProjectBackups = useCallback(async () => {
    if (!activeProjectRef.current) return [];
    return listProjectBackups(activeProjectRef.current.id);
  }, []);

  const restoreActiveProjectFromBackup = useCallback(
    async (backupFileName: string) => {
      const current = activeProjectRef.current;
      if (!current) return;
      const restored = await restoreProjectBackup(current.id, backupFileName);
      const hydrated = await rehydrateProjectMedia(restored);
      setActiveProject(hydrated.project);
      setMissingAssets(hydrated.missingAssets);
      setDisconnectedDrivesInProject(hydrated.disconnectedDrives);
      await refreshCacheStats();
    },
    [refreshCacheStats]
  );

  const updateAppSettings = useCallback(
    async (updates: Partial<AppSettings>) => {
      const nextSettings: AppSettings = {
        ...settingsRef.current,
        ...updates,
        authUser: {
          ...settingsRef.current.authUser,
          ...(updates.authUser || {}),
        },
      };
      setSettings(nextSettings);
      await saveAppSettings(nextSettings);
      await refreshCacheStats();
    },
    [refreshCacheStats]
  );

  return (
    <WorkspaceContext.Provider
      value={{
        currentView,
        settings,
        savedProjects,
        activeProject,
        isLoading,
        isOpeningProject,
        cacheStats,
        bootstrapStatus,
        needsInitialSetup,
        storageUnavailableReason,
        missingAssets,
        disconnectedDrivesInProject,
        isCreateModalOpen,
        openCreateModal,
        closeCreateModal,
        refreshBootstrap,
        completeInitialSetup,
        migrateStorageDirectory,
        navigateToHome,
        navigateToSettings,
        returnFromSettings,
        createProject,
        openProject,
        duplicateProject,
        deleteProject,
        renameProject,
        saveProjectSnapshot,
        switchActiveProjectMode,
        importMediaFromPath,
        relinkAssetInActiveProject,
        scanAndRelinkActiveProjectFolder,
        clearMissingAssetsBanner,
        generateProxyForAsset,
        toggleProxyPreviewForAsset,
        listActiveProjectBackups,
        restoreActiveProjectFromBackup,
        updateAppSettings,
        refreshCacheStats,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
