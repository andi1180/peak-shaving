import { Image, Text, View } from '@react-pdf/renderer'

import { PRINT_COMPANY } from '@/lib/company'

import {
  BRIEF_CONTENT_WIDTH,
  fitText,
  FOOT_PT,
  GRID,
  linesOf,
  MARGIN,
  muted,
  PAGE_H,
  SMALL_PT,
} from './customer-brief-style'
import { PDF_COLORS } from './theme'

/** Seitengerüst von Kurzfassung und Bericht: Kopf, Fuss, Platz dazwischen und wie Blöcke wachsen. */

export const BRIEF_EMBLEM_SRC = '/brand/coolin-emblem.png'

// ── Seite: Kopf, Inhalt, Fuss ───────────────────────────────────────────────────────────────────

const HEADER_TOP = 24
const HEADER_H = 29
export const CONTENT_TOP = 71
/** Trennlinie über der Firmenzeile. */
const FOOT_RULE_Y = 803
const FOOT_LINE = FOOT_PT * 1.35
const FOOT_GAP = 7
/** Abstand zwischen dem letzten Block und den Fussnoten. */
export const FOOT_CLEARANCE = 10

const footLines = (lines: string[]) =>
  linesOf(lines.join(' '), FOOT_PT, BRIEF_CONTENT_WIDTH) * FOOT_LINE
export const contentBottom = (lines: string[]) =>
  FOOT_RULE_Y - FOOT_GAP - footLines(lines) - FOOT_CLEARANCE
export const available = (lines: string[]) => contentBottom(lines) - CONTENT_TOP

/**
 * Masse der Reihe nach auf `goal` wachsen lassen, bis die Seite `limit` erreicht; ändert `sp`.
 */
export function growSpacing<S extends Record<string, number>>({
  sp,
  goal,
  min,
  keys,
  limit,
  heightOf,
}: {
  sp: S
  goal: S
  min: S
  keys: (keyof S)[]
  limit: number
  heightOf: (sp: S) => number
}): void {
  for (const key of keys) {
    if (sp[key]! >= goal[key]!) continue
    const before = heightOf(sp)
    const full = heightOf({ ...sp, [key]: goal[key] })
    if (before >= limit) return
    // Die Höhe wächst linear mit jedem Mass, solange es überhaupt wirkt.
    const share = full > before ? Math.min(1, (limit - before) / (full - before)) : 1
    sp[key] = (sp[key]! + (goal[key]! - sp[key]!) * share) as S[keyof S]
    // Ein Rückfluss kleiner als die Kennzahlen daneben wirkt erst ab deren Höhe.
    if (heightOf(sp) > limit) sp[key] = min[key]
  }
}

// ── Kopf und Fuss ───────────────────────────────────────────────────────────────────────────────

const HEADER_PT = SMALL_PT

export function Header({ right, emblem }: { right: string; emblem: string }) {
  return (
    <View
      style={{
        position: 'absolute',
        top: HEADER_TOP,
        left: MARGIN,
        right: MARGIN,
        height: HEADER_H,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 6,
        borderBottomWidth: 1.5,
        borderBottomColor: PDF_COLORS.accent,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Image src={emblem} style={{ width: 21, height: 21, marginRight: 7 }} />
        <Text style={{ fontSize: 12, lineHeight: 1.2, fontWeight: 700, color: PDF_COLORS.text }}>
          COOLiN <Text style={{ color: PDF_COLORS.accent }}>ENERGY</Text>
        </Text>
      </View>
      <Text style={{ fontSize: HEADER_PT, lineHeight: 1.2, color: muted }}>
        {fitText(right, BRIEF_CONTENT_WIDTH - 150, HEADER_PT)}
      </Text>
    </View>
  )
}

/**
 * Seitenzahl der Fusszeile: vorab bekannt, oder beim Rendern gezählt (die Seite steht in einem Dokument,
 * dessen Länge erst dort feststeht) und an `onTotalPages` gemeldet.
 */
export type PageNumbering =
  { page: number; total: number } | { onTotalPages: (totalPages: number) => void }

const pageText = (page: number, total: number) =>
  `${PRINT_COMPANY.web} · Seite ${page} von ${total}`

export function Footer({ lines, numbering }: { lines: string[]; numbering: PageNumbering }) {
  const small = { fontSize: FOOT_PT, lineHeight: 1.35, color: muted }
  return (
    <View
      fixed
      style={{
        position: 'absolute',
        left: MARGIN,
        right: MARGIN,
        bottom: PAGE_H - FOOT_RULE_Y - 6 - FOOT_LINE,
      }}
    >
      <Text style={{ ...small, marginBottom: FOOT_GAP }}>{lines.join(' ')}</Text>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          borderTopWidth: 0.8,
          borderTopColor: GRID,
          paddingTop: 5,
        }}
      >
        <Text style={small}>
          {`${PRINT_COMPANY.name} · ${PRINT_COMPANY.street} · ${PRINT_COMPANY.city}`}
        </Text>
        {'onTotalPages' in numbering ? (
          // Ohne `lineHeight`: Mit ihm erscheint ein Text mit `render` in react-pdf nicht.
          <Text
            style={{ fontSize: FOOT_PT, color: muted }}
            render={({ pageNumber, totalPages }) => {
              numbering.onTotalPages(totalPages)
              return pageText(pageNumber, totalPages)
            }}
          />
        ) : (
          <Text style={small}>{pageText(numbering.page, numbering.total)}</Text>
        )}
      </View>
    </View>
  )
}
