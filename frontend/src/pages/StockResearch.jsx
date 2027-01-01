import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import axios from 'axios'
import { CandlestickSeries, createChart } from 'lightweight-charts'
import {
  TrendingUp, TrendingDown, Info, Activity, ExternalLink,
  Zap, BarChart2, FileText, AlertCircle, Search, BookmarkPlus
} from 'lucide-react'
import { API_BASE_URL } from '../api'
import MarketLoader from '../MarketLoader'
import { priceChangeClass, useMarketQuotes } from '../marketQuotes'

const formatMetric = (value) => typeof value === 'number'
  ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
  : value ?? 'Unavailable'

const StockResearch = ({ theme }) => {
  const { symbol } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadedSymbol, setLoadedSymbol] = useState(null)
  const [updatesState, setUpdatesState] = useState({ symbol: null, items: [], error: '' })
  const [searchQuery, setSearchQuery] = useState('')
  const [stocks, setStocks] = useState([])
  const [stockSearchError, setStockSearchError] = useState('')
  const [watchlistAddedSymbol, setWatchlistAddedSymbol] = useState(null)
  const [watchlistError, setWatchlistError] = useState('')
  const chartContainerRef = useRef(null)
  const candlestickSeriesRef = useRef(null)
  const quoteState = useMarketQuotes(data?.symbol ? [data.symbol] : [])
  const liveQuote = quoteState.quotes[data?.symbol]
  const chartData = useMemo(() => {
    if (!data?.chartData?.length || !liveQuote?.asOf) return data?.chartData || []

    const latestCandle = data.chartData[data.chartData.length - 1]
    if (latestCandle.date !== liveQuote.asOf.slice(0, 10)) return data.chartData

    const livePrice = Number(liveQuote.currentPrice)
    if (!Number.isFinite(livePrice)) return data.chartData

    return [
      ...data.chartData.slice(0, -1),
      {
        ...latestCandle,
        high: Math.max(latestCandle.high, livePrice),
        low: Math.min(latestCandle.low, livePrice),
        close: livePrice,
      },
    ]
  }, [data, liveQuote])

  useEffect(() => {
    const controller = new AbortController()
    axios.get(`${API_BASE_URL}/api/stocks/all`, { signal: controller.signal })
      .then(({ data: listedStocks }) => {
        if (!Array.isArray(listedStocks)) throw new Error('The NSE stock directory returned an unexpected response.')
        setStocks(listedStocks)
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setStockSearchError(error.response?.data?.detail || error.message || 'Unable to load NSE stock search.')
        }
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const requestedSymbol = symbol || 'RELIANCE.NS'
    const controller = new AbortController()
    let updateRequestInFlight = false

    axios.get(`${API_BASE_URL}/api/stock/${encodeURIComponent(requestedSymbol)}`, { signal: controller.signal })
      .then(res => {
        setData(res.data)
        setLoadedSymbol(requestedSymbol)
      })
      .catch(err => {
        if (!axios.isCancel(err)) {
          setData(null)
          setLoadError(err.response?.data?.detail || 'Unable to load this stock. Check the symbol and try again.')
          setLoadedSymbol(requestedSymbol)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    const loadUpdates = async () => {
      if (updateRequestInFlight || controller.signal.aborted) return
      updateRequestInFlight = true
      try {
        const { data: result } = await axios.get(
          `${API_BASE_URL}/api/stock/${encodeURIComponent(requestedSymbol)}/updates`,
          { signal: controller.signal }
        )
        setUpdatesState({
          symbol: requestedSymbol,
          items: result.items || [],
          error: '',
        })
      } catch (error) {
        if (!axios.isCancel(error)) {
          setUpdatesState({
            symbol: requestedSymbol,
            items: [],
            error: error.response?.data?.detail || 'Unable to load NSE company announcements.',
          })
        }
      } finally {
        updateRequestInFlight = false
      }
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
  }, [symbol])

  useEffect(() => {
    if (!data || !chartContainerRef.current) return

    const chartColors = theme === 'dark'
      ? { background: '#111827', text: '#d1d5db', grid: '#374151' }
      : { background: '#ffffff', text: '#333333', grid: '#f0f0f0' }
    const chart = createChart(chartContainerRef.current, {
      layout: { background: { color: chartColors.background }, textColor: chartColors.text },
      grid: { vertLines: { color: chartColors.grid }, horzLines: { color: chartColors.grid } },
      width: chartContainerRef.current.clientWidth,
      height: chartContainerRef.current.clientHeight,
    })

    const candlestickSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#22c55e', downColor: '#ef4444', borderVisible: false,
      wickUpColor: '#22c55e', wickDownColor: '#ef4444'
    })
    candlestickSeriesRef.current = candlestickSeries

    const formattedData = data.chartData.map(d => ({
      time: d.date,
      open: d.open,
      high: d.high,
      low: d.low,
      close: d.close
    }))

    candlestickSeries.setData(formattedData)
    chart.timeScale().fitContent()

    const resizeChart = () => {
      if (!chartContainerRef.current) return
      chart.applyOptions({
        width: chartContainerRef.current.clientWidth,
        height: chartContainerRef.current.clientHeight,
      })
    }
    window.addEventListener('resize', resizeChart)

    return () => {
      window.removeEventListener('resize', resizeChart)
      candlestickSeriesRef.current = null
      chart.remove()
    }
  }, [data, theme])

  useEffect(() => {
    if (!candlestickSeriesRef.current) return
    candlestickSeriesRef.current.setData(chartData.map((candle) => ({
      time: candle.date,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    })))
  }, [chartData, theme])

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const searchMatches = normalizedQuery
    ? stocks.filter((stock) =>
        stock.symbol.toLowerCase().includes(normalizedQuery) ||
        stock.name.toLowerCase().includes(normalizedQuery)
      ).slice(0, 8)
    : []

  const openStock = (selectedStock) => {
    const typedSymbol = searchQuery.trim().toUpperCase()
    const nextSymbol = selectedStock?.symbol || (typedSymbol.includes('.') ? typedSymbol : `${typedSymbol}.NS`)
    if (!nextSymbol || nextSymbol === '.NS') return
    try {
      const savedHistory = JSON.parse(localStorage.getItem('stock-intelligence-search-history') || '[]')
      const history = Array.isArray(savedHistory) ? savedHistory : []
      localStorage.setItem(
        'stock-intelligence-search-history',
        JSON.stringify([nextSymbol, ...history.filter((item) => item !== nextSymbol)].slice(0, 12))
      )
    } catch {
      setStockSearchError('Unable to save search history in local storage.')
    }
    setSearchQuery(selectedStock?.name || nextSymbol.replace(/\.NS$/, ''))
    navigate(`/research/${encodeURIComponent(nextSymbol)}`)
  }

  const addToWatchlist = () => {
    try {
      const saved = JSON.parse(localStorage.getItem('stock-intelligence-watchlist') || '[]')
      const current = Array.isArray(saved) ? saved : []
      if (!current.includes(data.symbol)) {
        localStorage.setItem('stock-intelligence-watchlist', JSON.stringify([data.symbol, ...current]))
      }
      const history = JSON.parse(localStorage.getItem('stock-intelligence-search-history') || '[]')
      const recentSearches = Array.isArray(history) ? history : []
      localStorage.setItem(
        'stock-intelligence-search-history',
        JSON.stringify([data.symbol, ...recentSearches.filter((item) => item !== data.symbol)].slice(0, 12))
      )
      setWatchlistAddedSymbol(data.symbol)
      setWatchlistError('')
    } catch {
      setWatchlistError('Unable to save this stock in local storage.')
    }
  }

  if (loading || loadedSymbol !== (symbol || 'RELIANCE.NS')) {
    return <MarketLoader label="Loading stock research…" />
  }
  if (!data) return <div className="rounded-2xl bg-white p-8 text-center text-red-600">{loadError || 'Failed to load stock data.'}</div>

  const currentPrice = liveQuote?.currentPrice ?? data.currentPrice
  const currentChangePct = liveQuote?.changePercent ?? data.priceChangePct
  const currentChange = liveQuote?.previousClose !== null && liveQuote?.previousClose !== undefined
    ? currentPrice - liveQuote.previousClose
    : data.priceChange
  const sma50 = liveQuote?.sma50 ?? data.technicals.sma50
  const sma200 = liveQuote?.sma200 ?? data.technicals.sma200
  const volumeRatio = liveQuote?.volumeRatio ?? data.technicals.volumeRatio
  const liveRecommendation = currentPrice > sma50
    && currentPrice > sma200
    && data.technicals.rsi14 >= 45
    && data.technicals.rsi14 <= 70
    ? {
        signal: 'Buy',
        reason: 'The latest available price is above its 50- and 200-day averages, with daily RSI in the selected range.',
      }
    : currentPrice < sma50
        && currentPrice < sma200
        && data.technicals.rsi14 < 45
      ? {
          signal: 'Sell',
          reason: 'The latest available price is below its 50- and 200-day averages and daily RSI indicates weak momentum.',
        }
      : {
          signal: 'Wait',
          reason: 'The latest available price and daily momentum do not align for a clear directional signal.',
        }
  const movementClass = priceChangeClass(currentChangePct)
  const numericChange = Number(currentChange)
  const numericChangePct = Number(currentChangePct)
  const isPositive = Number.isFinite(numericChangePct) && numericChangePct > 0
  const isNegative = Number.isFinite(numericChangePct) && numericChangePct < 0
  const changeLabel = Number.isFinite(numericChange)
    ? `${numericChange > 0 ? '+' : ''}${numericChange.toFixed(2)}`
    : '—'
  const changePctLabel = Number.isFinite(numericChangePct)
    ? `${numericChangePct > 0 ? '+' : ''}${numericChangePct.toFixed(2)}%`
    : '—'
  const stockUpdates = updatesState.symbol === data.symbol ? updatesState : { items: [], error: '' }
  const recommendationClass = liveRecommendation.signal === 'Buy'
    ? 'bg-green-50 text-green-700'
    : liveRecommendation.signal === 'Sell'
      ? 'bg-red-50 text-red-700'
      : 'bg-amber-50 text-amber-700'

  return (
    <div className="space-y-6 pb-20">
      <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
        <label htmlFor="research-search" className="mb-3 block text-sm font-bold text-gray-700">
          Search any NSE stock
        </label>
        <div className="relative">
          <Search className="absolute left-4 top-3.5 text-gray-400" size={18} />
          <input
            id="research-search"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') openStock(searchMatches[0])
            }}
            placeholder="Company name or symbol (e.g. SBIN)"
            className="w-full rounded-xl border border-gray-200 py-3 pl-11 pr-24 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
          <button
            type="button"
            onClick={() => openStock(searchMatches[0])}
            className="absolute right-2 top-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700"
          >
            Search
          </button>
        </div>
        {stockSearchError && <p className="mt-2 text-sm text-red-600">{stockSearchError}</p>}
        {normalizedQuery && searchMatches.length > 0 && (
          <div className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-100">
            {searchMatches.map((stock) => (
              <button
                key={stock.symbol}
                type="button"
                onClick={() => openStock(stock)}
                className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-gray-50"
              >
                <span className="truncate text-sm font-semibold text-gray-800">{stock.name}</span>
                <span className="shrink-0 text-xs text-gray-500">{stock.symbol.replace(/\.NS$/, '')}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Header Info */}
      <div className="flex flex-col items-start justify-between rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <h1 className="break-words text-2xl font-extrabold text-gray-900 sm:text-3xl">{data.shortName}</h1>
            <span className="rounded bg-gray-100 px-3 py-1 text-sm font-bold text-gray-600">{data.symbol}</span>
          </div>
          <p className="text-gray-500 mt-1">{data.sector} • {data.industry}</p>
        </div>
        <div className="mt-4 md:mt-0 text-right">
          <button
            type="button"
            onClick={addToWatchlist}
            className="mb-3 inline-flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm font-bold text-blue-700 hover:bg-blue-100"
          >
            <BookmarkPlus size={16} />
            {watchlistAddedSymbol === data.symbol ? 'Saved to watchlist' : 'Add to watchlist'}
          </button>
          {watchlistError && <p className="mb-2 text-xs text-red-600">{watchlistError}</p>}
          <div className={`text-3xl font-bold ${movementClass}`}>
            ₹{Number(currentPrice).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <div className={`mt-1 flex items-center justify-end font-semibold ${movementClass}`}>
            {isPositive
              ? <TrendingUp size={18} className="mr-1" />
              : isNegative
                ? <TrendingDown size={18} className="mr-1" />
                : <Activity size={18} className="mr-1" />}
            {changeLabel} ({changePctLabel})
          </div>
          <p className="mt-1 text-xs text-gray-500">
            {liveQuote
              ? `Yahoo Finance quote · ${new Intl.DateTimeFormat('en-IN', {
                  hour: 'numeric',
                  minute: '2-digit',
                  timeZone: 'Asia/Kolkata',
                }).format(new Date(liveQuote.asOf))} IST · may be delayed`
              : quoteState.loading
                ? 'Fetching current quote…'
                : 'Showing latest available daily quote'}
          </p>
          {(quoteState.error || quoteState.errors[data.symbol]) && (
            <p className="mt-1 text-xs text-amber-700">
              Live quote unavailable; showing the latest available daily price.
            </p>
          )}
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Market cap', data.marketCap ? `₹${(data.marketCap / 10000000).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr` : 'Unavailable'],
          ['P/E ratio', formatMetric(data.peRatio)],
          ['P/B ratio', formatMetric(data.pbRatio)],
          ['Dividend yield', data.dividendYield !== null ? `${formatMetric(data.dividendYield)}%` : 'Unavailable'],
          ['Return on equity', data.roe !== null ? `${formatMetric(data.roe)}%` : 'Unavailable'],
          ['Debt / equity', formatMetric(data.debtToEquity)],
        ].map(([label, value]) => (
          <article key={label} className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</p>
            <p className="mt-2 text-lg font-bold text-gray-900">{value}</p>
          </article>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Chart & Technicals */}
        <div className="lg:col-span-2 space-y-6">
          {/* Price Chart */}
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-gray-800 flex items-center"><Activity size={18} className="mr-2 text-blue-600"/> Price History (6 Months)</h3>
                <p className="mt-1 text-xs text-gray-500">Daily candles · current session follows the latest available quote</p>
              </div>
              <div className="flex gap-2">
                <button className="px-3 py-1 text-xs font-bold bg-blue-50 text-blue-600 rounded">1D</button>
                <button className="px-3 py-1 text-xs font-bold text-gray-400 hover:bg-gray-50 rounded">1W</button>
                <button className="px-3 py-1 text-xs font-bold text-gray-400 hover:bg-gray-50 rounded">1M</button>
                <button className="px-3 py-1 text-xs font-bold text-gray-400 hover:bg-gray-50 rounded">6M</button>
              </div>
            </div>
            <div ref={chartContainerRef} className="w-full" style={{ height: 'clamp(260px, 55vw, 400px)' }}></div>
          </div>

          {/* Technical Indicators */}
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
            <h3 className="font-bold text-gray-800 mb-6 flex items-center"><BarChart2 size={18} className="mr-2 text-blue-600"/> Technical Indicators</h3>
            <p className="mb-4 text-xs leading-5 text-gray-500">
              Price and volume refresh with the latest available quote. Moving averages, RSI, and company financials use historical provider data.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 text-center">
                <p className="text-xs text-gray-500 mb-1">SMA (20)</p>
                <p className="font-bold text-gray-800">₹{data.technicals.sma20}</p>
              </div>
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 text-center">
                <p className="text-xs text-gray-500 mb-1">SMA (50)</p>
                <p className="font-bold text-gray-800">₹{sma50}</p>
              </div>
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 text-center">
                <p className="text-xs text-gray-500 mb-1">SMA (200)</p>
                <p className="font-bold text-gray-800">₹{sma200}</p>
              </div>
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 text-center">
                <p className="text-xs text-gray-500 mb-1">RSI (14)</p>
                <p className={`font-bold ${data.technicals.rsi14 > 70 ? 'text-red-600' : data.technicals.rsi14 < 30 ? 'text-green-600' : 'text-blue-600'}`}>{data.technicals.rsi14}</p>
              </div>
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 text-center">
                <p className="text-xs text-gray-500 mb-1">Volume Ratio</p>
                <p className={`font-bold ${volumeRatio > 2 ? 'text-green-600' : 'text-gray-800'}`}>{volumeRatio}x</p>
              </div>
            </div>
          </div>

          {/* Financial Results */}
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
            <h3 className="font-bold text-gray-800 mb-6 flex items-center"><FileText size={18} className="mr-2 text-blue-600"/> Quarterly Performance</h3>
            {data.financialResults?.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-gray-50 text-gray-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Quarter</th>
                      <th className="px-4 py-3 font-semibold">Revenue</th>
                      <th className="px-4 py-3 font-semibold">Net Profit</th>
                      <th className="px-4 py-3 font-semibold">OPM %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.financialResults.map((res, i) => (
                      <tr key={i} className="hover:bg-gray-50/50">
                        <td className="px-4 py-4 font-bold text-gray-800">{res.quarter}</td>
                        <td className="px-4 py-4 text-gray-700">{res.revenue}</td>
                        <td className="px-4 py-4 text-gray-700">{res.netProfit}</td>
                        <td className="px-4 py-4 font-semibold text-blue-600">{res.margin}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-4 text-sm text-gray-500">
                <p>{data.financialResultsError || 'Quarterly revenue and profit data is not available from the quote provider for this stock.'}</p>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Intelligence Score and current signal */}
        <div className="space-y-6">
          {/* Intelligence Score */}
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex justify-between items-center mb-6">
              <h3 className="font-bold text-gray-800 flex items-center"><Zap size={18} className="mr-2 text-blue-600"/> Intelligence Score</h3>
              <Info size={16} className="text-gray-400"/>
            </div>
            <div className="flex flex-col items-center py-4">
              <div className="relative flex items-center justify-center">
                <svg className="w-32 h-32 transform -rotate-90">
                  <circle cx="64" cy="64" r="58" stroke="currentColor" strokeWidth="12" fill="transparent" className="text-gray-100" />
                  <circle cx="64" cy="64" r="58" stroke="currentColor" strokeWidth="12" fill="transparent" className="text-blue-600" strokeDasharray={364} strokeDashoffset={364 - (364 * data.scores.overall) / 100} />
                </svg>
                <div className="absolute text-3xl font-black text-gray-900">{data.scores.overall}</div>
              </div>
              <p className={`mt-4 rounded-full px-4 py-1 text-sm font-bold uppercase tracking-widest ${recommendationClass}`}>
                {liveRecommendation.signal}
              </p>
              <p className="mt-3 max-w-xs text-center text-sm text-gray-600">
                {liveRecommendation.reason}
              </p>
              <p className="mt-2 max-w-xs text-center text-xs text-gray-500">
                Directional rule using the latest available quote and historical technicals; not investment advice.
              </p>
            </div>
            <div className="space-y-4 mt-6">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Fundamental Strength</span>
                <span className="font-bold text-gray-800">{data.scores.financial}/100</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Technical Momentum</span>
                <span className="font-bold text-gray-800">{data.scores.technical}/100</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Market Trend</span>
                <span className="font-bold text-gray-800">{data.scores.momentum}/100</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Valuation Score</span>
                <span className="font-bold text-gray-800">{data.scores.valuation}/100</span>
              </div>
            </div>
          </div>

          {/* Technical signal */}
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
            <h3 className="font-bold text-gray-800 mb-4 flex items-center"><Activity size={18} className="mr-2 text-blue-600"/> Buy / Sell / Wait</h3>
            <div className={`rounded-xl p-4 ${recommendationClass}`}>
              <p className="text-lg font-extrabold">{liveRecommendation.signal}</p>
              <p className="mt-1 text-sm leading-6">{liveRecommendation.reason}</p>
            </div>
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-100 bg-amber-50 p-4">
              <AlertCircle size={19} className="mt-0.5 shrink-0 text-amber-600" />
              <p className="text-xs leading-5 text-amber-900">
                This rule-based signal uses historical price averages and RSI. It is not personalized investment advice and does not predict returns.
              </p>
            </div>
          </div>

          {/* Exchange filings */}
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <h3 className="font-bold text-gray-800 mb-5 flex items-center"><FileText size={18} className="mr-2 text-blue-600"/> Recent NSE updates</h3>
            {stockUpdates.error ? (
              <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{stockUpdates.error}</p>
            ) : stockUpdates.items.length === 0 ? (
              <p className="text-sm text-gray-500">No recent NSE announcements were found for this company.</p>
            ) : (
              <div className="space-y-4">
                {stockUpdates.items.slice(0, 6).map((announcement, index) => (
                  <article key={`${announcement.date}-${announcement.title}-${index}`} className="border-l-2 border-gray-100 pl-4">
                    <p className="text-xs font-bold text-gray-400">{announcement.date}</p>
                    <p className="mt-1 text-sm font-semibold text-gray-800">{announcement.title}</p>
                    {announcement.summary && <p className="mt-1 text-sm leading-5 text-gray-600">{announcement.summary}</p>}
                    {announcement.attachmentUrl && (
                      <a href={announcement.attachmentUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-blue-700">
                        Open NSE filing <ExternalLink size={13} />
                      </a>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default StockResearch
