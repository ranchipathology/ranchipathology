// =====================================================
// Ranchi Pathology — Cloudflare Worker Entry & Router
// =====================================================

import { corsHeaders, jsonResponse, errorResponse, setAllowedOrigin } from './utils/helpers.js';
import { handleAuthRoutes } from './routes/auth.js';
import { handleTestRoutes } from './routes/tests.js';
import { handlePackageRoutes } from './routes/packages.js';
import { handleBranchRoutes } from './routes/branches.js';
import { handleBookingRoutes } from './routes/bookings.js';
import { handlePaymentRoutes } from './routes/payments.js';
import { handleOfferRoutes } from './routes/offers.js';
import { handlePromotionRoutes } from './routes/promotions.js';
import { handleReportRoutes } from './routes/reports.js';
import { handleWhatsAppRoutes } from './routes/whatsapp.js';
import { handleDashboardRoutes } from './routes/dashboard.js';
import { handleSettingsRoutes } from './routes/settings.js';

const ROUTE_HANDLERS = [
  handleAuthRoutes,
  handleTestRoutes,
  handlePackageRoutes,
  handleBranchRoutes,
  handleBookingRoutes,
  handlePaymentRoutes,
  handleOfferRoutes,
  handlePromotionRoutes,
  handleReportRoutes,
  handleWhatsAppRoutes,
  handleDashboardRoutes,
  handleSettingsRoutes,
];

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || null;
    setAllowedOrigin(env.ALLOWED_ORIGIN || null);

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin, env.ALLOWED_ORIGIN),
      });
    }

    const url = new URL(request.url);
    const hostname = url.hostname.toLowerCase();

    // Redirect *.workers.dev traffic to the custom domain (preserving path & query)
    // Skip WhatsApp webhook POSTs so active webhooks don't break on 301
    if (
      hostname.endsWith('.workers.dev') &&
      !(url.pathname === '/api/whatsapp/webhook' && request.method.toUpperCase() === 'POST')
    ) {
      const targetUrl = new URL(url.pathname + url.search, 'https://ranchipathology.in');
      return Response.redirect(targetUrl.toString(), 301);
    }

    // Normalize trailing slash (except root '/')
    const path = url.pathname.length > 1 && url.pathname.endsWith('/')
      ? url.pathname.slice(0, -1)
      : url.pathname;
    const method = request.method.toUpperCase();

    // Serve static frontend assets for non-API requests (Cloudflare Workers + Assets)
    if (!path.startsWith('/api/') && path !== '/api') {
      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        if (path.startsWith('/assets/') && assetRes.ok) {
          const cachedAsset = new Response(assetRes.body, assetRes);
          cachedAsset.headers.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
          return cachedAsset;
        }
        return assetRes;
      }
    }

    const isPublicCacheable =
      method === 'GET' &&
      !request.headers.get('Authorization') &&
      !request.headers.get('Cookie') &&
      !/\/admin(\/|$)/i.test(path) &&
      url.searchParams.get('include_inactive') !== '1' &&
      (
        path === '/api/categories' ||
        path === '/api/tests' ||
        /^\/api\/tests\/\d+$/.test(path) ||
        path === '/api/packages' ||
        /^\/api\/packages\/[^/]+$/.test(path) ||
        path === '/api/branches' ||
        /^\/api\/branches\/\d+$/.test(path) ||
        path === '/api/offers/active' ||
        path === '/api/promotions/active' ||
        path === '/api/notifications/latest'
      );

    try {
      // Return edge-cached response for public catalog endpoints
      if (isPublicCacheable && typeof caches !== 'undefined' && caches.default) {
        const cacheKey = new Request(url.toString(), { method: 'GET' });
        const hit = await caches.default.match(cacheKey);
        if (hit) return hit;
      }

      // Health check
      if (path === '/api/health' && method === 'GET') {
        return jsonResponse({
          status: 'ok',
          service: env.APP_NAME || 'Ranchi Pathology',
          environment: env.ENVIRONMENT || 'production',
          timestamp: new Date().toISOString(),
        }, 200, origin);
      }

      // Dispatch to route modules
      for (const handler of ROUTE_HANDLERS) {
        const res = await handler(request, env, path, method, origin);
        if (res) {
          if (isPublicCacheable && res.status === 200) {
            const cachedRes = new Response(res.body, res);
            cachedRes.headers.set('Cache-Control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
            if (typeof caches !== 'undefined' && caches.default) {
              const cacheKey = new Request(url.toString(), { method: 'GET' });
              if (ctx && typeof ctx.waitUntil === 'function') {
                ctx.waitUntil(caches.default.put(cacheKey, cachedRes.clone()));
              }
            }
            return cachedRes;
          }
          if (!isPublicCacheable) {
            if (method !== 'GET' && path.startsWith('/api/admin/') && res.status < 400 && typeof caches !== 'undefined' && caches.default && ctx && typeof ctx.waitUntil === 'function') {
              const purgePaths = ['/api/tests', '/api/packages', '/api/categories', '/api/branches', '/api/offers/active', '/api/promotions/active', '/api/notifications/latest'];
              ctx.waitUntil(Promise.all(purgePaths.map(p => caches.default.delete(new Request(`${url.origin}${p}`, { method: 'GET' })))));
            }
            const privateRes = new Response(res.body, res);
            privateRes.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            privateRes.headers.set('Pragma', 'no-cache');
            return privateRes;
          }
          return res;
        }
      }

      return errorResponse(`Route not found: ${method} ${path}`, 404, origin);
    } catch (err) {
      const message = env.ENVIRONMENT === 'demo'
        ? (err?.message || 'Internal server error')
        : 'An unexpected error occurred. Please try again.';
      return errorResponse(message, 500, origin);
    }
  },
};
