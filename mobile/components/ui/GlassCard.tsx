import React from 'react';
import { StyleSheet, View, ViewProps } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

interface GlassCardProps extends ViewProps {
  children: React.ReactNode;
  padded?: boolean;
  subtle?: boolean;
}

export function GlassCard({ children, padded = true, subtle = false, style, ...rest }: GlassCardProps) {
  const colors = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: subtle ? colors.surface : colors.glass,
          borderColor: subtle ? colors.borderSubtle : colors.border,
          padding: padded ? 16 : 0,
        },
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
});
