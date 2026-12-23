import type { ComponentType } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTeam } from "@/lib/pipeline"
import { useViewingAs } from "@/lib/team"
import {
  BarChart3Icon,
  BriefcaseBusinessIcon,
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
} from "@/components/ui/sidebar"
import { EnrichmentProgress } from "@/components/enrichment-progress"
import { href, type Route } from "@/lib/router"

interface NavItem {
  title: string
  icon: ComponentType
  route?: Route // items without a route are planned but not built yet
  badge?: string | number
}

export function AppSidebar({ route, eventCount }: { route: Route; eventCount: number }) {
  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: "Events",
      items: [
        { title: "All events", icon: CalendarDaysIcon, route: "/events", badge: eventCount || undefined },
      ],
    },
    {
      label: "People",
      items: [
        { title: "Master list", icon: ContactIcon, route: "/people" },
        { title: "Win-back", icon: HeartHandshakeIcon, route: "/win-back" },
        { title: "Speaker Scout", icon: MicIcon, route: "/speakers" },
        { title: "Career moves", icon: TrendingUpIcon, route: "/career-moves" },
        { title: "Recycle bin", icon: Trash2Icon, route: "/recycle-bin" },
        { title: "Privacy", icon: ShieldCheckIcon, route: "/privacy" },
      ],
    },
    {
      label: "Guests",
      items: [
        { title: "Guest list", icon: UsersIcon, route: "/guests" },
        { title: "Check-in", icon: ScanLineIcon, route: "/checkin" },
        { title: "Email guests", icon: MailIcon, route: "/emails" },
      ],
    },
    {
      label: "Go-to-market",
      items: [
        { title: "My team", icon: UsersRoundIcon, route: "/team" },
        { title: "Today", icon: SunIcon, route: "/today" },
        { title: "Leads", icon: TargetIcon, route: "/leads" },
        { title: "Accounts", icon: BriefcaseBusinessIcon, route: "/accounts" },
        { title: "Signals", icon: RadarIcon, route: "/signals" },
        { title: "Event playbook", icon: ClipboardListIcon, route: "/playbook" },
        { title: "Follow-ups", icon: ListTodoIcon, route: "/follow-ups" },
        { title: "Event impact", icon: HandCoinsIcon, route: "/impact" },
      ],
    },
    {
      label: "Insights",
      items: [
        { title: "Analytics", icon: BarChart3Icon, route: "/analytics" },
        { title: "Audience mix", icon: PieChartIcon, route: "/mix" },
        { title: "Turnout", icon: UserCheckIcon, route: "/turnout" },
        { title: "Topic demand", icon: LightbulbIcon, route: "/topics" },
        { title: "Organisations", icon: Building2Icon, route: "/organisations" },
      ],
    },
  ]

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <a href={href("/events")}>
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
        {groups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <NavLink key={item.title} item={item} active={item.route === route} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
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
