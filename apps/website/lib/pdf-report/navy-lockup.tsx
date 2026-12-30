import { Image, Text, View } from '@react-pdf/renderer'

import { PRINT_COMPANY } from '@/lib/company'

import { PDF_COLORS, PDF_TYPE } from './theme'

/**
 * Die Wortmarke auf den navyfarbenen Seiten (Deckblatt und Schlussseite) von vollem Report und Bericht.
 *
 * Das Emblem sitzt auf einer weissen Kachel: seine eigene Fläche hat fast dieselbe Farbe wie `navy`,
 * direkt aufgelegt löste sich die Kontur auf.
 */
const SIZES = {
  large: { tile: 64, radius: 12, padding: 7, gap: 14, wordmark: 17 },
  small: { tile: 44, radius: 8, padding: 4.8, gap: 12, wordmark: 16 },
} as const

export function NavyLockup({
  size = 'large',
  tagline,
  emblem = '/brand/coolin-emblem.png',
}: {
  size?: keyof typeof SIZES
  /** Unterzeile unter dem Schriftzug; ohne sie steht nur die Marke. */
  tagline?: string
  /** Bildquelle des Emblems; ausserhalb des Browsers ein Dateipfad. */
  emblem?: string
}) {
  const s = SIZES[size]
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: s.gap }}>
      <View
        style={{
          width: s.tile,
          height: s.tile,
          backgroundColor: PDF_COLORS.onNavy,
          borderRadius: s.radius,
          padding: s.padding,
        }}
      >
        <Image src={emblem} style={{ width: '100%', height: '100%' }} />
      </View>
      <View>
        <Text
          style={{
            fontSize: s.wordmark,
            lineHeight: PDF_TYPE.lineHeight,
            fontWeight: 700,
            color: PDF_COLORS.onNavy,
            letterSpacing: size === 'large' ? 1.6 : 0.6,
          }}
        >
          {PRINT_COMPANY.name}
        </Text>
        {tagline && (
          <Text
            style={{
              marginTop: 3,
              fontSize: PDF_TYPE.small,
              lineHeight: PDF_TYPE.lineHeight,
              color: PDF_COLORS.onNavyMuted,
              letterSpacing: 0.6,
            }}
          >
            {tagline}
          </Text>
        )}
      </View>
    </View>
  )
}
