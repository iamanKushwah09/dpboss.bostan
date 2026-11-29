// api/fetchLive.js — DPBOSS Live Data Proxy with Per-URL Server-Side Cache
// =========================================================================
// In-memory cache keyed by targetUrl ensures sub-100ms responses and prevents
// cache collisions across different pages (e.g. home vs jackpot-history).

const cache = new Map();
const CACHE_TTL_MS = 20000; // 20 seconds cache

async function fetchFreshData(targetUrl) {
  const response = await fetch(targetUrl, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
    }
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (!text || text.length < 5000) throw new Error('Response too short');
  return text;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const targetUrl = (req.query && req.query.url) || 'https://dpbossss.com/';
  const cached = cache.get(targetUrl);
  const now = Date.now();

  try {
    if (cached && now - cached.timestamp < CACHE_TTL_MS) {
      const cacheAge = now - cached.timestamp;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('X-Cache-Age', Math.round(cacheAge / 1000) + 's');
      res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
      return res.status(200).send(cached.html);
    }

    const text = await fetchFreshData(targetUrl);
    cache.set(targetUrl, { html: text, timestamp: Date.now() });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    return res.status(200).send(text);
  } catch (error) {
    if (cached && cached.html) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Cache', 'STALE');
      res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=60');
      return res.status(200).send(cached.html);
    }
    return res.status(500).json({ error: error.message });
  }
};
