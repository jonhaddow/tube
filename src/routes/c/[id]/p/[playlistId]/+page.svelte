<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import BackIcon from '#lib/components/BackIcon.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import VideoCard from '#lib/components/VideoCard.svelte';
	import { onMount } from 'svelte';
	import { allPositions } from '#lib/positions.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();

	let positions = $state<Record<string, number>>({});
	onMount(() => (positions = allPositions()));

	const moreHref = $derived(
		data.q ? `?q=${encodeURIComponent(data.q)}&n=${data.next}` : `?n=${data.next}`
	);
</script>

<svelte:head>
	<title>{data.playlist.title} · {data.playlist.channelTitle} · Tube</title>
</svelte:head>

<header class="topbar">
	<div class="topbar-inner">
		<div class="who">
			<a
				class="back"
				href="/c/{data.playlist.channelId}?tab=playlists"
				aria-label="Back to {data.playlist.channelTitle} playlists"
			>
				<BackIcon />
			</a>
			<Avatar src={data.playlist.avatar} title={data.playlist.channelTitle} size={42} />
			<div class="heading">
				<h1>{data.playlist.title}</h1>
				<p class="muted">{data.playlist.channelTitle}</p>
			</div>
		</div>
		<div class="search-wrap">
			<SearchBar
				value={data.q}
				placeholder="Search playlist…"
				label="Search {data.playlist.title}"
			/>
		</div>
	</div>
</header>

<main class="page">
	{#if data.videos.length}
		<ul class="videos">
			{#each data.videos as v (v.id)}
				<li>
					<VideoCard
						id={v.id}
						title={v.title}
						seconds={v.seconds}
						publishedAt={v.publishedAt}
						position={positions[v.id]}
						href="/v/{v.id}?p={encodeURIComponent(data.playlist.id)}"
					/>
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
			<p class="muted">No videos in this playlist match that.</p>
			<p>
				<a class="btn" href="/c/{data.playlist.channelId}/p/{data.playlist.id}">Show all videos</a>
			</p>
		</div>
	{:else}
		<div class="empty">
			<h2>No videos yet</h2>
			<p class="muted">
				{data.playlist.fetchingOlder
					? 'Still loading older videos for this channel… try again in a bit.'
					: 'None of the videos in this playlist can be played here.'}
			</p>
			<p><a class="btn" href="/c/{data.playlist.channelId}?tab=playlists">Back to playlists</a></p>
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
		flex: 1 1 220px;
	}
	.heading {
		min-width: 0;
	}
	.heading p {
		margin: 2px 0 0;
		font-size: 12.5px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.search-wrap {
		flex: 0 1 300px;
		min-width: 200px;
	}
	@media (max-width: 560px) {
		.search-wrap {
			flex: 1 1 100%;
		}
	}
	h1 {
		min-width: 0;
		font-size: clamp(18px, 3vw, 24px);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
