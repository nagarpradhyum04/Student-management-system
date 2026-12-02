import { Ionicons } from '@expo/vector-icons';
import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, shadow } from '../theme';

type Kind = 'success' | 'error' | 'info';
const ToastCtx = createContext<(msg: string, kind?: Kind) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; kind: Kind } | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  const show = useCallback((text: string, kind: Kind = 'info') => {
    if (timer.current) clearTimeout(timer.current);
    setMsg({ text, kind });
    Animated.timing(anim, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    timer.current = setTimeout(() => {
      Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setMsg(null));
    }, 3200);
  }, [anim]);

  const icon = msg?.kind === 'success' ? 'checkmark-circle' : msg?.kind === 'error' ? 'alert-circle' : 'information-circle';
  const tint = msg?.kind === 'success' ? colors.success : msg?.kind === 'error' ? colors.danger : colors.primary;
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <Animated.View
          pointerEvents="none"
          style={[styles.wrap, { top: insets.top + 10, opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-20, 0] }) }] }]}
        >
          <View style={[styles.toast, { borderLeftColor: tint }]} testID="toast">
            <Ionicons name={icon} size={20} color={tint} />
            <Text style={styles.text}>{msg.text}</Text>
          </View>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 1000 },
  toast: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, paddingHorizontal: 14,
    paddingVertical: 12, borderRadius: radius.md, borderLeftWidth: 4, maxWidth: 520, width: '100%', ...shadow.card, elevation: 6,
  },
  text: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '500' },
});
