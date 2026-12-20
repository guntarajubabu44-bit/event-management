import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import { ActionButton } from '../../shared/ui'
import { getNotifications, markAllNotificationsRead, markNotificationRead } from './api'

function Notifications() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [error, setError] = useState('')

  const notificationsQuery = useQuery({
    queryKey: ['notifications', page],
    queryFn: async () => (await getNotifications({ page, limit: 20 })).data,
    placeholderData: keepPreviousData,
  })

  const items = notificationsQuery.data?.data || []
  const pagination = notificationsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const unread = notificationsQuery.data?.unread || 0

  const markReadMutation = useMutation({
    mutationFn: (id) => markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (requestError) =>
      setError(requestError.response?.data?.message || 'Unable to mark notification as read.'),
  })

  return (
    <main className="page-shell notifications-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Updates</p>
          <h1>Notifications</h1>
          <p className="lede">Booking, payment, and organizer account updates.</p>
        </div>
        {unread > 0 && (
          <ActionButton
            variant="secondary"
            size="sm"
            invalidateKeys={[['notifications']]}
            successMessage="All notifications marked as read."
            action={() => markAllNotificationsRead()}
          >
            Mark all as read ({unread})
          </ActionButton>
        )}
      </div>
      {(error || notificationsQuery.error) && (
        <p className="form-error" role="alert">
          {error ||
            notificationsQuery.error?.response?.data?.message ||
            'Unable to load notifications.'}
        </p>
      )}
      {notificationsQuery.isLoading ? (
        <Loader />
      ) : items.length ? (
        <>
          <div className="notification-list">
            {items.map((item) => (
              <article
                className={`notification-card ${item.readAt ? '' : 'notification-unread'}`}
                key={item._id}
              >
                <div>
                  <span className="eyebrow">{item.type}</span>
                  <h2>{item.title}</h2>
                  <p>{item.message}</p>
                  <small>{new Date(item.createdAt).toLocaleString('en-IN')}</small>
                </div>
                <div className="notification-actions">
                  {item.link && (
                    <Link
                      className="text-link"
                      to={item.link}
                      onClick={() => !item.readAt && markReadMutation.mutate(item._id)}
                    >
                      Open
                    </Link>
                  )}
                  {!item.readAt && (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      invalidateKeys={[['notifications']]}
                      successMessage="Marked as read."
                      action={() => markNotificationRead(item._id)}
                    >
                      Mark read
                    </ActionButton>
                  )}
                </div>
              </article>
            ))}
          </div>
          {pagination.totalPages > 1 && (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              onChange={setPage}
            />
          )}
        </>
      ) : (
        <div className="empty-state">
          <h2>You’re all caught up</h2>
          <p>Updates about your bookings and payments will appear here.</p>
        </div>
      )}
    </main>
  )
}

export default Notifications
