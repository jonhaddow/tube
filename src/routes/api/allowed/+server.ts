import { json } from '@sveltejs/kit';
import { allowedVideoIds } from '#lib/server/channels.ts';
import type { RequestHandler } from './$types';

/** Public check so the home page's Continue watching row drops banned or deleted videos. */
export const GET: RequestHandler = async ({ url, locals }) => {
	const raw = url.searchParams.get('ids') ?? '';
	const ids = raw
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
		.slice(0, 30);
	return json({ allowed: await allowedVideoIds(locals.db, ids) });
};
