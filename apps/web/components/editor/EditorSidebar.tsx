'use client';
/* eslint-disable @next/next/no-img-element */

import React, { useEffect, useState } from 'react';
import { useEditor } from '../../lib/editor/EditorContext';
import { useWorkspace } from '../../lib/workspace/WorkspaceContext';
import { isTauriRuntime, selectMediaFilesDialog } from '../../lib/workspace/storage';
import type { MediaStorageMode } from '../../lib/editor/types';
import { AVAILABLE_SKILLS } from '../../lib/editor/sample-data';
import {
  EFFECT_BUNDLES,
  FILTER_PRESETS,
  STICKER_PACKS,
  TEXT_STYLE_TEMPLATES,
} from '../../lib/editor/presets/bundles';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { StockMediaPanel } from './StockMediaPanel';
import { MotionTextLibraryPanel } from './MotionTextLibraryPanel';
import {
  Globe,
  FolderPlus, 
  Type, 
  Music, 
  Sparkles, 
  Sliders, 
  Check, 
  Zap, 
  Upload, 
  FileVideo,
  FileAudio,
  Smile
} from 'lucide-react';

export function EditorSidebar() {
  const { 
    project, 
    selectedClip,
    activeSidebarTab, 
    setActiveSidebarTab, 
    addClipToTrack, 
    autoAddMediaToTimeline,
    addTextClip,
    addRichTextClip,
    addStickerClip,
    applyClipFilterPreset,
    toggleClipLayerEffect,
    applySkill,
    updateClip,
    importMediaAsset 
  } = useEditor();

  const {
    settings,
    importMediaFromPath,
    generateProxyForAsset,
    toggleProxyPreviewForAsset,
  } = useWorkspace();

  const [appliedSkill, setAppliedSkill] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [isProcessingFile, setIsProcessingFile] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<MediaStorageMode>(
    settings.defaultImportMode || 'referenced'
  );
  const [proxyBusyId, setProxyBusyId] = useState<string | null>(null);

  const tabs = [
    { id: 'media' as const, label: 'Media', icon: FolderPlus },
    { id: 'stock' as const, label: 'Stock', icon: Globe },
    { id: 'text' as const, label: 'Text', icon: Type },
    { id: 'stickers' as const, label: 'Stickers', icon: Smile },
    { id: 'audio' as const, label: 'Audio', icon: Music },
    { id: 'effects' as const, label: 'FX & LUTs', icon: Sliders },
    { id: 'skills' as const, label: 'AI Skills', icon: Sparkles },
  ];

  const resolveTargetVisualClipId = (): string | null => {
    if (selectedClip && (selectedClip.type === 'video' || selectedClip.type === 'image' || selectedClip.type === 'sticker')) {
      return selectedClip.id;
    }
    const v1 = project.timeline.tracks.find((t) => t.id === 'track-v1') || project.timeline.tracks.find((t) => t.type === 'video');
    return v1?.clips[0]?.id ?? null;
  };

  const handleDragStartPayload = (e: React.DragEvent, payload: Record<string, unknown>) => {
    e.dataTransfer.setData('application/x-winecut-drag', JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleRunSkill = (id: string) => {
    applySkill(id);
    setAppliedSkill(id);
    setTimeout(() => setAppliedSkill(null), 2500);
  };

  const inferMediaKindFromPath = (filePath: string): 'video' | 'audio' | 'image' | null => {
    const ext = filePath.split('.').pop()?.toLowerCase() || '';
    if (['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'mts', 'm2ts', 'ts'].includes(ext)) return 'video';
    if (['mp3', 'wav', 'aac', 'm4a', 'ogg', 'opus', 'flac'].includes(ext)) return 'audio';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) return 'image';
    return null;
  };

  const importNativePaths = async (paths: string[]) => {
    if (!paths.length) return;
    setIsProcessingFile(true);
    setImportError(null);
    try {
      for (const sourcePath of paths) {
        const kind = inferMediaKindFromPath(sourcePath);
        if (!kind) continue;
        const asset = await importMediaFromPath({
          sourcePath,
          kind,
          importMode,
        });
        importMediaAsset(asset);
      }
      setActiveSidebarTab('media');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsProcessingFile(false);
    }
  };

  const handleOpenNativePicker = async () => {
    try {
      const paths = await selectMediaFilesDialog({ multiple: true });
      if (paths.length > 0) {
        await importNativePaths(paths);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  // Support native OS drag-and-drop into the Tauri desktop window without copying files into browser RAM
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    import('@tauri-apps/api/webviewWindow')
      .then(({ getCurrentWebviewWindow }) =>
        getCurrentWebviewWindow().onDragDropEvent((event) => {
          if (event.payload.type === 'enter' || event.payload.type === 'over') {
            setIsDraggingOver(true);
          } else if (event.payload.type === 'leave') {
            setIsDraggingOver(false);
          } else if (event.payload.type === 'drop') {
            setIsDraggingOver(false);
            if (event.payload.paths?.length) {
              void importNativePaths(event.payload.paths);
            }
          }
        })
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importMode]);

  return (
    <aside className="w-full h-full bg-zinc-950 flex flex-col select-none overflow-hidden min-w-0">

      {/* Tab Rail Header with responsive zero-min-width */}
      <div className="flex items-center border-b border-zinc-800 bg-zinc-900/60 p-1 gap-1 min-w-0 overflow-x-auto custom-scrollbar">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSidebarTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSidebarTab(tab.id)}
              className={`flex-1 min-w-0 py-1.5 px-1 flex flex-col items-center gap-1 rounded-md text-[10px] font-medium transition-all ${
                isActive
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm border border-zinc-700/60'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-zinc-100' : 'text-zinc-400'}`} />
              <span className="truncate max-w-full text-center leading-none">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab Content Panel */}
      <div className="flex-1 p-2.5 overflow-y-auto custom-scrollbar min-w-0">
        {/* Pixabay & Stock Bundles Browser (lazy-fetched: 5 initially when opened) */}
        {activeSidebarTab === 'stock' && <StockMediaPanel isActive />}

        {/* Media Asset Bin */}
        {activeSidebarTab === 'media' && (
          <div className="space-y-3 min-w-0">
            {/* Native OS File Import Dropzone Header */}
            <div
              onClick={() => void handleOpenNativePicker()}
              className={`p-3 rounded-lg border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-1.5 ${
                isDraggingOver
                  ? 'border-blue-500 bg-blue-500/10 text-blue-200'
                  : 'border-zinc-800 hover:border-zinc-600 bg-zinc-900/40 hover:bg-zinc-900/80 text-zinc-400'
              }`}
            >
              <div className="w-8 h-8 rounded-full bg-zinc-800/80 flex items-center justify-center text-zinc-200">
                <Upload className="w-4 h-4" />
              </div>
              <div className="text-xs font-medium text-zinc-200">
                {isProcessingFile ? 'Indexing Native Media...' : 'Import Media from Disk'}
              </div>
              <div className="text-[10px] text-zinc-500 font-mono">
                Click or drop MP4, MOV, MKV, WAV (zero RAM copy)
              </div>
            </div>

            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="text-zinc-500 font-mono">Import:</span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'referenced', label: 'Keep Place' },
                    { id: 'copied', label: 'Copy' },
                    { id: 'moved', label: 'Move' },
                  ] as Array<{ id: MediaStorageMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setImportMode(m.id)}
                    className={`px-1.5 py-0.5 rounded font-mono cursor-pointer border ${
                      importMode === m.id
                        ? 'bg-zinc-800 border-zinc-600 text-zinc-100'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {importError && (
              <div className="rounded bg-amber-950/60 border border-amber-500/40 px-2 py-1 text-[10px] text-amber-200">
                {importError}
              </div>
            )}

            <div className="flex items-center justify-between pb-0.5">
              <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                Project Media Bin
              </span>
              <Badge variant="outline" className="text-[10px] font-mono border-zinc-800 text-zinc-400">
                {project.mediaLibrary.length} items
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
              {project.mediaLibrary.map((asset) => (
                <div
                  key={asset.id}
                  draggable
                  onDragStart={(e) => handleDragStartPayload(e, { kind: 'media', assetId: asset.id })}
                  className="group relative rounded-md border border-zinc-800 bg-zinc-900/60 p-2 hover:bg-zinc-800/60 transition-all flex flex-col gap-1.5 min-w-0 cursor-grab active:cursor-grabbing"
                >
                  <div className="w-full h-20 rounded bg-zinc-950 flex items-center justify-center relative overflow-hidden border border-zinc-800/80">
                    {asset.thumbnailUrl ? (
                      <img 
                        src={asset.thumbnailUrl} 
                        alt={asset.name} 
                        className="w-full h-full object-cover pointer-events-none" 
                      />
                    ) : asset.type === 'video' ? (
                      <FileVideo className="w-6 h-6 text-zinc-500 group-hover:text-zinc-300 transition-colors" />
                    ) : (
                      <FileAudio className="w-6 h-6 text-zinc-400 group-hover:text-zinc-200 transition-colors" />
                    )}
                    <span className="absolute bottom-1 right-1 text-[9px] font-mono bg-black/80 px-1 rounded text-zinc-300">
                      {asset.duration}s
                    </span>
                  </div>

                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-medium text-zinc-200 truncate" title={asset.name}>
                      {asset.name}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500 flex items-center justify-between gap-1">
                      <span className="truncate">
                        {asset.width ? `${asset.width}x${asset.height} · ` : ''}{asset.type.toUpperCase()}
                      </span>
                      <span
                        className={`text-[9px] px-1 rounded ${
                          asset.missing
                            ? 'bg-amber-900/60 text-amber-300'
                            : asset.useProxyForPreview && asset.proxyUrl
                              ? 'bg-indigo-900/60 text-indigo-300'
                              : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {asset.missing
                          ? 'MISSING'
                          : asset.useProxyForPreview && asset.proxyUrl
                            ? 'PROXY'
                            : asset.storageMode === 'copied'
                              ? 'COPY'
                              : asset.storageMode === 'moved'
                                ? 'MOVED'
                                : 'DISK'}
                      </span>
                    </span>
                  </div>

                  {asset.type === 'video' && !asset.missing && (
                    <button
                      type="button"
                      disabled={proxyBusyId === asset.id}
                      onClick={async () => {
                        if (asset.proxyUrl) {
                          await toggleProxyPreviewForAsset(asset.id, !asset.useProxyForPreview);
                        } else {
                          setProxyBusyId(asset.id);
                          try {
                            await generateProxyForAsset(asset.id);
                          } finally {
                            setProxyBusyId(null);
                          }
                        }
                      }}
                      className="w-full h-5 rounded text-[9px] font-mono bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer truncate px-1.5"
                      title="Generate or toggle lightweight 720p editing proxy (exports always use full original)"
                    >
                      {proxyBusyId === asset.id
                        ? 'Building Proxy...'
                        : asset.proxyUrl
                          ? asset.useProxyForPreview
                            ? 'Using Proxy (Switch Original)'
                            : 'Use Proxy Preview'
                          : 'Create 720p Edit Proxy'}
                    </button>
                  )}

                  {asset.type === 'video' || asset.type === 'image' ? (
                    <div className="grid grid-cols-3 gap-1 mt-0.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => addClipToTrack('track-v1', asset)}
                        className="h-6 text-[10px] px-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 truncate"
                        title="Insert to Main Video (V1)"
                      >
                        + V1
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => addClipToTrack('track-v2', asset)}
                        className="h-6 text-[10px] px-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 truncate font-medium"
                        title="Insert to Overlay Video (V2)"
                      >
                        + Overlay
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => autoAddMediaToTimeline(asset)}
                        className="h-6 text-[10px] px-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 truncate"
                        title="Auto Append to Timeline"
                      >
                        + Auto
                      </Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1 mt-0.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => addClipToTrack('track-a1', asset)}
                        className="h-6 text-[10px] px-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 truncate font-medium"
                        title="Insert to Audio (A1)"
                      >
                        + Audio (A1)
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => autoAddMediaToTimeline(asset)}
                        className="h-6 text-[10px] px-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 truncate"
                        title="Auto Append to Timeline"
                      >
                        + Auto
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Text Presets & Motion Graphics Library Tab (Searchable + 24fps MIT + Drag to Canvas) */}
        {activeSidebarTab === 'text' && (
          <div className="space-y-3 min-w-0">
            <MotionTextLibraryPanel
              selectedTextClipId={selectedClip?.type === 'text' ? selectedClip.id : null}
              onAddTemplate={(tpl) => addRichTextClip(tpl)}
              onApplyFontPair={(family, weight, italic) => {
                if (selectedClip?.type === 'text') {
                  updateClip(selectedClip.id, {
                    fontFamily: `${family}, Inter, sans-serif`,
                    fontWeight: weight,
                    fontItalic: Boolean(italic),
                  });
                } else {
                  const firstMatch = TEXT_STYLE_TEMPLATES[0];
                  if (firstMatch) {
                    addRichTextClip({
                      ...firstMatch,
                      fontFamily: `${family}, Inter, sans-serif`,
                      fontWeight: weight,
                      fontItalic: Boolean(italic),
                    });
                  }
                }
              }}
              onDragStartTemplate={(e, templateId) =>
                handleDragStartPayload(e, { kind: 'text-template', templateId })
              }
            />

            <button
              type="button"
              onClick={() => addTextClip('CUSTOM CAPTION')}
              className="w-full py-1.5 rounded-md border border-dashed border-zinc-800 text-[11px] text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 cursor-pointer"
            >
              + Plain Caption Clip
            </button>
          </div>
        )}

        {/* Stickers Tab (Click or Drag & Drop onto Monitor / Timeline) */}
        {activeSidebarTab === 'stickers' && (
          <div className="space-y-3 min-w-0">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                Stickers &amp; Callouts
              </span>
              <Badge variant="outline" className="text-[10px] font-mono border-zinc-800 text-zinc-400">
                Drag to Canvas
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {STICKER_PACKS.map((sticker) => (
                <div
                  key={sticker.id}
                  draggable
                  onDragStart={(e) => handleDragStartPayload(e, { kind: 'sticker', stickerId: sticker.id })}
                  onClick={() => addStickerClip(sticker)}
                  className="group p-2 rounded-md border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800/70 transition-all cursor-grab active:cursor-grabbing flex flex-col items-center gap-1.5"
                >
                  <div className="h-12 w-full flex items-center justify-center rounded bg-zinc-950/80 p-1.5">
                    <img
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(sticker.svg)}`}
                      alt={sticker.label}
                      className="max-h-full max-w-full object-contain pointer-events-none"
                    />
                  </div>
                  <span className="text-[10px] text-zinc-300 truncate w-full text-center">
                    {sticker.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Audio & Music Tab */}
        {activeSidebarTab === 'audio' && (
          <div className="space-y-3 min-w-0">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                Sound FX & Music
              </span>
              <Badge variant="outline" className="text-[10px] font-mono border-zinc-800 text-zinc-400">
                Stems
              </Badge>
            </div>

            <div className="space-y-2">
              <div className="p-2.5 rounded-md border border-zinc-800 bg-zinc-900/60 flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-zinc-200">Deep Impact Boom</div>
                  <div className="text-[10px] text-zinc-400 font-mono">SFX · 2.4s · 48kHz</div>
                </div>
                <Button 
                  size="sm" 
                  variant="secondary" 
                  onClick={() => addClipToTrack('track-a2', {
                    id: 'sfx-boom',
                    name: 'Deep Impact Boom',
                    type: 'audio',
                    url: 'https://cdn.freesound.org/previews/415/415209_5121236-lq.mp3',
                    duration: 2.4
                  })}
                  className="h-6 text-[10px] px-2 bg-zinc-800 hover:bg-zinc-700"
                >
                  Insert A2
                </Button>
              </div>

              <div className="p-2.5 rounded-md border border-zinc-800 bg-zinc-900/60 flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-zinc-200">Cinematic Ambient Pad</div>
                  <div className="text-[10px] text-zinc-400 font-mono">BGM · 24.0s · Stereo</div>
                </div>
                <Button 
                  size="sm" 
                  variant="secondary" 
                  onClick={() => addClipToTrack('track-a1', {
                    id: 'bgm-pad',
                    name: 'Cinematic Ambient Pad',
                    type: 'audio',
                    url: 'https://cdn.freesound.org/previews/530/530663_11565152-lq.mp3',
                    duration: 24.0
                  })}
                  className="h-6 text-[10px] px-2 bg-zinc-800 hover:bg-zinc-700"
                >
                  Insert A1
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Effects & Color Filters Tab */}
        {activeSidebarTab === 'effects' && (
          <div className="space-y-4 min-w-0">
            <div className="space-y-2">
              <div className="flex items-center justify-between pb-0.5">
                <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                  Color Filter Presets
                </span>
                <Badge variant="outline" className="text-[10px] font-mono border-zinc-800 text-zinc-400">
                  WebGL2
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {FILTER_PRESETS.map((preset) => {
                  const targetId = resolveTargetVisualClipId();
                  const isActive = Boolean(
                    selectedClip &&
                      ((selectedClip.lutId || 'none') === preset.id)
                  );
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      draggable
                      onDragStart={(e) => handleDragStartPayload(e, { kind: 'filter-preset', lutId: preset.id })}
                      onClick={() => {
                        if (targetId) applyClipFilterPreset(targetId, preset.id);
                      }}
                      className={`p-2 rounded-md border text-left transition-all cursor-pointer ${
                        isActive
                          ? 'border-blue-500 bg-blue-950/40'
                          : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800/60'
                      }`}
                    >
                      <div
                        className="h-4 w-full rounded-sm mb-1.5"
                        style={{ background: preset.swatch }}
                      />
                      <div className="text-[11px] font-medium text-zinc-200 truncate">{preset.label}</div>
                      <div className="text-[9px] text-zinc-500 font-mono">{preset.category}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between pb-0.5">
                <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                  Shader FX Bundles
                </span>
                <span className="text-[10px] font-mono text-zinc-500">Click or Drop</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {EFFECT_BUNDLES.map((fx) => {
                  const targetId = resolveTargetVisualClipId();
                  const isActive = Boolean(selectedClip?.layerEffects?.includes(fx.id));
                  return (
                    <button
                      key={fx.id}
                      type="button"
                      draggable
                      onDragStart={(e) => handleDragStartPayload(e, { kind: 'layer-effect', effectId: fx.id })}
                      onClick={() => {
                        if (targetId) toggleClipLayerEffect(targetId, fx.id);
                      }}
                      className={`p-2 rounded-md border text-left transition-all cursor-pointer ${
                        isActive
                          ? 'border-teal-500 bg-teal-950/40 text-teal-200'
                          : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800/60 text-zinc-200'
                      }`}
                      title={fx.description}
                    >
                      <div className="text-[11px] font-semibold truncate">{fx.label}</div>
                      <div className="text-[9px] text-zinc-400 font-mono">{fx.category}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* AI Skills Tab */}
        {activeSidebarTab === 'skills' && (
          <div className="space-y-3 min-w-0">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                AI Automation Copilot
              </span>
              <Badge variant="outline" className="text-[10px] font-mono border-zinc-800 text-zinc-400">
                Local Engine
              </Badge>
            </div>

            <div className="space-y-2">
              {AVAILABLE_SKILLS.map((skill) => (
                <div
                  key={skill.id}
                  className="p-3 rounded-md border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800/60 transition-all flex flex-col gap-2 min-w-0"
                >
                  <div className="flex items-start justify-between">
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-semibold text-zinc-200 truncate">{skill.name}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug line-clamp-2">{skill.description}</div>
                    </div>
                    <Badge variant="secondary" className="text-[9px] font-mono uppercase bg-zinc-800 text-zinc-300 border-zinc-700 shrink-0">
                      {skill.category}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-zinc-800/80">
                    <span className="text-[10px] font-mono text-zinc-500 truncate mr-2">
                      Tags: {skill.tags.join(' · ')}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleRunSkill(skill.id)}
                      className="h-6 text-[10px] gap-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 shrink-0"
                    >
                      {appliedSkill === skill.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-400">Applied</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-3 h-3 text-indigo-400" />
                          <span>Run Skill</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
