import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../app/AuthContext'
import { connectSocket, getSocket } from './socket'

/**
 * Subscribe to authenticated Socket.IO rooms and events with automatic reconnect
 * and graceful polling fallback reporting.
 */
export function useSocket({ rooms = [], events = {}, enabled = true, onReconnect } = {}) {
  const { token } = useAuth()
  const [connected, setConnected] = useState(() => Boolean(token && getSocket()?.connected))

  const eventsRef = useRef(events)
  const onReconnectRef = useRef(onReconnect)
  const roomsKey = rooms.filter(Boolean).join('|')
  const eventNamesKey = Object.keys(events).sort().join('|')

  useEffect(() => {
    eventsRef.current = events
    onReconnectRef.current = onReconnect
  })

  useEffect(() => {
    if (!enabled || !token) return undefined

    const socket = connectSocket(token) || getSocket()
    if (!socket) return undefined

    const targetRooms = roomsKey ? roomsKey.split('|') : []
    let hadDisconnected = false

    const joinAllRooms = () => {
      for (const room of targetRooms) {
        socket.emit('room:join', room)
      }
    }

    const handleConnect = () => {
      setConnected(true)
      joinAllRooms()
      if (hadDisconnected) {
        onReconnectRef.current?.()
      }
      hadDisconnected = false
    }

    const handleDisconnect = () => {
      hadDisconnected = true
      setConnected(false)
    }

    const handleConnectError = () => {
      hadDisconnected = true
      setConnected(false)
    }

    if (socket.connected) {
      joinAllRooms()
    }

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect_error', handleConnectError)

    const eventNames = eventNamesKey ? eventNamesKey.split('|') : []
    const listeners = eventNames.map((name) => {
      const fn = (payload) => {
        eventsRef.current?.[name]?.(payload)
      }
      socket.on(name, fn)
      return [name, fn]
    })

    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('connect_error', handleConnectError)
      for (const [name, fn] of listeners) {
        socket.off(name, fn)
      }
      for (const room of targetRooms) {
        socket.emit('room:leave', room)
      }
    }
  }, [enabled, token, roomsKey, eventNamesKey])

  const liveConnected = Boolean(enabled && token && connected)
  return {
    connected: liveConnected,
    isFallbackPolling: !liveConnected,
  }
}
