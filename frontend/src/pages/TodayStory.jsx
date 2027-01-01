import React, { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { Activity, Clock3, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { API_BASE_URL } from '../api'
import MarketLoader from '../MarketLoader'
import { formatPrice, formatVolume } from '../marketQuotes'

const WATCHLIST_KEY = 'stock-intelligence-watchlist'
const MAX_SYMBOLS_PER_REQUEST = 30

const readWatchlist = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]')
    return Array.isArray(saved)
      ? [...new Set(saved.filter((symbol) => typeof symbol === 'string' && symbol.endsWith('.NS')))]
      : []
  } catch (error) {
    console.error('Unable to read the watchlist for Today Story.', error)
    return []
  }
}

const splitIntoBatches = (items, size) => {
  const batches = []
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size))
  }
  return batches
}

const TodayStory = () => {
  const [watchlist] = useState(readWatchlist)
  const [story, setStory] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [marketStatus, setMarketStatus] = useState({ loading: true, marketOpen: false, error: '' })
  const storyRequest = useRef(null)

  useEffect(() => () => storyRequest.current?.abort(), [])

  useEffect(() => {
    const controller = new AbortController()
    let requestInFlight = false
    const loadMarketStatus = async () => {
      if (requestInFlight || controller.signal.aborted) return
      requestInFlight = true
      try {
        const { data } = await axios.get(`${API_BASE_URL}/api/market/calendar`, { signal: controller.signal })
        if (typeof data.marketOpen !== 'boolean') {
          throw new Error('The market calendar returned an unexpected response.')
        }
        setMarketStatus({ loading: false, marketOpen: data.marketOpen, error: '' })
      } catch (requestError) {
        if (!axios.isCancel(requestError)) {
          setMarketStatus({
            loading: false,
            marketOpen: false,
            error: requestError.response?.data?.detail || requestError.message || 'Unable to verify NSE market hours.',
          })
        }
      } finally {
        requestInFlight = false
      }
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') loadMarketStatus()
    }
    loadMarketStatus()
    const timer = window.setInterval(loadMarketStatus, 60000)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  const buildTodayStory = async () => {
    if (loading) return
    if (!watchlist.length) {
      setError('Add NSE stocks to your watchlist before creating Today Story.')
      return
    }

    const controller = new AbortController()
    storyRequest.current = controller
    setError('')
    setLoading(true)
    try {
      const { data: calendar } = await axios.get(`${API_BASE_URL}/api/market/calendar`, {
        signal: controller.signal,
      })
      if (typeof calendar.marketOpen !== 'boolean') {
        throw new Error('The market calendar returned an unexpected response.')
      }
      setMarketStatus({ loading: false, marketOpen: Boolean(calendar.marketOpen), error: '' })
      if (!calendar.marketOpen) {
        setError('Today Story is available only during NSE market hours (9:15 AM–3:30 PM IST).')
        return
      }

      const batches = splitIntoBatches(watchlist, MAX_SYMBOLS_PER_REQUEST)
      const quoteRequests = batches.map(async (symbols) => {
        const params = new URLSearchParams()
        symbols.forEach((symbol) => params.append('symbols', symbol))
        try {
          const { data } = await axios.get(`${API_BASE_URL}/api/stocks/quotes?${params.toString()}`, {
            signal: controller.signal,
          })
          return { items: data.items || [], errors: data.quoteErrors || [], error: '' }
        } catch (requestError) {
          return {
            items: [],
            errors: [],
            error: requestError.response?.data?.detail || requestError.message || 'Quote batch unavailable.',
          }
        }
      })
      const newsRequests = batches.map(async (symbols) => {
        const params = new URLSearchParams()
        symbols.forEach((symbol) => params.append('symbols', symbol))
        try {
          const { data } = await axios.get(`${API_BASE_URL}/api/market/news?${params.toString()}`, {
            signal: controller.signal,
          })
          return { items: data.watchlist || [], error: '' }
        } catch (requestError) {
          return {
            items: [],
            error: requestError.response?.data?.detail || requestError.message || 'Stock news unavailable.',
          }
        }
      })
      const announcementRequests = watchlist.map(async (symbol) => {
        try {
          const { data } = await axios.get(
            `${API_BASE_URL}/api/stock/${encodeURIComponent(symbol)}/updates`,
            { signal: controller.signal }
          )
          return { symbol, items: data.items || [], error: '' }
        } catch (requestError) {
          return {
            symbol,
            items: [],
            error: requestError.response?.data?.detail || requestError.message || 'Company filings unavailable.',
          }
        }
      })
      const [quoteResults, newsResults, flowResult, announcementResults] = await Promise.all([
        Promise.all(quoteRequests),
        Promise.all(newsRequests),
        axios.get(`${API_BASE_URL}/api/market/institutional-flows`, { signal: controller.signal })
          .then(({ data }) => ({ data, error: '' }))
          .catch((requestError) => ({
            data: null,
            error: requestError.response?.data?.detail || requestError.message || 'Daily institutional flows unavailable.',
          })),
        Promise.all(announcementRequests),
      ])
      if (controller.signal.aborted) return

      const quotes = Object.fromEntries(quoteResults.flatMap((result) =>
        result.items.map((item) => [item.symbol, item])
      ))
      const quoteErrors = Object.fromEntries(quoteResults.flatMap((result) =>
        result.errors.map((item) => [item.symbol, item.detail])
      ))
      const stockNews = newsResults.flatMap((result) => result.items)
      const announcementBySymbol = new Map(announcementResults.map((result) => [result.symbol, result]))
      const lines = watchlist.map((symbol) => {
        const quote = quotes[symbol]
        const change = Number(quote?.changePercent)
        const ratio = Number(quote?.volumeRatio)
        const movement = !quote
          ? `Quote unavailable: ${quoteErrors[symbol] || quoteResults.find((result) => result.error)?.error || 'No current quote returned.'}`
          : `${formatPrice(quote.price)}, ${Number.isFinite(change) ? `${change > 0 ? '+' : ''}${change.toFixed(2)}%` : 'price change unavailable'}, volume ${formatVolume(quote.volume)} shares`
        const volumeContext = quote && Number.isFinite(ratio)
          ? ratio >= 1.5 ? ` (${ratio.toFixed(2)}× 20-day average volume)` : ` (${ratio.toFixed(2)}× average volume)`
          : ''
        const relatedNews = stockNews
          .filter((item) => item.relatedSymbols?.some((match) => match.symbol === symbol))
          .slice(0, 2)
          .map((item) => item.title)
        const filing = announcementBySymbol.get(symbol)
        const filingTitles = filing?.items.slice(0, 2).map((item) => item.title) || []
        const newsError = newsResults.find((result) => result.error)?.error
        const context = [
          relatedNews.length ? `News: ${relatedNews.join('; ')}` : '',
          !relatedNews.length && newsError ? `Stock news unavailable: ${newsError}` : '',
          filingTitles.length ? `NSE filings: ${filingTitles.join('; ')}` : '',
          filing?.error ? `Filing feed unavailable: ${filing.error}` : '',
        ].filter(Boolean)
        const noContext = relatedNews.length || filingTitles.length || filing?.error || newsError
          ? ''
          : ' No matching headline or filing was returned.'
        return `${symbol.replace(/\.NS$/, '')}: ${movement}${volumeContext}.${context.length ? ` ${context.join(' · ')}` : ''}${noContext}`
      })
      const flows = flowResult.data?.flows || []
      const fii = flows.find((flow) => flow.category === 'FII/FPI')
      const dii = flows.find((flow) => flow.category === 'DII')
      const flowSummary = fii && dii
        ? `Latest market-wide FII/FPI net: ₹${Number(fii.netValue).toLocaleString('en-IN')} Cr; DII net: ₹${Number(dii.netValue).toLocaleString('en-IN')} Cr (${flowResult.data.asOf}). These figures are not stock-specific.`
        : `Daily market-wide FII/DII data unavailable: ${flowResult.error || 'no complete flow figures returned.'}`
      const generatedAt = new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
      }).format(new Date())
      setStory({
        generatedAt,
        answer: `${lines.join('\n\n')}\n\n${flowSummary}`,
        brief: 'Free, rules-based summary of available public quotes, news, filings, and market-wide flows. Quotes may be delayed. It does not infer individual buyers, predict returns, or recommend trades.',
      })
    } catch (requestError) {
      if (!axios.isCancel(requestError)) {
        setError(requestError.response?.data?.detail || requestError.message || 'Today Story could not be generated.')
      }
    } finally {
      if (storyRequest.current === controller) storyRequest.current = null
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-700 p-5 text-white shadow-lg sm:p-7">
        <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-blue-100">
          <Sparkles size={16} /> Free watchlist tool
        </p>
        <h1 className="mt-2 text-3xl font-extrabold">Today Story</h1>
        <p className="mt-2 max-w-2xl text-sm text-blue-100">
          Build a watchlist summary from available quotes, company filings, news, and market-wide FII/DII data. No AI key or paid provider is used.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={buildTodayStory}
            disabled={loading || !marketStatus.marketOpen || !watchlist.length}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-bold text-blue-900 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Activity size={16} /> {loading ? 'Building Today Story…' : 'BUILD TODAY STORY'}
          </button>
          <span className="text-xs text-blue-100">{watchlist.length} watchlist stocks · free public data</span>
        </div>
      </section>

      {marketStatus.loading && <MarketLoader compact label="Checking NSE market hours…" />}
      {!marketStatus.loading && !marketStatus.marketOpen && (
        <section className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">
          <Clock3 className="mt-0.5 shrink-0" size={18} />
          <div>
            <p className="font-semibold">Today Story is available only during NSE market hours (9:15 AM–3:30 PM IST).</p>
            <p className="mt-1">{marketStatus.error || 'The market is currently closed. Try again during the next session.'}</p>
          </div>
        </section>
      )}
      {!watchlist.length && (
        <section className="rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm">
          <h2 className="text-lg font-bold text-gray-900">Your watchlist is empty</h2>
          <p className="mt-2 text-sm text-gray-600">Add NSE stocks before building a Today Story.</p>
          <Link to="/watchlist" className="mt-4 inline-flex rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            Open watchlist
          </Link>
        </section>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && <MarketLoader compact label="Building a watchlist story from public data…" />}
      {story && (
        <article className="space-y-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-7">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-blue-700">Watchlist intelligence</p>
            <h2 className="mt-1 text-xl font-bold text-gray-900">Today Story</h2>
            <p className="mt-1 text-sm text-gray-500">Generated {story.generatedAt} IST</p>
          </div>
          <div className="whitespace-pre-wrap break-words rounded-xl bg-gray-50 p-4 text-sm leading-7 text-gray-800 sm:p-5">
            {story.answer}
          </div>
          <p className="text-xs leading-5 text-gray-500">{story.brief}</p>
        </article>
      )}
      <p className="text-xs leading-5 text-gray-500">
        Public quotes may be delayed. FII/DII activity is market-wide, not stock-specific. This tool does not identify individual buyers, predict returns, or provide investment advice.
      </p>
    </div>
  )
}

export default TodayStory
