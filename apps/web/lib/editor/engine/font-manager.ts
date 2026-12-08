export interface CuratedGoogleFont {
  family: string;
  weights: number[];
  italic?: boolean;
  category: 'display' | 'sans' | 'serif' | 'mono' | 'handwriting';
  license: 'OFL-1.1' | 'Apache-2.0';
  sampleText: string;
}

export interface FontPairingPreset {
  id: string;
  label: string;
  mood: 'Editorial' | 'Tech' | 'Playful' | 'Luxury' | 'Documentary' | 'Sports';
  display: { family: string; weight: number; italic?: boolean };
  caption: { family: string; weight: number; italic?: boolean };
  accentColor: string;
  attribution: string;
}

export const CURATED_GOOGLE_FONTS: CuratedGoogleFont[] = [
  { family: 'Inter', weights: [400, 500, 600, 700, 800, 900], category: 'sans', license: 'OFL-1.1', sampleText: 'Clean Studio UI' },
  { family: 'Anton', weights: [400], category: 'display', license: 'OFL-1.1', sampleText: 'BOLD IMPACT' },
  { family: 'Poppins', weights: [500, 600, 700, 800, 900], italic: true, category: 'sans', license: 'OFL-1.1', sampleText: 'Modern Creator' },
  { family: 'Montserrat', weights: [500, 600, 700, 800, 900], italic: true, category: 'sans', license: 'OFL-1.1', sampleText: 'KINETIC TITLE' },
  { family: 'Bebas Neue', weights: [400], category: 'display', license: 'OFL-1.1', sampleText: 'CHAPTER ONE' },
  { family: 'Instrument Serif', weights: [400], italic: true, category: 'serif', license: 'OFL-1.1', sampleText: 'Editorial Accent' },
  { family: 'Playfair Display', weights: [600, 700, 800], italic: true, category: 'serif', license: 'OFL-1.1', sampleText: 'A New Cinema Story' },
  { family: 'Archivo Black', weights: [400], category: 'display', license: 'OFL-1.1', sampleText: 'HEAVY HEADLINE' },
  { family: 'Space Grotesk', weights: [500, 600, 700], category: 'sans', license: 'OFL-1.1', sampleText: 'Future Systems' },
  { family: 'JetBrains Mono', weights: [500, 700, 800], category: 'mono', license: 'OFL-1.1', sampleText: 'SYSTEM_READY_01' },
  { family: 'Space Mono', weights: [400, 700], category: 'mono', license: 'OFL-1.1', sampleText: 'TERMINAL LOG' },
  { family: 'Luckiest Guy', weights: [400], category: 'display', license: 'Apache-2.0', sampleText: 'DROP BOUNCE!' },
  { family: 'Bangers', weights: [400], category: 'display', license: 'OFL-1.1', sampleText: 'WATCH THIS!' },
  { family: 'Syne', weights: [700, 800], category: 'display', license: 'OFL-1.1', sampleText: 'WIDE MOTION' },
  { family: 'Oswald', weights: [600, 700], category: 'display', license: 'OFL-1.1', sampleText: 'BREAKING NEWS' },
  { family: 'Cormorant Garamond', weights: [600, 700], italic: true, category: 'serif', license: 'OFL-1.1', sampleText: 'Quiet Poetic Film' },
  { family: 'Source Serif 4', weights: [500, 600, 700], italic: true, category: 'serif', license: 'OFL-1.1', sampleText: 'Documentary Notes' },
  { family: 'Rubik', weights: [600, 700, 800, 900], category: 'sans', license: 'OFL-1.1', sampleText: 'Soft Rounded Pop' },
  { family: 'DM Sans', weights: [500, 700, 800], category: 'sans', license: 'OFL-1.1', sampleText: 'Crisp Captions' },
  { family: 'Cinzel', weights: [600, 700, 800], category: 'serif', license: 'OFL-1.1', sampleText: 'ROYAL PREMIERE' },
  { family: 'Pacifico', weights: [400], category: 'handwriting', license: 'OFL-1.1', sampleText: 'Neon Script' },
  { family: 'Barlow Condensed', weights: [600, 700, 800], category: 'sans', license: 'OFL-1.1', sampleText: 'SPORTS BROADCAST' },
];

export const FONT_PAIR_PRESETS: FontPairingPreset[] = [
  {
    id: 'editorial-anton-instrument-serif',
    label: 'Anton + Instrument Serif',
    mood: 'Editorial',
    display: { family: 'Anton', weight: 400 },
    caption: { family: 'Instrument Serif', weight: 400, italic: true },
    accentColor: '#fde047',
    attribution: '24fps.dev/video-editor (MIT)',
  },
  {
    id: 'editorial-bebas-playfair',
    label: 'Bebas Neue + Playfair',
    mood: 'Editorial',
    display: { family: 'Bebas Neue', weight: 400 },
    caption: { family: 'Playfair Display', weight: 700, italic: true },
    accentColor: '#fef3c7',
    attribution: '24fps.dev/video-editor (MIT)',
  },
  {
    id: 'tech-inter-jetbrains',
    label: 'Inter + JetBrains Mono',
    mood: 'Tech',
    display: { family: 'Inter', weight: 800 },
    caption: { family: 'JetBrains Mono', weight: 700 },
    accentColor: '#38bdf8',
    attribution: '24fps.dev/video-editor (MIT)',
  },
  {
    id: 'tech-space-grotesk-mono',
    label: 'Space Grotesk + Mono',
    mood: 'Tech',
    display: { family: 'Space Grotesk', weight: 700 },
    caption: { family: 'Space Mono', weight: 700 },
    accentColor: '#34d399',
    attribution: '24fps.dev/video-editor (MIT)',
  },
  {
    id: 'luxury-cinzel-cormorant',
    label: 'Cinzel + Cormorant',
    mood: 'Luxury',
    display: { family: 'Cinzel', weight: 700 },
    caption: { family: 'Cormorant Garamond', weight: 600, italic: true },
    accentColor: '#fbbf24',
    attribution: '24fps.dev/video-editor (MIT)',
  },
  {
    id: 'playful-luckiest-poppins',
    label: 'Luckiest Guy + Poppins',
    mood: 'Playful',
    display: { family: 'Luckiest Guy', weight: 400 },
    caption: { family: 'Poppins', weight: 700 },
    accentColor: '#f43f5e',
    attribution: 'Winecut Studio (MIT)',
  },
  {
    id: 'sports-anton-barlow',
    label: 'Anton + Barlow Condensed',
    mood: 'Sports',
    display: { family: 'Anton', weight: 400 },
    caption: { family: 'Barlow Condensed', weight: 700 },
    accentColor: '#f97316',
    attribution: '24fps.dev/video-editor (MIT)',
  },
];

const SYSTEM_FONTS = new Set(['inter', 'georgia', 'arial', 'impact', 'monospace', 'sans-serif', 'serif', 'system-ui']);
const loadedGoogleFontKeys = new Set<string>();
const pendingFontLoads = new Map<string, Promise<void>>();
const CACHE_NAME = 'winecut-google-fonts-v1';

/**
 * Extracts primary Google Font family name from a CSS `fontFamily` declaration string.
 */
export function extractPrimaryFontFamily(fontFamily?: string): string | null {
  if (!fontFamily) return null;
  const first = fontFamily.split(',')[0]?.trim().replace(/^["']|["']$/g, '');
  if (!first || SYSTEM_FONTS.has(first.toLowerCase())) return null;
  return first;
}

export function buildGoogleFontCssUrl(
  family: string,
  weights: number[] = [400, 600, 700, 800, 900],
  italic: boolean = false,
): string {
  const uniqueWeights = Array.from(new Set(weights.length > 0 ? weights : [400, 700])).sort((a, b) => a - b);
  const meta = CURATED_GOOGLE_FONTS.find((f) => f.family.toLowerCase() === family.toLowerCase());
  const validWeights = meta ? uniqueWeights.filter((w) => meta.weights.includes(w)) : uniqueWeights;
  const finalWeights = validWeights.length > 0 ? validWeights : meta?.weights ?? [400, 700];

  if (italic || meta?.italic) {
    const pairs = [
      ...finalWeights.map((w) => `0,${w}`),
      ...finalWeights.map((w) => `1,${w}`),
    ];
    return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:ital,wght@${pairs.join(';')}&display=swap`;
  }
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${finalWeights.join(';')}&display=swap`;
}

/**
 * Loads a Google Font family deterministically into `document.fonts` and caches the stylesheet
 * via browser Cache API so offline exports keep working seamlessly once cached.
 */
export async function ensureGoogleFontLoaded(
  fontFamily?: string,
  weight: string | number = 700,
  italic: boolean = false,
): Promise<void> {
  if (typeof document === 'undefined') return;
  const primary = extractPrimaryFontFamily(fontFamily);
  if (!primary) return;

  const numericWeight = typeof weight === 'number' ? weight : parseInt(weight, 10) || 700;
  const key = `${primary}__${numericWeight}__${italic ? 'i' : 'n'}`;
  if (loadedGoogleFontKeys.has(key)) return;

  const existing = pendingFontLoads.get(key);
  if (existing) return existing;

  const job = (async () => {
    try {
      const meta = CURATED_GOOGLE_FONTS.find((f) => f.family.toLowerCase() === primary.toLowerCase());
      const cssUrl = buildGoogleFontCssUrl(
        primary,
        meta ? meta.weights : [400, 600, 700, 800, 900],
        Boolean(italic || meta?.italic),
      );

      // Persist stylesheet in Cache Storage when online for deterministic offline access
      let cssText: string | null = null;
      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(CACHE_NAME);
          const cachedResp = await cache.match(cssUrl);
          if (cachedResp) {
            cssText = await cachedResp.text();
          } else {
            const netResp = await fetch(cssUrl);
            if (netResp.ok) {
              await cache.put(cssUrl, netResp.clone());
              cssText = await netResp.text();
            }
          }
        } catch {
          // Offline or cache unavailable: fallback cleanly to <link> tag
        }
      }

      const styleId = `wc-gfont-${primary.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
      if (!document.getElementById(styleId)) {
        if (cssText) {
          const styleEl = document.createElement('style');
          styleEl.id = styleId;
          styleEl.textContent = cssText;
          document.head.appendChild(styleEl);
        } else {
          const link = document.createElement('link');
          link.id = styleId;
          link.rel = 'stylesheet';
          link.href = cssUrl;
          document.head.appendChild(link);
        }
      }

      if (document.fonts && typeof document.fonts.load === 'function') {
        await Promise.race([
          document.fonts.load(`${italic ? 'italic ' : ''}${numericWeight} 24px "${primary}"`),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      loadedGoogleFontKeys.add(key);
    } catch {
      // Never block rendering/export if offline
    } finally {
      pendingFontLoads.delete(key);
    }
  })();

  pendingFontLoads.set(key, job);
  return job;
}

/**
 * Ensures all Google Fonts used across active clips are loaded before frame rasterization or export.
 */
export async function ensureFontsLoadedForClips(
  clips: Array<{ fontFamily?: string; fontWeight?: string; fontItalic?: boolean }>,
): Promise<void> {
  await Promise.allSettled(
    clips.map((c) => ensureGoogleFontLoaded(c.fontFamily, c.fontWeight ?? '700', Boolean(c.fontItalic))),
  );
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await Promise.race([document.fonts.ready, new Promise<void>((r) => setTimeout(r, 1500))]);
  }
}

export function isGoogleFontCached(family: string): boolean {
  const clean = extractPrimaryFontFamily(family);
  if (!clean) return true;
  return Array.from(loadedGoogleFontKeys).some((k) => k.startsWith(`${clean}__`));
}

