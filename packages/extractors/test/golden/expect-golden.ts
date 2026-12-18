import { readFileSync, writeFileSync } from 'node:fs'
import { env } from 'node:process'
import { expect } from 'vitest'

const MAX_DIFF_LINES = 40

/** Jede Abweichung als `Pfad: erwartet → erhalten`, damit ein roter Lauf sagt, WAS sich bewegt hat. */
function diff(expected: unknown, actual: unknown, path = '$', out: string[] = []): string[] {
  if (Object.is(expected, actual)) return out
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
  if (!isObj(expected) || !isObj(actual) || Array.isArray(expected) !== Array.isArray(actual)) {
    out.push(`${path}: ${JSON.stringify(expected)} → ${JSON.stringify(actual)}`)
    return out
  }
  for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    const child = Array.isArray(expected) ? `${path}[${key}]` : `${path}.${key}`
    if (!(key in expected)) out.push(`${child}: (fehlt) → ${JSON.stringify(actual[key])}`)
    else if (!(key in actual)) out.push(`${child}: ${JSON.stringify(expected[key])} → (fehlt)`)
    else diff(expected[key], actual[key], child, out)
  }
  return out
}

/** Vergleicht EXAKT mit der eingefrorenen Datei, oder schreibt sie mit `GOLDEN_UPDATE=1` neu. */
export function expectGolden(file: URL, value: unknown): void {
  const text = JSON.stringify(value, null, 1) + '\n'
  if (env.GOLDEN_UPDATE === '1') {
    writeFileSync(file, text)
    return
  }
  // Durch JSON normalisiert, damit Laufzeitwert und Datei denselben Vergleichsraum teilen.
  const lines = diff(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(text))
  const more =
    lines.length > MAX_DIFF_LINES ? `\n… und ${lines.length - MAX_DIFF_LINES} weitere` : ''
  expect(
    lines.length,
    `Ergebnis weicht vom Golden File ab (${lines.length} Stellen, erwartet → erhalten):\n` +
      `${lines.slice(0, MAX_DIFF_LINES).join('\n')}${more}\n\n` +
      'Bewusste Änderung? `pnpm golden:update` und im PR begründen (Regel 12).',
  ).toBe(0)
}
