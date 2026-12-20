import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Toast from '../../components/ui/Toast'
import { createEvent, submitEventForApproval, uploadEventImages, uploadEventVideos } from './api'
import EventForm from './EventForm'

function EventCreate() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState({})
  const [toast, setToast] = useState('')

  const createMutation = useMutation({
    mutationFn: async (values) => {
      const { imageFiles, videoFiles, submitApproval, ...eventValues } = values
      const response = await createEvent(eventValues)
      const createdId = response.data.data._id
      if (submitApproval) {
        await submitEventForApproval(createdId)
      }
      let mediaWarning = ''
      if (imageFiles?.length) {
        try {
          await uploadEventImages(createdId, imageFiles)
        } catch (uploadError) {
          mediaWarning =
            uploadError.response?.data?.message ||
            'Event saved. Image upload was skipped because Cloudinary is not configured.'
        }
      }
      if (videoFiles?.length) {
        try {
          await uploadEventVideos(createdId, videoFiles)
        } catch (uploadError) {
          mediaWarning =
            uploadError.response?.data?.message ||
            'Event saved. Video upload could not be completed.'
        }
      }
      const draftNeedsCompletion =
        eventValues.status === 'draft' &&
        !submitApproval &&
        (eventValues.title.trim().length < 3 ||
          !eventValues.location.trim() ||
          !eventValues.city.trim() ||
          !eventValues.state ||
          !eventValues.startDate ||
          !eventValues.endDate ||
          Number(eventValues.capacity) < 1)
      return {
        response,
        mediaWarning,
        draftNeedsCompletion,
      }
    },
    onSuccess: ({ response, mediaWarning, draftNeedsCompletion }) => {
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      if (draftNeedsCompletion) {
        navigate(`/events/${response.data.data._id}/edit`, {
          state: {
            toast: mediaWarning || 'Draft saved. Continue adding details before publishing.',
          },
        })
        return
      }
      navigate(`/events/${response.data.data._id}`, {
        state: {
          toast: mediaWarning || response.data.message || 'Event created successfully.',
        },
      })
    },
    onError: (error) => {
      const fieldErrors = Object.fromEntries(
        (error.response?.data?.errors || []).map((item) => [item.field, item.message]),
      )
      setErrors(fieldErrors)
      setToast(error.response?.data?.message || 'Unable to create event.')
    },
  })

  return (
    <main className="page-shell">
      <p className="eyebrow">New event</p>
      <h1>Create an event</h1>
      <p className="lede">Give your gathering a clear shape.</p>
      {toast && <Toast message={toast} tone="error" />}
      <EventForm
        onSubmit={(values) => {
          setErrors({})
          setToast('')
          createMutation.mutate(values)
        }}
        submitting={createMutation.isPending}
        errors={errors}
      />
    </main>
  )
}

export default EventCreate
