import React, { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { ArrowLeftRight, Award, Search } from 'lucide-react'
import MarketLoader from '../MarketLoader'
import { formatPrice, formatVolume, useMarketQuotes } from '../marketQuotes'
import { API_BASE_URL } from '../api'

const formatMetric = (value, maximumFractionDigits = 2) => {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  return Number.isFinite(number)
    ? number.toLocaleString('en-IN', { maximumFractionDigits })
    : '—'
}

const formatChange = (value) => {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${number > 0 ? '+' : ''}${formatMetric(number)}%`
}

const formatPercentMetric = (value) => (
  value === null || value === undefined || value === ''
    ? '—'
    : `${formatMetric(value)}%`
)

const formatMarketCap = (value) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0
    ? `₹${formatMetric(number / 10000000)} Cr`
    : '—'
}

export default function Scanner() {
  const [stocks, setStocks] = useState([])
  const [sectorDirectory, setSectorDirectory] = useState({})
  const [directoryLoading, setDirectoryLoading] = useState(true)
  const [sectorsLoading, setSectorsLoading] = useState(true)
  const [directoryError, setDirectoryError] = useState('')
  const [sectorsError, setSectorsError] = useState('')
  const [search, setSearch] = useState('')
  const [selectedSymbol, setSelectedSymbol] = useState('')
  const [comparedSymbol, setComparedSymbol] = useState('')
  const [comparisonDetails, setComparisonDetails] = useState([])
  const [comparisonErrors, setComparisonErrors] = useState([])
  const [comparisonLoading, setComparisonLoading] = useState(false)
  const comparisonController = useRef(null)

  useEffect(() => {
    const controller = new AbortController()

    axios.get(`${API_BASE_URL}/api/stocks/all`, { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error('The stock directory returned an invalid response.')
        setStocks(data)
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setDirectoryError(error.response?.data?.detail || error.message || 'Unable to load the stock directory.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setDirectoryLoading(false)
      })

    axios.get(`${API_BASE_URL}/api/market/sectors`, { signal: controller.signal })
      .then(({ data }) => {
        if (!data?.sectors || typeof data.sectors !== 'object' || Array.isArray(data.sectors)) {
          throw new Error('The sector directory returned an invalid response.')
        }
        setSectorDirectory(data.sectors)
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setSectorsError(error.response?.data?.detail || error.message || 'Unable to load peer groups.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setSectorsLoading(false)
      })

    return () => controller.abort()
  }, [])

  useEffect(() => () => comparisonController.current?.abort(), [])

  const stocksBySymbol = useMemo(
    () => new Map(stocks.map((stock) => [stock.symbol, stock])),
    [stocks],
  )

  const sectorBySymbol = useMemo(() => {
    const sectors = new Map()
    Object.entries(sectorDirectory).forEach(([sectorName, constituents]) => {
      if (Array.isArray(constituents)) {
        constituents.forEach((stock) => sectors.set(stock.symbol, sectorName))
      }
    })
    return sectors
  }, [sectorDirectory])

  const filteredStocks = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return []
    return stocks.filter((stock) =>
      `${stock.name || ''} ${stock.symbol || ''}`.toLowerCase().includes(query)
    )
  }, [search, stocks])

  const exactMatch = useMemo(() => {
    const query = search.trim()
    if (!query) return null
    const normalizedSymbol = query.toUpperCase().replace(/\.NS$/, '')
    return stocks.find((stock) =>
      stock.symbol?.toUpperCase().replace(/\.NS$/, '') === normalizedSymbol
      || stock.name?.trim().toLowerCase() === query.toLowerCase()
    ) || null
  }, [search, stocks])

  const candidateStock = selectedSymbol
    ? stocksBySymbol.get(selectedSymbol)
    : exactMatch
  const comparedStock = stocksBySymbol.get(comparedSymbol)
  const comparisonSector = comparedStock ? sectorBySymbol.get(comparedStock.symbol) : null

  const comparisonStocks = useMemo(() => {
    if (!comparedStock) return []
    const selectedSector = sectorBySymbol.get(comparedStock.symbol)
    const members = selectedSector ? sectorDirectory[selectedSector] || [] : []
    const peers = (members.length ? members : [comparedStock]).map((candidate) => ({
      ...stocksBySymbol.get(candidate.symbol),
      ...candidate,
    }))
    const selected = peers.find((peer) => peer.symbol === comparedStock.symbol) || comparedStock
    return [selected, ...peers.filter((peer) => peer.symbol !== comparedStock.symbol)]
  }, [comparedStock, sectorDirectory, sectorBySymbol, stocksBySymbol])

  const quoteState = useMarketQuotes(comparisonStocks.map((stock) => stock.symbol))
  const quoteIssues = comparisonStocks
    .filter((stock) => quoteState.errors[stock.symbol])
    .map((stock) => ({ symbol: stock.symbol, message: quoteState.errors[stock.symbol] }))

  const clearComparison = () => {
    comparisonController.current?.abort()
    comparisonController.current = null
    setComparedSymbol('')
    setComparisonDetails([])
    setComparisonErrors([])
    setComparisonLoading(false)
  }

  const handleSearchChange = (value) => {
    setSearch(value)
    setSelectedSymbol('')
    clearComparison()
  }

  const chooseStock = (stock) => {
    clearComparison()
    setSearch(stock.name || stock.symbol)
    setSelectedSymbol(stock.symbol)
  }

  const compareStock = async () => {
    if (!candidateStock) return

    comparisonController.current?.abort()
    const controller = new AbortController()
    comparisonController.current = controller
    setSelectedSymbol(candidateStock.symbol)
    setComparedSymbol(candidateStock.symbol)
    setComparisonDetails([])
    setComparisonErrors([])
    setComparisonLoading(true)

    const selectedSector = sectorBySymbol.get(candidateStock.symbol)
    const members = selectedSector ? sectorDirectory[selectedSector] || [] : []
    const peers = (members.length ? members : [candidateStock]).map((candidate) => ({
      ...stocksBySymbol.get(candidate.symbol),
      ...candidate,
    }))
    if (!peers.some((peer) => peer.symbol === candidateStock.symbol)) {
      peers.unshift(candidateStock)
    }
    const orderedPeers = [
      peers.find((peer) => peer.symbol === candidateStock.symbol),
      ...peers.filter((peer) => peer.symbol !== candidateStock.symbol),
    ]

    const results = await Promise.allSettled(orderedPeers.map(async (peer) => {
      const { data } = await axios.get(
        `${API_BASE_URL}/api/stock/${encodeURIComponent(peer.symbol)}`,
        { signal: controller.signal },
      )
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error(`Invalid details response for ${peer.symbol}.`)
      }
      return { stock: peer, details: data }
    }))

    if (controller.signal.aborted) return

    const details = []
    const errors = []
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        details.push(result.value)
      } else {
        errors.push({
          symbol: orderedPeers[index].symbol,
          message: result.reason?.response?.data?.detail
            || result.reason?.message
            || 'Unable to load this stock.',
        })
      }
    })
    setComparisonDetails(details)
    setComparisonErrors(errors)
    setComparisonLoading(false)
  }

  const comparisonMetrics = [
    {
      label: 'Live price',
      value: (entry) => formatPrice(
        quoteState.quotes[entry.stock.symbol]?.currentPrice ?? entry.details.currentPrice,
      ),
    },
    {
      label: 'Today change',
      value: (entry) => formatChange(
        quoteState.quotes[entry.stock.symbol]?.changePercent ?? entry.details.priceChangePct,
      ),
    },
    {
      label: 'Traded volume',
      value: (entry) => {
        const volume = quoteState.quotes[entry.stock.symbol]?.volume
        return volume === null || volume === undefined ? '—' : formatVolume(volume)
      },
    },
    { label: 'Market cap', value: (entry) => formatMarketCap(entry.details.marketCap) },
    { label: 'P/E', value: (entry) => formatMetric(entry.details.peRatio) },
    { label: 'P/B', value: (entry) => formatMetric(entry.details.pbRatio) },
    { label: 'Dividend yield', value: (entry) => formatPercentMetric(entry.details.dividendYield) },
    { label: 'ROE', value: (entry) => formatPercentMetric(entry.details.roe) },
    { label: 'Debt / equity', value: (entry) => formatMetric(entry.details.debtToEquity) },
    { label: 'SMA 20', value: (entry) => formatPrice(entry.details.technicals?.sma20) },
    { label: 'SMA 50', value: (entry) => formatPrice(entry.details.technicals?.sma50) },
    { label: 'SMA 200', value: (entry) => formatPrice(entry.details.technicals?.sma200) },
    { label: 'RSI', value: (entry) => formatMetric(entry.details.technicals?.rsi14) },
    { label: 'Volume ratio', value: (entry) => formatMetric(entry.details.technicals?.volumeRatio) },
    { label: 'Overall score', value: (entry) => formatMetric(entry.details.scores?.overall) },
    { label: 'Fundamental score', value: (entry) => formatMetric(entry.details.scores?.financial) },
    { label: 'Technical score', value: (entry) => formatMetric(entry.details.scores?.technical) },
    { label: 'Market trend score', value: (entry) => formatMetric(entry.details.scores?.momentum) },
    { label: 'Valuation score', value: (entry) => formatMetric(entry.details.scores?.valuation) },
    { label: 'Latest quarterly revenue', value: (entry) => entry.details.financialResults?.[0]?.revenue || '—' },
    { label: 'Latest quarterly profit', value: (entry) => entry.details.financialResults?.[0]?.netProfit || '—' },
    { label: 'Latest operating margin', value: (entry) => entry.details.financialResults?.[0]?.margin || '—' },
    { label: 'Recommendation', value: (entry) => entry.details.recommendation?.signal || '—' },
  ]

  const scoredStocks = comparisonDetails
    .map((entry) => ({ ...entry, score: Number(entry.details.scores?.overall) }))
    .filter((entry) => Number.isFinite(entry.score))
  const topScoringStock = scoredStocks.length
    ? scoredStocks.reduce((best, entry) => entry.score > best.score ? entry : best)
    : null

  return (
    <div className="space-y-6">
      <section className="overflow-visible rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-6 flex items-start gap-3">
          <div className="rounded-xl bg-blue-50 p-3 text-blue-700"><Search size={22} /></div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">Equity analysis workspace</p>
            <h1 className="mt-1 text-2xl font-bold text-gray-900">Stock screener</h1>
            <p className="mt-1 text-sm text-gray-500">
              Search for a listed company, then compare its available market, fundamental, and technical metrics against mapped peers.
            </p>
          </div>
        </div>

        <div className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="relative">
            <label htmlFor="stock-screener-search" className="mb-2 block text-sm font-semibold text-gray-700">
              Search stock
            </label>
            <span className="relative block">
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                id="stock-screener-search"
                type="search"
                autoComplete="off"
                value={search}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Company name or NSE symbol (for example, INFY)"
                className="w-full rounded-xl border border-gray-300 bg-white py-3 pl-10 pr-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </span>
            {search.trim() && !selectedSymbol && (
              <div className="absolute left-0 right-0 top-full z-20 mt-2 max-h-72 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-xl">
                {directoryLoading ? (
                  <MarketLoader compact label="Searching NSE listings..." />
                ) : filteredStocks.length ? (
                  <>
                    {filteredStocks.slice(0, 8).map((stock) => (
                      <button
                        key={stock.symbol}
                        type="button"
                        onClick={() => chooseStock(stock)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-blue-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-gray-900">{stock.name || stock.symbol}</span>
                          <span className="mt-0.5 block text-xs text-gray-500">{stock.symbol}</span>
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-blue-700">Select</span>
                      </button>
                    ))}
                    {filteredStocks.length > 8 && (
                      <p className="px-3 py-2 text-xs text-gray-500">
                        Showing 8 of {filteredStocks.length} matches. Refine your search.
                      </p>
                    )}
                  </>
                ) : !directoryLoading ? (
                  <p className="px-3 py-4 text-sm text-gray-500">No listed stocks match this search.</p>
                ) : null}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={compareStock}
            disabled={!candidateStock || directoryLoading || sectorsLoading || comparisonLoading}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
          >
            <ArrowLeftRight size={17} />
            {directoryLoading || sectorsLoading
              ? 'Loading listings...'
              : comparisonLoading
                ? 'Comparing...'
                : 'Compare stock'}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {selectedSymbol && candidateStock ? (
            <p className="text-xs font-medium text-blue-700">
              Selected: {candidateStock.name} · {candidateStock.symbol}
            </p>
          ) : exactMatch ? (
            <p className="text-xs font-medium text-blue-700">
              Exact match: {exactMatch.name} · {exactMatch.symbol}
            </p>
          ) : (
            <p className="text-xs text-gray-500">
              Choose a result, or enter an exact company name or symbol to compare.
            </p>
          )}
          {directoryError && <p role="alert" className="text-sm text-red-700">{directoryError}</p>}
          {sectorsError && <p role="alert" className="text-sm text-amber-700">Peer groups unavailable: {sectorsError}</p>}
        </div>
      </section>

      {comparedSymbol && comparedStock && (
        <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">Stock comparison</p>
              <h2 className="mt-1 text-xl font-bold text-gray-900">
                {comparedStock.name || comparedStock.symbol} and peer analysis
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                {comparisonSector
                  ? `Compared with ${comparisonStocks.length - 1} mapped ${comparisonSector} ${comparisonStocks.length === 2 ? 'peer' : 'peers'}.`
                  : 'No mapped sector peer group is available; showing this stock’s metrics only.'}
              </p>
            </div>
          </div>

          {comparisonLoading && <MarketLoader compact label="Loading stock and peer metrics..." />}
          {quoteState.error && <p role="alert" className="mb-3 text-sm text-amber-700">{quoteState.error}</p>}
          {quoteIssues.length > 0 && (
            <div role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              {quoteIssues.map((issue) => (
                <p key={issue.symbol}>{issue.symbol}: live quote unavailable — {issue.message}</p>
              ))}
            </div>
          )}
          {comparisonErrors.length > 0 && (
            <div role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              <p>Some peer details could not be loaded. Other available stocks are still shown.</p>
              <ul className="mt-1 list-inside list-disc">
                {comparisonErrors.map((error) => (
                  <li key={error.symbol}>{error.symbol}: {error.message}</li>
                ))}
              </ul>
            </div>
          )}

          {!comparisonLoading && comparisonDetails.length > 0 && (
            <>
              <div className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
                <span className="rounded-lg bg-white p-2 text-emerald-700"><Award size={20} /></span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                    {topScoringStock ? 'Top score in this comparison' : 'Score unavailable'}
                  </p>
                  <p className="mt-1 font-bold text-gray-900">
                    {topScoringStock
                      ? `${topScoringStock.stock.name || topScoringStock.stock.symbol} · ${formatMetric(topScoringStock.score)}/100`
                      : 'There is not enough score data to rank these stocks.'}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-emerald-900">
                    Ranking uses the app’s overall score, which combines fundamental, technical, and trend signals. It is a comparison aid, not investment advice.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-gray-100">
                <table className="min-w-[900px] w-full border-collapse text-left text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="sticky left-0 z-10 min-w-44 bg-gray-50 px-4 py-3 font-semibold text-gray-700">Metric</th>
                      {comparisonDetails.map((entry) => (
                        <th key={entry.stock.symbol} className="min-w-40 px-4 py-3 font-semibold text-gray-900">
                          <span className="block">{entry.stock.name || entry.stock.symbol}</span>
                          <span className="mt-1 block text-xs font-normal text-gray-500">{entry.stock.symbol}</span>
                          {entry.stock.symbol === topScoringStock?.stock.symbol && (
                            <span className="mt-2 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                              Top score
                            </span>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonMetrics.map((metric) => (
                      <tr key={metric.label} className="border-t border-gray-100">
                        <th className="sticky left-0 bg-white px-4 py-3 font-medium text-gray-600">{metric.label}</th>
                        {comparisonDetails.map((entry) => (
                          <td
                            key={entry.stock.symbol}
                            className={`px-4 py-3 ${entry.stock.symbol === topScoringStock?.stock.symbol ? 'font-semibold text-emerald-800' : 'text-gray-800'}`}
                          >
                            {metric.value(entry)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-gray-500">
                Quotes refresh automatically. Fundamental and technical metrics use the latest available stock-detail data; peer coverage is limited to the app’s mapped constituents.
              </p>
            </>
          )}
          {!comparisonLoading && comparisonDetails.length === 0 && comparisonErrors.length > 0 && (
            <p className="text-sm text-gray-500">No peer details could be loaded. Try again later.</p>
          )}
        </section>
      )}
    </div>
  )
}
