<script lang="ts">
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
		<div class="search-wrap">
			<SearchBar
				value={data.q}
				placeholder="Search {data.channel.title}…"
				label="Search {data.channel.title}"
			/>
		</div>
	</div>
</header>

<main class="page">
	{#if data.videos.length}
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
	}
	.who {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		flex: 1 1 220px;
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
		font-size: clamp(20px, 3.2vw, 26px);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.videos {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(248px, 1fr));
		gap: 20px 18px;
	}
	.more {
		margin: 32px 0 0;
		text-align: center;
	}
</style>
