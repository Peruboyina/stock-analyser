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
3. No AI-provider key is required. The market tools use public data sources.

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

## Daily institutional report and Google Sheets

The `/report` page builds an on-demand brief from the current browser watchlist.
It includes the latest available NSE FII/DII cash totals, covered quarterly
ownership changes, watchlist quotes and volume, fundamentals, technicals,
announcements, deals, and news. Select a stock and choose **Print / save PDF**;
in the browser print dialog, select **Save as PDF**. The report has a `pradeep`
watermark and a non-SEBI-registration/data-quality disclaimer.

**Today Story** is a free, rules-based public-data summary and is available only
while the NSE market is open. It does not make an AI-provider call. The paid,
general-purpose AI chat has been removed.

To schedule pre-market and post-market reports into the supplied Google Sheet:

1. Open the spreadsheet and create a tab named `Watchlist`. Put the exact
   header `NSE Symbol` in cell A1 and NSE symbols (for example, `RELIANCE.NS`)
   in A2 downward. The Apps Script job uses this sheet tab, not the website's
   browser-local watchlist; keep the two lists aligned yourself. Up to 30
   symbols are supported per scheduled run.
2. In the spreadsheet, open **Extensions → Apps Script** and paste the contents
   of `backend/scripts/GoogleSheetsDailyReport.gs`.
3. Save, reload the spreadsheet, and choose **Stock Intelligence → Set up daily
   report triggers**. Enter the public HTTPS URL of the deployed FastAPI service
   (the Render URL, with no `/api` suffix) and approve Google's authorization
   prompt.
4. Use the spreadsheet menu's manual run actions to test both jobs. Run status
   and any per-stock quote failures are recorded in `Report Run Log`.

The free Apps Script triggers run near 8:30 AM IST and 4:00 PM IST on calendar
days, then skip weekends and NSE trading holidays using the API calendar.
Google may start a trigger within about 15 minutes of its selected time. The
script creates or updates `Pre-Market Report`, `Pre-Market Stocks`, `Sector
Ownership Proxy`, `FII-DII History`, `Post-Market Daily Data`, and `Report Run
Log` tabs. Five- and twenty-session cash-flow totals build from the dates
captured after setup; historical values are not backfilled. The Render free
service can sleep, so the first report call may be delayed or fail; check
`Report Run Log` for the actual status and timestamps.

Reports use public, potentially delayed sources. Daily FII/DII figures are
market-wide, quarterly holdings cover only a limited set, and sector figures
are an ownership-change proxy—not sector rupee flows. The public feeds do not
identify every stock-level FII/DII order or total buy/sell share quantities.
Derivative positioning, complete promoter trade attribution, and exact retail
activity are not included. No paid data provider is required for these
features; free feeds can be unavailable, revised, or incomplete.

