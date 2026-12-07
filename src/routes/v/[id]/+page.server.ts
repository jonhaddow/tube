import { error } from '@sveltejs/kit';
import { getPlaylist, getVideo } from '#lib/server/channels.ts';
import type { PageServerLoad } from './$types';

// Only videos from allowed channels play: anything else is a 404.
export const load: PageServerLoad = async ({ params, url, locals }) => {
	const video = await getVideo(locals.db, params.id);
	if (!video) error(404, 'No such video');

	// If opened from a playlist on this channel, validate it so Back/onended return there.
	const p = url.searchParams.get('p');
	const pl = p ? await getPlaylist(locals.db, video.channelId, p) : null;
	return { video, playlist: pl ? { id: pl.id, title: pl.title } : null };
};
