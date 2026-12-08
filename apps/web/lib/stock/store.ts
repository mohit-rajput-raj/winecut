'use client';

import { create } from 'zustand';
import type { MediaAsset, StockMediaCategory, StockSearchResponse } from '../editor/types';
import {
  isTauriRuntime,
  normalizeJoin,
  readManagedTextFile,
  writeManagedTextFile,
} from '../workspace/storage';

export const STOCK_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface DownloadedStockEntry {
  itemId: string;
  diskPath: string;
  downloadedAtMs: number;
  asset: MediaAsset;
}

interface StockStorePersistedPayload {
  version: number;
  cachedResponses: Record<string, StockSearchResponse>;
  downloadedAssets: Record<string, DownloadedStockEntry>;
}

interface StockMediaState {
  activeCategory: StockMediaCategory;
  queriesByCategory: Record<StockMediaCategory, string>;
  submittedQueriesByCategory: Record<StockMediaCategory, string>;
  pageByCategory: Record<StockMediaCategory, number>;
  cachedResponses: Record<string, StockSearchResponse>;
  downloadedAssets: Record<string, DownloadedStockEntry>;
  cacheFilePath: string | null;
  hydrated: boolean;

  setActiveCategory: (category: StockMediaCategory) => void;
  setSearchQuery: (query: string, category?: StockMediaCategory) => void;
  commitSearch: (query?: string, category?: StockMediaCategory) => void;
  setPageForCategory: (category: StockMediaCategory, page: number) => void;
  getCachedResponse: (
    category: StockMediaCategory,
    query: string,
    page: number
  ) => StockSearchResponse | undefined;
  upsertCachedResponse: (response: StockSearchResponse) => void;
  markDownloaded: (itemId: string, diskPath: string, asset: MediaAsset) => void;
  hydrateFromCacheDir: (cacheDir: string) => Promise<void>;
  clearSearchCache: () => void;
}

export function buildStockCacheKey(
  category: StockMediaCategory,
  query: string,
  page: number
): string {
  return `${category}::${query.trim().toLowerCase()}::${page}`;
}

function persistStateToDisk(
  cacheFilePath: string | null,
  cachedResponses: Record<string, StockSearchResponse>,
  downloadedAssets: Record<string, DownloadedStockEntry>
): void {
  if (!cacheFilePath || !isTauriRuntime()) return;
  // Strip transient loopback session tokens from persisted disk JSON
  const cleanDownloads: Record<string, DownloadedStockEntry> = {};
  for (const [k, entry] of Object.entries(downloadedAssets)) {
    cleanDownloads[k] = {
      ...entry,
      asset: {
        ...entry.asset,
        url: '',
        thumbnailUrl: undefined,
        waveformPeaks: undefined,
      },
    };
  }
  const payload: StockStorePersistedPayload = {
    version: 1,
    cachedResponses,
    downloadedAssets: cleanDownloads,
  };
  void writeManagedTextFile(cacheFilePath, JSON.stringify(payload, null, 2)).catch(() => {});
}

export const useStockMediaStore = create<StockMediaState>((set, get) => ({
  activeCategory: 'images',
  queriesByCategory: {
    images: '',
    videos: '',
    gifs: '',
    music: '',
    sfx: '',
  },
  submittedQueriesByCategory: {
    images: '',
    videos: '',
    gifs: '',
    music: '',
    sfx: '',
  },
  pageByCategory: {
    images: 1,
    videos: 1,
    gifs: 1,
    music: 1,
    sfx: 1,
  },
  cachedResponses: {},
  downloadedAssets: {},
  cacheFilePath: null,
  hydrated: false,

  setActiveCategory: (activeCategory) => set({ activeCategory }),

  setSearchQuery: (query, category) =>
    set((state) => {
      const targetCat = category ?? state.activeCategory;
      return {
        queriesByCategory: {
          ...state.queriesByCategory,
          [targetCat]: query,
        },
      };
    }),

  commitSearch: (overrideQuery, category) =>
    set((state) => {
      const targetCat = category ?? state.activeCategory;
      const nextQ = (overrideQuery ?? state.queriesByCategory[targetCat] ?? '').trim();
      return {
        queriesByCategory: {
          ...state.queriesByCategory,
          [targetCat]: nextQ,
        },
        submittedQueriesByCategory: {
          ...state.submittedQueriesByCategory,
          [targetCat]: nextQ,
        },
        pageByCategory: {
          ...state.pageByCategory,
          [targetCat]: 1,
        },
      };
    }),

  setPageForCategory: (category, page) =>
    set((state) => ({
      pageByCategory: {
        ...state.pageByCategory,
        [category]: Math.max(1, page),
      },
    })),

  getCachedResponse: (category, query, page) => {
    const key = buildStockCacheKey(category, query, page);
    const entry = get().cachedResponses[key];
    if (!entry) return undefined;
    if (Date.now() - entry.fetchedAtMs > STOCK_CACHE_TTL_MS) {
      return undefined;
    }
    return entry;
  },

  upsertCachedResponse: (response) =>
    set((state) => {
      const key = buildStockCacheKey(
        response.category as StockMediaCategory,
        response.query,
        response.page
      );
      const nextCached = { ...state.cachedResponses, [key]: response };
      // Prune entries older than 24 hours to bound disk size cleanly
      const now = Date.now();
      for (const [k, v] of Object.entries(nextCached)) {
        if (now - v.fetchedAtMs > STOCK_CACHE_TTL_MS) {
          delete nextCached[k];
        }
      }
      persistStateToDisk(state.cacheFilePath, nextCached, state.downloadedAssets);
      return { cachedResponses: nextCached };
    }),

  markDownloaded: (itemId, diskPath, asset) =>
    set((state) => {
      const nextDownloads: Record<string, DownloadedStockEntry> = {
        ...state.downloadedAssets,
        [itemId]: {
          itemId,
          diskPath,
          downloadedAtMs: Date.now(),
          asset,
        },
      };
      persistStateToDisk(state.cacheFilePath, state.cachedResponses, nextDownloads);
      return { downloadedAssets: nextDownloads };
    }),

  hydrateFromCacheDir: async (cacheDir) => {
    if (!cacheDir || !isTauriRuntime()) return;
    const filePath = normalizeJoin(cacheDir, 'stock_zustand_cache.json');
    if (get().cacheFilePath === filePath && get().hydrated) return;

    set({ cacheFilePath: filePath });
    try {
      const raw = await readManagedTextFile(filePath);
      const parsed = JSON.parse(raw) as Partial<StockStorePersistedPayload>;
      const now = Date.now();
      const validCached: Record<string, StockSearchResponse> = {};
      if (parsed.cachedResponses) {
        for (const [k, v] of Object.entries(parsed.cachedResponses)) {
          if (v && typeof v.fetchedAtMs === 'number' && now - v.fetchedAtMs <= STOCK_CACHE_TTL_MS) {
            validCached[k] = v;
          }
        }
      }
      set({
        cachedResponses: validCached,
        downloadedAssets: parsed.downloadedAssets || {},
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  clearSearchCache: () =>
    set((state) => {
      persistStateToDisk(state.cacheFilePath, {}, state.downloadedAssets);
      return { cachedResponses: {} };
    }),
}));
