function QueryError({ query, label = 'Unable to load this information.' }) {
  if (!query?.isError) return null

  return (
    <div className="notice error query-error" role="alert">
      <span>{query.error?.response?.data?.message || label}</span>
      <button
        type="button"
        className="secondary-button"
        onClick={() => query.refetch()}
        disabled={query.isFetching}
      >
        {query.isFetching ? 'Retrying…' : 'Retry'}
      </button>
    </div>
  )
}

export default QueryError
