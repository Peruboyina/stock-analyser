import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookmarkPlus,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  ExternalLink,
  Gauge,
  Landmark,
  Newspaper,
  RefreshCw,
  Search,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { API_BASE_URL } from '../api'
import MarketLoader from '../MarketLoader'
import MarketAnnouncementGrid from '../MarketAnnouncementGrid'
import './Dashboard.css'
import { groupAnnouncementsByStock, prioritizeAnnouncements } from '../marketAnnouncementUtils'
import { formatPrice, formatVolume, useMarketQuotes } from '../marketQuotes'

const MARKET_REFRESH_INTERVAL_MS = 60000
const SLOW_REFRESH_INTERVAL_MS = 5 * 60 * 1000
const DASHBOARD_ANNOUNCEMENT_COUNT = 20
const WATCHLIST_KEY = 'stock-intelligence-watchlist'
const SECTOR_INDEX_NAMES = {
  Automobile: 'NIFTY AUTO',
  'Banks & Financials': 'NIFTY BANK',
  Energy: 'NIFTY ENERGY',
  FMCG: 'NIFTY FMCG',
  'Information Technology': 'NIFTY IT',
  Metals: 'NIFTY METAL',
  'Pharma & Healthcare': 'NIFTY PHARMA',
}
const SECTOR_INDEXES = new Set([
  ...Object.values(SECTOR_INDEX_NAMES),
  'NIFTY FINANCIAL SERVICES',
  'NIFTY PRIVATE BANK',
  'NIFTY PSU BANK',
  'NIFTY REALTY',
  'NIFTY MEDIA',
  'NIFTY HEALTHCARE INDEX',
  'NIFTY CONSUMER DURABLES',
  'NIFTY OIL & GAS',
])

const formatPercent = (value) => {
  const change = Number(value)
  return Number.isFinite(change) ? `${change > 0 ? '+' : ''}${change.toFixed(2)}%` : '—'
}

const formatCrores = (value) => {
  const amount = Number(value)
  return Number.isFinite(amount)
    ? `₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`
    : '—'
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
  const [market, setMarket] = useState(null)
  const [marketLoading, setMarketLoading] = useState(true)
  const [marketError, setMarketError] = useState('')
  const [indices, setIndices] = useState([])
  const [indicesLoading, setIndicesLoading] = useState(true)
  const [indicesError, setIndicesError] = useState('')
  const [institutionalFlows, setInstitutionalFlows] = useState(null)
  const [institutionalFlowsLoading, setInstitutionalFlowsLoading] = useState(true)
  const [institutionalFlowsError, setInstitutionalFlowsError] = useState('')
  const [newsFeed, setNewsFeed] = useState(null)
  const [newsLoading, setNewsLoading] = useState(true)
  const [newsError, setNewsError] = useState('')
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
  const [holdingsSearch, setHoldingsSearch] = useState('')
  const [nseDealLimit, setNseDealLimit] = useState(12)
  const [watchlist, setWatchlist] = useState(readWatchlist)
  const [watchlistError, setWatchlistError] = useState('')
  const [selectedSectorName, setSelectedSectorName] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [marketRefreshSignal, setMarketRefreshSignal] = useState(0)
  const [nextRefreshAt, setNextRefreshAt] = useState(() => Date.now() + MARKET_REFRESH_INTERVAL_MS)
  const [countdownNow, setCountdownNow] = useState(Date.now)
  const [marketDateLabel] = useState(() => new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date()))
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

    let refreshCount = 0
    let lastSlowRefreshAt = Date.now()
    const loadLiveMarketData = (refreshQuotes = true) => {
      setNextRefreshAt(Date.now() + MARKET_REFRESH_INTERVAL_MS)
      if (refreshQuotes) setMarketRefreshSignal((signal) => signal + 1)
      load('/api/market/intraday', setMarket, setMarketError, setMarketLoading)
      load('/api/market/indices', (data) => setIndices(data.indices || []), setIndicesError, setIndicesLoading)
      load('/api/market/institutional-flows', setInstitutionalFlows, setInstitutionalFlowsError, setInstitutionalFlowsLoading)
    }
    const loadSlowMarketData = () => {
      lastSlowRefreshAt = Date.now()
      load('/api/market/news', setNewsFeed, setNewsError, setNewsLoading, (data) =>
        Array.isArray(data.market) && Array.isArray(data.watchlist)
      )
      load('/api/market/orders', setOrderFeed, setOrdersError, setOrdersLoading)
      load('/api/market/announcements', setAnnouncementFeed, setAnnouncementsError, setAnnouncementsLoading)
    }

    loadLiveMarketData(false)
    loadSlowMarketData()
    load('/api/market/institutional-holdings', setHoldings, setHoldingsError, setHoldingsLoading)
    load('/api/market/sectors', setSectorData, setSectorsError)

    const refreshTimer = window.setInterval(() => {
      loadLiveMarketData(false)
      refreshCount += 1
      if (refreshCount % 5 === 0) {
        loadSlowMarketData()
      }
    }, MARKET_REFRESH_INTERVAL_MS)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadLiveMarketData()
        if (Date.now() - lastSlowRefreshAt >= SLOW_REFRESH_INTERVAL_MS) loadSlowMarketData()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.clearInterval(refreshTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      controller.abort()
    }
  }, [refreshKey])

  useEffect(() => {
    const countdownTimer = window.setInterval(() => setCountdownNow(Date.now()), 1000)
    return () => window.clearInterval(countdownTimer)
  }, [])

  const stockNames = useMemo(
    () => new Map(Object.values(sectorData?.sectors || {}).flat().map((stock) => [stock.symbol, stock.name])),
    [sectorData]
  )

  const filteredAnnouncements = useMemo(
    () => (announcementFeed?.items || []).filter((item) =>
      matchesQuery(announcementSearch, item.company, item.symbol, item.headline, item.summary, item.details)
    ),
    [announcementFeed, announcementSearch]
  )

  const orderedAnnouncements = useMemo(
    () => prioritizeAnnouncements(groupAnnouncementsByStock(filteredAnnouncements), watchlist),
    [filteredAnnouncements, watchlist]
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

  const refresh = () => {
    setNextRefreshAt(Date.now() + MARKET_REFRESH_INTERVAL_MS)
    setMarketRefreshSignal((signal) => signal + 1)
    setMarketLoading(true)
    setIndicesLoading(true)
    setInstitutionalFlowsLoading(true)
    setNewsLoading(true)
    setOrdersLoading(true)
    setAnnouncementsLoading(true)
    setHoldingsLoading(true)
    setMarketError('')
    setIndicesError('')
    setInstitutionalFlowsError('')
    setNewsError('')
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
      <article className={`dashboard-card mover-card ${isGainerList ? 'mover-gainers' : 'mover-losers'}`}>
        <div className="dashboard-card-heading mover-card-heading">
          <div>
            <p className="dashboard-card-kicker">
              <Icon size={15} /> NSE · INTRADAY
            </p>
            <h2>{title}</h2>
          </div>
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
        {watchlistError && <p role="alert" className="dashboard-error">{watchlistError}</p>}
        {marketLoading ? (
          <MarketLoader compact label="Loading NSE market data…" />
        ) : marketError ? (
          <p role="alert" className="dashboard-error">{marketError}</p>
        ) : visibleItems.length === 0 ? (
          <p className="dashboard-empty">No matching intraday stocks are available.</p>
        ) : (
          <>
            <div className="mover-list">
              {visibleItems.slice(0, 6).map((item) => {
                const code = item.symbol.replace(/\.NS$/, '')
                const change = Number(item.changePercent)
                return (
                  <div className="mover-row" key={item.symbol}>
                    <span className={`mover-marker ${isGainerList ? 'is-positive' : 'is-negative'}`}>
                      <Icon size={16} />
                    </span>
                    <Link to={`/research/${item.symbol}`} className="mover-company">
                      <strong>{stockNames.get(item.symbol) || code}</strong>
                      <span>{code} · Vol {formatVolume(item.volume)}</span>
                    </Link>
                    <span className="mover-price">{formatPrice(item.price)}</span>
                    <strong className={`mover-change ${change >= 0 ? 'is-positive' : 'is-negative'}`}>
                      {formatPercent(change)}
                    </strong>
                    <button
                      type="button"
                      onClick={() => addToWatchlist(item.symbol)}
                      disabled={watchlist.includes(item.symbol)}
                      className="mover-watch-button"
                      aria-label={watchlist.includes(item.symbol) ? `${code} is in your watchlist` : `Add ${code} to your watchlist`}
                      title={watchlist.includes(item.symbol) ? 'In watchlist' : 'Add to watchlist'}
                    >
                      <BookmarkPlus size={15} />
                    </button>
                  </div>
                )
              })}
            </div>
            <p className="mover-list-footnote">Top {Math.min(6, visibleItems.length)} of {visibleItems.length} matches</p>
          </>
        )}
      </article>
    )
  }

  const sectorEntries = Object.entries(sectorData?.sectors || {})
  const selectedSectorEntry = sectorEntries.find(([sector]) => sector === selectedSectorName) || sectorEntries[0]
  const selectedSectorStocks = selectedSectorEntry?.[1] || []
  const sectorQuotes = useMarketQuotes(selectedSectorStocks.map((stock) => stock.symbol), marketRefreshSignal)
  const trackedStocks = [...new Map(
    sectorEntries.flatMap(([sector, stocks]) =>
      stocks.map((stock) => [stock.symbol, { ...stock, sector }])
    )
  ).values()].slice(0, 30)
  const breadthQuotes = useMarketQuotes(trackedStocks.map((stock) => stock.symbol), marketRefreshSignal)
  const trackedSymbolSet = new Set(trackedStocks.map((stock) => stock.symbol))
  const additionalWatchlistSymbols = watchlist
    .slice(0, 6)
    .filter((symbol) => !trackedSymbolSet.has(symbol))
  const additionalWatchlistQuotes = useMarketQuotes(additionalWatchlistSymbols, marketRefreshSignal)
  const watchlistStocks = watchlist.slice(0, 6).map((symbol) => {
    const code = symbol.replace(/\.NS$/, '')
    return {
      symbol,
      code,
      name: stockNames.get(symbol) || code,
      quote: breadthQuotes.quotes[symbol] || additionalWatchlistQuotes.quotes[symbol],
    }
  })
  const watchlistQuoteErrors = { ...breadthQuotes.errors, ...additionalWatchlistQuotes.errors }
  const unavailableWatchlistSymbols = watchlistStocks
    .filter((stock) => watchlistQuoteErrors[stock.symbol])
    .map((stock) => stock.code)
  const trackedQuoteRows = trackedStocks
    .map((stock) => ({ ...stock, quote: breadthQuotes.quotes[stock.symbol] }))
    .filter((stock) => stock.quote && Number.isFinite(Number(stock.quote.changePercent)))
  const breadthLoading = (!sectorData && !sectorsError)
    || (breadthQuotes.loading && trackedQuoteRows.length === 0)
  const breadthAdvances = trackedQuoteRows.filter((stock) => Number(stock.quote.changePercent) > 0).length
  const breadthDeclines = trackedQuoteRows.filter((stock) => Number(stock.quote.changePercent) < 0).length
  const breadthUnchanged = trackedQuoteRows.length - breadthAdvances - breadthDeclines
  const breadthAdvancePercent = trackedQuoteRows.length
    ? (breadthAdvances / trackedQuoteRows.length) * 100
    : 0
  const nearHighStocks = trackedQuoteRows
    .filter(({ quote }) => Number(quote.currentPrice) > 0
      && Number(quote.yearHigh) > 0
      && ((Number(quote.yearHigh) - Number(quote.currentPrice)) / Number(quote.yearHigh)) * 100 <= 5)
    .sort((left, right) => Number(right.quote.currentPrice) / Number(right.quote.yearHigh)
      - Number(left.quote.currentPrice) / Number(left.quote.yearHigh))
    .slice(0, 5)
  const nearLowStocks = trackedQuoteRows
    .filter(({ quote }) => Number(quote.currentPrice) > 0
      && Number(quote.yearLow) > 0
      && ((Number(quote.currentPrice) - Number(quote.yearLow)) / Number(quote.yearLow)) * 100 <= 5)
    .sort((left, right) => Number(left.quote.currentPrice) / Number(left.quote.yearLow)
      - Number(right.quote.currentPrice) / Number(right.quote.yearLow))
    .slice(0, 5)
  const trendLeaders = trackedQuoteRows
    .filter(({ quote }) => Number(quote.yearHigh) > 0
      && Number(quote.currentPrice) > Number(quote.sma50)
      && Number(quote.sma50) > Number(quote.sma200)
      && Number(quote.currentPrice) >= Number(quote.yearHigh) * 0.75)
    .sort((left, right) => Number(right.quote.changePercent) - Number(left.quote.changePercent))
    .slice(0, 5)
  const volumeLeaders = trackedQuoteRows
    .filter(({ quote }) => Number(quote.volumeRatio) >= 1.5)
    .sort((left, right) => Number(right.quote.volumeRatio) - Number(left.quote.volumeRatio))
    .slice(0, 5)
  const sectorIndices = indices
    .filter((index) =>
      SECTOR_INDEXES.has(index.name) &&
      !index.isStale &&
      Number.isFinite(Number(index.changePercent))
    )
    .sort((left, right) => Number(right.changePercent) - Number(left.changePercent))
  const mappedSectorPerformance = new Map(
    Object.entries(SECTOR_INDEX_NAMES).map(([sector, indexName]) => [
      sector,
      indices.find((index) => index.name === indexName && !index.isStale),
    ])
  )
  const niftyIndex = indices.find((index) => index.name === 'NIFTY 50' && !index.isStale)
  const vixIndex = indices.find((index) => index.name === 'INDIA VIX' && !index.isStale)
  const niftyChange = Number(niftyIndex?.changePercent)
  const sectorAdvances = sectorIndices.filter((index) => Number(index.changePercent) > 0).length
  const sectorMood = sectorIndices.length ? (sectorAdvances / sectorIndices.length) * 100 : null
  const momentumMood = Number.isFinite(niftyChange) ? Math.max(0, Math.min(100, 50 + niftyChange * 20)) : null
  const vixValue = Number(vixIndex?.price)
  const vixMood = Number.isFinite(vixValue)
    ? Math.max(0, Math.min(100, 100 - Math.max(0, vixValue - 12) * 3.5))
    : null
  const moodScore = sectorMood === null || momentumMood === null
    ? null
    : Math.round(vixMood === null
      ? sectorMood * 0.6 + momentumMood * 0.4
      : sectorMood * 0.45 + momentumMood * 0.35 + vixMood * 0.2)
  const moodLabel = moodScore === null
    ? 'Unavailable'
    : moodScore < 25 ? 'Fear'
      : moodScore < 45 ? 'Cautious'
        : moodScore < 60 ? 'Neutral'
          : moodScore < 80 ? 'Optimistic' : 'Greed'
  const liveNewsItems = [
    ...(newsFeed?.watchlist || []),
    ...(newsFeed?.market || []),
  ].slice(0, 5)
  const institutionalFlowByCategory = Object.fromEntries(
    (institutionalFlows?.flows || []).map((flow) => [flow.category, flow])
  )
  const renderIndexCards = (copy = '') => indices.map((index) => {
    const change = Number(index.changePercent)
    const positive = !index.isStale && change >= 0
    return (
      <article key={`${index.name}-${copy}`} className="market-stat-card">
        <div className="market-stat-topline">
          <span>{index.name}</span>
          <span className={`market-stat-icon ${positive ? 'is-positive' : 'is-negative'}`}>
            <TrendingUp size={15} />
          </span>
        </div>
        <p className="market-stat-value">
          {index.isStale
            ? 'Unavailable'
            : index.name === 'INDIA VIX'
              ? Number(index.price).toLocaleString('en-IN', { maximumFractionDigits: 2 })
              : formatPrice(index.price)}
        </p>
        <p className={`market-stat-change ${index.isStale ? 'is-muted' : positive ? 'is-positive' : 'is-negative'}`}>
          {index.isStale ? 'Quote unavailable' : formatPercent(change)}
          <span> today</span>
        </p>
        <p className="market-stat-asof">{index.asOf || 'Source time unavailable'}</p>
      </article>
    )
  })

  return (
    <div className="dashboard-page flex flex-col gap-5">
      <header className="dashboard-heading">
        <div>
          <p className="dashboard-eyebrow"><span className="dashboard-eyebrow-dot" /> NSE · BSE MARKET PULSE</p>
          <h1>Market overview</h1>
          <p className="dashboard-subtitle">
            Indian market prices refresh automatically from public NSE, BSE, and Yahoo Finance feeds. Quote timing may vary by provider.
          </p>
          <p className="dashboard-date"><CalendarDays size={15} /> {marketDateLabel} · India
          </p>
        </div>
        <div className="dashboard-heading-actions">
          <span className="dashboard-refresh-note" title="Public market feeds refresh automatically; providers may delay quotes">
            Refresh in <strong>{formatCountdown(secondsUntilRefresh)}</strong>
          </span>
          <button type="button" onClick={refresh} className="dashboard-refresh-button">
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </header>

      <section className="market-stat-grid" aria-label="All market indices">
        <div className="market-index-heading">
          <div>
            <h2>Market indices</h2>
            <p>All NSE indices and BSE Sensex · auto-scrolling right to left · hover to pause.</p>
          </div>
          <span>{indicesLoading ? 'Loading…' : `${indices.length} indices`}</span>
        </div>
        <div className="market-index-scroller" role="region" aria-label="All market indices, auto-scrolling right to left" tabIndex={0}>
          <div className={`market-index-track ${indices.length ? 'is-moving' : ''}`}>
            {indicesLoading ? (
              <MarketLoader compact label="Loading index quotes…" />
            ) : indicesError ? (
              <p role="alert" className="dashboard-error">{indicesError}</p>
            ) : indices.length === 0 ? (
              <p className="dashboard-empty">Index quotes are unavailable right now.</p>
            ) : (
              <>
                <div className="market-index-group">{renderIndexCards()}</div>
                <div className="market-index-group" aria-hidden="true">{renderIndexCards('copy')}</div>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="market-flow-grid">
        <article className="dashboard-card sector-pulse-card">
          <div className="dashboard-card-heading">
            <div>
              <p className="dashboard-card-kicker"><CircleDollarSign size={15} /> SECTOR ROTATION</p>
              <h2>Sectors up & down</h2>
              <p>Market → sectors → stocks. Follow leadership across NSE sector indices.</p>
            </div>
            <span className="dashboard-source-pill">NSE indices</span>
          </div>
          {indicesLoading ? (
            <MarketLoader compact label="Loading sector performance…" />
          ) : sectorIndices.length === 0 ? (
            <p className="dashboard-empty">{indicesError || 'Sector index performance is unavailable.'}</p>
          ) : (
            <div className="sector-pulse-list">
              {sectorIndices.map((index) => {
                const change = Number(index.changePercent)
                const positive = change >= 0
                return (
                  <div className="sector-pulse-row" key={index.name}>
                    <span className="sector-pulse-name">{index.name.replace(/^NIFTY /, '')}</span>
                    <span className={`sector-pulse-track ${positive ? 'is-positive' : 'is-negative'}`}>
                      <span style={{ width: `${Math.min(Math.abs(change) * 25, 100)}%` }} />
                    </span>
                    <strong className={positive ? 'is-positive' : 'is-negative'}>{formatPercent(change)}</strong>
                  </div>
                )
              })}
            </div>
          )}
          <p className="dashboard-footnote">Index performance shows rotation, not direct traded cash flow.</p>
        </article>

        <article className="dashboard-card institutional-flow-card">
          <div className="dashboard-card-heading">
            <div>
              <p className="dashboard-card-kicker"><Landmark size={15} /> FOLLOW THE MONEY</p>
              <h2>FII / DII flows</h2>
              <p>Latest reported NSE cash-market session · ₹ crore</p>
            </div>
            <div className="flex items-center gap-2">
              <Link to="/flows" className="dashboard-text-link">Full tracker <ArrowRight size={15} /></Link>
              {institutionalFlows?.sourceUrl && (
                <a className="dashboard-icon-link" href={institutionalFlows.sourceUrl} target="_blank" rel="noreferrer" aria-label="View NSE FII and DII flow source">
                  <ExternalLink size={16} />
                </a>
              )}
            </div>
          </div>
          {institutionalFlowsLoading ? (
            <MarketLoader compact label="Loading institutional flows…" />
          ) : institutionalFlowsError ? (
            <p role="alert" className="dashboard-error">{institutionalFlowsError}</p>
          ) : (
            <>
              <p className="institutional-flow-date">Reported session: {institutionalFlows?.asOf || 'Date unavailable'}</p>
              {['FII/FPI', 'DII'].map((category) => {
                const flow = institutionalFlowByCategory[category]
                const net = Number(flow?.netValue)
                const positive = Number.isFinite(net) && net >= 0
                return (
                  <div className="institutional-flow-row" key={category}>
                    <span className="institutional-flow-icon"><Landmark size={16} /></span>
                    <div className="institutional-flow-detail">
                      <strong>{category}</strong>
                      <span>Buy {formatCrores(flow?.buyValue)} <i /> Sell {formatCrores(flow?.sellValue)}</span>
                    </div>
                    <div className={`institutional-flow-net ${positive ? 'is-positive' : 'is-negative'}`}>
                      <strong>{flow ? `${positive ? '+' : '−'}${formatCrores(net)}` : '—'}</strong>
                      <span>net {positive ? 'inflow' : 'outflow'}</span>
                    </div>
                  </div>
                )
              })}
              <p className="dashboard-footnote">NSE provisional cash-market data. Figures may be revised.</p>
            </>
          )}
        </article>

        <article className="dashboard-card mood-card">
          <div className="dashboard-card-heading">
            <div>
              <p className="dashboard-card-kicker"><Gauge size={15} /> MARKET SENTIMENT</p>
              <h2>Fear & Greed</h2>
              <p>Directional market mood</p>
            </div>
          </div>
          {indicesLoading ? (
            <MarketLoader compact label="Reading market mood…" />
          ) : moodScore === null ? (
            <p className="dashboard-empty">{indicesError || 'Market mood is unavailable.'}</p>
          ) : (
            <>
              <div className="mood-score">
                <strong>{moodScore}</strong><span>/ 100</span>
              </div>
              <p className={`mood-label mood-${moodLabel.toLowerCase()}`}>{moodLabel}</p>
              <div
                className="mood-meter"
                role="progressbar"
                aria-label="Market mood score"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={moodScore}
              >
                <span style={{ width: `${moodScore}%` }} />
              </div>
              <p className="dashboard-footnote">
                An estimate from NIFTY 50 momentum, sector advances{vixMood === null ? '' : ' and India VIX'}; not an official exchange indicator.
              </p>
            </>
          )}
        </article>
      </section>

      <section className="market-movers-section">
        <div className="market-section-heading">
          <div>
            <p className="dashboard-card-kicker"><Zap size={15} /> FASTEST MOVERS</p>
            <h2>Top Gainers & Losers</h2>
            <p>Biggest NSE moves right now · Indicative exchange data</p>
          </div>
          {market?.asOf && <span className="dashboard-source-pill">Updated {market.asOf}</span>}
        </div>
        <div className="market-movers-grid" aria-label="Top NSE market movers">
          {renderMovers('Top Gainers', market?.gainers, 'up', gainerSearch, setGainerSearch)}
          {renderMovers('Top Losers', market?.losers, 'down', loserSearch, setLoserSearch)}
        </div>
      </section>

      <section className="dashboard-card dashboard-watchlist-panel">
        <div className="dashboard-section-title">
          <div>
            <p className="dashboard-card-kicker"><BookmarkPlus size={15} /> YOUR MARKET</p>
            <h2>Watchlist pulse</h2>
            <p>Saved stocks with their latest available quotes.</p>
          </div>
          <Link to="/watchlist" className="dashboard-text-link">Manage watchlist <ArrowRight size={15} /></Link>
        </div>
        {watchlistError && <p role="alert" className="dashboard-error">{watchlistError}</p>}
        {watchlistStocks.length === 0 ? (
          <div className="dashboard-watchlist-empty">
            <span className="dashboard-watchlist-empty-icon"><BookmarkPlus size={20} /></span>
            <div>
              <strong>Your watchlist is ready to build</strong>
              <p>Save a stock from the movers or research page to keep its latest quote here.</p>
            </div>
            <Link to="/watchlist" className="dashboard-watchlist-cta">Find stocks <ArrowRight size={14} /></Link>
          </div>
        ) : (
          <>
            {(additionalWatchlistQuotes.error || unavailableWatchlistSymbols.length > 0) && (
              <p role="alert" className="dashboard-error">
                {additionalWatchlistQuotes.error || `Quotes unavailable for ${unavailableWatchlistSymbols.join(', ')}.`}
              </p>
            )}
            <div className="dashboard-watchlist-grid">
              {watchlistStocks.map(({ symbol, code, name, quote }) => {
                const change = Number(quote?.changePercent)
                const hasChange = Number.isFinite(change)
                return (
                  <Link to={`/research/${symbol}`} className="dashboard-watchlist-row" key={symbol}>
                    <span className="dashboard-watchlist-mark">{code.slice(0, 2)}</span>
                    <span className="dashboard-watchlist-name">
                      <strong>{name}</strong>
                      <small>{code} · NSE</small>
                    </span>
                    <span className="dashboard-watchlist-value">
                      <strong>{quote ? formatPrice(quote.currentPrice) : '—'}</strong>
                      <small>{quote?.asOf
                        ? formatMarketDateTime(quote.asOf)
                        : watchlistQuoteErrors[symbol] || breadthQuotes.error || additionalWatchlistQuotes.error
                          ? 'Quote unavailable'
                          : 'Fetching quote…'}</small>
                    </span>
                    <span className={`dashboard-watchlist-change ${!hasChange ? 'is-muted' : change >= 0 ? 'is-positive' : 'is-negative'}`}>
                      {hasChange
                        ? <>{change >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}{formatPercent(change)}</>
                        : '—'}
                    </span>
                  </Link>
                )
              })}
            </div>
            {watchlist.length > watchlistStocks.length && (
              <p className="dashboard-footnote">Showing 6 of {watchlist.length} saved stocks.</p>
            )}
          </>
        )}
      </section>

      <section className="dashboard-card market-map-panel">
        <div className="dashboard-section-title">
          <div>
            <p className="dashboard-card-kicker"><Activity size={15} /> MARKET BREADTH & QUICK SCREENS</p>
            <h2>What the market is doing</h2>
            <p>Live quote-derived signals across a representative basket of up to 30 tracked stocks.</p>
          </div>
          <span className="dashboard-source-pill">Yahoo Finance · NSE symbols</span>
        </div>
        {breadthQuotes.error || (!sectorData && sectorsError) ? (
          <p role="alert" className="dashboard-error">{breadthQuotes.error || sectorsError}</p>
        ) : (
          <>
            <div className="market-breadth-summary">
              <div className="market-breadth-copy">
                <span>Tracked basket breadth</span>
                <strong>{breadthLoading ? 'Loading…' : `${breadthAdvances} advancing`}</strong>
                <small>{breadthLoading
                  ? 'Preparing representative NSE basket'
                  : `${breadthDeclines} declining · ${breadthUnchanged} unchanged · ${trackedQuoteRows.length}/${trackedStocks.length} quotes`}</small>
              </div>
              <div
                className="market-breadth-meter"
                role="progressbar"
                aria-label="Advancing share of tracked stock basket"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(breadthAdvancePercent)}
              >
                <span style={{ width: `${breadthAdvancePercent}%` }} />
              </div>
              <p>{breadthQuotes.asOf ? `Quotes as of ${formatMarketDateTime(breadthQuotes.asOf)}` : 'Quote timestamp unavailable'}</p>
            </div>

            <div className="market-quick-screen-grid">
              {[
                {
                  title: 'Near 52-week highs',
                  note: 'Within 5% of the year high',
                  icon: <ArrowUpRight size={15} />,
                  stocks: nearHighStocks,
                  value: (quote) => `${Math.max(0, ((Number(quote.yearHigh) - Number(quote.currentPrice)) / Number(quote.yearHigh)) * 100).toFixed(1)}% from high`,
                  tone: 'is-positive',
                },
                {
                  title: 'Near 52-week lows',
                  note: 'Within 5% of the year low',
                  icon: <ArrowDownRight size={15} />,
                  stocks: nearLowStocks,
                  value: (quote) => `${Math.max(0, ((Number(quote.currentPrice) - Number(quote.yearLow)) / Number(quote.yearLow)) * 100).toFixed(1)}% from low`,
                  tone: 'is-negative',
                },
                {
                  title: 'Trend leaders',
                  note: 'Price > 50D > 200D, near year high',
                  icon: <TrendingUp size={15} />,
                  stocks: trendLeaders,
                  value: (quote) => formatPercent(quote.changePercent),
                  tone: 'is-positive',
                },
                {
                  title: 'Volume activity',
                  note: 'At least 1.5× 20-day average volume',
                  icon: <Zap size={15} />,
                  stocks: volumeLeaders,
                  value: (quote) => `${Number(quote.volumeRatio).toFixed(1)}× avg`,
                  tone: 'is-warning',
                },
              ].map((screen) => (
                <article className="market-quick-screen" key={screen.title}>
                  <div className="market-quick-screen-heading">
                    <span className={`market-quick-screen-icon ${screen.tone}`}>{screen.icon}</span>
                    <div>
                      <h3>{screen.title}</h3>
                      <p>{screen.note}</p>
                    </div>
                  </div>
                  {breadthLoading ? (
                    <MarketLoader compact label="Loading screen…" />
                  ) : screen.stocks.length ? (
                    <div className="market-quick-screen-list">
                      {screen.stocks.map((stock) => (
                        <Link to={`/research/${stock.symbol}`} key={stock.symbol}>
                          <span>{stock.symbol.replace(/\.NS$/, '')}</span>
                          <strong>{screen.value(stock.quote)}</strong>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <p className="market-quick-screen-empty">No matches in the currently tracked basket.</p>
                  )}
                </article>
              ))}
            </div>

            <div className="market-heatmap-heading">
              <div>
                <h3>Stock heatmap</h3>
                <p>Each tile is a tracked stock’s daily move; select one to open its research page.</p>
              </div>
              <div className="market-heatmap-legend"><span className="is-positive" /> Up <span className="is-negative" /> Down</div>
            </div>
            <div className="market-heatmap">
              {sectorEntries.map(([sector]) => {
                const stocks = trackedQuoteRows.filter((stock) => stock.sector === sector)
                if (!stocks.length) return null
                return (
                  <div className="market-heatmap-sector" key={sector}>
                    <h4>{sector}</h4>
                    <div className="market-heatmap-tiles">
                      {stocks.map((stock) => {
                        const change = Number(stock.quote.changePercent)
                        const intensity = Math.min(Math.abs(change), 5) / 5
                        return (
                          <Link
                            to={`/research/${stock.symbol}`}
                            className="market-heatmap-tile"
                            key={stock.symbol}
                            title={`${stock.name} · ${formatPercent(change)}`}
                            style={{
                              backgroundColor: change >= 0
                                ? `rgba(19, 143, 104, ${0.12 + intensity * 0.42})`
                                : `rgba(208, 74, 82, ${0.12 + intensity * 0.42})`,
                            }}
                          >
                            <strong>{stock.symbol.replace(/\.NS$/, '')}</strong>
                            <span>{formatPercent(change)}</span>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              {!trackedQuoteRows.length && breadthLoading && (
                <MarketLoader compact label="Loading tracked market quotes…" />
              )}
              {!trackedQuoteRows.length && !breadthLoading && (
                <p className="dashboard-empty">Heatmap quotes are not available right now.</p>
              )}
            </div>
            <p className="dashboard-footnote">
              Screens and breadth cover only this tracked basket, not every NSE-listed stock. 52-week range, averages and volume are calculated from Yahoo Finance daily history; informational signals only.
            </p>
          </>
        )}
      </section>

      <section className="dashboard-card sector-stock-explorer">
        <div className="dashboard-section-title">
          <div>
            <p className="dashboard-card-kicker"><Activity size={15} /> MARKET → SECTORS → STOCKS</p>
            <h2>Follow sector leaders</h2>
            <p>Select a sector to inspect representative stocks and their latest available quotes.</p>
          </div>
          <span className="dashboard-source-pill">NSE · Yahoo Finance quotes</span>
        </div>
        {sectorsError ? (
          <p role="alert" className="dashboard-error">{sectorsError}</p>
        ) : !selectedSectorEntry ? (
          <MarketLoader compact label="Loading sector map…" />
        ) : (
          <div className="sector-stock-layout">
            <div className="sector-selector" role="list" aria-label="Choose a sector">
              {sectorEntries.map(([sector]) => {
                const performance = mappedSectorPerformance.get(sector)
                const positive = Number(performance?.changePercent) >= 0
                return (
                  <button
                    className={`sector-selector-button ${sector === selectedSectorEntry[0] ? 'is-selected' : ''}`}
                    key={sector}
                    type="button"
                    onClick={() => setSelectedSectorName(sector)}
                  >
                    <span>{sector}</span>
                    <strong className={performance ? positive ? 'is-positive' : 'is-negative' : 'is-muted'}>
                      {performance ? formatPercent(performance.changePercent) : '—'}
                    </strong>
                    <ChevronRight size={15} />
                  </button>
                )
              })}
            </div>
            <div className="sector-stock-content">
              <div className="sector-stock-header">
                <div>
                  <h3>{selectedSectorEntry[0]}</h3>
                  <p>{selectedSectorStocks.length} representative stocks</p>
                </div>
                {mappedSectorPerformance.get(selectedSectorEntry[0]) && (
                  <strong className={Number(mappedSectorPerformance.get(selectedSectorEntry[0]).changePercent) >= 0 ? 'is-positive' : 'is-negative'}>
                    {formatPercent(mappedSectorPerformance.get(selectedSectorEntry[0]).changePercent)}
                  </strong>
                )}
              </div>
              {sectorQuotes.loading && <MarketLoader compact label="Loading sector quotes…" />}
              {sectorQuotes.error && <p role="alert" className="dashboard-error">{sectorQuotes.error}</p>}
              <div className="sector-stock-list">
                {selectedSectorStocks.map((stock) => {
                  const quote = sectorQuotes.quotes[stock.symbol]
                  const change = Number(quote?.changePercent)
                  return (
                    <Link to={`/research/${stock.symbol}`} className="sector-stock-row" key={stock.symbol}>
                      <span className="sector-stock-monogram">{stock.symbol.replace(/\.NS$/, '').slice(0, 2)}</span>
                      <span className="sector-stock-name">
                        <strong>{stock.name}</strong>
                        <small>{stock.symbol.replace(/\.NS$/, '')}</small>
                      </span>
                      <span className="sector-stock-price">{quote ? formatPrice(quote.currentPrice) : '—'}</span>
                      <strong className={`sector-stock-change ${Number.isFinite(change) ? change >= 0 ? 'is-positive' : 'is-negative' : 'is-muted'}`}>
                        {quote ? formatPercent(change) : '—'}
                      </strong>
                      <ArrowRight size={15} />
                    </Link>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="dashboard-card live-news-panel">
        <div className="dashboard-section-title">
          <div>
            <p className="dashboard-card-kicker"><Newspaper size={15} /> LIVE NEWS</p>
            <h2>What’s moving the market</h2>
            <p>{newsFeed?.source || 'Publisher-sourced market headlines'} · refreshes every 5 minutes</p>
          </div>
          <Link to="/news" className="dashboard-text-link">All news <ArrowRight size={15} /></Link>
        </div>
        {newsLoading ? (
          <MarketLoader compact label="Loading live market headlines…" />
        ) : newsError ? (
          <p role="alert" className="dashboard-error">{newsError}</p>
        ) : liveNewsItems.length === 0 ? (
          <p className="dashboard-empty">No current headlines are available.</p>
        ) : (
          <div className="live-news-list">
            {liveNewsItems.map((item) => (
              <article className="live-news-row" key={item.id}>
                <span className="live-news-icon"><Newspaper size={16} /></span>
                <div className="live-news-copy">
                  <div className="live-news-meta">
                    <span>{item.source}</span>
                    <time><Clock3 size={12} /> {formatMarketDateTime(item.publishedAt)}</time>
                  </div>
                  <Link to={`/news/${item.id}`} className="live-news-title">{item.title}</Link>
                  {item.summary && <p>{item.summary}</p>}
                </div>
                <Link to={`/news/${item.id}`} aria-label={`Read ${item.title}`} className="live-news-arrow">
                  <ArrowRight size={16} />
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>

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
                onChange={(event) => setAnnouncementSearch(event.target.value)}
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
            <div className="p-4 sm:p-5">
              <MarketAnnouncementGrid
                items={orderedAnnouncements.slice(0, DASHBOARD_ANNOUNCEMENT_COUNT)}
                watchlist={watchlist}
                sourceUrl={announcementFeed?.sourceUrl}
              />
            </div>
            {orderedAnnouncements.length > DASHBOARD_ANNOUNCEMENT_COUNT && (
              <div className="border-t border-gray-100 p-4 text-center">
                <Link
                  to={announcementSearch
                    ? `/announcements?search=${encodeURIComponent(announcementSearch)}`
                    : '/announcements'}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg bg-blue-700 px-5 py-2 text-sm font-bold text-white transition hover:bg-blue-800"
                >
                  More stocks ({orderedAnnouncements.length - DASHBOARD_ANNOUNCEMENT_COUNT} more)
                </Link>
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
              Quarterly ownership changes for 8 large-cap stocks plus publicly disclosed bulk/block deals. NSE does not publish a complete per-stock FII/DII trade ledger.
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

    </div>
  )
}

export default Dashboard
