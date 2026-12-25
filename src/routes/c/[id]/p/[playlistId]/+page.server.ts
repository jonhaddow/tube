import { error } from '@sveltejs/kit';
import { ensurePlaylistItems, getPlaylist, playlistVideos } from '#lib/server/playlists.ts';
import { youtube } from '#lib/server/youtube-client.ts';
import type { PageServerLoad } from './$types';

const PAGE = 48;
const MAX_N = 480;

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const p = await getPlaylist(locals.db, params.id, params.playlistId);
	if (!p) error(404, 'No such playlist');
	await ensurePlaylistItems(locals.db, youtube(), p);

	const n = Math.min(Math.max(PAGE, Number(url.searchParams.get('n')) || PAGE), MAX_N);
	const q = (url.searchParams.get('q') ?? '').trim();
	const list = await playlistVideos(locals.db, p.id, n, q);
	return {
		playlist: {
			id: p.id,
			title: p.title,
			channelId: p.channelId,
			channelTitle: p.channelTitle,
			avatar: p.avatar,
			fetchingOlder: p.fetchingOlder
		},
		q,
		...list,
		more: list.more && n < MAX_N,
		next: n + PAGE
	};
};
