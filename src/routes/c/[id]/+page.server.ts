import { error } from '@sveltejs/kit';
import { channelVideos, getChannel } from '#lib/server/channels.ts';
import { channelPlaylists, ensureChannelPlaylists } from '#lib/server/playlists.ts';
import { youtube } from '#lib/server/youtube-client.ts';
import type { PageServerLoad } from './$types';

const PAGE = 48;
const MAX_N = 480;

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const c = await getChannel(locals.db, params.id);
	if (!c) error(404, 'No such channel');
	const q = (url.searchParams.get('q') ?? '').trim();
	const tab =
		url.searchParams.get('tab') === 'playlists' ? ('playlists' as const) : ('videos' as const);
	const channel = { id: c.id, title: c.title, avatar: c.avatar };

	if (tab === 'playlists') {
		await ensureChannelPlaylists(locals.db, youtube(), c);
		return {
			channel,
			tab,
			q,
			playlists: await channelPlaylists(locals.db, c.id, q),
			videos: [],
			more: false,
			next: PAGE
		};
	}

	// "More videos" asks for the next lot on top (?n=96), so Back keeps the place.
	const n = Math.min(Math.max(PAGE, Number(url.searchParams.get('n')) || PAGE), MAX_N);
	const list = await channelVideos(locals.db, c.id, n, q);
	return {
		channel,
		tab,
		q,
		playlists: [],
		...list,
		more: list.more && n < MAX_N,
		next: n + PAGE
	};
};
