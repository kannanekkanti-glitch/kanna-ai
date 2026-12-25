import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { gradients } from '@/constants/theme';
import { KannaLogo } from '@/components/ui/KannaLogo';
import { useAppStore } from '@/stores/useAppStore';

export default function SplashRoute() {
  const router = useRouter();
  const session = useAppStore((s) => s.session);
  const onboardingSeen = useAppStore((s) => s.onboardingSeen);

  const logoScale = useSharedValue(0.72);
  const logoOpacity = useSharedValue(0);
  const textOpacity = useSharedValue(0);
  const textTranslate = useSharedValue(14);

  useEffect(() => {
    logoOpacity.value = withTiming(1, { duration: 600 });
    logoScale.value = withSpring(1, { damping: 14, stiffness: 120 });
    textOpacity.value = withDelay(350, withTiming(1, { duration: 550 }));
    textTranslate.value = withDelay(350, withTiming(0, { duration: 550 }));

    const timer = setTimeout(() => {
      if (session) {
        router.replace('/(tabs)');
      } else if (!onboardingSeen) {
        router.replace('/onboarding');
      } else {
        router.replace('/(auth)/login');
      }
    }, 1850);

    return () => clearTimeout(timer);
  }, [logoOpacity, logoScale, onboardingSeen, router, session, textOpacity, textTranslate]);

  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  const textStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: textTranslate.value }],
  }));

  return (
    <LinearGradient colors={[...gradients.splashDark]} style={styles.container}>
      <View style={styles.glow} />
      <Animated.View style={logoStyle}>
        <KannaLogo size={88} />
      </Animated.View>
      <Animated.View style={[styles.textBlock, textStyle]}>
        <Text style={styles.wordmark}>KANNA</Text>
        <Text style={styles.tagline}>Your AI. Your Day. Your Way.</Text>
      </Animated.View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },
  glow: {
    position: 'absolute',
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(124, 58, 237, 0.16)',
  },
  textBlock: {
    alignItems: 'center',
    gap: 8,
  },
  wordmark: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: 6,
  },
  tagline: {
    color: 'rgba(226, 232, 240, 0.72)',
    fontSize: 14,
    fontWeight: '400',
    letterSpacing: 0.4,
  },
});
