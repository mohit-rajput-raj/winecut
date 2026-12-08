'use client';

import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  MediaAsset,
  PixabayKeyStatus,
  StockMediaCategory,
  StockMediaItem,
  StockSearchResponse,
} from '../editor/types';
import {
  deletePixabayKey,
  downloadStockMediaToProject,
  getPixabayKeyStatus,
  isTauriRuntime,
  saveEncryptedPixabayKey,
  searchPixabayStock,
} from '../workspace/storage';
import { STOCK_CACHE_TTL_MS, useStockMediaStore } from './store';

export const stockQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: STOCK_CACHE_TTL_MS, // 24h caching per Pixabay API terms
      gcTime: STOCK_CACHE_TTL_MS,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});

export function usePixabayKeyStatusQuery(enabled: boolean) {
  return useQuery<PixabayKeyStatus>({
    queryKey: ['pixabay-key-status'],
    queryFn: () => getPixabayKeyStatus(),
    enabled: enabled && isTauriRuntime(),
    staleTime: Infinity,
  });
}

export function useSavePixabayKeyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (apiKey: string) => saveEncryptedPixabayKey(apiKey),
    onSuccess: (status) => {
      qc.setQueryData(['pixabay-key-status'], status);
      void qc.invalidateQueries({ queryKey: ['stock-search'] });
    },
  });
}

export function useDeletePixabayKeyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => deletePixabayKey(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['pixabay-key-status'] });
      qc.removeQueries({ queryKey: ['stock-search'] });
    },
  });
}

export function useStockSearchQuery(params: {
  enabled: boolean;
  category: StockMediaCategory;
  query: string;
  page: number;
  perPage?: number;
  keyConfigured: boolean;
}) {
  const { enabled, category, query, page, perPage = 5, keyConfigured } = params;
  const getCachedResponse = useStockMediaStore((s) => s.getCachedResponse);
  const upsertCachedResponse = useStockMediaStore((s) => s.upsertCachedResponse);

  const isLocalStemCategory = category === 'music' || category === 'sfx';
  const canRun = enabled && isTauriRuntime() && (isLocalStemCategory || keyConfigured);

  return useQuery<StockSearchResponse>({
    queryKey: ['stock-search', category, query.trim().toLowerCase(), page, perPage],
    queryFn: async () => {
      const cached = getCachedResponse(category, query, page);
      if (cached) {
        return cached;
      }
      const res = await searchPixabayStock({
        category,
        query,
        page,
        perPage,
      });
      upsertCachedResponse(res);
      return res;
    },
    initialData: () => getCachedResponse(category, query, page),
    initialDataUpdatedAt: () => getCachedResponse(category, query, page)?.fetchedAtMs,
    enabled: canRun,
  });
}

export async function downloadAndPrepareStockAsset(
  item: StockMediaItem
): Promise<MediaAsset> {
  const res = await downloadStockMediaToProject({
    itemId: item.id,
    title: item.title,
    downloadUrl: item.downloadUrl,
    mediaType: item.mediaType,
    fileExt: item.fileExt,
  });

  const asset: MediaAsset = {
    id: res.assetId,
    name: res.name,
    type: item.mediaType,
    url: res.streamUrl,
    thumbnailUrl: res.thumbnailStreamUrl || undefined,
    duration: res.duration || item.duration || (item.mediaType === 'image' ? 5 : 10),
    width: res.width || item.width || undefined,
    height: res.height || item.height || undefined,
    fps: res.fps || undefined,
    hasAudio: res.hasAudio,
    audioChannels: res.audioChannels,
    audioSampleRate: res.audioSampleRate,
    pixFmt: res.pixFmt || undefined,
    fileSizeBytes: res.fileSizeBytes,
    lastModifiedMs: res.lastModifiedMs,
    originalPath: res.originalPath,
    managedPath: res.managedPath || res.originalPath,
    storageMode: 'copied',
    cachedFilePath: res.activePath,
    thumbnailPath: res.thumbnailPath || undefined,
    waveformPath: res.waveformPath || undefined,
    waveformPeaks: res.waveformPeaks || undefined,
    missing: false,
  };

  useStockMediaStore.getState().markDownloaded(item.id, res.activePath, asset);
  return asset;
}
