import { kidsChannels, searchAll } from '#lib/server/channels.ts';
import type { PageServerLoad } from './$types';

const PAGE = 48;
const MAX_N = 480;

export const load: PageServerLoad = async ({ url, locals }) => {
	const q = (url.searchParams.get('q') ?? '').trim();
	if (!q) return { channels: await kidsChannels(locals.db), q: '', results: null, next: PAGE };

	const n = Math.min(Math.max(PAGE, Number(url.searchParams.get('n')) || PAGE), MAX_N);
	const [channels, results] = await Promise.all([
		kidsChannels(locals.db),
		searchAll(locals.db, q, n)
	]);
	return {
		channels,
		q,
		results: { ...results, more: results.more && n < MAX_N },
		next: n + PAGE
	};
};
