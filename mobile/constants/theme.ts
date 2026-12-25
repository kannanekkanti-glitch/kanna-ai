export type ThemeMode = 'dark' | 'light' | 'system';

export interface KannaColors {
  bg: string;
  surface: string;
  elevated: string;
  glass: string;
  border: string;
  borderSubtle: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentBlue: string;
  accentSoft: string;
  success: string;
  warning: string;
  danger: string;
  tabBarBg: string;
  isDark: boolean;
}

export const darkColors: KannaColors = {
  bg: '#09090B',
  surface: '#111115',
  elevated: '#18181E',
  glass: 'rgba(24, 24, 30, 0.72)',
  border: '#272730',
  borderSubtle: '#1C1C23',
  text: '#FAFAFA',
  textSecondary: '#A1A1AA',
  textMuted: '#71717A',
  accent: '#8B5CF6',
  accentBlue: '#3B82F6',
  accentSoft: 'rgba(139, 92, 246, 0.14)',
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#EF4444',
  tabBarBg: 'rgba(9, 9, 11, 0.88)',
  isDark: true,
};

export const lightColors: KannaColors = {
  bg: '#FAFAFA',
  surface: '#FFFFFF',
  elevated: '#F4F4F6',
  glass: 'rgba(255, 255, 255, 0.82)',
  border: '#E4E4E7',
  borderSubtle: '#F0F0F3',
  text: '#09090B',
  textSecondary: '#52525B',
  textMuted: '#8B8B95',
  accent: '#7C3AED',
  accentBlue: '#2563EB',
  accentSoft: 'rgba(124, 58, 237, 0.10)',
  success: '#059669',
  warning: '#D97706',
  danger: '#DC2626',
  tabBarBg: 'rgba(255, 255, 255, 0.90)',
  isDark: false,
};

export const gradients = {
  kanna: ['#7C3AED', '#3B82F6'] as const,
  kannaSoft: ['rgba(124, 58, 237, 0.28)', 'rgba(59, 130, 246, 0.16)'] as const,
  splashDark: ['#09090B', '#120D24', '#091124'] as const,
};

export const categoryColors: Record<string, string> = {
  personal: '#8B5CF6',
  work: '#3B82F6',
  academic: '#06B6D4',
  study: '#06B6D4',
  health: '#10B981',
  focus: '#A855F7',
  deadline: '#EF4444',
  errands: '#F59E0B',
};

export const priorityColors: Record<string, string> = {
  low: '#71717A',
  medium: '#3B82F6',
  high: '#F59E0B',
  urgent: '#EF4444',
};
