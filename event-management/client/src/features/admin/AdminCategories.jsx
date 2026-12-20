import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import {
  createCategory,
  createCity,
  deleteCategory,
  getAdminCategories,
  getAdminCities,
  updateCategory,
  updateCity,
} from './api'

function AdminCategories() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [cityPage, setCityPage] = useState(1)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [cityName, setCityName] = useState('')
  const [cityState, setCityState] = useState('')
  const [editingCategory, setEditingCategory] = useState(null)
  const [editingCity, setEditingCity] = useState(null)
  const [confirmDeleteCat, setConfirmDeleteCat] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const categoriesQuery = useQuery({
    queryKey: ['admin-categories', page, search, statusFilter],
    queryFn: async () =>
      (
        await getAdminCategories({
          page,
          limit: 20,
          search: search || undefined,
          isActive: statusFilter || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const citiesQuery = useQuery({
    queryKey: ['admin-cities', cityPage],
    queryFn: async () => (await getAdminCities({ page: cityPage, limit: 20 })).data,
    placeholderData: keepPreviousData,
  })

  const createMutation = useMutation({
    mutationFn: (payload) => createCategory(payload),
    onSuccess: () => {
      setError('')
      setMessage('Category created.')
      setName('')
      setDescription('')
      queryClient.invalidateQueries({ queryKey: ['admin-categories'] })
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to create category.')
    },
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, ...payload }) => updateCategory(id, payload),
    onSuccess: () => {
      setError('')
      setMessage('Category updated.')
      setEditingCategory(null)
      queryClient.invalidateQueries({ queryKey: ['admin-categories'] })
      queryClient.invalidateQueries({ queryKey: ['public-categories'] })
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to update category.')
    },
  })

  const deleteCatMutation = useMutation({
    mutationFn: (id) => deleteCategory(id),
    onSuccess: (res) => {
      setError('')
      setConfirmDeleteCat(null)
      setMessage(res.data?.message || 'Category deleted.')
      queryClient.invalidateQueries({ queryKey: ['admin-categories'] })
      queryClient.invalidateQueries({ queryKey: ['public-categories'] })
    },
    onError: (err) => {
      setMessage('')
      setConfirmDeleteCat(null)
      setError(err.response?.data?.message || 'Unable to delete category.')
    },
  })

  const createCityMutation = useMutation({
    mutationFn: (payload) => createCity(payload),
    onSuccess: () => {
      setError('')
      setMessage('City added.')
      setCityName('')
      setCityState('')
      queryClient.invalidateQueries({ queryKey: ['admin-cities'] })
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to create city.')
    },
  })

  const toggleCityMutation = useMutation({
    mutationFn: ({ id, ...payload }) => updateCity(id, payload),
    onSuccess: () => {
      setError('')
      setMessage('City updated.')
      setEditingCity(null)
      queryClient.invalidateQueries({ queryKey: ['admin-cities'] })
    },
    onError: (err) => setError(err.response?.data?.message || 'Unable to update city.'),
  })

  const categories = categoriesQuery.data?.data || []
  const pagination = categoriesQuery.data?.pagination || { page: 1, totalPages: 1 }
  const cities = citiesQuery.data?.data || []
  const cityPagination = citiesQuery.data?.pagination || { page: 1, totalPages: 1 }

  function handleSubmit(event) {
    event.preventDefault()
    createMutation.mutate({ name, description })
  }

  return (
    <section className="page space-y-10">
      <div className="space-y-4">
        <div className="page-head">
          <div>
            <p className="eyebrow">Taxonomy</p>
            <h1>Categories &amp; Cities</h1>
            <p className="page-sub">
              Manage event categories and featured Indian cities shown across discovery filters.
            </p>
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

        <form className="panel form-grid" onSubmit={handleSubmit}>
          <label>
            Category name
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Music & Concerts"
            />
          </label>
          <label>
            Description
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Live tours, acoustic sets, and festivals"
            />
          </label>
          <div className="event-form-actions">
            <button type="submit" className="button" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Saving...' : 'Add category'}
            </button>
          </div>
        </form>

        <div className="history-filters">
          <input
            type="search"
            aria-label="Search categories"
            placeholder="Search category name, slug, or description"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <select
            aria-label="Filter categories by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
          >
            <option value="">All statuses</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </div>

        {categoriesQuery.isLoading ? (
          <Loader label="Loading categories" />
        ) : categoriesQuery.isError ? (
          <QueryError query={categoriesQuery} label="Unable to load categories." />
        ) : categories.length === 0 ? (
          <div className="empty-box">No categories found.</div>
        ) : (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>Description</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((category) => (
                  <tr key={category._id}>
                    <td>
                      {editingCategory?._id === category._id ? (
                        <input
                          aria-label="Edit category name"
                          value={editingCategory.name}
                          onChange={(e) =>
                            setEditingCategory({ ...editingCategory, name: e.target.value })
                          }
                        />
                      ) : (
                        category.name
                      )}
                    </td>
                    <td>{category.slug}</td>
                    <td>
                      {editingCategory?._id === category._id ? (
                        <input
                          aria-label="Edit category description"
                          value={editingCategory.description}
                          onChange={(e) =>
                            setEditingCategory({
                              ...editingCategory,
                              description: e.target.value,
                            })
                          }
                        />
                      ) : (
                        category.description || '—'
                      )}
                    </td>
                    <td>
                      <StatusBadge status={category.isActive ? 'active' : 'inactive'} />
                    </td>
                    <td>
                      <div className="row-actions">
                        {editingCategory?._id === category._id ? (
                          <>
                            <button
                              type="button"
                              className="button"
                              disabled={toggleMutation.isPending}
                              onClick={() =>
                                toggleMutation.mutate({
                                  id: category._id,
                                  name: editingCategory.name,
                                  description: editingCategory.description,
                                })
                              }
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => setEditingCategory(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() =>
                                setEditingCategory({
                                  _id: category._id,
                                  name: category.name,
                                  description: category.description || '',
                                })
                              }
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={toggleMutation.isPending}
                              onClick={() =>
                                toggleMutation.mutate({
                                  id: category._id,
                                  isActive: !category.isActive,
                                })
                              }
                            >
                              {category.isActive ? 'Disable' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              className="danger-button"
                              disabled={deleteCatMutation.isPending}
                              onClick={() => setConfirmDeleteCat(category)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
      </div>

      {/* Cities Management Section */}
      <div className="space-y-4">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Geography</p>
            <h2>Featured Cities</h2>
          </div>
        </div>

        <form
          className="panel form-grid"
          onSubmit={(e) => {
            e.preventDefault()
            createCityMutation.mutate({ name: cityName, state: cityState })
          }}
        >
          <label>
            City name
            <input
              required
              value={cityName}
              onChange={(e) => setCityName(e.target.value)}
              placeholder="Hyderabad"
            />
          </label>
          <label>
            State
            <input
              required
              value={cityState}
              onChange={(e) => setCityState(e.target.value)}
              placeholder="Telangana"
            />
          </label>
          <div className="event-form-actions">
            <button type="submit" className="button" disabled={createCityMutation.isPending}>
              {createCityMutation.isPending ? 'Saving...' : 'Add city'}
            </button>
          </div>
        </form>

        {citiesQuery.isLoading ? (
          <Loader label="Loading cities" />
        ) : citiesQuery.isError ? (
          <QueryError query={citiesQuery} label="Unable to load cities." />
        ) : cities.length === 0 ? (
          <div className="empty-box">No custom cities added yet.</div>
        ) : (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>City</th>
                  <th>State</th>
                  <th>Slug</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {cities.map((c) => (
                  <tr key={c._id}>
                    <td>
                      {editingCity?._id === c._id ? (
                        <input
                          aria-label="Edit city name"
                          value={editingCity.name}
                          onChange={(e) => setEditingCity({ ...editingCity, name: e.target.value })}
                        />
                      ) : (
                        c.name
                      )}
                    </td>
                    <td>
                      {editingCity?._id === c._id ? (
                        <input
                          aria-label="Edit city state"
                          value={editingCity.state}
                          onChange={(e) =>
                            setEditingCity({ ...editingCity, state: e.target.value })
                          }
                        />
                      ) : (
                        c.state
                      )}
                    </td>
                    <td>{c.slug}</td>
                    <td>
                      <StatusBadge status={c.isActive ? 'active' : 'inactive'} />
                    </td>
                    <td>
                      <div className="row-actions">
                        {editingCity?._id === c._id ? (
                          <>
                            <button
                              type="button"
                              className="button"
                              disabled={toggleCityMutation.isPending}
                              onClick={() =>
                                toggleCityMutation.mutate({
                                  id: c._id,
                                  name: editingCity.name,
                                  state: editingCity.state,
                                })
                              }
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => setEditingCity(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() =>
                                setEditingCity({ _id: c._id, name: c.name, state: c.state })
                              }
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={toggleCityMutation.isPending}
                              onClick={() =>
                                toggleCityMutation.mutate({ id: c._id, isActive: !c.isActive })
                              }
                            >
                              {c.isActive ? 'Disable' : 'Enable'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={cityPagination.page}
          totalPages={cityPagination.totalPages}
          onChange={setCityPage}
        />
      </div>
      <ConfirmDialog
        open={Boolean(confirmDeleteCat)}
        title={`Delete category "${confirmDeleteCat?.name}"?`}
        message="Deleting removes unused categories permanently. Categories used by existing events should be disabled instead."
        confirmLabel="Delete category"
        tone="danger"
        busy={deleteCatMutation.isPending}
        onCancel={() => setConfirmDeleteCat(null)}
        onConfirm={() => confirmDeleteCat && deleteCatMutation.mutate(confirmDeleteCat._id)}
      />
    </section>
  )
}

export default AdminCategories
