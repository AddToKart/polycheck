'use client'

import { Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarDays, Pencil, Plus, Power, Trash2, DoorOpen } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import type { CreateRoomInput, Room, RoomLiveStatus, RoomStatusEntry, UpdateRoomInput, User } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { LiveDot } from '@/components/visual/visual'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { RoomScheduleDialog } from '@/components/rooms/RoomScheduleDialog'
import { ROOM_STATUS_LABELS, ROOM_STATUS_STYLES, bookingWho, roomStatusDetail } from '@/lib/room-status'
import { formatTime } from '@/lib/calendar-utils'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { PageHeader, StatusTabs } from '@/components/list/ListParts'
import { RowMenu } from '@/components/list/RowMenu'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { matchesQuery } from '@/lib/list-search'
import { signedInAs, isSuperAdmin } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'
import { RowsSkeleton } from '@/components/visual/visual'

const DESKTOP_MEDIA_QUERY = '(min-width: 768px)'

function subscribeToDesktopLayout(onChange: () => void) {
  const query = window.matchMedia(DESKTOP_MEDIA_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/**
 * The desktop table and the phone card list carry the same names and actions.
 * Only the layout for the current breakpoint is mounted so text-based E2E
 * locators never see duplicate rows (same DOM gate as the Users console).
 */
function useDesktopLayout() {
  return useSyncExternalStore(
    subscribeToDesktopLayout,
    () => window.matchMedia(DESKTOP_MEDIA_QUERY).matches,
    () => true,
  )
}

const STATUS_FILTERS: RoomLiveStatus[] = ['available', 'occupied', 'reserved', 'inactive']
const PAGE_SIZE = 10
/** Rooms change as classes start and end. */
const STATUS_REFRESH_MS = 60_000

const FILTER_SCHEMA = {
  status: { defaultValue: '', allowed: ['available', 'occupied', 'reserved', 'inactive'] },
  building: { defaultValue: '' },
  q: { defaultValue: '' },
} as const

/** Room 2 comes before Room 103. */
const byCode = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

const roomDescription = (room: Room) =>
  [
    room.name && room.name !== room.code ? room.name : null,
    room.building,
    room.capacity === undefined || room.capacity === null ? null : `${room.capacity} seats`,
    room.sectionCount ? `${room.sectionCount} section${room.sectionCount === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

/** A door in the color of what the room is doing, so a busy room stands out in the list. */
function RoomGlyph({ status }: { status?: keyof typeof ROOM_STATUS_STYLES }) {
  return (
    <span
      aria-hidden="true"
      className={`relative flex h-10 w-10 shrink-0 items-center justify-center ${status ? ROOM_STATUS_STYLES[status] : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800'}`}
    >
      <DoorOpen className="h-5 w-5" />
      {status === 'occupied' ? <LiveDot className="absolute -right-1 -top-1" /> : null}
    </span>
  )
}

function StatusPill({ status }: { status: RoomLiveStatus | undefined }) {
  if (!status) return <span className="text-zinc-400">—</span>
  return (
    <span
      className={`inline-block whitespace-nowrap px-2 py-0.5 text-xs font-bold uppercase tracking-wider ${ROOM_STATUS_STYLES[status]}`}
    >
      {ROOM_STATUS_LABELS[status]}
    </span>
  )
}

function StatusDetail({ entry }: { entry: RoomStatusEntry | undefined }) {
  return (
    <>
      <span className="block">{roomStatusDetail(entry)}</span>
      {entry?.current ? <span className="block text-xs text-zinc-500">{bookingWho(entry.current)}</span> : null}
    </>
  )
}

const nextLabel = (entry: RoomStatusEntry | undefined) =>
  entry?.next ? `${formatTime(entry.next.startTime)} · ${entry.next.teacherName}` : 'None today'

function RoomRowActions({
  room,
  busy,
  touchTarget = false,
  onSchedule,
  onEdit,
  onToggleActive,
  onDelete,
}: {
  room: Room
  busy: boolean
  touchTarget?: boolean
  onSchedule: (room: Room) => void
  onEdit: (room: Room) => void
  onToggleActive: (room: Room) => void
  onDelete: (room: Room) => void
}) {
  const touchClass = touchTarget ? 'min-h-11' : ''
  const toggleLabel = room.isActive ? 'Deactivate' : 'Activate'
  return (
    <div className={touchTarget ? 'flex items-center gap-2' : 'flex items-center justify-end gap-2'}>
      <Button variant="outline" size="sm" className={touchClass} onClick={() => onSchedule(room)}>
        <CalendarDays className="h-3.5 w-3.5" /> Schedule
      </Button>
      <RowMenu
        label={`More actions for ${room.code}`}
        actions={[
          { label: 'Edit', icon: <Pencil />, onSelect: () => onEdit(room) },
          { label: toggleLabel, icon: <Power />, disabled: busy, onSelect: () => onToggleActive(room) },
          { label: 'Delete', icon: <Trash2 />, disabled: busy, destructive: true, onSelect: () => onDelete(room) },
        ]}
      />
    </div>
  )
}

function RoomsContent() {
  const router = useRouter()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { status, building, q } = filters.values
  const [user, setUser] = useState<User | null>(signedInAs<User>(isSuperAdmin))
  const [rooms, setRooms, roomsKnown] = useRemembered<Room[]>('rooms:catalog', [])
  const [statuses, setStatuses] = useRemembered<Map<string, RoomStatusEntry>>('rooms:statuses', new Map())
  const [statusError, setStatusError] = useState<string | null>(null)
  const [statusKey, setStatusKey] = useState(0)
  const [scheduleRoom, setScheduleRoom] = useState<Room | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Room | null>(null)
  const [form, setForm] = useState({ code: '', name: '', building: '', capacity: '' })
  const [formError, setFormError] = useState<string | null>(null)
  const [pageError, setPageError] = useState<string | null>(null)
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null)
  const desktopLayout = useDesktopLayout()
  const { run, isPending } = useRunMutation()
  const saving = isPending('save')
  const toggling = isPending('toggle')
  const deleting = isPending('delete')

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu) {
      router.push('/')
      return
    }
    if (cu.role !== 'super_admin') {
      router.push('/')
      return
    }
    setUser(cu)
  }, [router])

  useEffect(() => {
    // The catalog is only fetched once the super-admin check has passed, so a
    // redirected non-admin never reads room data.
    if (!user || user.role !== 'super_admin') return
    let active = true
    setLoading(true)
    setError(null)
    // Super-admin console: `includeInactive` shows the whole catalog so
    // deactivated rooms stay curatable. Client-side filtering keeps one
    // request per reload instead of one per filter chip.
    api
      .getRooms(true)
      .then((list) => {
        if (active) setRooms(list)
      })
      .catch((cause) => {
        if (active) setError(describeMutationError(cause, 'Unable to load the room catalog.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user, reloadKey, setRooms])

  useEffect(() => {
    if (!user || user.role !== 'super_admin') return
    let active = true
    const loadStatuses = () => {
      api
        .getRoomStatuses()
        .then((list) => {
          if (!active) return
          setStatuses(new Map(list.map((entry) => [entry.roomId, entry])))
          setStatusError(null)
        })
        .catch((cause) => {
          if (active) setStatusError(describeMutationError(cause, 'Unable to check what the rooms are doing now.'))
        })
    }
    loadStatuses()
    const timer = window.setInterval(loadStatuses, STATUS_REFRESH_MS)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [user, reloadKey, statusKey, setStatuses])

  // An inactive room needs no status check to be shown as inactive.
  const statusOf = useCallback(
    (room: Room): RoomLiveStatus | undefined => (room.isActive ? statuses.get(room.id)?.status : 'inactive'),
    [statuses],
  )

  const visible = useMemo(
    () =>
      rooms
        .filter(
          (room) =>
            (!status || statusOf(room) === status) &&
            (!building || room.building === building) &&
            matchesQuery(q, [room.code, room.name, room.building]),
        )
        .sort((left, right) => byCode.compare(left.code, right.code)),
    [rooms, status, building, q, statusOf],
  )

  // A new filter starts at the first page; a refresh keeps the current one.
  useEffect(() => {
    setPage(1)
  }, [status, building, q])

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const shown = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  if (!user) return <PageLoading />

  const buildings = [...new Set(rooms.flatMap((room) => (room.building ? [room.building] : [])))].sort(byCode.compare)

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  const refresh = () => setReloadKey((key) => key + 1)

  const openCreate = () => {
    setEditTarget(null)
    setForm({ code: '', name: '', building: '', capacity: '' })
    setFormError(null)
    setDialogOpen(true)
  }

  const openEdit = (room: Room) => {
    setEditTarget(room)
    setForm({
      code: room.code,
      name: room.name ?? '',
      building: room.building ?? '',
      capacity: room.capacity === undefined || room.capacity === null ? '' : String(room.capacity),
    })
    setFormError(null)
    setDialogOpen(true)
  }

  const saveRoom = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!form.code.trim()) return
    setFormError(null)
    const created: CreateRoomInput = {
      code: form.code.trim(),
      ...(form.name.trim() ? { name: form.name.trim() } : {}),
      ...(form.building.trim() ? { building: form.building.trim() } : {}),
      ...(form.capacity.trim() ? { capacity: Number(form.capacity) } : {}),
    }
    // An edit sends the erased fields too, or an old name or capacity could never be removed.
    const changed: UpdateRoomInput = {
      code: form.code.trim(),
      name: form.name.trim(),
      building: form.building.trim(),
      capacity: form.capacity.trim() ? Number(form.capacity) : null,
    }
    await run(
      'save',
      () =>
        editTarget
          ? api.updateRoom(editTarget.id, changed)
          : api.createRoom(created),
      {
        errorTitle: editTarget ? 'Could not update the room' : 'Could not create the room',
        silent: true,
        onError: (cause) => {
          // Duplicate codes (409) and other fixable problems sit next to the
          // fields, not just in a toast.
          setFormError(describeMutationError(cause, 'Unable to save the room. Check the details.'))
        },
        onSuccess: () => {
          setDialogOpen(false)
          refresh()
        },
      },
    )
  }

  const toggleActive = (room: Room) => {
    setBusyRoomId(room.id)
    void run(
      'toggle',
      () => api.updateRoom(room.id, { isActive: !room.isActive }),
      {
        errorTitle: room.isActive ? 'Could not deactivate the room' : 'Could not activate the room',
        silent: true,
        onError: (cause) => {
          setPageError(describeMutationError(cause, 'Unable to update the room.'))
        },
        onSuccess: () => {
          setPageError(null)
          refresh()
        },
      },
    ).finally(() => setBusyRoomId(null))
  }

  const removeRoom = (room: Room) => {
    const inUse = room.sectionCount ?? 0
    if (
      !window.confirm(
        inUse > 0
          ? `Delete ${room.code}? It is referenced by ${inUse} section${inUse !== 1 ? 's' : ''} — the server will refuse and ask you to deactivate it instead.`
          : `Delete ${room.code}? This cannot be undone.`,
      )
    ) {
      return
    }
    setBusyRoomId(room.id)
    void run('delete', () => api.deleteRoom(room.id), {
      errorTitle: 'Could not delete the room',
      silent: true,
      onError: (cause) => {
        // Referenced rooms (409) stay in history: point the admin at the
        // deactivate action instead.
        setPageError(describeMutationError(cause, 'Unable to delete the room. Deactivate it instead.'))
      },
      onSuccess: () => {
        setPageError(null)
        refresh()
      },
    }).finally(() => setBusyRoomId(null))
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Rooms"
            description="What every room is doing right now."
            actions={
              <Button onClick={openCreate}>
                <Plus className="w-4 h-4" />
                New room
              </Button>
            }
          />
          <details className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            <summary className="cursor-pointer text-xs font-semibold hover:text-maroon dark:hover:text-golden">
              About rooms
            </summary>
            <p className="mt-1">
              Rooms are monitored, not reserved. This page shows what is running or scheduled in each room. A
              professor who picks a room another class already has is asked to confirm, and that is recorded in the
              Audit Log. Open a room’s schedule to see its classes for a day.
            </p>
          </details>

          {error ? (
            <div className="mb-6">
              <ErrorDisplay message={error} onRetry={refresh} />
            </div>
          ) : null}

          <StatusTabs
            label="Right now"
            className="mb-3"
            value={status}
            onChange={(value) => filters.setFilter('status', value)}
            tabs={[
              { value: '', label: 'All', count: rooms.length },
              ...STATUS_FILTERS.map((value) => ({
                value,
                label: ROOM_STATUS_LABELS[value],
                count: rooms.filter((room) => statusOf(room) === value).length,
              })),
            ]}
          />
          <FilterToolbar
            className="mb-4"
            label="Room filters"
            search={{
              id: 'room-search',
              value: q,
              onChange: (value) => filters.setFilter('q', value),
              placeholder: 'Code, name, or building',
            }}
            filters={
              buildings.length > 0
                ? [
                    {
                      kind: 'select',
                      id: 'room-building-filter',
                      label: 'Building',
                      main: true,
                      value: building,
                      allLabel: 'All buildings',
                      options: buildings.map((value) => ({ value, label: value })),
                      onChange: (value) => filters.setFilter('building', value),
                    },
                  ]
                : []
            }
            onClearAll={() => filters.setFilters({ status: '', building: '', q: '' })}
          />

          {statusError ? (
            <p role="status" className="mb-4 border border-zinc-300 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
              {statusError}{' '}
              <button type="button" className="font-bold underline" onClick={() => setStatusKey((key) => key + 1)}>
                Try again
              </button>
            </p>
          ) : null}

          {pageError ? (
            <p
              role="alert"
              className="mb-4 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
            >
              {pageError}
            </p>
          ) : null}

          <Card>
            <CardContent className="p-0">
              {loading && !roomsKnown ? (
                <div role="status" aria-label="Loading rooms">
                  <RowsSkeleton rows={5} />
                </div>
              ) : visible.length === 0 ? (
                <div className="p-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  {rooms.length === 0
                    ? 'No rooms in the catalog yet. Create the first one.'
                    : 'No room matches these filters.'}
                </div>
              ) : desktopLayout ? (
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[900px] text-sm">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50 text-left dark:border-zinc-800 dark:bg-zinc-800/50">
                        {['Room', 'Now', 'Details', 'Next class'].map((heading) => (
                          <th key={heading} className="px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">
                            {heading}
                          </th>
                        ))}
                        <th className="px-4 py-3 text-right font-medium text-zinc-500 dark:text-zinc-400">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((room) => (
                        <tr
                          key={room.id}
                          className="border-b border-zinc-100 align-top hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                        >
                          <td className="px-4 py-3">
                            <span className="flex items-center gap-3">
                              <RoomGlyph status={statusOf(room)} />
                              <span className="min-w-0">
                                <span className="block font-semibold text-zinc-900 dark:text-zinc-100">{room.code}</span>
                                <span className="block text-xs text-zinc-500">{roomDescription(room)}</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <StatusPill status={statusOf(room)} />
                          </td>
                          <td className="px-4 py-3 text-zinc-600 dark:text-zinc-300">
                            {room.isActive ? <StatusDetail entry={statuses.get(room.id)} /> : 'Hidden from room pickers'}
                          </td>
                          <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">
                            {room.isActive && statuses.has(room.id) ? nextLabel(statuses.get(room.id)) : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <RoomRowActions
                              room={room}
                              busy={busyRoomId === room.id && (toggling || deleting)}
                              onSchedule={setScheduleRoom}
                              onEdit={openEdit}
                              onToggleActive={toggleActive}
                              onDelete={removeRoom}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="divide-y divide-zinc-100 md:hidden dark:divide-zinc-800">
                  {shown.map((room) => (
                    <div key={room.id} className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
                          <RoomGlyph status={statusOf(room)} />
                          <div className="min-w-0">
                            <p className="break-words text-sm font-medium text-zinc-900 dark:text-zinc-100">{room.code}</p>
                            <p className="break-words text-xs text-zinc-500">{roomDescription(room)}</p>
                          </div>
                        </div>
                        <StatusPill status={statusOf(room)} />
                      </div>
                      {room.isActive && statuses.has(room.id) ? (
                        <div className="break-words text-xs text-zinc-600 dark:text-zinc-300">
                          <StatusDetail entry={statuses.get(room.id)} />
                          <p className="mt-1 text-zinc-500">Next class: {nextLabel(statuses.get(room.id))}</p>
                        </div>
                      ) : null}
                      <RoomRowActions
                        room={room}
                        busy={busyRoomId === room.id && (toggling || deleting)}
                        touchTarget
                        onSchedule={setScheduleRoom}
                        onEdit={openEdit}
                        onToggleActive={toggleActive}
                        onDelete={removeRoom}
                      />
                    </div>
                  ))}
                </div>
              )}
              {visible.length > PAGE_SIZE ? (
                <PaginationBar
                  page={currentPage}
                  totalPages={totalPages}
                  onPageChange={setPage}
                  totalItems={visible.length}
                  pageSize={PAGE_SIZE}
                  itemName="rooms"
                />
              ) : null}
            </CardContent>
          </Card>
        </div>
      </main>

      {scheduleRoom ? (
        <RoomScheduleDialog room={scheduleRoom} onClose={() => setScheduleRoom(null)} />
      ) : null}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && !saving) setDialogOpen(false)
        }}
      >
        <DialogContent className="w-[92vw] max-w-md rounded-none">
          <DialogHeader>
            <DialogTitle>{editTarget ? `Edit ${editTarget.code}` : 'New room'}</DialogTitle>
            <DialogDescription>
              The code is what professors see in the pickers; occupancy is tracked per room code.
            </DialogDescription>
          </DialogHeader>
          <form className="mt-5 space-y-4" onSubmit={saveRoom}>
            <div className="space-y-2">
              <Label htmlFor="room-code">Room code</Label>
              <Input
                id="room-code"
                value={form.code}
                onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))}
                maxLength={40}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="room-name">Name (optional)</Label>
              <Input
                id="room-name"
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                maxLength={100}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="room-building">Building (optional)</Label>
              <Input
                id="room-building"
                value={form.building}
                onChange={(event) => setForm((current) => ({ ...current, building: event.target.value }))}
                maxLength={100}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="room-capacity">Capacity (optional)</Label>
              <Input
                id="room-capacity"
                type="number"
                min={1}
                max={1000}
                value={form.capacity}
                onChange={(event) => setForm((current) => ({ ...current, capacity: event.target.value }))}
              />
            </div>
            {formError ? (
              <p role="alert" className="border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {formError}
              </p>
            ) : null}
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editTarget ? 'Save changes' : 'Create room'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** `useUrlFilters` reads search params, so the content renders behind a Suspense boundary. */
export default function RoomsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <RoomsContent />
    </Suspense>
  )
}
