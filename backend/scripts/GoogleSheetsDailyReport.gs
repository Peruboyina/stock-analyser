const REPORT_SPREADSHEET_ID = '1CJuGeO9ns2MDxBQPgI8vMQx97Gi3J_w8AW5nxA_mHdo';
const REPORT_TIME_ZONE = 'Asia/Kolkata';
const MAX_REPORT_SYMBOLS = 30;
const REPORT_SHEET_HEADERS = {
  Watchlist: ['NSE Symbol'],
  'Pre-Market Report': [
    'Generated at IST', 'Market date', 'FII/DII report date',
    'FII gross buy (₹ Cr)', 'FII gross sell (₹ Cr)', 'FII net (₹ Cr)',
    'FII 5-session net (₹ Cr)', 'FII 20-session net (₹ Cr)',
    'DII gross buy (₹ Cr)', 'DII gross sell (₹ Cr)', 'DII net (₹ Cr)',
    'DII 5-session net (₹ Cr)', 'DII 20-session net (₹ Cr)',
    'Combined net activity', 'Watchlist symbols', 'Overnight market headlines', 'Data limitations',
  ],
  'Pre-Market Stocks': [
    'Generated at IST', 'Market date', 'Symbol', 'Company', 'Sector',
    'FII holding (%)', 'FII quarterly change (pp)',
    'DII holding (%)', 'DII quarterly change (pp)',
    'Disclosed deals', 'Company announcements', 'Matched headlines',
    'Disclosure limitations',
  ],
  'Sector Ownership Proxy': [
    'Generated at IST', 'Market date', 'Sector',
    'FII average quarterly change (pp)', 'DII average quarterly change (pp)',
    'Covered stocks', 'Interpretation',
  ],
  'FII-DII History': [
    'Report date', 'Category', 'Gross buy (₹ Cr)', 'Gross sell (₹ Cr)',
    'Net (₹ Cr)', 'Captured at IST',
  ],
  'Post-Market Daily Data': [
    'Captured at IST', 'Trade date', 'Symbol', 'Company',
    'Open', 'High', 'Low', 'Close / latest', 'Volume (shares)',
    'Change (%)', 'Volume / 20-day average', 'Price-volume signal',
    'Buy/sell quantities', 'Source', 'Quote timestamp', 'Data status',
  ],
  'Report Run Log': ['Timestamp IST', 'Job', 'Status', 'Details'],
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Stock Intelligence')
    .addItem('Set up daily report triggers', 'setupDailyReportTriggers')
    .addSeparator()
    .addItem('Run pre-market report now', 'writePreMarketReport')
    .addItem('Run post-market snapshot now', 'writePostMarketSnapshot')
    .addToUi();
}

function setupDailyReportTriggers() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt(
    'Connect the free report jobs',
    'Enter the public HTTPS API base URL for your deployed FastAPI backend (no /api suffix).',
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return;

  const apiBaseUrl = response.getResponseText().trim().replace(/\/+$/, '');
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/.*)?$/.test(apiBaseUrl) || /localhost|YOUR-RENDER/i.test(apiBaseUrl)) {
    throw new Error('Enter the public HTTPS URL of the deployed API, for example https://your-api.onrender.com.');
  }
  PropertiesService.getScriptProperties().setProperty('REPORT_API_BASE_URL', apiBaseUrl);
  Object.keys(REPORT_SHEET_HEADERS).forEach((name) => ensureReportSheet_(name));

  const handlerNames = ['writePreMarketReport', 'writePostMarketSnapshot'];
  ScriptApp.getProjectTriggers()
    .filter((trigger) => handlerNames.includes(trigger.getHandlerFunction()))
    .forEach((trigger) => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('writePreMarketReport')
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .nearMinute(30)
    .inTimezone(REPORT_TIME_ZONE)
    .create();
  ScriptApp.newTrigger('writePostMarketSnapshot')
    .timeBased()
    .everyDays(1)
    .atHour(16)
    .nearMinute(0)
    .inTimezone(REPORT_TIME_ZONE)
    .create();

  ui.alert(
    'Daily jobs are set up. Add NSE symbols to Watchlist!A2:A. Google may run the jobs within about 15 minutes of the selected time; weekends and NSE holidays are skipped.'
  );
}

function writePreMarketReport() {
  const job = 'PRE-MARKET';
  try {
    const calendar = getTradingCalendar_();
    if (!calendar.isTradingDay) {
      recordRun_(job, 'SKIPPED', calendar.date + ' is not an NSE trading day.');
      return;
    }

    const symbols = readWatchlist_();
    const generatedAt = nowIst_();
    const flows = apiGet_('/api/market/institutional-flows');
    const holdings = apiGet_('/api/market/institutional-holdings');
    const announcements = apiGet_('/api/market/announcements');
    const news = apiGet_('/api/market/news?' + symbols.map((symbol) => 'symbols=' + encodeURIComponent(symbol)).join('&'));
    const catalog = apiGet_('/api/stocks');

    upsertFlowHistory_(flows.flows || [], generatedAt);
    const fii = flowFor_(flows, 'FII/FPI');
    const dii = flowFor_(flows, 'DII');
    const combinedNet = numberOrNull_(fii && fii.netValue) + numberOrNull_(dii && dii.netValue);
    const sentiment = combinedNet > 0
      ? 'FII and DII combined net buying (market-wide)'
      : combinedNet < 0
        ? 'FII and DII combined net selling (market-wide)'
        : 'FII and DII flows balanced or unavailable';
    const flowHistory = ensureReportSheet_('FII-DII History').getDataRange().getDisplayValues();
    const reportRows = [[
      generatedAt,
      calendar.date,
      flows.asOf || '',
      valueOrBlank_(fii && fii.buyValue),
      valueOrBlank_(fii && fii.sellValue),
      valueOrBlank_(fii && fii.netValue),
      recentNet_(flowHistory, 'FII/FPI', 5),
      recentNet_(flowHistory, 'FII/FPI', 20),
      valueOrBlank_(dii && dii.buyValue),
      valueOrBlank_(dii && dii.sellValue),
      valueOrBlank_(dii && dii.netValue),
      recentNet_(flowHistory, 'DII', 5),
      recentNet_(flowHistory, 'DII', 20),
      sentiment,
      symbols.length,
      (news.market || []).slice(0, 5).map((item) => item.title).join(' | ') || 'No market headlines returned',
      'Daily flows are market-wide; stock ownership is quarterly and limited to the feed; no complete stock-level FII/DII order or derivatives positioning data.',
    ]];
    upsertRows_('Pre-Market Report', reportRows, [1]);

    const stockRows = makePreMarketStockRows_(
      symbols,
      generatedAt,
      calendar.date,
      holdings,
      announcements.items || [],
      news.watchlist || [],
      catalog
    );
    upsertRows_('Pre-Market Stocks', stockRows, [1, 2]);
    upsertRows_('Sector Ownership Proxy', makeSectorRows_(generatedAt, calendar.date, holdings, catalog), [1, 2]);
    recordRun_(job, 'SUCCESS', 'Wrote ' + symbols.length + ' watchlist symbols. FII/DII report date: ' + (flows.asOf || 'unavailable') + '.');
  } catch (error) {
    recordRun_(job, 'FAILED', error && error.message ? error.message : String(error));
    throw error;
  }
}

function writePostMarketSnapshot() {
  const job = 'POST-MARKET';
  try {
    const calendar = getTradingCalendar_();
    if (!calendar.isTradingDay) {
      recordRun_(job, 'SKIPPED', calendar.date + ' is not an NSE trading day.');
      return;
    }

    const symbols = readWatchlist_();
    const generatedAt = nowIst_();
    const query = symbols.map((symbol) => 'symbols=' + encodeURIComponent(symbol)).join('&');
    const quotes = apiGet_('/api/stocks/quotes?' + query);
    const quoteBySymbol = Object.fromEntries((quotes.items || []).map((quote) => [quote.symbol, quote]));
    const errorBySymbol = Object.fromEntries((quotes.quoteErrors || []).map((item) => [item.symbol, item.detail]));
    const catalog = apiGet_('/api/stocks');
    const nameBySymbol = Object.fromEntries((catalog || []).map((stock) => [stock.symbol, stock.name]));
    const rows = symbols.map((symbol) => {
      const quote = quoteBySymbol[symbol];
      const change = quote && Number(quote.changePercent);
      const volumeRatio = quote && Number(quote.volumeRatio);
      const elevatedVolume = Number.isFinite(volumeRatio) && volumeRatio >= 1.5;
      const signal = !quote
        ? 'No signal: quote unavailable'
        : change > 0 && elevatedVolume
          ? 'Higher price + elevated volume (proxy)'
          : change < 0 && elevatedVolume
            ? 'Lower price + elevated volume (proxy)'
            : change > 0
              ? 'Higher price; volume not elevated'
              : change < 0
                ? 'Lower price; volume not elevated'
                : 'No directional price-volume signal';
      const quoteDate = quote && quote.asOf ? String(quote.asOf).slice(0, 10) : '';
      const dataStatus = !quote
        ? 'QUOTE UNAVAILABLE: ' + (errorBySymbol[symbol] || 'No quote returned.')
        : quoteDate !== calendar.date
          ? 'Latest quote date differs from scheduled market date; verify before use.'
          : 'Latest available public quote';
      return [
        generatedAt,
        quoteDate || calendar.date,
        symbol,
        nameBySymbol[symbol] || symbol.replace(/\.NS$/, ''),
        valueOrBlank_(quote && quote.open),
        valueOrBlank_(quote && quote.high),
        valueOrBlank_(quote && quote.low),
        valueOrBlank_(quote && quote.close),
        valueOrBlank_(quote && quote.volume),
        valueOrBlank_(quote && quote.changePercent),
        valueOrBlank_(quote && quote.volumeRatio),
        signal,
        'Not disclosed: public feed does not provide stock-level buy/sell share quantities.',
        quote && quote.source || 'Yahoo Finance',
        quote && quote.asOf || '',
        dataStatus,
      ];
    });
    upsertRows_('Post-Market Daily Data', rows, [1, 2]);
    const missing = symbols.filter((symbol) => !quoteBySymbol[symbol]);
    recordRun_(
      job,
      missing.length ? 'PARTIAL' : 'SUCCESS',
      'Processed ' + symbols.length + ' symbols; unavailable quotes: ' + (missing.join(', ') || 'none') + '.'
    );
  } catch (error) {
    recordRun_(job, 'FAILED', error && error.message ? error.message : String(error));
    throw error;
  }
}

function getTradingCalendar_() {
  const date = Utilities.formatDate(new Date(), REPORT_TIME_ZONE, 'yyyy-MM-dd');
  return apiGet_('/api/market/calendar?date=' + encodeURIComponent(date));
}

function readWatchlist_() {
  const sheet = ensureReportSheet_('Watchlist');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    throw new Error('Add NSE symbols to the Watchlist tab starting in cell A2.');
  }
  const symbols = [...new Set(sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues()
    .flat()
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean)
    .map((value) => value.endsWith('.NS') ? value : value + '.NS'))];
  const invalid = symbols.filter((symbol) => !/^[A-Z0-9&_-]{1,20}\.NS$/.test(symbol));
  if (invalid.length) throw new Error('Invalid NSE symbols in Watchlist: ' + invalid.join(', '));
  if (!symbols.length) throw new Error('Add at least one NSE symbol to Watchlist!A2:A.');
  if (symbols.length > MAX_REPORT_SYMBOLS) {
    throw new Error('The free quotes endpoint supports up to ' + MAX_REPORT_SYMBOLS + ' watchlist symbols per run; found ' + symbols.length + '.');
  }
  return symbols;
}

function apiGet_(path) {
  const baseUrl = PropertiesService.getScriptProperties().getProperty('REPORT_API_BASE_URL');
  if (!baseUrl) throw new Error('Run “Set up daily report triggers” from the spreadsheet menu first.');
  const response = UrlFetchApp.fetch(baseUrl.replace(/\/+$/, '') + path, {
    muteHttpExceptions: true,
    headers: { Accept: 'application/json' },
  });
  const status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    throw new Error('Report API returned HTTP ' + status + ' for ' + path + ': ' + response.getContentText().slice(0, 500));
  }
  try {
    return JSON.parse(response.getContentText());
  } catch (error) {
    throw new Error('Report API returned invalid JSON for ' + path + ': ' + error.message);
  }
}

function ensureReportSheet_(name) {
  const spreadsheet = SpreadsheetApp.openById(REPORT_SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  const headers = REPORT_SHEET_HEADERS[name];
  const lastColumn = Math.max(sheet.getLastColumn(), headers.length);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  } else {
    const actual = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    if (headers.some((header, index) => actual[index] !== header)) {
      throw new Error('Sheet tab "' + name + '" already exists with different headers. Rename it or back it up before setup.');
    }
  }
  return sheet;
}

function upsertRows_(sheetName, rows, keyColumns) {
  if (!rows.length) return;
  const sheet = ensureReportSheet_(sheetName);
  const lastRow = sheet.getLastRow();
  const existing = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getDisplayValues()
    : [];
  const rowByKey = new Map();
  existing.forEach((row, index) => {
    rowByKey.set(keyColumns.map((column) => row[column]).join('|'), index + 2);
  });
  const newRows = [];
  rows.forEach((row) => {
    const key = keyColumns.map((column) => String(row[column] || '')).join('|');
    const existingRow = rowByKey.get(key);
    if (existingRow) {
      sheet.getRange(existingRow, 1, 1, row.length).setValues([row]);
    } else {
      newRows.push(row);
    }
  });
  if (newRows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, newRows[0].length).setValues(newRows);
  }
}

function upsertFlowHistory_(flows, capturedAt) {
  const rows = flows.map((flow) => [
    normalizeReportDate_(flow.date),
    String(flow.category || ''),
    valueOrBlank_(flow.buyValue),
    valueOrBlank_(flow.sellValue),
    valueOrBlank_(flow.netValue),
    capturedAt,
  ]);
  upsertRows_('FII-DII History', rows, [0, 1]);
}

function recentNet_(history, category, count) {
  const rows = history.slice(1)
    .filter((row) => row[1] === category && row[0])
    .sort((left, right) => String(right[0]).localeCompare(String(left[0])));
  const unique = [];
  const seenDates = new Set();
  rows.forEach((row) => {
    if (!seenDates.has(row[0]) && unique.length < count) {
      seenDates.add(row[0]);
      unique.push(Number(row[4]) || 0);
    }
  });
  return unique.length ? unique.reduce((sum, value) => sum + value, 0) : '';
}

function makePreMarketStockRows_(symbols, generatedAt, marketDate, holdings, announcements, news, catalog) {
  const fiiBySymbol = Object.fromEntries((holdings.fiiBuying || []).map((item) => [item.symbol, item]));
  const diiBySymbol = Object.fromEntries((holdings.diiBuying || []).map((item) => [item.symbol, item]));
  const stockBySymbol = Object.fromEntries((catalog || []).map((item) => [item.symbol, item]));
  const nseDeals = holdings.nseDeals && holdings.nseDeals.items || [];
  const bseDeals = holdings.dailyDeals && holdings.dailyDeals.items || [];
  return symbols.map((symbol) => {
    const fii = fiiBySymbol[symbol];
    const dii = diiBySymbol[symbol];
    const stockNews = news.filter((item) => (item.relatedSymbols || []).some((match) => match.symbol === symbol));
    const filings = announcements.filter((item) => item.symbol === symbol);
    const deals = nseDeals.concat(bseDeals).filter((item) => item.symbol === symbol);
    return [
      generatedAt,
      marketDate,
      symbol,
      stockBySymbol[symbol] && stockBySymbol[symbol].name || symbol.replace(/\.NS$/, ''),
      stockBySymbol[symbol] && stockBySymbol[symbol].sector || 'Sector not classified by current feed',
      valueOrBlank_(fii && fii.holdingPercent),
      valueOrBlank_(fii && fii.changePercentagePoints),
      valueOrBlank_(dii && dii.holdingPercent),
      valueOrBlank_(dii && dii.changePercentagePoints),
      deals.length ? deals.map((deal) => [deal.dealType, deal.side, deal.clientName, deal.quantity].filter(Boolean).join(' ')).join(' | ') : 'No matching disclosed deal in latest feed',
      filings.length ? filings.slice(0, 3).map((item) => item.headline || item.summary || item.description || item.symbol).join(' | ') : 'No matching NSE announcement in latest window',
      stockNews.length ? stockNews.slice(0, 3).map((item) => item.title).join(' | ') : 'No matching headline in latest feed',
      'Ownership changes are quarterly and coverage-limited; deals are disclosed transactions only; no complete stock-level FII/DII order, promoter classification, or new-shareholder history.',
    ];
  });
}

function makeSectorRows_(generatedAt, marketDate, holdings, catalog) {
  const sectorBySymbol = Object.fromEntries((catalog || []).map((item) => [item.symbol, item.sector]));
  const groups = {};
  ['fiiBuying', 'diiBuying'].forEach((category) => {
    (holdings[category] || []).forEach((item) => {
      const sector = sectorBySymbol[item.symbol];
      if (!sector) return;
      if (!groups[sector]) groups[sector] = { fii: [], dii: [], stocks: new Set() };
      groups[sector][category === 'fiiBuying' ? 'fii' : 'dii'].push(Number(item.changePercentagePoints));
      groups[sector].stocks.add(item.symbol);
    });
  });
  return Object.keys(groups).map((sector) => {
    const group = groups[sector];
    return [
      generatedAt,
      marketDate,
      sector,
      average_(group.fii),
      average_(group.dii),
      group.stocks.size,
      'Average quarterly ownership change for covered large caps only; not a sector cash-flow or allocation figure.',
    ];
  });
}

function flowFor_(flows, category) {
  return (flows.flows || []).find((flow) => flow.category === category) || null;
}

function average_(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : '';
}

function numberOrNull_(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function valueOrBlank_(value) {
  return value === null || value === undefined || value === '' ? '' : value;
}

function nowIst_() {
  return Utilities.formatDate(new Date(), REPORT_TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
}

function normalizeReportDate_(value) {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? String(value)
    : Utilities.formatDate(parsed, REPORT_TIME_ZONE, 'yyyy-MM-dd');
}

function recordRun_(job, status, details) {
  try {
    const sheet = ensureReportSheet_('Report Run Log');
    sheet.appendRow([nowIst_(), job, status, details]);
  } catch (loggingError) {
    console.error('Unable to write the report run log: ' + loggingError.message);
  }
}
