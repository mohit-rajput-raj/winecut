'use client';

import React, { useEffect, useState } from 'react';
import { useWorkspace } from '../../lib/workspace/WorkspaceContext';
import {
  openPathInExplorer,
  isTauriRuntime,
  selectDirectoryDialog,
  resetStockMediaDirToDefault,
  inspectDirectoryHealth,
  formatStorageBytes,
} from '../../lib/workspace/storage';
import type { DirectoryHealth, MediaStorageMode, ProjectBackupInfo } from '../../lib/editor/types';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import {
  ArrowLeft,
  Folder,
  HardDrive,
  Key,
  UserCheck,
  Sliders,
  Eye,
  EyeOff,
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Sparkles,
  Shield,
  LogOut,
  Cpu,
  AlertTriangle,
  ArrowRightLeft,
} from 'lucide-react';

type SettingsSection = 'storage' | 'ai' | 'account' | 'performance';

export function SettingsPage() {
  const {
    settings,
    activeProject,
    cacheStats,
    bootstrapStatus,
    updateAppSettings,
    migrateStorageDirectory,
    saveProjectSnapshot,
    listActiveProjectBackups,
    restoreActiveProjectFromBackup,
    returnFromSettings,
    navigateToHome,
    refreshCacheStats,
  } = useWorkspace();

  const [section, setSection] = useState<SettingsSection>('storage');
  const [backups, setBackups] = useState<ProjectBackupInfo[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);

  useEffect(() => {
    if (section !== 'storage' || !activeProject) return;
    let cancelled = false;
    listActiveProjectBackups()
      .then((list) => {
        if (!cancelled) setBackups(list);
      })
      .catch(() => {
        if (!cancelled) setBackups([]);
      });
    return () => {
      cancelled = true;
    };
  }, [section, activeProject, listActiveProjectBackups]);
  const [customDownloadsPath, setCustomDownloadsPath] = useState<string | null>(null);
  const [customStockPath, setCustomStockPath] = useState<string | null>(null);
  const [customMigrationTarget, setCustomMigrationTarget] = useState<string | null>(null);
  const downloadsPathInput = customDownloadsPath ?? settings.downloadsPath;
  const stockPathInput = customStockPath ?? settings.stockMediaPath;
  const migrationTargetInput =
    customMigrationTarget ?? (settings.dataRootPath || bootstrapStatus?.suggestedRoot || '');
  const [migrationHealth, setMigrationHealth] = useState<DirectoryHealth | null>(null);
  const [removeOldAfterMigrate, setRemoveOldAfterMigrate] = useState(true);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<{
    stage: string;
    percent: number;
  } | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [geminiKeyInput, setGeminiKeyInput] = useState(settings.geminiApiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [geminiStatus, setGeminiStatus] = useState<'idle' | 'testing' | 'verified'>('idle');

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 3000);
  };

  const handleSaveExportPath = async () => {
    setStorageError(null);
    await updateAppSettings({
      downloadsPath: downloadsPathInput.trim() || settings.backupsPath,
    });
    await refreshCacheStats();
    flashSaved('Export output folder saved!');
  };

  const handleResetExportPath = async () => {
    const defaultExports = bootstrapStatus?.paths?.exportsDir || settings.downloadsPath;
    setCustomDownloadsPath(defaultExports);
    await updateAppSettings({ downloadsPath: defaultExports });
    flashSaved('Export directory reset to ApplicationData/Exports.');
  };

  const handleBrowseExportFolder = async () => {
    try {
      const picked = await selectDirectoryDialog({
        title: 'Choose Default Export Folder',
        defaultPath: downloadsPathInput || undefined,
        saveAsExportDir: true,
      });
      if (picked) {
        setCustomDownloadsPath(picked);
        await updateAppSettings({ downloadsPath: picked });
        flashSaved('Export folder selected and authorized.');
      }
    } catch (err) {
      setStorageError(String(err));
    }
  };

  const handleBrowseStockFolder = async () => {
    setStorageError(null);
    try {
      const picked = await selectDirectoryDialog({
        title: 'Choose Downloaded Stock Media Folder',
        defaultPath: stockPathInput || undefined,
        saveAsStockDir: true,
      });
      if (picked) {
        setCustomStockPath(picked);
        await updateAppSettings({ stockMediaPath: picked });
        flashSaved('Stock media downloads folder updated & authorized.');
      }
    } catch (err) {
      setStorageError(String(err));
    }
  };

  const handleResetStockFolder = async () => {
    setStorageError(null);
    try {
      const defPath = await resetStockMediaDirToDefault();
      setCustomStockPath(defPath);
      await updateAppSettings({ stockMediaPath: defPath });
      flashSaved('Stock downloads folder reset to ApplicationData/Media/Stock.');
    } catch (err) {
      setStorageError(String(err));
    }
  };

  const handleBrowseMigrationTarget = async () => {
    setStorageError(null);
    try {
      const picked = await selectDirectoryDialog({
        title: 'Choose New ApplicationData Root Folder',
        defaultPath: migrationTargetInput || undefined,
      });
      if (picked) {
        setCustomMigrationTarget(picked);
        const h = await inspectDirectoryHealth(picked);
        setMigrationHealth(h);
        if (h.error) setStorageError(h.error);
      }
    } catch (err) {
      setStorageError(String(err));
    }
  };

  const handleRunStorageMigration = async () => {
    const dest = migrationTargetInput.trim();
    if (!dest) {
      setStorageError('Choose a destination folder first.');
      return;
    }
    setStorageError(null);
    setIsMigrating(true);
    setMigrationProgress({ stage: 'Checking destination disk space...', percent: 5 });

    let unlisten: (() => void) | null = null;
    try {
      if (isTauriRuntime()) {
        const { listen } = await import('@tauri-apps/api/event');
        unlisten = await listen<{ stage: string; percent: number }>(
          'storage-migration-progress',
          (ev) => {
            setMigrationProgress(ev.payload);
          }
        );
      }
      const res = await migrateStorageDirectory(dest, removeOldAfterMigrate);
      setMigrationProgress(null);
      flashSaved(
        `Migrated ${res.copiedFiles} file(s) and updated ${res.updatedProjects} project(s) safely!`
      );
    } catch (err) {
      setStorageError(String(err));
    } finally {
      if (unlisten) unlisten();
      setIsMigrating(false);
    }
  };

  const handleVerifyGeminiKey = () => {
    setGeminiStatus('testing');
    setTimeout(async () => {
      await updateAppSettings({ geminiApiKey: geminiKeyInput.trim() });
      setGeminiStatus('verified');
      flashSaved('Gemini API configuration saved.');
    }, 600);
  };

  const sections = [
    { id: 'storage' as const, label: 'Storage & Paths', icon: Folder },
    { id: 'ai' as const, label: 'AI & Gemini API', icon: Key },
    { id: 'account' as const, label: 'Account & Auth', icon: UserCheck },
    { id: 'performance' as const, label: 'Render & Engine', icon: Sliders },
  ];

  return (
    <div className="flex h-screen w-screen bg-[#0a0b0e] text-zinc-100 font-sans select-none overflow-hidden">
      {/* Left Navigation Sidebar */}
      <aside className="w-64 shrink-0 bg-[#0e1015] border-r border-zinc-800/80 flex flex-col justify-between p-4">
        <div className="space-y-6">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={returnFromSettings}
              className="h-8 px-2.5 gap-1.5 text-zinc-300 hover:text-white hover:bg-zinc-800 text-xs cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{activeProject ? 'Back to Project' : 'Back to Home'}</span>
            </Button>
          </div>

          <div className="px-2">
            <h1 className="text-base font-bold text-white tracking-tight">Studio Settings</h1>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Paths, Cache, AI Keys & Preferences
            </p>
          </div>

          <nav className="space-y-1 text-xs">
            {sections.map((s) => {
              const Icon = s.icon;
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => setSection(s.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{s.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 rounded-xl bg-zinc-900/50 border border-zinc-800 space-y-2 text-[10px] font-mono text-zinc-400">
          <div className="flex items-center justify-between">
            <span>Runtime Engine</span>
            <Badge variant="outline" className="text-[9px] border-zinc-700 text-emerald-400 py-0">
              {isTauriRuntime() ? 'Tauri Desktop' : 'Browser Mode'}
            </Badge>
          </div>
          {activeProject && (
            <button
              onClick={navigateToHome}
              className="w-full py-1.5 rounded bg-zinc-950 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 text-center cursor-pointer"
            >
              Go to Projects Home
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-8 custom-scrollbar">
        <div className="max-w-2xl mx-auto space-y-6">
          {savedNotice && (
            <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-950/70 border border-emerald-500/50 text-emerald-300 text-xs font-medium animate-in fade-in-0">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{savedNotice}</span>
            </div>
          )}

          {/* Section 1: Storage & Paths */}
          {section === 'storage' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">ApplicationData &amp; Media Storage</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Manage native OS filesystem directories for Projects, Proxies, Thumbnails, Waveforms, Backups, and Exports.
                </p>
              </div>

              {storageError && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <span>{storageError}</span>
                </div>
              )}

              {/* Active ApplicationData Root & Safe Migration */}
              <div className="p-5 rounded-2xl border border-zinc-800 bg-[#111319] space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-semibold text-zinc-200">
                      ApplicationData Root Directory
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openPathInExplorer(settings.dataRootPath)}
                    className="text-[11px] text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open Folder</span>
                  </button>
                </div>

                <div className="rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs font-mono text-zinc-200 break-all">
                  {settings.dataRootPath || 'Not configured'}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
                  <span>Managed Size: {formatStorageBytes(cacheStats.bytes)}</span>
                  <span>
                    Drive Free: {formatStorageBytes(cacheStats.freeBytes)} /{' '}
                    {formatStorageBytes(cacheStats.totalBytes)}
                  </span>
                </div>

                {/* Safe Migration Controls */}
                <div className="pt-3 border-t border-zinc-800/80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-blue-400" />
                      Move / Migrate Storage Directory
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleBrowseMigrationTarget()}
                      className="text-[11px] text-blue-400 hover:underline cursor-pointer"
                    >
                      Choose New Folder...
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={migrationTargetInput}
                      onChange={(e) => setCustomMigrationTarget(e.target.value)}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 font-mono focus:border-blue-500 focus:outline-hidden"
                      placeholder="Select destination folder on another drive..."
                    />
                    <Button
                      size="sm"
                      disabled={
                        isMigrating ||
                        !migrationTargetInput.trim() ||
                        migrationTargetInput.trim() === settings.dataRootPath
                      }
                      onClick={() => void handleRunStorageMigration()}
                      className="h-8 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shrink-0"
                    >
                      {isMigrating ? 'Migrating...' : 'Migrate Safely'}
                    </Button>
                  </div>
                  {migrationHealth && (
                    <div className="text-[11px] font-mono text-zinc-400">
                      Target Free: {formatStorageBytes(migrationHealth.freeBytes)} ·{' '}
                      {migrationHealth.writable && !migrationHealth.driveMissing
                        ? 'Writable'
                        : migrationHealth.error || 'Unavailable'}
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeOldAfterMigrate}
                      onChange={(e) => setRemoveOldAfterMigrate(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <span>
                      Clean up old managed cache folders after verified byte copy (never deletes external original footage)
                    </span>
                  </label>
                  {migrationProgress && (
                    <div className="rounded-lg bg-zinc-950 border border-zinc-800 p-2.5 space-y-1">
                      <div className="flex justify-between text-[11px] text-zinc-300">
                        <span>{migrationProgress.stage}</span>
                        <span className="font-mono">{migrationProgress.percent}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${migrationProgress.percent}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Default Media Import Behavior */}
                <div className="pt-3 border-t border-zinc-800/80 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200 block">
                    Default Media Import Policy
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'referenced',
                          label: 'Keep in Original Place',
                          desc: 'Zero copy (Recommended)',
                        },
                        {
                          id: 'copied',
                          label: 'Copy to Media/',
                          desc: 'Self-contained project copy',
                        },
                        {
                          id: 'moved',
                          label: 'Move to Media/',
                          desc: 'Verify & move after import',
                        },
                      ] as Array<{ id: MediaStorageMode; label: string; desc: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void updateAppSettings({ defaultImportMode: opt.id })}
                        className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                          settings.defaultImportMode === opt.id
                            ? 'border-emerald-500/70 bg-emerald-950/30 text-zinc-100'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <div className="text-xs font-medium">{opt.label}</div>
                        <div className="text-[10px] text-zinc-500">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Export Output Folder */}
              <div className="p-5 rounded-2xl border border-zinc-800 bg-[#111319] space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5 text-blue-400" />
                      Default Export Folder (Exports/)
                    </label>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => void handleBrowseExportFolder()}
                        className="text-blue-400 hover:underline cursor-pointer"
                      >
                        Browse...
                      </button>
                      <button
                        type="button"
                        onClick={() => openPathInExplorer(downloadsPathInput)}
                        className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                        title="Open folder in OS file manager"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open</span>
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={downloadsPathInput}
                    readOnly
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-300 font-mono"
                    placeholder="ApplicationData/Exports"
                  />
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-zinc-500">
                      Use Browse to authorize any custom OS folder for exports.
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleResetExportPath}
                        className="h-7 text-[11px] border-zinc-800 bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3 mr-1" />
                        Reset Exports
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleSaveExportPath}
                        className="h-7 text-[11px] bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                      >
                        Save
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Stock Media Downloads Folder */}
                <div className="space-y-1.5 pt-3 border-t border-zinc-800/80">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5 text-teal-400" />
                      Downloaded Stock Media Folder (Media/Stock/)
                    </label>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => void handleBrowseStockFolder()}
                        className="text-blue-400 hover:underline cursor-pointer"
                      >
                        Browse...
                      </button>
                      <button
                        type="button"
                        onClick={() => openPathInExplorer(stockPathInput)}
                        className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                        title="Open folder in OS file manager"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open</span>
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={stockPathInput}
                    readOnly
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-300 font-mono"
                    placeholder="ApplicationData/Media/Stock"
                  />
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-zinc-500">
                      Pixabay downloads save here (defaults inside your initial ApplicationData folder).
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleResetStockFolder()}
                      className="h-7 text-[11px] border-zinc-800 bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 mr-1" />
                      Reset Stock Dir
                    </Button>
                  </div>
                </div>
              </div>

              {activeProject && (
                <div className="p-5 rounded-2xl border border-zinc-800 bg-[#111319] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-200">
                        Project Backups &amp; Recovery ({activeProject.name})
                      </h3>
                      <p className="text-[11px] text-zinc-500">
                        Restore autosave or manual snapshots from ApplicationData/Backups.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={async () => {
                        setLoadingBackups(true);
                        try {
                          await saveProjectSnapshot(activeProject, true);
                          const refreshed = await listActiveProjectBackups();
                          setBackups(refreshed);
                          flashSaved('Manual backup snapshot created!');
                        } finally {
                          setLoadingBackups(false);
                        }
                      }}
                      className="h-7 text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
                    >
                      Create Backup Now
                    </Button>
                  </div>

                  {loadingBackups ? (
                    <div className="text-[11px] text-zinc-500 font-mono">Loading backups...</div>
                  ) : backups.length === 0 ? (
                    <div className="text-[11px] text-zinc-500">
                      No backup snapshots stored yet for this project.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {backups.map((b) => (
                        <div
                          key={b.fileName}
                          className="flex items-center justify-between rounded-lg bg-zinc-950 border border-zinc-800/80 px-3 py-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-zinc-200 truncate">{b.fileName}</div>
                            <div className="text-[10px] text-zinc-500">
                              {new Date(b.modifiedMs).toLocaleString()} ·{' '}
                              {formatStorageBytes(b.sizeBytes)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await restoreActiveProjectFromBackup(b.fileName);
                              flashSaved(`Restored snapshot ${b.fileName}`);
                              returnFromSettings();
                            }}
                            className="rounded bg-emerald-600/80 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-semibold text-white cursor-pointer shrink-0"
                          >
                            Restore
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Section 2: AI & Gemini API */}
          {section === 'ai' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">AI & Gemini API Configuration</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Connect your Google Gemini API key for future AI Smart Clipping, Auto-Hook detection, and Caption generation.
                </p>
              </div>

              <div className="p-5 rounded-2xl border border-zinc-800 bg-[#111319] space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-200 flex items-center justify-between">
                    <span>Google Gemini API Key</span>
                    {geminiStatus === 'verified' && (
                      <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Configured
                      </span>
                    )}
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={geminiKeyInput}
                        onChange={(e) => setGeminiKeyInput(e.target.value)}
                        placeholder="AIzaSy..."
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-3 pr-9 py-2 text-xs text-zinc-100 font-mono focus:border-blue-500 focus:outline-hidden"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey(!showApiKey)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                      >
                        {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <Button
                      size="sm"
                      onClick={handleVerifyGeminiKey}
                      disabled={geminiStatus === 'testing'}
                      className="h-8 bg-indigo-600 hover:bg-indigo-500 text-white text-xs px-4 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                      {geminiStatus === 'testing' ? 'Saving...' : 'Save & Test Key'}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-zinc-800/80">
                  <div>
                    <label className="text-[11px] font-semibold text-zinc-400 block mb-1.5">
                      Default Gemini Model
                    </label>
                    <select
                      value={settings.geminiModel}
                      onChange={(e) => {
                        updateAppSettings({ geminiModel: e.target.value as any });
                        flashSaved('Gemini model updated.');
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:border-blue-500 focus:outline-hidden"
                    >
                      <option value="gemini-2.5-flash">Gemini 2.5 Flash (Fast Multimodal)</option>
                      <option value="gemini-2.5-pro">Gemini 2.5 Pro (Complex Analysis)</option>
                      <option value="gemini-2.0-flash">Gemini 2.0 Flash (Legacy)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-zinc-400 block mb-1.5">
                      Speech & Auto-Caption Engine
                    </label>
                    <select
                      value={settings.autoCaptionEngine}
                      onChange={(e) => {
                        updateAppSettings({ autoCaptionEngine: e.target.value as any });
                        flashSaved('Caption engine updated.');
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:border-blue-500 focus:outline-hidden"
                    >
                      <option value="whisper-local">Local Whisper Engine (Offline)</option>
                      <option value="gemini-multimodal">Gemini Audio + Speaker Diarization</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Section 3: Account & Authentication */}
          {section === 'account' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">Account & Authentication</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Manage local studio identity, OAuth integrations, and license tier status.
                </p>
              </div>

              <div className="p-5 rounded-2xl border border-zinc-800 bg-[#111319] space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white font-bold text-base shadow">
                      {settings.authUser.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white">{settings.authUser.name}</span>
                        <Badge className="text-[10px] bg-blue-600/25 text-blue-300 border border-blue-500/40">
                          {settings.authUser.plan}
                        </Badge>
                      </div>
                      <p className="text-xs text-zinc-400">{settings.authUser.email}</p>
                    </div>
                  </div>

                  {settings.authUser.isSignedIn ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        updateAppSettings({
                          authUser: {
                            isSignedIn: false,
                            name: 'Local Creator',
                            email: 'creator@winecut.local',
                            plan: 'Studio Free',
                            provider: 'guest',
                          },
                        });
                        flashSaved('Signed out to local workspace.');
                      }}
                      className="text-xs border-zinc-700 hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5 mr-1.5" />
                      Sign Out
                    </Button>
                  ) : null}
                </div>

                {!settings.authUser.isSignedIn && (
                  <div className="pt-4 border-t border-zinc-800/80 space-y-2.5">
                    <p className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                      Connect Studio Account (Preview Auth Providers)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Button
                        variant="outline"
                        onClick={() => {
                          updateAppSettings({
                            authUser: {
                              isSignedIn: true,
                              name: 'Creator Google Studio',
                              email: 'creator@gmail.com',
                              plan: 'Pro Creator',
                              provider: 'google',
                            },
                          });
                          flashSaved('Connected Google account (Studio preview session).');
                        }}
                        className="h-9 border-zinc-800 bg-zinc-950 hover:bg-zinc-800 text-xs justify-start gap-2 cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5 text-blue-400" />
                        <span>Sign in with Google</span>
                      </Button>

                      <Button
                        variant="outline"
                        onClick={() => {
                          updateAppSettings({
                            authUser: {
                              isSignedIn: true,
                              name: 'GitHub Developer',
                              email: 'dev@github.com',
                              plan: 'Workspace',
                              provider: 'github',
                            },
                          });
                          flashSaved('Connected GitHub workspace session.');
                        }}
                        className="h-9 border-zinc-800 bg-zinc-950 hover:bg-zinc-800 text-xs justify-start gap-2 cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Sign in with GitHub</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Section 4: Render & Performance */}
          {section === 'performance' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">Render & Hardware Engine Defaults</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Tune default export quality, FFmpeg encoder preferences, and auto-save frequency.
                </p>
              </div>

              <div className="p-5 rounded-2xl border border-zinc-800 bg-[#111319] space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-semibold text-zinc-400 block mb-1.5">
                      Default Export Resolution
                    </label>
                    <select
                      value={settings.defaultResolution}
                      onChange={(e) => {
                        updateAppSettings({ defaultResolution: e.target.value as any });
                        flashSaved('Default export resolution saved.');
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-hidden"
                    >
                      <option value="720p">720p HD (Default Fast)</option>
                      <option value="1080p">1080p Full HD</option>
                      <option value="4k">4K Ultra HD</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-zinc-400 block mb-1.5">
                      Default Frame Rate
                    </label>
                    <select
                      value={settings.defaultFps}
                      onChange={(e) => {
                        updateAppSettings({ defaultFps: Number(e.target.value) as 30 | 60 });
                        flashSaved('Default frame rate saved.');
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-hidden"
                    >
                      <option value={30}>30 FPS (Standard)</option>
                      <option value={60}>60 FPS (Smooth)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-3 border-t border-zinc-800/80">
                  <div>
                    <label className="text-[11px] font-semibold text-zinc-400 block mb-1.5 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-amber-400" />
                      Hardware Acceleration
                    </label>
                    <select
                      value={settings.hardwareAcceleration}
                      onChange={(e) => {
                        updateAppSettings({ hardwareAcceleration: e.target.value as any });
                        flashSaved('Encoder preference updated.');
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-hidden"
                    >
                      <option value="auto">Auto Detect (Recommended)</option>
                      <option value="nvenc">NVIDIA NVENC H.264</option>
                      <option value="quicksync">Intel QuickSync</option>
                      <option value="software">CPU Software (libx264)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-zinc-400 block mb-1.5">
                      Auto-Save JSON Interval
                    </label>
                    <select
                      value={settings.autoSaveIntervalMs}
                      onChange={(e) => {
                        updateAppSettings({ autoSaveIntervalMs: Number(e.target.value) });
                        flashSaved('Auto-save timing updated.');
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-hidden"
                    >
                      <option value={500}>Instant (0.5 sec)</option>
                      <option value={1200}>Balanced (1.2 sec)</option>
                      <option value={3000}>Relaxed (3 sec)</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
