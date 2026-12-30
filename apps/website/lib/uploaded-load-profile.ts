import { loadOfLastYear, parseLoadProfile } from 'engine'

/**
 * Der einzige Weg, auf dem der öffentliche Rechner einen Lastgang aus einer Datei übernimmt: lesen
 * und auf die letzten 365 Tage kürzen. Die Untergrenze (`rejectIfBeforeAnchor`) prüft danach — eine
 * lange Datei, die vor dem Anker beginnt, bleibt auswertbar, wenn ihr letztes Jahr dahinter liegt.
 */
export function readUploadedLoadProfile(
  ...args: Parameters<typeof parseLoadProfile>
): ReturnType<typeof parseLoadProfile> {
  const outcome = parseLoadProfile(...args)
  return outcome.ok ? loadOfLastYear(outcome) : outcome
}
