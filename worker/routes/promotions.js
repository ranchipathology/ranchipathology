// =====================================================
// Ranchi Pathology — Home Screen Promotions Routes
// =====================================================

import { authMiddleware } from '../utils/auth.js';
import { jsonResponse, errorResponse, parseBody, sanitizeString, ensureLabSchema } from '../utils/helpers.js';

export async function handlePromotionRoutes(request, env, path, method, origin) {
  if (path === '/api/promotions/active' && method === 'GET') {
    return listActivePromotions(env, origin);
  }
  if (path === '/api/notifications/latest' && method === 'GET') {
    return getLatestBroadcast(env, origin);
  }
  if (path === '/api/admin/broadcast-notifications' && method === 'GET') {
    return listBroadcasts(request, env, origin);
  }
  if (path === '/api/admin/broadcast-notifications' && method === 'POST') {
    return createBroadcast(request, env, origin);
  }
  const bcMatch = path.match(/^\/api\/admin\/broadcast-notifications\/(\d+)$/);
  if (bcMatch && method === 'DELETE') {
    return deleteBroadcast(bcMatch[1], request, env, origin);
  }
  if (path === '/api/admin/promotions' && method === 'GET') {
    return listAllPromotions(request, env, origin);
  }
  if (path === '/api/admin/promotions' && method === 'POST') {
    return createPromotion(request, env, origin);
  }
  const idMatch = path.match(/^\/api\/admin\/promotions\/(\d+)$/);
  if (idMatch && method === 'PUT') {
    return updatePromotion(idMatch[1], request, env, origin);
  }
  if (idMatch && method === 'DELETE') {
    return deletePromotion(idMatch[1], request, env, origin);
  }
  return null;
}

async function listActivePromotions(env, origin) {
  await ensureLabSchema(env.DB);
  const today = new Date().toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT id, title, media_type, media_url, link_url, duration_seconds, start_date, end_date, is_active, created_at
     FROM promotions
     WHERE is_active = 1
       AND (start_date IS NULL OR start_date = '' OR start_date <= ?)
       AND (end_date IS NULL OR end_date = '' OR end_date >= ?)
     ORDER BY id DESC
     LIMIT 5`
  ).bind(today, today).all();

  return jsonResponse({ promotions: results || [] }, 200, origin);
}

async function listAllPromotions(request, env, origin) {
  await ensureLabSchema(env.DB);
  const { admin, error } = await authMiddleware(request, env);
  if (error || !admin) return errorResponse(error || 'Unauthorized', 401, origin);

  const { results } = await env.DB.prepare(
    'SELECT * FROM promotions ORDER BY id DESC'
  ).all();

  return jsonResponse({ promotions: results || [] }, 200, origin);
}

async function createPromotion(request, env, origin) {
  await ensureLabSchema(env.DB);
  const { admin, error } = await authMiddleware(request, env);
  if (error || !admin) return errorResponse(error || 'Unauthorized', 401, origin);

  const body = await parseBody(request);
  if (!body) return errorResponse('Invalid JSON body', 400, origin);

  const title = sanitizeString(body.title || '');
  const mediaType = body.media_type === 'video' ? 'video' : 'image';
  const mediaUrl = typeof body.media_url === 'string' ? body.media_url.trim() : '';

  if (!title) return errorResponse('Title is required', 400, origin);
  if (!mediaUrl) return errorResponse('Please upload an image/video or provide a URL', 400, origin);
  if (mediaUrl.length > 4500000) {
    return errorResponse('Media file is too large (please keep uploaded video under ~3 MB or use a URL)', 400, origin);
  }

  const linkUrl = typeof body.link_url === 'string' && body.link_url.trim() ? sanitizeString(body.link_url.trim()) : null;
  const durationSeconds = Math.max(0, Math.min(120, Number(body.duration_seconds ?? 5) || 0));
  const startDate = typeof body.start_date === 'string' && body.start_date.trim() ? body.start_date.trim() : null;
  const endDate = typeof body.end_date === 'string' && body.end_date.trim() ? body.end_date.trim() : null;
  const isActive = body.is_active === undefined ? 1 : (body.is_active ? 1 : 0);

  if (startDate && endDate && endDate < startDate) {
    return errorResponse('End date must be on or after start date', 400, origin);
  }

  const result = await env.DB.prepare(
    `INSERT INTO promotions (title, media_type, media_url, link_url, duration_seconds, start_date, end_date, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(title, mediaType, mediaUrl, linkUrl, durationSeconds, startDate, endDate, isActive).run();

  const created = await env.DB.prepare('SELECT * FROM promotions WHERE id = ?').bind(result.meta.last_row_id).first();
  return jsonResponse({ promotion: created }, 201, origin);
}

async function updatePromotion(id, request, env, origin) {
  await ensureLabSchema(env.DB);
  const { admin, error } = await authMiddleware(request, env);
  if (error || !admin) return errorResponse(error || 'Unauthorized', 401, origin);

  const promoId = Number(id);
  const existing = await env.DB.prepare('SELECT * FROM promotions WHERE id = ?').bind(promoId).first();
  if (!existing) return errorResponse('Promotion not found', 404, origin);

  const body = await parseBody(request);
  if (!body) return errorResponse('Invalid JSON body', 400, origin);

  const title = body.title !== undefined ? sanitizeString(body.title) : existing.title;
  const mediaType = body.media_type !== undefined ? (body.media_type === 'video' ? 'video' : 'image') : existing.media_type;
  const mediaUrl = body.media_url !== undefined ? (typeof body.media_url === 'string' ? body.media_url.trim() : '') : existing.media_url;
  if (!title) return errorResponse('Title is required', 400, origin);
  if (!mediaUrl) return errorResponse('Media URL is required', 400, origin);
  if (mediaUrl.length > 4500000) {
    return errorResponse('Media file is too large', 400, origin);
  }

  const linkUrl = body.link_url !== undefined
    ? (typeof body.link_url === 'string' && body.link_url.trim() ? sanitizeString(body.link_url.trim()) : null)
    : existing.link_url;
  const durationSeconds = body.duration_seconds !== undefined
    ? Math.max(0, Math.min(120, Number(body.duration_seconds) || 0))
    : existing.duration_seconds;
  const startDate = body.start_date !== undefined
    ? (typeof body.start_date === 'string' && body.start_date.trim() ? body.start_date.trim() : null)
    : existing.start_date;
  const endDate = body.end_date !== undefined
    ? (typeof body.end_date === 'string' && body.end_date.trim() ? body.end_date.trim() : null)
    : existing.end_date;
  const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;

  if (startDate && endDate && endDate < startDate) {
    return errorResponse('End date must be on or after start date', 400, origin);
  }

  await env.DB.prepare(
    `UPDATE promotions SET
      title = ?, media_type = ?, media_url = ?, link_url = ?,
      duration_seconds = ?, start_date = ?, end_date = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).bind(title, mediaType, mediaUrl, linkUrl, durationSeconds, startDate, endDate, isActive, promoId).run();

  const updated = await env.DB.prepare('SELECT * FROM promotions WHERE id = ?').bind(promoId).first();
  return jsonResponse({ promotion: updated }, 200, origin);
}

async function deletePromotion(id, request, env, origin) {
  await ensureLabSchema(env.DB);
  const { admin, error } = await authMiddleware(request, env);
  if (error || !admin) return errorResponse(error || 'Unauthorized', 401, origin);

  const promoId = Number(id);
  const existing = await env.DB.prepare('SELECT * FROM promotions WHERE id = ?').bind(promoId).first();
  if (!existing) return errorResponse('Promotion not found', 404, origin);

  await env.DB.prepare('DELETE FROM promotions WHERE id = ?').bind(promoId).run();
  return jsonResponse({ message: 'Promotion deleted permanently', id: promoId }, 200, origin);
}

function sanitizeSafeLink(raw) {
  if (typeof raw !== 'string') return null;
  const val = raw.trim();
  if (!val) return null;
  if (val.startsWith('/') && !val.startsWith('//')) return sanitizeString(val);
  try {
    const u = new URL(val);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {}
  return null;
}

async function getLatestBroadcast(env, origin) {
  await ensureLabSchema(env.DB);
  const latest = await env.DB.prepare(
    `SELECT id, title, message, link_url, image_url, created_at
     FROM broadcast_notifications
     ORDER BY id DESC
     LIMIT 1`
  ).first();
  return jsonResponse({ notification: latest || null }, 200, origin);
}

async function listBroadcasts(request, env, origin) {
  await ensureLabSchema(env.DB);
  const { admin, error } = await authMiddleware(request, env);
  if (error || !admin) return errorResponse(error || 'Unauthorized', 401, origin);

  const { results } = await env.DB.prepare(
    `SELECT id, title, message, link_url, image_url, created_by, created_at
     FROM broadcast_notifications
     ORDER BY id DESC
     LIMIT 50`
  ).all();
  return jsonResponse({ notifications: results || [] }, 200, origin);
}

async function createBroadcast(request, env, origin) {
  await ensureLabSchema(env.DB);
  const { admin, error } = await authMiddleware(request, env);
  if (error || !admin) return errorResponse(error || 'Unauthorized', 401, origin);

  const body = await parseBody(request);
  if (!body) return errorResponse('Invalid JSON body', 400, origin);

  const title = sanitizeString(body.title || '').slice(0, 120);
  const message = sanitizeString(body.message || '').slice(0, 400);
  const linkUrl = sanitizeSafeLink(body.link_url);
  const rawImg = typeof body.image_url === 'string' ? body.image_url.trim() : '';
  const imageUrl = rawImg && rawImg.length <= 250000 ? rawImg : null;

  if (!title) return errorResponse('Notification title is required', 400, origin);
  if (!message) return errorResponse('Notification message is required', 400, origin);

  const result = await env.DB.prepare(
    `INSERT INTO broadcast_notifications (title, message, link_url, image_url, created_by)
     VALUES (?, ?, ?, ?, ?)`
  ).bind(title, message, linkUrl, imageUrl, admin.id || null).run();

  const created = await env.DB.prepare(
    'SELECT id, title, message, link_url, image_url, created_by, created_at FROM broadcast_notifications WHERE id = ?'
  ).bind(result.meta.last_row_id).first();

  return jsonResponse({ notification: created }, 201, origin);
}

async function deleteBroadcast(id, request, env, origin) {
  await ensureLabSchema(env.DB);
  const { admin, error } = await authMiddleware(request, env);
  if (error || !admin) return errorResponse(error || 'Unauthorized', 401, origin);

  const notifId = Number(id);
  const existing = await env.DB.prepare('SELECT id FROM broadcast_notifications WHERE id = ?').bind(notifId).first();
  if (!existing) return errorResponse('Notification not found', 404, origin);

  await env.DB.prepare('DELETE FROM broadcast_notifications WHERE id = ?').bind(notifId).run();
  return jsonResponse({ message: 'Notification deleted', id: notifId }, 200, origin);
}
