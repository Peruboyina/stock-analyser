import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import {
  ArrowDownRight,
  ArrowUpRight,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { API_BASE_URL } from '../api'
import MarketLoader from '../MarketLoader'
import { formatPrice, formatVolume, priceChangeClass, useMarketQuotes } from '../marketQuotes'

const STOCKS_PER_PAGE = 30
const MARKET_REFRESH_INTERVAL_MS = 60000
const WATCHLIST_KEY = 'stock-intelligence-watchlist'

const formatPercent = (value) => {
  const change = Number(value)
  return Number.isFinite(change) ? `${change > 0 ? '+' : ''}${change.toFixed(2)}%` : '—'
}

const formatCountdown = (totalSeconds) => {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

const formatQuarter = (value) => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(date)
}

const formatMarketDateTime = (value) => {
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

const formatMarketDate = (value) => {
  if (!value) return 'Date not provided'
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00+05:30`)
    : new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeZone: 'Asia/Kolkata',
      }).format(date)
}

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

const matchesQuery = (query, ...values) => {
  const normalizedQuery = query.trim().toLowerCase()
  return !normalizedQuery || values.some((value) => String(value || '').toLowerCase().includes(normalizedQuery))
}

const Dashboard = () => {
  const [stocks, setStocks] = useState([])
  const [stocksLoading, setStocksLoading] = useState(true)
  const [stocksError, setStocksError] = useState('')
  const [market, setMarket] = useState(null)
  const [marketLoading, setMarketLoading] = useState(true)
  const [marketError, setMarketError] = useState('')
  const [indices, setIndices] = useState([])
  const [indicesLoading, setIndicesLoading] = useState(true)
  const [indicesError, setIndicesError] = useState('')
  const [orderFeed, setOrderFeed] = useState(null)
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [ordersError, setOrdersError] = useState('')
  const [announcementFeed, setAnnouncementFeed] = useState(null)
  const [announcementsLoading, setAnnouncementsLoading] = useState(true)
  const [announcementsError, setAnnouncementsError] = useState('')
  const [holdings, setHoldings] = useState(null)
  const [holdingsLoading, setHoldingsLoading] = useState(true)
  const [holdingsError, setHoldingsError] = useState('')
  const [sectorData, setSectorData] = useState(null)
  const [sectorsError, setSectorsError] = useState('')
  const [gainerSearch, setGainerSearch] = useState('')
  const [loserSearch, setLoserSearch] = useState('')
  const [orderSearch, setOrderSearch] = useState('')
  const [announcementSearch, setAnnouncementSearch] = useState('')
  const [announcementLimit, setAnnouncementLimit] = useState(30)
  const [holdingsSearch, setHoldingsSearch] = useState('')
  const [nseDealLimit, setNseDealLimit] = useState(12)
  const [watchlist, setWatchlist] = useState(readWatchlist)
  const [watchlistError, setWatchlistError] = useState('')
  const [sectorSearch, setSectorSearch] = useState('')
  const [stockSearch, setStockSearch] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [refreshKey, setRefreshKey] = useState(0)
  const [marketRefreshSignal, setMarketRefreshSignal] = useState(0)
  const [nextRefreshAt, setNextRefreshAt] = useState(() => Date.now() + MARKET_REFRESH_INTERVAL_MS)
  const [countdownNow, setCountdownNow] = useState(Date.now)
  const secondsUntilRefresh = Math.max(0, Math.ceil((nextRefreshAt - countdownNow) / 1000))

  useEffect(() => {
    const controller = new AbortController()
    const load = (path, setData, setError, setLoading, validate) => {
      axios.get(`${API_BASE_URL}${path}`, { signal: controller.signal })
        .then(({ data }) => {
          if (validate && !validate(data)) throw new Error(`Unexpected response from ${path}.`)
          setData(data)
          setError('')
        })
        .catch((error) => {
          if (!axios.isCancel(error)) {
            setError(error.response?.data?.detail || error.message || `Unable to load ${path}.`)
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading?.(false)
        })
    }

    load('/api/stocks/all', setStocks, setStocksError, setStocksLoading, Array.isArray)
    load('/api/market/intraday', setMarket, setMarketError, setMarketLoading)
    load('/api/market/indices', (data) => setIndices(data.indices || []), setIndicesError, setIndicesLoading)
    load('/api/market/orders', setOrderFeed, setOrdersError, setOrdersLoading)
    load('/api/market/announcements', setAnnouncementFeed, setAnnouncementsError, setAnnouncementsLoading)
    load('/api/market/institutional-holdings', setHoldings, setHoldingsError, setHoldingsLoading)
    load('/api/market/sectors', setSectorData, setSectorsError)

    let refreshCount = 0
    const refreshTimer = window.setInterval(() => {
      setNextRefreshAt(Date.now() + MARKET_REFRESH_INTERVAL_MS)
      setMarketRefreshSignal((signal) => signal + 1)
      load('/api/market/intraday', setMarket, setMarketError)
      load('/api/market/indices', (data) => setIndices(data.indices || []), setIndicesError)
      refreshCount += 1
      if (refreshCount % 5 === 0) {
        load('/api/market/orders', setOrderFeed, setOrdersError)
        load('/api/market/announcements', setAnnouncementFeed, setAnnouncementsError)
      }
    }, MARKET_REFRESH_INTERVAL_MS)

    return () => {
      window.clearInterval(refreshTimer)
      controller.abort()
    }
  }, [refreshKey])

  useEffect(() => {
    const countdownTimer = window.setInterval(() => setCountdownNow(Date.now()), 1000)
    return () => window.clearInterval(countdownTimer)
  }, [])

  const stockNames = useMemo(
    () => new Map(stocks.map((stock) => [stock.symbol, stock.name])),
    [stocks]
  )

  const filteredAnnouncements = useMemo(
    () => (announcementFeed?.items || []).filter((item) =>
      matchesQuery(announcementSearch, item.company, item.symbol, item.headline, item.summary, item.details)
    ),
    [announcementFeed, announcementSearch]
  )

  const fiiActivity = useMemo(
    () => (holdings?.fiiBuying || [])
      .filter((item) => matchesQuery(holdingsSearch, item.company, item.symbol))
      .sort((left, right) => Math.abs(right.changePercentagePoints) - Math.abs(left.changePercentagePoints)),
    [holdings, holdingsSearch]
  )

  const diiActivity = useMemo(
    () => (holdings?.diiBuying || [])
      .filter((item) => matchesQuery(holdingsSearch, item.company, item.symbol))
      .sort((left, right) => Math.abs(right.changePercentagePoints) - Math.abs(left.changePercentagePoints)),
    [holdings, holdingsSearch]
  )

  const nseDealItems = useMemo(
    () => (holdings?.nseDeals?.items || []).filter((item) =>
      matchesQuery(holdingsSearch, item.company, item.symbol, item.clientName, item.side, item.dealType)
    ),
    [holdings, holdingsSearch]
  )

  const filteredStocks = useMemo(() => {
    const query = stockSearch.trim().toLowerCase()
    if (!query) return stocks
    return stocks.filter((stock) =>
      stock.symbol.toLowerCase().includes(query) ||
      stock.name.toLowerCase().includes(query) ||
      stock.isin?.toLowerCase().includes(query)
    )
  }, [stocks, stockSearch])

  const pageCount = Math.max(1, Math.ceil(filteredStocks.length / STOCKS_PER_PAGE))
  const pageStart = (currentPage - 1) * STOCKS_PER_PAGE
  const pageStocks = filteredStocks.slice(pageStart, pageStart + STOCKS_PER_PAGE)
  const {
    quotes,
    errors: quoteErrors,
    error: quotesError,
    loading: quotesLoading,
    marketOpen: quotesMarketOpen,
    asOf: quotesAsOf,
  } = useMarketQuotes(pageStocks.map((stock) => stock.symbol), marketRefreshSignal)

  const refresh = () => {
    setNextRefreshAt(Date.now() + MARKET_REFRESH_INTERVAL_MS)
    setMarketRefreshSignal((signal) => signal + 1)
    setStocksLoading(true)
    setMarketLoading(true)
    setIndicesLoading(true)
    setOrdersLoading(true)
    setAnnouncementsLoading(true)
    setHoldingsLoading(true)
    setStocksError('')
    setMarketError('')
    setIndicesError('')
    setOrdersError('')
    setAnnouncementsError('')
    setHoldingsError('')
    setSectorsError('')
    setRefreshKey((key) => key + 1)
  }

  const addToWatchlist = (symbol) => {
    if (watchlist.includes(symbol)) return
    const nextWatchlist = [symbol, ...watchlist]
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(nextWatchlist))
    } catch (error) {
      console.error('Unable to save the watchlist.', error)
      setWatchlistError('Unable to save this stock to your watchlist on this device.')
      return
    }
    setWatchlist(nextWatchlist)
    setWatchlistError('')
  }

  const renderMovers = (title, items, direction, search, setSearch) => {
    const isGainerList = direction === 'up'
    const Icon = isGainerList ? ArrowUpRight : ArrowDownRight
    const visibleItems = (items || []).filter((item) =>
      matchesQuery(search, item.symbol, stockNames.get(item.symbol))
    )

    return (
      <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <Icon size={19} className={isGainerList ? 'text-green-600' : 'text-red-600'} />
            {title}
          </h2>
          <label className="relative block w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 text-gray-400" size={17} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Search ${title.toLowerCase()}`}
              className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </label>
        </div>
        <p className="mb-4 text-xs font-medium text-gray-400">NSE · Intraday</p>
        {watchlistError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{watchlistError}</p>}
        {marketLoading ? (
          <MarketLoader compact label="Loading NSE market data…" />
        ) : marketError ? (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{marketError}</p>
        ) : visibleItems.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-500">No matching intraday stocks are available.</p>
        ) : (
          <>
            <p className="mb-3 text-xs text-gray-500">
              Showing all {visibleItems.length} matching stocks · scroll horizontally to browse
            </p>
            <div className="market-movers-scroll">
              <div className="flex w-max gap-3 pb-3">
                {visibleItems.map((item) => {
                  const code = item.symbol.replace(/\.NS$/, '')
                  const change = Number(item.changePercent)
                  return (
                    <article
                      key={item.symbol}
                      className="w-60 shrink-0 rounded-xl border border-gray-100 bg-gray-50 p-4 transition hover:border-blue-200 hover:bg-blue-50"
                    >
                      <Link to={`/research/${item.symbol}`} className="block">
                        <p className="truncate text-sm font-semibold text-gray-900">
                          {stockNames.get(item.symbol) || code}
                        </p>
                        <p className="mt-1 text-xs text-gray-500">{code}</p>
                        <div className="mt-3 flex items-end justify-between gap-3">
                          <span className="text-sm font-bold text-gray-900">{formatPrice(item.price)}</span>
                          <span className={`text-sm font-bold ${change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            {formatPercent(change)}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-gray-500">Volume {formatVolume(item.volume)}</p>
                      </Link>
                      <button
                        type="button"
                        onClick={() => addToWatchlist(item.symbol)}
                        disabled={watchlist.includes(item.symbol)}
                        className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-blue-50 px-2 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100 disabled:cursor-default disabled:bg-emerald-50 disabled:text-emerald-700"
                      >
                        <BookmarkPlus size={14} />
                        {watchlist.includes(item.symbol) ? 'In watchlist' : 'Add to watchlist'}
                      </button>
                    </article>
                  )
                })}
              </div>
            </div>
          </>
        )}
      </section>
    )
  }

  const visibleSectors = Object.entries(sectorData?.sectors || {}).filter(([sector, constituents]) =>
    matchesQuery(sectorSearch, sector, ...constituents.flatMap((stock) => [stock.name, stock.symbol]))
  )

  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-900 p-5 text-white shadow-lg sm:p-7 md:flex-row md:items-center">
        <div>
          <p className="text-sm font-semibold uppercase tracking-widest text-blue-200">NSE & BSE market dashboard</p>
          <h1 className="mt-2 text-3xl font-extrabold">Your market, at a glance</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">
            Live indices, intraday movers, company orders, institutional holdings, and sector leaders.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <div
            className="min-w-32 rounded-xl bg-white/10 px-4 py-2.5 text-center"
            title="Market data is checked automatically; displayed prices change when the source has a new quote."
          >
            <p className="text-xs font-medium text-blue-100">Next price refresh in</p>
            <p className="font-mono text-lg font-bold tabular-nums">{formatCountdown(secondsUntilRefresh)}</p>
          </div>
          <button
            type="button"
            onClick={refresh}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/20"
          >
            <RefreshCw size={16} />
            Refresh market data
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Live indices</h2>
            <p className="mt-1 text-sm text-gray-500">Nifty sector and broad-market indices, plus Sensex. Each quote shows its source update time.</p>
          </div>
          <span className="text-xs font-medium text-gray-400">NSE · BSE</span>
        </div>
        {indicesLoading ? (
          <MarketLoader compact label="Loading index quotes…" />
        ) : indicesError ? (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{indicesError}</p>
        ) : (
          <div className="market-ticker-window" role="region" aria-label="Live market indices" tabIndex={0}>
            <div className="market-ticker-track">
              {[0, 1].map((copy) => (
                <div
                  key={copy}
                  className="market-ticker-group"
                  aria-hidden={copy === 1 ? 'true' : undefined}
                >
                  {indices.map((index) => {
                    const change = Number(index.changePercent)
                    return (
                      <article key={`${copy}-${index.name}`} className="market-index-card rounded-xl border border-gray-100 bg-gray-50 p-4">
                        <p className="text-sm font-semibold text-gray-600">{index.name}</p>
                        <p className="mt-2 text-xl font-extrabold text-gray-900">
                          {index.isStale ? 'Unavailable' : formatPrice(index.price)}
                        </p>
                        <p className={`mt-1 text-sm font-semibold ${index.isStale ? 'text-amber-700' : change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {index.isStale ? 'Quote is stale' : formatPercent(change)}
                        </p>
                        <p className="mt-1 text-xs text-gray-400">
                          Source update: {index.asOf || 'time unavailable'}
                        </p>
                      </article>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      {indices.length > 0 && (
        <p className="-mt-5 text-right text-xs text-gray-400">
          NSE indices are from NSE; Sensex is from BSE.
        </p>
      )}

      {renderMovers('Top Gainers', market?.gainers, 'up', gainerSearch, setGainerSearch)}
      {renderMovers('Top Losers', market?.losers, 'down', loserSearch, setLoserSearch)}
      {market?.asOf && <p className="-mt-5 text-right text-xs text-gray-400">NSE market snapshot: {market.asOf}</p>}

      <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-gray-100 p-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-bold text-gray-900">Market announcements since close</h2>
              {announcementFeed && (
                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                  {announcementFeed.count} updates
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-gray-500">
              {announcementFeed
                ? `${formatMarketDateTime(announcementFeed.windowStart)}–${formatMarketDateTime(announcementFeed.windowEnd)} IST · includes weekends and exchange holidays`
                : 'NSE corporate filings from the previous market close, including closed days and holidays.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="relative block w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 text-gray-400" size={17} />
              <input
                type="search"
                placeholder="Search company announcements"
                value={announcementSearch}
                onChange={(event) => {
                  setAnnouncementSearch(event.target.value)
                  setAnnouncementLimit(30)
                }}
                className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <a
              href={announcementFeed?.sourceUrl || 'https://www.nseindia.com/companies-listing/corporate-filings-announcements'}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900"
            >
              NSE filings <ExternalLink size={15} />
            </a>
          </div>
        </div>
        {announcementsLoading ? (
          <MarketLoader compact label="Loading announcements since the previous market close…" />
        ) : announcementsError ? (
          <p role="alert" className="m-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{announcementsError}</p>
        ) : filteredAnnouncements.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            {announcementSearch
              ? 'No announcements match that search.'
              : 'No NSE corporate announcements were published during this period.'}
          </p>
        ) : (
          <>
            <div className="divide-y divide-gray-100">
              {filteredAnnouncements.slice(0, announcementLimit).map((item) => (
                <article key={`${item.symbol}-${item.publishedAt}-${item.headline}`} className="p-5">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.symbol ? (
                          <Link to={`/research/${item.symbol}`} className="text-base font-bold text-gray-900 hover:text-blue-700">
                            {item.company}
                          </Link>
                        ) : (
                          <span className="text-base font-bold text-gray-900">{item.company}</span>
                        )}
                        {item.symbol && (
                          <span className="rounded bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">
                            {item.symbol.replace(/\.NS$/, '')}
                          </span>
                        )}
                        {item.orderRelated && (
                          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
                            Order / contract
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-sm font-semibold text-gray-800">{item.headline}</p>
                      <p className="mt-2 text-sm leading-6 text-gray-600">
                        {item.orderRelated ? `Order brief: ${item.orderBrief}` : item.summary}
                      </p>
                      {item.orderRelated && (
                        <p className="mt-3 text-sm font-semibold text-gray-700">
                          Order value: {item.orderValue || 'Not stated in the filing'}
                        </p>
                      )}
                      {item.details && item.details !== item.summary && (
                        <details className="mt-3 text-sm text-gray-500">
                          <summary className="cursor-pointer font-semibold text-blue-700">Read filing details</summary>
                          <p className="mt-2 leading-6">{item.details}</p>
                        </details>
                      )}
                      <p className="mt-3 text-xs text-gray-400">
                        NSE disclosure · {formatMarketDateTime(item.publishedAt)} IST
                      </p>
                    </div>
                    {item.attachmentUrl && (
                      <a
                        href={item.attachmentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900"
                      >
                        View filing <ExternalLink size={15} />
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {filteredAnnouncements.length > announcementLimit && (
              <div className="border-t border-gray-100 p-4 text-center">
                <button
                  type="button"
                  onClick={() => setAnnouncementLimit((limit) => limit + 30)}
                  className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                >
                  Load more announcements ({filteredAnnouncements.length - announcementLimit} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-gray-100 p-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-bold text-gray-900">Today’s new orders</h2>
              {orderFeed && (
                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                  {orderFeed.count} {orderFeed.count === 1 ? 'announcement' : 'announcements'}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-gray-500">
              NSE award and order-receipt disclosures, with filing-based summaries and current quotes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="relative block w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 text-gray-400" size={17} />
              <input
                type="search"
                placeholder="Search order announcements"
                value={orderSearch}
                onChange={(event) => setOrderSearch(event.target.value)}
                className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <a
              href={orderFeed?.sourceUrl || 'https://www.nseindia.com/companies-listing/corporate-filings-announcements'}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900"
            >
              NSE announcements <ExternalLink size={15} />
            </a>
          </div>
        </div>
        {ordersLoading ? (
          <MarketLoader compact label="Checking today’s NSE disclosures…" />
        ) : ordersError ? (
          <p className="m-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{ordersError}</p>
        ) : !orderFeed?.items?.length ? (
          <p className="p-8 text-center text-sm text-gray-500">
            No order-award or order-receipt announcements were found for {orderFeed?.date || 'today'}.
          </p>
        ) : orderFeed.items.filter((item) =>
          matchesQuery(orderSearch, item.company, item.symbol, item.headline, item.details)
        ).length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">No order announcements match that search.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {orderFeed.items.filter((item) =>
              matchesQuery(orderSearch, item.company, item.symbol, item.headline, item.details)
            ).map((item) => (
              <article key={`${item.symbol}-${item.publishedAt}-${item.headline}`} className="p-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/research/${item.symbol}`} className="text-base font-bold text-gray-900 hover:text-blue-700">
                        {item.company}
                      </Link>
                      <span className="rounded bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">
                        {item.symbol.replace(/\.NS$/, '')}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-gray-800">{item.headline}</p>
                    <p className="mt-2 text-sm leading-6 text-gray-600">
                      {item.summary || item.details || 'The filing contains an order-related disclosure.'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                      <span className="font-semibold text-gray-700">
                        Order value: {item.orderValue || 'Not disclosed in the filing'}
                      </span>
                      <span className="font-semibold text-gray-700">
                        Current price: {item.currentPrice ? formatPrice(item.currentPrice) : item.priceError || 'Unavailable'}
                      </span>
                      {item.priceChangePercent !== null && item.priceChangePercent !== undefined && (
                        <span className={Number(item.priceChangePercent) >= 0 ? 'text-green-600' : 'text-red-600'}>
                          {formatPercent(item.priceChangePercent)}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-gray-400">NSE disclosure · {item.publishedAt}</p>
                    {item.details && item.details !== item.summary && (
                      <details className="mt-3 text-sm text-gray-500">
                        <summary className="cursor-pointer font-semibold text-blue-700">Read filing description</summary>
                        <p className="mt-2 leading-6">{item.details}</p>
                      </details>
                    )}
                  </div>
                  {item.attachmentUrl && (
                    <a
                      href={item.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900"
                    >
                      View filing <ExternalLink size={15} />
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        <p className="border-t border-gray-100 bg-gray-50 px-5 py-3 text-xs text-gray-500">
          Order values are shown only when stated in the filing. Quotes are indicative and this is not investment advice.
        </p>
      </section>

      <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div>
            <h2 className="text-xl font-bold text-gray-900">FII & DII activity</h2>
            <p className="mt-1 text-sm text-gray-500">
              Quarterly shareholding changes plus publicly disclosed NSE bulk/block deals. NSE does not publish a complete per-stock FII/DII trade ledger.
            </p>
          </div>
          <label className="relative block w-full md:w-64">
            <Search className="absolute left-3 top-2.5 text-gray-400" size={17} />
            <input
              type="search"
              placeholder="Search institutional holdings"
              value={holdingsSearch}
              onChange={(event) => setHoldingsSearch(event.target.value)}
              className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </label>
        </div>
        {holdingsLoading ? (
          <MarketLoader compact label="Loading quarterly shareholding patterns…" />
        ) : holdingsError ? (
          <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{holdingsError}</p>
        ) : (
          <>
            <p className="mb-4 text-xs text-gray-500">
              Quarterly source: {holdings.source}. Latest available quarter: {formatQuarter(holdings.asOf)}.
              Quarterly ownership changes are percentages, not traded share quantities.
            </p>
            <div className="mb-5 rounded-xl border border-gray-100 p-4">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                <div>
                  <h3 className="font-bold text-gray-900">NSE disclosed bulk/block deals</h3>
                  <p className="mt-1 text-xs leading-5 text-gray-500">
                    Client, buy/sell side, quantity, and trade date are shown when disclosed. The exchange does not classify each client as FII or DII, these are not all institutional trades, and trade time may not be provided.
                  </p>
                </div>
                {holdings.nseDeals?.asOf && (
                  <span className="shrink-0 text-xs text-gray-400">
                    Report date: {formatMarketDate(holdings.nseDeals.asOf)}
                  </span>
                )}
              </div>
              {!holdings.nseDeals?.available ? (
                <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  {holdings.nseDeals?.message || 'NSE deal disclosures are unavailable.'}
                </p>
              ) : nseDealItems.length === 0 ? (
                <p className="mt-3 py-4 text-sm text-gray-500">
                  No disclosed deals match this search in the latest NSE report.
                </p>
              ) : (
                <>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {nseDealItems.slice(0, nseDealLimit).map((deal) => (
                      <article key={`${deal.dealType}-${deal.symbol}-${deal.clientName}-${deal.side}-${deal.tradeDate}`} className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link to={`/research/${deal.symbol}`} className="block truncate font-bold text-gray-900 hover:text-blue-700">
                              {deal.company}
                            </Link>
                            <p className="text-xs text-gray-500">{deal.symbol.replace(/\.NS$/, '')} · {deal.dealType}</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                            deal.side === 'BUY' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
                          }`}>
                            {deal.side}
                          </span>
                        </div>
                        <p className="mt-3 truncate text-sm font-semibold text-gray-700" title={deal.clientName}>
                          Client: {deal.clientName}
                        </p>
                        <div className="mt-2 space-y-1 text-xs text-gray-500">
                          <p>Quantity: {Number(deal.quantity).toLocaleString('en-IN')} shares</p>
                          <p>Reported average price: {deal.price !== null ? formatPrice(deal.price) : 'Not provided'}</p>
                          <p>Calculated value: {deal.tradeValue !== null ? formatPrice(deal.tradeValue) : 'Unavailable'}</p>
                          <p>
                            Trade date: {formatMarketDate(deal.tradeDate)}
                            {deal.tradeTime ? ` · ${deal.tradeTime} IST` : ' · Time not provided by NSE'}
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                  {nseDealItems.length > nseDealLimit && (
                    <div className="mt-3 text-center">
                      <button
                        type="button"
                        onClick={() => setNseDealLimit((limit) => limit + 12)}
                        className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                      >
                        Show more deals ({nseDealItems.length - nseDealLimit} remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
              <p className="mt-3 text-xs text-gray-400">
                {holdings.nseDeals?.message}
                {' '}
                <a href={holdings.nseDeals?.sourceUrl} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 hover:text-blue-900">
                  NSE deal report <ExternalLink size={12} className="inline" />
                </a>
              </p>
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              {[
                { label: 'Quarterly FII ownership changes', items: fiiActivity },
                { label: 'Quarterly DII ownership changes', items: diiActivity },
              ].map(({ label, items }) => (
                <div key={label} className="rounded-xl border border-gray-100 p-4">
                  <h3 className="mb-3 font-bold text-gray-900">{label} · tracked stocks</h3>
                  {items.length === 0 ? (
                    <p className="py-5 text-sm text-gray-500">No quarterly ownership changes match this search.</p>
                  ) : (
                    <div className="divide-y divide-gray-100">
                      {items.slice(0, 6).map((item) => (
                        <Link
                          key={item.symbol}
                          to={`/research/${item.symbol}`}
                          className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-gray-900">{item.company}</span>
                            <span className="text-xs text-gray-500">
                              {formatQuarter(item.previousQuarter)} → {formatQuarter(item.latestQuarter)}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className={`block font-bold ${
                              item.changePercentagePoints >= 0 ? 'text-green-700' : 'text-red-700'
                            }`}>
                              {item.changePercentagePoints > 0 ? '+' : ''}{item.changePercentagePoints.toFixed(2)} pp
                            </span>
                            <span className="text-xs text-gray-500">{item.holdingPercent.toFixed(2)}% held</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {holdings.dailyDeals && (
              <>
                <div className="mt-5 flex flex-col justify-between gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center">
                  <p>{holdings.dailyDeals.message}</p>
                  <div className="flex shrink-0 gap-4">
                    <a href={holdings.dailyDeals.sourceUrl} target="_blank" rel="noreferrer" className="font-bold underline">
                      BSE deal feed <ExternalLink size={14} className="inline" />
                    </a>
                    <a href={holdings.dailyDeals.nseSourceUrl} target="_blank" rel="noreferrer" className="font-bold underline">
                      NSE deal page <ExternalLink size={14} className="inline" />
                    </a>
                  </div>
                </div>
                {holdings.dailyDeals.items?.length > 0 && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {holdings.dailyDeals.items.map((deal, index) => (
                      <article key={`${deal.scripCode}-${deal.publishedAt}-${index}`} className="rounded-xl border border-gray-100 p-4">
                        <p className="font-bold text-gray-900">{deal.company}</p>
                        <p className="mt-1 text-xs text-gray-500">BSE scrip {deal.scripCode} · {deal.dealType}</p>
                        <div className="mt-3 space-y-1 text-sm text-gray-700">
                          <p>Quantity: {Number(deal.quantity).toLocaleString('en-IN')}</p>
                          <p>Deal price: {formatPrice(deal.price)}</p>
                          <p>Calculated trade value: {formatPrice(deal.calculatedTradeValue)}</p>
                          <p className="text-xs text-gray-400">{deal.publishedAt}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}
            {holdings.unavailable?.length > 0 && (
              <p className="mt-3 text-xs text-gray-500">
                Quarterly data unavailable for {holdings.unavailable.length} tracked companies.
              </p>
            )}
          </>
        )}
      </section>

      <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Explore sectors</h2>
            <p className="mt-1 text-sm text-gray-500">Representative listed companies in major NSE sectors.</p>
          </div>
          <label className="relative block w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 text-gray-400" size={17} />
            <input
              type="search"
              placeholder="Search sectors or stocks"
              value={sectorSearch}
              onChange={(event) => setSectorSearch(event.target.value)}
              className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </label>
        </div>
        {sectorsError ? (
          <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{sectorsError}</p>
        ) : !sectorData ? (
          <MarketLoader compact label="Loading sector companies…" />
        ) : visibleSectors.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">No sectors match that search.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleSectors.map(([sector, constituents]) => (
              <article key={sector} className="rounded-xl border border-gray-100 p-4">
                <h3 className="font-bold text-gray-900">{sector}</h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  {constituents.map((stock) => (
                    <Link
                      key={stock.symbol}
                      to={`/research/${stock.symbol}`}
                      className="rounded-lg bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-blue-50 hover:text-blue-700"
                    >
                      {stock.name}
                    </Link>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
        <p className="mt-4 text-xs text-gray-400">
          Sector lists are representative companies, not a complete index constituent list or a performance ranking.
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-gray-100 p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-bold text-gray-900">All NSE listed equities</h2>
            <p className="mt-1 text-sm text-gray-500">Search the official NSE EQ directory and track the current quote, year-ago price, and today’s volume.</p>
          </div>
          <label className="relative block w-full sm:w-80">
            <Search className="absolute left-3 top-3 text-gray-400" size={18} />
            <input
              type="search"
              placeholder="Search company, symbol, or ISIN"
              value={stockSearch}
              onChange={(event) => {
                setStockSearch(event.target.value)
                setCurrentPage(1)
              }}
              className="w-full rounded-xl border border-gray-200 py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </label>
        </div>
        {stocksLoading ? (
          <MarketLoader label="Loading NSE listed equities…" />
        ) : stocksError ? (
          <p className="m-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{stocksError}</p>
        ) : filteredStocks.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">No NSE stocks match that search.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
              <p className="text-xs text-gray-500">
                Yahoo Finance indicative quotes · {quotesMarketOpen ? 'synchronized with the 1-minute dashboard refresh' : 'market closed · showing latest available quotes'}
                {quotesAsOf && ` · Last quote ${new Date(quotesAsOf).toLocaleTimeString('en-IN')}`}
              </p>
              {quotesLoading && <MarketLoader compact label="Loading page quotes…" />}
            </div>
            {quotesError && <p className="mx-5 mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{quotesError}</p>}
            {Object.keys(quoteErrors).length > 0 && (
              <p className="mx-5 mt-3 text-xs text-amber-700">
                Quotes unavailable for {Object.keys(quoteErrors).slice(0, 6).join(', ')}
                {Object.keys(quoteErrors).length > 6 ? ` and ${Object.keys(quoteErrors).length - 6} more` : ''}.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Company</th>
                    <th className="px-5 py-3 font-semibold">Symbol</th>
                    <th className="px-5 py-3 font-semibold">Current price</th>
                    <th className="px-5 py-3 font-semibold">1 year ago</th>
                    <th className="px-5 py-3 font-semibold">Volume today</th>
                    <th className="px-5 py-3 font-semibold">Today’s move</th>
                    <th className="px-5 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pageStocks.map((stock) => {
                    const quote = quotes[stock.symbol]
                    const movementClass = priceChangeClass(quote?.changePercent)
                    return (
                      <tr key={stock.symbol} className="transition hover:bg-blue-50/40">
                        <td className="px-5 py-3.5 font-medium text-gray-900">{stock.name}</td>
                        <td className="px-5 py-3.5 font-semibold text-gray-700">{stock.symbol.replace(/\.NS$/, '')}</td>
                        <td className={`px-5 py-3.5 font-bold ${movementClass}`}>
                          {quote ? formatPrice(quote.currentPrice) : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-gray-600">
                          {quote?.oneYearAgoPrice !== null && quote?.oneYearAgoPrice !== undefined
                            ? formatPrice(quote.oneYearAgoPrice)
                            : '—'}
                          {quote?.oneYearAgoDate && (
                            <span className="mt-1 block text-xs text-gray-400">{quote.oneYearAgoDate}</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-gray-600">{formatVolume(quote?.volume)}</td>
                        <td className={`px-5 py-3.5 font-semibold ${movementClass}`}>
                          {quote?.changePercent !== null && quote?.changePercent !== undefined
                            ? formatPercent(quote.changePercent)
                            : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link
                            to={`/research/${stock.symbol}`}
                            aria-label={`Open ${stock.name} stock research`}
                            className="font-semibold text-blue-700 hover:text-blue-900"
                          >
                            View
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col justify-between gap-3 border-t border-gray-100 px-5 py-4 text-sm text-gray-500 sm:flex-row sm:items-center">
              <span>
                Showing {pageStart + 1}–{Math.min(pageStart + STOCKS_PER_PAGE, filteredStocks.length)} of {filteredStocks.length} matches
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                  disabled={currentPage === 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 font-medium text-gray-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft size={16} /> Previous
                </button>
                <span className="px-2">Page {currentPage} of {pageCount}</span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}
                  disabled={currentPage >= pageCount}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 font-medium text-gray-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

export default Dashboard
