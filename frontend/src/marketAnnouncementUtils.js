export const formatAnnouncementDateTime = (value) => {
  if (!value) return 'Time not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
      }).format(date)
}

export const groupAnnouncementsByStock = (items) => {
  const groups = new Map()
  items.forEach((item) => {
    const key = String(item.symbol || item.company || 'unknown').trim().toUpperCase()
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  })
  return [...groups.values()].map((announcements) => {
    announcements.sort((left, right) => {
      const leftTime = Date.parse(left.publishedAt)
      const rightTime = Date.parse(right.publishedAt)
      return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0)
    })
    return { ...announcements[0], announcements }
  })
}

export const prioritizeAnnouncements = (items, watchlist) => {
  const watchlistSymbols = new Set(watchlist)
  return [...items].sort((left, right) => {
    const watchlistOrder = Number(watchlistSymbols.has(right.symbol)) - Number(watchlistSymbols.has(left.symbol))
    if (watchlistOrder) return watchlistOrder
    const leftTime = Date.parse(left.publishedAt)
    const rightTime = Date.parse(right.publishedAt)
    return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0)
  })
}
