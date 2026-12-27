"use client"

import React from "react"
import { useState, useCallback, useEffect, useRef } from "react"
import Script from "next/script"
import { motion, AnimatePresence, useMotionValue, useSpring } from "motion/react"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import { Shuffle, RotateCcw, RefreshCw, Calendar, Info } from "lucide-react"
import { cn } from "@/lib/utils"
import { AddToHomeScreen } from "@/components/add-to-home-screen"
import { getLocalDay, loadSession, saveSession, type PuzzleSession, type TileOffset } from "@/lib/puzzle-session"

declare global {
  interface Window {
    kofiWidgetOverlay?: {
      draw: (username: string, options: Record<string, unknown>) => void
    }
    gtag?: (command: string, action: string, params?: Record<string, unknown>) => void
  }
}

// Analytics helper
function trackEvent(action: string, params?: Record<string, unknown>) {
  if (window.gtag) {
    window.gtag("event", action, params)
  }
}

const CATEGORY_COLORS = {
  yellow: { bg: "#f9df6d", text: "#1a1a1a", label: "Yellow (Easiest)", oneAwayDot: "#b8860b", oneAwayText: "#8b6914", oneAwayRing: "#d4a017" },
  green: { bg: "#a0c35a", text: "#1a1a1a", label: "Green (Medium)", oneAwayDot: "#2d5a27", oneAwayText: "#2d5a27", oneAwayRing: "#3d7a37" },
  blue: { bg: "#b0c4ef", text: "#1a1a1a", label: "Blue (Hard)", oneAwayDot: "#1e4d8c", oneAwayText: "#1e4d8c", oneAwayRing: "#2e6dbc" },
  purple: { bg: "#ba81c5", text: "#1a1a1a", label: "Purple (Tricky)", oneAwayDot: "#6b2d7b", oneAwayText: "#6b2d7b", oneAwayRing: "#8b4d9b" },
} as const

type CategoryColor = keyof typeof CATEGORY_COLORS

const DEFAULT_WORDS = [
  "QUOTE", "PECK", "PRICE", "TOTAL",
  "DAMAGE", "TITLE", "BILL", "GRANT",
  "AUTHOR", "WINGS", "COOPER", "BREAK",
  "WEBBING", "WRECK", "SYNOPSIS", "FEATHERS"
]

interface PuzzleData {
  id: number
  date: string
  words: string[]
  imageMap?: Record<string, string>
}

interface Tile {
  id: string    // Stable unique ID for animation tracking
  word: string  // The word content
}

interface DraggableTileProps {
  tile: Tile
  index: number
  bgColor: string
  textColor: string
  fontSize: string
  imageUrl?: string
  oneAwayConfig: typeof CATEGORY_COLORS[CategoryColor] | null
  shouldAnimate: boolean
  animationDelay: string
  animationClass: string
  isLoading: boolean
  resetTrigger: number
  savedOffset: TileOffset | undefined
  restoreKey: number
  onDragStart: (id: string) => void
  onDragEnd: (id: string, offset: TileOffset) => void
  onClick: (word: string) => void
  onAnimationEnd: () => void
  zIndex: number
  isDragging: boolean
}

function DraggableTile({
  tile,
  index,
  bgColor,
  textColor,
  fontSize,
  imageUrl,
  oneAwayConfig,
  shouldAnimate,
  animationDelay,
  animationClass,
  isLoading,
  resetTrigger,
  savedOffset,
  restoreKey,
  onDragStart,
  onDragEnd,
  onClick,
  onAnimationEnd,
  zIndex,
  isDragging,
}: DraggableTileProps) {
  const { id, word } = tile
  const buttonRef = useRef<HTMLButtonElement>(null)
  const resetFrameRef = useRef<number | null>(null)
  const savedOffsetRef = useRef(savedOffset)
  savedOffsetRef.current = savedOffset
  
  // Use motion values for x/y so we can imperatively reset them
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  
  // Track the base offset (where the tile should be when not actively dragging)
  const baseOffsetRef = useRef({ x: 0, y: 0 })
  
  // Track if we just dragged (to prevent click after drag)
  const justDraggedRef = useRef(false)
  
  // Track if this is the first render (to skip animation on mount)
  const isFirstRender = useRef(true)
  
  // Reset position when resetTrigger changes
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    
    baseOffsetRef.current = { x: 0, y: 0 }
    
    // Animate back to origin - fast decay animation
    const currentX = x.get()
    const currentY = y.get()
    const duration = 300 // ms
    let startTime: number | null = null
    
    const animate = (time: number) => {
      if (startTime === null) startTime = time
      const elapsed = time - startTime
      const progress = Math.min(elapsed / duration, 1)
      
      // Ease out cubic for snappy feel
      const eased = 1 - Math.pow(1 - progress, 3)
      
      x.set(currentX * (1 - eased))
      y.set(currentY * (1 - eased))
      
      if (progress < 1) {
        resetFrameRef.current = requestAnimationFrame(animate)
      } else {
        resetFrameRef.current = null
        x.set(0)
        y.set(0)
      }
    }
    
    if (currentX !== 0 || currentY !== 0) {
      resetFrameRef.current = requestAnimationFrame(animate)
    }
  }, [resetTrigger, x, y])

  // Apply a restored drag position (stored relative to tile width)
  useEffect(() => {
    if (restoreKey === 0) return
    if (resetFrameRef.current !== null) {
      cancelAnimationFrame(resetFrameRef.current)
      resetFrameRef.current = null
    }
    const size = buttonRef.current?.offsetWidth ?? 0
    const offset = savedOffsetRef.current
    const px = offset && size ? { x: offset.x * size, y: offset.y * size } : { x: 0, y: 0 }
    baseOffsetRef.current = px
    x.set(px.x)
    y.set(px.y)
  }, [restoreKey, x, y])
  
  return (
    <motion.button
      ref={buttonRef}
      key={id}
      layoutId={id}
      layout="position"
      drag
      dragMomentum={false}
      dragElastic={0}
      dragConstraints={false}
      style={{
        x,
        y,
        backgroundColor: bgColor,
        color: textColor,
        minHeight: "70px",
        boxShadow: isDragging 
          ? `0 10px 30px rgba(0,0,0,0.3)${oneAwayConfig ? `, inset 0 0 0 2px ${oneAwayConfig.oneAwayRing}` : ''}`
          : oneAwayConfig ? `inset 0 0 0 2px ${oneAwayConfig.oneAwayRing}` : undefined,
        animationDelay,
        zIndex,
      }}
      initial={false}
      animate={{
        scale: isDragging ? 1.05 : 1,
      }}
      whileDrag={{
        scale: 1.05,
        zIndex: 100,
      }}
      transition={{
        layout: { type: "spring", stiffness: 300, damping: 30 },
        scale: { duration: 0.15 },
      }}
      onDragStart={() => {
        onDragStart(id)
        justDraggedRef.current = true
      }}
      onDrag={(_, info) => {
        // Add current drag offset to base offset
        x.set(baseOffsetRef.current.x + info.offset.x)
        y.set(baseOffsetRef.current.y + info.offset.y)
      }}
      onDragEnd={(_, info) => {
        // Store the final position as the new base offset
        baseOffsetRef.current = {
          x: baseOffsetRef.current.x + info.offset.x,
          y: baseOffsetRef.current.y + info.offset.y,
        }
        const size = buttonRef.current?.offsetWidth || 1
        onDragEnd(id, {
          x: baseOffsetRef.current.x / size,
          y: baseOffsetRef.current.y / size,
        })
        setTimeout(() => {
          justDraggedRef.current = false
        }, 50)
      }}
      onClick={() => {
        if (!justDraggedRef.current) {
          onClick(word)
        }
      }}
      onAnimationEnd={onAnimationEnd}
      className={`aspect-square rounded-lg font-bold ${fontSize} flex items-center justify-center p-1 select-none relative overflow-hidden cursor-grab active:cursor-grabbing ${animationClass}`}
    >
      {!isLoading && (
        imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={word}
            className="w-[75%] h-[75%] object-contain pointer-events-none"
            draggable={false}
          />
        ) : (
          <span className="text-center break-words leading-tight">{word}</span>
        )
      )}
      {oneAwayConfig && (
        <span 
          className="absolute top-1 right-1 w-2 h-2 rounded-full" 
          style={{ backgroundColor: oneAwayConfig.oneAwayDot }}
        />
      )}
    </motion.button>
  )
}

function ColorButton({ 
  color, 
  selectedColor, 
  setSelectedColor, 
  count, 
  isOneAway,
  canLongPress,
  onLongPress 
}: { 
  color: CategoryColor
  selectedColor: CategoryColor
  setSelectedColor: (color: CategoryColor) => void
  count: number
  isOneAway: boolean
  canLongPress: boolean
  onLongPress: () => void
}) {
  const [longPressTimer, setLongPressTimer] = useState<NodeJS.Timeout | null>(null)
  const [didLongPress, setDidLongPress] = useState(false)
  const isComplete = count === 4
  const colorConfig = CATEGORY_COLORS[color]

  const handleTouchStart = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    setDidLongPress(false)
    const timer = setTimeout(() => {
      setDidLongPress(true)
      // Only trigger if canLongPress (4 tiles selected) or if already one-away (to toggle off)
      if (canLongPress || isOneAway) {
        // Haptic feedback
        if (navigator.vibrate) {
          navigator.vibrate(50)
        }
        onLongPress()
      }
    }, 500)
    setLongPressTimer(timer)
  }, [onLongPress, canLongPress, isOneAway])

  const handleTouchEnd = useCallback(() => {
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      setLongPressTimer(null)
    }
    if (!didLongPress) {
      trackEvent("color_select", { color })
      setSelectedColor(color)
    }
  }, [longPressTimer, didLongPress, setSelectedColor, color])

  const handleTouchCancel = useCallback(() => {
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      setLongPressTimer(null)
    }
  }, [longPressTimer])

  return (
    <button
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onMouseDown={handleTouchStart}
      onMouseUp={handleTouchEnd}
      onMouseLeave={handleTouchCancel}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "w-14 h-14 rounded-lg transition-all flex flex-col items-center justify-center relative select-none touch-none",
        selectedColor === color && !isOneAway && !isComplete && "ring-2 ring-white ring-offset-2 ring-offset-[#121212]",
        isComplete && "ring-2 ring-green-400 ring-offset-2 ring-offset-[#121212]"
      )}
      style={{ 
        backgroundColor: colorConfig.bg,
        WebkitUserSelect: "none",
        userSelect: "none",
        WebkitTouchCallout: "none",
        boxShadow: isOneAway && !isComplete ? `0 0 0 2px #121212, 0 0 0 4px ${colorConfig.oneAwayRing}` : undefined,
      }}
      aria-label={`Select ${colorConfig.label}${isOneAway ? " (one away)" : ""}`}
    >
      {isOneAway && !isComplete && (
        <span 
          className="absolute top-1 right-1 w-2 h-2 rounded-full pointer-events-none" 
          style={{ backgroundColor: colorConfig.oneAwayDot }}
        />
      )}
      <span 
        className={cn(
          "text-sm font-bold pointer-events-none",
          isComplete && "text-green-800"
        )}
        style={{ color: isComplete ? undefined : colorConfig.text }}
      >
        {count}/4
      </span>
      {isOneAway && (
        <span 
          className="text-[10px] font-semibold pointer-events-none"
          style={{ color: colorConfig.oneAwayText }}
        >
          1 away
        </span>
      )}
    </button>
  )
}

// Helper to create tiles with stable IDs
function createTiles(words: string[]): Tile[] {
  return words.map((word, index) => ({
    id: `tile-${index}`,
    word,
  }))
}

export function ConnectionsHelper() {
  const [tiles, setTiles] = useState<Tile[]>(() => createTiles(Array(16).fill("")))
  const [originalTiles, setOriginalTiles] = useState<Tile[]>(() => createTiles(Array(16).fill("")))
  const [wordColors, setWordColors] = useState<Record<string, CategoryColor | null>>({})
  const [selectedColor, setSelectedColor] = useState<CategoryColor>("yellow")
  const [isEditing, setIsEditing] = useState(false)
  const [editText, setEditText] = useState(DEFAULT_WORDS.join("\n"))
  const [isLoading, setIsLoading] = useState(true)
  const [isShuffling, setIsShuffling] = useState(false)
  const [puzzleLoaded, setPuzzleLoaded] = useState(false)
  const [shouldAnimateFlip, setShouldAnimateFlip] = useState(true)
  const [puzzleDate, setPuzzleDate] = useState<string | null>(null)
  const [puzzleId, setPuzzleId] = useState<number | null>(null)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [showInfo, setShowInfo] = useState(false)
  const [showInstallModal, setShowInstallModal] = useState(false)
  const [imageMap, setImageMap] = useState<Record<string, string> | null>(null)
  // Track one-away words with their original color for unique indicators
  const [oneAwayWords, setOneAwayWords] = useState<Map<string, CategoryColor>>(new Map())
  // Track which colors have been reported as complete to avoid duplicate events
  const [reportedCompleteColors, setReportedCompleteColors] = useState<Set<CategoryColor>>(new Set())
  // Track which tile is currently being dragged
  const [draggingTileId, setDraggingTileId] = useState<string | null>(null)
  // Counter to trigger drag position reset in DraggableTile components
  const [resetTrigger, setResetTrigger] = useState(0)
  // Track z-index for each tile (most recently dragged is highest)
  const [tileZIndexes, setTileZIndexes] = useState<Record<string, number>>({})
  const maxZIndexRef = useRef(1)
  // Drag offsets per tile (relative to tile width) and a counter to apply restored ones
  const [tileOffsets, setTileOffsets] = useState<Record<string, TileOffset>>({})
  const [restoreKey, setRestoreKey] = useState(0)
  // Only persist once a real puzzle has been loaded, restored, or entered
  const [sessionReady, setSessionReady] = useState(false)

  const clearTilePositions = useCallback(() => {
    setTileOffsets({})
    setTileZIndexes({})
    maxZIndexRef.current = 1
  }, [])

  const restoreSession = useCallback((session: PuzzleSession) => {
    const zIndexes = session.tileZIndexes ?? {}
    setTileOffsets(session.tileOffsets ?? {})
    setTileZIndexes(zIndexes)
    maxZIndexRef.current = Math.max(1, ...Object.values(zIndexes))
    setRestoreKey(k => k + 1)
    setTiles(session.tiles)
    setOriginalTiles(createTiles(session.originalWords))
    setWordColors(session.wordColors)
    setOneAwayWords(new Map(session.oneAwayWords))
    setSelectedColor(session.selectedColor)
    setPuzzleDate(session.puzzleDate)
    setPuzzleId(session.puzzleId)
    setImageMap(session.imageMap)
    setEditText(session.originalWords.join("\n"))
    setPuzzleLoaded(true)
    setSessionReady(true)
  }, [])

  const fetchTodaysPuzzle = useCallback(async () => {
    setIsLoading(true)
    setFetchError(null)
    setShouldAnimateFlip(true)
    setResetTrigger(k => k + 1) // Reset drag positions
    
    try {
      const response = await fetch("/api/puzzle")
      
      if (!response.ok) {
        throw new Error("Failed to fetch puzzle")
      }
      
      const data: PuzzleData = await response.json()
      
      if (data.words && data.words.length === 16) {
        const saved = loadSession()
        const isSamePuzzle =
          saved !== null &&
          saved.puzzleDate === data.date &&
          saved.originalWords.join("|") === data.words.join("|")

        if (isSamePuzzle) {
          restoreSession({ ...saved, imageMap: data.imageMap || null })
        } else {
          const newTiles = createTiles(data.words)
          clearTilePositions()
          setTiles(newTiles)
          setOriginalTiles(newTiles)
          setWordColors({})
          setOneAwayWords(new Map())
          setPuzzleDate(data.date)
          setPuzzleId(data.id)
          setEditText(data.words.join("\n"))
          setImageMap(data.imageMap || null)
          setPuzzleLoaded(true)
          setSessionReady(true)
        }
      } else {
        throw new Error("Invalid puzzle data")
      }
    } catch (error) {
      console.error("Error fetching puzzle:", error)
      setFetchError("Could not fetch today's puzzle. Use Edit to enter words manually.")
    } finally {
      setIsLoading(false)
    }
  }, [restoreSession, clearTilePositions])

  // On mount, resume a manually entered puzzle from today; otherwise fetch today's puzzle
  useEffect(() => {
    const saved = loadSession()
    if (saved && saved.puzzleDate === null && saved.savedOn === getLocalDay()) {
      restoreSession(saved)
      setIsLoading(false)
      return
    }
    fetchTodaysPuzzle()
  }, [fetchTodaysPuzzle, restoreSession])

  useEffect(() => {
    if (!sessionReady) return
    saveSession({
      puzzleDate,
      puzzleId,
      originalWords: originalTiles.map(t => t.word),
      tiles,
      wordColors: Object.fromEntries(
        Object.entries(wordColors).filter((entry): entry is [string, CategoryColor] => entry[1] !== null),
      ),
      oneAwayWords: Array.from(oneAwayWords.entries()),
      selectedColor,
      imageMap,
      tileOffsets,
      tileZIndexes,
    })
  }, [sessionReady, puzzleDate, puzzleId, originalTiles, tiles, wordColors, oneAwayWords, selectedColor, imageMap, tileOffsets, tileZIndexes])

  const handleWordClick = useCallback((word: string) => {
    setWordColors(prev => {
      const currentColor = prev[word]
      if (currentColor === selectedColor) {
        const { [word]: _, ...rest } = prev
        return rest
      }
      return { ...prev, [word]: selectedColor }
    })
  }, [selectedColor])

  const shuffleWords = useCallback(() => {
    setShouldAnimateFlip(false)
    setResetTrigger(k => k + 1) // Reset drag positions
    clearTilePositions()
    setIsShuffling(true)
    // Shuffle the tiles array (keeping stable IDs so motion can track position changes)
    setTiles(prev => {
      const shuffled = [...prev]
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
      }
      return shuffled
    })
    // Small delay before re-enabling shuffle button
    setTimeout(() => {
      setIsShuffling(false)
    }, 500)
  }, [clearTilePositions])

  const resetAll = useCallback(() => {
    setWordColors({})
    // Restore original tile order - keep same IDs so Motion animates the position change
    setTiles([...originalTiles])
    setResetTrigger(k => k + 1) // Reset drag positions
    clearTilePositions()
    setOneAwayWords(new Map()) // Clear one-away indicators
  }, [originalTiles, clearTilePositions])

  const handleSaveWords = useCallback(() => {
    const newWords = editText
      .split(/[\n,]+/)
      .map(w => w.trim().toUpperCase())
      .filter(w => w.length > 0)
      .slice(0, 16)
    
    while (newWords.length < 16) {
      newWords.push(`WORD${newWords.length + 1}`)
    }
    
    const newTiles = createTiles(newWords)
    setResetTrigger(k => k + 1)
    clearTilePositions()
    setTiles(newTiles)
    setOriginalTiles(newTiles)
    setWordColors({})
    setOneAwayWords(new Map())
    setPuzzleDate(null)
    setPuzzleId(null)
    setPuzzleLoaded(false)
    setImageMap(null)
    setIsEditing(false)
    setSessionReady(true)
  }, [editText, clearTilePositions])

  const getColorCount = useCallback((color: CategoryColor) => {
    return Object.values(wordColors).filter(c => c === color).length
  }, [wordColors])

  // Track when a color reaches 4/4
  useEffect(() => {
    const colors: CategoryColor[] = ["yellow", "green", "blue", "purple"]
    for (const color of colors) {
      const count = Object.values(wordColors).filter(c => c === color).length
      if (count === 4 && !reportedCompleteColors.has(color)) {
        trackEvent("color_complete", { color })
        setReportedCompleteColors(prev => new Set(prev).add(color))
      } else if (count < 4 && reportedCompleteColors.has(color)) {
        // Reset if color drops below 4
        setReportedCompleteColors(prev => {
          const newSet = new Set(prev)
          newSet.delete(color)
          return newSet
        })
      }
    }
  }, [wordColors, reportedCompleteColors])

  const toggleOneAway = useCallback((color: CategoryColor) => {
    // Get words currently assigned to this color
    const wordsWithColor = Object.entries(wordColors)
      .filter(([_, c]) => c === color)
      .map(([word]) => word)
    
    // Check if this color already has one-away words
    const existingOneAwayForColor = Array.from(oneAwayWords.entries())
      .filter(([_, c]) => c === color)
      .map(([word]) => word)
    
    // If there are existing one-away words for this color, remove them
    if (existingOneAwayForColor.length > 0) {
      setOneAwayWords(prev => {
        const newMap = new Map(prev)
        existingOneAwayForColor.forEach(word => newMap.delete(word))
        return newMap
      })
      return
    }
    
    // Only allow adding one-away if exactly 4 tiles are selected for this color
    if (wordsWithColor.length !== 4) {
      return
    }
    
    setOneAwayWords(prev => {
      const newMap = new Map(prev)
      // Add these words to one-away with their color
      wordsWithColor.forEach(word => newMap.set(word, color))
      return newMap
    })
  }, [wordColors, oneAwayWords])

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr + "T00:00:00")
    return date.toLocaleDateString("en-US", { 
      weekday: "short", 
      month: "short", 
      day: "numeric" 
    })
  }

  

  if (isEditing) {
    return (
      <div className="min-h-screen bg-[#121212] text-white p-4 flex flex-col">
        <h1 className="text-xl font-bold text-center mb-4">Edit Words</h1>
        <p className="text-sm text-gray-400 text-center mb-4">
          Enter 16 words, one per line or comma-separated
        </p>
        <textarea
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          className="flex-1 min-h-[300px] bg-[#2a2a2a] text-white p-4 rounded-lg text-base font-mono resize-none focus:outline-none focus:ring-2 focus:ring-white/30"
          placeholder="Enter words here..."
          autoFocus
        />
        <div className="flex gap-3 mt-4">
          <Button
            onClick={() => setIsEditing(false)}
            variant="outline"
            className="flex-1 h-12 border-white/30 text-white hover:bg-white/10 bg-transparent"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSaveWords}
            className="flex-1 h-12 bg-white text-black hover:bg-gray-200"
          >
            Save Words
          </Button>
        </div>
      </div>
    )
  }

  // Loading state for grid overlay (only for page load/refresh, not shuffle)
  const showGridLoading = isLoading

  return (
    <div className="min-h-screen bg-[#121212] text-white p-4 flex flex-col items-center">
      <div className="w-full max-w-md flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <button
          onClick={() => {
            trackEvent("click_info_button")
            setShowInfo(true)
          }}
          className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/10 transition-colors"
          aria-label="How to use"
        >
          <Info className="w-5 h-5 text-gray-400" />
        </button>
        
        <div className="text-center flex-1">
          <h1 className="text-xl font-bold mb-0.5">Purple Hunter</h1>
          {puzzleDate && puzzleId ? (
            <div className="flex items-center justify-center gap-2 text-sm text-gray-400">
              <Calendar className="w-3.5 h-3.5" />
              <span>{formatDate(puzzleDate)} • Puzzle #{puzzleId}</span>
            </div>
          ) : (
            <p className="text-sm text-gray-400">Create four groups of four!</p>
          )}
        </div>
        
        <button
          onClick={() => {
            trackEvent("click_refresh_button")
            fetchTodaysPuzzle()
          }}
          disabled={isLoading}
          className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/10 transition-colors disabled:opacity-50"
          aria-label="Refresh today's puzzle"
        >
          <RefreshCw className={cn("w-5 h-5 text-gray-400", isLoading && "animate-spin")} />
        </button>
      </div>

      {/* Error Message */}
      {fetchError && (
        <div className="bg-red-900/30 border border-red-700/50 rounded-lg p-3 mb-3 text-center">
          <p className="text-sm text-red-300">{fetchError}</p>
        </div>
      )}



      {/* Color Selector with Counts */}
      <div className="flex justify-center gap-2 mb-3">
        <ColorButton 
          color="yellow" 
          selectedColor={selectedColor} 
          setSelectedColor={setSelectedColor}
          count={getColorCount("yellow")}
          isOneAway={Array.from(oneAwayWords.values()).includes("yellow")}
          canLongPress={getColorCount("yellow") === 4}
          onLongPress={() => toggleOneAway("yellow")}
        />
        <ColorButton 
          color="green" 
          selectedColor={selectedColor} 
          setSelectedColor={setSelectedColor}
          count={getColorCount("green")}
          isOneAway={Array.from(oneAwayWords.values()).includes("green")}
          canLongPress={getColorCount("green") === 4}
          onLongPress={() => toggleOneAway("green")}
        />
        <ColorButton 
          color="blue" 
          selectedColor={selectedColor} 
          setSelectedColor={setSelectedColor}
          count={getColorCount("blue")}
          isOneAway={Array.from(oneAwayWords.values()).includes("blue")}
          canLongPress={getColorCount("blue") === 4}
          onLongPress={() => toggleOneAway("blue")}
        />
        <ColorButton 
          color="purple" 
          selectedColor={selectedColor} 
          setSelectedColor={setSelectedColor}
          count={getColorCount("purple")}
          isOneAway={Array.from(oneAwayWords.values()).includes("purple")}
          canLongPress={getColorCount("purple") === 4}
          onLongPress={() => toggleOneAway("purple")}
        />
      </div>

      {/* Word Grid */}
      <div className="relative mb-3">
        {/* Loading Overlay on Grid */}
        {showGridLoading && (
          <div className="absolute inset-0 bg-[#121212]/70 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center rounded-lg">
            <RefreshCw className="w-6 h-6 text-white animate-spin mb-2" />
            <p className="text-sm font-medium text-white">Loading puzzle...</p>
          </div>
        )}
        <div className={cn(
          "grid grid-cols-4 gap-2 transition-opacity duration-200",
          showGridLoading && "opacity-40"
        )} style={{ perspective: "1000px" }}>
        {tiles.map((tile, index) => {
          const { id, word } = tile
          const color = wordColors[word]
          const bgColor = color ? CATEGORY_COLORS[color].bg : "#d4d4c8"
          const textColor = color ? CATEGORY_COLORS[color].text : "#1a1a1a"
          const oneAwayColor = oneAwayWords.get(word)
          const oneAwayConfig = oneAwayColor ? CATEGORY_COLORS[oneAwayColor] : null
          
          const imageUrl = imageMap?.[word]
          const fontSize = word.length > 10 ? "text-[9px] sm:text-xs" : word.length > 7 ? "text-[10px] sm:text-xs" : "text-xs sm:text-sm"
          
          // Calculate staggered animation delay based on position in grid (only for page load/refresh, not shuffle)
          const shouldAnimate = puzzleLoaded && shouldAnimateFlip
          const animationDelay = shouldAnimate ? `${index * 30}ms` : "0ms"
          const animationClass = shouldAnimate ? "animate-flip-in" : ""
          
          const isDragging = draggingTileId === id
          
          return (
            <DraggableTile
              key={id}
              tile={tile}
              index={index}
              bgColor={bgColor}
              textColor={textColor}
              fontSize={fontSize}
              imageUrl={imageUrl}
              oneAwayConfig={oneAwayConfig}
              shouldAnimate={shouldAnimate}
              animationDelay={animationDelay}
              animationClass={animationClass}
              isLoading={isLoading}
              resetTrigger={resetTrigger}
              savedOffset={tileOffsets[id]}
              restoreKey={restoreKey}
              onDragStart={(id) => {
                setDraggingTileId(id)
                maxZIndexRef.current += 1
                setTileZIndexes(prev => ({
                  ...prev,
                  [id]: maxZIndexRef.current
                }))
              }}
              onDragEnd={(id, offset) => {
                setDraggingTileId(null)
                setTileOffsets(prev => ({ ...prev, [id]: offset }))
              }}
              onClick={handleWordClick}
              onAnimationEnd={() => {
                if (shouldAnimateFlip && index === 15) {
                  setShouldAnimateFlip(false)
                }
              }}
              zIndex={tileZIndexes[id] || 1}
              isDragging={isDragging}
            />
          )
        })}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex gap-3">
        <Button
          onClick={() => {
            trackEvent("click_shuffle_button")
            shuffleWords()
          }}
          disabled={isShuffling || showGridLoading}
          variant="outline"
          className="flex-1 h-12 border-white/30 text-white hover:bg-white/10 bg-transparent disabled:opacity-50"
        >
          <Shuffle className="w-4 h-4 mr-2" />
          Shuffle
        </Button>
        <Button
          onClick={() => {
            trackEvent("click_reset_button")
            resetAll()
          }}
          variant="outline"
          className="flex-1 h-12 border-white/30 text-white hover:bg-white/10 bg-transparent"
        >
          <RotateCcw className="w-4 h-4 mr-2" />
          Reset
        </Button>
      </div>

      {/* Info Bottom Sheet */}
      <Sheet open={showInfo} onOpenChange={setShowInfo}>
        <SheetContent side="bottom" className="bg-[#1e1e1e] border-gray-700 rounded-t-2xl">
          <SheetHeader>
            <SheetTitle className="text-white">Welcome, Hunter</SheetTitle>
            <SheetDescription asChild>
              <div className="text-gray-300 space-y-4">
                <p className="text-base">
                  The purple category is the trickiest in Connections. This app helps you hunt it down through process of elimination.
                </p>
                <div className="space-y-2 text-sm">
                  <p><span className="text-yellow-400">Yellow</span> is usually straightforward.</p>
                  <p><span className="text-green-400">Green</span> and <span className="text-blue-400">Blue</span> require more thought and specific knowledge on a topic.</p>
                  <p><span className="text-purple-400">Purple</span> is the sneaky one - puns, wordplay, misdirection.</p>
                </div>
                <p className="text-sm text-gray-400 border-t border-gray-700 pt-3">
                  Tap colors to select, tap words to mark, and shuffle to spot new patterns. <span className="text-orange-400">Long-press a color</span> to mark it as "one away" - the indicator stays on those tiles to help you remember.
                </p>
                <p className="text-sm text-gray-400 border-t border-gray-700 pt-3">
                  <span className="text-cyan-400">Drag tiles</span> anywhere on the screen to visually group words you think belong together. Hit Shuffle or Refresh to snap them back to the grid. Happy hunting!
                </p>
              </div>
            </SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>

      {/* Ko-fi Widget Styles */}
      <style jsx global>{`
        iframe[id^="kofi-wo-container"] {
          left: 50% !important;
          right: auto !important;
          transform: translateX(-50%) scale(0.85) !important;
          transform-origin: bottom center !important;
          opacity: ${showInfo || showInstallModal ? 0 : 1} !important;
          pointer-events: ${showInfo || showInstallModal ? "none" : "auto"} !important;
          transition: opacity 0.2s ease !important;
        }
      `}</style>

      {/* Ko-fi Floating Button */}
      <Script 
        id="kofi-widget"
        src="https://storage.ko-fi.com/cdn/scripts/overlay-widget.js"
        strategy="afterInteractive"
        onLoad={() => {
          if (window.kofiWidgetOverlay) {
            window.kofiWidgetOverlay.draw("dudenhaufer", {
              "type": "floating-chat",
              "floating-chat.donateButton.text": "Donate",
              "floating-chat.donateButton.background-color": "#794bc4",
              "floating-chat.donateButton.text-color": "#fff"
            })
            // Track clicks on the Ko-fi support button
            const observer = new MutationObserver(() => {
              const kofiIframe = document.querySelector('iframe[id^="kofi-wo-container"]')
              if (kofiIframe) {
                kofiIframe.addEventListener("mousedown", () => {
                  trackEvent("click_support_button")
                })
                observer.disconnect()
              }
            })
            observer.observe(document.body, { childList: true, subtree: true })
          }
        }}
      />

      </div>

      {/* Add to Home Screen Button - outside inner div for proper fixed positioning */}
      <AddToHomeScreen onModalChange={setShowInstallModal} />
    </div>
  )
}
