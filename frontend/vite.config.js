import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const apiBaseUrl = loadEnv(mode, process.cwd(), '').VITE_API_URL?.trim()

  if (command === 'build' && process.env.VERCEL) {
    if (!apiBaseUrl) {
      throw new Error('Set VITE_API_URL in Vercel to the public HTTPS URL of the backend API.')
    }

    let apiUrl
    try {
      apiUrl = new URL(apiBaseUrl)
    } catch {
      throw new Error('VITE_API_URL must be a valid absolute HTTPS URL.')
    }

    if (
      apiUrl.protocol !== 'https:' ||
      ['localhost', '127.0.0.1', '::1', '[::1]'].includes(apiUrl.hostname)
    ) {
      throw new Error('VITE_API_URL must use a public HTTPS URL, not localhost.')
    }
  }

  return {
    plugins: [react()],
  }
})
