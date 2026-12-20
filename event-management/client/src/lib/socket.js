import { io } from 'socket.io-client'

const socketBaseUrl = (() => {
  const apiUrl =
    import.meta.env.VITE_API_URL ||
    (import.meta.env.PROD ? 'https://tickety-api.onrender.com/api' : '')
  if (!apiUrl || apiUrl.startsWith('/')) return undefined
  return apiUrl.replace(/\/api\/?$/, '')
})()

let activeSocket = null

export function connectSocket(token) {
  if (!token) return null
  if (activeSocket && activeSocket.auth?.token === token) {
    if (!activeSocket.connected) activeSocket.connect()
    return activeSocket
  }
  if (activeSocket) {
    activeSocket.disconnect()
    activeSocket = null
  }
  activeSocket = io(socketBaseUrl, {
    auth: { token },
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 15000,
  })
  return activeSocket
}

export function getSocket() {
  return activeSocket
}

export function updateSocketAuth(token) {
  if (!token || !activeSocket) return
  const tokenChanged = activeSocket.auth?.token !== token
  if (tokenChanged) activeSocket.disconnect()
  activeSocket.auth = { ...(activeSocket.auth || {}), token }
  if (tokenChanged || (!activeSocket.connected && !activeSocket.active)) {
    activeSocket.connect()
  }
}

export function disconnectSocket() {
  if (activeSocket) {
    activeSocket.disconnect()
    activeSocket = null
  }
}
