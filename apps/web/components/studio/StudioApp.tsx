'use client';

import React, { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { AlertTriangle, Link2 } from 'lucide-react';
import { useWorkspace } from '../../lib/workspace/WorkspaceContext';
import { stockQueryClient } from '../../lib/stock/queries';
import { EditorProvider } from '../../lib/editor/EditorContext';
import { HomeDashboard } from '../workspace/HomeDashboard';
import { CreateProjectModal } from '../workspace/CreateProjectModal';
import { SettingsPage } from '../workspace/SettingsPage';
import { InitialSetupScreen } from '../workspace/InitialSetupScreen';
import { RelinkMediaModal } from '../workspace/RelinkMediaModal';
import { DesktopUpdaterNotice } from '../workspace/DesktopUpdaterNotice';
import { VideoEditor } from '../editor/VideoEditor';

export function StudioApp() {
  const {
    currentView,
    activeProject,
    isLoading,
    needsInitialSetup,
    storageUnavailableReason,
    missingAssets,
  } = useWorkspace();

  const [relinkDismissedForProjectId, setRelinkDismissedForProjectId] = useState<string | null>(null);
  const [forceRelinkModal, setForceRelinkModal] = useState(false);

  if (!isLoading && (needsInitialSetup || storageUnavailableReason)) {
    return (
      <main className="w-screen h-screen overflow-hidden bg-neutral-950 relative">
        <InitialSetupScreen />
        <DesktopUpdaterNotice />
      </main>
    );
  }

  const showRelinkModal =
    Boolean(activeProject) &&
    currentView !== 'settings' &&
    missingAssets.length > 0 &&
    (forceRelinkModal || relinkDismissedForProjectId !== activeProject?.id);

  const showOfflineBanner =
    Boolean(activeProject) &&
    currentView !== 'settings' &&
    missingAssets.length > 0 &&
    !showRelinkModal;

  return (
    <QueryClientProvider client={stockQueryClient}>
      <main className="w-screen h-screen overflow-hidden bg-neutral-950 relative">
      {/* Home Panel (CapCut-style Project Dashboard) */}
      {!activeProject && currentView === 'home' && <HomeDashboard />}

      {/* Active Workspace (Wrapped in EditorProvider synced to Top-Most WorkspaceContext) */}
      {activeProject && (
        <EditorProvider key={activeProject.id}>
          <div className={currentView === 'settings' ? 'hidden' : 'w-full h-full flex flex-col'}>
            {showOfflineBanner && (
              <div className="bg-amber-950/90 border-b border-amber-500/40 px-4 py-1.5 flex items-center justify-between gap-3 text-xs text-amber-100 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">
                    {missingAssets.length} media file(s) are missing or stored on a disconnected drive.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setForceRelinkModal(true)}
                  className="inline-flex items-center gap-1.5 rounded bg-amber-400 hover:bg-amber-300 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-950 shrink-0 cursor-pointer"
                >
                  <Link2 className="w-3 h-3" />
                  <span>Relink Media</span>
                </button>
              </div>
            )}
            <div className="flex-1 min-h-0">
              <VideoEditor />
            </div>
          </div>
          <RelinkMediaModal
            isOpen={showRelinkModal}
            onClose={() => {
              setForceRelinkModal(false);
              setRelinkDismissedForProjectId(activeProject.id);
            }}
          />
        </EditorProvider>
      )}

      {/* Professional Studio Settings Page (Preserves active project context beneath when opened!) */}
      {currentView === 'settings' && <SettingsPage />}

      {/* Create New Project Workflow Choice Modal (Clipping vs Video Editing) */}
      <CreateProjectModal />

      {/* Signed Auto-Update Prompt (Desktop Runtime Only) */}
      <DesktopUpdaterNotice />
      </main>
    </QueryClientProvider>
  );
}
