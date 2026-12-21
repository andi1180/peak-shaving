import { afterEach } from 'vitest'

/**
 * Gibt nach jedem Test die Event-Loop frei. Die Rechentests sind synchron: ohne Pause verarbeitet der
 * Worker keine Antwort des Hauptprozesses, und nach 60 s bricht vitest mit `Timeout calling
 * "onTaskUpdate"` ab, obwohl jeder Test besteht. `setImmediate` reicht nicht (gemessen), ein Timer schon.
 */
afterEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
