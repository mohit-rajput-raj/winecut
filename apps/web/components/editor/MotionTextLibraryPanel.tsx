'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  FONT_PAIR_PRESETS,
  ensureGoogleFontLoaded,
} from '../../lib/editor/engine/font-manager';
import {
  MOTION_TEMPLATE_LIBRARY,
  TemplateCategory,
  TextStyleTemplate,
  searchMotionTemplates,
} from '../../lib/editor/engine/templates';
import { gradientToCss } from '../../lib/editor/engine/interpolation';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  GripVertical,
  Plus,
  Search,
  Sparkles,
  Star,
  Clock,
  Type,
} from 'lucide-react';

const CATEGORIES: Array<TemplateCategory | 'All' | 'Favorites' | 'Recent'> = [
  'All',
  'Titles',
  'Captions',
  '24fps Kinetic',
  'Hooks',
  'Lower Thirds',
  'Neon & Glow',
  'Gradients',
  'Badges & Callouts',
  'Favorites',
  'Recent',
];

const FAVORITES_KEY = 'winecut_template_favorites_v1';
const RECENT_KEY = 'winecut_template_recent_v1';

interface MotionTextLibraryPanelProps {
  selectedTextClipId?: string | null;
  onAddTemplate: (tpl: TextStyleTemplate) => void;
  onApplyFontPair?: (family: string, weight: string, italic?: boolean) => void;
  onDragStartTemplate: (e: React.DragEvent, templateId: string) => void;
}

export function MotionTextLibraryPanel({
  selectedTextClipId,
  onAddTemplate,
  onApplyFontPair,
  onDragStartTemplate,
}: MotionTextLibraryPanelProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<TemplateCategory | 'All' | 'Favorites' | 'Recent'>('All');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const favRaw = localStorage.getItem(FAVORITES_KEY);
        if (favRaw) setFavorites(JSON.parse(favRaw) as string[]);
        const recRaw = localStorage.getItem(RECENT_KEY);
        if (recRaw) setRecentIds(JSON.parse(recRaw) as string[]);
      } catch {
        // ignore storage errors
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const toggleFavorite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleUseTemplate = (tpl: TextStyleTemplate) => {
    setRecentIds((prev) => {
      const next = [tpl.id, ...prev.filter((x) => x !== tpl.id)].slice(0, 12);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    onAddTemplate(tpl);
  };

  const filteredTemplates = useMemo(() => {
    if (category === 'Favorites') {
      const base = searchMotionTemplates({ query, category: 'All' });
      return base.filter((t) => favorites.includes(t.id));
    }
    if (category === 'Recent') {
      const base = searchMotionTemplates({ query, category: 'All' });
      const map = new Map(base.map((t) => [t.id, t]));
      return recentIds.map((id) => map.get(id)).filter(Boolean) as TextStyleTemplate[];
    }
    return searchMotionTemplates({ query, category });
  }, [query, category, favorites, recentIds]);

  // Preload Google Fonts for visible templates cleanly
  useEffect(() => {
    filteredTemplates.slice(0, 10).forEach((tpl) => {
      void ensureGoogleFontLoaded(tpl.fontFamily, tpl.fontWeight, Boolean(tpl.fontItalic));
    });
  }, [filteredTemplates]);

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          <span>Titles &amp; Motion</span>
        </span>
        <Badge variant="outline" className="text-[10px] font-mono border-zinc-800 text-zinc-400">
          {MOTION_TEMPLATE_LIBRARY.length} Presets
        </Badge>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search titles, kinetic, neon, 24fps..."
          className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-cyan-500/70 rounded-md pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
        />
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 custom-scrollbar">
        {CATEGORIES.map((cat) => {
          const isActive = category === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`shrink-0 px-2 py-1 rounded text-[10px] font-medium border transition-colors cursor-pointer flex items-center gap-1 ${
                isActive
                  ? 'bg-cyan-950/60 border-cyan-500/70 text-cyan-200'
                  : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {cat === 'Favorites' && <Star className="w-2.5 h-2.5 text-amber-400" />}
              {cat === 'Recent' && <Clock className="w-2.5 h-2.5 text-sky-400" />}
              <span>{cat}</span>
            </button>
          );
        })}
      </div>

      {/* Font Pairing Quick Strip (applies directly to selected text clip or inserts a paired title) */}
      <div className="rounded-md border border-zinc-800/80 bg-zinc-900/40 p-2 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-zinc-400">
          <span className="flex items-center gap-1 font-semibold uppercase tracking-wider text-zinc-300">
            <Type className="w-3 h-3 text-amber-400" />
            <span>24fps Google Font Pairs</span>
          </span>
          <span>{selectedTextClipId ? 'Click to apply' : 'Select text to apply'}</span>
        </div>
        <div className="flex gap-1 overflow-x-auto pb-0.5 custom-scrollbar">
          {FONT_PAIR_PRESETS.map((pair) => (
            <button
              key={pair.id}
              type="button"
              onClick={() => {
                void ensureGoogleFontLoaded(pair.display.family, pair.display.weight, pair.display.italic);
                onApplyFontPair?.(pair.display.family, String(pair.display.weight), pair.display.italic);
              }}
              className="shrink-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-800 hover:border-amber-500/60 text-[10px] text-zinc-200 cursor-pointer transition-colors"
              title={`${pair.label} · ${pair.mood} (${pair.attribution})`}
            >
              {pair.display.family}
            </button>
          ))}
        </div>
      </div>

      {/* Template Cards */}
      <div className="space-y-2">
        {filteredTemplates.length === 0 ? (
          <div className="p-4 text-center rounded-md border border-dashed border-zinc-800 text-[11px] text-zinc-500">
            No matching templates found. Try another keyword or category.
          </div>
        ) : (
          filteredTemplates.map((tpl) => {
            const isFav = favorites.includes(tpl.id);
            const isHovered = hoveredId === tpl.id;
            const cssGrad = gradientToCss(tpl.textGradient, tpl.gradientColors);
            const animBadge = [
              tpl.inAnim && tpl.inAnim !== 'none' ? tpl.inAnim : null,
              tpl.inSplit && tpl.inSplit !== 'none' ? tpl.inSplit : null,
              tpl.middleAnim && tpl.middleAnim !== 'none' ? tpl.middleAnim : null,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <div
                key={tpl.id}
                draggable
                onDragStart={(e) => onDragStartTemplate(e, tpl.id)}
                onMouseEnter={() => setHoveredId(tpl.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => handleUseTemplate(tpl)}
                className="group p-2.5 rounded-md border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800/75 hover:border-zinc-700 transition-all cursor-grab active:cursor-grabbing flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GripVertical className="w-3 h-3 text-zinc-600 shrink-0" />
                    <span className="text-[11px] font-medium text-zinc-200 truncate">{tpl.label}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => toggleFavorite(e, tpl.id)}
                      className={`p-1 rounded cursor-pointer ${
                        isFav ? 'text-amber-400' : 'text-zinc-600 hover:text-zinc-300'
                      }`}
                      title={isFav ? 'Remove Favorite' : 'Bookmark Template'}
                    >
                      <Star className={`w-3 h-3 ${isFav ? 'fill-amber-400' : ''}`} />
                    </button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 text-zinc-400 group-hover:text-cyan-300 shrink-0"
                      title="Insert editable title to timeline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Live Styled Preview */}
                <div className="px-2 py-2 rounded bg-zinc-950/90 border border-zinc-800/70 flex items-center justify-center overflow-hidden min-h-[40px]">
                  <span
                    className={`inline-block px-2 py-0.5 text-xs truncate max-w-full transition-transform duration-300 ${
                      isHovered ? 'scale-105' : 'scale-100'
                    }`}
                    style={{
                      color: cssGrad ? 'transparent' : tpl.textColor,
                      backgroundImage: cssGrad,
                      WebkitBackgroundClip: cssGrad ? 'text' : undefined,
                      backgroundColor: !cssGrad ? tpl.textBgColor : undefined,
                      borderRadius: tpl.bgRadius ? `${Math.min(12, tpl.bgRadius)}px` : undefined,
                      fontFamily: tpl.fontFamily,
                      fontWeight: tpl.fontWeight,
                      fontStyle: tpl.fontItalic ? 'italic' : 'normal',
                      letterSpacing: tpl.letterSpacing ? `${Math.min(3, tpl.letterSpacing)}px` : undefined,
                      WebkitTextStroke: tpl.strokeWidth ? `1px ${tpl.strokeColor || '#000'}` : undefined,
                      textShadow: tpl.glowBlur
                        ? `0 0 10px ${tpl.glowColor || tpl.textColor}`
                        : tpl.shadowBlur
                          ? `0 2px 6px ${tpl.shadowColor || 'rgba(0,0,0,0.85)'}`
                          : undefined,
                    }}
                  >
                    {tpl.previewText}
                  </span>
                </div>

                {/* Metadata & Attribution */}
                <div className="flex items-center justify-between gap-2 text-[9px] text-zinc-500">
                  <span className="truncate">{animBadge || tpl.category}</span>
                  <span className="shrink-0 font-mono text-zinc-500">
                    {tpl.attribution?.includes('24fps') ? '24fps MIT' : 'Studio MIT'}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
