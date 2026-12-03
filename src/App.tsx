import { useEffect, useState } from "react"
import { ToastContainer, toast } from "react-toastify"

import { AppSidebar } from "@/components/app-sidebar"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useEvents } from "@/lib/events"
import { navigate, useRoute, type Route } from "@/lib/router"
import { CreateEventPage } from "@/pages/create-event-page"
import { EventsPage } from "@/pages/events-page"
import { EventDetailPage } from "@/pages/event-detail-page"
import { GuestsPage } from "@/pages/guests-page"
import { PeoplePage } from "@/pages/people-page"
import { RecycleBinPage } from "@/pages/recycle-bin-page"
import { AnalyticsPage } from "@/pages/analytics-page"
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
  "/recycle-bin": "Recycle bin",
  "/analytics": "Analytics",
}

/** Follow the OS light/dark setting (shadcn themes key off the `.dark` class). */
function useSystemTheme() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const apply = () => document.documentElement.classList.toggle("dark", mq.matches)
    apply()
    mq.addEventListener("change", apply)
    return () => mq.removeEventListener("change", apply)
  }, [])
}

export default function App() {
  useSystemTheme()
  const { route, eventId, token } = useRoute()
  const { events, loading, error, reload, addEvent, updateEvent, deleteEvent } = useEvents()
  // Lives here so the open guest list survives switching pages.
  const [openListId, setOpenListId] = useState<string | null>(null)

  useEffect(() => {
    const name = route === "/event" ? events.find((e) => e.id === eventId)?.name : undefined
    document.title = `${name ?? TITLES[route]} · Leader`
  }, [route, eventId, events])

  // A guest's RSVP page stands alone, without Leader's sidebar.
  if (route === "/rsvp" && token) return <RsvpPage token={token} />

  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar route={route === "/event" || route === "/events/new" ? "/events" : route} eventCount={events.length} />
        <SidebarInset className="min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
            <span className="text-sm font-medium">{TITLES[route]}</span>
            {import.meta.env.VITE_SANDBOX && (
              <span className="ml-auto rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                Sandbox copy: changes here don’t affect your real data
              </span>
            )}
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
            {route === "/recycle-bin" && <RecycleBinPage onRestored={reload} />}
            {route === "/analytics" && <AnalyticsPage events={events} />}
          </div>
        </SidebarInset>
      </SidebarProvider>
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
