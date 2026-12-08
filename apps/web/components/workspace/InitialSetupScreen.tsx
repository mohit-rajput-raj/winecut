'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  formatStorageBytes,
  inspectDirectoryHealth,
  selectDirectoryDialog,
} from '../../lib/workspace/storage';
import { useWorkspace } from '../../lib/workspace/WorkspaceContext';
import type { DirectoryHealth } from '../../lib/editor/types';

const SUBDIRECTORIES = [
  { name: 'Projects/', desc: 'Canonical project JSON timelines' },
  { name: 'Media/', desc: 'Optional copied/moved media assets' },
  { name: 'Proxies/', desc: 'Lightweight 720p editing proxies' },
  { name: 'Thumbnails/', desc: 'Timeline frame & asset thumbnails' },
  { name: 'Waveforms/', desc: 'Cached audio peak data' },
  { name: 'Cache/', desc: 'App settings & temporary render scratch' },
  { name: 'Exports/', desc: 'Default rendered output videos' },
  { name: 'Presets/', desc: 'Custom effects & color grading presets' },
  { name: 'Plugins/', desc: 'Extensions & custom LUT/shader assets' },
  { name: 'Backups/', desc: 'Autosave snapshots & crash recovery' },
];

export function InitialSetupScreen() {
  const {
    bootstrapStatus,
    storageUnavailableReason,
    completeInitialSetup,
    refreshBootstrap,
  } = useWorkspace();

  const defaultRoot =
    bootstrapStatus?.dataRoot || bootstrapStatus?.suggestedRoot || '';
  const [customRoot, setCustomRoot] = useState<string | null>(null);
  const selectedRoot = customRoot ?? defaultRoot;
  const [health, setHealth] = useState<DirectoryHealth | null>(
    bootstrapStatus?.health || null
  );
  const [isChecking, setIsChecking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    storageUnavailableReason
  );

  useEffect(() => {
    if (!selectedRoot.trim()) return;
    let cancelled = false;
    inspectDirectoryHealth(selectedRoot.trim())
      .then((h) => {
        if (cancelled) return;
        setHealth(h);
        setErrorMsg(h.error || storageUnavailableReason || null);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRoot, storageUnavailableReason]);

  const handleBrowseFolder = async () => {
    setErrorMsg(null);
    setIsChecking(true);
    try {
      const picked = await selectDirectoryDialog({
        title: 'Choose Winecut ApplicationData Folder',
        defaultPath: selectedRoot || undefined,
      });
      if (picked) {
        setCustomRoot(picked);
        const h = await inspectDirectoryHealth(picked);
        setHealth(h);
        if (h.error) setErrorMsg(h.error);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setIsChecking(false);
    }
  };

  const handleInitialize = async () => {
    if (!selectedRoot.trim()) {
      setErrorMsg('Please choose a valid storage folder.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await completeInitialSetup(selectedRoot.trim());
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const canInitialize =
    Boolean(selectedRoot.trim()) &&
    !isSubmitting &&
    !isChecking &&
    health !== null &&
    !health.driveMissing &&
    health.writable;

  return (
    <div className="min-h-screen w-full bg-[#0a0c10] text-zinc-100 flex items-center justify-center p-6 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl bg-[#11141b] border border-zinc-800/80 shadow-2xl shadow-black/60 p-7 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/15 text-teal-400">
                <Film className="h-4 w-4" />
              </div>
              <span className="text-xs font-semibold tracking-wider uppercase text-teal-400">
                {storageUnavailableReason
                  ? 'Storage Drive Attention Required'
                  : 'First-Launch Storage Setup'}
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
              {storageUnavailableReason
                ? 'Reconnect or Choose Application Data Folder'
                : 'Choose Your Winecut ApplicationData Folder'}
            </h1>
            <p className="text-xs leading-relaxed text-zinc-400 max-w-2xl">
              Winecut stores project metadata, thumbnails, waveform peaks, proxies, backups, and exports directly inside your native operating-system filesystem. Imported source videos remain in their original location by default with zero duplication.
            </p>
          </div>
        </div>

        {(errorMsg || storageUnavailableReason) && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <div className="space-y-1 flex-1">
              <p className="font-medium text-amber-100">
                {errorMsg || storageUnavailableReason}
              </p>
              <p className="text-[11px] text-amber-200/80">
                If your data folder is on an external USB or secondary drive, reconnect it and click Retry Check, or pick another writable folder below.
              </p>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          <label className="block text-xs font-medium text-zinc-300">
            Selected ApplicationData Root Directory
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={selectedRoot}
              onChange={(e) => setCustomRoot(e.target.value)}
              placeholder="Choose a folder on your local drive..."
              className="flex-1 rounded-lg bg-[#0b0d12] border border-zinc-800 px-3.5 py-2.5 font-mono text-xs text-zinc-100 focus:outline-none focus:border-teal-500/70"
            />
            <button
              type="button"
              onClick={handleBrowseFolder}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1d2230] hover:bg-[#272e40] border border-zinc-700/70 px-4 py-2.5 text-xs font-medium text-zinc-100 cursor-pointer shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5 text-teal-400" />
              <span>Browse Folder...</span>
            </button>
          </div>

          {health && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0c0e14] border border-zinc-800/70 px-3.5 py-2.5 text-[11px]">
              <div className="flex items-center gap-2">
                {isChecking ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-400" />
                ) : health.writable && !health.driveMissing ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                )}
                <span className="text-zinc-300">
                  {health.driveMissing
                    ? 'Drive disconnected or missing'
                    : health.writable
                      ? 'Writable native location verified'
                      : 'Write permission denied'}
                </span>
              </div>

              <div className="flex items-center gap-4 font-mono text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <HardDrive className="h-3.5 w-3.5 text-zinc-500" />
                  Free: {formatStorageBytes(health.freeBytes)} /{' '}
                  {formatStorageBytes(health.totalBytes)}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#0c0f15] border border-zinc-800/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-200">
              Directory Structure Created Automatically
            </span>
            <span className="font-mono text-[10px] text-teal-400">
              10 Managed Folders
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {SUBDIRECTORIES.map((dir) => (
              <div
                key={dir.name}
                title={dir.desc}
                className="rounded-lg bg-[#131720] px-2.5 py-2 border border-zinc-800/60"
              >
                <div className="font-mono text-[11px] font-medium text-zinc-100">
                  {dir.name}
                </div>
                <div className="text-[10px] text-zinc-500 truncate">
                  {dir.desc}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <ShieldCheck className="h-4 w-4 text-teal-400 shrink-0" />
            <span>You can safely migrate this location anytime in Settings.</span>
          </div>

          <div className="flex items-center gap-2.5">
            {storageUnavailableReason && (
              <button
                type="button"
                onClick={() => void refreshBootstrap()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#191d28] hover:bg-[#222836] px-4 text-xs font-medium text-zinc-200 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Original Drive</span>
              </button>
            )}
            <button
              type="button"
              disabled={!canInitialize}
              onClick={handleInitialize}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-teal-500 hover:bg-teal-400 disabled:opacity-45 disabled:cursor-not-allowed px-5 text-xs font-semibold text-zinc-950 transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Initializing...' : 'Initialize & Open Winecut'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
