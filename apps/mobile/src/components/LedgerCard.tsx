import React from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { Colors, Radii, Spacing } from '../theme/tokens';

interface LedgerCardProps extends ViewProps {
  padded?: boolean;
  subtle?: boolean;
}

export function LedgerCard({ padded = true, subtle = false, style, children, ...rest }: LedgerCardProps) {
  return (
    <View
      style={[
        styles.card,
        subtle && styles.subtle,
        padded && styles.padded,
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
    backgroundColor: Colors.surface,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  subtle: {
    backgroundColor: Colors.surfaceSubtle,
  },
  padded: {
    padding: Spacing.lg,
  },
});
