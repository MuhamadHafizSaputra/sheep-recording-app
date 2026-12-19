import React from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { theme } from '../theme';

interface IconProps {
  size?: number;
  color?: string;
}

export function SheepIcon({ size = 24, color = theme.colors.primary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7.5 16.5H16.5C18.7 16.5 20.5 14.7 20.5 12.5C20.5 10.6 19.2 9.1 17.5 8.7C17 6.6 15.1 5 12.8 5C11.4 5 10.1 5.6 9.3 6.6C8.8 6.4 8.3 6.3 7.8 6.3C5.7 6.3 4 8 4 10.1C4 10.5 4.1 10.9 4.2 11.3C3.5 11.9 3 12.8 3 13.8C3 15.3 4.2 16.5 5.7 16.5H7.5Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M8.5 16.5V19.5M15.5 16.5V19.5" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Circle cx={10} cy={12} r={0.9} fill={color} />
      <Circle cx={14} cy={12} r={0.9} fill={color} />
    </Svg>
  );
}

export function HomeIcon({ size = 22, color = theme.colors.primary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 10.5L12 4L20 10.5V19C20 19.55 19.55 20 19 20H15V14.5H9V20H5C4.45 20 4 19.55 4 19V10.5Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function UserIcon({ size = 22, color = theme.colors.primary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={8} r={4} stroke={color} strokeWidth={1.8} />
      <Path
        d="M5 19.5C5 16.2 8.1 14 12 14C15.9 14 19 16.2 19 19.5"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function SearchIcon({ size = 18, color = theme.colors.muted }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={11} cy={11} r={7} stroke={color} strokeWidth={2} />
      <Line x1={16.5} y1={16.5} x2={21} y2={21} stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

export function PlusIcon({ size = 24, color = theme.colors.white }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={12} y1={5} x2={12} y2={19} stroke={color} strokeWidth={2.4} strokeLinecap="round" />
      <Line x1={5} y1={12} x2={19} y2={12} stroke={color} strokeWidth={2.4} strokeLinecap="round" />
    </Svg>
  );
}

export function ChevronRightIcon({ size = 18, color = theme.colors.muted }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 6L15 12L9 18" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ArrowLeftIcon({ size = 22, color = theme.colors.white }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 6L9 12L15 18"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function TagIcon({ size = 18, color = theme.colors.primary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 12.6V5H11.6L20 13.4L12.4 21L4 12.6Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Circle cx={8.5} cy={9.5} r={1.3} fill={color} />
    </Svg>
  );
}

export function ScaleIcon({ size = 20, color = theme.colors.primary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={4} width={18} height={16} rx={3} stroke={color} strokeWidth={1.8} />
      <Path d="M8 10A4 4 0 0 1 16 10" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={12} y1={10} x2={14.5} y2={7.5} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={8} y1={15.5} x2={16} y2={15.5} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

export function AlertIcon({ size = 18, color = theme.colors.warning }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 4L21 20H3L12 4Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Line x1={12} y1={10} x2={12} y2={14} stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Circle cx={12} cy={17} r={1} fill={color} />
    </Svg>
  );
}

export function CheckCircleIcon({ size = 18, color = theme.colors.primary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={1.8} />
      <Path
        d="M8.5 12.2L10.8 14.5L15.8 9.5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CloseIcon({ size = 20, color = theme.colors.text }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={6} y1={6} x2={18} y2={18} stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Line x1={18} y1={6} x2={6} y2={18} stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}
