// AIRA design system — white surfaces, professional blue accents.
export const colors = {
  primary: '#1E5EFF',
  primaryDark: '#1747C8',
  primarySoft: '#EAF0FF',
  primaryGradient: ['#1E5EFF', '#3B82F6'] as const,
  navy: '#0B1B3F',
  bg: '#F5F7FB',
  surface: '#FFFFFF',
  border: '#E4E8F0',
  text: '#0F172A',
  textMuted: '#64748B',
  textFaint: '#94A3B8',
  success: '#12B76A',
  successSoft: '#E7F8EF',
  warning: '#F79009',
  warningSoft: '#FEF3E2',
  danger: '#F04438',
  dangerSoft: '#FEECEB',
  info: '#0BA5EC',
  infoSoft: '#E6F6FE',
  purple: '#7A5AF8',
  purpleSoft: '#F0EDFF',
  white: '#FFFFFF',
  overlay: 'rgba(15,23,42,0.45)',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };
export const radius = { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 };

export const font = {
  h1: { fontSize: 26, fontWeight: '800' as const, color: colors.text, letterSpacing: -0.4 },
  h2: { fontSize: 20, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.2 },
  h3: { fontSize: 16, fontWeight: '700' as const, color: colors.text },
  body: { fontSize: 14, color: colors.text },
  small: { fontSize: 12, color: colors.textMuted },
  label: { fontSize: 13, fontWeight: '600' as const, color: colors.text },
};

export const shadow = {
  card: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
};

export const statusColor: Record<string, { fg: string; bg: string; label: string }> = {
  present: { fg: colors.success, bg: colors.successSoft, label: 'Present' },
  late: { fg: colors.warning, bg: colors.warningSoft, label: 'Late' },
  absent: { fg: colors.danger, bg: colors.dangerSoft, label: 'Absent' },
  excused: { fg: colors.info, bg: colors.infoSoft, label: 'Excused' },
  unmarked: { fg: colors.textMuted, bg: colors.bg, label: 'Not marked' },
  pending: { fg: colors.warning, bg: colors.warningSoft, label: 'Pending' },
  approved: { fg: colors.success, bg: colors.successSoft, label: 'Approved' },
  rejected: { fg: colors.danger, bg: colors.dangerSoft, label: 'Rejected' },
  active: { fg: colors.success, bg: colors.successSoft, label: 'Active' },
  disabled: { fg: colors.danger, bg: colors.dangerSoft, label: 'Disabled' },
  high: { fg: colors.danger, bg: colors.dangerSoft, label: 'High risk' },
  medium: { fg: colors.warning, bg: colors.warningSoft, label: 'Medium risk' },
  low: { fg: colors.success, bg: colors.successSoft, label: 'Low risk' },
  insufficient_data: { fg: colors.textMuted, bg: colors.bg, label: 'Not enough data' },
  open: { fg: colors.success, bg: colors.successSoft, label: 'Live' },
  closed: { fg: colors.textMuted, bg: colors.bg, label: 'Closed' },
};

export const methodLabel: Record<string, string> = {
  face_group: 'AI class photo',
  face_self: 'Face check-in',
  manual: 'Manual',
  auto_absent: 'Auto (session closed)',
  leave: 'Approved leave',
};

export const pctColor = (p: number | null | undefined, threshold = 75) =>
  p == null ? colors.textFaint : p >= threshold ? colors.success : p >= threshold - 10 ? colors.warning : colors.danger;
