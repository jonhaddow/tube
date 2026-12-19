<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import VideoCard from '#lib/components/VideoCard.svelte';
	import Wordmark from '#lib/components/Wordmark.svelte';
	import { onMount } from 'svelte';
	import { history, type Watched } from '#lib/history.ts';
	import { allPositions } from '#lib/positions.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();

	// Watched on this device, newest first. Drop removed channels right away, then banned/deleted videos.
	let watched = $state<Watched[]>([]);
	let positions = $state<Record<string, number>>({});
	onMount(() => {
		const allowedChannels = new Set(data.channels.map((c) => c.id));
		const initial = history().filter((v) => allowedChannels.has(v.channelId));
		watched = initial;
		positions = allPositions();
		if (!initial.length) return;
		const ids = initial.map((v) => v.id).join(',');
		fetch(`/api/allowed?ids=${encodeURIComponent(ids)}`)
			.then((r) => (r.ok ? (r.json() as Promise<{ allowed: string[] }>) : null))
			.then((body) => {
				if (!body) return;
				const ok = new Set(body.allowed);
				watched = watched.filter((v) => ok.has(v.id));
			})
			.catch(() => {});
	});
</script>

<svelte:head>
	<title>{data.q ? `${data.q} · Tube` : 'Tube'}</title>
</svelte:head>

{#snippet channelList(channels: typeof data.channels)}
	<ul class="channels">
		{#each channels as c (c.id)}
			<li>
				<a class="card" href="/c/{c.id}">
					<Avatar src={c.avatar} title={c.title} size={104} />
					<span class="name">{c.title}</span>
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

<header class="topbar">
	<div class="topbar-inner">
		<h1>
			{#if data.q}
				<a class="brand" href="/"><Wordmark size={26} /></a>
			{:else}
				<Wordmark size={26} />
			{/if}
		</h1>
		{#if data.channels.length}
			<div class="search-wrap">
				<SearchBar
					value={data.q}
					placeholder="Search channels & videos…"
					label="Search channels and videos"
				/>
			</div>
		{/if}
	</div>
</header>

<main class="page">
	{#if data.results}
		{#if data.results.channels.length}
			<section class="group" aria-labelledby="found-channels">
				<div class="sec-head">
					<h2 id="found-channels">Channels</h2>
				</div>
				{@render channelList(data.results.channels)}
			</section>
		{/if}

		{#if data.results.videos.length}
			<section class="group" aria-labelledby="found-videos">
				<div class="sec-head">
					<h2 id="found-videos">Videos</h2>
				</div>
				<ul class="videos">
					{#each data.results.videos as v (v.id)}
						<li>
							<VideoCard
								id={v.id}
								title={v.title}
								seconds={v.seconds}
								publishedAt={v.publishedAt}
								position={positions[v.id]}
								channel={v.channelTitle}
							/>
						</li>
					{/each}
				</ul>
				{#if data.results.more}
					<p class="more">
						<a
							class="btn"
							href="?q={encodeURIComponent(data.q)}&n={data.next}"
							data-sveltekit-reset="false"
							data-sveltekit-replacestate
						>
							More videos
						</a>
					</p>
				{/if}
			</section>
		{/if}

		{#if !data.results.channels.length && !data.results.videos.length}
			<div class="empty">
				<h2>Nothing for “{data.q}”</h2>
				<p class="muted">Try a different word or pick a channel.</p>
				<p><a class="btn" href="/">Back to all channels</a></p>
			</div>
		{/if}
	{:else}
		{#if watched.length}
			<section class="history" aria-labelledby="watched">
				<div class="sec-head">
					<h2 id="watched">Continue watching</h2>
					<span class="muted">This device</span>
				</div>
				<ul>
					{#each watched as v (v.id)}
						<li>
							<VideoCard
								id={v.id}
								title={v.title}
								seconds={v.seconds}
								publishedAt={v.publishedAt}
								position={positions[v.id]}
							/>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if data.channels.length}
			<section aria-labelledby="channels-heading">
				<div class="sec-head">
					<h2 id="channels-heading">Channels</h2>
					<span class="muted">
						{data.channels.length} channel{data.channels.length === 1 ? '' : 's'}
					</span>
				</div>
				{@render channelList(data.channels)}
			</section>
		{:else}
			<div class="empty">
				<h2>No channels yet</h2>
				<p class="muted">Ask a grown-up to add some.</p>
			</div>
		{/if}
	{/if}

	<footer><a href="/parent">Grown-ups</a></footer>
</main>

<style>
	.topbar-inner {
		gap: 14px;
	}
	.brand {
		display: inline-flex;
		text-decoration: none;
	}
	.search-wrap {
		flex: 1;
		min-width: 0;
		max-width: 440px;
		margin-left: auto;
	}
	.sec-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 14px;
	}
	.sec-head h2 {
		font-size: 20px;
	}
	.sec-head .muted {
		font-size: 13px;
	}
	.group {
		margin-bottom: 34px;
	}
	.group:last-of-type {
		margin-bottom: 0;
	}
	/* One row that scrolls sideways, so the channels stay near the top. */
	.history {
		margin: 0 0 34px;
	}
	.history ul {
		list-style: none;
		margin: 0;
		padding: 2px 0 8px;
		display: flex;
		gap: 16px;
		overflow-x: auto;
		scroll-snap-type: x proximity;
	}
	.history li {
		flex: none;
		width: 248px;
		scroll-snap-align: start;
	}
	@media (max-width: 480px) {
		.history li {
			width: 72vw;
		}
	}
	.channels {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
		gap: 16px;
	}
	.channels a {
		align-items: center;
		gap: 12px;
		padding: 18px 12px 16px;
	}
	@media (max-width: 480px) {
		.channels {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 12px;
		}
		.channels a {
			padding: 16px 10px 14px;
		}
		.channels :global(.avatar) {
			width: 84px !important;
			height: 84px !important;
		}
	}
	.name {
		max-width: 100%;
		font-size: 14px;
		font-weight: 600;
		text-align: center;
		line-height: 1.25;
		overflow-wrap: anywhere;
	}
	footer {
		margin-top: 56px;
		text-align: center;
		font-size: 13px;
	}
	footer a {
		color: var(--muted);
		text-decoration: none;
		padding: 6px 12px;
		border-radius: 999px;
	}
	footer a:hover {
		color: var(--text);
	}
</style>
