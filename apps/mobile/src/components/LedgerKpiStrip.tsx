import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Colors, Spacing, Typography } from '../theme/tokens';
import { LedgerCard } from './LedgerCard';

export interface KpiCell {
  key: string;
  label: string;
  value: string | number;
  tone?: string;
}

export function LedgerKpiStrip({
  items,
  selectedKey,
  onSelect,
}: {
  items: KpiCell[];
  selectedKey?: string;
  onSelect?: (key: string) => void;
}) {
  return (
    <LedgerCard padded={false} style={styles.container}>
      <View style={styles.row}>
        {items.map((item, idx) => {
          const isSelected = selectedKey === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => onSelect?.(item.key)}
              style={[
                styles.cell,
                idx > 0 && styles.dividerLeft,
                isSelected && styles.selectedCell,
              ]}
            >
              <Text style={Typography.micro} numberOfLines={1}>
                {item.label}
              </Text>
              <Text
                style={[
                  styles.value,
                  item.tone ? { color: item.tone } : undefined,
                ]}
              >
                {item.value}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </LedgerCard>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
  },
  cell: {
    flex: 1,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 62,
  },
  dividerLeft: {
    borderLeftWidth: 1,
    borderLeftColor: Colors.divider,
  },
  selectedCell: {
    backgroundColor: Colors.brandSoft,
  },
  value: {
    marginTop: 4,
    fontSize: 19,
    fontWeight: '700',
    color: Colors.inkPrimary,
    fontVariant: ['tabular-nums'],
  },
});
