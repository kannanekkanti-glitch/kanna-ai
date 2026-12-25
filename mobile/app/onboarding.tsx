import React, { useRef, useState } from 'react';
import {
  FlatList,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { CalendarCheck2, Sparkles, Target } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { gradients } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';

const SLIDES = [
  {
    key: 'companion',
    title: 'Meet Your Personal AI Companion',
    subtitle:
      'Plan your day, summarize documents, and turn thoughts into clear next steps through calm, natural conversation.',
    icon: Sparkles,
  },
  {
    key: 'organize',
    title: 'Organize Your Life Effortlessly',
    subtitle:
      'Tasks, smart calendar, notes, and student coursework — unified in one minimal space that works offline too.',
    icon: CalendarCheck2,
  },
  {
    key: 'achieve',
    title: 'Achieve More Every Day',
    subtitle:
      'Build lasting habits, enter deep focus, and let KANNA Intelligence adapt to how you work best.',
    icon: Target,
  },
];

export default function OnboardingScreen() {
  const colors = useTheme();
  const router = useRouter();
  const setOnboardingSeen = useAppStore((s) => s.setOnboardingSeen);
  const listRef = useRef<FlatList>(null);
  const [index, setIndex] = useState(0);
  const [containerWidth, setContainerWidth] = useState(375);

  const finish = async () => {
    await AsyncStorage.setItem('kanna_onboarding_seen', '1');
    setOnboardingSeen(true);
    router.replace('/(auth)/login');
  };

  const handleLayout = (e: LayoutChangeEvent) => {
    const nextWidth = Math.round(e.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== containerWidth) {
      setContainerWidth(nextWidth);
    }
  };

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (containerWidth <= 0) return;
    const next = Math.round(e.nativeEvent.contentOffset.x / containerWidth);
    if (next >= 0 && next < SLIDES.length) {
      setIndex(next);
    }
  };

  const goToSlide = (target: number) => {
    setIndex(target);
    if (Platform.OS !== 'web') {
      listRef.current?.scrollToOffset({ offset: target * containerWidth, animated: true });
    }
  };

  const handleNext = () => {
    if (index < SLIDES.length - 1) {
      goToSlide(index + 1);
    } else {
      void finish();
    }
  };

  const renderSlide = (item: (typeof SLIDES)[number]) => {
    const Icon = item.icon;
    return (
      <View style={[styles.slide, { width: Platform.OS === 'web' ? '100%' : containerWidth }]}>
        <LinearGradient
          colors={[...gradients.kannaSoft]}
          style={[styles.iconHalo, { borderColor: colors.border }]}
        >
          <LinearGradient colors={[...gradients.kanna]} style={styles.iconCore}>
            <Icon size={34} color="#FFFFFF" strokeWidth={1.8} />
          </LinearGradient>
        </LinearGradient>
        <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{item.subtitle}</Text>
      </View>
    );
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.root} onLayout={handleLayout}>
        <View style={styles.topBar}>
          <Text style={[styles.brand, { color: colors.textMuted }]}>KANNA</Text>
          <Pressable onPress={finish} hitSlop={12}>
            <Text style={[styles.skip, { color: colors.textSecondary }]}>Skip</Text>
          </Pressable>
        </View>

        {Platform.OS === 'web' ? (
          <View style={styles.webSlideContainer}>{renderSlide(SLIDES[index])}</View>
        ) : (
          <FlatList
            ref={listRef}
            data={SLIDES}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={handleScroll}
            keyExtractor={(item) => item.key}
            getItemLayout={(_, i) => ({
              length: containerWidth,
              offset: containerWidth * i,
              index: i,
            })}
            renderItem={({ item }) => renderSlide(item)}
          />
        )}

        <View style={styles.footer}>
          <View style={styles.dots}>
            {SLIDES.map((s, i) => (
              <Pressable
                key={s.key}
                onPress={() => goToSlide(i)}
                hitSlop={8}
                accessibilityLabel={`Go to slide ${i + 1}`}
              >
                <View
                  style={[
                    styles.dot,
                    {
                      width: i === index ? 24 : 6,
                      backgroundColor: i === index ? colors.accent : colors.border,
                    },
                  ]}
                />
              </Pressable>
            ))}
          </View>
          <Button
            title={index === SLIDES.length - 1 ? 'Get Started' : 'Continue'}
            onPress={handleNext}
          />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  brand: { fontSize: 12, fontWeight: '700', letterSpacing: 3 },
  skip: { fontSize: 14, fontWeight: '500' },
  webSlideContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 20,
  },
  iconHalo: {
    width: 148,
    height: 148,
    borderRadius: 74,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  iconCore: {
    width: 78,
    height: 78,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.6,
    lineHeight: 34,
  },
  subtitle: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 310,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 20,
    gap: 20,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dot: { height: 6, borderRadius: 3 },
});
