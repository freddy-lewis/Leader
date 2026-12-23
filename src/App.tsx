import { useEffect, useState } from "react"
import { ToastContainer, toast } from "react-toastify"
import { MoonIcon, SunIcon } from "lucide-react"

import { AppSidebar } from "@/components/app-sidebar"
import { LookupOffer } from "@/components/lookup-offer"
import { RefreshOffer } from "@/components/refresh-offer"
import { Separator } from "@/components/ui/separator"
import { Button } from "@/components/ui/button"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { useEvents } from "@/lib/events"
import { navigate, useRoute, type Route } from "@/lib/router"
import { useTheme } from "@/lib/theme"
import { CreateEventPage } from "@/pages/create-event-page"
import { EventsPage } from "@/pages/events-page"
import { EventDetailPage } from "@/pages/event-detail-page"
import { GuestsPage } from "@/pages/guests-page"
import { PeoplePage } from "@/pages/people-page"
import { PlaybookPage } from "@/pages/playbook-page"
import { PrivacyPage } from "@/pages/privacy-page"
import { RecycleBinPage } from "@/pages/recycle-bin-page"
import { CareerMovesPage } from "@/pages/career-moves-page"
import { LeadsPage } from "@/pages/leads-page"
import { AccountsPage } from "@/pages/accounts-page"
import { FollowUpsPage } from "@/pages/follow-ups-page"
import { TodayPage } from "@/pages/today-page"
import { TeamPage } from "@/pages/team-page"
import { ImpactPage } from "@/pages/impact-page"
import { SignalsPage } from "@/pages/signals-page"
import { WinBackPage } from "@/pages/win-back-page"
import { SpeakersPage } from "@/pages/speakers-page"
import { ApprovalsPage } from "@/pages/approvals-page"
import { AudienceMixPage } from "@/pages/audience-mix-page"
import { CheckinPage } from "@/pages/checkin-page"
import { AnalyticsPage } from "@/pages/analytics-page"
import { TurnoutPage } from "@/pages/turnout-page"
import { TopicsPage } from "@/pages/topics-page"
import { OrganisationPage, OrganisationsPage } from "@/pages/organisations-page"
import { EmailsPage } from "@/pages/emails-page"
import { RsvpPage } from "@/pages/rsvp-page"

const TITLES: Record<Route, string> = {
  "/events": "All events",
  "/events/new": "Create event",
  "/event": "Event",
  "/emails": "Email guests",
  "/rsvp": "RSVP",
  "/guests": "Guest list",
  "/people": "People",
  "/win-back": "Win-back",
  "/speakers": "Speaker Scout",
  "/career-moves": "Career moves",
  "/team": "My team",
  "/today": "Today",
  "/leads": "Leads",
  "/accounts": "Accounts",
  "/follow-ups": "Follow-ups",
  "/impact": "Event impact",
  "/signals": "Signals",
  "/playbook": "Event playbook",
  "/approvals": "Smart approvals",
  "/mix": "Audience mix",
  "/checkin": "Check-in",
  "/recycle-bin": "Recycle bin",
  "/privacy": "Privacy",
  "/analytics": "Analytics",
  "/turnout": "Turnout",
  "/topics": "Topic demand",
  "/organisations": "Organisations",
  "/organisation": "Organisation",
}

export default function App() {
  const { theme, toggle: toggleTheme } = useTheme()
  const { route, eventId, token, org } = useRoute()
  const { events, loading, error, reload, addEvent, updateEvent, deleteEvent } = useEvents()
  // Lives here so the open guest list survives switching pages.
  const [openListId, setOpenListId] = useState<string | null>(null)

  useEffect(() => {
    const name = route === "/event" ? events.find((e) => e.id === eventId)?.name : route === "/organisation" ? org : undefined
    document.title = `${name ?? TITLES[route]} · Leader`
  }, [route, eventId, events, org])

  // A guest's RSVP page stands alone, without Leader's sidebar.
  if (route === "/rsvp" && token) return <RsvpPage token={token} />

  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar route={route === "/event" || route === "/events/new" ? "/events" : route === "/organisation" ? "/organisations" : route} eventCount={events.length} />
        <SidebarInset className="min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/60 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
            <span className="text-sm font-medium">{TITLES[route]}</span>
            <div className="ml-auto flex items-center gap-2">
              {import.meta.env.VITE_SANDBOX && (
                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                  Sandbox copy: changes here don’t affect your real data
                </span>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={toggleTheme}
                    aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  >
                    {theme === "dark" ? <SunIcon /> : <MoonIcon />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{theme === "dark" ? "Light mode" : "Dark mode"}</TooltipContent>
              </Tooltip>
            </div>
          </header>

          <div className="mx-auto w-full max-w-[1600px] p-4 sm:p-6">
            {route === "/events" && (
              <EventsPage events={events} loading={loading} error={error} onRetry={reload} onUpdate={updateEvent} onDelete={deleteEvent} onGuestsSaved={reload} />
            )}
            {route === "/event" && eventId && (
              <EventDetailPage eventId={eventId} events={events} loading={loading} onUpdate={updateEvent} onGuestsSaved={reload} />
            )}
            {route === "/events/new" && (
              <CreateEventPage
                events={events}
                onCreate={async (e) => {
                  await addEvent(e)
                  toast.success(
                    `Event created: ${e.name}${e.guestIds.length ? ` with ${e.guestIds.length.toLocaleString()} ${e.guestIds.length === 1 ? "guest" : "guests"} to invite` : ""}`,
                  )
                  navigate("/events")
                }}
              />
            )}
            {route === "/emails" && <EmailsPage events={events} eventId={eventId} loading={loading} />}
            {route === "/guests" && (
              <GuestsPage openId={openListId} onOpen={setOpenListId} events={events} onEventsChanged={reload} />
            )}
            {route === "/people" && <PeoplePage events={events} />}
            {route === "/win-back" && <WinBackPage events={events} />}
            {route === "/speakers" && <SpeakersPage events={events} />}
            {route === "/career-moves" && <CareerMovesPage />}
            {route === "/team" && <TeamPage events={events} />}
            {route === "/today" && <TodayPage events={events} />}
            {route === "/leads" && <LeadsPage events={events} />}
            {route === "/accounts" && <AccountsPage events={events} />}
            {route === "/follow-ups" && <FollowUpsPage events={events} />}
            {route === "/impact" && <ImpactPage events={events} />}
            {route === "/signals" && <SignalsPage events={events} />}
            {route === "/checkin" && <CheckinPage key={eventId ?? ""} events={events} eventId={eventId} loading={loading} onChanged={reload} />}
            {route === "/mix" && <AudienceMixPage key={eventId ?? ""} events={events} eventId={eventId} loading={loading} />}
            {route === "/playbook" && <PlaybookPage key={eventId ?? ""} events={events} eventId={eventId} loading={loading} />}
            {route === "/approvals" && <ApprovalsPage key={eventId ?? ""} events={events} eventId={eventId} />}
            {route === "/recycle-bin" && <RecycleBinPage onRestored={reload} />}
            {route === "/privacy" && <PrivacyPage />}
            {route === "/analytics" && <AnalyticsPage events={events} />}
            {route === "/turnout" && <TurnoutPage events={events} loading={loading} onSaved={reload} />}
            {route === "/topics" && <TopicsPage events={events} />}
            {route === "/organisations" && <OrganisationsPage events={events} />}
            {route === "/organisation" && org && <OrganisationPage key={org} events={events} name={org} />}
          </div>
        </SidebarInset>
      </SidebarProvider>
      <LookupOffer />
      <RefreshOffer />
      <ToastContainer
        position="bottom-right"
        autoClose={4000}
        newestOnTop
        pauseOnFocusLoss={false}
        closeOnClick
        limit={4}
      />
    </TooltipProvider>
  )
}
