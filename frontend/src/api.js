export const API_BASE_URL = (
  import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '') || 'http://localhost:8000'
)
