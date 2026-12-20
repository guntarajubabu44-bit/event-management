import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from './Button'
import { ConfirmDialog } from './Overlays'
import { useToast } from './toastContext'

export function ActionButton({
  action,
  confirm = null,
  invalidateKeys = [],
  successMessage = '',
  errorMessage = 'Action failed. Please try again.',
  onSuccess,
  onError,
  disabled = false,
  loading: externalLoading = false,
  children,
  ...buttonProps
}) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [pending, setPending] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  async function execute() {
    if (!action || pending || disabled) return
    setPending(true)
    try {
      const response = await action()
      for (const key of invalidateKeys) {
        queryClient.invalidateQueries({ queryKey: Array.isArray(key) ? key : [key] })
      }
      const serverMsg = response?.data?.message || successMessage
      if (serverMsg) showToast(serverMsg, 'success')
      onSuccess?.(response)
      setConfirmOpen(false)
    } catch (error) {
      const msg = error?.response?.data?.message || error?.message || errorMessage
      showToast(msg, 'danger')
      onError?.(error)
      setConfirmOpen(false)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Button
        {...buttonProps}
        disabled={disabled}
        loading={pending || externalLoading}
        onClick={() => {
          if (confirm) setConfirmOpen(true)
          else execute()
        }}
      >
        {children}
      </Button>
      {confirm && (
        <ConfirmDialog
          open={confirmOpen}
          title={confirm.title || 'Confirm action'}
          message={confirm.message || 'Please confirm you want to proceed.'}
          confirmLabel={confirm.confirmLabel || 'Confirm'}
          cancelLabel={confirm.cancelLabel || 'Cancel'}
          tone={confirm.tone || 'danger'}
          busy={pending}
          onConfirm={execute}
          onCancel={() => !pending && setConfirmOpen(false)}
        />
      )}
    </>
  )
}
