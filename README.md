# stock-analyser

## Deploy the API and frontend

The frontend is deployed to Vercel and the FastAPI backend must be hosted at a
public HTTPS URL so phones and laptops can both reach it.

1. In Render, create a Blueprint from this repository and deploy the service
   defined in `render.yaml`. Copy its public service URL after deployment.
2. In the Vercel project, keep the Root Directory set to `frontend`. Add
   `VITE_API_URL` under **Settings → Environment Variables**, using the Render
   service URL without an `/api` suffix (for example,
   `https://stock-intelligence-api-l8fn.onrender.com`). Use the URL shown in the
   Render dashboard; generated Render hostnames can differ. Set it for Preview and
   Production, then redeploy the frontend.
3. If the Ask Me feature needs to use OpenAI, add `OPENAI_API_KEY` as a secret
   environment variable in Render. Do not commit the key.

Do not set `VITE_API_URL` to `localhost`: on a phone, `localhost` refers to the
phone itself. Vercel builds fail if the API URL is missing, not HTTPS, or points
to localhost. Local Vite development continues to use `http://localhost:8000`
when `VITE_API_URL` is not set.

This frontend is React + Vite. Speed Insights is initialized with
`injectSpeedInsights()` in `frontend/src/main.jsx`; use Vite or Other Frameworks
instructions in Vercel, not the `@vercel/speed-insights/next` Next.js snippet.

To verify the connection, open the Render service URL and
`<render-url>/api/market/indices`; the first should return `status: online` and
the second should return JSON with an `indices` list. Render's free service may
need to wake after inactivity, so its first response can be slower.

website link: https://stock-analyser-frontend-kappa.vercel.app/

