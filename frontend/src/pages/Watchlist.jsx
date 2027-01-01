import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { Bookmark, ExternalLink, Plus, Search, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { API_BASE_URL } from '../api'
import MarketLoader from '../MarketLoader'
import { formatPrice, formatVolume, priceChangeClass, useMarketQuotes } from '../marketQuotes'

const WATCHLIST_KEY = 'stock-intelligence-watchlist'
const SEARCH_HISTORY_KEY = 'stock-intelligence-search-history'

const readSymbols = (key) => {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []
  } catch (error) {
    console.error(`Unable to read ${key} from local storage.`, error)
    return []
  }
}

const recordSearch = (symbol) => {
  const history = readSymbols(SEARCH_HISTORY_KEY)
  const nextHistory = [symbol, ...history.filter((item) => item !== symbol)].slice(0, 12)
  localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(nextHistory))
  return nextHistory
}

const Watchlist = () => {
  const [stocks, setStocks] = useState([])
  const [stocksError, setStocksError] = useState('')
  const [watchlist, setWatchlist] = useState(() => readSymbols(WATCHLIST_KEY))
  const [history, setHistory] = useState(() => readSymbols(SEARCH_HISTORY_KEY))
  const [query, setQuery] = useState('')
  const [updates, setUpdates] = useState({})
  const quoteState = useMarketQuotes(watchlist.slice(0, 30))

  useEffect(() => {
    const controller = new AbortController()
    axios.get(`${API_BASE_URL}/api/stocks/all`, { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error('The NSE stock directory returned an unexpected response.')
        setStocks(data)
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setStocksError(error.response?.data?.detail || error.message || 'Unable to load listed stocks.')
        }
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist))
  }, [watchlist])

  useEffect(() => {
    const symbols = watchlist.slice(0, 10)
    if (!symbols.length) return undefined

    const controller = new AbortController()
    let requestInFlight = false
    const loadUpdates = () => {
      if (requestInFlight || controller.signal.aborted) return
      requestInFlight = true
      Promise.all(symbols.map(async (symbol) => {
        try {
          const { data } = await axios.get(
            `${API_BASE_URL}/api/stock/${encodeURIComponent(symbol)}/updates`,
            { signal: controller.signal }
          )
          return [symbol, { items: data.items || [], error: '' }]
        } catch (error) {
          if (axios.isCancel(error)) return [symbol, null]
          return [
            symbol,
            { items: [], error: error.response?.data?.detail || 'Unable to load company updates.' },
          ]
        }
      })).then((entries) => {
        if (!controller.signal.aborted) {
          setUpdates(Object.fromEntries(entries.filter(([, value]) => value)))
        }
      }).finally(() => {
        requestInFlight = false
      })
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') loadUpdates()
    }
    loadUpdates()
    const updatesTimer = window.setInterval(loadUpdates, 300000)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.clearInterval(updatesTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      controller.abort()
    }
  }, [watchlist])

  const updatesLoading = watchlist.slice(0, 10).some(
    (symbol) => !Object.prototype.hasOwnProperty.call(updates, symbol)
  )

  const suggestions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    if (!normalizedQuery) return []
    return stocks
      .filter((stock) =>
        stock.symbol.toLowerCase().includes(normalizedQuery) ||
        stock.name.toLowerCase().includes(normalizedQuery)
      )
      .slice(0, 8)
  }, [stocks, query])

  const stocksBySymbol = useMemo(
    () => new Map(stocks.map((stock) => [stock.symbol, stock])),
    [stocks]
  )

  const addToWatchlist = (symbol) => {
    setWatchlist((current) => current.includes(symbol) ? current : [symbol, ...current])
    const nextHistory = recordSearch(symbol)
    setHistory(nextHistory)
    setQuery('')
  }

  const removeFromWatchlist = (symbol) => {
    setWatchlist((current) => current.filter((item) => item !== symbol))
  }

  const clearHistory = () => {
    localStorage.removeItem(SEARCH_HISTORY_KEY)
    setHistory([])
  }

  const openHistoryItem = (symbol) => setHistory(recordSearch(symbol))

  return (
    <div className="space-y-7">
      <section className="rounded-2xl bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-900 p-5 text-white shadow-lg sm:p-7">
        <p className="text-sm font-semibold uppercase tracking-widest text-blue-200">Personal stocks</p>
        <h1 className="mt-2 text-3xl font-extrabold">My watchlist</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-300">
          Search NSE stocks, keep your recent searches close, and follow company filings for saved stocks.
        </p>
      </section>

      <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <label htmlFor="watchlist-search" className="mb-3 block text-lg font-bold text-gray-900">
          Find a stock
        </label>
        <div className="relative">
          <Search className="absolute left-4 top-3.5 text-gray-400" size={18} />
          <input
            id="watchlist-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search company or NSE symbol"
            className="w-full rounded-xl border border-gray-200 py-3 pl-11 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </div>
        {stocksError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{stocksError}</p>}
        {query.trim() && !stocksError && (
          <div className="mt-3 divide-y divide-gray-100 rounded-xl border border-gray-100">
            {suggestions.length === 0 ? (
              stocks.length
                ? <p className="p-4 text-sm text-gray-500">No listed NSE stocks match that search.</p>
                : <MarketLoader compact label="Loading the NSE stock directory…" />
            ) : suggestions.map((stock) => (
              <div key={stock.symbol} className="flex items-center justify-between gap-3 p-3">
                <Link
                  to={`/research/${stock.symbol}`}
                  onClick={() => {
                    const nextHistory = recordSearch(stock.symbol)
                    setHistory(nextHistory)
                  }}
                  className="min-w-0"
                >
                  <span className="block truncate text-sm font-semibold text-gray-900">{stock.name}</span>
                  <span className="text-xs text-gray-500">{stock.symbol.replace(/\.NS$/, '')}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => addToWatchlist(stock.symbol)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
                >
                  <Plus size={15} />
                  {watchlist.includes(stock.symbol) ? 'Saved' : 'Add'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Recent searches</h2>
            <p className="mt-1 text-sm text-gray-500">Saved locally on this device.</p>
          </div>
          {history.length > 0 && (
            <button type="button" onClick={clearHistory} className="text-sm font-semibold text-gray-500 hover:text-red-600">
              Clear history
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="rounded-xl bg-gray-50 p-5 text-sm text-gray-500">Your stock searches will appear here.</p>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {history.map((symbol) => {
              const stock = stocksBySymbol.get(symbol)
              return (
                <div key={symbol} className="min-w-52 rounded-xl border border-gray-100 bg-gray-50 p-4">
                  <Link to={`/research/${symbol}`} onClick={() => openHistoryItem(symbol)}>
                    <p className="truncate text-sm font-bold text-gray-900">{stock?.name || symbol.replace(/\.NS$/, '')}</p>
                    <p className="mt-1 text-xs text-gray-500">{symbol.replace(/\.NS$/, '')}</p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => addToWatchlist(symbol)}
                    className="mt-3 text-xs font-bold text-blue-700 hover:text-blue-900"
                  >
                    {watchlist.includes(symbol) ? 'Already saved' : 'Add to watchlist'}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Saved stocks & company updates</h2>
          <p className="mt-1 text-sm text-gray-500">Recent NSE corporate announcements for your saved companies.</p>
        </div>
        {watchlist.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
            <Bookmark size={28} className="mx-auto text-gray-300" />
            <p className="mt-3 font-semibold text-gray-700">Your watchlist is empty</p>
            <p className="mt-1 text-sm text-gray-500">Search for a company above and add it to start tracking updates.</p>
          </div>
        ) : (
          <>
            {updatesLoading && <MarketLoader compact label="Loading company filings…" />}
            {quoteState.loading && <MarketLoader compact label="Loading watchlist quotes…" />}
            {quoteState.error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{quoteState.error}</p>}
            {Object.keys(quoteState.errors).length > 0 && (
              <p className="text-xs text-amber-700">
                Current quotes unavailable for {Object.keys(quoteState.errors).join(', ')}.
              </p>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              {watchlist.map((symbol) => {
                const stock = stocksBySymbol.get(symbol)
                const stockUpdates = updates[symbol]
                const quote = quoteState.quotes[symbol]
                const movementClass = priceChangeClass(quote?.changePercent)
                return (
                  <article key={symbol} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={`/research/${symbol}`} className="block truncate text-lg font-bold text-gray-900 hover:text-blue-700">
                          {stock?.name || symbol.replace(/\.NS$/, '')}
                        </Link>
                        <p className="text-xs text-gray-500">{symbol.replace(/\.NS$/, '')}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFromWatchlist(symbol)}
                        aria-label={`Remove ${symbol} from watchlist`}
                        className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                    <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-xl bg-blue-50 p-3">
                      <div>
                        <p className="text-xs font-semibold text-gray-500">Yahoo Finance quote · may be delayed</p>
                        <p className={`mt-1 font-bold ${movementClass}`}>
                          {quote ? formatPrice(quote.currentPrice) : quoteState.loading ? 'Loading…' : 'Unavailable'}
                        </p>
                        {quote?.asOf && (
                          <p className="mt-1 text-xs text-gray-500">
                            Updated {new Intl.DateTimeFormat('en-IN', {
                              hour: 'numeric',
                              minute: '2-digit',
                              timeZone: 'Asia/Kolkata',
                            }).format(new Date(quote.asOf))} IST
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className={`text-sm font-bold ${movementClass}`}>
                          {quote?.changePercent !== null && quote?.changePercent !== undefined
                            ? `${quote.changePercent > 0 ? '+' : ''}${quote.changePercent.toFixed(2)}%`
                            : '—'}
                        </p>
                        <p className="mt-1 text-xs text-gray-500">Volume today: {formatVolume(quote?.volume)}</p>
                      </div>
                    </div>
                    {stockUpdates?.error ? (
                      <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{stockUpdates.error}</p>
                    ) : !stockUpdates ? (
                      <p className="mt-4 text-sm text-gray-500">Waiting for company updates…</p>
                    ) : stockUpdates.items.length === 0 ? (
                      <p className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-500">
                        No recent NSE announcements were found for this company.
                      </p>
                    ) : (
                      <div className="mt-4 space-y-4">
                        {stockUpdates.items.slice(0, 3).map((item, index) => (
                          <div key={`${item.date}-${item.title}-${index}`} className="border-l-2 border-blue-100 pl-3">
                            <p className="text-xs text-gray-400">{item.date}</p>
                            <p className="mt-1 text-sm font-semibold text-gray-800">{item.title}</p>
                            {item.summary && <p className="mt-1 text-sm leading-5 text-gray-600">{item.summary}</p>}
                            {item.attachmentUrl && (
                              <a href={item.attachmentUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-blue-700">
                                Open NSE filing <ExternalLink size={13} />
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
            {watchlist.length > 10 && (
              <p className="text-xs text-gray-500">Updates are loaded for the first 10 saved stocks.</p>
            )}
          </>
        )}
      </section>
    </div>
  )
}

export default Watchlist
