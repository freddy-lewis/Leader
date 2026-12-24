import { useState, type ComponentType } from "react"
import { cn } from "@/lib/utils"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTeam } from "@/lib/pipeline"
import { useViewingAs } from "@/lib/team"
import {
  BarChart3Icon,
  BriefcaseBusinessIcon,
  ChevronRightIcon,
  Building2Icon,
  CalendarDaysIcon,
  ClipboardListIcon,
  ContactIcon,
  HandCoinsIcon,
  HeartHandshakeIcon,
  SunIcon,
  UsersRoundIcon,
  LightbulbIcon,
  ListTodoIcon,
  MailIcon,
  PieChartIcon,
  MicIcon,
  RadarIcon,
  ScanLineIcon,
  SettingsIcon,
  TargetIcon,
  TrendingUpIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UserCheckIcon,
  UsersIcon,
} from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { EnrichmentProgress } from "@/components/enrichment-progress"
import { href, type Route } from "@/lib/router"

interface NavItem {
  title: string
  icon: ComponentType
  route?: Route // items without a route are planned but not built yet
  badge?: string | number
}

const OPEN_KEY = "leader-sidebar-open"

function readOpen(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as Record<string, boolean>
  } catch {
    return {}
  }
}

export function AppSidebar({ route, eventCount }: { route: Route; eventCount: number }) {
  const { state } = useSidebar()
  const [open, setOpen] = useState<Record<string, boolean>>(readOpen)
  const main: NavItem[] = [
    { title: "Today", icon: SunIcon, route: "/today" },
    { title: "Leads", icon: TargetIcon, route: "/leads" },
    { title: "Accounts", icon: BriefcaseBusinessIcon, route: "/accounts" },
    { title: "Follow-ups", icon: ListTodoIcon, route: "/follow-ups" },
    { title: "Signals", icon: RadarIcon, route: "/signals" },
    { title: "Events", icon: CalendarDaysIcon, route: "/events", badge: eventCount || undefined },
  ]
  // Everything else, in groups that fold away. A group opens by itself when you're on one of its pages.
  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: "Event tools",
      items: [
        { title: "Check-in", icon: ScanLineIcon, route: "/checkin" },
        { title: "Email guests", icon: MailIcon, route: "/emails" },
        { title: "Event playbook", icon: ClipboardListIcon, route: "/playbook" },
        { title: "Guest lists", icon: UsersIcon, route: "/guests" },
      ],
    },
    {
      label: "Insights",
      items: [
        { title: "Event impact", icon: HandCoinsIcon, route: "/impact" },
        { title: "Analytics", icon: BarChart3Icon, route: "/analytics" },
        { title: "Audience mix", icon: PieChartIcon, route: "/mix" },
        { title: "Turnout", icon: UserCheckIcon, route: "/turnout" },
        { title: "Topic demand", icon: LightbulbIcon, route: "/topics" },
        { title: "Organisations", icon: Building2Icon, route: "/organisations" },
      ],
    },
    {
      label: "People",
      items: [
        { title: "Everyone", icon: ContactIcon, route: "/people" },
        { title: "Speaker Scout", icon: MicIcon, route: "/speakers" },
        { title: "Win-back", icon: HeartHandshakeIcon, route: "/win-back" },
        { title: "Career moves", icon: TrendingUpIcon, route: "/career-moves" },
      ],
    },
    {
      label: "Team and data",
      items: [
        { title: "My team", icon: UsersRoundIcon, route: "/team" },
        { title: "Privacy", icon: ShieldCheckIcon, route: "/privacy" },
        { title: "Recycle bin", icon: Trash2Icon, route: "/recycle-bin" },
      ],
    },
  ]

  function toggle(label: string, now: boolean) {
    const next = { ...open, [label]: !now }
    setOpen(next)
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next))
    } catch {
      // Private mode: the groups just won't remember.
    }
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <a href={href("/today")}>
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary font-semibold text-primary-foreground">
                  L
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-semibold">Leader</span>
                  <span className="truncate text-xs text-muted-foreground">Event manager</span>
                </div>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <ViewingAs />
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {main.map((item) => (
                <NavLink key={item.title} item={item} active={item.route === route} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {groups.map((group) => {
          const here = group.items.some((i) => i.route === route)
          // Folded to icons, every item shows; otherwise a group is open when chosen or when you're on one of its pages.
          const isOpen = state === "collapsed" || here || !!open[group.label]
          const id = `nav-${group.label.replace(/\W+/g, "-").toLowerCase()}`
          return (
            <SidebarGroup key={group.label} className="py-1">
              <SidebarGroupLabel asChild>
                <button
                  type="button"
                  onClick={() => toggle(group.label, isOpen)}
                  aria-expanded={isOpen}
                  aria-controls={id}
                  disabled={here}
                  className="w-full justify-between hover:text-sidebar-foreground disabled:cursor-default"
                >
                  {group.label}
                  <ChevronRightIcon className={cn("transition-transform", isOpen && "rotate-90", here && "opacity-0")} />
                </button>
              </SidebarGroupLabel>
              {isOpen && (
                <SidebarGroupContent id={id}>
                  <SidebarMenu>
                    {group.items.map((item) => (
                      <NavLink key={item.title} item={item} active={item.route === route} />
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              )}
            </SidebarGroup>
          )
        })}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <EnrichmentProgress />
          <NavLink item={{ title: "Settings", icon: SettingsIcon }} active={false} />
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon
  if (!item.route) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton disabled tooltip={`${item.title} (coming soon)`} className="opacity-60">
          <Icon />
          <span>{item.title}</span>
        </SidebarMenuButton>
        <SidebarMenuBadge className="text-[10px] font-normal text-muted-foreground">Soon</SidebarMenuBadge>
      </SidebarMenuItem>
    )
  }
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={item.title}>
        <a href={href(item.route)} aria-current={active ? "page" : undefined}>
          <Icon />
          <span>{item.title}</span>
        </a>
      </SidebarMenuButton>
      {item.badge !== undefined && <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )
}

/** "Viewing as": whose list Today and Follow-ups open on, and who owns what you add to the pipeline. */
function ViewingAs() {
  const { team, loaded } = useTeam()
  const [me, setMe] = useViewingAs()
  if (!loaded) return null
  if (!team.length)
    return (
      <a href={href("/team")} className="px-2 text-xs text-muted-foreground hover:text-primary group-data-[collapsible=icon]:hidden">
        Add your team →
      </a>
    )
  const value = team.includes(me) ? me : EVERYONE
  return (
    <div className="px-1 group-data-[collapsible=icon]:hidden">
      <Select value={value} onValueChange={(v) => setMe(v === EVERYONE ? "" : v)}>
        <SelectTrigger size="sm" className="w-full bg-background text-xs" aria-label="Viewing as">
          <span className="text-muted-foreground">Viewing as</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={EVERYONE}>Everyone</SelectItem>
          {team.map((m) => (
            <SelectItem key={m} value={m}>
              {m}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
const EVERYONE = "__everyone"
