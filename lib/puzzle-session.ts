const STORAGE_KEY = "purple-hunter:session:v1"

const COLORS = ["yellow", "green", "blue", "purple"] as const
export type SessionColor = (typeof COLORS)[number]

export interface PuzzleSession {
  savedOn: string
  puzzleDate: string | null
  puzzleId: number | null
  originalWords: string[]
  tiles: { id: string; word: string }[]
  wordColors: Record<string, SessionColor>
  oneAwayWords: [string, SessionColor][]
  selectedColor: SessionColor
  imageMap: Record<string, string> | null
  /** Drag offsets per tile id, in multiples of the tile's width so they survive minor size changes. */
  tileOffsets?: Record<string, TileOffset>
  tileZIndexes?: Record<string, number>
}

export interface TileOffset {
  x: number
  y: number
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

function isRecordOf<T>(value: unknown, check: (v: unknown) => v is T): value is Record<string, T> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(check)
}

const isTileOffset = (value: unknown): value is TileOffset =>
  !!value &&
  typeof value === "object" &&
  isFiniteNumber((value as TileOffset).x) &&
  isFiniteNumber((value as TileOffset).y)

export function getLocalDay(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

const isColor = (value: unknown): value is SessionColor =>
  typeof value === "string" && (COLORS as readonly string[]).includes(value)

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string")

function isValidSession(value: unknown): value is PuzzleSession {
  if (!value || typeof value !== "object") return false
  const s = value as Record<string, unknown>
  return (
    typeof s.savedOn === "string" &&
    (s.puzzleDate === null || typeof s.puzzleDate === "string") &&
    (s.puzzleId === null || typeof s.puzzleId === "number") &&
    isStringArray(s.originalWords) &&
    s.originalWords.length === 16 &&
    Array.isArray(s.tiles) &&
    s.tiles.length === 16 &&
    s.tiles.every(
      (t) => t && typeof t.id === "string" && typeof t.word === "string",
    ) &&
    !!s.wordColors &&
    typeof s.wordColors === "object" &&
    Object.values(s.wordColors).every(isColor) &&
    Array.isArray(s.oneAwayWords) &&
    s.oneAwayWords.every(
      (e) => Array.isArray(e) && typeof e[0] === "string" && isColor(e[1]),
    ) &&
    isColor(s.selectedColor) &&
    (s.imageMap === null || (typeof s.imageMap === "object" && !Array.isArray(s.imageMap))) &&
    (s.tileOffsets === undefined || isRecordOf(s.tileOffsets, isTileOffset)) &&
    (s.tileZIndexes === undefined || isRecordOf(s.tileZIndexes, isFiniteNumber))
  )
}

export function loadSession(): PuzzleSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isValidSession(parsed)) {
      window.localStorage.removeItem(STORAGE_KEY)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function saveSession(session: Omit<PuzzleSession, "savedOn">) {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...session, savedOn: getLocalDay() }),
    )
  } catch {
    // Storage can be unavailable (private mode, quota); progress just won't persist.
  }
}
