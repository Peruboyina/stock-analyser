import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Download,
  ExternalLink,
  Info,
  RefreshCw,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { API_BASE_URL } from '../api'
import { formatPrice, formatVolume, useMarketQuotes } from '../marketQuotes'
import './Report.css'

const WATCHLIST_KEY = 'stock-intelligence-watchlist'
const MAX_REPORT_SYMBOLS = 30

const readWatchlist = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]')
    return Array.isArray(saved)
      ? [...new Set(saved.filter((symbol) => typeof symbol === 'string' && symbol.endsWith('.NS')))]
      : []
  } catch (error) {
    console.error('Unable to read the watchlist for the daily report.', error)
    return []
  }
}

const getErrorMessage = (error, fallback) => (
  error.response?.data?.detail || error.message || fallback
)

const formatDateTime = (value) => {
  if (!value) return 'Time unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
      }).format(date) + ' IST'
}

const formatDate = (value) => {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeZone: 'Asia/Kolkata',
      }).format(date)
}

const formatCrores = (value, signed = false) => {
  if (value === null || value === undefined || value === '') return '—'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  const prefix = signed && amount > 0 ? '+' : amount < 0 ? '−' : ''
  return `${prefix}₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`
}

const formatMetric = (value, suffix = '') => {
  if (value === null || value === undefined || value === '') return '—'
  const metric = Number(value)
  return Number.isFinite(metric) ? `${metric.toLocaleString('en-IN', { maximumFractionDigits: 2 })}${suffix}` : '—'
}

const symbolName = (symbol) => symbol.replace(/\.NS$/, '')

const QuoteMetric = ({ label, value, detail }) => (
  <div className="rounded-xl bg-gray-50 p-4">
    <p className="text-xs font-medium text-gray-500">{label}</p>
    <p className="mt-1 font-bold text-gray-900">{value}</p>
    {detail && <p className="mt-1 text-xs text-gray-500">{detail}</p>}
  </div>
)

const DataSection = ({ title, eyebrow, children, action, className = '' }) => (
  <section className={`space-y-3 ${className}`}>
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        {eyebrow && <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-500">{eyebrow}</p>}
        <h2 className="mt-1 text-lg font-bold text-gray-900">{title}</h2>
      </div>
      {action}
    </div>
    {children}
  </section>
)

const Report = () => {
  const [watchlist, setWatchlist] = useState(readWatchlist)
  const [selectedSymbol, setSelectedSymbol] = useState(() => readWatchlist()[0] || '')
  const [refreshKey, setRefreshKey] = useState(0)
  const [stockReport, setStockReport] = useState({
    symbol: '',
    detail: null,
    range: null,
    announcements: [],
    loading: false,
    errors: [],
  })
  const [sharedData, setSharedData] = useState({
    flows: null,
    holdings: null,
    catalog: [],
    loading: true,
    errors: [],
  })
  const [news, setNews] = useState({ watchlistKey: '', items: [], market: [], loading: false, error: '' })

  const visibleSymbols = useMemo(() => {
    if (!selectedSymbol) return watchlist.slice(0, MAX_REPORT_SYMBOLS)
    return [
      selectedSymbol,
      ...watchlist.filter((symbol) => symbol !== selectedSymbol).slice(0, MAX_REPORT_SYMBOLS - 1),
    ]
  }, [selectedSymbol, watchlist])
  const quoteState = useMarketQuotes(visibleSymbols)
  const watchlistKey = watchlist.join(',')

  useEffect(() => {
    const syncWatchlist = () => {
      const nextWatchlist = readWatchlist()
      setWatchlist(nextWatchlist)
      setSelectedSymbol((current) => nextWatchlist.includes(current) ? current : nextWatchlist[0] || '')
    }
    window.addEventListener('storage', syncWatchlist)
    return () => window.removeEventListener('storage', syncWatchlist)
  }, [])

  useEffect(() => {
    if (!selectedSymbol) return undefined

    const controller = new AbortController()
    const encodedSymbol = encodeURIComponent(selectedSymbol)
    Promise.allSettled([
      axios.get(`${API_BASE_URL}/api/stock/${encodedSymbol}`, { signal: controller.signal }),
      axios.get(`${API_BASE_URL}/api/stock/${encodedSymbol}/price-range`, { signal: controller.signal }),
      axios.get(`${API_BASE_URL}/api/stock/${encodedSymbol}/updates`, { signal: controller.signal }),
    ]).then((results) => {
      if (controller.signal.aborted) return
      const [detailResult, rangeResult, announcementResult] = results
      const errors = []
      if (detailResult.status === 'rejected' && !axios.isCancel(detailResult.reason)) {
        errors.push(`Fundamentals and technicals: ${getErrorMessage(detailResult.reason, 'Could not load stock research data.')}`)
      }
      if (rangeResult.status === 'rejected' && !axios.isCancel(rangeResult.reason)) {
        errors.push(`All-time range: ${getErrorMessage(rangeResult.reason, 'Could not load the all-time price range.')}`)
      }
      if (announcementResult.status === 'rejected' && !axios.isCancel(announcementResult.reason)) {
        errors.push(`Company announcements: ${getErrorMessage(announcementResult.reason, 'Could not load company announcements.')}`)
      }
      setStockReport({
        symbol: selectedSymbol,
        detail: detailResult.status === 'fulfilled' ? detailResult.value.data : null,
        range: rangeResult.status === 'fulfilled' ? rangeResult.value.data : null,
        announcements: announcementResult.status === 'fulfilled'
          ? announcementResult.value.data.items || []
          : [],
        loading: false,
        errors,
      })
    })

    return () => controller.abort()
  }, [refreshKey, selectedSymbol])

  useEffect(() => {
    const controller = new AbortController()
    Promise.allSettled([
      axios.get(`${API_BASE_URL}/api/market/institutional-flows`, { signal: controller.signal }),
      axios.get(`${API_BASE_URL}/api/market/institutional-holdings`, { signal: controller.signal }),
      axios.get(`${API_BASE_URL}/api/stocks`, { signal: controller.signal }),
    ]).then((results) => {
      if (controller.signal.aborted) return
      const [flowResult, holdingsResult, catalogResult] = results
      const errors = []
      if (flowResult.status === 'rejected' && !axios.isCancel(flowResult.reason)) {
        errors.push(`Daily institutional flows: ${getErrorMessage(flowResult.reason, 'Could not load FII/DII data.')}`)
      }
      if (holdingsResult.status === 'rejected' && !axios.isCancel(holdingsResult.reason)) {
        errors.push(`Holdings and deals: ${getErrorMessage(holdingsResult.reason, 'Could not load ownership and deal disclosures.')}`)
      }
      if (catalogResult.status === 'rejected' && !axios.isCancel(catalogResult.reason)) {
        errors.push(`Stock sectors: ${getErrorMessage(catalogResult.reason, 'Could not load stock sector data.')}`)
      }
      setSharedData({
        flows: flowResult.status === 'fulfilled' ? flowResult.value.data : null,
        holdings: holdingsResult.status === 'fulfilled' ? holdingsResult.value.data : null,
        catalog: catalogResult.status === 'fulfilled' ? catalogResult.value.data : [],
        loading: false,
        errors,
      })
    })
    return () => controller.abort()
  }, [refreshKey])

  useEffect(() => {
    if (!watchlist.length) return undefined

    const controller = new AbortController()
    const params = new URLSearchParams()
    watchlist.slice(0, MAX_REPORT_SYMBOLS).forEach((symbol) => params.append('symbols', symbol))
    axios.get(`${API_BASE_URL}/api/market/news?${params.toString()}`, { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data.watchlist) || !Array.isArray(data.market)) {
          throw new Error('The market news service returned an unexpected response.')
        }
        setNews({ watchlistKey, items: data.watchlist, market: data.market, loading: false, error: '' })
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setNews({
            watchlistKey,
            items: [],
            market: [],
            loading: false,
            error: getErrorMessage(error, 'Could not load current stock and market news.'),
          })
        }
      })
    return () => controller.abort()
  }, [watchlist, watchlistKey])

  const selectedQuote = quoteState.quotes[selectedSymbol]
  const currentStockReport = stockReport.symbol === selectedSymbol
    ? stockReport
    : { symbol: selectedSymbol, detail: null, range: null, announcements: [], loading: Boolean(selectedSymbol), errors: [] }
  const currentNews = news.watchlistKey === watchlistKey
    ? news
    : { items: [], market: [], loading: Boolean(watchlist.length), error: '' }
  const selectedDetail = currentStockReport.detail
  const selectedRange = currentStockReport.range
  const announcements = currentStockReport.announcements
  const selectedNews = currentNews.items.filter((item) =>
    item.relatedSymbols?.some(({ symbol }) => symbol === selectedSymbol)
  )
  const latestCandle = selectedDetail?.chartData?.at(-1)
  const fiiHolding = sharedData.holdings?.fiiBuying?.find((item) => item.symbol === selectedSymbol)
  const diiHolding = sharedData.holdings?.diiBuying?.find((item) => item.symbol === selectedSymbol)
  const matchingDeals = [
    ...(sharedData.holdings?.nseDeals?.items || []),
    ...(sharedData.holdings?.dailyDeals?.items || []),
  ].filter((item) => item.symbol === selectedSymbol)

  const sectorOwnership = useMemo(() => {
    const bySymbol = new Map((sharedData.catalog || []).map((stock) => [stock.symbol, stock]))
    const groups = new Map()
    ;['fiiBuying', 'diiBuying'].forEach((category) => {
      ;(sharedData.holdings?.[category] || []).forEach((item) => {
        const sector = bySymbol.get(item.symbol)?.sector
        if (!sector) return
        const entry = groups.get(sector) || { sector, fii: [], dii: [] }
        entry[category === 'fiiBuying' ? 'fii' : 'dii'].push(Number(item.changePercentagePoints))
        groups.set(sector, entry)
      })
    })
    return [...groups.values()].map((entry) => ({
      ...entry,
      fiiAverage: entry.fii.length
        ? entry.fii.reduce((total, value) => total + value, 0) / entry.fii.length
        : null,
      diiAverage: entry.dii.length
        ? entry.dii.reduce((total, value) => total + value, 0) / entry.dii.length
        : null,
    }))
  }, [sharedData.catalog, sharedData.holdings])

  const watchlistQuotes = visibleSymbols.map((symbol) => ({
    symbol,
    quote: quoteState.quotes[symbol],
    error: quoteState.errors[symbol],
  }))
  const lastUpdated = selectedQuote?.asOf || quoteState.asOf || sharedData.flows?.asOf
  const fiiFlow = sharedData.flows?.flows?.find((flow) => flow.category === 'FII/FPI')
  const diiFlow = sharedData.flows?.flows?.find((flow) => flow.category === 'DII')
  const marketNet = Number(fiiFlow?.netValue || 0) + Number(diiFlow?.netValue || 0)
  const marketSentiment = !fiiFlow || !diiFlow
    ? 'Aggregate flow unavailable'
    : marketNet > 0
      ? 'FII + DII combined net buying'
      : marketNet < 0
        ? 'FII + DII combined net selling'
        : 'FII + DII flows are balanced'

  const printReport = () => window.print()
  const refreshReport = () => {
    setStockReport((current) => ({ ...current, loading: Boolean(selectedSymbol) }))
    setSharedData((current) => ({ ...current, loading: true }))
    setNews((current) => ({ ...current, loading: Boolean(watchlist.length), error: '' }))
    setRefreshKey((key) => key + 1)
  }

  return (
    <div className="report-page mx-auto max-w-7xl space-y-7">
      <header className="report-no-print rounded-2xl bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-900 p-5 text-white shadow-lg sm:p-7">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-200">
              <Activity size={15} /> Institutional flow intelligence
            </p>
            <h1 className="mt-2 text-3xl font-extrabold">Daily report</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-blue-100">
              Latest available institutional flows, watchlist activity, ownership changes, company filings, and market news.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            {watchlist.length > 0 && (
              <label className="sr-only" htmlFor="report-stock">Select a watchlist stock</label>
            )}
            {watchlist.length > 0 && (
              <select
                id="report-stock"
                value={selectedSymbol}
                onChange={(event) => setSelectedSymbol(event.target.value)}
                className="min-h-11 rounded-xl border border-white/20 bg-slate-900/60 px-3 text-sm text-white outline-none focus:border-blue-300"
              >
                {watchlist.map((symbol) => (
                  <option key={symbol} value={symbol}>{symbolName(symbol)}</option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={printReport}
              disabled={!selectedSymbol}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-bold text-blue-900 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={16} /> Print / save PDF
            </button>
            <button
              type="button"
              onClick={refreshReport}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/25 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
            >
              <RefreshCw size={15} /> Refresh report
            </button>
          </div>
        </div>
        <p className="mt-4 text-xs text-blue-200">
          Latest available data as of {formatDateTime(lastUpdated)}
        </p>
      </header>

      <div className="report-no-print rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
        <p className="flex items-start gap-2">
          <Info size={17} className="mt-0.5 shrink-0" />
          <span>
            Public data cannot identify every FII/DII stock order, individual retail investor, or buy/sell share quantity.
            Daily FII/DII figures are market-wide; stock ownership is quarterly and limited to the tracked coverage.
            Prices and news may be delayed. This is an informational research brief, not a prediction or investment advice.
          </span>
        </p>
      </div>

      {sharedData.errors.length > 0 && (
        <div role="alert" className="report-no-print rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p className="font-semibold">Some report data could not be loaded.</p>
          {sharedData.errors.map((error) => <p key={error} className="mt-1">{error}</p>)}
        </div>
      )}

      {watchlist.length === 0 ? (
        <section className="report-no-print rounded-2xl border border-gray-100 bg-white p-8 text-center shadow-sm">
          <h2 className="text-xl font-bold text-gray-900">Add stocks to your watchlist</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-gray-500">
            The report is built around your saved NSE stocks. Add a few symbols first to see quotes, research data, news, and a stock-specific PDF.
          </p>
          <Link to="/watchlist" className="mt-5 inline-flex rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700">
            Open watchlist
          </Link>
        </section>
      ) : (
        <>
          <DataSection
            title="Daily FII / DII cash activity"
            eyebrow="Latest reported session"
            className="report-no-print"
            action={sharedData.flows?.sourceUrl && (
              <a href={sharedData.flows.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600">
                NSE report <ExternalLink size={13} />
              </a>
            )}
          >
            {sharedData.loading && !sharedData.flows ? (
              <p className="rounded-xl border border-gray-100 bg-white p-5 text-sm text-gray-500">Loading daily institutional data…</p>
            ) : sharedData.flows ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {[{ label: 'FII / FPI', flow: fiiFlow }, { label: 'DII', flow: diiFlow }].map(({ label, flow }) => (
                    <article key={label} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                      <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{label}</p>
                      <p className={`mt-2 text-2xl font-extrabold ${
                        Number(flow?.netValue) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}>{formatCrores(flow?.netValue, true)}</p>
                      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-gray-100 pt-3 text-sm">
                        <p><span className="block text-xs text-gray-500">Gross buy</span><strong className="mt-1 block text-gray-900">{formatCrores(flow?.buyValue)}</strong></p>
                        <p><span className="block text-xs text-gray-500">Gross sell</span><strong className="mt-1 block text-gray-900">{formatCrores(flow?.sellValue)}</strong></p>
                      </div>
                    </article>
                  ))}
                  <article className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:col-span-2 xl:col-span-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Aggregate interpretation</p>
                    <p className="mt-2 text-lg font-extrabold text-gray-900">{marketSentiment}</p>
                    <p className="mt-2 text-sm text-gray-500">Report date: {formatDate(sharedData.flows.asOf)}</p>
                    <p className="mt-2 text-xs leading-5 text-gray-500">Five- and twenty-session cash-flow trends begin accumulating in the linked Google Sheet after setup.</p>
                  </article>
                </div>
                <p className="text-xs text-gray-500">Source: {sharedData.flows.source || 'NSE'} · These totals are not stock-specific.</p>
              </>
            ) : (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                Daily institutional flows are unavailable. {sharedData.errors.find((error) => error.startsWith('Daily institutional flows:')) || ''}
              </p>
            )}
          </DataSection>

          <DataSection title="Watchlist market pulse" eyebrow="Latest available quote" className="report-no-print">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {watchlistQuotes.map(({ symbol, quote, error }) => {
                const positive = Number(quote?.changePercent) > 0
                const negative = Number(quote?.changePercent) < 0
                return (
                  <button
                    key={symbol}
                    type="button"
                    onClick={() => setSelectedSymbol(symbol)}
                    aria-pressed={selectedSymbol === symbol}
                    className={`rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-blue-300 ${
                      selectedSymbol === symbol ? 'border-blue-500 ring-2 ring-blue-100' : 'border-gray-100'
                    }`}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <strong className="block truncate text-sm text-gray-900">
                          {selectedSymbol === symbol && selectedDetail?.shortName
                            ? selectedDetail.shortName
                            : symbolName(symbol)}
                        </strong>
                        <span className="mt-0.5 block text-xs text-gray-500">{symbolName(symbol)}</span>
                      </span>
                      <span className={`inline-flex shrink-0 items-center gap-1 text-sm font-bold ${
                        positive ? 'text-emerald-600' : negative ? 'text-rose-600' : 'text-gray-500'
                      }`}>
                        {positive ? <ArrowUpRight size={15} /> : negative ? <ArrowDownRight size={15} /> : null}
                        {quote?.changePercent === null || quote?.changePercent === undefined
                          ? '—'
                          : `${positive ? '+' : ''}${formatMetric(quote.changePercent, '%')}`}
                      </span>
                    </span>
                    <span className="mt-4 flex items-end justify-between gap-3">
                      <span>
                        <strong className="block text-base text-gray-900">{formatPrice(quote?.price)}</strong>
                        <span className="mt-1 block text-xs text-gray-500">Volume {formatVolume(quote?.volume)}</span>
                      </span>
                      <span className="text-right text-xs text-gray-500">
                        {quote?.volumeRatio === null || quote?.volumeRatio === undefined
                          ? 'Vol ratio —'
                          : `Vol ${formatMetric(quote.volumeRatio, '×')} avg`}
                        {error && <span className="block max-w-32 text-rose-600">{error}</span>}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
            {watchlist.length > MAX_REPORT_SYMBOLS && (
              <p className="text-xs text-gray-500">Quotes are requested in batches of {MAX_REPORT_SYMBOLS}, matching the public API limit. Select a stock to bring it into the current batch.</p>
            )}
            <p className="text-xs text-gray-500">Price + volume is an estimated activity signal only; a high volume ratio does not prove institutional buying.</p>
          </DataSection>

          <DataSection title="Quarterly ownership and sector clues" eyebrow="Ownership is not daily trading" className="report-no-print">
            {sectorOwnership.length > 0 ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {sectorOwnership.map((sector) => (
                    <article key={sector.sector} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                      <h3 className="font-bold text-gray-900">{sector.sector}</h3>
                      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                        <p className="text-gray-500">FII avg. change<strong className="mt-1 block text-gray-900">{formatMetric(sector.fiiAverage, ' pp')}</strong></p>
                        <p className="text-gray-500">DII avg. change<strong className="mt-1 block text-gray-900">{formatMetric(sector.diiAverage, ' pp')}</strong></p>
                      </div>
                    </article>
                  ))}
                </div>
                <p className="text-xs leading-5 text-gray-500">
                  Sector figures are the average quarterly percentage-point ownership change for covered large-cap stocks only. They are not sector rupee flows and do not represent every listed company.
                </p>
              </>
            ) : (
              <p className="rounded-xl border border-gray-100 bg-white p-4 text-sm text-gray-500">
                Quarterly sector clues are unavailable. The current free ownership feed covers only a limited set of tracked large-cap stocks.
              </p>
            )}
          </DataSection>

          <div className="report-print-content space-y-7 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-7">
            <div className="report-print-heading">
              <p className="text-xs font-bold uppercase tracking-widest">Pradeep · Market Intelligence</p>
              <h1 className="mt-1 text-2xl font-extrabold">{selectedDetail?.shortName || symbolName(selectedSymbol)} stock report</h1>
              <p className="mt-1 text-xs">Latest available data as of {formatDateTime(lastUpdated)}</p>
            </div>
            <div className="report-watermark" aria-hidden="true">pradeep</div>
            <div className="report-no-print flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-500">Selected watchlist stock</p>
                <h2 className="mt-1 text-2xl font-extrabold text-gray-900">{selectedDetail?.shortName || symbolName(selectedSymbol)}</h2>
                <p className="mt-1 text-sm text-gray-500">{selectedSymbol} · {selectedDetail?.sector || 'Sector unavailable'} · {selectedDetail?.industry || 'Industry unavailable'}</p>
              </div>
              <Link to={`/research/${encodeURIComponent(selectedSymbol)}`} className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600">
                Open research <ExternalLink size={14} />
              </Link>
            </div>

            {currentStockReport.errors.length > 0 && (
              <div role="alert" className="report-no-print rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                {currentStockReport.errors.map((error) => <p key={error}>{error}</p>)}
              </div>
            )}
            {currentStockReport.loading && <p className="report-no-print text-sm text-gray-500">Loading selected-stock research…</p>}

            <section className="space-y-3">
              <h3 className="text-base font-bold text-gray-900">Price range and latest session</h3>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <QuoteMetric label="Latest price" value={formatPrice(selectedQuote?.price ?? selectedDetail?.currentPrice)} detail={formatDateTime(selectedQuote?.asOf)} />
                <QuoteMetric label="All-time high" value={formatPrice(selectedRange?.allTimeHigh)} detail={selectedRange?.source || (currentStockReport.errors.some((error) => error.startsWith('All-time range:')) ? 'Historical range unavailable' : '')} />
                <QuoteMetric label="All-time low" value={formatPrice(selectedRange?.allTimeLow)} detail="Yahoo maximum monthly history" />
                <QuoteMetric label="Latest session volume" value={`${formatVolume(selectedQuote?.volume ?? latestCandle?.volume)} shares`} detail="Buy/sell side quantities are not publicly identified" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <QuoteMetric label="Open" value={formatPrice(selectedQuote?.open ?? latestCandle?.open)} />
                <QuoteMetric label="High" value={formatPrice(selectedQuote?.high ?? latestCandle?.high)} />
                <QuoteMetric label="Low" value={formatPrice(selectedQuote?.low ?? latestCandle?.low)} />
                <QuoteMetric label="Close / latest" value={formatPrice(selectedQuote?.close ?? latestCandle?.close)} detail={latestCandle?.date ? `Bar date ${formatDate(latestCandle.date)}` : ''} />
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-gray-900">Fundamentals and technicals</h3>
              {selectedDetail ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <QuoteMetric label="Market cap" value={selectedDetail.marketCap ? `₹${new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 2 }).format(selectedDetail.marketCap)}` : '—'} />
                  <QuoteMetric label="P/E" value={formatMetric(selectedDetail.peRatio)} />
                  <QuoteMetric label="P/B" value={formatMetric(selectedDetail.pbRatio)} />
                  <QuoteMetric label="Return on equity" value={formatMetric(selectedDetail.roe, '%')} />
                  <QuoteMetric label="Debt / equity" value={formatMetric(selectedDetail.debtToEquity)} />
                  <QuoteMetric label="Dividend yield" value={formatMetric(selectedDetail.dividendYield, '%')} />
                  <QuoteMetric label="RSI (14)" value={formatMetric(selectedDetail.technicals?.rsi14)} />
                  <QuoteMetric label="Volume vs. 20-day avg." value={formatMetric(selectedQuote?.volumeRatio ?? selectedDetail.technicals?.volumeRatio, '×')} />
                  <QuoteMetric label="SMA 20" value={formatPrice(selectedDetail.technicals?.sma20)} />
                  <QuoteMetric label="SMA 50" value={formatPrice(selectedDetail.technicals?.sma50)} />
                  <QuoteMetric label="SMA 200" value={formatPrice(selectedDetail.technicals?.sma200)} />
                  <QuoteMetric label="Data source" value="Yahoo Finance" detail="May be delayed or revised" />
                </div>
              ) : !currentStockReport.loading && (
                <p className="rounded-xl border border-gray-100 bg-gray-50 p-4 text-sm text-gray-500">Fundamental and technical data is unavailable for this stock.</p>
              )}
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-gray-900">FII / DII information</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <QuoteMetric
                  label={`FII / FPI holding · ${formatDate(sharedData.holdings?.asOf)}`}
                  value={fiiHolding ? `${formatMetric(fiiHolding.holdingPercent, '%')} (${formatMetric(fiiHolding.changePercentagePoints, ' pp')} QoQ)` : 'Not in tracked ownership set'}
                  detail="Quarterly holding; not daily stock orders"
                />
                <QuoteMetric
                  label={`DII holding · ${formatDate(sharedData.holdings?.asOf)}`}
                  value={diiHolding ? `${formatMetric(diiHolding.holdingPercent, '%')} (${formatMetric(diiHolding.changePercentagePoints, ' pp')} QoQ)` : 'Not in tracked ownership set'}
                  detail="Quarterly holding; not daily stock orders"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {[{ label: 'Market-wide FII / FPI net', flow: fiiFlow }, { label: 'Market-wide DII net', flow: diiFlow }].map(({ label, flow }) => (
                  <QuoteMetric key={label} label={`${label} · ${formatDate(sharedData.flows?.asOf)}`} value={formatCrores(flow?.netValue, true)} detail="Aggregate cash-market activity across the market" />
                ))}
              </div>
              <p className="text-xs leading-5 text-gray-500">NSE does not publish complete daily FII/DII buy/sell quantities for each individual stock. Newly appearing shareholder identities are not included in the current feed.</p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-gray-900">Company announcements</h3>
              {announcements.length ? (
                <ul className="space-y-2">
                  {announcements.slice(0, 6).map((item, index) => (
                    <li key={`${item.date}-${index}`} className="rounded-xl bg-gray-50 p-3">
                      <p className="text-sm font-semibold text-gray-900">{item.title}</p>
                      <p className="mt-1 text-xs text-gray-500">{formatDate(item.date)}</p>
                      {item.summary && <p className="mt-2 text-sm leading-5 text-gray-600">{item.summary}</p>}
                      {item.attachmentUrl && <a href={item.attachmentUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600">Open filing <ExternalLink size={12} /></a>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">
                  {currentStockReport.loading ? 'Loading company filings…' : currentStockReport.errors.some((error) => error.startsWith('Company announcements:')) ? 'Company filings could not be loaded.' : 'No matching filings were returned in the latest announcement window.'}
                </p>
              )}
              <p className="text-xs text-gray-500">Source: NSE corporate announcements; promoter transaction classification may require reading the original filing.</p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-gray-900">Stock news and external market headlines</h3>
              {currentNews.error && <p role="alert" className="text-sm text-rose-700">News feed unavailable. {currentNews.error}</p>}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-gray-700">Watchlist stock matches</h4>
                  {selectedNews.length ? selectedNews.slice(0, 5).map((item) => (
                    <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="block rounded-xl bg-gray-50 p-3 hover:bg-blue-50">
                      <strong className="block text-sm text-gray-900">{item.title}</strong>
                      <span className="mt-1 block text-xs text-gray-500">{item.source} · {formatDateTime(item.publishedAt)}</span>
                    </a>
                  )) : <p className="rounded-xl bg-gray-50 p-3 text-sm text-gray-500">{currentNews.loading ? 'Loading stock news…' : 'No current headline matched this stock in the available feed.'}</p>}
                </div>
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-gray-700">Other market headlines</h4>
                  {currentNews.market.slice(0, 4).map((item) => (
                    <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="block rounded-xl bg-gray-50 p-3 hover:bg-blue-50">
                      <strong className="block text-sm text-gray-900">{item.title}</strong>
                      <span className="mt-1 block text-xs text-gray-500">{item.source} · {formatDateTime(item.publishedAt)}</span>
                    </a>
                  ))}
                  {!currentNews.market.length && <p className="rounded-xl bg-gray-50 p-3 text-sm text-gray-500">{currentNews.loading ? 'Loading market headlines…' : 'No external market headlines are available.'}</p>}
                </div>
              </div>
              <p className="text-xs text-gray-500">News source: The Economic Times RSS feed. Coverage is not guaranteed to include every company or global event.</p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-gray-900">Disclosed deals and derivatives</h3>
              {matchingDeals.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {matchingDeals.slice(0, 6).map((deal, index) => (
                    <QuoteMetric
                      key={`${deal.dealType}-${deal.clientName || index}`}
                      label={`${deal.dealType || 'Exchange deal'} · ${deal.side || 'Side unavailable'}`}
                      value={`${formatVolume(deal.quantity)} shares`}
                      detail={`${deal.clientName || 'Client not named'} · ${formatPrice(deal.price)}`}
                    />
                  ))}
                </div>
              ) : (
                <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">No matching bulk/block deal was returned in the latest available disclosures.</p>
              )}
              <p className="text-xs leading-5 text-gray-500">
                FII index futures/options positioning and open-interest changes are not available in the integrated free feed.
                <a href="https://www.nseindia.com/reports/fii-derivatives-statistics" target="_blank" rel="noreferrer" className="ml-1 font-semibold text-blue-600">Check NSE derivatives reports <ExternalLink size={11} className="inline" /></a>
              </p>
            </section>

            <footer className="border-t border-gray-200 pt-4 text-xs leading-5 text-gray-500">
              Not a SEBI-registered investment adviser or research analyst. Public-source data can be delayed, incomplete, revised, or unavailable. This report is informational only and is not a buy/sell recommendation. All trades have a buyer and seller; public data does not provide total retail or institutional buy/sell quantities for this stock.
            </footer>
          </div>

          <DataSection title="Report coverage notes" eyebrow="Signals versus disclosed facts" className="report-no-print">
            <div className="grid gap-3 md:grid-cols-3">
              <article className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <h3 className="font-bold text-gray-900">Sector rotation</h3>
                <p className="mt-2 text-sm leading-5 text-gray-500">Available sector clues are derived from quarterly ownership changes in the limited tracked set, not daily sector allocations.</p>
              </article>
              <article className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <h3 className="font-bold text-gray-900">Next-session watchlist</h3>
                <p className="mt-2 text-sm leading-5 text-gray-500">Use the watchlist pulse, filings, news, and reported flows as research inputs. No move is predicted and no trade is recommended.</p>
              </article>
              <article className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <h3 className="font-bold text-gray-900">5 / 20-session trends</h3>
                <p className="mt-2 text-sm leading-5 text-gray-500">The free NSE endpoint currently supplies the latest report, not a complete rolling history. The Google Sheet job will build history from the dates it captures.</p>
              </article>
            </div>
          </DataSection>
        </>
      )}

    </div>
  )
}

export default Report
