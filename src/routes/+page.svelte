<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import VideoCard from '#lib/components/VideoCard.svelte';
	import Wordmark from '#lib/components/Wordmark.svelte';
	import { onMount } from 'svelte';
	import { history, type Watched } from '#lib/history.ts';
	import { allPositions } from '#lib/positions.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();

	// Watched on this device, newest first. Not from channels since removed: those won't play.
	let watched = $state<Watched[]>([]);
	let positions = $state<Record<string, number>>({});
	onMount(() => {
		const allowed = new Set(data.channels.map((c) => c.id));
		watched = history().filter((v) => allowed.has(v.channelId));
		positions = allPositions();
	});
</script>

<svelte:head>
	<title>Tube</title>
</svelte:head>

<main class="page">
	<header>
		<h1><Wordmark size={64} /></h1>
		<p class="muted">
			// {data.channels.length} channel{data.channels.length === 1 ? '' : 's'} online
		</p>
	</header>

	{#if watched.length}
		<section class="history" aria-labelledby="watched">
			<h2 id="watched">&gt; watched</h2>
			<ul>
				{#each watched as v (v.id)}
					<li>
						<VideoCard id={v.id} title={v.title} seconds={v.seconds} position={positions[v.id]} />
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.channels.length}
		<ul class="channels">
			{#each data.channels as c (c.id)}
				<li>
					<a href="/c/{c.id}">
						<Avatar src={c.avatar} title={c.title} size={150} />
						<span class="name">{c.title}</span>
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<div class="empty">
			<h2>No channels yet</h2>
			<p class="muted">Ask a grown-up to add some.</p>
		</div>
	{/if}

	<footer><a href="/parent">grown-ups</a></footer>
</main>

<style>
	header {
		margin: 4px 0 32px;
	}
	header p {
		margin: 6px 0 0;
	}
	/* One row that scrolls sideways, so the channels stay near the top. */
	.history {
		margin: 0 0 36px;
	}
	.history h2 {
		margin: 0 0 12px;
		font-size: 32px;
	}
	.history ul {
		list-style: none;
		margin: 0;
		padding: 4px 0 8px;
		display: flex;
		gap: 16px;
		overflow-x: auto;
		scroll-snap-type: x proximity;
	}
	.history li {
		flex: none;
		width: 240px;
		scroll-snap-align: start;
	}
	@media (max-width: 480px) {
		.history li {
			width: 70vw;
		}
	}
	.channels {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
		gap: 28px 20px;
	}
	.channels a {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 10px;
		text-decoration: none;
		border: 1px solid transparent;
		border-radius: 2px;
	}
	.channels a:active,
	.channels a:hover {
		border-color: var(--green);
		box-shadow: var(--glow);
	}
	/* Two a row on phones: the pictures shrink to fit. */
	@media (max-width: 480px) {
		.channels {
			grid-template-columns: 1fr 1fr;
			gap: 20px 12px;
		}
		.channels :global(.avatar) {
			width: 100% !important;
			height: auto !important;
			aspect-ratio: 1;
		}
	}
	.name {
		max-width: 100%;
		font-size: 14px;
		font-weight: 600;
		text-align: center;
		overflow-wrap: anywhere;
	}
	footer {
		margin-top: 64px;
		text-align: center;
		font-size: 13px;
	}
	footer a {
		color: var(--muted);
	}
</style>
