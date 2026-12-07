import type { ComponentType } from "react"
import { ChevronDownIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { FacetOption } from "@/lib/people"

/** Searchable multi-select filter with a count next to each value. */
export function FacetFilter({
  title,
  icon: Icon,
  options,
  selected,
  onChange,
  plural,
  open,
  onOpenChange,
}: {
  title: string
  /** Plural for the search placeholder when adding "s" is wrong, e.g. "seniority levels". */
  plural?: string
  icon: ComponentType<{ className?: string }>
  options: FacetOption[]
  selected: Set<string>
  onChange: (next: Set<string>) => void
  /** Control whether the list is open (e.g. to open it from elsewhere on the page). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const toggle = (key: string) => {
    const next = new Set(selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    onChange(next)
  }

  // Keep selected values visible even if other filters reduce their count to 0.
  const shown = [
    ...options,
    ...[...selected]
      .filter((k) => !options.some((o) => o.key === k))
      .map((k) => ({ key: k, label: k, count: 0 })),
  ]

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="border-dashed">
          <Icon className="size-3.5" />
          {title}
          {selected.size > 0 && (
            <Badge variant="secondary" className="ml-0.5 rounded-sm px-1.5 font-normal">
              {selected.size}
            </Badge>
          )}
          <ChevronDownIcon className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command>
          <CommandInput placeholder={`Search ${plural ?? `${title.toLowerCase()}s`}…`} />
          <CommandList className="max-h-80">
            <CommandEmpty>No matches.</CommandEmpty>
            <CommandGroup>
              {shown.map((o) => (
                <CommandItem
                  key={o.key}
                  value={`${o.label} ${o.key}`}
                  data-checked={selected.has(o.key)}
                  onSelect={() => toggle(o.key)}
                >
                  <span
                    title={o.label}
                    className={`min-w-0 flex-1 truncate ${o.key.startsWith("__") ? "text-muted-foreground italic" : ""}`}
                  >
                    {o.label}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{o.count}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            {selected.size > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem onSelect={() => onChange(new Set())} className="justify-center">
                    Clear {title.toLowerCase()} filter
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
