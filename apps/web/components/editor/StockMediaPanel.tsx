'use client';
/* eslint-disable @next/next/no-img-element */

import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useEditor } from '../../lib/editor/EditorContext';
import { useWorkspace } from '../../lib/workspace/WorkspaceContext';
import type { MediaAsset, StockMediaCategory, StockMediaItem } from '../../lib/editor/types';
import {
  downloadAndPrepareStockAsset,
  useDeletePixabayKeyMutation,
  usePixabayKeyStatusQuery,
  useSavePixabayKeyMutation,
  useStockSearchQuery,
} from '../../lib/stock/queries';
import { useStockMediaStore } from '../../lib/stock/store';
import { verifyAndRegisterProjectAssets } from '../../lib/workspace/storage';

const CATEGORY_TABS: Array<{
  id: StockMediaCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'images', label: 'Images', icon: ImageIcon },
  { id: 'videos', label: 'Videos', icon: Film },
  { id: 'gifs', label: 'GIF / Loops', icon: Sparkles },
  { id: 'music', label: 'Music', icon: Music },
  { id: 'sfx', label: 'SFX', icon: Volume2 },
];

interface StockMediaPanelProps {
  isActive: boolean;
}

export function StockMediaPanel({ isActive }: StockMediaPanelProps) {
  const { importMediaAsset, addClipToTrack, autoAddMediaToTimeline } = useEditor();
  const { settings, navigateToSettings, refreshCacheStats } = useWorkspace();

  const activeCategory = useStockMediaStore((s) => s.activeCategory);
  const queriesByCategory = useStockMediaStore((s) => s.queriesByCategory);
  const submittedQueriesByCategory = useStockMediaStore((s) => s.submittedQueriesByCategory);
  const pageByCategory = useStockMediaStore((s) => s.pageByCategory);
  const downloadedAssets = useStockMediaStore((s) => s.downloadedAssets);
  const setActiveCategory = useStockMediaStore((s) => s.setActiveCategory);
  const setSearchQuery = useStockMediaStore((s) => s.setSearchQuery);
  const commitSearch = useStockMediaStore((s) => s.commitSearch);
  const setPageForCategory = useStockMediaStore((s) => s.setPageForCategory);
  const clearSearchCache = useStockMediaStore((s) => s.clearSearchCache);

  const currentInputQuery = queriesByCategory[activeCategory] || '';
  const currentSubmittedQuery = submittedQueriesByCategory[activeCategory] || '';

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKeyEditor, setShowKeyEditor] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const keyStatusQuery = usePixabayKeyStatusQuery(isActive);
  const saveKeyMutation = useSavePixabayKeyMutation();
  const deleteKeyMutation = useDeletePixabayKeyMutation();

  const currentPage = pageByCategory[activeCategory] || 1;
  const keyConfigured = Boolean(keyStatusQuery.data?.configured);

  const searchQueryResult = useStockSearchQuery({
    enabled: isActive,
    category: activeCategory,
    query: currentSubmittedQuery,
    page: currentPage,
    perPage: 5,
    keyConfigured,
  });

  const activeCategoryMeta = CATEGORY_TABS.find((c) => c.id === activeCategory);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    commitSearch(currentInputQuery, activeCategory);
  };

  const handleSaveApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) return;
    setActionError(null);
    try {
      await saveKeyMutation.mutateAsync(apiKeyInput.trim());
      setApiKeyInput('');
      setShowKeyEditor(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleAudioPreview = (item: StockMediaItem) => {
    if (playingAudioId === item.id && audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      setPlayingAudioId(null);
      return;
    }
    if (!audioPreviewRef.current) {
      audioPreviewRef.current = new Audio();
      audioPreviewRef.current.onended = () => setPlayingAudioId(null);
    }
    audioPreviewRef.current.src = item.previewUrl;
    audioPreviewRef.current
      .play()
      .then(() => setPlayingAudioId(item.id))
      .catch(() => setPlayingAudioId(null));
  };

  const ensureDownloadedAsset = async (item: StockMediaItem): Promise<MediaAsset | null> => {
    setBusyItemId(item.id);
    setActionError(null);
    try {
      const existing = downloadedAssets[item.id];
      if (existing?.asset) {
        const verified = await verifyAndRegisterProjectAssets([existing.asset]);
        const v = verified[0];
        if (v && !v.missing && v.streamUrl) {
          const fresh: MediaAsset = {
            ...existing.asset,
            url: v.streamUrl,
            thumbnailUrl: v.thumbnailStreamUrl || existing.asset.thumbnailUrl,
            waveformPeaks: v.waveformPeaks || existing.asset.waveformPeaks,
            missing: false,
          };
          importMediaAsset(fresh);
          return fresh;
        }
      }

      const freshAsset = await downloadAndPrepareStockAsset(item);
      importMediaAsset(freshAsset);
      await refreshCacheStats();
      return freshAsset;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusyItemId(null);
    }
  };

  const handleUseInTimeline = async (
    item: StockMediaItem,
    targetTrack?: 'track-v1' | 'track-v2' | 'track-a1' | 'track-a2'
  ) => {
    const asset = await ensureDownloadedAsset(item);
    if (!asset) return;
    if (targetTrack) {
      addClipToTrack(targetTrack, asset);
    } else {
      autoAddMediaToTimeline(asset);
    }
  };

  const showKeyPrompt =
    activeCategory !== 'music' &&
    activeCategory !== 'sfx' &&
    (!keyConfigured || showKeyEditor);

  const items = searchQueryResult.data?.items || [];

  return (
    <div className="space-y-3 min-w-0">
      {/* Category Switcher (Each Category Maintains Its Own Independent Search Input) */}
      <div className="grid grid-cols-5 gap-1">
        {CATEGORY_TABS.map((cat) => {
          const Icon = cat.icon;
          const active = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`py-1.5 px-1 rounded-md border flex flex-col items-center gap-0.5 text-[9px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-zinc-800 border-zinc-600 text-zinc-100'
                  : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span className="truncate w-full text-center">{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Category-Specific Query Input */}
      <form onSubmit={handleSubmitSearch} className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={currentInputQuery}
            onChange={(e) => setSearchQuery(e.target.value, activeCategory)}
            placeholder={`Search ${activeCategoryMeta?.label || activeCategory}...`}
            className="w-full rounded-md bg-zinc-900 border border-zinc-800 pl-7 pr-2 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-hidden"
          />
        </div>
        <button
          type="submit"
          className="h-[30px] px-2.5 rounded-md bg-zinc-100 hover:bg-white text-[11px] font-semibold text-zinc-950 cursor-pointer shrink-0"
        >
          Go
        </button>
      </form>

      {/* Encrypted Pixabay Key Status / Editor */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <KeyRound className="w-3 h-3 text-zinc-400 shrink-0" />
            <span className="text-zinc-300 font-medium truncate">
              {keyConfigured
                ? `Pixabay Key (${keyStatusQuery.data?.maskedKey})`
                : 'Pixabay API Key Needed'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {keyConfigured && (
              <button
                type="button"
                onClick={() => setShowKeyEditor((v) => !v)}
                className="text-zinc-300 hover:text-white hover:underline cursor-pointer"
              >
                {showKeyEditor ? 'Hide' : 'Key'}
              </button>
            )}
            {keyConfigured && (
              <button
                type="button"
                onClick={() => void deleteKeyMutation.mutateAsync()}
                title="Delete encrypted key file"
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {showKeyPrompt && (
          <form onSubmit={handleSaveApiKey} className="space-y-1.5">
            <div className="flex gap-1.5">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste Pixabay API key..."
                className="flex-1 min-w-0 rounded bg-zinc-950 border border-zinc-800 px-2 py-1 text-[11px] font-mono text-zinc-100 focus:border-zinc-500 focus:outline-hidden"
              />
              <button
                type="submit"
                disabled={saveKeyMutation.isPending || !apiKeyInput.trim()}
                className="rounded bg-zinc-100 hover:bg-white disabled:opacity-40 px-2.5 py-1 text-[10px] font-semibold text-zinc-950 cursor-pointer shrink-0"
              >
                {saveKeyMutation.isPending ? '...' : 'Encrypt & Save'}
              </button>
            </div>
            <p className="text-[10px] text-zinc-500 leading-snug flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-zinc-400 shrink-0" />
              <span>
                Encrypted locally on disk. Get your free key at pixabay.com/api/docs/.
              </span>
            </p>
          </form>
        )}
      </div>

      {/* Category / Rate / Download Location Banner */}
      {searchQueryResult.data?.note && (
        <div className="rounded-md border border-zinc-800 bg-zinc-900/50 px-2.5 py-1.5 text-[10px] text-zinc-400 leading-snug">
          {searchQueryResult.data.note}
        </div>
      )}

      {actionError && (
        <div className="rounded-md border border-amber-500/40 bg-amber-950/50 px-2.5 py-1.5 text-[10px] text-amber-200">
          {actionError}
        </div>
      )}

      {searchQueryResult.isError && (
        <div className="rounded-md border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-[10px] text-rose-200">
          {searchQueryResult.error instanceof Error
            ? searchQueryResult.error.message
            : 'Failed loading Pixabay stock results'}
        </div>
      )}

      {/* Results Header & Cache Refresh */}
      <div className="flex items-center justify-between text-[10px] text-zinc-400">
        <span className="font-mono">
          {searchQueryResult.isFetching
            ? 'Loading 5 items...'
            : `${items.length} item(s) · Page ${currentPage}`}
        </span>
        <button
          type="button"
          onClick={() => {
            clearSearchCache();
            void searchQueryResult.refetch();
          }}
          className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200 cursor-pointer"
          title="Clear 24h local cache & refresh"
        >
          <RefreshCw
            className={`w-3 h-3 ${searchQueryResult.isFetching ? 'animate-spin' : ''}`}
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* Results Cards (capped cleanly to 5 per page initially) */}
      <div className="space-y-2">
        {items.map((item) => {
          const isBusy = busyItemId === item.id;
          const isDownloaded = Boolean(downloadedAssets[item.id]);
          const isAudio = item.mediaType === 'audio';

          return (
            <div
              key={item.id}
              className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2 space-y-2"
            >
              {isAudio ? (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleAudioPreview(item)}
                    className="h-8 w-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center shrink-0 cursor-pointer"
                    title="Preview audio stem"
                  >
                    {playingAudioId === item.id ? (
                      <Pause className="w-3.5 h-3.5" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-zinc-100 truncate">
                      {item.title}
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500 truncate">
                      {item.category.toUpperCase()} · {item.duration.toFixed(1)}s · {item.author}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="relative h-24 w-full rounded bg-zinc-950 overflow-hidden border border-zinc-800/80">
                    {item.mediaType === 'video' ? (
                      <video
                        src={item.previewUrl}
                        poster={item.thumbnailUrl || undefined}
                        muted
                        loop
                        playsInline
                        preload="none"
                        onMouseEnter={(e) => {
                          e.currentTarget.play().catch(() => {});
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.pause();
                          e.currentTarget.currentTime = 0;
                        }}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <img
                        src={item.thumbnailUrl || item.previewUrl}
                        alt={item.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    )}
                    <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-zinc-200">
                      {item.mediaType === 'video'
                        ? `${item.duration.toFixed(0)}s`
                        : `${item.width}×${item.height}`}
                    </span>
                    {isDownloaded && (
                      <span className="absolute top-1 left-1 inline-flex items-center gap-1 rounded bg-zinc-900/90 border border-zinc-700 px-1.5 py-0.5 text-[9px] font-medium text-zinc-200">
                        <CheckCircle2 className="w-2.5 h-2.5" /> Saved
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-200 truncate">
                      {item.title}
                    </span>
                    <span className="text-[10px] text-zinc-500 shrink-0 truncate max-w-[90px]">
                      {item.author}
                    </span>
                  </div>
                </div>
              )}

              {/* Actions: Save to User Storage Folder & Insert directly into Editor Timeline */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void ensureDownloadedAsset(item)}
                  className="h-6 px-2 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-[10px] font-medium text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  title="Download to configured stock folder & Media Bin"
                >
                  {isBusy ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Download className="w-3 h-3 text-zinc-400" />
                  )}
                  <span>{isDownloaded ? 'Re-add' : 'Save'}</span>
                </button>

                {item.mediaType === 'audio' ? (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUseInTimeline(item, 'track-a1')}
                      className="flex-1 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-medium text-zinc-100 border border-zinc-700 cursor-pointer"
                    >
                      + Audio (A1)
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUseInTimeline(item, 'track-a2')}
                      className="flex-1 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-medium text-zinc-300 border border-zinc-800 cursor-pointer"
                    >
                      + SFX (A2)
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUseInTimeline(item, 'track-v1')}
                      className="flex-1 h-6 rounded bg-zinc-100 hover:bg-white text-[10px] font-semibold text-zinc-950 inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> V1
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUseInTimeline(item, 'track-v2')}
                      className="flex-1 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-medium text-zinc-200 border border-zinc-700 cursor-pointer"
                    >
                      + Overlay
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {!searchQueryResult.isFetching &&
          items.length === 0 &&
          (keyConfigured || activeCategory === 'music' || activeCategory === 'sfx') && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 text-center text-xs text-zinc-500">
              No matching stock items found. Try another keyword.
            </div>
          )}
      </div>

      {/* Pagination (keeps initial load small: 5 items per page) */}
      {(items.length > 0 || currentPage > 1) && (
        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            disabled={currentPage <= 1 || searchQueryResult.isFetching}
            onClick={() => setPageForCategory(activeCategory, currentPage - 1)}
            className="px-2.5 py-1 rounded bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-300 disabled:opacity-40 cursor-pointer"
          >
            Prev 5
          </button>
          <span className="text-[10px] font-mono text-zinc-500">5 / page</span>
          <button
            type="button"
            disabled={items.length < 5 || searchQueryResult.isFetching}
            onClick={() => setPageForCategory(activeCategory, currentPage + 1)}
            className="px-2.5 py-1 rounded bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-300 disabled:opacity-40 cursor-pointer"
          >
            Next 5
          </button>
        </div>
      )}

      {/* Save Location Indicator + Settings Link */}
      <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2 text-[10px] text-zinc-500">
        <span className="font-mono truncate" title={settings.stockMediaPath}>
          Saved to: {settings.stockMediaPath || 'ApplicationData/Media/Stock'}
        </span>
        <button
          type="button"
          onClick={navigateToSettings}
          className="inline-flex items-center gap-1 text-teal-400 hover:underline shrink-0 cursor-pointer"
        >
          <Settings className="w-3 h-3" />
          <span>Change</span>
        </button>
      </div>
    </div>
  );
}
