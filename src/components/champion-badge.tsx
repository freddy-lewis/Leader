import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { CHAMPION_RULE, championReasons, type Engagement } from "@/lib/engagement"
import { cn } from "@/lib/utils"

/** "Champion", with a tooltip saying what a champion is and why this person is one. */
export function ChampionBadge({ record, plain, className }: { record: Engagement; plain?: boolean; className?: string }) {
  const why = championReasons(record)
  const label = plain ? (
    <span tabIndex={0} className={cn("cursor-help text-xs text-emerald-700 underline decoration-dotted underline-offset-2 dark:text-emerald-400", className)}>
      Champion
    </span>
  ) : (
    <Badge tabIndex={0} variant="outline" className={cn("cursor-help border-emerald-600/40 font-normal text-emerald-700 dark:text-emerald-400", className)}>
      Champion
    </Badge>
  )
  return (
    <Tooltip>
      <TooltipTrigger asChild onClick={(e) => e.stopPropagation()}>
        {label}
      </TooltipTrigger>
      <TooltipContent className="flex max-w-xs flex-col items-start gap-1">
        {why.length > 0 && <p className="font-medium">{why.join(" · ")}</p>}
        <p>{CHAMPION_RULE}</p>
      </TooltipContent>
    </Tooltip>
  )
}
