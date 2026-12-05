import { radii, spacing, type as textType } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'

export const zgfaAccountStylesSheet = themedStyleSheet((colors) => ({
  fill: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.lg
  },
  loadingWrap: { paddingVertical: spacing.xl, alignItems: 'center' },
  card: {
    backgroundColor: colors.bgPanel,
    borderRadius: radii.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg
  },
  brandText: { flex: 1 },
  title: { ...textType.detailTitle, color: colors.textPrimary },
  subtitle: { ...textType.footnote, color: colors.textSecondary, marginTop: 2 },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: colors.bgRaised,
    borderRadius: radii.control,
    padding: 3,
    marginBottom: spacing.md
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radii.control - 2
  },
  segmentBtnActive: { backgroundColor: colors.bgPanel },
  segmentText: { ...textType.buttonCompact, color: colors.textSecondary },
  segmentTextActive: { color: colors.textPrimary },
  label: {
    ...textType.sectionHeader,
    color: colors.textSecondary,
    marginBottom: 6,
    marginTop: spacing.sm
  },
  input: {
    ...textType.field,
    backgroundColor: colors.bgRaised,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.control,
    color: colors.textPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 10
  },
  smsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  smsInput: { flex: 1 },
  smsBtn: {
    backgroundColor: colors.bgRaised,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: 12
  },
  disabledBtn: { opacity: 0.55 },
  smsBtnText: { ...textType.buttonCompact, color: colors.textPrimary },
  submitWrap: { marginTop: spacing.lg },
  errorText: { ...textType.footnote, color: colors.statusRed, marginTop: spacing.sm },
  infoText: { ...textType.footnote, color: colors.agentDone, marginTop: spacing.sm },
  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.separator
  },
  accountActions: { flexDirection: 'row', gap: spacing.xs },
  iconChip: {
    width: 34,
    height: 34,
    borderRadius: radii.control,
    backgroundColor: colors.bgRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  connectingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.sm + 2,
    borderRadius: radii.control,
    backgroundColor: colors.bgRaised
  },
  connectingText: { ...textType.footnote, color: colors.textPrimary, flex: 1 },
  emptyHostsBox: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    gap: spacing.xs
  },
  emptyHostsTitle: { ...textType.emptyTitle, color: colors.textPrimary, marginTop: spacing.xs },
  emptyHostsSub: { ...textType.footnote, color: colors.textSecondary, textAlign: 'center' },
  hostList: { marginTop: spacing.md, gap: spacing.sm },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    backgroundColor: colors.bgRaised,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4
  },
  statusDot: { width: 9, height: 9, borderRadius: radii.pill },
  statusDotOnline: { backgroundColor: colors.agentDone },
  statusDotOffline: { backgroundColor: colors.textMuted },
  hostInfo: { flex: 1 },
  hostName: { ...textType.rowTitle, color: colors.textPrimary, fontWeight: '600' },
  hostSub: { ...textType.rowSubtitle, color: colors.textSecondary, marginTop: 2 },
  connectBadge: { ...textType.buttonCompact, color: colors.accentBlue },
  upgradeBadge: { ...textType.buttonCompact, color: colors.statusAmberText },
  fallbackSection: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xs },
  fallbackHint: { ...textType.meta, color: colors.textMuted },
  fallbackRow: { flexDirection: 'row', gap: spacing.sm },
  fallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.control,
    backgroundColor: colors.bgPanel,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  fallbackBtnText: { ...textType.buttonCompact, color: colors.textSecondary }
}))
