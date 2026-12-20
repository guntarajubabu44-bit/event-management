function StatusBadge({ status = 'draft' }) {
  const normalized = String(status || 'draft')
  const label = normalized.replaceAll('_', ' ')
  return <span className={`status-badge status-${normalized}`}>{label}</span>
}

export default StatusBadge
