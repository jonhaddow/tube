<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import BackIcon from '#lib/components/BackIcon.svelte';
	import VideoCard from '#lib/components/VideoCard.svelte';
	import { onMount } from 'svelte';
	import { allPositions } from '#lib/positions.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	// Part-watched videos get a bar: where they were left, on this device.
	let positions = $state<Record<string, number>>({});
	onMount(() => (positions = allPositions()));
</script>

<svelte:head>
	<title>{data.channel.title} · Tube</title>
</svelte:head>

<main class="page">
	<header>
		<a class="back" href="/" aria-label="All channels"><BackIcon /></a>
		<Avatar src={data.channel.avatar} title={data.channel.title} size={64} />
		<h1><span class="path">&gt; </span>{data.channel.title}</h1>
	</header>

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
				<a
					class="btn"
					href="?n={data.next}"
					data-sveltekit-reset="false"
					data-sveltekit-replacestate
				>
					More videos
				</a>
			</p>
		{/if}
	{:else}
		<div class="empty">
			<h2>No videos yet</h2>
			<p class="muted">Downloading the list… try again in a bit.</p>
		</div>
	{/if}
</main>

<style>
	header {
		display: flex;
		align-items: center;
		gap: 14px;
		margin: 4px 0 28px;
	}
	h1 {
		font-size: clamp(36px, 6vw, 56px);
		overflow-wrap: anywhere;
	}
	.path {
		margin-right: 0.3em;
		color: var(--green-dim);
	}
	.videos {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
		gap: 22px 18px;
	}
	.more {
		margin: 32px 0 0;
		text-align: center;
	}
</style>
