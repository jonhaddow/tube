import { error, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { env, waitUntil } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '#lib/server/db/schema.ts';
import { SESSION_COOKIE, setSessionCookie, validateSession } from '#lib/server/auth.ts';
import { syncIfDue } from '#lib/server/channels.ts';
import { youtube } from '#lib/server/youtube-client.ts';

/**
 * Pages that need a grown-up's sign-in. Everything else is the kids' side, open
 * to anyone: it only shows the allowed channels and never writes anything.
 */
const PRIVATE = [/^\/parent(\/|$)/, /^\/logout$/];

/** Sent with every page and endpoint (the CSP itself is configured in vite.config.ts). */
const SECURITY_HEADERS = {
	'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
	'X-Frame-Options': 'DENY',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'same-origin',
	'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

export const handle: Handle = async ({ event, resolve }) => {
	const db = drizzle(env.DB, { schema });
	event.locals.db = db;
	event.locals.user = null;

	const token = event.cookies.get(SESSION_COOKIE);
	if (token) {
		const result = await validateSession(db, token);
		if (result) {
			event.locals.user = result.user;
			if (result.renewed) setSessionCookie(event.cookies, token, result.expiresAt);
		} else {
			event.cookies.delete(SESSION_COOKIE, { path: '/' });
		}
	}

	const path = event.url.pathname;
	if (!event.locals.user && PRIVATE.some((p) => p.test(path))) {
		if (event.request.method !== 'GET') error(401, 'Please sign in');
		redirect(303, `/login?next=${encodeURIComponent(path + event.url.search)}`);
	}

	const response = await resolve(event);
	const type = response.headers.get('content-type') ?? '';
	// Fetch videos in the background after a successful HTML visit, at most every 10 minutes.
	if (
		event.request.method === 'GET' &&
		response.ok &&
		type.startsWith('text/html') &&
		!path.startsWith('/auth/')
	)
		waitUntil(syncIfDue(db, youtube()).catch((e: unknown) => console.error('Sync failed', e)));
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
	// Pages name this build's files, which the next deploy deletes. Without this,
	// iOS reopens the home-screen app from a cached page whose CSS and JS are gone.
	// Also keep /parent JSON data out of shared/browser caches.
	if (type.startsWith('text/html') || /^\/parent(\/|$)/.test(path))
		response.headers.set('Cache-Control', 'no-store');
	return response;
};
