import React, { useCallback, useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  Info,
  RefreshCw,
  Search,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { API_BASE_URL } from '../api'

const REFRESH_INTERVAL_MS = 5 * 60 * 1000

const formatCrores = (value) => {
  if (value === null || value === undefined || value === '') return '—'
  const amount = Number(value)
  return Number.isFinite(amount)
    ? `₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`
    : '—'
}

const formatRupees = (value) => {
  if (value === null || value === undefined || value === '') return '—'
  const amount = Number(value)
  return Number.isFinite(amount)
    ? `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
    : '—'
}

const formatQuarter = (value) => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date)
}

const formatReportDate = (value) => {
  if (!value) return 'Report date unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(date)
}

const formatNumber = (value, maximumFractionDigits = 2) => {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  return Number.isFinite(number)
    ? number.toLocaleString('en-IN', { maximumFractionDigits })
    : '—'
}

const matchesQuery = (query, ...values) => {
  const normalized = query.trim().toLowerCase()
  return !normalized || values.some((value) => String(value || '').toLowerCase().includes(normalized))
}

const FlowSnapshot = ({ flows, loading, error }) => {
  const flowsByCategory = Object.fromEntries((flows?.flows || []).map((flow) => [flow.category, flow]))
  const flowRows = [
    { label: 'FII / FPI', data: flowsByCategory['FII/FPI'] },
    { label: 'DII', data: flowsByCategory.DII },
  ].filter((row) => row.data)
  const chartMaximum = Math.max(
    1,
    ...flowRows.flatMap(({ data }) => [Number(data.buyValue), Number(data.sellValue)].filter(Number.isFinite))
  )

  return (
    <section className="space-y-4" aria-labelledby="daily-flows-heading">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-500">Cash market activity</p>
          <h2 id="daily-flows-heading" className="mt-1 text-xl font-bold text-gray-900">Daily institutional flows</h2>
        </div>
        <p className="text-sm text-gray-500">
          {flows?.source || 'Public cash-market report'} · {formatReportDate(flows?.asOf)}
        </p>
      </div>

      {!flows ? (
        error ? (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            Daily institutional flows are unavailable. {error}
          </p>
        ) : loading ? (
          <LoadingPanel label="Loading daily institutional flows…" />
        ) : null
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {flowRows.map(({ label, data }) => {
              const net = Number(data.netValue)
              const isPositive = Number.isFinite(net) && net >= 0
              return (
                <article key={label} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-gray-500">{label}</p>
                      <p className={`mt-2 text-2xl font-bold ${isPositive ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {Number.isFinite(net) ? `${net < 0 ? '−' : '+'}${formatCrores(net)}` : '—'}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">Net {isPositive ? 'buying' : 'selling'}</p>
                    </div>
                    <span className={`rounded-xl p-2.5 ${isPositive ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                      {isPositive ? <ArrowUpRight size={20} /> : <ArrowDownRight size={20} />}
                    </span>
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-3 border-t border-gray-100 pt-4">
                    <div>
                      <p className="text-xs text-gray-500">Gross buy</p>
                      <p className="mt-1 font-semibold text-gray-900">{formatCrores(data.buyValue)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Gross sell</p>
                      <p className="mt-1 font-semibold text-gray-900">{formatCrores(data.sellValue)}</p>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>

          {flowRows.length === 0 && (
            <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              The latest flow response did not include FII/FPI or DII figures.
            </p>
          )}

          {flowRows.length > 0 && (
            <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <h3 className="font-bold text-gray-900">Buy vs sell · reported session</h3>
                  <p className="mt-1 text-xs text-gray-500">Bar lengths compare gross activity for this report date only.</p>
                </div>
                <div className="flex gap-4 text-xs font-medium text-gray-500">
                  <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-500" />Buy</span>
                  <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-rose-500" />Sell</span>
                </div>
              </div>
              <div className="mt-5 space-y-5" role="img" aria-label={`Daily gross buy and sell values for ${formatReportDate(flows?.asOf)}`}>
                {flowRows.map(({ label, data }) => (
                  <div key={label} className="grid gap-2 sm:grid-cols-[90px_1fr] sm:items-center">
                    <p className="text-sm font-semibold text-gray-700">{label}</p>
                    <div className="space-y-2">
                      {[
                        { title: 'Buy', amount: Number(data.buyValue), color: 'bg-emerald-500' },
                        { title: 'Sell', amount: Number(data.sellValue), color: 'bg-rose-500' },
                      ].map(({ title, amount, color }) => (
                        <div key={title} className="flex items-center gap-3">
                          <span className="w-8 text-xs text-gray-500">{title}</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                            <div
                              className={`h-full rounded-full ${color}`}
                              style={{ width: `${Number.isFinite(amount) ? Math.max(0, amount / chartMaximum * 100) : 0}%` }}
                            />
                          </div>
                          <span className="w-28 text-right text-xs font-semibold text-gray-700">{formatCrores(amount)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-5 rounded-xl bg-blue-50 p-3 text-xs leading-5 text-blue-900">
                A multi-day flow history is not included in the currently available free public feed, so this view does not infer or fabricate a trend.
              </p>
            </div>
          )}
          {flows.sourceUrl && (
            <a href={flows.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700">
              View flow source <ExternalLink size={13} />
            </a>
          )}
        </>
      )}
    </section>
  )
}

const LoadingPanel = ({ label }) => (
  <div className="rounded-2xl border border-gray-100 bg-white p-6 text-sm text-gray-500" role="status">
    {label}
  </div>
)

const InstitutionalFlows = () => {
  const [flows, setFlows] = useState(null)
  const [holdings, setHoldings] = useState(null)
  const [flowsError, setFlowsError] = useState('')
  const [holdingsError, setHoldingsError] = useState('')
  const [flowsLoading, setFlowsLoading] = useState(true)
  const [holdingsLoading, setHoldingsLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)
  const [ownershipType, setOwnershipType] = useState('fiiBuying')
  const [ownershipSearch, setOwnershipSearch] = useState('')
  const [dealType, setDealType] = useState('nse')
  const [dealSearch, setDealSearch] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    axios.get(`${API_BASE_URL}/api/market/institutional-flows`, { signal: controller.signal })
      .then(({ data }) => {
        if (!data || typeof data !== 'object') throw new Error('Unexpected response from daily institutional flows.')
        setFlows(data)
        setFlowsError('')
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setFlowsError(error.response?.data?.detail || error.message || 'Unable to load daily institutional flows.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setFlowsLoading(false)
      })

    axios.get(`${API_BASE_URL}/api/market/institutional-holdings`, { signal: controller.signal })
      .then(({ data }) => {
        if (!data || !Array.isArray(data.fiiBuying) || !Array.isArray(data.diiBuying)) {
          throw new Error('Unexpected response from institutional holdings.')
        }
        setHoldings(data)
        setHoldingsError('')
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setHoldingsError(error.response?.data?.detail || error.message || 'Unable to load institutional holdings and deal disclosures.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHoldingsLoading(false)
      })

    return () => controller.abort()
  }, [refreshKey])

  const refresh = useCallback(() => {
    setFlowsLoading(true)
    setHoldingsLoading(true)
    setRefreshKey((key) => key + 1)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(refresh, REFRESH_INTERVAL_MS)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [refresh])

  const ownershipRows = useMemo(
    () => (holdings?.[ownershipType] || []).filter((item) =>
      matchesQuery(ownershipSearch, item.company, item.symbol)
    ),
    [holdings, ownershipSearch, ownershipType]
  )

  const dealRows = useMemo(() => {
    const sourceItems = dealType === 'nse'
      ? holdings?.nseDeals?.items || []
      : holdings?.dailyDeals?.items || []
    return sourceItems.filter((item) => matchesQuery(
      dealSearch,
      item.company,
      item.symbol,
      item.clientName,
      item.side,
      item.dealType,
      item.scripCode
    ))
  }, [dealSearch, dealType, holdings])

  return (
    <main className="mx-auto max-w-7xl space-y-8">
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-7">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-500">Institutional activity</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900 sm:text-3xl">FII / DII tracker</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-500">
            Daily cash-market flows, quarterly shareholding changes, and publicly disclosed bulk or block deals.
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={flowsLoading || holdingsLoading}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw size={15} className={flowsLoading || holdingsLoading ? 'animate-spin' : ''} />
          Refresh data
        </button>
      </header>

      {(flowsError || holdingsError) && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p className="font-semibold">Some institutional data could not be refreshed.</p>
          {flowsError && <p className="mt-1">Daily flows: {flowsError}</p>}
          {holdingsError && <p className="mt-1">Holdings and deals: {holdingsError}</p>}
        </div>
      )}

      <FlowSnapshot flows={flows} loading={flowsLoading} error={flowsError} />

      <section className="space-y-4" aria-labelledby="ownership-heading">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-500">Quarterly ownership</p>
            <h2 id="ownership-heading" className="mt-1 text-xl font-bold text-gray-900">Shareholding changes</h2>
          </div>
          {holdings?.asOf && <p className="text-sm text-gray-500">Latest quarter: {formatQuarter(holdings.asOf)}</p>}
        </div>

        {holdingsLoading && !holdings ? (
          <LoadingPanel label="Loading quarterly shareholding data…" />
        ) : holdings ? (
          <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="flex flex-col gap-4 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="flex gap-2" role="group" aria-label="Select ownership type">
                {[
                  { key: 'fiiBuying', label: 'FII / FPI' },
                  { key: 'diiBuying', label: 'DII' },
                ].map(({ key, label }) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={ownershipType === key}
                    onClick={() => setOwnershipType(key)}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
                      ownershipType === key ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="relative block w-full sm:max-w-xs">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  value={ownershipSearch}
                  onChange={(event) => setOwnershipSearch(event.target.value)}
                  placeholder="Search company or symbol"
                  className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm text-gray-900 outline-none focus:border-blue-500"
                />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Company</th>
                    <th className="px-4 py-3 font-semibold">Previous quarter</th>
                    <th className="px-4 py-3 font-semibold">Latest quarter</th>
                    <th className="px-4 py-3 text-right font-semibold">Previous holding</th>
                    <th className="px-4 py-3 text-right font-semibold">Latest holding</th>
                    <th className="px-5 py-3 text-right font-semibold">Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {ownershipRows.map((item) => {
                    const change = Number(item.changePercentagePoints)
                    const previousHolding = Number(item.holdingPercent) - change
                    return (
                      <tr key={item.symbol} className="text-gray-700 hover:bg-gray-50">
                        <td className="px-5 py-3">
                          <Link to={`/research/${item.symbol}`} className="font-semibold text-gray-900 hover:text-blue-600">{item.company}</Link>
                          <span className="mt-0.5 block text-xs text-gray-500">{item.symbol}</span>
                        </td>
                        <td className="px-4 py-3 text-gray-500">{formatQuarter(item.previousQuarter)}</td>
                        <td className="px-4 py-3 text-gray-500">{formatQuarter(item.latestQuarter)}</td>
                        <td className="px-4 py-3 text-right">{formatNumber(previousHolding)}%</td>
                        <td className="px-4 py-3 text-right font-semibold text-gray-900">{formatNumber(item.holdingPercent)}%</td>
                        <td className={`px-5 py-3 text-right font-semibold ${
                          change >= 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}>
                          {Number.isFinite(change) ? `${change > 0 ? '+' : ''}${change.toFixed(2)} pp` : '—'}
                        </td>
                      </tr>
                    )
                  })}
                  {ownershipRows.length === 0 && (
                    <tr><td colSpan="6" className="px-5 py-8 text-center text-sm text-gray-500">No ownership data matches this search.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="flex items-start gap-2 border-t border-gray-100 px-5 py-4 text-xs leading-5 text-gray-500">
              <Info size={15} className="mt-0.5 shrink-0 text-blue-500" />
              {holdings.source || 'Quarterly public shareholding data'}; changes are percentage points for tracked stocks, not daily traded share quantities.
              {holdings.unavailable?.length > 0 && ` Data is unavailable for ${holdings.unavailable.length} tracked companies.`}
            </p>
          </div>
        ) : (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
            Quarterly shareholding data is unavailable. {holdingsError}
          </p>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="deals-heading">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-500">Exchange disclosures</p>
            <h2 id="deals-heading" className="mt-1 text-xl font-bold text-gray-900">Bulk and block deals</h2>
          </div>
          <div className="flex gap-2" role="group" aria-label="Select deal source">
            {[
              { key: 'nse', label: 'NSE disclosures' },
              { key: 'bse', label: 'BSE daily feed' },
            ].map(({ key, label }) => (
              <button
                type="button"
                key={key}
                aria-pressed={dealType === key}
                onClick={() => setDealType(key)}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
                  dealType === key ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 shadow-sm hover:bg-gray-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {holdingsLoading && !holdings ? (
          <LoadingPanel label="Loading exchange deal disclosures…" />
        ) : holdings ? (
          <div className="space-y-4">
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:p-5">
              <p className="text-sm text-gray-500">
                {dealType === 'nse'
                  ? `${holdings.nseDeals?.message || 'NSE disclosed deal data.'} Report date: ${formatReportDate(holdings.nseDeals?.asOf)}.`
                  : holdings.dailyDeals?.message || 'BSE bulk and block deal feed.'}
              </p>
              <label className="relative block w-full sm:max-w-xs">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  value={dealSearch}
                  onChange={(event) => setDealSearch(event.target.value)}
                  placeholder="Search disclosed deals"
                  className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm text-gray-900 outline-none focus:border-blue-500"
                />
              </label>
            </div>

            {dealType === 'nse' && holdings.nseDeals?.sourceUrl && (
              <a href={holdings.nseDeals.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700">
                Open NSE deal report <ExternalLink size={13} />
              </a>
            )}
            {dealType === 'bse' && holdings.dailyDeals?.sourceUrl && (
              <a href={holdings.dailyDeals.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700">
                Open BSE deal feed <ExternalLink size={13} />
              </a>
            )}

            {dealType === 'nse' && holdings.nseDeals?.available === false ? (
              <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                {holdings.nseDeals.message || 'NSE deal disclosures are currently unavailable.'}
              </p>
            ) : dealRows.length === 0 ? (
              <p className="rounded-xl border border-gray-100 bg-white p-6 text-sm text-gray-500">
                {dealType === 'nse' ? 'No NSE deals match this search in the latest report.' : 'No BSE deals match this search.'}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {dealRows.map((deal, index) => {
                  const isNse = dealType === 'nse'
                  const symbol = deal.symbol
                  const title = deal.company || symbol || 'Disclosed company'
                  return (
                    <article key={`${deal.dealType}-${symbol || deal.scripCode}-${deal.clientName || index}-${index}`} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {symbol ? (
                            <Link to={`/research/${symbol}`} className="block truncate font-bold text-gray-900 hover:text-blue-600">{title}</Link>
                          ) : (
                            <h3 className="truncate font-bold text-gray-900">{title}</h3>
                          )}
                          <p className="mt-1 text-xs text-gray-500">
                            {symbol ? symbol.replace(/\.NS$/, '') : `BSE scrip ${deal.scripCode || '—'}`} · {deal.dealType || 'Deal'}
                          </p>
                        </div>
                        {isNse && deal.side && (
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                            deal.side === 'BUY' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                          }`}>{deal.side}</span>
                        )}
                      </div>
                      <div className="mt-4 space-y-1.5 text-xs text-gray-500">
                        {isNse && deal.clientName && <p className="truncate" title={deal.clientName}>Client: {deal.clientName}</p>}
                        <p>Quantity: {formatNumber(deal.quantity, 0)} shares</p>
                        <p>Reported price: {formatRupees(deal.price)}</p>
                        <p>Calculated value: {formatRupees(isNse ? deal.tradeValue : deal.calculatedTradeValue)}</p>
                        <p>
                          {isNse ? `Trade date: ${formatReportDate(deal.tradeDate)}` : `Published: ${deal.publishedAt || 'Date unavailable'}`}
                          {isNse && (deal.tradeTime ? ` · ${deal.tradeTime} IST` : ' · Time not provided')}
                        </p>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-4 text-xs leading-5 text-amber-900">
              <Info size={15} className="mt-0.5 shrink-0" />
              Exchange deal disclosures do not identify every participant as FII or DII and are not a complete institutional trade ledger. BSE items may not identify the buyer or seller.
            </p>
          </div>
        ) : (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
            Deal disclosures are unavailable. {holdingsError}
          </p>
        )}
      </section>

      <footer className="flex flex-col gap-2 border-t border-gray-200 pt-4 text-xs leading-5 text-gray-500 sm:flex-row sm:items-center sm:justify-between">
        <span>Public-source data may be delayed or revised. This tracker is informational, not investment advice.</span>
        {holdings?.sourceUrl && (
          <a href={holdings.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700">
            Shareholding data source <ExternalLink size={13} />
          </a>
        )}
      </footer>
    </main>
  )
}

export default InstitutionalFlows
