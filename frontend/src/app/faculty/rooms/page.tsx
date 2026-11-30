'use client'

import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import {
  DoorOpen,
  Loader2,
  Pencil,
  Plus,
  Power,
  Trash2,
} from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import type { CreateRoomInput, Room, UpdateRoomInput, User } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FilterBar, FilterChipGroup, FilterField } from '@/components/FilterBar'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { matchesQuery } from '@/lib/list-search'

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

const FILTER_SCHEMA = {
  show: { defaultValue: '', allowed: ['active', 'inactive'] },
  q: { defaultValue: '' },
} as const

const createdLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })

function RoomRowActions({
  room,
  busy,
  touchTarget = false,
  onEdit,
  onToggleActive,
  onDelete,
}: {
  room: Room
  busy: boolean
  touchTarget?: boolean
  onEdit: (room: Room) => void
  onToggleActive: (room: Room) => void
  onDelete: (room: Room) => void
}) {
  const touchClass = touchTarget ? 'min-h-11' : undefined
  return (
    <div className={touchTarget ? 'flex flex-wrap gap-2' : 'flex flex-wrap justify-end gap-2'}>
      <Button variant="outline" size="sm" className={touchClass} onClick={() => onEdit(room)}>
        <Pencil className="h-3.5 w-3.5" /> Edit
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={touchClass}
        disabled={busy}
        onClick={() => onToggleActive(room)}
      >
        <Power className="h-3.5 w-3.5" /> {room.isActive ? 'Deactivate' : 'Activate'}
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={`${touchClass ?? ''} border-red-700 text-red-700 hover:bg-red-50 dark:border-red-400 dark:text-red-300 dark:hover:bg-red-950/40`}
        disabled={busy}
        onClick={() => onDelete(room)}
      >
        <Trash2 className="h-3.5 w-3.5" /> Delete
      </Button>
    </div>
  )
}

function RoomsContent() {
  const router = useRouter()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { show, q } = filters.values
  const [user, setUser] = useState<User | null>(null)
  const [rooms, setRooms] = useState<Room[]>([])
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
  }, [user, reloadKey])

  const visible = useMemo(
    () =>
      rooms.filter((room) => {
        if (show === 'active' && !room.isActive) return false
        if (show === 'inactive' && room.isActive) return false
        return matchesQuery(q, [room.code, room.name, room.building])
      }),
    [rooms, show, q],
  )

  if (!user) return null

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

      <main className="flex-1 overflow-y-auto">
        <div className="p-6 md:p-8 max-w-7xl mx-auto">
          <div className="flex flex-col gap-4 mb-8 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                Institution catalog
              </p>
              <h1 className="text-3xl font-heading font-bold text-maroon dark:text-white flex items-center gap-3">
                <DoorOpen className="h-7 w-7" aria-hidden="true" />
                Rooms
              </h1>
              <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                The room catalog teachers pick from when scheduling classes. Occupied rooms are flagged in
                the pickers; deleting is only possible while nothing references the room.
              </p>
            </div>
            <Button onClick={openCreate} className="w-full md:w-auto">
              <Plus className="w-4 h-4" />
              New room
            </Button>
          </div>

          {error ? (
            <div className="mb-6">
              <ErrorDisplay message={error} onRetry={refresh} />
            </div>
          ) : null}

          <FilterBar
            className="mb-6"
            onClear={() => filters.setFilters({ show: '', q: '' })}
            activeCount={[show, q].filter(Boolean).length}
            label="Room filters"
          >
            <FilterChipGroup
              label="Show"
              value={show}
              onChange={(value) => filters.setFilter('show', value)}
              options={[
                { value: '', label: `All (${rooms.length})` },
                { value: 'active', label: `Active (${rooms.filter((room) => room.isActive).length})` },
                { value: 'inactive', label: `Inactive (${rooms.filter((room) => !room.isActive).length})` },
              ]}
            />
            <FilterField id="room-search" label="Search" className="min-w-[12rem] flex-1">
              <Input
                id="room-search"
                type="search"
                value={q}
                onChange={(event) => filters.setFilter('q', event.target.value)}
                placeholder="Code, name, or building"
                className="h-9 rounded-none"
              />
            </FilterField>
          </FilterBar>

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
              {loading && rooms.length === 0 ? (
                <div className="flex min-h-64 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-zinc-400" aria-label="Loading rooms" />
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
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Code</th>
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Name</th>
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Building</th>
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Capacity</th>
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Status</th>
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Sections</th>
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Created</th>
                        <th className="px-5 py-3 text-right font-medium text-zinc-500 dark:text-zinc-400">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((room) => (
                        <tr
                          key={room.id}
                          className="border-b border-zinc-100 align-top hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                        >
                          <td className="px-5 py-3 font-medium text-zinc-900 dark:text-zinc-100">{room.code}</td>
                          <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{room.name ?? '—'}</td>
                          <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{room.building ?? '—'}</td>
                          <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">
                            {room.capacity === undefined || room.capacity === null ? '—' : room.capacity}
                          </td>
                          <td className="px-5 py-3">
                            <Badge variant={room.isActive ? 'active' : 'inactive'}>
                              {room.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{room.sectionCount ?? 0}</td>
                          <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{createdLabel(room.createdAt)}</td>
                          <td className="px-5 py-3 text-right">
                            <RoomRowActions
                              room={room}
                              busy={busyRoomId === room.id && (toggling || deleting)}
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
                  {visible.map((room) => (
                    <div key={room.id} className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 basis-40 break-words text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {room.code}
                        </p>
                        <Badge variant={room.isActive ? 'active' : 'inactive'}>
                          {room.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                        <div className="min-w-0">
                          <dt className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Name</dt>
                          <dd className="mt-0.5 break-words text-zinc-600 dark:text-zinc-400">{room.name ?? '—'}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Building</dt>
                          <dd className="mt-0.5 break-words text-zinc-600 dark:text-zinc-400">{room.building ?? '—'}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Capacity</dt>
                          <dd className="mt-0.5 text-zinc-600 dark:text-zinc-400">
                            {room.capacity === undefined || room.capacity === null ? '—' : room.capacity}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Sections</dt>
                          <dd className="mt-0.5 text-zinc-600 dark:text-zinc-400">{room.sectionCount ?? 0}</dd>
                        </div>
                        <div className="col-span-2 min-w-0">
                          <dt className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Created</dt>
                          <dd className="mt-0.5 text-zinc-600 dark:text-zinc-400">{createdLabel(room.createdAt)}</dd>
                        </div>
                      </dl>
                      <RoomRowActions
                        room={room}
                        busy={busyRoomId === room.id && (toggling || deleting)}
                        touchTarget
                        onEdit={openEdit}
                        onToggleActive={toggleActive}
                        onDelete={removeRoom}
                      />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>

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
              The code is what teachers see in the pickers; occupancy is tracked per room code.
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
    <Suspense fallback={null}>
      <RoomsContent />
    </Suspense>
  )
}
