import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { connectSocket, disconnectSocket } from '../lib/socket'
import { useToast } from '../shared/ui'
import { useAuth } from './AuthContext'

function SocketSync() {
  const { token, user } = useAuth()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const disconnectedOnceRef = useRef(false)

  useEffect(() => {
    if (!token) {
      disconnectedOnceRef.current = false
      disconnectSocket()
      return undefined
    }

    const socket = connectSocket(token)
    if (!socket) return undefined

    const invalidateWorkspaceQueries = () => {
      ;[
        ['public-event'],
        ['public-events'],
        ['public-categories'],
        ['public-specials'],
        ['public-site-content'],
        ['bookings-history'],
        ['booking-detail'],
        ['my-tickets'],
        ['payments-history'],
        ['my-feedback'],
        ['notifications'],
        ['dashboard-stats'],
        ['organizer-events'],
        ['organizer-event'],
        ['organizer-coupons'],
        ['organizer-earnings'],
        ['organizer-staff'],
        ['event-attendees'],
        ['event-attendees-capacity'],
        ['event-waitlist'],
        ['admin-bookings'],
        ['admin-booking-detail'],
        ['admin-payments'],
        ['admin-payments-page'],
        ['admin-refunds'],
        ['admin-tickets'],
        ['admin-events'],
        ['admin-specials-events'],
        ['admin-organizers'],
        ['admin-users'],
        ['admin-customer-analytics'],
        ['admin-user-details'],
        ['admin-categories'],
        ['admin-cities'],
        ['admin-coupons'],
        ['admin-reviews'],
        ['admin-contact'],
        ['admin-finance-settings'],
        ['admin-payouts'],
        ['admin-reports'],
        ['admin-audit-logs'],
        ['admin-security'],
        ['admin-email-settings'],
        ['admin-api-health'],
      ].forEach((queryKey) => queryClient.invalidateQueries({ queryKey }))
    }

    const handleConnect = () => {
      if (disconnectedOnceRef.current) {
        disconnectedOnceRef.current = false
        invalidateWorkspaceQueries()
      }
    }

    const handleDisconnect = () => {
      disconnectedOnceRef.current = true
    }

    const handleNotification = () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
      queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
      queryClient.invalidateQueries({ queryKey: ['booking-detail'] })
      queryClient.invalidateQueries({ queryKey: ['payments-history'] })
    }

    const handleMetrics = () => {
      invalidateWorkspaceQueries()
    }

    const handleSecurityUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ['admin-security'] })
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    }

    const handleEmailUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] })
    }

    const handleOrderPaid = () => {
      invalidateWorkspaceQueries()
    }

    const handleCheckinCreated = () => {
      queryClient.invalidateQueries({ queryKey: ['admin-tickets'] })
      queryClient.invalidateQueries({ queryKey: ['event-attendees'] })
      queryClient.invalidateQueries({ queryKey: ['event-attendees-capacity'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
    }

    const handleEventStatus = () => {
      queryClient.invalidateQueries({ queryKey: ['public-events'] })
      queryClient.invalidateQueries({ queryKey: ['public-event'] })
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
      queryClient.invalidateQueries({ queryKey: ['organizer-event'] })
      queryClient.invalidateQueries({ queryKey: ['admin-events'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    }

    const handleSeatsUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ['public-events'] })
      queryClient.invalidateQueries({ queryKey: ['public-event'] })
      queryClient.invalidateQueries({ queryKey: ['organizer-event'] })
      queryClient.invalidateQueries({ queryKey: ['admin-events'] })
    }

    const handleNewBooking = (payload) => {
      invalidateWorkspaceQueries()
      if (user?.role === 'admin' || user?.role === 'organizer') {
        showToast(
          `New order ${payload?.bookingRef || ''} from ${payload?.customerName || 'customer'}`,
          'info',
        )
      }
    }

    const handleBookingStatus = (payload) => {
      invalidateWorkspaceQueries()
      if (user?.role === 'customer') {
        showToast(
          `Order ${payload?.bookingRef || ''} updated to ${String(payload?.fulfillmentStatus || 'updated').replaceAll('_', ' ')}`,
          'success',
        )
      }
    }

    const handleSpecialsUpdated = () => {
      queryClient.invalidateQueries({ queryKey: ['public-specials'] })
      queryClient.invalidateQueries({ queryKey: ['admin-events'] })
      queryClient.invalidateQueries({ queryKey: ['admin-specials-events'] })
      queryClient.invalidateQueries({ queryKey: ['public-events'] })
    }

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('notification:new', handleNotification)
    socket.on('event:metrics', handleMetrics)
    socket.on('admin:metrics', handleMetrics)
    socket.on('admin:security', handleSecurityUpdate)
    socket.on('admin:email', handleEmailUpdate)
    socket.on('order:paid', handleOrderPaid)
    socket.on('checkin:created', handleCheckinCreated)
    socket.on('event:status', handleEventStatus)
    socket.on('event:seats', handleSeatsUpdate)
    socket.on('ticket:availability', handleSeatsUpdate)
    socket.on('booking:new', handleNewBooking)
    socket.on('booking:status', handleBookingStatus)
    socket.on('specials:updated', handleSpecialsUpdated)

    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('notification:new', handleNotification)
      socket.off('event:metrics', handleMetrics)
      socket.off('admin:metrics', handleMetrics)
      socket.off('admin:security', handleSecurityUpdate)
      socket.off('admin:email', handleEmailUpdate)
      socket.off('order:paid', handleOrderPaid)
      socket.off('checkin:created', handleCheckinCreated)
      socket.off('event:status', handleEventStatus)
      socket.off('event:seats', handleSeatsUpdate)
      socket.off('ticket:availability', handleSeatsUpdate)
      socket.off('booking:new', handleNewBooking)
      socket.off('booking:status', handleBookingStatus)
      socket.off('specials:updated', handleSpecialsUpdated)
    }
  }, [token, user?.role, queryClient, showToast])

  return null
}

export default SocketSync
