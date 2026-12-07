import { error } from '@sveltejs/kit';
import { ensurePlaylistItems, getPlaylist, playlistVideos } from '#lib/server/channels.ts';
import { youtube } from '#lib/server/youtube-client.ts';
import type { PageServerLoad } from './$types';

const PAGE = 48;

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const p = await getPlaylist(locals.db, params.id, params.playlistId);
	if (!p) error(404, 'No such playlist');
	await ensurePlaylistItems(locals.db, youtube(), p);

	const n = Math.min(Math.max(PAGE, Number(url.searchParams.get('n')) || PAGE), 5000);
	const q = (url.searchParams.get('q') ?? '').trim();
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
		...(await playlistVideos(locals.db, p.id, n, q)),
		next: n + PAGE
	};
};
