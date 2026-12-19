/**
 * Grafik bobot individual (react-native-svg) yang kontinu lintas penggantian tag RFID (PR-07).
 * Titik diurutkan secara kronologis berdasarkan measured_at.
 */
import React, { useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { formatDecimalId, formatFarmShortDate } from '../lib/format';
import type { OfficialWeightDto } from '../lib/types';
import { theme } from '../theme';

interface WeightChartProps {
  weights: OfficialWeightDto[];
  timeZone: string;
}

const CHART_HEIGHT = 210;
const PAD_TOP = 24;
const PAD_BOTTOM = 36;
const PAD_LEFT = 46;
const PAD_RIGHT = 20;

export function WeightChart({ weights, timeZone }: WeightChartProps) {
  const [width, setWidth] = useState(320);

  const sorted = useMemo(
    () =>
      [...weights].sort(
        (a, b) => Date.parse(a.measured_at) - Date.parse(b.measured_at)
      ),
    [weights]
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.floor(event.nativeEvent.layout.width);
    if (nextWidth > 120) {
      setWidth(nextWidth);
    }
  };

  if (sorted.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.emptyTitle}>Belum ada bobot resmi</Text>
        <Text style={styles.emptySubtitle}>
          Grafik akan tampil otomatis setelah hasil timbang resmi tersimpan.
        </Text>
      </View>
    );
  }

  const innerWidth = Math.max(width - PAD_LEFT - PAD_RIGHT, 80);
  const innerHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const minRaw = Math.min(...sorted.map((w) => w.weight_kg));
  const maxRaw = Math.max(...sorted.map((w) => w.weight_kg));
  const span = Math.max(maxRaw - minRaw, 1);
  const yMin = Math.max(0, Math.floor((minRaw - span * 0.25) * 2) / 2);
  const yMax = Math.ceil((maxRaw + span * 0.25) * 2) / 2;
  const yRange = Math.max(yMax - yMin, 1);

  const times = sorted.map((w) => Date.parse(w.measured_at));
  const minTime = times[0];
  const maxTime = times[times.length - 1];
  const timeRange = maxTime - minTime;

  const points = sorted.map((item, idx) => {
    const x =
      sorted.length === 1
        ? PAD_LEFT + innerWidth / 2
        : timeRange > 0
          ? PAD_LEFT + ((times[idx] - minTime) / timeRange) * innerWidth
          : PAD_LEFT + (idx / (sorted.length - 1)) * innerWidth;
    const y = PAD_TOP + ((yMax - item.weight_kg) / yRange) * innerHeight;
    return { item, x, y };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(PAD_TOP + innerHeight).toFixed(1)} L ${points[0].x.toFixed(1)} ${(PAD_TOP + innerHeight).toFixed(1)} Z`
      : '';

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];

  const hasTagSwap = sorted.some(
    (item, idx) => idx > 0 && item.assignment_id !== sorted[idx - 1].assignment_id
  );

  // Pilih maksimal 4 label tanggal agar tidak saling bertumpuk
  const xLabelIndices = useMemo(() => {
    if (sorted.length <= 3) return sorted.map((_, idx) => idx);
    const mid = Math.floor((sorted.length - 1) / 2);
    return [0, mid, sorted.length - 1];
  }, [sorted]);

  return (
    <View onLayout={handleLayout} style={styles.container}>
      <Svg width={width} height={CHART_HEIGHT}>
        {/* Garis grid horizontal */}
        {yTicks.map((tick, idx) => {
          const y = PAD_TOP + ((yMax - tick) / yRange) * innerHeight;
          return (
            <React.Fragment key={`y-${idx}`}>
              <Line
                x1={PAD_LEFT}
                y1={y}
                x2={width - PAD_RIGHT}
                y2={y}
                stroke={theme.colors.border}
                strokeWidth={1}
                strokeDasharray="4,4"
              />
              <SvgText
                x={PAD_LEFT - 8}
                y={y + 4}
                fill={theme.colors.muted}
                fontSize={11}
                textAnchor="end"
              >
                {formatDecimalId(tick, 1)}
              </SvgText>
            </React.Fragment>
          );
        })}

        {/* Garis vertikal halus pada pergantian tag RFID */}
        {points.map((pt, idx) => {
          if (idx === 0) return null;
          if (pt.item.assignment_id === points[idx - 1].item.assignment_id) return null;
          const midX = (pt.x + points[idx - 1].x) / 2;
          return (
            <Line
              key={`swap-${pt.item.pass_id}`}
              x1={midX}
              y1={PAD_TOP}
              x2={midX}
              y2={PAD_TOP + innerHeight}
              stroke={theme.colors.warning}
              strokeWidth={1.2}
              strokeDasharray="3,4"
            />
          );
        })}

        {/* Area lembut di bawah kurva */}
        {areaPath ? <Path d={areaPath} fill="rgba(29, 99, 72, 0.10)" /> : null}

        {/* Garis utama grafik */}
        {points.length > 1 ? (
          <Path
            d={linePath}
            stroke={theme.colors.secondary}
            strokeWidth={2.6}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Titik bobot resmi & label nilai untuk titik terbatas */}
        {points.map((pt, idx) => {
          const isLatest = idx === points.length - 1;
          const showLabel = sorted.length <= 5 || idx === 0 || isLatest;
          return (
            <React.Fragment key={pt.item.pass_id}>
              <Circle
                cx={pt.x}
                cy={pt.y}
                r={isLatest ? 6 : 4.5}
                fill={isLatest ? theme.colors.primary : theme.colors.white}
                stroke={theme.colors.primary}
                strokeWidth={2.2}
              />
              {showLabel ? (
                <SvgText
                  x={pt.x}
                  y={Math.max(pt.y - 10, 12)}
                  fill={theme.colors.text}
                  fontSize={11}
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {formatDecimalId(pt.item.weight_kg, 1)}
                </SvgText>
              ) : null}
            </React.Fragment>
          );
        })}

        {/* Label sumbu X (tanggal ukur) */}
        {xLabelIndices.map((idx) => {
          const pt = points[idx];
          if (!pt) return null;
          return (
            <SvgText
              key={`x-${idx}`}
              x={pt.x}
              y={CHART_HEIGHT - 12}
              fill={theme.colors.muted}
              fontSize={11}
              textAnchor={
                idx === 0 && sorted.length > 1
                  ? 'start'
                  : idx === sorted.length - 1 && sorted.length > 1
                    ? 'end'
                    : 'middle'
              }
            >
              {formatFarmShortDate(pt.item.measured_at, timeZone)}
            </SvgText>
          );
        })}
      </Svg>
      <View style={styles.legendRow}>
        <Text style={styles.legendText}>Satuan sumbu tegak: kg • Urut waktu pengukuran</Text>
        {hasTagSwap ? (
          <View style={styles.swapLegend}>
            <View style={styles.swapLineSwatch} />
            <Text style={styles.swapLegendText}>Batas ganti tag RFID</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingVertical: theme.spacing.sm,
  },
  emptyWrap: {
    paddingVertical: 28,
    paddingHorizontal: theme.spacing.lg,
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13,
    color: theme.colors.muted,
    textAlign: 'center',
  },
  legendRow: {
    marginTop: 2,
    paddingHorizontal: 4,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendText: {
    fontSize: 11,
    color: theme.colors.muted,
  },
  swapLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swapLineSwatch: {
    width: 14,
    height: 2,
    backgroundColor: theme.colors.warning,
  },
  swapLegendText: {
    fontSize: 11,
    color: theme.colors.warning,
    fontWeight: '600',
  },
});
