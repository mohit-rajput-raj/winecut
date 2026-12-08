'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderSearch,
  HardDrive,
  Link2,
  X,
} from 'lucide-react';
import {
  formatStorageBytes,
  selectDirectoryDialog,
  selectMediaFilesDialog,
} from '../../lib/workspace/storage';
import { useWorkspace } from '../../lib/workspace/WorkspaceContext';

interface RelinkMediaModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function RelinkMediaModal({ isOpen, onClose }: RelinkMediaModalProps) {
  const {
    missingAssets,
    disconnectedDrivesInProject,
    relinkAssetInActiveProject,
    scanAndRelinkActiveProjectFolder,
  } = useWorkspace();

  const [busyAssetId, setBusyAssetId] = useState<string | null>(null);
  const [isScanningFolder, setIsScanningFolder] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!isOpen || missingAssets.length === 0) return null;

  const handleLocateSingle = async (assetId: string, type: 'video' | 'audio' | 'image') => {
    setBusyAssetId(assetId);
    setStatusMessage(null);
    try {
      const files = await selectMediaFilesDialog({
        multiple: false,
        mediaFilter: type,
      });
      if (files[0]) {
        const updated = await relinkAssetInActiveProject(assetId, files[0]);
        if (updated) {
          setStatusMessage(`Relinked "${updated.name}" successfully.`);
        }
      }
    } catch (err) {
      setStatusMessage(`Relink failed: ${String(err)}`);
    } finally {
      setBusyAssetId(null);
    }
  };

  const handleScanFolder = async () => {
    setIsScanningFolder(true);
    setStatusMessage(null);
    try {
      const folder = await selectDirectoryDialog({
        title: 'Select Folder Containing Moved Source Media',
      });
      if (folder) {
        const count = await scanAndRelinkActiveProjectFolder(folder);
        setStatusMessage(
          count > 0
            ? `Automatically relinked ${count} missing file(s).`
            : 'No matching filenames were found inside that folder.'
        );
      }
    } catch (err) {
      setStatusMessage(`Folder scan error: ${String(err)}`);
    } finally {
      setIsScanningFolder(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#11141b] border border-zinc-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Missing or Moved Media Files ({missingAssets.length})
              </h2>
              <p className="text-[11px] text-zinc-400">
                {disconnectedDrivesInProject
                  ? 'One or more drives appear disconnected. Reconnect your drive or locate the files below.'
                  : 'Original media files could not be verified at their saved filesystem paths.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
          {statusMessage && (
            <div className="flex items-center gap-2 rounded-lg bg-[#0d1418] border border-teal-500/30 px-3 py-2 text-xs text-teal-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0d1016] border border-zinc-800/70 p-3.5">
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-zinc-200">
                Batch Auto-Relink by Folder
              </div>
              <div className="text-[11px] text-zinc-400">
                Pick the folder where your footage was moved to relink matching filenames automatically.
              </div>
            </div>
            <button
              type="button"
              disabled={isScanningFolder}
              onClick={handleScanFolder}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-500 hover:bg-teal-400 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-zinc-950 cursor-pointer shrink-0"
            >
              <FolderSearch className="h-3.5 w-3.5" />
              <span>{isScanningFolder ? 'Scanning...' : 'Auto-Locate Folder...'}</span>
            </button>
          </div>

          <div className="space-y-2">
            {missingAssets.map((asset) => {
              const savedPath =
                asset.managedPath || asset.originalPath || asset.cachedFilePath || 'Unknown path';
              return (
                <div
                  key={asset.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#161a24] border border-zinc-800/70 px-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {asset.name}
                      </span>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-400">
                        {asset.type}
                      </span>
                      {asset.fileSizeBytes ? (
                        <span className="font-mono text-[10px] text-zinc-500">
                          {formatStorageBytes(asset.fileSizeBytes)}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 truncate">
                      <HardDrive className="h-3 w-3 shrink-0 text-zinc-500" />
                      <span className="truncate" title={savedPath}>
                        {savedPath}
                      </span>
                    </div>
                    {asset.missingReason && (
                      <div className="text-[11px] text-amber-300/90">
                        {asset.missingReason}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busyAssetId === asset.id}
                    onClick={() => void handleLocateSingle(asset.id, asset.type)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#232939] hover:bg-[#2c3448] px-3 py-1.5 text-xs font-medium text-zinc-100 cursor-pointer shrink-0"
                  >
                    <Link2 className="h-3.5 w-3.5 text-teal-400" />
                    <span>{busyAssetId === asset.id ? 'Linking...' : 'Locate File...'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800/80 bg-[#0d1016] px-5 py-3">
          <span className="text-[11px] text-zinc-500">
            Timeline edits and cuts stay preserved safely inside your project JSON.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-4 py-1.5 text-xs font-medium text-zinc-200 cursor-pointer"
          >
            Continue Offline
          </button>
        </div>
      </div>
    </div>
  );
}
