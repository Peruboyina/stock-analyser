import { useEffect, useState } from 'react'
import axios from 'axios'
import { API_BASE_URL } from './api'

export const useMarketQuotes = (requestedSymbols = [], refreshSignal) => {
  const symbolsKey = [...new Set(
    requestedSymbols.filter((symbol) => typeof symbol === 'string' && symbol.endsWith('.NS'))
  )].slice(0, 30).join(',')
  const [quoteState, setQuoteState] = useState({
    symbolsKey: null,
    quotes: {},
    errors: {},
    error: '',
    loading: false,
    marketOpen: false,
    asOf: null,
  })
  const currentState = quoteState.symbolsKey === symbolsKey
    ? quoteState
    : {
        quotes: {},
        errors: {},
        error: '',
        loading: Boolean(symbolsKey),
        marketOpen: false,
        asOf: null,
      }

  useEffect(() => {
    if (!symbolsKey) return undefined

    const controller = new AbortController()
    const symbols = symbolsKey.split(',')
    let timer
    let requestInFlight = false

    const loadQuotes = async () => {
      if (requestInFlight || controller.signal.aborted) return
      requestInFlight = true
      const params = new URLSearchParams()
      symbols.forEach((symbol) => params.append('symbols', symbol))

      try {
        const { data } = await axios.get(
          `${API_BASE_URL}/api/stocks/quotes?${params.toString()}`,
          { signal: controller.signal }
        )
        if (!Array.isArray(data.items) || !Array.isArray(data.quoteErrors)) {
          throw new Error('The stock quote service returned an unexpected response.')
        }
        setQuoteState({
          symbolsKey,
          quotes: Object.fromEntries(data.items.map((item) => [item.symbol, item])),
          errors: Object.fromEntries(data.quoteErrors.map((item) => [item.symbol, item.detail])),
          error: '',
          loading: false,
          marketOpen: Boolean(data.marketOpen),
          asOf: data.asOf || null,
        })
        const refreshSeconds = Number(data.refreshAfterSeconds)
        const delay = Number.isFinite(refreshSeconds) && refreshSeconds > 0
          ? refreshSeconds * 1000
          : 60000
        timer = window.setTimeout(loadQuotes, delay)
      } catch (error) {
        if (!axios.isCancel(error)) {
          setQuoteState((previous) => ({
            ...(previous.symbolsKey === symbolsKey
              ? previous
              : {
                  symbolsKey,
                  quotes: {},
                  errors: {},
                  marketOpen: false,
                  asOf: null,
                }),
            error: error.response?.data?.detail || error.message || 'Unable to load current stock quotes.',
            loading: false,
          }))
          timer = window.setTimeout(loadQuotes, 60000)
        }
      } finally {
        requestInFlight = false
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && refreshSignal === undefined) {
        window.clearTimeout(timer)
        loadQuotes()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    loadQuotes()
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [symbolsKey, refreshSignal])

  return currentState
}

export const priceChangeClass = (value) => {
  if (value === null || value === undefined || value === '') return 'text-gray-500'
  const change = Number(value)
  if (!Number.isFinite(change) || change === 0) return 'text-gray-500'
  return change > 0 ? 'text-green-600' : 'text-red-600'
}

export const formatVolume = (value) => {
  const volume = Number(value)
  return Number.isFinite(volume)
    ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(volume)
    : '—'
}

export const formatPrice = (value) => {
  if (value === null || value === undefined || value === '') return '—'
  const price = Number(value)
  return Number.isFinite(price)
    ? new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 2,
      }).format(price)
    : '—'
}
