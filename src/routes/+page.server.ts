import { kidsChannels, searchAll } from '#lib/server/channels.ts';
import type { PageServerLoad } from './$types';

const PAGE = 48;

export const load: PageServerLoad = async ({ url, locals }) => {
	const channels = await kidsChannels(locals.db);
	const q = (url.searchParams.get('q') ?? '').trim();
	if (!q) return { channels, q: '', results: null, next: PAGE };

	const n = Math.min(Math.max(PAGE, Number(url.searchParams.get('n')) || PAGE), 5000);
	const results = await searchAll(locals.db, q, n);
	return { channels, q, results, next: n + PAGE };
};
