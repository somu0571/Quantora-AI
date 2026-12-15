const yahooFinancePkg = require('yahoo-finance2');

const YahooFinance = yahooFinancePkg.default || yahooFinancePkg;
const yf =
  typeof YahooFinance === 'function'
    ? new YahooFinance({ suppressNotices: ['yahooSurvey'] })
    : YahooFinance;

const QUOTE_TTL_MS = 5000;
const HISTORY_TTL_MS = 15000;
const COMPANY_TTL_MS = 60000;
const SEARCH_TTL_MS = 30000;

const DEFAULT_WATCHLIST = {
  IN: [
    { symbol: 'RELIANCE', yahooSymbol: 'RELIANCE.NS', name: 'Reliance Industries Ltd', price: 2945.5, currency: 'INR', exchange: 'NSE' },
    { symbol: 'INFY', yahooSymbol: 'INFY.NS', name: 'Infosys Ltd', price: 1840.8, currency: 'INR', exchange: 'NSE' },
    { symbol: 'TCS', yahooSymbol: 'TCS.NS', name: 'Tata Consultancy Services', price: 4120.0, currency: 'INR', exchange: 'NSE' },
    { symbol: 'HDFCBANK', yahooSymbol: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', price: 1685.25, currency: 'INR', exchange: 'NSE' },
    { symbol: 'ICICIBANK', yahooSymbol: 'ICICIBANK.NS', name: 'ICICI Bank Ltd', price: 1290.4, currency: 'INR', exchange: 'NSE' },
  ],
  US: [
    { symbol: 'AAPL', yahooSymbol: 'AAPL', name: 'Apple Inc.', price: 228.5, currency: 'USD', exchange: 'NASDAQ' },
    { symbol: 'MSFT', yahooSymbol: 'MSFT', name: 'Microsoft Corp.', price: 432.1, currency: 'USD', exchange: 'NASDAQ' },
    { symbol: 'NVDA', yahooSymbol: 'NVDA', name: 'NVIDIA Corp.', price: 138.75, currency: 'USD', exchange: 'NASDAQ' },
    { symbol: 'TSLA', yahooSymbol: 'TSLA', name: 'Tesla Inc.', price: 254.2, currency: 'USD', exchange: 'NASDAQ' },
    { symbol: 'GOOGL', yahooSymbol: 'GOOGL', name: 'Alphabet Inc.', price: 176.4, currency: 'USD', exchange: 'NASDAQ' },
  ],
};

const quoteCache = new Map();
const historyCache = new Map();
const companyCache = new Map();
const searchCache = new Map();

function normalizeMarket(market, symbol = '') {
  const upperSym = String(symbol || '').toUpperCase().trim();
  if (upperSym.endsWith('.NS') || upperSym.endsWith('.BO')) {
    return 'IN';
  }
  const upper = String(market || '').toUpperCase().trim();
  if (upper === 'IN' || upper === 'US') {
    return upper;
  }
  const inMatch = DEFAULT_WATCHLIST.IN.some((item) => item.symbol === upperSym);
  return inMatch ? 'IN' : 'US';
}

function toYahooSymbol(symbol, market) {
  const clean = String(symbol || '').toUpperCase().trim();
  if (!clean) return '';
  const resolvedMarket = normalizeMarket(market, clean);
  if (resolvedMarket === 'IN') {
    if (clean.endsWith('.NS') || clean.endsWith('.BO')) {
      return clean;
    }
    return `${clean}.NS`;
  }
  return clean.replace(/\.(NS|BO)$/i, '');
}

function toDisplaySymbol(yahooSymbol) {
  return String(yahooSymbol || '')
    .toUpperCase()
    .trim()
    .replace(/\.(NS|BO)$/i, '');
}

function numOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function numOrZero(val) {
  const n = numOrNull(val);
  return n === null ? 0 : n;
}

function mapQuoteResult(q, market, fallbackItem = null) {
  const yahooSymbol = q?.symbol || fallbackItem?.yahooSymbol || '';
  const resolvedMarket = normalizeMarket(market, yahooSymbol);
  const displaySymbol = toDisplaySymbol(yahooSymbol) || fallbackItem?.symbol || '';
  const price =
    numOrNull(q?.regularMarketPrice) ??
    numOrNull(q?.postMarketPrice) ??
    numOrNull(q?.preMarketPrice) ??
    numOrNull(fallbackItem?.price) ??
    0;

  return {
    symbol: displaySymbol,
    yahooSymbol,
    market: resolvedMarket,
    exchange:
      q?.fullExchangeName ||
      q?.exchange ||
      fallbackItem?.exchange ||
      (resolvedMarket === 'IN' ? 'NSE' : 'NASDAQ'),
    name:
      q?.longName ||
      q?.shortName ||
      q?.displayName ||
      fallbackItem?.name ||
      displaySymbol,
    price,
    currency: q?.currency || fallbackItem?.currency || (resolvedMarket === 'IN' ? 'INR' : 'USD'),
    change: numOrZero(q?.regularMarketChange),
    changePercent: numOrZero(q?.regularMarketChangePercent),
    previousClose: numOrNull(q?.regularMarketPreviousClose),
    open: numOrNull(q?.regularMarketOpen),
    dayHigh: numOrNull(q?.regularMarketDayHigh ?? q?.dayHigh),
    dayLow: numOrNull(q?.regularMarketDayLow ?? q?.dayLow),
    week52High: numOrNull(q?.fiftyTwoWeekHigh),
    week52Low: numOrNull(q?.fiftyTwoWeekLow),
    volume: numOrNull(q?.regularMarketVolume ?? q?.volume),
    avgVolume: numOrNull(q?.averageDailyVolume3Month ?? q?.averageDailyVolume10Day),
    marketCap: numOrNull(q?.marketCap),
    trailingPE: numOrNull(q?.trailingPE),
    marketState: q?.marketState || 'CLOSED',
    timestamp: new Date().toISOString(),
    source: q ? 'yahoo-finance' : 'yahoo-fallback',
  };
}

function getFallbackQuote(yahooSymbol, market) {
  const resolvedMarket = normalizeMarket(market, yahooSymbol);
  const display = toDisplaySymbol(yahooSymbol);
  const baseline =
    DEFAULT_WATCHLIST[resolvedMarket].find(
      (item) => item.yahooSymbol === yahooSymbol || item.symbol === display
    ) || {
      symbol: display,
      yahooSymbol,
      name: display,
      price: resolvedMarket === 'IN' ? 500 : 100,
      currency: resolvedMarket === 'IN' ? 'INR' : 'USD',
      exchange: resolvedMarket === 'IN' ? 'NSE' : 'NASDAQ',
    };

  return mapQuoteResult(null, resolvedMarket, baseline);
}

async function fetchYahooQuotesUncached(yahooSymbols, market) {
  const results = new Map();
  if (!yahooSymbols.length) return results;

  try {
    const raw = await yf.quote(yahooSymbols.length === 1 ? yahooSymbols[0] : yahooSymbols);
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    for (const item of list) {
      if (item && item.symbol) {
        results.set(item.symbol.toUpperCase(), item);
      }
    }
  } catch (err) {
    // Fallback to individual queries if a single invalid ticker broke batch quote
    const settled = await Promise.allSettled(
      yahooSymbols.map((sym) => yf.quote(sym))
    );
    settled.forEach((res, idx) => {
      if (res.status === 'fulfilled' && res.value && res.value.symbol) {
        results.set(res.value.symbol.toUpperCase(), res.value);
      } else if (res.status === 'rejected') {
        console.warn(`Yahoo quote fetch failed for ${yahooSymbols[idx]}:`, res.reason?.message || err.message);
      }
    });
  }

  return results;
}

async function getRealQuotes(market = 'IN', extraSymbols = []) {
  const resolvedMarket = normalizeMarket(market);
  const defaults = DEFAULT_WATCHLIST[resolvedMarket] || DEFAULT_WATCHLIST.US;
  const defaultYahooSymbols = defaults.map((item) => item.yahooSymbol);
  const extraYahooSymbols = (Array.isArray(extraSymbols) ? extraSymbols : [])
    .map((s) => toYahooSymbol(s, resolvedMarket))
    .filter(Boolean);

  const uniqueYahooSymbols = [...new Set([...defaultYahooSymbols, ...extraYahooSymbols])];
  const now = Date.now();
  const staleSymbols = [];

  for (const ySym of uniqueYahooSymbols) {
    const cached = quoteCache.get(ySym);
    if (!cached || now - cached.fetchedAt >= QUOTE_TTL_MS) {
      staleSymbols.push(ySym);
    }
  }

  if (staleSymbols.length > 0) {
    const fetchedMap = await fetchYahooQuotesUncached(staleSymbols, resolvedMarket);
    for (const ySym of staleSymbols) {
      const raw = fetchedMap.get(ySym.toUpperCase());
      const prevCached = quoteCache.get(ySym);
      if (raw && numOrNull(raw.regularMarketPrice ?? raw.postMarketPrice ?? raw.preMarketPrice) !== null) {
        const baseline = defaults.find((d) => d.yahooSymbol === ySym) || null;
        const mapped = mapQuoteResult(raw, resolvedMarket, baseline);
        quoteCache.set(ySym, { data: mapped, fetchedAt: now });
      } else if (prevCached) {
        // Refresh timestamp slightly on stale fallback so we don't spam Yahoo on outage
        quoteCache.set(ySym, {
          data: { ...prevCached.data, source: 'yahoo-stale-cache' },
          fetchedAt: now - QUOTE_TTL_MS + 2000,
        });
      } else {
        const fallback = getFallbackQuote(ySym, resolvedMarket);
        quoteCache.set(ySym, { data: fallback, fetchedAt: now - QUOTE_TTL_MS + 2000 });
      }
    }
  }

  return uniqueYahooSymbols.map((ySym) => quoteCache.get(ySym)?.data || getFallbackQuote(ySym, resolvedMarket));
}

async function getRealQuote(symbol, market) {
  const resolvedMarket = normalizeMarket(market, symbol);
  const yahooSymbol = toYahooSymbol(symbol, resolvedMarket);
  if (!yahooSymbol) {
    throw new Error('Symbol is required');
  }

  const now = Date.now();
  const cached = quoteCache.get(yahooSymbol);
  if (cached && now - cached.fetchedAt < QUOTE_TTL_MS) {
    return cached.data;
  }

  const fetchedMap = await fetchYahooQuotesUncached([yahooSymbol], resolvedMarket);
  const raw = fetchedMap.get(yahooSymbol.toUpperCase());

  if (raw && numOrNull(raw.regularMarketPrice ?? raw.postMarketPrice ?? raw.preMarketPrice) !== null) {
    const defaults = DEFAULT_WATCHLIST[resolvedMarket] || [];
    const baseline = defaults.find((d) => d.yahooSymbol === yahooSymbol) || null;
    const mapped = mapQuoteResult(raw, resolvedMarket, baseline);
    quoteCache.set(yahooSymbol, { data: mapped, fetchedAt: now });
    return mapped;
  }

  if (cached) {
    return { ...cached.data, source: 'yahoo-stale-cache' };
  }

  const fallback = getFallbackQuote(yahooSymbol, resolvedMarket);
  quoteCache.set(yahooSymbol, { data: fallback, fetchedAt: now - QUOTE_TTL_MS + 2000 });
  return fallback;
}

function formatBarTimestamp(dateVal, isIntraday) {
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  if (isIntraday) {
    return d.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return d.toLocaleDateString([], {
    month: 'short',
    day: '2-digit',
  });
}

async function getHistoricalBars(symbol, market, limit = 40) {
  const resolvedMarket = normalizeMarket(market, symbol);
  const yahooSymbol = toYahooSymbol(symbol, resolvedMarket);
  const safeLimit = Math.max(5, Math.min(Number(limit) || 40, 200));
  if (!yahooSymbol) return [];

  const cacheKey = `${yahooSymbol}:${safeLimit}`;
  const now = Date.now();
  const cached = historyCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < HISTORY_TTL_MS) {
    return cached.data;
  }

  const period2 = new Date();
  const period1 = new Date(period2.getTime() - 5 * 24 * 60 * 60 * 1000);

  let bars = [];
  try {
    const chartRes = await yf.chart(yahooSymbol, {
      period1,
      period2,
      interval: '15m',
    });

    const quotes = Array.isArray(chartRes?.quotes) ? chartRes.quotes : [];
    bars = quotes
      .filter((bar) => numOrNull(bar.close) !== null)
      .map((bar) => ({
        time: formatBarTimestamp(bar.date, true),
        price: Number(Number(bar.close).toFixed(2)),
      }))
      .slice(-safeLimit);
  } catch (err) {
    console.warn(`Yahoo intraday chart failed for ${yahooSymbol}:`, err.message);
  }

  if (bars.length === 0) {
    try {
      const monthAgo = new Date(period2.getTime() - 35 * 24 * 60 * 60 * 1000);
      const dailyRes = await yf.chart(yahooSymbol, {
        period1: monthAgo,
        period2,
        interval: '1d',
      });
      const quotes = Array.isArray(dailyRes?.quotes) ? dailyRes.quotes : [];
      bars = quotes
        .filter((bar) => numOrNull(bar.close) !== null)
        .map((bar) => ({
          time: formatBarTimestamp(bar.date, false),
          price: Number(Number(bar.close).toFixed(2)),
        }))
        .slice(-safeLimit);
    } catch (err) {
      console.warn(`Yahoo daily chart fallback failed for ${yahooSymbol}:`, err.message);
    }
  }

  if (bars.length > 0) {
    historyCache.set(cacheKey, { data: bars, fetchedAt: now });
    return bars;
  }

  return cached?.data || [];
}

async function getCompanyOverview(symbol, market) {
  const resolvedMarket = normalizeMarket(market, symbol);
  const yahooSymbol = toYahooSymbol(symbol, resolvedMarket);
  if (!yahooSymbol) {
    throw new Error('Symbol is required');
  }

  const now = Date.now();
  const cached = companyCache.get(yahooSymbol);
  if (cached && now - cached.fetchedAt < COMPANY_TTL_MS) {
    return cached.data;
  }

  const [quoteRes, summaryRes] = await Promise.allSettled([
    yf.quote(yahooSymbol),
    yf.quoteSummary(yahooSymbol, {
      modules: ['assetProfile', 'summaryDetail', 'financialData', 'defaultKeyStatistics'],
    }),
  ]);

  const quote = quoteRes.status === 'fulfilled' ? quoteRes.value : null;
  const summary = summaryRes.status === 'fulfilled' ? summaryRes.value : null;

  if (quoteRes.status === 'rejected') {
    console.warn(`Yahoo company quote failed for ${yahooSymbol}:`, quoteRes.reason?.message);
  }
  if (summaryRes.status === 'rejected') {
    console.warn(`Yahoo quoteSummary failed for ${yahooSymbol}:`, summaryRes.reason?.message);
  }

  if (!quote && !summary && cached) {
    return cached.data;
  }

  const assetProfile = summary?.assetProfile || null;
  const summaryDetail = summary?.summaryDetail || null;
  const financialData = summary?.financialData || null;
  const keyStats = summary?.defaultKeyStatistics || null;

  const overview = {
    symbol: toDisplaySymbol(yahooSymbol),
    yahooSymbol,
    market: resolvedMarket,
    name:
      quote?.longName ||
      quote?.shortName ||
      quote?.displayName ||
      toDisplaySymbol(yahooSymbol),
    exchange:
      quote?.fullExchangeName ||
      quote?.exchange ||
      (resolvedMarket === 'IN' ? 'NSE' : 'NASDAQ'),
    currency: quote?.currency || (resolvedMarket === 'IN' ? 'INR' : 'USD'),
    price: numOrNull(quote?.regularMarketPrice ?? quote?.postMarketPrice ?? quote?.preMarketPrice),
    change: numOrNull(quote?.regularMarketChange),
    changePercent: numOrNull(quote?.regularMarketChangePercent),
    marketState: quote?.marketState || null,
    profile: {
      sector: assetProfile?.sector || null,
      industry: assetProfile?.industry || null,
      website: assetProfile?.website || null,
      fullTimeEmployees: numOrNull(assetProfile?.fullTimeEmployees),
      summary: assetProfile?.longBusinessSummary || null,
    },
    priceRange: {
      open: numOrNull(quote?.regularMarketOpen ?? summaryDetail?.open),
      previousClose: numOrNull(quote?.regularMarketPreviousClose ?? summaryDetail?.previousClose),
      dayHigh: numOrNull(quote?.regularMarketDayHigh ?? summaryDetail?.dayHigh),
      dayLow: numOrNull(quote?.regularMarketDayLow ?? summaryDetail?.dayLow),
      week52High: numOrNull(quote?.fiftyTwoWeekHigh ?? summaryDetail?.fiftyTwoWeekHigh),
      week52Low: numOrNull(quote?.fiftyTwoWeekLow ?? summaryDetail?.fiftyTwoWeekLow),
      volume: numOrNull(quote?.regularMarketVolume ?? summaryDetail?.volume),
      avgVolume3M: numOrNull(
        quote?.averageDailyVolume3Month ??
          summaryDetail?.averageVolume ??
          summaryDetail?.averageDailyVolume10Day
      ),
    },
    valuation: {
      marketCap: numOrNull(quote?.marketCap ?? summaryDetail?.marketCap),
      enterpriseValue: numOrNull(keyStats?.enterpriseValue),
      trailingPE: numOrNull(quote?.trailingPE ?? summaryDetail?.trailingPE),
      forwardPE: numOrNull(quote?.forwardPE ?? summaryDetail?.forwardPE ?? keyStats?.forwardPE),
      priceToBook: numOrNull(quote?.priceToBook ?? keyStats?.priceToBook),
      pegRatio: numOrNull(keyStats?.pegRatio),
      dividendYield: numOrNull(
        summaryDetail?.dividendYield ?? quote?.trailingAnnualDividendYield
      ),
      beta: numOrNull(keyStats?.beta ?? summaryDetail?.beta ?? quote?.beta),
    },
    financials: {
      totalRevenue: numOrNull(financialData?.totalRevenue),
      revenueGrowth: numOrNull(financialData?.revenueGrowth),
      grossMargins: numOrNull(financialData?.grossMargins),
      operatingMargins: numOrNull(financialData?.operatingMargins),
      profitMargins: numOrNull(financialData?.profitMargins ?? keyStats?.profitMargins),
      returnOnEquity: numOrNull(financialData?.returnOnEquity),
      totalCash: numOrNull(financialData?.totalCash),
      totalDebt: numOrNull(financialData?.totalDebt),
      debtToEquity: numOrNull(financialData?.debtToEquity),
      freeCashflow: numOrNull(financialData?.freeCashflow),
      targetMeanPrice: numOrNull(financialData?.targetMeanPrice),
      recommendationKey: financialData?.recommendationKey || null,
      numberOfAnalystOpinions: numOrNull(financialData?.numberOfAnalystOpinions),
    },
    source: quote || summary ? 'yahoo-finance' : 'unavailable',
    updatedAt: new Date().toISOString(),
  };

  companyCache.set(yahooSymbol, { data: overview, fetchedAt: now });
  return overview;
}

const US_EXCHANGES = new Set(['NMS', 'NGM', 'NCM', 'NYQ', 'ASE', 'PCX', 'BTS', 'NAS', 'NYSE', 'NYS']);
const IN_EXCHANGES = new Set(['NSI', 'NSE', 'BSE', 'BOM']);

async function searchSymbols(query, market = 'IN') {
  const cleanQuery = String(query || '').trim();
  const resolvedMarket = normalizeMarket(market);
  if (!cleanQuery) return [];

  const cacheKey = `${resolvedMarket}:${cleanQuery.toUpperCase()}`;
  const now = Date.now();
  const cached = searchCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < SEARCH_TTL_MS) {
    return cached.data;
  }

  try {
    const res = await yf.search(cleanQuery, { quotesCount: 20, newsCount: 0 });
    const rawQuotes = Array.isArray(res?.quotes) ? res.quotes : [];

    const filtered = rawQuotes
      .filter((item) => {
        if (!item?.symbol) return false;
        const qType = String(item.quoteType || '').toUpperCase();
        if (qType && qType !== 'EQUITY' && qType !== 'ETF') return false;

        const ySym = String(item.symbol).toUpperCase();
        const exch = String(item.exchange || '').toUpperCase();

        if (resolvedMarket === 'IN') {
          return ySym.endsWith('.NS') || ySym.endsWith('.BO') || IN_EXCHANGES.has(exch);
        }
        return !ySym.includes('.') || US_EXCHANGES.has(exch);
      })
      .slice(0, 10)
      .map((item) => ({
        symbol: toDisplaySymbol(item.symbol),
        yahooSymbol: String(item.symbol).toUpperCase(),
        name: item.shortname || item.longname || item.symbol,
        exchange: item.exchDisp || item.exchange || (resolvedMarket === 'IN' ? 'NSE' : 'NASDAQ'),
        quoteType: item.quoteType || 'EQUITY',
        market: resolvedMarket,
      }));

    searchCache.set(cacheKey, { data: filtered, fetchedAt: now });
    return filtered;
  } catch (err) {
    console.warn(`Yahoo search failed for "${cleanQuery}":`, err.message);
    return cached?.data || [];
  }
}

module.exports = {
  DEFAULT_WATCHLIST,
  normalizeMarket,
  toYahooSymbol,
  toDisplaySymbol,
  getRealQuotes,
  getRealQuote,
  getHistoricalBars,
  getCompanyOverview,
  searchSymbols,
};
