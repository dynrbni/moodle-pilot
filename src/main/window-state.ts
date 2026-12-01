import { app, screen } from 'electron'
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import { z } from 'zod'
import { readLocalFile, writeLocalFile } from './local-file'

const defaults = { width: 1280, height: 800, minWidth: 900, minHeight: 600 }
const stateSchema = z.object({
  x: z.int(),
  y: z.int(),
  width: z.int().min(defaults.minWidth),
  height: z.int().min(defaults.minHeight),
  maximized: z.boolean(),
})

const path = () => join(app.getPath('userData'), 'window-state.json')

export function restoreWindowState(): BrowserWindowConstructorOptions & { maximized?: boolean } {
  try {
    const stored = readLocalFile(path(), stateSchema)
    if (!stored) return defaults

    const { workArea } = screen.getDisplayMatching(stored)
    const width = Math.max(defaults.minWidth, Math.min(stored.width, workArea.width))
    const height = Math.max(defaults.minHeight, Math.min(stored.height, workArea.height))
    return {
      ...defaults,
      width,
      height,
      x: Math.max(workArea.x, Math.min(stored.x, workArea.x + workArea.width - width)),
      y: Math.max(workArea.y, Math.min(stored.y, workArea.y + workArea.height - height)),
      maximized: stored.maximized,
    }
  } catch {
    return defaults
  }
}

export function saveWindowState(window: BrowserWindow): void {
  try {
    writeLocalFile(path(), { ...window.getNormalBounds(), maximized: window.isMaximized() })
  } catch {
    console.warn('Window preferences could not be saved.')
  }
}
