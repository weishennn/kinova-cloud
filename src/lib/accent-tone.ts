export type AccentToneId = 'default' | 'purple' | 'gold' | 'emerald' | 'rose' | 'cyan';

export interface AccentToneOption {
  id: AccentToneId;
  name: string;
  description: string;
  lightHex: string;
  darkHex: string;
}

export const ACCENT_TONE_STORAGE_KEY = 'kinova_accent_tone';
export const ACCENT_TONE_CHANGED_EVENT = 'kinova_accent_tone_changed';

export const ACCENT_TONES: AccentToneOption[] = [
  {
    id: 'default',
    name: 'Signature',
    description: 'Electric Cobalt & Acid Lime',
    lightHex: '#1D4ED8',
    darkHex: '#D2FF28',
  },
  {
    id: 'purple',
    name: 'Amethyst',
    description: 'Royal Violet Accent',
    lightHex: '#7C3AED',
    darkHex: '#A855F7',
  },
  {
    id: 'gold',
    name: 'Champagne',
    description: 'Luxury Amber Gold',
    lightHex: '#B45309',
    darkHex: '#F59E0B',
  },
  {
    id: 'emerald',
    name: 'Atelier Jade',
    description: 'Classic Deep Emerald',
    lightHex: '#0D6E52',
    darkHex: '#10B981',
  },
  {
    id: 'rose',
    name: 'Crimson',
    description: 'Velvet Rose Accent',
    lightHex: '#E11D48',
    darkHex: '#FB7185',
  },
  {
    id: 'cyan',
    name: 'Glacier',
    description: 'Crisp Ice Blue',
    lightHex: '#0284C7',
    darkHex: '#38BDF8',
  },
];

export function isValidAccentTone(value: unknown): value is AccentToneId {
  return (
    value === 'default' ||
    value === 'purple' ||
    value === 'gold' ||
    value === 'emerald' ||
    value === 'rose' ||
    value === 'cyan'
  );
}

export function getSavedAccentTone(): AccentToneId {
  if (typeof window === 'undefined') return 'default';
  try {
    const raw = localStorage.getItem(ACCENT_TONE_STORAGE_KEY);
    return isValidAccentTone(raw) ? raw : 'default';
  } catch {
    return 'default';
  }
}

export function applyAccentToneToDom(tone: AccentToneId): void {
  if (typeof document === 'undefined') return;
  if (tone === 'default') {
    delete document.documentElement.dataset.tone;
  } else {
    document.documentElement.dataset.tone = tone;
  }
}

export function setSavedAccentTone(tone: AccentToneId): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(ACCENT_TONE_STORAGE_KEY, tone);
    } catch {}
    applyAccentToneToDom(tone);
    window.dispatchEvent(new CustomEvent(ACCENT_TONE_CHANGED_EVENT, { detail: tone }));
  }
}
