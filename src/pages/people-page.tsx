import { useEffect, useMemo, useState } from "react"
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BriefcaseIcon,
  Building2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  DownloadIcon,
  SearchIcon,
  XIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { FacetFilter } from "@/components/facet-filter"
import { api } from "@/lib/api"
import { toCSV } from "@/lib/csv"
import { NOT_SPECIFIED, buildFacet, facetKey, type FacetOption, type Person } from "@/lib/people"
import { href } from "@/lib/router"
import { PageHeader } from "@/pages/events-page"

const Empty = () => <span className="text-muted-foreground/50">—</span>

const textSort = (a: string, b: string) => {
  if (a === b) return 0
  if (!a) return 1 // blanks last
  if (!b) return -1
  return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })
}

const columns: ColumnDef<Person>[] = [
  {
    id: "name",
    header: "Name",
    accessorFn: (p) => p.name,
    sortingFn: (a, b) => textSort(a.original.name, b.original.name),
    cell: ({ row: { original: p } }) => (
      <div className="flex flex-col">
        <span className="font-medium">{p.name || <span className="text-muted-foreground italic">No name</span>}</span>
        {p.email && (
          <a href={`mailto:${p.email}`} className="text-xs text-muted-foreground hover:text-primary hover:underline">
            {p.email}
          </a>
        )}
      </div>
    ),
  },
  {
    id: "organisation",
    header: "Organisation",
    accessorFn: (p) => p.organisation,
    sortingFn: (a, b) => textSort(a.original.organisation, b.original.organisation),
    cell: ({ getValue }) => {
      const v = getValue<string>()
      return v ? <span title={v} className="inline-block max-w-72 truncate align-bottom">{v}</span> : <Empty />
    },
  },
  {
    id: "role",
    header: "Role",
    accessorFn: (p) => p.role,
    sortingFn: (a, b) => textSort(a.original.role, b.original.role),
    cell: ({ getValue }) => {
      const v = getValue<string>()
      return v ? <span title={v} className="inline-block max-w-64 truncate align-bottom">{v}</span> : <Empty />
    },
  },
  {
    id: "lists",
    header: "Appears in",
    accessorFn: (p) => p.lists.length,
    cell: ({ row: { original: p } }) => (
      <Badge variant="secondary" title={p.lists.map((l) => l.fileName).join("\n")} className="font-normal">
        {p.lists.length} {p.lists.length === 1 ? "list" : "lists"}
      </Badge>
    ),
  },
]

export function PeoplePage() {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [orgs, setOrgs] = useState<Set<string>>(new Set())
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [sorting, setSorting] = useState<SortingState>([{ id: "name", desc: false }])

  useEffect(() => {
    let cancelled = false
    api<Person[]>("GET", "/people")
      .then((p) => !cancelled && setPeople(p))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [])

  const all = useMemo(() => people ?? [], [people])

  // Each filter's counts reflect the search and the *other* filter, so you can see
  // e.g. which roles exist at the organisations you've picked.
  const { filtered, orgOptions, roleOptions } = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matchesQuery = (p: Person) =>
      !q || [p.name, p.email, p.organisation, p.role].some((v) => v.toLowerCase().includes(q))
    const inOrgs = (p: Person) => !orgs.size || orgs.has(facetKey(p.organisation))
    const inRoles = (p: Person) => !roles.size || roles.has(facetKey(p.role))

    const searched = all.filter(matchesQuery)
    return {
      filtered: searched.filter((p) => inOrgs(p) && inRoles(p)),
      orgOptions: buildFacet(searched.filter(inRoles), "organisation"),
      roleOptions: buildFacet(searched.filter(inOrgs), "role"),
    }
  }, [all, query, orgs, roles])

  const allOrgs = useMemo(() => buildFacet(all, "organisation"), [all])
  const allRoles = useMemo(() => buildFacet(all, "role"), [all])

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: true,
    initialState: { pagination: { pageSize: 50 } },
  })

  const labelOf = (opts: FacetOption[], key: string) =>
    key === NOT_SPECIFIED ? "Not specified" : (opts.find((o) => o.key === key)?.label ?? key)

  function exportCsv() {
    const rows = table.getPrePaginationRowModel().rows.map(({ original: p }) => [
      p.name,
      p.email,
      p.organisation,
      p.role,
      p.lists.map((l) => l.fileName).join("; "),
    ])
    const csv = toCSV(["name", "email", "organisation", "role", "guest_lists"], rows)
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "people.csv"
    a.click()
    URL.revokeObjectURL(url)
  }

  const header = (
    <PageHeader
      title="People"
      description="Everyone from your imported guest lists, matched by email."
    />
  )

  if (error) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">{error}</p>
      </div>
    )
  }
  if (!people) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="py-16 text-center text-sm text-muted-foreground">Loading people…</p>
      </div>
    )
  }
  if (people.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">No people yet</p>
          <p className="text-sm text-muted-foreground">Import a guest list and everyone in it will show up here.</p>
          <Button asChild>
            <a href={href("/guests")}>Import a guest list</a>
          </Button>
        </div>
      </div>
    )
  }

  const filtering = query.trim() !== "" || orgs.size > 0 || roles.size > 0
  const count = (opts: FacetOption[]) => opts.filter((o) => o.key !== NOT_SPECIFIED).length
  const { pageIndex, pageSize } = table.getState().pagination
  const from = filtered.length ? pageIndex * pageSize + 1 : 0
  const to = Math.min((pageIndex + 1) * pageSize, filtered.length)

  return (
    <div className="flex flex-col gap-4">
      {header}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="People" value={people.length} />
        <Stat label="Organisations" value={count(allOrgs)} />
        <Stat label="Roles" value={count(allRoles)} />
        <Stat label="Showing" value={filtered.length} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search name, email, organisation, role…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-8"
          />
        </div>
        <FacetFilter title="Organisation" icon={Building2Icon} options={orgOptions} selected={orgs} onChange={setOrgs} />
        <FacetFilter title="Role" icon={BriefcaseIcon} options={roleOptions} selected={roles} onChange={setRoles} />
        {filtering && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQuery("")
              setOrgs(new Set())
              setRoles(new Set())
            }}
          >
            Reset
            <XIcon />
          </Button>
        )}
        <Button variant="outline" size="sm" className="sm:ml-auto" onClick={exportCsv}>
          <DownloadIcon />
          Export {filtering ? "filtered" : "all"}
        </Button>
      </div>

      {(orgs.size > 0 || roles.size > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {[...orgs].map((k) => (
            <Chip key={`o:${k}`} kind="Organisation" label={labelOf(allOrgs, k)} onRemove={() => setOrgs(without(orgs, k))} />
          ))}
          {[...roles].map((k) => (
            <Chip key={`r:${k}`} kind="Role" label={labelOf(allRoles, k)} onRemove={() => setRoles(without(roles, k))} />
          ))}
        </div>
      )}

      <div className="max-h-[calc(100vh-24rem)] min-h-64 overflow-auto rounded-xl border bg-card">
        <Table className="min-w-[720px]">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((h) => {
                  const sorted = h.column.getIsSorted()
                  return (
                    <TableHead key={h.id} className="px-1" aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="font-medium text-muted-foreground data-[sorted=true]:text-foreground"
                        data-sorted={!!sorted}
                        onClick={h.column.getToggleSortingHandler()}
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {sorted === "asc" ? <ArrowUpIcon /> : sorted === "desc" ? <ArrowDownIcon /> : <ChevronsUpDownIcon className="opacity-40" />}
                      </Button>
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.original.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="h-32 text-center text-muted-foreground">
                  No people match these filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <span className="tabular-nums">
          Showing {from.toLocaleString()}–{to.toLocaleString()} of {filtered.length.toLocaleString()}
          {filtered.length !== people.length && ` (filtered from ${people.length.toLocaleString()})`}
        </span>
        <div className="flex items-center gap-2">
          <span>Rows per page</span>
          <Select value={String(pageSize)} onValueChange={(v) => table.setPageSize(Number(v))}>
            <SelectTrigger size="sm" className="w-20">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[25, 50, 100, 250].map((n) => (
                <SelectItem key={n} value={String(n)}>{n}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="tabular-nums">Page {pageIndex + 1} of {Math.max(1, table.getPageCount())}</span>
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
            <ChevronRightIcon />
          </Button>
        </div>
      </div>
    </div>
  )
}

const without = (set: Set<string>, key: string) => {
  const next = new Set(set)
  next.delete(key)
  return next
}

function Chip({ kind, label, onRemove }: { kind: string; label: string; onRemove: () => void }) {
  return (
    <Badge variant="outline" className="h-6 gap-1 pr-1 font-normal">
      <span className="text-muted-foreground">{kind}:</span> {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${kind.toLowerCase()} filter ${label}`}
        className="ml-0.5 cursor-pointer rounded-sm p-0.5 hover:bg-muted"
      >
        <XIcon className="size-3" />
      </button>
    </Badge>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card size="sm" className="gap-0 py-3">
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  )
}
