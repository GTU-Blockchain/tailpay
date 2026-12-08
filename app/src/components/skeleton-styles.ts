import { StyleSheet } from 'react-native'

/** Shared minimal clean styles for the Tap & Swap Pay skeleton screens. */
export const skeletonStyles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeGreen: {
    backgroundColor: '#dff5e5',
  },
  badgeRed: {
    backgroundColor: '#fde4e2',
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  badgeTextGreen: {
    color: '#145a28',
  },
  badgeTextRed: {
    color: '#9e1c15',
  },
  badgeTextYellow: {
    color: '#805300',
  },
  badgeYellow: {
    backgroundColor: '#fef3d6',
  },
  buttonDisabled: {
    backgroundColor: '#a3a3a3',
  },
  buttonPrimary: {
    alignItems: 'center',
    backgroundColor: '#111827',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonPrimaryText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  buttonSecondary: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderColor: '#d1d5db',
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  buttonSecondaryText: {
    color: '#111827',
    fontSize: 14,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#ffffff',
    borderColor: '#e5e7eb',
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
    padding: 14,
  },
  cardHighlight: {
    backgroundColor: '#f0fdf4',
    borderColor: '#86efac',
  },
  cardLocked: {
    backgroundColor: '#f9fafb',
    opacity: 0.72,
  },
  container: {
    backgroundColor: '#f8fafc',
    flex: 1,
  },
  content: {
    gap: 14,
    padding: 16,
  },
  errorText: {
    color: '#b3261e',
    fontSize: 13,
  },
  input: {
    backgroundColor: '#ffffff',
    borderColor: '#d1d5db',
    borderRadius: 8,
    borderWidth: 1,
    color: '#111827',
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  label: {
    color: '#374151',
    fontSize: 13,
    fontWeight: '600',
  },
  mono: {
    color: '#111827',
    fontFamily: 'monospace',
    fontSize: 12,
  },
  muted: {
    color: '#6b7280',
    fontSize: 13,
  },
  rowBetween: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    color: '#111827',
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    color: '#4b5563',
    fontSize: 14,
  },
  title: {
    color: '#111827',
    fontSize: 22,
    fontWeight: '700',
  },
})
