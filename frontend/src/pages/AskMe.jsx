import React, { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { Bot, MessageCircle, Send, Sparkles, UserRound } from 'lucide-react'
import { API_BASE_URL } from '../api'
import MarketLoader from '../MarketLoader'

const QUICK_PROMPTS = [
  'Explain today’s market movement',
  'What does price-to-earnings ratio mean?',
  'How should I read trading volume?',
]

const AskMe = () => {
  const [messages, setMessages] = useState([{
    role: 'assistant',
    answer: 'Ask me about Indian stocks, market moves, company metrics, or investing terms. I’ll use available market data when relevant.',
    intro: true,
  }])
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const activeRequest = useRef(null)
  const messageEnd = useRef(null)

  useEffect(() => () => activeRequest.current?.abort(), [])
  useEffect(() => {
    messageEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, loading])

  const askQuestion = async (event, suggestedQuestion) => {
    event?.preventDefault()
    const text = (suggestedQuestion || question).trim()
    if (!text || loading) return

    const history = messages
      .filter((message) => !message.intro)
      .flatMap((message) => message.role === 'user'
        ? [{ role: 'user', content: message.content }]
        : [{ role: 'assistant', content: message.answer }])
      .slice(-12)
    setMessages((current) => [...current, { role: 'user', content: text }])
    setQuestion('')
    setError('')
    setLoading(true)

    const controller = new AbortController()
    activeRequest.current = controller
    try {
      const { data } = await axios.post(
        `${API_BASE_URL}/api/ask`,
        { question: text, history },
        { signal: controller.signal }
      )
      if (typeof data.answer !== 'string' || typeof data.brief !== 'string') {
        throw new Error('Ask Me returned an unexpected response.')
      }
      setMessages((current) => [...current, {
        role: 'assistant',
        answer: data.answer,
        brief: data.brief,
      }])
    } catch (requestError) {
      if (!axios.isCancel(requestError)) {
        setError(requestError.response?.data?.detail || requestError.message || 'Ask Me could not answer this question.')
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-700 p-5 text-white shadow-lg sm:p-7">
        <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-blue-100">
          <Sparkles size={16} /> Market-aware assistant
        </p>
        <h1 className="mt-2 text-3xl font-extrabold">Ask Me</h1>
        <p className="mt-2 max-w-2xl text-sm text-blue-100">
          Ask questions about market activity, companies, or investing concepts. Answers use available market data and include a short brief.
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="max-h-[min(62vh,680px)] min-h-80 space-y-5 overflow-y-auto p-4 sm:p-6">
          {messages.map((message, index) => (
            <div
              key={`${message.role}-${index}`}
              className={`flex gap-3 ${message.role === 'user' ? 'flex-row-reverse' : ''}`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                message.role === 'user' ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-700'
              }`}>
                {message.role === 'user' ? <UserRound size={18} /> : <Bot size={19} />}
              </span>
              <div className={`max-w-[88%] space-y-3 ${message.role === 'user' ? 'text-right' : ''}`}>
                <div className={`inline-block rounded-2xl px-4 py-3 text-left text-sm leading-6 ${
                  message.role === 'user'
                    ? 'rounded-tr-sm bg-blue-600 text-white'
                    : 'rounded-tl-sm border border-gray-100 bg-gray-50 text-gray-800'
                }`}>
                  <p className="whitespace-pre-wrap">{message.role === 'user' ? message.content : message.answer}</p>
                </div>
                {message.brief && (
                  <aside className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-left">
                    <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-blue-800">
                      <MessageCircle size={14} /> Brief about your query
                    </p>
                    <p className="text-sm leading-6 text-gray-700">{message.brief}</p>
                  </aside>
                )}
              </div>
            </div>
          ))}
          {loading && <MarketLoader compact label="Thinking through your question…" />}
          <div ref={messageEnd} />
        </div>

        {messages.length === 1 && (
          <div className="flex flex-wrap gap-2 border-t border-gray-100 px-4 py-3 sm:px-6">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={(event) => askQuestion(event, prompt)}
                disabled={loading}
                className="rounded-full border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={(event) => askQuestion(event)} className="border-t border-gray-100 p-4 sm:p-5">
          {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <div className="flex items-end gap-3">
            <label htmlFor="ask-me-question" className="sr-only">Your question</label>
            <textarea
              id="ask-me-question"
              rows={2}
              maxLength={2000}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  askQuestion()
                }
              }}
              placeholder="Ask about a stock, index, or investing concept…"
              className="min-h-12 flex-1 resize-y rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              aria-label="Send question"
              className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send size={17} />
              <span className="hidden sm:inline">Ask</span>
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-gray-500">
            Market quotes may be delayed. Responses are informational, not personalized investment advice.
          </p>
        </form>
      </section>
    </div>
  )
}

export default AskMe
