import { QueryClientProvider } from '@tanstack/react-query'
import ErrorBoundary from '../components/ui/ErrorBoundary'
import { CartProvider } from '../features/tickets/CartContext'
import { queryClient } from '../lib/queryClient'
import { ToastProvider } from '../shared/ui/ToastProvider'
import { AuthProvider } from './AuthContext'
import SocketSync from './SocketSync'

function Providers({ children }) {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <CartProvider>
              <SocketSync />
              {children}
            </CartProvider>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}

export default Providers
