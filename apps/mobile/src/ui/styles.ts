import { Platform, StyleSheet } from 'react-native';

/**
 * The app's look, taken from its icon: a clear sky blue on a pale blue page, with frosted-glass
 * cards (translucent white with a bright rim) and soft translucent tints behind icons. Warm accents
 * still mark what needs attention.
 */
export const colors = {
  ink: '#0f2440',
  mute: '#5f7390',
  line: 'rgba(110,160,220,0.28)',
  bg: '#eaf4fe',
  /** Frosted glass: the page's blue shows through a little. */
  card: 'rgba(255,255,255,0.74)',
  /** The bright rim round a glass card. */
  glassEdge: 'rgba(255,255,255,0.95)',
  accent: '#1273de',
  accentDark: '#0a58b5',
  accentSoft: 'rgba(18,115,222,0.12)',
  warn: '#b45309',
  warnSoft: 'rgba(245,158,11,0.15)',
  bad: '#d22c45',
  badSoft: 'rgba(225,29,72,0.10)',
  /** To buy and Locations: cyan, so they stand apart from the brand blue. */
  blue: '#0891b2',
  blueSoft: 'rgba(8,145,178,0.13)',
  purple: '#7c4dff',
  purpleSoft: 'rgba(124,77,255,0.12)',
  amber: '#d97706',
  amberSoft: 'rgba(217,119,6,0.13)',
  rose: '#e11d48',
  roseSoft: 'rgba(225,29,72,0.11)',
};

/** The brand gradient for headers, deep to light like the icon. */
export const brandGradient = ['#0a5fcc', '#2a86ec', '#64b2f8'] as const;

/** The page behind the main tabs: a soft wash of blue the glass cards sit on. */
export const pageGradient = ['#d9eafd', '#ecf5ff', '#f5f9ff'] as const;

/**
 * The edge of a glass card. Android draws an elevation shadow through a translucent view as a grey
 * smudge, so glass gets a bright rim there instead; elsewhere also a faint blue shadow.
 */
export const shadow = Platform.select({
  android: { borderWidth: 1, borderColor: colors.glassEdge },
  default: {
    borderWidth: 1,
    borderColor: colors.glassEdge,
    shadowColor: '#1b5fae',
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
});

/** A lifted, solid control (the primary button): a soft blue glow. */
export const lift = Platform.select({
  android: { elevation: 4, shadowColor: '#1273de' },
  default: { shadowColor: '#1273de', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
});

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 16, gap: 14 },
  /**
   * A ScrollView's content. Not `screen`: `flex: 1` there pins the content to the screen's height,
   * and Android then clips what doesn't fit instead of scrolling it.
   */
  scroll: { flexGrow: 1, backgroundColor: colors.bg, padding: 16, paddingBottom: 32, gap: 14 },
  /** A main tab's content: see-through, so the tabs' blue wash shows behind the glass cards. */
  tabScreen: { flexGrow: 1, backgroundColor: 'transparent', padding: 16, paddingBottom: 32, gap: 14 },
  centered: { flex: 1, backgroundColor: colors.bg, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 12 },
  title: { fontSize: 26, fontWeight: '800', color: colors.ink, letterSpacing: -0.3 },
  body: { fontSize: 15, color: colors.ink, lineHeight: 21 },
  mute: { fontSize: 14, color: colors.mute, lineHeight: 20 },
  label: { fontSize: 13, color: colors.mute, marginBottom: 4, fontWeight: '600' },
  input: {
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    padding: 12,
    fontSize: 17,
    color: colors.ink,
  },
  primary: { backgroundColor: colors.accent, borderRadius: 16, paddingVertical: 15, alignItems: 'center', ...lift },
  primaryText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  secondary: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
  },
  secondaryText: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  card: { backgroundColor: colors.card, borderRadius: 20, padding: 16, ...shadow },
  note: { backgroundColor: colors.warnSoft, borderRadius: 14, padding: 12 },
  noteText: { color: colors.warn, fontSize: 15, lineHeight: 21 },
  error: { backgroundColor: colors.badSoft, borderRadius: 14, padding: 12 },
  errorText: { color: colors.bad, fontSize: 15, lineHeight: 21 },
});
