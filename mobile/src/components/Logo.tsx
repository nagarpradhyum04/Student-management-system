import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Text, View } from 'react-native';
import { colors } from '../theme';

export function Logo({ size = 72, light }: { size?: number; light?: boolean }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <LinearGradient
        colors={light ? ['#FFFFFF', '#E8EEFF'] : [...colors.primaryGradient]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ width: size, height: size, borderRadius: size * 0.28, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name="scan-outline" size={size * 0.62} color={light ? colors.primary : colors.white} style={{ position: 'absolute' }} />
        <Ionicons name="person" size={size * 0.3} color={light ? colors.primary : colors.white} />
      </LinearGradient>
    </View>
  );
}

export function Wordmark({ light }: { light?: boolean }) {
  return (
    <Text style={{ fontSize: 30, fontWeight: '900', letterSpacing: 4, color: light ? colors.white : colors.navy, marginTop: 14 }}>
      AIRA
    </Text>
  );
}
