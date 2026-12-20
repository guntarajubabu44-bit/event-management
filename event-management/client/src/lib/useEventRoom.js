import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useAuth } from '../app/AuthContext'
import { connectSocket, getSocket } from './socket'

export function useEventRoom(eventKey) {
  const { token } = useAuth()
  const queryClient = useQueryClient()
  const [connected, setConnected] = useState(() => Boolean(token && getSocket()?.connected))
  const [liveAvailability, setLiveAvailability] = useState(null)

  useEffect(() => {
    if (!token || !eventKey) return undefined
    const socket = connectSocket(token) || getSocket()
    if (!socket) return undefined

    let joinedEventId = ''
    let hadDisconnect = false

    const invalidateEventData = () => {
      queryClient.invalidateQueries({ queryKey: ['public-event', eventKey] })
      queryClient.invalidateQueries({ queryKey: ['organizer-event', eventKey] })
      queryClient.invalidateQueries({ queryKey: ['event-attendees', eventKey] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    }

    const joinRoom = () => {
      setConnected(true)
      socket.emit('event:join', eventKey, (ack) => {
        if (ack?.ok && ack.eventId) joinedEventId = ack.eventId
      })
      if (hadDisconnect) {
        invalidateEventData()
      }
      hadDisconnect = false
    }

    const handleDisconnect = () => {
      hadDisconnect = true
      setConnected(false)
    }

    const matchesEvent = (payload) =>
      payload?.eventId === eventKey ||
      payload?.publicId === eventKey ||
      payload?.slug === eventKey ||
      (joinedEventId && payload?.eventId === joinedEventId)

    const handleAvailability = (payload) => {
      if (!matchesEvent(payload)) return
      setLiveAvailability(payload)
      queryClient.invalidateQueries({ queryKey: ['public-event', eventKey] })
      queryClient.invalidateQueries({ queryKey: ['organizer-event', eventKey] })
    }

    const handleStatus = (payload) => {
      if (!matchesEvent(payload)) return
      queryClient.invalidateQueries({ queryKey: ['public-event', eventKey] })
      queryClient.invalidateQueries({ queryKey: ['organizer-event', eventKey] })
    }

    const handleMetricsUpdate = (payload) => {
      if (!matchesEvent(payload)) return
      invalidateEventData()
    }

    if (socket.connected) joinRoom()

    socket.on('connect', joinRoom)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect_error', handleDisconnect)
    socket.on('ticket:availability', handleAvailability)
    socket.on('event:seats', handleAvailability)
    socket.on('event:status', handleStatus)
    socket.on('order:paid', handleMetricsUpdate)
    socket.on('checkin:created', handleMetricsUpdate)
    socket.on('event:metrics', handleMetricsUpdate)

    return () => {
      socket.off('connect', joinRoom)
      socket.off('disconnect', handleDisconnect)
      socket.off('connect_error', handleDisconnect)
      socket.off('ticket:availability', handleAvailability)
      socket.off('event:seats', handleAvailability)
      socket.off('event:status', handleStatus)
      socket.off('order:paid', handleMetricsUpdate)
      socket.off('checkin:created', handleMetricsUpdate)
      socket.off('event:metrics', handleMetricsUpdate)
      if (joinedEventId) socket.emit('event:leave', joinedEventId)
    }
  }, [token, eventKey, queryClient])

  const liveConnected = Boolean(token && connected)
  return {
    connected: liveConnected,
    isFallbackPolling: !liveConnected,
    liveAvailability,
  }
}
