<script lang="ts">
	import { navigating, page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import BackIcon from '#lib/components/BackIcon.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import VideoCard from '#lib/components/VideoCard.svelte';
	import { onMount } from 'svelte';
	import { allPositions } from '#lib/positions.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	// Part-watched videos get a bar: where they were left, on this device.
	let positions = $state<Record<string, number>>({});
	onMount(() => (positions = allPositions()));

	// Light up the tapped tab immediately while the server loads.
	const activeTab = $derived(
		(navigating.to?.url ?? page.url).searchParams.get('tab') === 'playlists'
			? 'playlists'
			: 'videos'
	);
	const moreHref = $derived(
		data.q ? `?q=${encodeURIComponent(data.q)}&n=${data.next}` : `?n=${data.next}`
	);
</script>

<svelte:head>
	<title>{data.channel.title} · Tube</title>
</svelte:head>

<header class="topbar">
	<div class="topbar-inner">
		<div class="who">
			<a class="back" href="/" aria-label="All channels"><BackIcon /></a>
			<Avatar src={data.channel.avatar} title={data.channel.title} size={42} />
			<h1>{data.channel.title}</h1>
		</div>
		<div class="controls">
			<nav class="tabs" aria-label="Channel views">
				<a class="tab" class:active={activeTab === 'videos'} href="/c/{data.channel.id}">Videos</a>
				<a
					class="tab"
					class:active={activeTab === 'playlists'}
					href="/c/{data.channel.id}?tab=playlists"
				>
					Playlists
				</a>
			</nav>
			<div class="search-wrap">
				<SearchBar
					value={data.q}
					params={data.tab === 'playlists' ? { tab: 'playlists' } : {}}
					placeholder="Search…"
					label={data.tab === 'playlists'
						? `Search ${data.channel.title} playlists`
						: `Search ${data.channel.title}`}
				/>
			</div>
		</div>
	</div>
</header>

<main class="page">
	{#if data.tab === 'playlists'}
		{#if data.playlists.length}
			<ul class="videos playlists">
				{#each data.playlists as p (p.id)}
					<li class="stack">
						<a class="card" href="/c/{data.channel.id}/p/{p.id}">
							<span class="thumb">
								{#if p.thumb}
									<img src={p.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" />
								{:else}
									<span class="placeholder" aria-hidden="true">
										<svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor">
											<path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h10v2H4zm13 0 5 3-5 3v-6z" />
										</svg>
									</span>
								{/if}
								<span class="badge">
									<svg
										width="12"
										height="12"
										viewBox="0 0 16 16"
										fill="currentColor"
										aria-hidden="true"
									>
										<path d="M2 3h12v2H2zm0 4h12v2H2zm0 4h8v2H2z" />
									</svg>
									{p.count} video{p.count === 1 ? '' : 's'}
								</span>
							</span>
							<span class="meta">
								<span class="title">{p.title}</span>
							</span>
						</a>
					</li>
				{/each}
			</ul>
		{:else if data.q}
			<div class="empty">
				<h2>Nothing for “{data.q}”</h2>
				<p class="muted">No playlists on {data.channel.title} match that.</p>
				<p><a class="btn" href="/c/{data.channel.id}?tab=playlists">Show all playlists</a></p>
			</div>
		{:else}
			<div class="empty">
				<h2>No playlists</h2>
				<p class="muted">{data.channel.title} doesn’t have any playlists yet.</p>
				<p><a class="btn" href="/c/{data.channel.id}">Back to videos</a></p>
			</div>
		{/if}
	{:else if data.videos.length}
		<ul class="videos">
			{#each data.videos as v (v.id)}
				<li>
					<VideoCard id={v.id} title={v.title} seconds={v.seconds} position={positions[v.id]} />
				</li>
			{/each}
		</ul>
		{#if data.more}
			<p class="more">
				<a class="btn" href={moreHref} data-sveltekit-reset="false" data-sveltekit-replacestate>
					More videos
				</a>
			</p>
		{/if}
	{:else if data.q}
		<div class="empty">
			<h2>Nothing for “{data.q}”</h2>
			<p class="muted">No videos on {data.channel.title} match that.</p>
			<p><a class="btn" href="/c/{data.channel.id}">Show all videos</a></p>
		</div>
	{:else}
		<div class="empty">
			<h2>No videos yet</h2>
			<p class="muted">Downloading the list… try again in a bit.</p>
		</div>
	{/if}
</main>

<style>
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
		flex: 1 1 200px;
	}
	.controls {
		display: flex;
		align-items: center;
		gap: 10px;
		flex: 1 1 340px;
		justify-content: flex-end;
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
		max-width: 280px;
		min-width: 0;
	}
	@media (max-width: 640px) {
		.controls {
			flex: 1 1 100%;
			justify-content: space-between;
		}
		.search-wrap {
			max-width: none;
		}
	}
	h1 {
		min-width: 0;
		font-size: clamp(20px, 3.2vw, 26px);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* Stacked-card top edge for playlists. */
	.stack {
		position: relative;
		padding-top: 7px;
	}
	.stack::before {
		content: '';
		position: absolute;
		top: 0;
		left: 14px;
		right: 14px;
		height: 12px;
		border-radius: 10px 10px 0 0;
		background: var(--surface-2);
		border: 1px solid var(--border);
	}
	.playlists .card {
		position: relative;
	}
	.thumb {
		position: relative;
		display: block;
		aspect-ratio: 16 / 9;
		background: var(--surface-2);
		overflow: hidden;
	}
	.thumb img {
		position: absolute;
		top: 50%;
		width: 100%;
		aspect-ratio: 4 / 3;
		transform: translateY(-50%);
	}
	.placeholder {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		color: var(--muted);
	}
	.badge {
		position: absolute;
		right: 8px;
		bottom: 8px;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 8px;
		font-size: 12px;
		font-weight: 700;
		color: #fff;
		background: rgb(0 0 0 / 0.8);
		border-radius: 6px;
	}
	.meta {
		padding: 11px 13px 13px;
	}
	.title {
		font-size: 14px;
		font-weight: 600;
		line-height: 1.35;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
</style>
