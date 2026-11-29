const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function loadVercelConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  } catch {
    return { cleanUrls: true, rewrites: [{ source: '/', destination: '/index.htm' }] };
  }
}

function parseBody(req) {
  return new Promise((resolve) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return resolve(undefined);
    }
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(undefined);
      const ct = req.headers['content-type'] || '';
      if (ct.includes('application/json')) {
        try {
          return resolve(JSON.parse(raw));
        } catch {
          return resolve(raw);
        }
      }
      resolve(raw);
    });
    req.on('error', () => resolve(undefined));
  });
}

function attachVercelHelpers(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    if (!res.getHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(data));
    return res;
  };
  res.send = (body) => {
    if (body === undefined || body === null) {
      res.end();
    } else if (Buffer.isBuffer(body) || typeof body === 'string') {
      res.end(body);
    } else {
      if (!res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(body));
    }
    return res;
  };
}

function resolveStaticFile(pathname, cleanUrls) {
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let candidate = path.join(ROOT, safePath);

  if (!candidate.startsWith(ROOT)) return null;

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }

  if (cleanUrls) {
    for (const ext of ['.html', '.htm']) {
      if (fs.existsSync(candidate + ext) && fs.statSync(candidate + ext).isFile()) {
        return candidate + ext;
      }
    }
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
    for (const indexFile of ['index.html', 'index.htm']) {
      const idx = path.join(candidate, indexFile);
      if (fs.existsSync(idx) && fs.statSync(idx).isFile()) {
        return idx;
      }
    }
  }

  return null;
}

const vercelConfig = loadVercelConfig();

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(reqUrl.pathname);

  // Handle /api/* serverless functions
  if (pathname.startsWith('/api/')) {
    const fnName = pathname.slice('/api/'.length).replace(/\.js$/, '');
    const fnPath = path.join(ROOT, 'api', `${fnName}.js`);
    if (fnPath.startsWith(path.join(ROOT, 'api')) && fs.existsSync(fnPath)) {
      req.query = Object.fromEntries(reqUrl.searchParams.entries());
      req.body = await parseBody(req);
      attachVercelHelpers(res);
      try {
        const handler = require(fnPath);
        await handler(req, res);
      } catch (err) {
        if (!res.writableEnded) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: err.message }));
        }
      }
      return;
    }
    res.statusCode = 404;
    res.end('API route not found');
    return;
  }

  // Apply vercel.json rewrites
  if (Array.isArray(vercelConfig.rewrites)) {
    const rewrite = vercelConfig.rewrites.find((r) => r.source === pathname);
    if (rewrite) pathname = rewrite.destination;
  }

  const filePath = resolveStaticFile(pathname, vercelConfig.cleanUrls !== false);
  if (!filePath) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('404 Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, () => {
  console.log(`Dev server running at http://localhost:${PORT}`);
});
