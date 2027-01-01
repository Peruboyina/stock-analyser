import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { ArrowLeft, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { API_BASE_URL } from '../api'
import MarketAnnouncementGrid from '../MarketAnnouncementGrid'
import {
  formatAnnouncementDateTime,
  groupAnnouncementsByStock,
  prioritizeAnnouncements,
} from '../marketAnnouncementUtils'
import MarketLoader from '../MarketLoader'

const WATCHLIST_KEY = 'stock-intelligence-watchlist'

const readWatchlist = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]')
    return Array.isArray(saved)
      ? [...new Set(saved.filter((symbol) => typeof symbol === 'string'))]
      : []
  } catch (error) {
    console.error('Unable to read the watchlist from local storage.', error)
    return []
  }
}

const MarketAnnouncements = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const [feed, setFeed] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [watchlist] = useState(readWatchlist)
  const [search, setSearch] = useState(searchParams.get('search') || '')

  useEffect(() => {
    const controller = new AbortController()
    let requestInFlight = false
    const loadAnnouncements = async () => {
      if (requestInFlight || controller.signal.aborted) return
      requestInFlight = true
      try {
        const { data } = await axios.get(`${API_BASE_URL}/api/market/announcements`, { signal: controller.signal })
        if (!Array.isArray(data.items)) {
          throw new Error('The NSE announcements feed returned an unexpected response.')
        }
        setFeed(data)
        setError('')
      } catch (requestError) {
        if (!axios.isCancel(requestError)) {
          setError(requestError.response?.data?.detail || requestError.message || 'Unable to load NSE announcements.')
        }
      } finally {
        requestInFlight = false
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') loadAnnouncements()
    }
    loadAnnouncements()
    const refreshTimer = window.setInterval(loadAnnouncements, 300000)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.clearInterval(refreshTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      controller.abort()
    }
  }, [])

  const announcements = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = (feed?.items || []).filter((item) =>
      !query || [
        item.company,
        item.symbol,
        item.headline,
        item.summary,
        item.details,
      ].some((value) => String(value || '').toLowerCase().includes(query))
    )
    return prioritizeAnnouncements(groupAnnouncementsByStock(filtered), watchlist)
  }, [feed, search, watchlist])
  const filingCount = announcements.reduce((count, stock) => count + stock.announcements.length, 0)

  const updateSearch = (value) => {
    setSearch(value)
    if (value) setSearchParams({ search: value }, { replace: true })
    else setSearchParams({}, { replace: true })
  }

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6">
        <Link
          to="/"
          className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900"
        >
          <ArrowLeft size={16} /> Dashboard
        </Link>
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900 sm:text-3xl">All market announcements</h1>
            <p className="mt-2 text-sm leading-6 text-gray-500">
              {feed
                ? `${formatAnnouncementDateTime(feed.windowStart)}–${formatAnnouncementDateTime(feed.windowEnd)} IST · Watchlist companies appear first`
                : 'Every NSE announcement since the previous market close, including weekends and holidays.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!loading && !error && (
              <span className="rounded-full bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700">
                {announcements.length} {announcements.length === 1 ? 'company' : 'companies'} · {filingCount} {filingCount === 1 ? 'filing' : 'filings'}
              </span>
            )}
            <label className="relative block w-full sm:w-72">
              <Search className="absolute left-3 top-2.5 text-gray-400" size={17} />
              <input
                type="search"
                placeholder="Search company announcements"
                value={search}
                onChange={(event) => updateSearch(event.target.value)}
                className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>
          </div>
        </div>
      </header>

      {loading ? (
        <MarketLoader label="Loading all market announcements…" />
      ) : error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>
      ) : announcements.length === 0 ? (
        <p className="rounded-xl border border-gray-100 bg-white p-8 text-center text-sm text-gray-500">
          {search ? 'No announcements match that search.' : 'No announcements were published during this period.'}
        </p>
      ) : (
        <MarketAnnouncementGrid
          items={announcements}
          watchlist={watchlist}
          sourceUrl={feed?.sourceUrl}
        />
      )}
    </div>
  )
}

export default MarketAnnouncements
