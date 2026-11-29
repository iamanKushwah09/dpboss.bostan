// api/jackpot.js — Live Kalyan Jackpot (5-Minute) JSON API
// =========================================================
// Fetches live results from dpbossss.com and caches them in-memory for 15s.
// Supports ?full=1 for complete daily history from jackpot-history.php.

const cache = new Map();
const CACHE_TTL_MS = 15000;

const SOURCE_HOME = 'https://dpbossss.com/';
const SOURCE_HISTORY = 'https://dpbossss.com/jackpot-history.php';

const SUIT_META = {
  diamond: { symbol: '♦', name: 'Diamonds' },
  heart: { symbol: '♥', name: 'Hearts' },
  club: { symbol: '♣', name: 'Clubs' },
  spade: { symbol: '♠', name: 'Spades' },
};

function cleanText(str) {
  return String(str || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseSuitClass(html) {
  const match = html.match(/(?:kj-history-suit|kj-suit|jkh-suit)\s+(diamond|heart|club|spade)/i);
  if (!match) return null;
  const suit = match[1].toLowerCase();
  return { suit, ...(SUIT_META[suit] || { symbol: '', name: '' }) };
}

function parseHomeJackpot(html) {
  const sectionMatch = html.match(/<section\s+class=["']5_minut_jackpot["'][^>]*>([\s\S]*?)<\/section>/i);
  if (!sectionMatch) throw new Error('Kalyan Jackpot section not found in upstream HTML');
  const section = sectionMatch[1];

  const hoursMatch = section.match(/class=["']kj-market-hours["'][^>]*>([\s\S]*?)<\/span>/i);
  const freqMatch = section.match(/class=["']kj-frequency["'][^>]*>([\s\S]*?)<\/span>/i);
  const joinMatch = section.match(/<a\s+href=["']([^"']+)["'][^>]*class=["']kj-join["']/i)
    || section.match(/class=["']kj-join["'][^>]*href=["']([^"']+)["']/i);

  // Latest result
  const latestBlockMatch = section.match(/class=["']kj-latest-result["'][^>]*>([\s\S]*?)<\/div>/i);
  let latest = null;
  if (latestBlockMatch) {
    const lb = latestBlockMatch[1];
    const timeMatch = lb.match(/class=["']kj-time["'][^>]*>([\s\S]*?)<\/span>/i);
    const isJoker = /class=["']kj-joker["']/i.test(lb);
    const numMatch = lb.match(/class=["']kj-number["'][^>]*>([\s\S]*?)<\/span>/i);
    const suitInfo = parseSuitClass(lb);
    latest = {
      isJoker,
      number: isJoker ? 'JOKER' : cleanText(numMatch && numMatch[1]),
      suit: suitInfo ? suitInfo.suit : null,
      suitSymbol: suitInfo ? suitInfo.symbol : '',
      suitName: suitInfo ? suitInfo.name : '',
      time: cleanText(timeMatch && timeMatch[1]),
    };
  }

  // Recent results
  const recent = [];
  const itemRegex = /<div\s+class=["']kj-history-item["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
  let m;
  while ((m = itemRegex.exec(section)) !== null) {
    const block = m[1];
    const timeMatch = block.match(/class=["']kj-history-time["'][^>]*>([\s\S]*?)<\/span>/i);
    const isJoker = /class=["']kj-history-joker["']/i.test(block);
    const numMatch = block.match(/class=["']kj-history-number["'][^>]*>([\s\S]*?)<\/span>/i);
    const suitInfo = parseSuitClass(block);
    const time = cleanText(timeMatch && timeMatch[1]);
    if (!time) continue;
    recent.push({
      isJoker,
      number: isJoker ? 'JOKER' : cleanText(numMatch && numMatch[1]),
      suit: suitInfo ? suitInfo.suit : null,
      suitSymbol: suitInfo ? suitInfo.symbol : '',
      suitName: suitInfo ? suitInfo.name : '',
      time,
    });
  }

  return {
    marketHours: cleanText(hoursMatch && hoursMatch[1]) || '9:00 AM - 1:00 AM',
    frequency: cleanText(freqMatch && freqMatch[1]) || 'EVERY 5 MINUTES',
    joinUrl: (joinMatch && joinMatch[1]) || 'https://whatsapp.com/channel/0029VbDFWSq17Ems7oquCU1i',
    latest,
    recent,
    updatedAt: new Date().toISOString(),
  };
}

function parseHistoryPage(html) {
  const dateMatch = html.match(/class=["']jkh-date["'][^>]*>([\s\S]*?)<\/div>/i);
  const countMatch = html.match(/class=["']jkh-count["'][^>]*>([\s\S]*?)<\/div>/i);

  const items = [];
  const articleRegex = /<article\s+class=["']jkh-item["'][^>]*>([\s\S]*?)<\/article>/gi;
  let m;
  while ((m = articleRegex.exec(html)) !== null) {
    const block = m[1];
    const timeMatch = block.match(/class=["']jkh-time["'][^>]*>([\s\S]*?)<\/div>/i);
    const sessionMatch = block.match(/class=["']jkh-session["'][^>]*>([\s\S]*?)<\/div>/i);
    const isJoker = /class=["']jkh-joker["']/i.test(block);
    const numMatch = block.match(/class=["']jkh-number["'][^>]*>([\s\S]*?)<\/span>/i);
    const suitInfo = parseSuitClass(block);

    items.push({
      time: cleanText(timeMatch && timeMatch[1]),
      isJoker,
      number: isJoker ? 'JOKER' : cleanText(numMatch && numMatch[1]),
      suit: suitInfo ? suitInfo.suit : null,
      suitSymbol: suitInfo ? suitInfo.symbol : '',
      suitName: suitInfo ? suitInfo.name : '',
      session: cleanText(sessionMatch && sessionMatch[1]),
    });
  }

  return {
    date: cleanText(dateMatch && dateMatch[1]),
    countText: cleanText(countMatch && countMatch[1]) || `${items.length} Results`,
    items,
    updatedAt: new Date().toISOString(),
  };
}

async function fetchUpstream(url) {
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (!text || text.length < 2000) throw new Error('Upstream response too short');
  return text;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const isFull = req.query && (req.query.full === '1' || req.query.full === 'true');
  const cacheKey = isFull ? 'full' : 'summary';
  const cached = cache.get(cacheKey);
  const now = Date.now();

  try {
    if (cached && now - cached.timestamp < CACHE_TTL_MS) {
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
      return res.status(200).json(cached.data);
    }

    const html = await fetchUpstream(isFull ? SOURCE_HISTORY : SOURCE_HOME);
    const data = isFull ? parseHistoryPage(html) : parseHomeJackpot(html);
    cache.set(cacheKey, { data, timestamp: Date.now() });

    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    return res.status(200).json(data);
  } catch (error) {
    if (cached && cached.data) {
      res.setHeader('X-Cache', 'STALE');
      res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=60');
      return res.status(200).json(cached.data);
    }
    return res.status(500).json({ error: error.message });
  }
};
