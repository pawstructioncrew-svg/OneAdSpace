import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { AuctionService, createInitialState } from './auction-service.mjs';
import { AppError, isAppError } from './errors.mjs';
import { JsonStore } from './store.mjs';

/** @typedef {import('node:http').IncomingMessage} IncomingMessage */
/** @typedef {import('node:http').ServerResponse} ServerResponse */
/** @typedef {import('node:http').OutgoingHttpHeaders} OutgoingHttpHeaders */
/** @typedef {import('./types.d.mts').AppConfig} AppConfig */
/** @typedef {import('./types.d.mts').PersistedState} PersistedState */
/** @typedef {{ response: ServerResponse, visitorId: string | null }} EventClient */

/** @type {Map<string, { fileName: string, contentType: string }>} */
const STATIC_FILES = new Map([
  ['/', { fileName: 'index.html', contentType: 'text/html; charset=utf-8' }],
  ['/index.html', { fileName: 'index.html', contentType: 'text/html; charset=utf-8' }],
  ['/styles.css', { fileName: 'styles.css', contentType: 'text/css; charset=utf-8' }],
  ['/app.js', { fileName: 'app.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/runtime-config.js', { fileName: 'runtime-config.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/favicon.svg', { fileName: 'favicon.svg', contentType: 'image/svg+xml' }],
  ['/robots.txt', { fileName: 'robots.txt', contentType: 'text/plain; charset=utf-8' }],
]);
const MAX_CLIENT_KEY_LENGTH = 128;

class MutationRateLimiter {
  /** @type {Map<string, { startedAt: number, count: number }>} */
  #entries = new Map();
  /** @type {number} */
  #windowMs;
  /** @type {number} */
  #limit;

  /** @param {{ windowMs: number, limit: number }} options */
  constructor({ windowMs, limit }) {
    this.#windowMs = windowMs;
    this.#limit = limit;
  }

  /** @param {string} key @param {number} [now] */
  consume(key, now = Date.now()) {
    const current = this.#entries.get(key);
    if (!current || now - current.startedAt >= this.#windowMs) {
      this.#entries.set(key, { startedAt: now, count: 1 });
      this.#removeExpired(now);
      return;
    }

    if (current.count >= this.#limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.startedAt + this.#windowMs - now) / 1_000));
      throw new AppError('Too many changes from this connection. Please wait and try again.', {
        code: 'RATE_LIMITED',
        status: 429,
        details: { retryAfterSeconds },
      });
    }
    current.count += 1;
  }

  /** @param {number} now */
  #removeExpired(now) {
    for (const [key, entry] of this.#entries) {
      if (now - entry.startedAt >= this.#windowMs) this.#entries.delete(key);
    }
  }
}

/** @param {ServerResponse} response @param {boolean} isProduction */
function applySecurityHeaders(response, isProduction) {
  const framePolicy = isProduction ? "; frame-ancestors 'none'" : '';
  response.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; base-uri 'self'; connect-src 'self'; font-src 'self'; form-action 'self'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'${framePolicy}`,
  );
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (isProduction) {
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    response.setHeader('X-Frame-Options', 'DENY');
  }
}

/** @param {ServerResponse} response @param {number} status @param {unknown} payload @param {OutgoingHttpHeaders} [extraHeaders] */
function sendJson(response, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  response.end(body);
}

/** @param {IncomingMessage} request @param {number} maximumBytes @returns {Promise<unknown>} */
async function readJsonBody(request, maximumBytes) {
  const contentType = request.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new AppError('Content-Type must be application/json.', {
      code: 'UNSUPPORTED_MEDIA_TYPE',
      status: 415,
    });
  }

  const chunks = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maximumBytes) {
      tooLarge = true;
      continue;
    }
    chunks.push(chunk);
  }

  if (tooLarge) {
    throw new AppError('Request body is too large.', {
      code: 'BODY_TOO_LARGE',
      status: 413,
    });
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError('Request body must contain valid JSON.', {
      code: 'INVALID_JSON',
      status: 400,
    });
  }
}

/** @param {IncomingMessage} request @param {boolean} trustProxy */
function getClientKey(request, trustProxy) {
  const forwardedFor = request.headers['x-forwarded-for'];
  if (trustProxy && typeof forwardedFor === 'string') {
    return forwardedFor.split(',')[0].trim().slice(0, MAX_CLIENT_KEY_LENGTH);
  }
  return (request.socket.remoteAddress ?? 'unknown').slice(0, MAX_CLIENT_KEY_LENGTH);
}

/** @param {IncomingMessage} request @param {AppConfig} config */
function assertSameOrigin(request, config) {
  const origin = request.headers.origin;
  if (typeof origin !== 'string') return;

  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    throw new AppError('Request origin is invalid.', { code: 'INVALID_ORIGIN', status: 403 });
  }

  const requestHost = request.headers.host;
  const configuredOrigin = config.publicOrigin ? new URL(config.publicOrigin).origin : null;
  if (originUrl.host !== requestHost && originUrl.origin !== configuredOrigin) {
    throw new AppError('Cross-origin changes are not allowed.', {
      code: 'INVALID_ORIGIN',
      status: 403,
    });
  }
}

/** @param {IncomingMessage} request @param {URL} url */
function getVisitorId(request, url) {
  const headerValue = request.headers['x-visitor-id'];
  if (typeof headerValue === 'string') return headerValue;
  return url.searchParams.get('visitorId');
}

/** @param {{ config: AppConfig, dataFile?: string, now?: () => Date }} options */
export function createOneAdServer({ config, dataFile, now = () => new Date() }) {
  /** @type {JsonStore<PersistedState>} */
  const store = new JsonStore({
    filePath: dataFile ?? config.dataFile,
    schemaVersion: config.stateSchemaVersion,
    createInitialState: () => createInitialState(config, now()),
  });
  const service = new AuctionService({ store, config, now });
  const rateLimiter = new MutationRateLimiter({
    windowMs: config.http.rateLimitWindowMs,
    limit: config.http.mutationLimitPerWindow,
  });
  /** @type {Set<EventClient>} */
  const eventClients = new Set();

  async function broadcastState() {
    await Promise.all(
      [...eventClients].map(async (client) => {
        try {
          const state = await service.getPublicState(client.visitorId);
          client.response.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
        } catch (error) {
          console.error('Unable to publish a live state update.', error);
        }
      }),
    );
  }

  const heartbeatTimer = setInterval(() => {
    for (const client of eventClients) client.response.write(': keep-alive\n\n');
  }, config.http.sseHeartbeatMs);
  heartbeatTimer.unref();

  const server = createServer(async (request, response) => {
    applySecurityHeaders(response, config.isProduction);

    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);

      if (request.method === 'GET' && url.pathname === '/health') {
        sendJson(response, 200, { status: 'ok', service: config.appName });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/state') {
        const state = await service.getPublicState(getVisitorId(request, url));
        sendJson(response, 200, state);
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/events') {
        response.writeHead(200, {
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'Content-Type': 'text/event-stream; charset=utf-8',
          'X-Accel-Buffering': 'no',
        });
        response.write('retry: 3000\n\n');

        const client = {
          response,
          visitorId: getVisitorId(request, url),
        };
        eventClients.add(client);
        const state = await service.getPublicState(client.visitorId);
        response.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
        request.on('close', () => eventClients.delete(client));
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/bids') {
        assertSameOrigin(request, config);
        rateLimiter.consume(getClientKey(request, config.trustProxy));
        const input = await readJsonBody(request, config.http.jsonBodyLimitBytes);
        const state = await service.placeBid(input);
        sendJson(response, 201, state);
        void broadcastState();
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/pulse/votes') {
        assertSameOrigin(request, config);
        rateLimiter.consume(getClientKey(request, config.trustProxy));
        const input = await readJsonBody(request, config.http.jsonBodyLimitBytes);
        const state = await service.castVote(input, getVisitorId(request, url));
        sendJson(response, 201, state);
        void broadcastState();
        return;
      }

      if ((request.method === 'GET' || request.method === 'HEAD') && STATIC_FILES.has(url.pathname)) {
        const asset = /** @type {{ fileName: string, contentType: string }} */ (
          STATIC_FILES.get(url.pathname)
        );
        const filePath = path.join(config.publicDirectory, asset.fileName);
        const contents = await readFile(filePath);
        response.writeHead(200, {
          'Cache-Control': url.pathname === '/' ? 'no-cache' : 'public, max-age=300',
          'Content-Length': contents.length,
          'Content-Type': asset.contentType,
        });
        response.end(request.method === 'HEAD' ? undefined : contents);
        return;
      }

      if (url.pathname.startsWith('/api/')) {
        sendJson(response, 404, {
          error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
        });
        return;
      }

      const notFoundBody = 'Not found';
      response.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': Buffer.byteLength(notFoundBody),
      });
      response.end(notFoundBody);
    } catch (error) {
      if (response.headersSent) {
        response.end();
        console.error('Request failed after response headers were sent.', error);
        return;
      }

      if (isAppError(error)) {
        const retryAfter =
          error.status === 429 && error.details?.retryAfterSeconds
            ? { 'Retry-After': String(error.details.retryAfterSeconds) }
            : {};
        sendJson(
          response,
          error.status,
          {
            error: {
              code: error.code,
              message: error.message,
              ...(error.details ? { details: error.details } : {}),
            },
          },
          retryAfter,
        );
        return;
      }

      console.error('Unhandled request error.', error);
      sendJson(response, 500, {
        error: { code: 'INTERNAL_ERROR', message: 'The server could not complete the request.' },
      });
    }
  });

  server.on('close', () => {
    clearInterval(heartbeatTimer);
    for (const client of eventClients) client.response.end();
    eventClients.clear();
  });

  return { server, service, broadcastState };
}
