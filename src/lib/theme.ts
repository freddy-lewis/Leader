import { useEffect, useState } from "react"

export type Theme = "light" | "dark"

/** Where the chosen theme is remembered. index.html reads the same key before the app loads. */
const KEY = "leader-theme"

const systemTheme = (): Theme => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")

function savedTheme(): Theme | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === "light" || v === "dark" ? v : null
  } catch {
    return null
  }
}

/**
 * Light or dark mode. Follows the OS setting until you pick one with the
 * toggle; the pick is remembered in this browser. shadcn themes key off the
 * `.dark` class on <html>.
 */
export function useTheme() {
  const [chosen, setChosen] = useState<Theme | null>(savedTheme)
  const [system, setSystem] = useState<Theme>(systemTheme)
  const theme = chosen ?? system

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => setSystem(systemTheme())
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark")
  }, [theme])

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark"
    setChosen(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Private window or storage blocked: the choice lasts until reload.
    }
  }

  return { theme, toggle }
}
