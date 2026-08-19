import { APP_CONFIG } from './config.mjs';
import { AppError, isAppError } from './errors.mjs';
import { createProductionService } from './supabase-service.mjs';

/** @typedef {{ method?: string, headers?: Record<string, string | string[] | undefined>, body?: unknown }} VercelRequest */
/** @typedef {{ setHeader(name: string, value: string): void, status(code: number): VercelResponse, json(payload: unknown): void }} VercelResponse */
/** @typedef {import('./supabase-service.mjs').SupabaseAuctionService} SupabaseAuctionService */
/** @typedef {{ visitorId: string | null, clientAddress: string }} RequestContext */
/** @typedef {{ request: VercelRequest, service: SupabaseAuctionService, body: any, context: RequestContext }} ActionInput */

const RESPONSE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
});

/** @param {VercelRequest} request @param {string} name */
function getHeader(request, name) {
  const value = request.headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/** @param {VercelRequest} request */
function assertSameOrigin(request) {
  const origin = getHeader(request, 'origin');
  if (!origin) return;
  const host = getHeader(request, 'host');
  if (new URL(origin).host !== host) {
    throw new AppError('Cross-origin mutations are not allowed.', {
      status: 403,
      code: 'INVALID_ORIGIN',
    });
  }
}

/** @param {VercelRequest} request @returns {any} */
function parseBody(request) {
  if (request.body && typeof request.body === 'object') return request.body;
  if (typeof request.body === 'string') {
    try {
      return JSON.parse(request.body);
    } catch {
      throw new AppError('Request body must contain valid JSON.', {
        status: 400,
        code: 'INVALID_JSON',
      });
    }
  }
  return {};
}

/** @param {VercelRequest} request @returns {RequestContext} */
function getContext(request) {
  const forwarded = getHeader(request, 'x-vercel-forwarded-for') ?? getHeader(request, 'x-forwarded-for');
  return {
    visitorId: getHeader(request, 'x-visitor-id') ?? null,
    clientAddress: typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : 'unknown',
  };
}

/**
 * @param {{ methods: string[], mutation?: boolean, action: (input: ActionInput) => unknown | Promise<unknown> }} options
 */
export function createApiHandler({ methods, mutation = false, action }) {
  /** @param {VercelRequest} request @param {VercelResponse} response */
  return async function handler(request, response) {
    for (const [name, value] of Object.entries(RESPONSE_HEADERS)) response.setHeader(name, value);
    if (!request.method || !methods.includes(request.method)) {
      response.setHeader('Allow', methods.join(', '));
      response.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } });
      return;
    }

    try {
      if (mutation) {
        assertSameOrigin(request);
        const contentType = getHeader(request, 'content-type') ?? '';
        if (!contentType.toLowerCase().startsWith('application/json')) {
          throw new AppError('Content-Type must be application/json.', {
            status: 415,
            code: 'UNSUPPORTED_MEDIA_TYPE',
          });
        }
      }
      const body = parseBody(request);
      if (Buffer.byteLength(JSON.stringify(body)) > APP_CONFIG.http.jsonBodyLimitBytes) {
        throw new AppError('Request body is too large.', {
          status: 413,
          code: 'BODY_TOO_LARGE',
        });
      }
      const service = createProductionService();
      const result = await action({
        request,
        service,
        body,
        context: getContext(request),
      });
      response.status(request.method === 'POST' ? 201 : 200).json(result);
    } catch (error) {
      const status = isAppError(error) ? error.status : 500;
      const code = isAppError(error) ? error.code : 'INTERNAL_ERROR';
      const message = isAppError(error) ? error.message : 'The server could not complete the request.';
      if (status >= 500) console.error('Vercel API request failed.', error);
      response.status(status).json({
        error: {
          code,
          message,
          ...(isAppError(error) && error.details ? { details: error.details } : {}),
        },
      });
    }
  };
}

/** @param {VercelRequest} request */
export function assertCronAuthorization(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || getHeader(request, 'authorization') !== `Bearer ${secret}`) {
    throw new AppError('Cron authorization failed.', {
      status: 401,
      code: 'UNAUTHORIZED',
    });
  }
}
