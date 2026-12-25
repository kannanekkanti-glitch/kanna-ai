import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarDays, CheckSquare, Home, Sparkles, User } from 'lucide-react-native';
import { gradients } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { haptics } from '@/lib/utils';

const TAB_CONFIG: Record<string, { label: string; icon: typeof Home }> = {
  index: { label: 'Home', icon: Home },
  tasks: { label: 'Tasks', icon: CheckSquare },
  assistant: { label: 'KANNA', icon: Sparkles },
  calendar: { label: 'Calendar', icon: CalendarDays },
  profile: { label: 'Profile', icon: User },
};

export function CustomTabBar({ state, navigation }: BottomTabBarProps) {
  const colors = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.outer,
        {
          paddingBottom: Math.max(insets.bottom, 10),
          backgroundColor: colors.tabBarBg,
          borderTopColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.row}>
        {state.routes.map((route, index) => {
          const cfg = TAB_CONFIG[route.name];
          if (!cfg) return null;
          const isFocused = state.index === index;
          const isCenter = route.name === 'assistant';
          const Icon = cfg.icon;

          const onPress = () => {
            haptics.select();
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          if (isCenter) {
            return (
              <Pressable
                key={route.key}
                onPress={onPress}
                style={styles.centerSlot}
                accessibilityRole="tab"
                accessibilityLabel="KANNA AI Assistant"
                accessibilityState={{ selected: isFocused }}
              >
                <View style={[styles.glow, { opacity: isFocused ? 0.55 : 0.35 }]} />
                <LinearGradient
                  colors={[...gradients.kanna]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.orb}
                >
                  <Sparkles size={22} color="#FFFFFF" strokeWidth={2} />
                </LinearGradient>
              </Pressable>
            );
          }

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              style={styles.tab}
              accessibilityRole="tab"
              accessibilityLabel={cfg.label}
              accessibilityState={{ selected: isFocused }}
            >
              <Icon
                size={21}
                color={isFocused ? colors.accent : colors.textMuted}
                strokeWidth={isFocused ? 2.2 : 1.75}
              />
              <Text
                style={[
                  styles.label,
                  { color: isFocused ? colors.text : colors.textMuted },
                ]}
              >
                {cfg.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderTopWidth: 1,
    paddingTop: 8,
    paddingHorizontal: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 52,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  centerSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -22,
  },
  glow: {
    position: 'absolute',
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#7C3AED',
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.65,
    shadowRadius: 16,
    elevation: 10,
  },
  orb: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.22)',
  },
});
