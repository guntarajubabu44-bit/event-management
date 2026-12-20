const indiaDate = (value) => {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value) ||
    /(?:Z|[+-]\d\d:\d\d)$/.test(value)
  ) {
    return new Date(value)
  }
  return new Date(`${value.length === 16 ? `${value}:00` : value}+05:30`)
}

const indiaCalendarDay = (date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)

module.exports = { indiaDate, indiaCalendarDay }
