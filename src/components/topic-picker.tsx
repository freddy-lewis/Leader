import { useState } from "react"
import { PlusIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

/** Chips for the chosen topics plus an "Add topic" menu that also accepts new topics. */
export function TopicPicker({
  value,
  options,
  onChange,
  id,
}: {
  value: string[]
  options: string[]
  onChange: (next: string[]) => void
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase())
  const typed = query.trim()
  const canCreate = typed && !options.some((o) => o.toLowerCase() === typed.toLowerCase()) && !has(typed)

  const add = (t: string) => {
    if (!has(t)) onChange([...value, t])
    setQuery("")
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((t) => (
        <Badge key={t} variant="secondary" className="gap-1 pr-1 font-normal">
          {t}
          <button
            type="button"
            onClick={() => onChange(value.filter((v) => v !== t))}
            className="rounded-sm p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
            aria-label={`Remove ${t}`}
          >
            <XIcon className="size-3" />
          </button>
        </Badge>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button id={id} type="button" variant="outline" size="sm" className="h-6 border-dashed px-2 text-xs">
            <PlusIcon className="size-3" />
            Add topic
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search or type a new topic…" value={query} onValueChange={setQuery} />
            <CommandList className="max-h-72">
              <CommandEmpty>{typed ? null : "No topics."}</CommandEmpty>
              {canCreate && (
                <CommandGroup>
                  <CommandItem value={`__create ${typed}`} onSelect={() => add(typed)}>
                    <PlusIcon />
                    Add “{typed}”
                  </CommandItem>
                </CommandGroup>
              )}
              <CommandGroup>
                {options
                  .filter((o) => !has(o))
                  .map((o) => (
                    <CommandItem key={o} value={o} onSelect={() => add(o)}>
                      {o}
                    </CommandItem>
                  ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
