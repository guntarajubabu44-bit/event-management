import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import StatusBadge from '../../components/ui/StatusBadge'
import { createOrganizerStaff, getOrganizerStaff, updateOrganizerStaffStatus } from './api'

const blankStaff = { name: '', email: '', phone: '', password: '' }

function OrganizerStaff() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [form, setForm] = useState(blankStaff)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const staffQuery = useQuery({
    queryKey: ['organizer-staff', page],
    queryFn: async () => (await getOrganizerStaff({ page, limit: 15 })).data,
    placeholderData: keepPreviousData,
  })

  const createMutation = useMutation({
    mutationFn: (payload) => createOrganizerStaff(payload),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Staff account created.')
      setForm(blankStaff)
      queryClient.invalidateQueries({ queryKey: ['organizer-staff'] })
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to create staff account.')
    },
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }) => updateOrganizerStaffStatus(id, isActive),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Staff status updated.')
      queryClient.invalidateQueries({ queryKey: ['organizer-staff'] })
    },
    onError: (err) => setError(err.response?.data?.message || 'Unable to update staff status.'),
  })

  const staffList = staffQuery.data?.data || []
  const pagination = staffQuery.data?.pagination || { page: 1, totalPages: 1 }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Gate Team</p>
          <h1>Check-In Staff Accounts</h1>
          <p className="page-sub">
            Create staff logins strictly scoped to ticket QR scanning &amp; check-in at your venue.
          </p>
        </div>
      </div>

      {message ? (
        <div className="notice" role="status">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : null}

      <form
        className="panel form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          createMutation.mutate(form)
        }}
      >
        <label>
          Staff member name
          <input
            required
            minLength={2}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Gate Volunteer Name"
          />
        </label>
        <label>
          Login email
          <input
            required
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="gate1@yourteam.in"
          />
        </label>
        <label>
          Indian mobile (optional)
          <input
            type="tel"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+91 98765 43210"
          />
        </label>
        <label>
          Password (min 8 chars)
          <input
            required
            type="password"
            minLength={8}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </label>
        <div className="event-form-actions">
          <button type="submit" className="button" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Creating...' : 'Create staff login'}
          </button>
        </div>
      </form>

      {staffQuery.isLoading ? (
        <Loader label="Loading gate staff" />
      ) : staffList.length === 0 ? (
        <div className="empty-box">No gate staff accounts created yet.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {staffList.map((member) => (
                <tr key={member._id}>
                  <td>{member.name}</td>
                  <td>{member.email}</td>
                  <td>{member.phone || '—'}</td>
                  <td>
                    <StatusBadge status={member.isActive ? 'active' : 'inactive'} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={toggleMutation.isPending}
                      onClick={() =>
                        toggleMutation.mutate({ id: member._id, isActive: !member.isActive })
                      }
                    >
                      {member.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
    </section>
  )
}

export default OrganizerStaff
