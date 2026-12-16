import { create } from 'zustand';
import { yomiStorage } from '../utils/storage';

export type ThemeId =
  | 'obsidian-emerald'
  | 'pure-oled-pitch'
  | 'solo-shadow'
  | 'crimson-katana'
  | 'warm-sepia-paper'
  | 'cyber-neon'
  | 'sakuga-sunset'
  | 'clean-daylight';

export interface YomiTheme {
  id: ThemeId;
  name: string;
  subtitle: string;
  bgPrimary: string;
  bgCard: string;
  accentPrimary: string;
  textPrimary: string;
  isLight: boolean;
}

export const YOMI_THEMES: YomiTheme[] = [
  {
    id: 'obsidian-emerald',
    name: 'Obsidian Emerald',
    subtitle: 'Default Studio Dark',
    bgPrimary: '#0F1015',
    bgCard: '#181A22',
    accentPrimary: '#10B981',
    textPrimary: '#F8FAFC',
    isLight: false,
  },
  {
    id: 'pure-oled-pitch',
    name: 'Pure OLED Pitch',
    subtitle: 'True Zero-Pixel Black',
    bgPrimary: '#000000',
    bgCard: '#0B0B0E',
    accentPrimary: '#3B82F6',
    textPrimary: '#F8FAFC',
    isLight: false,
  },
  {
    id: 'solo-shadow',
    name: 'Solo Shadow',
    subtitle: 'Monarch Violet',
    bgPrimary: '#0B0E17',
    bgCard: '#131722',
    accentPrimary: '#8B5CF6',
    textPrimary: '#EDE9FE',
    isLight: false,
  },
  {
    id: 'crimson-katana',
    name: 'Crimson Katana',
    subtitle: 'Steel & Blood',
    bgPrimary: '#12131A',
    bgCard: '#1A1C26',
    accentPrimary: '#EF4444',
    textPrimary: '#FEE2E2',
    isLight: false,
  },
  {
    id: 'warm-sepia-paper',
    name: 'Warm Sepia Paper',
    subtitle: 'Vintage Tankobon',
    bgPrimary: '#181614',
    bgCard: '#24201D',
    accentPrimary: '#F59E0B',
    textPrimary: '#FEF3C7',
    isLight: false,
  },
  {
    id: 'cyber-neon',
    name: 'Cyber Neon',
    subtitle: 'Synth Cyan Grid',
    bgPrimary: '#0A0D1A',
    bgCard: '#10162A',
    accentPrimary: '#06B6D4',
    textPrimary: '#E0F2FE',
    isLight: false,
  },
  {
    id: 'sakuga-sunset',
    name: 'Sakuga Sunset',
    subtitle: 'Golden Hour Ink',
    bgPrimary: '#161218',
    bgCard: '#221C26',
    accentPrimary: '#F97316',
    textPrimary: '#FFEDD5',
    isLight: false,
  },
  {
    id: 'clean-daylight',
    name: 'Clean Daylight',
    subtitle: 'Crisp Paper Light',
    bgPrimary: '#F8FAFC',
    bgCard: '#FFFFFF',
    accentPrimary: '#4F46E5',
    textPrimary: '#0F172A',
    isLight: true,
  },
];

const THEME_STORAGE_KEY = 'yomi_active_theme_v1';

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `${r}, ${g}, ${b}`;
}

export function applyThemeCssVariables(theme: YomiTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const accentRgb = hexToRgb(theme.accentPrimary);
  const textRgb = hexToRgb(theme.textPrimary);
  const bgRgb = hexToRgb(theme.bgPrimary);

  root.style.setProperty('--bg-primary', theme.bgPrimary);
  root.style.setProperty('--bg-card', theme.bgCard);
  root.style.setProperty('--accent-primary', theme.accentPrimary);
  root.style.setProperty('--text-primary', theme.textPrimary);
  root.style.setProperty('--accent-rgb', accentRgb);
  root.style.setProperty('--text-rgb', textRgb);
  root.style.setProperty('--bg-rgb', bgRgb);
  root.style.setProperty('--text-secondary', theme.isLight ? 'rgba(15, 23, 42, 0.68)' : `rgba(${textRgb}, 0.66)`);
  root.style.setProperty('--text-muted', theme.isLight ? 'rgba(15, 23, 42, 0.45)' : `rgba(${textRgb}, 0.42)`);
  root.style.setProperty('--border-subtle', theme.isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.08)');
  root.style.setProperty('--accent-soft', `rgba(${accentRgb}, 0.16)`);
  root.style.setProperty('--accent-glow', `rgba(${accentRgb}, 0.45)`);
  root.style.setProperty('--nav-bg', theme.isLight ? 'rgba(255, 255, 255, 0.88)' : `rgba(${bgRgb}, 0.88)`);
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.isLight ? 'light' : 'dark';

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme.bgPrimary);
  }
}

function resolveTheme(id: string | null): YomiTheme {
  return YOMI_THEMES.find((t) => t.id === id) ?? YOMI_THEMES[0];
}

interface ThemeState {
  themeId: ThemeId;
  activeTheme: YomiTheme;
  hydrated: boolean;
  setTheme: (id: ThemeId) => Promise<void>;
  hydrateTheme: () => Promise<void>;
}

const initialTheme = resolveTheme(yomiStorage.getSync(THEME_STORAGE_KEY));
applyThemeCssVariables(initialTheme);

export const useThemeStore = create<ThemeState>((set) => ({
  themeId: initialTheme.id,
  activeTheme: initialTheme,
  hydrated: false,

  setTheme: async (id: ThemeId) => {
    const theme = resolveTheme(id);
    applyThemeCssVariables(theme);
    set({ themeId: theme.id, activeTheme: theme });
    await yomiStorage.set(THEME_STORAGE_KEY, theme.id);
  },

  hydrateTheme: async () => {
    const saved = await yomiStorage.getAsync(THEME_STORAGE_KEY);
    const theme = resolveTheme(saved);
    applyThemeCssVariables(theme);
    set({ themeId: theme.id, activeTheme: theme, hydrated: true });
  },
}));
