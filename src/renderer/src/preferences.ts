import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { z } from 'zod/mini'

export const appearances = ['system', 'light', 'dark'] as const
export type Appearance = (typeof appearances)[number]

const preferencesSchema = z.object({
  appearance: z.enum(appearances),
  sidebarCollapsed: z.boolean(),
  reduceMotion: z.boolean(),
})

export const usePreferences = create<
  z.infer<typeof preferencesSchema> & {
    setAppearance: (appearance: Appearance) => void
    setReduceMotion: (reduceMotion: boolean) => void
    toggleSidebar: () => void
  }
>()(
  persist(
    (set) => ({
      appearance: 'system',
      sidebarCollapsed: false,
      reduceMotion: false,
      setAppearance: (appearance) => set({ appearance }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
    }),
    {
      name: 'moodlepilot-preferences',
      merge: (persisted, current) => {
        const result = z.safeParse(preferencesSchema, persisted)
        return result.success ? { ...current, ...result.data } : current
      },
      partialize: ({ appearance, sidebarCollapsed, reduceMotion }) => ({
        appearance,
        sidebarCollapsed,
        reduceMotion,
      }),
    },
  ),
)
