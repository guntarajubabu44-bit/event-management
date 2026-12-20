import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import Loader from '../../components/ui/Loader'
import QueryError from '../../components/ui/QueryError'
import { getSiteContent, saveSiteContent } from './api'

const initialForm = {
  heroKicker: '',
  heroTitle: '',
  heroSubtitle: '',
  supportEmail: '',
  announcement: '',
}

function AdminContent() {
  const queryClient = useQueryClient()
  const [form, setForm] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const contentQuery = useQuery({
    queryKey: ['admin-site-content'],
    queryFn: async () => (await getSiteContent()).data.data,
  })

  const formValues = {
    heroKicker: form?.heroKicker ?? contentQuery.data?.heroKicker ?? initialForm.heroKicker,
    heroTitle: form?.heroTitle ?? contentQuery.data?.heroTitle ?? initialForm.heroTitle,
    heroSubtitle: form?.heroSubtitle ?? contentQuery.data?.heroSubtitle ?? initialForm.heroSubtitle,
    supportEmail: form?.supportEmail ?? contentQuery.data?.supportEmail ?? initialForm.supportEmail,
    announcement: form?.announcement ?? contentQuery.data?.announcement ?? initialForm.announcement,
  }

  const mutation = useMutation({
    mutationFn: (payload) => saveSiteContent(payload),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Website content saved.')
      setForm(null)
      queryClient.invalidateQueries({ queryKey: ['admin-site-content'] })
      queryClient.invalidateQueries({ queryKey: ['public-site-content'] })
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to save website content.')
    },
  })

  if (contentQuery.isLoading) return <Loader label="Loading site content" />

  if (contentQuery.isError) {
    return (
      <section className="page">
        <div className="page-head"><div><p className="eyebrow">CMS</p><h1>Website Content</h1></div></div>
        <QueryError query={contentQuery} label="Unable to load website content." />
      </section>
    )
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">CMS</p>
          <h1>Website Content</h1>
          <p className="page-sub">Update homepage hero copy, support email, and site-wide banner.</p>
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
          mutation.mutate(formValues)
        }}
      >
        <label>
          Hero kicker
          <input
            value={formValues.heroKicker}
            onChange={(e) => setForm((current) => ({ ...formValues, ...current, heroKicker: e.target.value }))}
          />
        </label>
        <label>
          Hero title
          <input
            required
            value={formValues.heroTitle}
            onChange={(e) => setForm((current) => ({ ...formValues, ...current, heroTitle: e.target.value }))}
          />
        </label>
        <label className="full-span">
          Hero subtitle
          <textarea
            rows={3}
            required
            value={formValues.heroSubtitle}
            onChange={(e) => setForm((current) => ({ ...formValues, ...current, heroSubtitle: e.target.value }))}
          />
        </label>
        <label>
          Support email
          <input
            type="email"
            value={formValues.supportEmail}
            onChange={(e) => setForm((current) => ({ ...formValues, ...current, supportEmail: e.target.value }))}
          />
        </label>
        <label className="full-span">
          Announcement banner
          <input
            value={formValues.announcement}
            onChange={(e) => setForm((current) => ({ ...formValues, ...current, announcement: e.target.value }))}
            placeholder="Optional notice shown on public pages"
          />
        </label>
        <div className="event-form-actions">
          <button type="submit" className="button" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save website content'}
          </button>
        </div>
      </form>
    </section>
  )
}

export default AdminContent
