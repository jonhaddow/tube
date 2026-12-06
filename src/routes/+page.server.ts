import { kidsChannels, searchAll } from '#lib/server/channels.ts';
import type { PageServerLoad } from './$types';

const PAGE = 48;

export const load: PageServerLoad = async ({ url, locals }) => {
	const q = (url.searchParams.get('q') ?? '').trim();
	if (!q) return { channels: await kidsChannels(locals.db), q: '', results: null, next: PAGE };

	const n = Math.min(Math.max(PAGE, Number(url.searchParams.get('n')) || PAGE), 5000);
	const [channels, results] = await Promise.all([
		kidsChannels(locals.db),
		searchAll(locals.db, q, n)
	]);
	return { channels, q, results, next: n + PAGE };
};
