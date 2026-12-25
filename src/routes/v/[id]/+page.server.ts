import { error } from '@sveltejs/kit';
import { getVideo } from '#lib/server/channels.ts';
import { getVideoPlaylist } from '#lib/server/playlists.ts';
import type { PageServerLoad } from './$types';

// Only videos from allowed channels play: anything else is a 404.
export const load: PageServerLoad = async ({ params, url, locals }) => {
	const video = await getVideo(locals.db, params.id);
	if (!video) error(404, 'No such video');

	// If opened from an allowed channel's playlist containing this video, return there on Back/end.
	const p = url.searchParams.get('p');
	const playlist = p ? await getVideoPlaylist(locals.db, video.id, p) : null;
	return { video, playlist };
};
