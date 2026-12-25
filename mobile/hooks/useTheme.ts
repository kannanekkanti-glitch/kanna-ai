import { useColorScheme } from 'react-native';
import { darkColors, lightColors, KannaColors } from '@/constants/theme';
import { useAppStore } from '@/stores/useAppStore';

export function useTheme(): KannaColors {
  const systemScheme = useColorScheme();
  const mode = useAppStore((s) => s.themeMode);
  if (mode === 'light') return lightColors;
  if (mode === 'dark') return darkColors;
  return systemScheme === 'light' ? lightColors : darkColors;
}
