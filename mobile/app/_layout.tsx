import '../global.css';
import React, { useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SplashScreen from 'expo-splash-screen';
import { Fingerprint } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { flushSyncQueue } from '@/lib/sync';
import { countPendingSync } from '@/lib/sqlite';
import { useAppStore } from '@/stores/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { KannaLogo } from '@/components/ui/KannaLogo';
import { Button } from '@/components/ui/Button';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const colors = useTheme();
  const [ready, setReady] = useState(false);
  const {
    setSession,
    setOnboardingSeen,
    setIsOffline,
    setPendingSyncCount,
    refreshProfile,
    profile,
    session,
    biometricUnlocked,
    setBiometricUnlocked,
  } = useAppStore();

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      try {
        const [seen, { data }] = await Promise.all([
          AsyncStorage.getItem('kanna_onboarding_seen'),
          supabase.auth.getSession(),
        ]);
        if (!mounted) return;
        setOnboardingSeen(seen === '1');
        setSession(data.session);
        if (data.session) {
          await refreshProfile();
        }
        const pending = await countPendingSync().catch(() => 0);
        setPendingSyncCount(pending);
      } finally {
        if (mounted) {
          setReady(true);
          SplashScreen.hideAsync().catch(() => {});
        }
      }
    }

    bootstrap();

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession) {
        refreshProfile().catch(() => {});
      }
    });

    const netSub = NetInfo.addEventListener(async (state) => {
      const offline = state.isConnected === false;
      setIsOffline(offline);
      if (!offline) {
        await flushSyncQueue().catch(() => {});
        const pending = await countPendingSync().catch(() => 0);
        setPendingSyncCount(pending);
      }
    });

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (
        Platform.OS !== 'web' &&
        nextState === 'background' &&
        useAppStore.getState().profile?.biometric_lock_enabled
      ) {
        setBiometricUnlocked(false);
      }
    });

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
      netSub();
      appSub.remove();
    };
  }, [
    refreshProfile,
    setBiometricUnlocked,
    setIsOffline,
    setOnboardingSeen,
    setPendingSyncCount,
    setSession,
  ]);

  const promptBiometrics = async () => {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock KANNA',
      fallbackLabel: 'Use passcode',
    });
    if (result.success) {
      setBiometricUnlocked(true);
    }
  };

  if (!ready) return null;

  const needsLock =
    Platform.OS !== 'web' && Boolean(session && profile?.biometric_lock_enabled && !biometricUnlocked);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View
        style={[
          styles.appShell,
          Platform.OS === 'web' && {
            maxWidth: 820,
            width: '100%',
            alignSelf: 'center',
            borderLeftWidth: 1,
            borderRightWidth: 1,
            borderColor: colors.borderSubtle,
          },
        ]}
      >
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="notes" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="focus" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="student" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="habits" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="intelligence" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
      </Stack>
      </View>

      {needsLock ? (
        <View style={[styles.lockOverlay, { backgroundColor: colors.bg }]}>
          <KannaLogo size={72} />
          <Text style={[styles.lockTitle, { color: colors.text }]}>KANNA is locked</Text>
          <Text style={[styles.lockSub, { color: colors.textSecondary }]}>
            Verify your identity to access your workspace.
          </Text>
          <Button
            title="Unlock with Biometrics"
            onPress={promptBiometrics}
            icon={<Fingerprint size={18} color="#FFFFFF" />}
            style={{ minWidth: 240, marginTop: 12 }}
          />
          <Pressable
            onPress={() => supabase.auth.signOut()}
            style={{ marginTop: 16, padding: 8 }}
          >
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Sign out</Text>
          </Pressable>
        </View>
      ) : null}
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  appShell: {
    flex: 1,
  },
  lockOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 10,
  },
  lockTitle: { fontSize: 24, fontWeight: '700', marginTop: 12, letterSpacing: -0.4 },
  lockSub: { fontSize: 14, textAlign: 'center', maxWidth: 260 },
});
