import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
  ViewProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WifiOff } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';

interface ScreenProps extends ViewProps {
  children: React.ReactNode;
  edges?: Array<'top' | 'bottom' | 'left' | 'right'>;
  keyboardAvoiding?: boolean;
}

export function Screen({
  children,
  edges = ['top'],
  keyboardAvoiding = false,
  style,
  ...rest
}: ScreenProps) {
  const colors = useTheme();
  const isOffline = useAppStore((s) => s.isOffline);
  const pendingSyncCount = useAppStore((s) => s.pendingSyncCount);

  const content = (
    <View style={[{ flex: 1, backgroundColor: colors.bg }, style]} {...rest}>
      <StatusBar barStyle={colors.isDark ? 'light-content' : 'dark-content'} />
      {isOffline ? (
        <View
          style={[
            styles.offlineBanner,
            { backgroundColor: colors.isDark ? 'rgba(245,158,11,0.14)' : 'rgba(245,158,11,0.12)' },
          ]}
        >
          <WifiOff size={13} color={colors.warning} />
          <Text style={[styles.offlineText, { color: colors.warning }]}>
            Offline mode · Changes saved locally
            {pendingSyncCount > 0 ? ` (${pendingSyncCount} pending)` : ''}
          </Text>
        </View>
      ) : null}
      {children}
    </View>
  );

  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      {keyboardAvoiding ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  offlineText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
