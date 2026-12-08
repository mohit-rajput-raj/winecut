export type AspectRatio = '9:16' | '16:9' | '1:1' | '4:5';
export type ProjectMode = 'editing' | 'clipping';

export type MediaStorageMode = 'referenced' | 'copied' | 'moved';

export interface AppSettings {
  dataRootPath: string;
  projectsPath: string;
  mediaPath: string;
  stockMediaPath: string;
  proxiesPath: string;
  thumbnailsPath: string;
  waveformsPath: string;
  cachePath: string;
  downloadsPath: string;
  presetsPath: string;
  pluginsPath: string;
  backupsPath: string;
  defaultImportMode: MediaStorageMode;
  setupCompleted: boolean;
  defaultResolution: '720p' | '1080p' | '4k';
  defaultFps: 30 | 60;
  hardwareAcceleration: 'auto' | 'nvenc' | 'quicksync' | 'software';
  autoSaveIntervalMs: number;
  geminiApiKey: string;
  geminiModel: 'gemini-2.5-flash' | 'gemini-2.5-pro' | 'gemini-2.0-flash';
  autoCaptionEngine: 'whisper-local' | 'gemini-multimodal';
  authUser: {
    isSignedIn: boolean;
    name: string;
    email: string;
    plan: 'Studio Free' | 'Pro Creator' | 'Workspace';
    provider: 'google' | 'github' | 'guest';
  };
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  aspectRatio: AspectRatio;
  duration: number; // in seconds
  sampleRate: number;
  screenBlur?: number; // 0 to 40 px
  masterBrightness?: number; // 30 - 200 %
  masterContrast?: number; // 30 - 200 %
  masterSaturation?: number; // 0 - 250 %
  masterTemperature?: number; // -100 to 100
  masterHue?: number; // 0 - 360 deg
  masterExposure?: number; // -2.0 to 2.0 stops
  masterHighlights?: number; // -100 to 100
  masterShadows?: number; // -100 to 100
  masterSharpen?: number; // 0 to 100
  masterVignette?: number; // 0 to 100
  masterGrain?: number; // 0 to 100
  masterFade?: number; // 0 to 100
  masterTint?: number; // -100 to 100
}

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaType;
  /** Authorized loopback Range-stream URL for timeline/canvas playback; never persisted as raw binary. */
  url: string;
  thumbnailUrl?: string;
  duration: number; // in seconds
  width?: number;
  height?: number;
  fps?: number;
  hasAudio?: boolean;
  audioChannels?: number;
  audioSampleRate?: number;
  pixFmt?: string;
  fileSize?: string;
  fileSizeBytes?: number;
  lastModifiedMs?: number;
  /** Original location on the OS filesystem (kept in place by default). */
  originalPath?: string;
  /** Managed copy path inside ApplicationData/Media when storageMode is 'copied' or 'moved'. */
  managedPath?: string;
  storageMode?: MediaStorageMode;
  /** Active full-resolution path on disk used by FFmpeg export (managedPath || originalPath). */
  cachedFilePath?: string;
  /** Optional proxy video inside ApplicationData/Proxies used strictly for timeline preview. */
  proxyPath?: string;
  proxyUrl?: string;
  useProxyForPreview?: boolean;
  /** Cached JPEG thumbnail path inside ApplicationData/Thumbnails. */
  thumbnailPath?: string;
  /** Cached audio waveform peaks JSON path inside ApplicationData/Waveforms. */
  waveformPath?: string;
  waveformPeaks?: number[];
  mimeType?: string;
  /** Set on project reopen if source file or drive cannot be reached. */
  missing?: boolean;
  missingReason?: string;
}

export interface ManagedAppPaths {
  dataRoot: string;
  projectsDir: string;
  mediaDir: string;
  stockMediaDir: string;
  proxiesDir: string;
  thumbnailsDir: string;
  waveformsDir: string;
  cacheDir: string;
  exportsDir: string;
  presetsDir: string;
  pluginsDir: string;
  backupsDir: string;
}

export interface DirectoryHealth {
  path: string;
  exists: boolean;
  driveMissing: boolean;
  writable: boolean;
  freeBytes: number;
  totalBytes: number;
  usedBytes: number;
  error?: string | null;
}

export interface StorageBootstrapStatus {
  setupCompleted: boolean;
  storageUnavailable: boolean;
  unavailableReason?: string | null;
  dataRoot?: string | null;
  suggestedRoot: string;
  paths?: ManagedAppPaths | null;
  health: DirectoryHealth;
}

export interface StorageMigrationResult {
  newRoot: string;
  paths: ManagedAppPaths;
  copiedFiles: number;
  copiedBytes: number;
  updatedProjects: number;
  sourceCleaned: boolean;
}

export interface NativeMediaImportResult {
  assetId: string;
  name: string;
  originalPath: string;
  managedPath?: string | null;
  activePath: string;
  storageMode: MediaStorageMode;
  streamUrl: string;
  thumbnailPath?: string | null;
  thumbnailStreamUrl?: string | null;
  waveformPath?: string | null;
  waveformPeaks?: number[] | null;
  fileSizeBytes: number;
  lastModifiedMs: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  audioChannels: number;
  audioSampleRate: number;
  hasVideo: boolean;
  pixFmt?: string | null;
}

export interface VerifiedAssetStatus {
  assetId: string;
  resolvedPath?: string | null;
  streamUrl?: string | null;
  proxyStreamUrl?: string | null;
  thumbnailStreamUrl?: string | null;
  waveformPeaks?: number[] | null;
  missing: boolean;
  missingReason?: string | null;
  driveDisconnected: boolean;
  fileSizeBytes: number;
  lastModifiedMs: number;
}

export interface ProjectBackupInfo {
  fileName: string;
  path: string;
  modifiedMs: number;
  sizeBytes: number;
}

export type StockMediaCategory = 'images' | 'videos' | 'gifs' | 'music' | 'sfx';

export interface PixabayKeyStatus {
  configured: boolean;
  maskedKey?: string | null;
  filePath: string;
  algorithm: string;
}

export interface StockMediaItem {
  id: string;
  provider: string;
  category: StockMediaCategory | string;
  mediaType: MediaType;
  title: string;
  tags: string[];
  previewUrl: string;
  thumbnailUrl?: string | null;
  downloadUrl: string;
  duration: number;
  width: number;
  height: number;
  author: string;
  pageUrl: string;
  fileExt: string;
}

export interface StockSearchResponse {
  items: StockMediaItem[];
  total: number;
  totalHits: number;
  page: number;
  perPage: number;
  category: string;
  query: string;
  fetchedAtMs: number;
  rateLimitRemaining?: string | null;
  note?: string | null;
}

export interface Transform {
  x: number; // offset X in stage px
  y: number; // offset Y in stage px
  scale: number; // 1 = 100%
  rotation: number; // in degrees
  opacity: number; // 0 to 1
}

export type EffectType =
  | 'brightness'
  | 'contrast'
  | 'saturation'
  | 'blur'
  | 'temperature'
  | 'tint'
  | 'hue'
  | 'exposure'
  | 'highlights'
  | 'shadows'
  | 'sharpen'
  | 'fade'
  | 'vignette'
  | 'grain'
  | 'sepia'
  | 'grayscale'
  | 'invert'
  | 'lut'
  | 'speed';

export interface Effect {
  id: string;
  type: EffectType;
  name: string;
  value: number; // normalized or specific
  enabled: boolean;
}

export type MaskType = 'none' | 'linear' | 'mirror' | 'circle' | 'rect' | 'star' | 'heart';

export interface MaskConfig {
  type: MaskType;
  x: number; // percentage 0 - 100 (center X)
  y: number; // percentage 0 - 100 (center Y)
  width: number; // percentage 5 - 150
  height: number; // percentage 5 - 150
  rotation: number; // degrees
  cornerRadius: number; // 0 - 50%
  feather: number; // 0 - 60 px blur radius
  inverted: boolean;
}

export type EasingName =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutQuad'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeInExpo'
  | 'easeOutExpo'
  | 'easeInOutExpo'
  | 'easeOutBack'
  | 'easeInBack'
  | 'easeOutElastic'
  | 'easeOutBounce'
  | 'snap'
  | 'cubic-bezier'
  | 'spring';

export type BezierControlPoints = [number, number, number, number];

export interface SpringConfig {
  stiffness?: number;
  damping?: number;
  mass?: number;
  velocity?: number;
}

export type KeyframeProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'opacity'
  | 'blur'
  | 'tracking'
  | 'fontSize'
  | 'glowBlur';

export interface KeyframePoint {
  id: string;
  time: number; // local seconds from clip start
  value: number;
  easing?: EasingName;
  bezier?: BezierControlPoints;
  spring?: SpringConfig;
}

export interface KeyframeTrack {
  property: KeyframeProperty;
  keyframes: KeyframePoint[];
}

export interface AnimationSlot {
  presetId: string;
  duration: number; // seconds
  intensity: number; // 0.1 - 2.0
  easing?: EasingName;
  bezier?: BezierControlPoints;
  spring?: SpringConfig;
  split?: 'none' | 'words' | 'chars';
  order?: 'forward' | 'reverse' | 'random' | 'center' | 'edges';
  stagger?: number; // seconds between units
  delay?: number; // seconds before slot begins
}

export interface ClipAnimations {
  in?: AnimationSlot;
  out?: AnimationSlot;
  middle?: AnimationSlot;
  keyframes?: KeyframeTrack[];
}

export interface SpeedPoint {
  t: number; // normalized source position 0..1
  speed: number; // multiplier 0.1..8.0
}

export interface SpeedCurveConfig {
  presetId?: string;
  points: SpeedPoint[];
}

export type TransitionType =
  | 'dissolve'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'whip-blur'
  | 'flash'
  | 'glitch'
  | 'wipe-left'
  | 'wipe-right'
  | 'radial-wipe'
  | 'blur-dissolve'
  | 'light-sweep'
  | 'ink'
  | 'flip'
  | 'strips'
  | 'luma';

export type TextAlignMode = 'left' | 'center' | 'right';
export type TextTransformCase = 'none' | 'uppercase' | 'lowercase' | 'capitalize';

export interface GradientStop {
  offset: number; // 0..1
  color: string;
}

export interface GradientStyle {
  type: 'linear' | 'radial';
  angle?: number; // degrees, 0 = top-to-bottom, 90 = left-to-right
  stops: GradientStop[];
}

export interface MotionGraphicElement {
  id: string;
  kind: 'rect' | 'pill' | 'circle' | 'line' | 'text';
  x: number; // offset px in canonical stage space relative to layer anchor
  y: number;
  width?: number;
  height?: number;
  fill?: string;
  gradient?: GradientStyle;
  strokeColor?: string;
  strokeWidth?: number;
  borderRadius?: number;
  opacity?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  color?: string;
  shadowBlur?: number;
  shadowColor?: string;
}

export interface TransitionEdge {
  id: string;
  trackId: string;
  fromClipId: string;
  toClipId: string;
  type: TransitionType;
  duration: number; // seconds
}

export type ClipType = 'video' | 'audio' | 'text' | 'image' | 'sticker';

export interface TimelineClip {
  id: string;
  trackId: string;
  assetId?: string;
  name: string;
  type: ClipType;

  // Timing (in seconds)
  timelineStart: number;
  sourceStart: number;
  sourceEnd: number;
  duration: number;

  // Visual Properties
  transform: Transform;
  effects: Effect[];
  animations?: ClipAnimations;
  mask?: MaskConfig;
  speedCurve?: SpeedCurveConfig;
  layerEffects?: string[];
  lutId?: string;

  // Audio Properties
  volume: number; // 0 - 200
  muted: boolean;
  fadeIn: number; // seconds
  fadeOut: number; // seconds

  // Text / Caption Properties (for 'text' clips)
  textContent?: string;
  textColor?: string;
  textBgColor?: string;
  fontSize?: number;
  fontFamily?: string;
  animationPreset?: 'fade' | 'pop' | 'typewriter' | 'bounce';
  fontWeight?: string;
  fontItalic?: boolean;
  strokeWidth?: number;
  strokeColor?: string;
  shadowBlur?: number;
  shadowColor?: string;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  glowColor?: string;
  glowBlur?: number;
  bgPadding?: number;
  bgRadius?: number;
  boxBorderColor?: string;
  boxBorderWidth?: number;
  letterSpacing?: number;
  lineHeight?: number;
  textAlign?: TextAlignMode;
  textCase?: TextTransformCase;
  gradientColors?: [string, string];
  textGradient?: GradientStyle;
  bgGradient?: GradientStyle;
  anchorPoint?: { x: number; y: number };
  templateId?: string;
  templateCategory?: string;
  templateAttribution?: string;
  motionElements?: MotionGraphicElement[];
  googleFontId?: string;

  // Sticker Properties (for 'sticker' clips)
  stickerId?: string;
  stickerSvg?: string;
  stickerColor?: string;

  // Image & Overlay Styling
  fitMode?: 'cover' | 'contain' | 'fill';
  borderRadius?: number;
  borderRadiusPct?: number; // 0..100% proportional corner radius (100 = circle/pill)
  borderWidth?: number;
  borderColor?: string;
  neonGlowColor?: string;
  neonGlowIntensity?: number; // 0..100
  dropShadow?: boolean;

  // Source Crop & Target Slot Framing (from Extract Frame / Split Framer -> Edit Video)
  sourceCrop?: CropRegionRect;
  slotRect?: CropRegionRect;
  slotFitMode?: 'cover' | 'contain';
  dividerBelow?: { width: number; color: string };
}

export interface CropRegionRect {
  x: number; // 0..100 percentage
  y: number; // 0..100 percentage
  width: number; // 0..100 percentage
  height: number; // 0..100 percentage
}

export interface FramerBox {
  id: 'top' | 'bottom';
  label: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FramerSettings {
  layout: 'vertical_split' | 'horizontal_split' | 'pip' | 'single';
  targetAspectRatio: '9:16' | '1:1' | '4:5';
  topBox: FramerBox;
  bottomBox: FramerBox;
  dividerWidth: number;
  dividerColor: string;
  splitRatio: number;
  viewMode: 'framing_crop' | 'split_preview' | 'live_dual';
  lockSlotAspect?: boolean;
  pipPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  pipSize?: number; // 20..48 (% of stage width)
  pipRadius?: number; // 0..100 (% corner roundness -> 100 = pill/circle)
  pipBorderWidth?: number; // 0..10 px (canonical 720p scale)
  pipBorderColor?: string; // hex color
  pipNeonGlow?: number; // 0..100 (%)
}

export type TrackType = 'video' | 'audio' | 'text';

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  muted: boolean;
  locked: boolean;
  visible: boolean;
  clips: TimelineClip[];
}

export interface TimelineData {
  tracks: Track[];
  transitions?: TransitionEdge[];
  duration: number;
  fps: number;
}

export interface EditorProject {
  id: string;
  name: string;
  version: string;
  mode?: ProjectMode;
  status?: 'draft' | 'in_progress' | 'exported';
  thumbnailUrl?: string;
  settings: ProjectSettings;
  timeline: TimelineData;
  mediaLibrary: MediaAsset[];
  framerSettings?: FramerSettings;
  lastPlayheadTime?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SkillManifest {
  id: string;
  name: string;
  description: string;
  category: 'shorts' | 'gaming' | 'audio' | 'color' | 'social';
  icon: string;
  tags: string[];
}
