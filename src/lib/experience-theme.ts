import {
  setSavedAccentTone,
  type AccentToneId,
} from './accent-tone.ts';

export type ExperienceThemeId =
  | 'atelier'
  | 'web3'
  | 'futuristic'
  | 'vault'
  | 'festival';

export type FestivalSubModeId =
  | 'auto'
  | 'christmas'
  | 'cny'
  | 'raya'
  | 'deepavali';

export type ResolvedFestivalId = Exclude<FestivalSubModeId, 'auto'>;

export interface ExperienceThemeMeta {
  id: ExperienceThemeId;
  name: string;
  tagline: string;
  defaultTone: AccentToneId;
  badgeText: string;
  heroPrefix: string;
  aiPersonaName: string;
  aiGreetingHint: string;
  loaderLabel: string;
  quickTagSamples: Array<{ emoji: string; label: string; example: string }>;
}

export interface FestivalSubMeta {
  id: FestivalSubModeId;
  name: string;
  shortLabel: string;
  defaultTone: AccentToneId;
  badgeText: string;
  heroPrefix: string;
  aiPersonaName: string;
  loaderLabel: string;
  particleType: 'snow' | 'lantern' | 'crescent' | 'diya';
  quickTagSamples: Array<{ emoji: string; label: string; example: string }>;
}

export const EXPERIENCE_THEME_STORAGE_KEY = 'kinova_experience_theme';
export const FESTIVAL_SUBMODE_STORAGE_KEY = 'kinova_festival_submode';
export const EXPERIENCE_THEME_CHANGED_EVENT = 'kinova_experience_theme_changed';

export const EXPERIENCE_THEMES: ExperienceThemeMeta[] = [
  {
    id: 'atelier',
    name: 'Kinova Atelier',
    tagline: 'Luminous satin glass & chromatic aurora',
    defaultTone: 'default',
    badgeText: 'Atelier Edition',
    heroPrefix: 'Overview',
    aiPersonaName: 'Kinova AI',
    aiGreetingHint: 'Ask about spending pace, prices, or wealth trends',
    loaderLabel: 'Preparing your atelier workspace...',
    quickTagSamples: [
      { emoji: '🌙', label: 'Supper 15', example: 'Supper 15' },
      { emoji: '☕', label: 'Latte 14', example: 'Coffee Latte 14' },
      { emoji: '🚕', label: 'Grab 25', example: 'Grab ride 25' },
    ],
  },
  {
    id: 'web3',
    name: 'Web3 Vault',
    tagline: 'Cyber terminal grid & on-chain treasury framing',
    defaultTone: 'cyan',
    badgeText: 'ON-CHAIN EPOCH',
    heroPrefix: 'Net Treasury',
    aiPersonaName: 'Kinova Oracle',
    aiGreetingHint: 'Query treasury flows, portfolio ROI & alpha positions',
    loaderLabel: 'Syncing encrypted vault state...',
    quickTagSamples: [
      { emoji: '⛓️', label: 'Gas / Fee 12', example: 'Chain gas fee 12' },
      { emoji: '🪙', label: 'DCA Stack 200', example: 'Crypto DCA 200' },
      { emoji: '⚡', label: 'Node Sub 35', example: 'Cloud node subscription 35' },
    ],
  },
  {
    id: 'futuristic',
    name: 'Orbital HUD',
    tagline: 'Cockpit reticles, telemetry sweeps & mission control',
    defaultTone: 'cyan',
    badgeText: 'TELEMETRY LINK',
    heroPrefix: 'Runway Vector',
    aiPersonaName: 'KINOVA // NAV-AI',
    aiGreetingHint: 'Analyze burn velocity, trajectories & anomaly signals',
    loaderLabel: 'Calibrating orbital HUD...',
    quickTagSamples: [
      { emoji: '🛸', label: 'Transit 22', example: 'Transit commute 22' },
      { emoji: '🔋', label: 'Utility 80', example: 'Power & fiber utility 80' },
      { emoji: '🧬', label: 'Bio Fuel 28', example: 'Lunch fuel 28' },
    ],
  },
  {
    id: 'vault',
    name: 'Private Bank',
    tagline: 'Architectural Swiss obsidian & champagne hairline',
    defaultTone: 'gold',
    badgeText: 'PRIVATE MANDATE',
    heroPrefix: 'Net Liquidity',
    aiPersonaName: 'Wealth Concierge',
    aiGreetingHint: 'Inspect monthly mandate, reserves & tax shields',
    loaderLabel: 'Unlocking private mandate ledger...',
    quickTagSamples: [
      { emoji: '🥂', label: 'Fine Dining 120', example: 'Client dinner 120' },
      { emoji: '🏛️', label: 'Advisory 150', example: 'Wealth advisory fee 150' },
      { emoji: '✈️', label: 'Lounge 65', example: 'Airport transfer 65' },
    ],
  },
  {
    id: 'festival',
    name: 'Festivals Suite',
    tagline: 'Seasonal celebrations, floating particles & gift tags',
    defaultTone: 'rose',
    badgeText: 'Festive Season',
    heroPrefix: 'Celebration Pulse',
    aiPersonaName: 'Festive Concierge',
    aiGreetingHint: 'Track gifts, reunion feasts & holiday budgets',
    loaderLabel: 'Lighting festive atmosphere...',
    quickTagSamples: [
      { emoji: '🎁', label: 'Festive Gift 88', example: 'Festive gift hamper 88' },
      { emoji: '🧧', label: 'Blessing 100', example: 'Red packet gift 100' },
      { emoji: '🍽️', label: 'Feast 160', example: 'Family reunion feast 160' },
    ],
  },
];

export const FESTIVAL_SUBMODES: FestivalSubMeta[] = [
  {
    id: 'auto',
    name: 'Auto-Seasonal',
    shortLabel: 'Auto',
    defaultTone: 'cyan',
    badgeText: 'Seasonal Auto',
    heroPrefix: 'Seasonal Pulse',
    aiPersonaName: 'Festive Concierge',
    loaderLabel: 'Detecting seasonal celebration...',
    particleType: 'snow',
    quickTagSamples: [],
  },
  {
    id: 'christmas',
    name: 'Winter & Christmas',
    shortLabel: 'Winter / Xmas',
    defaultTone: 'cyan',
    badgeText: 'Winter & Frost',
    heroPrefix: 'Holiday Pulse',
    aiPersonaName: 'Frost Concierge',
    loaderLabel: 'Warming winter snow globe...',
    particleType: 'snow',
    quickTagSamples: [
      { emoji: '❄️', label: 'Holiday Gift 95', example: 'Christmas gift 95' },
      { emoji: '🎄', label: 'Dinner 140', example: 'Year-end dinner 140' },
      { emoji: '☕', label: 'Cocoa 18', example: 'Hot chocolate cafe 18' },
    ],
  },
  {
    id: 'cny',
    name: 'Lunar New Year',
    shortLabel: 'Lunar CNY',
    defaultTone: 'rose',
    badgeText: 'Prosperity Edition',
    heroPrefix: 'Prosperity Pulse',
    aiPersonaName: 'Prosperity AI',
    loaderLabel: 'Lighting prosperity lanterns...',
    particleType: 'lantern',
    quickTagSamples: [
      { emoji: '🧧', label: 'Angpao 88', example: 'Angpao red packet 88' },
      { emoji: '🏮', label: 'Hamper 188', example: 'CNY gift hamper 188' },
      { emoji: '🍲', label: 'Reunion 220', example: 'Reunion dinner 220' },
    ],
  },
  {
    id: 'raya',
    name: 'Hari Raya',
    shortLabel: 'Hari Raya',
    defaultTone: 'emerald',
    badgeText: 'Aidilfitri Glow',
    heroPrefix: 'Syawal Pulse',
    aiPersonaName: 'Raya Concierge',
    loaderLabel: 'Illuminating crescent & starlight...',
    particleType: 'crescent',
    quickTagSamples: [
      { emoji: '🌙', label: 'Duit Raya 50', example: 'Duit Raya packet 50' },
      { emoji: '🕌', label: 'Kuih Raya 65', example: 'Kuih Raya cookies 65' },
      { emoji: '🚗', label: 'Balik Kampung 90', example: 'Balik Kampung toll fuel 90' },
    ],
  },
  {
    id: 'deepavali',
    name: 'Deepavali Lights',
    shortLabel: 'Deepavali',
    defaultTone: 'gold',
    badgeText: 'Festival of Lights',
    heroPrefix: 'Diya Glow Pulse',
    aiPersonaName: 'Diya Concierge',
    loaderLabel: 'Lighting golden oil lamps...',
    particleType: 'diya',
    quickTagSamples: [
      { emoji: '🪔', label: 'Diya & Decor 45', example: 'Deepavali kolam & lamps 45' },
      { emoji: '🍬', label: 'Mithai 55', example: 'Festive sweets box 55' },
      { emoji: '🎁', label: 'Family Gift 120', example: 'Deepavali family gift 120' },
    ],
  },
];

export function isValidExperienceTheme(value: unknown): value is ExperienceThemeId {
  return (
    value === 'atelier' ||
    value === 'web3' ||
    value === 'futuristic' ||
    value === 'vault' ||
    value === 'festival'
  );
}

export function isValidFestivalSubMode(value: unknown): value is FestivalSubModeId {
  return (
    value === 'auto' ||
    value === 'christmas' ||
    value === 'cny' ||
    value === 'raya' ||
    value === 'deepavali'
  );
}

export function resolveFestivalForDate(date: Date = new Date()): ResolvedFestivalId {
  const month = date.getMonth() + 1; // 1-12
  if (month === 1 || month === 2) return 'cny';
  if (month === 3 || month === 4) return 'raya';
  if (month === 10 || month === 11) return 'deepavali';
  return 'christmas';
}

export function getSavedExperienceTheme(): ExperienceThemeId {
  if (typeof window === 'undefined') return 'atelier';
  try {
    const raw = localStorage.getItem(EXPERIENCE_THEME_STORAGE_KEY);
    return isValidExperienceTheme(raw) ? raw : 'atelier';
  } catch {
    return 'atelier';
  }
}

export function getSavedFestivalSubMode(): FestivalSubModeId {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = localStorage.getItem(FESTIVAL_SUBMODE_STORAGE_KEY);
    return isValidFestivalSubMode(raw) ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

export function getEffectiveFestival(subMode: FestivalSubModeId, date: Date = new Date()): ResolvedFestivalId {
  return subMode === 'auto' ? resolveFestivalForDate(date) : subMode;
}

export function getThemeMeta(
  themeId: ExperienceThemeId,
  festivalSub: FestivalSubModeId = 'auto',
  date: Date = new Date()
) {
  const base = EXPERIENCE_THEMES.find((t) => t.id === themeId) || EXPERIENCE_THEMES[0];
  if (themeId !== 'festival') {
    return {
      ...base,
      resolvedFestival: null as ResolvedFestivalId | null,
      particleType: null as FestivalSubMeta['particleType'] | null,
    };
  }
  const resolved = getEffectiveFestival(festivalSub, date);
  const fest = FESTIVAL_SUBMODES.find((f) => f.id === resolved) || FESTIVAL_SUBMODES[1];
  return {
    ...base,
    name: fest.name,
    defaultTone: fest.defaultTone,
    badgeText: fest.badgeText,
    heroPrefix: fest.heroPrefix,
    aiPersonaName: fest.aiPersonaName,
    loaderLabel: fest.loaderLabel,
    quickTagSamples: fest.quickTagSamples,
    resolvedFestival: resolved,
    particleType: fest.particleType,
  };
}

export function applyExperienceThemeToDom(
  themeId: ExperienceThemeId,
  festivalSub: FestivalSubModeId = 'auto'
): void {
  if (typeof document === 'undefined') return;
  if (themeId === 'atelier') {
    delete document.documentElement.dataset.themeWorld;
    delete document.documentElement.dataset.festival;
  } else {
    document.documentElement.dataset.themeWorld = themeId;
    if (themeId === 'festival') {
      document.documentElement.dataset.festival = getEffectiveFestival(festivalSub);
    } else {
      delete document.documentElement.dataset.festival;
    }
  }
}

export function setSavedExperienceTheme(
  themeId: ExperienceThemeId,
  options: { festivalSub?: FestivalSubModeId; applyDefaultTone?: boolean } = {}
): void {
  if (typeof window === 'undefined') return;
  const festivalSub = options.festivalSub ?? getSavedFestivalSubMode();
  try {
    localStorage.setItem(EXPERIENCE_THEME_STORAGE_KEY, themeId);
    if (options.festivalSub !== undefined) {
      localStorage.setItem(FESTIVAL_SUBMODE_STORAGE_KEY, options.festivalSub);
    }
  } catch {}
  applyExperienceThemeToDom(themeId, festivalSub);
  if (options.applyDefaultTone !== false) {
    const meta = getThemeMeta(themeId, festivalSub);
    setSavedAccentTone(meta.defaultTone);
  }
  window.dispatchEvent(
    new CustomEvent(EXPERIENCE_THEME_CHANGED_EVENT, {
      detail: { themeId, festivalSub },
    })
  );
}

export function setSavedFestivalSubMode(festivalSub: FestivalSubModeId, applyDefaultTone = true): void {
  setSavedExperienceTheme('festival', { festivalSub, applyDefaultTone });
}
