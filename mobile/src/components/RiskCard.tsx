import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RiskPrediction } from '../api/types';
import { colors, font, radius, spacing, statusColor } from '../theme';
import { Badge, Card, ProgressBar } from './ui';

/** Displays an AI risk prediction together with model provenance. */
export function RiskCard({ risk, compact }: { risk: RiskPrediction; compact?: boolean }) {
  const c = statusColor[risk.risk_level];
  return (
    <Card testID="risk-card">
      <View style={styles.top}>
        <View style={[styles.icon, { backgroundColor: c.bg }]}>
          <Ionicons name="sparkles" size={18} color={c.fg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={font.h3}>AI attendance-risk insight</Text>
          <Text style={font.small}>Probability of finishing the term below the threshold</Text>
        </View>
        <Badge status={risk.risk_level} />
      </View>
      {risk.risk_score != null ? (
        <View style={{ marginTop: spacing.md }}>
          <View style={styles.scoreRow}>
            <Text style={[styles.score, { color: c.fg }]}>{Math.round(risk.risk_score * 100)}%</Text>
            <Text style={font.small}>predicted risk</Text>
          </View>
          <ProgressBar value={risk.risk_score * 100} color={c.fg} />
        </View>
      ) : (
        <Text style={[font.small, { marginTop: spacing.md }]}>At least 3 recorded sessions are needed before a prediction can be made.</Text>
      )}
      {!compact && risk.factors.length > 0 && (
        <View style={{ marginTop: spacing.md }}>
          <Text style={[font.label, { marginBottom: 6 }]}>Main contributing factors</Text>
          {risk.factors.map((f) => (
            <View key={f.feature} style={styles.factor}>
              <Ionicons name="trending-down" size={14} color={colors.danger} />
              <Text style={[font.small, { flex: 1, color: colors.text }]}>{f.message}</Text>
              <Text style={[font.small, { fontWeight: '700' }]}>+{Math.round(f.impact * 100)}%</Text>
            </View>
          ))}
        </View>
      )}
      <View style={[styles.prov, risk.is_mock && { backgroundColor: colors.warningSoft }]}>
        <Text style={styles.provText} testID="risk-provenance">
          {risk.is_mock
            ? 'Simulated in mock mode — no ML model was run.'
            : `Model ${risk.model_version} · trained on ${risk.training_data}`}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 6 },
  score: { fontSize: 28, fontWeight: '800' },
  factor: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  prov: { marginTop: spacing.md, backgroundColor: colors.bg, borderRadius: radius.sm, padding: 8 },
  provText: { fontSize: 11, color: colors.textMuted },
});
