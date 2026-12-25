import { create } from 'zustand';
import { Session } from '@supabase/supabase-js';
import { Profile } from '@/types/models';
import { ThemeMode } from '@/constants/theme';
import { supabase } from '@/lib/supabase';

interface AppState {
  session: Session | null;
  profile: Profile | null;
  themeMode: ThemeMode;
  isOffline: boolean;
  pendingSyncCount: number;
  biometricUnlocked: boolean;
  onboardingSeen: boolean;
  setSession: (session: Session | null) => void;
  setProfile: (profile: Profile | null) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setIsOffline: (offline: boolean) => void;
  setPendingSyncCount: (count: number) => void;
  setBiometricUnlocked: (unlocked: boolean) => void;
  setOnboardingSeen: (seen: boolean) => void;
  refreshProfile: () => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  session: null,
  profile: null,
  themeMode: 'dark',
  isOffline: false,
  pendingSyncCount: 0,
  biometricUnlocked: true,
  onboardingSeen: false,

  setSession: (session) => set({ session }),
  setProfile: (profile) =>
    set({
      profile,
      themeMode: profile?.theme_preference ?? get().themeMode,
    }),
  setThemeMode: (themeMode) => set({ themeMode }),
  setIsOffline: (isOffline) => set({ isOffline }),
  setPendingSyncCount: (pendingSyncCount) => set({ pendingSyncCount }),
  setBiometricUnlocked: (biometricUnlocked) => set({ biometricUnlocked }),
  setOnboardingSeen: (onboardingSeen) => set({ onboardingSeen }),

  refreshProfile: async () => {
    const userId = get().session?.user?.id;
    if (!userId) return;
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (data) {
      const profile = data as Profile;
      set({ profile, themeMode: profile.theme_preference });
    }
  },
}));
