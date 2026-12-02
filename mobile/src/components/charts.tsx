import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { colors, pctColor } from '../theme';

/** Circular percentage ring. */
export function ProgressRing({ pct, size = 120, stroke = 12, label, threshold = 75, color, textColor = colors.text, trackColor = colors.border }: {
  pct: number | null; size?: number; stroke?: number; label?: string; threshold?: number; color?: string; textColor?: string; trackColor?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct ?? 0));
  const tint = color ?? pctColor(pct, threshold);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={trackColor} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={tint} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${(c * v) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Text style={{ fontSize: size * 0.22, fontWeight: '800', color: textColor }}>{pct == null ? '—' : `${Math.round(pct)}%`}</Text>
      {!!label && <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>{label}</Text>}
    </View>
  );
}

/** Vertical bar chart with an optional threshold line. */
export function BarChart({ data, height = 160, threshold, max = 100 }: {
  data: { label: string; value: number | null; color?: string }[]; height?: number; threshold?: number; max?: number;
}) {
  const [w, setW] = React.useState(300);
  const padL = 28, padB = 22, padT = 8;
  const n = Math.max(data.length, 1);
  const slot = Math.max(0, (w - padL) / n);
  const bw = Math.max(0, Math.min(28, slot * 0.6));
  const y = (v: number) => padT + (height - padT - padB) * (1 - v / max);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ width: '100%', minHeight: height }}>
      {w > padL + 20 && <Svg width={w} height={height}>
        {[0, 50, 100].map((g) => (
          <React.Fragment key={g}>
            <Line x1={padL} x2={w} y1={y(g)} y2={y(g)} stroke={colors.border} strokeDasharray="3 4" />
            <SvgText x={0} y={y(g) + 4} fontSize={10} fill={colors.textFaint}>{g}</SvgText>
          </React.Fragment>
        ))}
        {threshold != null && <Line x1={padL} x2={w} y1={y(threshold)} y2={y(threshold)} stroke={colors.danger} strokeWidth={1} strokeDasharray="5 4" />}
        {data.map((d, i) => {
          const x = padL + slot * i + (slot - bw) / 2;
          const v = d.value ?? 0;
          return (
            <React.Fragment key={i}>
              <Rect x={x} y={y(v)} width={bw} height={Math.max(0, height - padB - y(v))} rx={6} fill={d.color ?? pctColor(d.value, threshold)} />
              <SvgText x={x + bw / 2} y={height - 6} fontSize={10} fill={colors.textMuted} textAnchor="middle">{d.label}</SvgText>
            </React.Fragment>
          );
        })}
      </Svg>}
    </View>
  );
}

/** Smooth area line chart for weekly trends. */
export function LineChart({ points, height = 150, threshold, color = colors.primary }: {
  points: { label: string; value: number | null }[]; height?: number; threshold?: number; color?: string;
}) {
  const [w, setW] = React.useState(300);
  const gid = 'g' + React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const padL = 28, padB = 22, padT = 10, padR = 10;
  const pts = points.filter((p) => p.value != null) as { label: string; value: number }[];
  const x = (i: number) => padL + ((w - padL - padR) * i) / Math.max(pts.length - 1, 1);
  const y = (v: number) => padT + (height - padT - padB) * (1 - v / 100);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ');
  const area = pts.length ? `${line} L${x(pts.length - 1)},${height - padB} L${x(0)},${height - padB} Z` : '';
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ width: '100%', minHeight: height }}>
      {w > padL + padR + 20 && <Svg width={w} height={height}>
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0.25} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        {[0, 50, 100].map((g) => (
          <React.Fragment key={g}>
            <Line x1={padL} x2={w - padR} y1={y(g)} y2={y(g)} stroke={colors.border} strokeDasharray="3 4" />
            <SvgText x={0} y={y(g) + 4} fontSize={10} fill={colors.textFaint}>{g}</SvgText>
          </React.Fragment>
        ))}
        {threshold != null && <Line x1={padL} x2={w - padR} y1={y(threshold)} y2={y(threshold)} stroke={colors.danger} strokeDasharray="5 4" />}
        {!!area && <Path d={area} fill={`url(#${gid})`} />}
        {!!line && <Path d={line} stroke={color} strokeWidth={2.5} fill="none" />}
        {pts.map((p, i) => (
          <React.Fragment key={i}>
            <Circle cx={x(i)} cy={y(p.value)} r={3.5} fill={colors.white} stroke={color} strokeWidth={2} />
            <SvgText x={x(i)} y={height - 6} fontSize={10} fill={colors.textMuted} textAnchor="middle">{p.label}</SvgText>
          </React.Fragment>
        ))}
      </Svg>}
      {pts.length === 0 && <Text style={{ textAlign: 'center', color: colors.textMuted, marginTop: -height / 2 }}>No data yet</Text>}
    </View>
  );
}

/** Horizontal stacked bar (present / late / absent / excused). */
export function StackedBar({ parts, height = 10 }: { parts: { value: number; color: string }[]; height?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <View style={{ flexDirection: 'row', height, borderRadius: height, overflow: 'hidden', backgroundColor: colors.border }}>
      {parts.map((p, i) => (p.value > 0 ? <View key={i} style={{ flex: p.value / total, backgroundColor: p.color }} /> : null))}
    </View>
  );
}
