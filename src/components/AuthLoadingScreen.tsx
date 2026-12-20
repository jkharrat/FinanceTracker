import React, { useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  withDelay,
  useReducedMotion,
  Easing,
} from 'react-native-reanimated';
import { useColors } from '../context/ThemeContext';
import { ThemeColors } from '../constants/colors';
import { Type } from '../constants/theme';

/**
 * Shown while a saved sign-in is being restored, in place of the login form.
 * The caption waits a moment before appearing so a quick restore is just a
 * brief logo, not a flash of text.
 */
export function AuthLoadingScreen({ message = 'Signing you in…' }: { message?: string }) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(0);
  const caption = useSharedValue(0);

  useEffect(() => {
    caption.value = withDelay(400, withTiming(1, { duration: 300 }));
    if (reducedMotion) return;
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 900, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
    );
  }, [reducedMotion, pulse, caption]);

  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * 0.06 }],
  }));
  const captionStyle = useAnimatedStyle(() => ({
    opacity: caption.value,
  }));

  return (
    <View style={styles.container} accessibilityRole="progressbar" accessibilityLabel={message}>
      <Animated.Image
        source={require('../../assets/logo-mark.png')}
        style={[styles.logo, logoStyle]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      <Animated.View style={[styles.captionRow, captionStyle]}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.caption}>{message}</Text>
      </Animated.View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.background,
    },
    logo: {
      width: 88,
      height: 88,
      marginBottom: 24,
    },
    captionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    caption: {
      ...Type.bodyStrong,
      color: colors.textSecondary,
    },
  });
