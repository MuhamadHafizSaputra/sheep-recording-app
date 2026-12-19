/**
 * Palet warna kontras tinggi (ramah kandang) & token jarak/tipografi.
 * Selaras dengan Slide 12 dan referensi visual Sheepin UIUX.
 */
export const theme = {
  colors: {
    primary: '#124532',
    primaryDark: '#0C3123',
    secondary: '#1D6348',
    mint: '#E6F2EC',
    mintStrong: '#CBE4D7',
    surface: '#F7F9F8',
    card: '#FFFFFF',
    border: '#DCE5E0',
    borderStrong: '#B9CAC1',
    text: '#10231B',
    textSecondary: '#31473E',
    muted: '#52665D',
    placeholder: '#7A8C84',
    alert: '#B42318',
    alertBg: '#FEF3F2',
    alertBorder: '#FECDCA',
    warning: '#B54708',
    warningBg: '#FFFAEB',
    warningBorder: '#FEDF89',
    info: '#175CD3',
    infoBg: '#EFF8FF',
    infoBorder: '#B2DDFF',
    white: '#FFFFFF',
    black: '#000000',
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
  },
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    pill: 999,
  },
} as const;
