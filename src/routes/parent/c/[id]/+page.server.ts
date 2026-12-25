import { error, fail } from '@sveltejs/kit';
import {
	getChannel,
	parentChannelVideos,
	setVideoBanned,
	type VideoFilter
} from '#lib/server/channels.ts';
import {
	banPlaylists,
	ensureChannelPlaylists,
	parentChannelPlaylists,
	syncChannelPlaylist,
	unbanPlaylists
} from '#lib/server/playlists.ts';
import { youtube } from '#lib/server/youtube-client.ts';
import type { Actions, PageServerLoad } from './$types';

const PAGE = 48;
const MAX_N = 480;

function parseShow(raw: string | null): VideoFilter {
	if (raw === 'allowed' || raw === 'banned') return raw;
	return 'all';
}

function playlistIds(formData: FormData): string[] {
	return formData
		.getAll('ids')
		.map((v) => String(v).trim())
		.filter(Boolean);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const c = await getChannel(locals.db, params.id);
	if (!c) error(404, 'No such channel');

	const q = (url.searchParams.get('q') ?? '').trim();
	const tab =
		url.searchParams.get('tab') === 'playlists' ? ('playlists' as const) : ('videos' as const);
	const show = parseShow(url.searchParams.get('show'));
	const channel = { id: c.id, title: c.title, avatar: c.avatar };

	if (tab === 'playlists') {
		await ensureChannelPlaylists(locals.db, youtube(), c);
		return {
			channel,
			tab,
			q,
			show,
			playlists: await parentChannelPlaylists(locals.db, c.id, q),
			videos: [],
			more: false,
			counts: { all: 0, allowed: 0, banned: 0 },
			next: PAGE
		};
	}

	const n = Math.min(Math.max(PAGE, Number(url.searchParams.get('n')) || PAGE), MAX_N);
	const list = await parentChannelVideos(locals.db, c.id, n, { query: q, show });
	return {
		channel,
		tab,
		q,
		show,
		playlists: [],
		...list,
		more: list.more && n < MAX_N,
		next: n + PAGE
	};
};

export const actions: Actions = {
	banVideo: async ({ params, request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '').trim();
		if (!id || !(await setVideoBanned(locals.db, params.id, id, true))) {
			return fail(404, { error: 'Video not found.' });
		}
		return { notice: 'Video banned.' };
	},

	unbanVideo: async ({ params, request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '').trim();
		if (!id || !(await setVideoBanned(locals.db, params.id, id, false))) {
			return fail(404, { error: 'Video not found.' });
		}
		return { notice: 'Video allowed again.' };
	},

	banPlaylists: async ({ params, request, locals }) => {
		const ids = playlistIds(await request.formData());
		const res = await banPlaylists(locals.db, youtube(), params.id, ids);
		if (!res.banned) return fail(400, { error: 'Select at least one playlist.' });

		const parts = [`Banned ${plural(res.banned, 'playlist')}.`];
		if (res.failedSync) {
			parts.push(
				`Couldn’t fetch items for ${res.failedSync} — tap Sync items to hide their videos.`
			);
		}
		if (res.pendingSync) {
			parts.push(`${res.pendingSync} still need item sync — tap Sync items on each.`);
		}
		if (res.truncated) {
			parts.push(`Synced the first 500 videos of ${plural(res.truncated, 'large playlist')}.`);
		}
		return { notice: parts.join(' '), warning: res.failedSync > 0 || res.pendingSync > 0 };
	},

	unbanPlaylists: async ({ params, request, locals }) => {
		const ids = playlistIds(await request.formData());
		const count = await unbanPlaylists(locals.db, params.id, ids);
		if (!count) return fail(400, { error: 'Select at least one playlist.' });
		return { notice: `Allowed ${plural(count, 'playlist')} again.` };
	},

	syncPlaylist: async ({ params, request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '').trim();
		const res = await syncChannelPlaylist(locals.db, youtube(), params.id, id);
		if (!res) return fail(404, { error: 'Playlist not found.' });
		if (!res.ok) return fail(502, { error: 'YouTube isn’t answering. Try again in a minute.' });
		return {
			notice: res.truncated ? 'Synced first 500 videos in this playlist.' : 'Playlist items synced.'
		};
	}
};
