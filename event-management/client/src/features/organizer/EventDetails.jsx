import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import StatusBadge from '../../components/ui/StatusBadge'
import { useEventRoom } from '../../lib/useEventRoom'
import { Button, ConfirmDialog, Modal, useToast } from '../../shared/ui'
import {
  addAttendee,
  announceToAttendees,
  deleteAttendee,
  deleteEvent,
  duplicateEvent,
  exportAttendeesCsvBlob,
  getAttendees,
  getEvent,
  getEventWaitlist,
  resendAttendeeTicket,
  submitEventForApproval,
  toggleCheckIn,
  undoCheckIn,
  updateAttendee,
  updateEventStatus,
} from './api'
import AttendeeForm from './AttendeeForm'
import AttendeeTable from './AttendeeTable'

const transitions = {
  draft: ['published', 'cancelled', 'archived'],
  published: ['ongoing', 'cancelled', 'archived'],
  ongoing: ['completed', 'cancelled'],
  completed: ['archived'],
  cancelled: ['archived'],
  archived: [],
}

function EventDetails() {
  const { id: routeId, slug } = useParams()
  const id = routeId || slug
  useEventRoom(id)
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [confirmState, setConfirmState] = useState(null)

  useEffect(() => {
    if (location.state?.toast) {
      showToast(location.state.toast, 'info')
    }
  }, [location.state, showToast])
  const [attendeePage, setAttendeePage] = useState(1)
  const [attendeeSearch, setAttendeeSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [attendeeRsvp, setAttendeeRsvp] = useState('')
  const [attendeeModal, setAttendeeModal] = useState(null)
  const [attendeeErrors, setAttendeeErrors] = useState({})
  const [announcement, setAnnouncement] = useState({ subject: '', message: '' })
  const [exportingCsv, setExportingCsv] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(attendeeSearch)
      setAttendeePage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [attendeeSearch])

  const eventQuery = useQuery({
    queryKey: ['organizer-event', id],
    queryFn: async () => (await getEvent(id)).data.data,
  })

  const attendeesQuery = useQuery({
    queryKey: ['event-attendees', id, attendeePage, debouncedSearch, attendeeRsvp],
    queryFn: async () => {
      const params = { page: attendeePage, limit: 10 }
      if (debouncedSearch.trim()) params.q = debouncedSearch.trim()
      if (attendeeRsvp) params.rsvpStatus = attendeeRsvp
      return (await getAttendees(id, params)).data
    },
    placeholderData: keepPreviousData,
  })

  const activeAttendeesQuery = useQuery({
    queryKey: ['event-attendees-capacity', id],
    queryFn: async () => {
      const [invited, confirmed] = await Promise.all([
        getAttendees(id, { page: 1, limit: 1, rsvpStatus: 'invited' }),
        getAttendees(id, { page: 1, limit: 1, rsvpStatus: 'confirmed' }),
      ])
      return (
        Number(invited.data.pagination?.total || 0) +
        Number(confirmed.data.pagination?.total || 0)
      )
    },
  })

  const statusMutation = useMutation({
    mutationFn: (status) => updateEventStatus(id, status),
    onSuccess: (response) => {
      queryClient.setQueryData(['organizer-event', id], response.data.data)
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
      setConfirmState(null)
      const msg = response.data.message || 'Event status updated.'
      showToast(msg, 'success')
    },
    onError: (error) => {
      setConfirmState(null)
      const msg = error.response?.data?.message || 'Unable to update status.'
      showToast(msg, 'danger')
    },
  })

  const waitlistQuery = useQuery({
    queryKey: ['event-waitlist', id],
    queryFn: async () => (await getEventWaitlist(id, { limit: 50 })).data.data || [],
  })

  const duplicateMutation = useMutation({
    mutationFn: () => duplicateEvent(id),
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
      navigate(`/events/${response.data.data._id}`, {
        state: { toast: response.data.message || 'Event duplicated as a draft.' },
      })
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to duplicate event.', 'danger')
    },
  })

  const announceMutation = useMutation({
    mutationFn: (payload) => announceToAttendees(id, payload),
    onSuccess: (response) => {
      setAnnouncement({ subject: '', message: '' })
      showToast(response.data.message || 'Announcement sent to attendees.', 'success')
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to send announcement.', 'danger')
    },
  })

  const deleteEventMutation = useMutation({
    mutationFn: () => deleteEvent(id),
    onSuccess: (response) => {
      setConfirmState(null)
      const result = response.data.data
      if (result?.deleted === false && result?.event) {
        queryClient.setQueryData(['organizer-event', id], result.event)
        queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
        const msg = response.data.message || 'Event cancelled/archived.'
        showToast(msg, 'info')
        return
      }
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
      showToast(response.data.message || 'Event deleted successfully.', 'success')
      navigate('/events', {
        replace: true,
        state: { toast: response.data.message || 'Event deleted successfully.' },
      })
    },
    onError: (error) => {
      setConfirmState(null)
      const msg = error.response?.data?.message || 'Unable to delete event.'
      showToast(msg, 'danger')
    },
  })

  const saveAttendeeMutation = useMutation({
    mutationFn: (values) =>
      attendeeModal?._id ? updateAttendee(attendeeModal._id, values) : addAttendee(id, values),
    onSuccess: (response) => {
      const compCode = response?.data?.data?.ticketCode
      showToast(
        attendeeModal?._id
          ? 'Attendee updated successfully.'
          : compCode
            ? `Comp attendee added · Ticket ${compCode} issued.`
            : 'Attendee added successfully.',
        'success',
      )
      setAttendeeModal(null)
      setAttendeeErrors({})
      queryClient.invalidateQueries({ queryKey: ['event-attendees', id] })
      queryClient.invalidateQueries({ queryKey: ['event-attendees-capacity', id] })
    },
    onError: (error) => {
      const apiErrors = Object.fromEntries(
        (error.response?.data?.errors || []).map((item) => [item.field, item.message]),
      )
      setAttendeeErrors(apiErrors)
      showToast(error.response?.data?.message || 'Unable to save attendee.', 'danger')
    },
  })

  const deleteAttendeeMutation = useMutation({
    mutationFn: (attendeeId) => deleteAttendee(attendeeId),
    onSuccess: () => {
      showToast('Attendee deleted successfully.', 'success')
      queryClient.invalidateQueries({ queryKey: ['event-attendees', id] })
      queryClient.invalidateQueries({ queryKey: ['event-attendees-capacity', id] })
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to delete attendee.', 'danger')
    },
  })

  const checkInMutation = useMutation({
    mutationFn: (attendeeId) => toggleCheckIn(attendeeId),
    onSuccess: (response) => {
      showToast(
        response.data.message ||
          (response.data.data?.alreadyCheckedIn ? 'Already checked in.' : 'Attendee checked in.'),
        'success',
      )
      queryClient.invalidateQueries({ queryKey: ['event-attendees', id] })
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to update check-in.', 'danger')
    },
  })

  const undoCheckInMutation = useMutation({
    mutationFn: (attendeeId) => undoCheckIn(attendeeId),
    onSuccess: (response) => {
      showToast(response.data.message || 'Attendee check-in undone.', 'success')
      queryClient.invalidateQueries({ queryKey: ['event-attendees', id] })
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to undo check-in.', 'danger')
    },
  })

  const resendMutation = useMutation({
    mutationFn: (attendeeId) => resendAttendeeTicket(attendeeId),
    onSuccess: (response) => {
      showToast(response.data.message || 'Ticket pass sent.', 'success')
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to resend ticket.', 'danger')
    },
  })

  const submitApprovalMutation = useMutation({
    mutationFn: () => submitEventForApproval(id),
    onSuccess: (response) => {
      showToast(response.data.message || 'Event submitted for approval.', 'success')
      queryClient.setQueryData(['organizer-event', id], response.data.data)
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to submit event for approval.', 'danger')
    },
  })

  if (eventQuery.isLoading) {
    return (
      <main className="route-loader">
        <Loader />
      </main>
    )
  }

  const event = eventQuery.data
  if (!event) {
    return (
      <main className="page-shell">
        <Link className="back-link" to="/events">
          Back to events
        </Link>
        <p className="form-error" role="alert">
          {eventQuery.error?.response?.data?.message || 'Unable to load event.'}
        </p>
      </main>
    )
  }

  const attendees = attendeesQuery.data?.data || []
  const attendeePagination = attendeesQuery.data?.pagination || { page: 1, totalPages: 1 }
  const capacityUsed = activeAttendeesQuery.data || 0
  const hasPaidBookings =
    Number(event.activePaidBookingsCount || 0) > 0 &&
    !['cancelled', 'completed', 'archived'].includes(event.status)

  function removeEvent() {
    setConfirmState({ kind: 'delete_event' })
  }

  function removeAttendee(attendee) {
    setConfirmState({ kind: 'delete_attendee', attendee })
  }

  return (
    <main className="page-shell detail-page">
      <Link className="back-link" to="/events">
        Back to events
      </Link>
      <div className="detail-heading">
        <div>
          <p className="eyebrow">{event.category}</p>
          <h1>{event.title}</h1>
        </div>
        <StatusBadge status={event.status} />
      </div>
      <p className="lede">{event.description || 'No description yet.'}</p>
      <div className="detail-grid">
        <div>
          <strong>When</strong>
          <p>
            {new Date(event.startDate).toLocaleString()} - {new Date(event.endDate).toLocaleString()}
          </p>
        </div>
        <div>
          <strong>Where</strong>
          <p>{event.location}</p>
        </div>
        <div>
          <strong>Capacity</strong>
          <p>
            {capacityUsed} / {event.capacity} seats
          </p>
        </div>
        <div>
          <strong>Ticket price</strong>
          <p>{event.ticketPrice}</p>
        </div>
      </div>
      <section className="detail-actions">
        <label htmlFor="status-change">Change status</label>
        <select
          id="status-change"
          value=""
          onChange={(eventChange) =>
            eventChange.target.value && statusMutation.mutate(eventChange.target.value)
          }
          disabled={!transitions[event.status]?.length}
        >
          <option value="">
            {transitions[event.status]?.length ? 'Choose next status' : 'Final status'}
          </option>
          {(transitions[event.status] || []).map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
        <Link className="button" to={`/events/${id}/edit`}>
          Edit event
        </Link>
        {event.approvalStatus !== 'pending' && !['cancelled', 'archived'].includes(event.status) && (
          <button
            className="button secondary-button"
            type="button"
            disabled={submitApprovalMutation.isPending}
            onClick={() => submitApprovalMutation.mutate()}
          >
            {submitApprovalMutation.isPending ? 'Submitting...' : 'Submit for approval'}
          </button>
        )}
        <button
          className="button secondary-button"
          type="button"
          disabled={duplicateMutation.isPending}
          onClick={() => duplicateMutation.mutate()}
        >
          {duplicateMutation.isPending ? 'Duplicating...' : 'Duplicate event'}
        </button>
        <Link className="button secondary-button" to="/scanner">
          Open QR scanner
        </Link>
        {transitions[event.status]?.includes('cancelled') && (
          <Button
            variant="danger"
            size="sm"
            loading={statusMutation.isPending}
            onClick={() => setConfirmState({ kind: 'cancel_event' })}
          >
            Cancel event
          </Button>
        )}
        <Button
          variant="danger"
          size="sm"
          loading={deleteEventMutation.isPending}
          disabled={hasPaidBookings}
          disabledReason={
            hasPaidBookings
              ? 'Paid or confirmed bookings exist. Use Cancel event instead so attendees are refunded.'
              : ''
          }
          onClick={removeEvent}
        >
          Delete event
        </Button>
      </section>
      <section className="attendees-panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Guest list</p>
            <h2>Attendees</h2>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              className="button secondary-button"
              type="button"
              disabled={exportingCsv}
              onClick={async () => {
                setExportingCsv(true)
                try {
                  const res = await exportAttendeesCsvBlob(id, {
                    q: debouncedSearch || undefined,
                    rsvpStatus: attendeeRsvp || undefined,
                  })
                  const url = URL.createObjectURL(res.data)
                  const link = document.createElement('a')
                  link.href = url
                  link.download = `attendees-${id.slice(-6)}.csv`
                  document.body.appendChild(link)
                  link.click()
                  link.remove()
                  URL.revokeObjectURL(url)
                } catch (err) {
                  showToast(err.response?.data?.message || 'Unable to export attendees CSV.', 'danger')
                } finally {
                  setExportingCsv(false)
                }
              }}
            >
              {exportingCsv ? 'Exporting...' : 'Export attendees CSV'}
            </button>
            <button
              className="button"
              type="button"
              disabled={capacityUsed >= event.capacity}
              onClick={() => {
                setAttendeeErrors({})
                setAttendeeModal({})
              }}
            >
              {capacityUsed >= event.capacity ? 'Capacity full' : 'Add attendee'}
            </button>
          </div>
        </div>
        <AttendeeTable
          attendees={attendees}
          pagination={attendeePagination}
          loading={attendeesQuery.isLoading}
          search={attendeeSearch}
          rsvpStatus={attendeeRsvp}
          onSearch={setAttendeeSearch}
          onRsvpChange={(value) => {
            setAttendeeRsvp(value)
            setAttendeePage(1)
          }}
          onPageChange={setAttendeePage}
          onEdit={(attendee) => {
            setAttendeeErrors({})
            setAttendeeModal(attendee)
          }}
          onDelete={removeAttendee}
          onCheckIn={(attendee) => checkInMutation.mutate(attendee._id)}
          onUndoCheckIn={(attendee) => undoCheckInMutation.mutate(attendee._id)}
          onResend={(attendee) => resendMutation.mutate(attendee._id)}
          resendingId={resendMutation.isPending ? resendMutation.variables : ''}
          canCheckIn={['published', 'ongoing'].includes(event.status)}
        />
      </section>
      <section className="panel mt-6 space-y-4">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Broadcast</p>
            <h2>Email announcement to attendees</h2>
          </div>
        </div>
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault()
            announceMutation.mutate(announcement)
          }}
        >
          <label className="full-span">
            Subject
            <input
              required
              minLength={3}
              maxLength={150}
              value={announcement.subject}
              onChange={(e) => setAnnouncement({ ...announcement, subject: e.target.value })}
              placeholder="Doors open 30 mins early · Gate B update"
            />
          </label>
          <label className="full-span">
            Message
            <textarea
              required
              minLength={10}
              maxLength={4000}
              rows={3}
              value={announcement.message}
              onChange={(e) => setAnnouncement({ ...announcement, message: e.target.value })}
              placeholder="Share schedule updates, parking instructions, or gate details with all confirmed attendees..."
            />
          </label>
          <div>
            <button
              type="submit"
              className="button"
              disabled={announceMutation.isPending}
            >
              {announceMutation.isPending ? 'Sending announcement...' : 'Send email announcement'}
            </button>
          </div>
        </form>
      </section>
      {(waitlistQuery.data || []).length > 0 && (
        <section className="panel mt-6">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Sold-out demand</p>
              <h2>Waitlist ({waitlistQuery.data.length})</h2>
            </div>
          </div>
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Seats requested</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {waitlistQuery.data.map((entry) => (
                  <tr key={entry._id}>
                    <td>{entry.name}</td>
                    <td>{entry.email}</td>
                    <td>{entry.phone || '—'}</td>
                    <td>{entry.quantity}</td>
                    <td>
                      <StatusBadge status={entry.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={
          confirmState?.kind === 'cancel_event'
            ? `Cancel "${event.title}"?`
            : confirmState?.kind === 'delete_attendee'
              ? `Remove ${confirmState?.attendee?.name}?`
              : `Delete "${event.title}"?`
        }
        message={
          confirmState?.kind === 'cancel_event'
            ? 'Cancelling notifies all attendees and queues paid bookings for refunds.'
            : confirmState?.kind === 'delete_attendee'
              ? `Remove ${confirmState?.attendee?.name} from this guest list?`
              : 'This permanently deletes draft/unbooked events. Events with active paid bookings cannot be deleted.'
        }
        confirmLabel={
          confirmState?.kind === 'cancel_event'
            ? 'Cancel event'
            : confirmState?.kind === 'delete_attendee'
              ? 'Remove attendee'
              : 'Delete event'
        }
        busy={
          deleteEventMutation.isPending ||
          statusMutation.isPending ||
          deleteAttendeeMutation.isPending
        }
        onConfirm={() => {
          if (confirmState?.kind === 'delete_event') deleteEventMutation.mutate()
          else if (confirmState?.kind === 'cancel_event') statusMutation.mutate('cancelled')
          else if (confirmState?.kind === 'delete_attendee' && confirmState.attendee?._id) {
            deleteAttendeeMutation.mutate(confirmState.attendee._id, {
              onSuccess: () => setConfirmState(null),
              onError: () => setConfirmState(null),
            })
          }
        }}
        onCancel={() => setConfirmState(null)}
      />
      <Modal
        open={Boolean(attendeeModal)}
        onClose={() => {
          setAttendeeModal(null)
          setAttendeeErrors({})
        }}
        title={attendeeModal?._id ? 'Edit attendee' : 'Add attendee'}
      >
        <AttendeeForm
          initialData={attendeeModal || {}}
          onSubmit={(values) => saveAttendeeMutation.mutate(values)}
          onCancel={() => {
            setAttendeeModal(null)
            setAttendeeErrors({})
          }}
          submitting={saveAttendeeMutation.isPending}
          errors={attendeeErrors}
        />
      </Modal>
    </main>
  )
}

export default EventDetails
