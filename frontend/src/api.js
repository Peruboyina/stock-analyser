import axios from 'axios'

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '') || 'http://localhost:8000'
)

axios.interceptors.response.use(undefined, async (error) => {
  const config = error.config
  const retryCount = config?.__apiRetryCount || 0
  const status = error.response?.status
  const transientFailure = !error.response || [502, 503, 504].includes(status)

  if (
    !config ||
    config.method?.toLowerCase() !== 'get' ||
    axios.isCancel(error) ||
    !transientFailure ||
    retryCount >= 1
  ) {
    return Promise.reject(error)
  }

  config.__apiRetryCount = retryCount + 1
  await new Promise((resolve) => window.setTimeout(resolve, 1200))
  return axios.request(config)
})
