import React from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

interface KannaLogoProps {
  size?: number;
}

/**
 * Minimal geometric KANNA monogram — clean rounded obsidian square
 * with a subtle purple-to-blue gradient spark/node K mark.
 */
export function KannaLogo({ size = 72 }: KannaLogoProps) {
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 80 80">
        <Defs>
          <LinearGradient id="kannaBg" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#7C3AED" />
            <Stop offset="100%" stopColor="#3B82F6" />
          </LinearGradient>
        </Defs>
        <Rect x="2" y="2" width="76" height="76" rx="22" fill="url(#kannaBg)" />
        <Path
          d="M27 22V58M27 40L51 22M35 34L53 58"
          stroke="#FFFFFF"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
    </View>
  );
}
