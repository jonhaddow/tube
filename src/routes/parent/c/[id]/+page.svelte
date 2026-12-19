<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { SvelteMap, SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
	import Avatar from '#lib/components/Avatar.svelte';
	import BackIcon from '#lib/components/BackIcon.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { clock, publishedDate } from '#lib/time.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Optimistic per-item overrides while requests are in flight; cleared on settle and navigation.
	const videoOverrides = new SvelteMap<string, boolean>();
	const busyVideos = new SvelteSet<string>();
	const playlistOverrides = new SvelteMap<string, boolean>();
	const busyPlaylists = new SvelteSet<string>();
	const selected = new SvelteSet<string>();
	let syncingPlaylist = $state<string | null>(null);
	let actionError = $state<string | null>(null);
	let bulkBusy = $state(false);

	afterNavigate(() => {
		videoOverrides.clear();
		busyVideos.clear();
		playlistOverrides.clear();
		busyPlaylists.clear();
		selected.clear();
		syncingPlaylist = null;
		actionError = null;
		bulkBusy = false;
	});

	const activeTab = $derived(
		(navigating.to?.url.pathname === page.url.pathname
			? navigating.to.url
			: page.url
		).searchParams.get('tab') === 'playlists'
			? 'playlists'
			: 'videos'
	);

	const searchParams = $derived.by((): Record<string, string> => {
		if (data.tab === 'playlists') return { tab: 'playlists' };
		return data.show !== 'all' ? { show: data.show } : {};
	});

	function filterHref(show: 'all' | 'allowed' | 'banned') {
		const p = new SvelteURLSearchParams();
		if (show !== 'all') p.set('show', show);
		if (data.q) p.set('q', data.q);
		const qs = p.toString();
		return qs ? `/parent/c/${data.channel.id}?${qs}` : `/parent/c/${data.channel.id}`;
	}

	const moreHref = $derived.by(() => {
		const p = new SvelteURLSearchParams();
		if (data.show !== 'all') p.set('show', data.show);
		if (data.q) p.set('q', data.q);
		p.set('n', String(data.next));
		return `?${p.toString()}`;
	});

	const isVideoBanned = (v: (typeof data.videos)[number]) =>
		videoOverrides.has(v.id) ? videoOverrides.get(v.id)! : Boolean(v.bannedAt);

	const isPlaylistBanned = (p: (typeof data.playlists)[number]) =>
		playlistOverrides.has(p.id) ? playlistOverrides.get(p.id)! : Boolean(p.bannedAt);

	function videoActionUrl(name: string) {
		const p = new SvelteURLSearchParams();
		if (data.show !== 'all') p.set('show', data.show);
		if (data.q) p.set('q', data.q);
		const extra = p.toString();
		return extra ? `?/${name}&${extra}` : `?/${name}`;
	}

	function playlistActionUrl(name: string) {
		const p = new SvelteURLSearchParams({ tab: 'playlists' });
		if (data.q) p.set('q', data.q);
		return `?/${name}&${p.toString()}`;
	}

	const allSelected = $derived(
		data.playlists.length > 0 && data.playlists.every((p) => selected.has(p.id))
	);
	const someSelected = $derived(data.playlists.some((p) => selected.has(p.id)));
	const selectedCount = $derived(data.playlists.filter((p) => selected.has(p.id)).length);
	// Use server state (not optimistic overrides) so submitting never unmounts the active form/button.
	const selectedAllowedIds = $derived(
		data.playlists.filter((p) => selected.has(p.id) && !p.bannedAt).map((p) => p.id)
	);
	const selectedBannedIds = $derived(
		data.playlists.filter((p) => selected.has(p.id) && Boolean(p.bannedAt)).map((p) => p.id)
	);

	function toggleAll(checked: boolean) {
		if (checked) {
			for (const p of data.playlists) selected.add(p.id);
		} else {
			selected.clear();
		}
	}

	function toggleOne(id: string, checked: boolean) {
		if (checked) selected.add(id);
		else selected.delete(id);
	}

	function videoAction(id: string, nextBanned: boolean): SubmitFunction {
		return ({ cancel }) => {
			if (busyVideos.has(id)) {
				cancel();
				return;
			}
			actionError = null;
			busyVideos.add(id);
			videoOverrides.set(id, nextBanned);
			return async ({ result, update }) => {
				if (result.type === 'failure') {
					actionError = String(result.data?.error ?? 'Could not update video.');
				} else if (result.type === 'error') {
					actionError = 'Could not update video. Try again.';
				}
				await update();
				videoOverrides.delete(id);
				busyVideos.delete(id);
			};
		};
	}

	function playlistAction(ids: string[], nextBanned: boolean, isBulk: boolean): SubmitFunction {
		return ({ cancel }) => {
			if (isBulk && bulkBusy) {
				cancel();
				return;
			}
			if (!ids.length) {
				cancel();
				return;
			}
			if (ids.some((id) => busyPlaylists.has(id))) {
				cancel();
				return;
			}
			actionError = null;
			if (isBulk) bulkBusy = true;
			for (const id of ids) {
				busyPlaylists.add(id);
				playlistOverrides.set(id, nextBanned);
			}
			return async ({ result, update }) => {
				if (result.type === 'failure') {
					actionError = String(result.data?.error ?? 'Could not update playlists.');
				} else if (result.type === 'error') {
					actionError = 'Could not update playlists. Try again.';
				} else if (isBulk) {
					selected.clear();
				}
				await update();
				for (const id of ids) {
					playlistOverrides.delete(id);
					busyPlaylists.delete(id);
				}
				if (isBulk) bulkBusy = false;
			};
		};
	}

	function syncAction(id: string): SubmitFunction {
		return ({ cancel }) => {
			if (syncingPlaylist) {
				cancel();
				return;
			}
			actionError = null;
			syncingPlaylist = id;
			return async ({ result, update }) => {
				if (result.type === 'failure') {
					actionError = String(result.data?.error ?? 'Could not sync playlist.');
				} else if (result.type === 'error') {
					actionError = 'Could not sync playlist. Try again.';
				}
				await update();
				syncingPlaylist = null;
			};
		};
	}
</script>

<svelte:head>
	<title>Manage {data.channel.title} · Tube</title>
</svelte:head>

<header class="topbar">
	<div class="topbar-inner">
		<div class="who">
			<a class="back" href="/parent" aria-label="Back to channels"><BackIcon /></a>
			<Avatar src={data.channel.avatar} title={data.channel.title} size={42} />
			<h1>{data.channel.title}</h1>
			<a class="btn small view-link" href="/c/{data.channel.id}">Kids view</a>
		</div>
		<div class="controls">
			<nav class="tabs" aria-label="Manage channel">
				<a class="tab" class:active={activeTab === 'videos'} href="/parent/c/{data.channel.id}">
					Videos
				</a>
				<a
					class="tab"
					class:active={activeTab === 'playlists'}
					href="/parent/c/{data.channel.id}?tab=playlists"
				>
					Playlists
				</a>
			</nav>
			<div class="search-wrap">
				<SearchBar
					value={data.q}
					params={searchParams}
					placeholder="Search…"
					label={data.tab === 'playlists'
						? `Search ${data.channel.title} playlists`
						: `Search ${data.channel.title} videos`}
				/>
			</div>
		</div>
	</div>
</header>

<main class="page">
	{#if actionError}
		<p class="error banner" role="alert">{actionError}</p>
	{:else if form?.error}
		<p class="error banner" role="alert">{form.error}</p>
	{:else if form && 'notice' in form && form.notice}
		<p class="notice banner" class:warn={'warning' in form && form.warning} role="status">
			{form.notice}
		</p>
	{/if}

	{#if data.tab === 'playlists'}
		<section class="panel">
			<div class="bar bulk-bar">
				<label class="check-all">
					<input
						type="checkbox"
						checked={allSelected}
						indeterminate={someSelected && !allSelected}
						onchange={(e) => toggleAll(e.currentTarget.checked)}
						disabled={!data.playlists.length || bulkBusy}
					/>
					<span>
						{#if selectedCount > 0}
							{selectedCount} selected
						{:else}
							Select all ({data.playlists.length})
						{/if}
					</span>
				</label>
				{#if selectedCount > 0}
					<div class="bulk-actions">
						{#if selectedAllowedIds.length > 0}
							<form
								method="POST"
								action={playlistActionUrl('banPlaylists')}
								use:enhance={(ev) => playlistAction(selectedAllowedIds, true, true)(ev)}
							>
								{#each selectedAllowedIds as id (id)}
									<input type="hidden" name="ids" value={id} />
								{/each}
								<button class="btn small danger" disabled={bulkBusy}>
									{bulkBusy ? 'Banning…' : `Ban selected (${selectedAllowedIds.length})`}
								</button>
							</form>
						{/if}
						{#if selectedBannedIds.length > 0}
							<form
								method="POST"
								action={playlistActionUrl('unbanPlaylists')}
								use:enhance={(ev) => playlistAction(selectedBannedIds, false, true)(ev)}
							>
								{#each selectedBannedIds as id (id)}
									<input type="hidden" name="ids" value={id} />
								{/each}
								<button class="btn small" disabled={bulkBusy}>
									Unban selected ({selectedBannedIds.length})
								</button>
							</form>
						{/if}
					</div>
				{/if}
			</div>

			<div class="body">
				{#if data.playlists.length}
					<ul class="rows">
						{#each data.playlists as p (p.id)}
							{@const banned = isPlaylistBanned(p)}
							{@const busy = busyPlaylists.has(p.id)}
							<li class:is-banned={banned}>
								<label class="row-check">
									<input
										type="checkbox"
										checked={selected.has(p.id)}
										onchange={(e) => toggleOne(p.id, e.currentTarget.checked)}
										aria-label="Select {p.title}"
										disabled={busy || bulkBusy}
									/>
								</label>
								<span class="mini-thumb">
									{#if p.thumb}
										<img src={p.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" />
									{:else}
										<svg
											width="20"
											height="20"
											viewBox="0 0 24 24"
											fill="currentColor"
											aria-hidden="true"
										>
											<path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h10v2H4zm13 0 5 3-5 3v-6z" />
										</svg>
									{/if}
								</span>
								<span class="info">
									<strong>{p.title}</strong>
									<span class="sub">
										<span>{p.count} video{p.count === 1 ? '' : 's'}</span>
										{#if banned}
											<span class="pill banned">Banned</span>
											{#if !p.checkedAt}
												<span class="pill warn">Items not synced</span>
											{/if}
										{/if}
									</span>
								</span>
								<div class="row-actions">
									{#if p.bannedAt && !p.checkedAt}
										<form
											method="POST"
											action={playlistActionUrl('syncPlaylist')}
											use:enhance={syncAction(p.id)}
										>
											<button
												class="btn small"
												name="id"
												value={p.id}
												disabled={syncingPlaylist !== null || busy}
											>
												{syncingPlaylist === p.id ? 'Syncing…' : 'Sync items'}
											</button>
										</form>
									{/if}
									<!-- Keep one form per row using server state so optimistic UI never unmounts it mid-submit. -->
									<form
										method="POST"
										action={playlistActionUrl(p.bannedAt ? 'unbanPlaylists' : 'banPlaylists')}
										use:enhance={playlistAction([p.id], !p.bannedAt, false)}
									>
										<button
											class="btn small"
											class:danger={!banned}
											name="ids"
											value={p.id}
											disabled={busy || bulkBusy}
										>
											{busy ? '…' : banned ? 'Unban' : 'Ban'}
										</button>
									</form>
								</div>
							</li>
						{/each}
					</ul>
				{:else if data.q}
					<p class="empty-inline muted">
						No playlists matching “{data.q}”.
						<a href="/parent/c/{data.channel.id}?tab=playlists">Show all</a>
					</p>
				{:else}
					<p class="empty-inline muted">
						{data.channel.title} doesn’t have any playlists yet.
					</p>
				{/if}
			</div>
		</section>
	{:else}
		<div class="filters" role="navigation" aria-label="Filter videos">
			<a class="chip" class:active={data.show === 'all'} href={filterHref('all')}>
				All <span>{data.counts.all}</span>
			</a>
			<a class="chip" class:active={data.show === 'allowed'} href={filterHref('allowed')}>
				Allowed <span>{data.counts.allowed}</span>
			</a>
			<a class="chip" class:active={data.show === 'banned'} href={filterHref('banned')}>
				Banned <span>{data.counts.banned}</span>
			</a>
		</div>

		<section class="panel">
			<div class="body">
				{#if data.videos.length}
					<ul class="rows">
						{#each data.videos as v (v.id)}
							{@const directBanned = isVideoBanned(v)}
							{@const viaPlaylist = v.bannedPlaylists.length > 0}
							{@const hidden = directBanned || viaPlaylist}
							{@const busy = busyVideos.has(v.id)}
							{@const date = publishedDate(v.publishedAt)}
							<li class:is-banned={hidden}>
								{#if hidden}
									<span class="mini-thumb">
										<img
											src="https://i.ytimg.com/vi/{v.id}/hqdefault.jpg"
											alt=""
											loading="lazy"
											referrerpolicy="no-referrer"
										/>
									</span>
								{:else}
									<a class="mini-thumb" href="/v/{v.id}" aria-label="Watch {v.title}">
										<img
											src="https://i.ytimg.com/vi/{v.id}/hqdefault.jpg"
											alt=""
											loading="lazy"
											referrerpolicy="no-referrer"
										/>
									</a>
								{/if}
								<span class="info">
									<strong>{v.title}</strong>
									<span class="sub">
										<span>{clock(v.seconds)}</span>
										{#if date}
											<span aria-hidden="true">·</span>
											<time datetime={v.publishedAt}>{date}</time>
										{/if}
										{#if directBanned}
											<span class="pill banned">Banned</span>
										{/if}
										{#if viaPlaylist}
											<a class="pill banned" href="/parent/c/{data.channel.id}?tab=playlists">
												Playlist: {v.bannedPlaylists[0]}{v.bannedPlaylists.length > 1
													? ` +${v.bannedPlaylists.length - 1}`
													: ''}
											</a>
										{/if}
									</span>
								</span>
								<div class="row-actions">
									{#if v.bannedAt || !viaPlaylist}
										<form
											method="POST"
											action={videoActionUrl(v.bannedAt ? 'unbanVideo' : 'banVideo')}
											use:enhance={videoAction(v.id, !v.bannedAt)}
										>
											<button
												class="btn small"
												class:danger={!directBanned}
												name="id"
												value={v.id}
												disabled={busy}
											>
												{busy ? '…' : directBanned ? 'Unban' : 'Ban'}
											</button>
										</form>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
					{#if data.more}
						<p class="more">
							<a
								class="btn"
								href={moreHref}
								data-sveltekit-reset="false"
								data-sveltekit-replacestate
							>
								More videos
							</a>
						</p>
					{/if}
				{:else if data.q}
					<p class="empty-inline muted">
						No videos matching “{data.q}”.
						<a
							href={data.show !== 'all'
								? `/parent/c/${data.channel.id}?show=${data.show}`
								: `/parent/c/${data.channel.id}`}
						>
							Clear search
						</a>
					</p>
				{:else if data.show === 'banned'}
					<p class="empty-inline muted">No banned videos on {data.channel.title}.</p>
				{:else}
					<p class="empty-inline muted">No videos yet for {data.channel.title}.</p>
				{/if}
			</div>
		</section>
	{/if}
</main>

<style>
	.topbar-inner,
	.page {
		max-width: 860px;
	}
	.topbar-inner {
		flex-wrap: wrap;
		justify-content: space-between;
		row-gap: 10px;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		flex: 1 1 220px;
	}
	h1 {
		flex: 1;
		min-width: 0;
		font-size: clamp(19px, 3vw, 24px);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.view-link {
		flex: none;
	}
	.controls {
		display: flex;
		align-items: center;
		gap: 10px;
		flex: 1 1 100%;
		justify-content: space-between;
		min-width: 0;
	}
	.tabs {
		display: inline-flex;
		gap: 6px;
		flex: none;
	}
	.tab {
		display: inline-flex;
		align-items: center;
		height: 36px;
		padding: 0 14px;
		font-size: 13.5px;
		font-weight: 600;
		text-decoration: none;
		color: var(--muted);
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 999px;
		transition:
			background-color 0.15s ease,
			color 0.15s ease,
			border-color 0.15s ease;
	}
	.tab:hover {
		color: var(--text);
		border-color: var(--border-strong);
	}
	.tab.active {
		background: var(--accent-btn);
		color: var(--accent-text);
		border-color: transparent;
	}
	.search-wrap {
		flex: 1 1 200px;
		max-width: 300px;
		min-width: 0;
	}
	@media (max-width: 560px) {
		.search-wrap {
			max-width: none;
		}
	}
	.page {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.banner {
		margin: 0;
	}
	.notice {
		padding: 10px 14px;
		color: var(--success);
		background: rgb(52 211 153 / 0.12);
		border: 1px solid rgb(52 211 153 / 0.28);
		border-radius: var(--radius-sm);
		font-size: 14px;
	}
	.notice.warn {
		color: #fbbf24;
		background: rgb(251 191 36 / 0.12);
		border-color: rgb(251 191 36 / 0.3);
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 34px;
		padding: 0 13px;
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
		color: var(--muted);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 999px;
	}
	.chip span {
		font-weight: 500;
		opacity: 0.8;
	}
	.chip:hover {
		color: var(--text);
		border-color: var(--border-strong);
	}
	.chip.active {
		color: var(--text);
		background: var(--surface-2);
		border-color: var(--border-strong);
	}
	.bulk-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-height: 54px;
	}
	.check-all {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		cursor: pointer;
		font-size: 14px;
		font-weight: 600;
		user-select: none;
	}
	.check-all input,
	.row-check input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--accent);
		cursor: pointer;
	}
	.bulk-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.rows li {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 0;
		border-top: 1px solid var(--border);
	}
	.rows li:first-child {
		border-top: 0;
		padding-top: 2px;
	}
	.rows li:last-child {
		padding-bottom: 2px;
	}
	.rows li.is-banned .mini-thumb img,
	.rows li.is-banned .info strong {
		opacity: 0.52;
	}
	.row-check {
		display: grid;
		place-items: center;
		flex: none;
		width: 18px;
		height: 44px;
		cursor: pointer;
	}
	.mini-thumb {
		position: relative;
		flex: none;
		width: 88px;
		aspect-ratio: 16 / 9;
		border-radius: 8px;
		overflow: hidden;
		background: var(--surface-2);
		display: grid;
		place-items: center;
		color: var(--muted);
	}
	.mini-thumb img {
		position: absolute;
		top: 50%;
		left: 0;
		width: 100%;
		aspect-ratio: 4 / 3;
		transform: translateY(-50%);
		object-fit: cover;
	}
	.info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.info strong {
		font-size: 14.5px;
		line-height: 1.3;
		color: var(--text);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.sub {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		font-size: 12.5px;
		color: var(--muted);
	}
	.pill {
		display: inline-flex;
		align-items: center;
		padding: 1px 8px;
		border-radius: 999px;
		font-size: 11.5px;
		font-weight: 600;
		text-decoration: none;
	}
	.pill.banned {
		color: var(--danger);
		background: var(--danger-soft);
		border: 1px solid rgb(255 92 108 / 0.28);
	}
	.pill.warn {
		color: #fbbf24;
		background: rgb(251 191 36 / 0.14);
		border: 1px solid rgb(251 191 36 / 0.3);
	}
	.row-actions {
		display: flex;
		flex: none;
		gap: 8px;
	}
	.row-actions form {
		margin: 0;
	}
	.empty-inline {
		margin: 4px 0;
		font-size: 14px;
	}
	.empty-inline a {
		color: var(--accent);
	}
	@media (max-width: 520px) {
		.mini-thumb {
			width: 64px;
		}
		.rows li {
			gap: 10px;
		}
		.row-actions .btn {
			padding: 7px 12px;
		}
		.row-actions {
			flex-direction: column;
			align-items: flex-end;
			gap: 6px;
		}
	}
</style>
