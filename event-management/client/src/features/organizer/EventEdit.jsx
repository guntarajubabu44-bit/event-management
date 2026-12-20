import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import Toast from '../../components/ui/Toast'
import {
  getEvent,
  submitEventForApproval,
  updateEvent,
  uploadEventImages,
  uploadEventVideos,
} from './api'
import EventForm from './EventForm'

function EventEdit() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState({})
  const [toast, setToast] = useState(() => location.state?.toast || '')
  const [toastTone, setToastTone] = useState(() => (location.state?.toast ? 'success' : 'error'))

  const eventQuery = useQuery({
    queryKey: ['organizer-event', id],
    queryFn: async () => (await getEvent(id)).data.data,
  })

  const updateMutation = useMutation({
    mutationFn: async (values) => {
      const { imageFiles, videoFiles, submitApproval, ...eventValues } = values
      await updateEvent(id, eventValues)
      if (submitApproval) {
        await submitEventForApproval(id)
      }
      let mediaWarning = ''
      if (imageFiles?.length) {
        try {
          await uploadEventImages(id, imageFiles)
        } catch (uploadError) {
          mediaWarning =
            uploadError.response?.data?.message ||
            'Event saved. Image upload was skipped because Cloudinary is not configured.'
        }
      }
      if (videoFiles?.length) {
        try {
          await uploadEventVideos(id, videoFiles)
        } catch (uploadError) {
          mediaWarning =
            uploadError.response?.data?.message ||
            'Event saved. Video upload could not be completed.'
        }
      }
      return { mediaWarning }
    },
    onSuccess: ({ mediaWarning }) => {
      queryClient.invalidateQueries({ queryKey: ['organizer-event', id] })
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
      navigate(`/events/${id}`, {
        state: { toast: mediaWarning || 'Event updated successfully.' },
      })
    },
    onError: (error) => {
      setToastTone('error')
      setErrors(
        Object.fromEntries(
          (error.response?.data?.errors || []).map((item) => [item.field, item.message]),
        ),
      )
      setToast(error.response?.data?.message || 'Unable to update event.')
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
        <Toast
          message={eventQuery.error?.response?.data?.message || 'Unable to load event.'}
          tone="error"
        />
      </main>
    )
  }

  return (
    <main className="page-shell">
      <p className="eyebrow">Edit event</p>
      <h1>Refine {event.title}</h1>
      {toast && <Toast message={toast} tone={toastTone} />}
      <EventForm
        initialData={event}
        statusOptions={[event.status]}
        onSubmit={(values) => {
          setErrors({})
          setToast('')
          updateMutation.mutate(values)
        }}
        submitting={updateMutation.isPending}
        errors={errors}
      />
    </main>
  )
}

export default EventEdit
