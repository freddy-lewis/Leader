import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { InfoIcon } from "lucide-react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

/** Broadcast when an InfoTip opens, so the others close. */
const OPENED = "leader-infotip-opened"

/**
 * A small "i" button that explains a feature. Opens on click (or Enter/Space),
 * so it works with the keyboard and on touch screens, unlike a hover tooltip.
 * Only one is open at a time: opening one closes any other.
 */
export function InfoTip({
  title,
  children,
  className,
  align = "start",
}: {
  /** What it explains, e.g. "Win-back". Also names the button for screen readers. */
  title: string
  children: ReactNode
  className?: string
  align?: "start" | "center" | "end"
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  // Closed because another "i" opened: don't pull focus back here, or the new one would close again.
  const replaced = useRef(false)

  useEffect(() => {
    if (!open) return
    window.dispatchEvent(new CustomEvent(OPENED, { detail: id }))
    const closeIfOther = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) return
      replaced.current = true
      setOpen(false)
    }
    window.addEventListener(OPENED, closeIfOther)
    return () => window.removeEventListener(OPENED, closeIfOther)
  }, [open, id])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`About ${title}`}
          title={`About ${title}`}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted data-[state=open]:text-foreground",
            className,
          )}
        >
          <InfoIcon className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        className="w-80 text-sm"
        onClick={(e) => e.stopPropagation()}
        onOpenAutoFocus={() => (replaced.current = false)}
        onCloseAutoFocus={(e) => {
          if (replaced.current) e.preventDefault()
        }}
      >
        <p className="mb-1.5 font-medium">{title}</p>
        <div className="flex flex-col gap-2 text-muted-foreground [&_strong]:font-medium [&_strong]:text-foreground">{children}</div>
      </PopoverContent>
    </Popover>
  )
}
