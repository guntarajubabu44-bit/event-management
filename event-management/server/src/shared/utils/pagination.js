const escapeRegex = (value = '') =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const buildDateRange = (query = {}) => {
  const createdAt = {}
  if (query.from) {
    const start = new Date(query.from)
    if (!Number.isNaN(start.getTime())) createdAt.$gte = start
  }
  if (query.to) {
    const end = new Date(query.to)
    if (!Number.isNaN(end.getTime())) {
      if (String(query.to).length <= 10) end.setUTCHours(23, 59, 59, 999)
      createdAt.$lte = end
    }
  }
  return Object.keys(createdAt).length ? createdAt : null
}

const pageArgs = (query) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 10)),
})

const paged = async (model, filter, query, sort = { createdAt: -1 }) => {
  const { page, limit } = pageArgs(query)
  const [data, total] = await Promise.all([
    model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit),
    model.countDocuments(filter),
  ])
  return {
    data,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  }
}

module.exports = { escapeRegex, buildDateRange, pageArgs, paged }
