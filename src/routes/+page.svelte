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

<header class="topbar">
	<div class="topbar-inner">
		<h1><Wordmark size={26} /></h1>
		<span class="count">
			{data.channels.length} channel{data.channels.length === 1 ? '' : 's'}
		</span>
	</div>
</header>

<main class="page">
	{#if watched.length}
		<section class="history" aria-labelledby="watched">
			<div class="sec-head">
				<h2 id="watched">Continue watching</h2>
				<span class="muted">This device</span>
			</div>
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
		<section aria-labelledby="channels-heading">
			<div class="sec-head">
				<h2 id="channels-heading">Channels</h2>
			</div>
			<ul class="channels">
				{#each data.channels as c (c.id)}
					<li>
						<a href="/c/{c.id}">
							<Avatar src={c.avatar} title={c.title} size={104} />
							<span class="name">{c.title}</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		<div class="empty">
			<h2>No channels yet</h2>
			<p class="muted">Ask a grown-up to add some.</p>
		</div>
	{/if}

	<footer><a href="/parent">Grown-ups</a></footer>
</main>

<style>
	.topbar-inner {
		justify-content: space-between;
	}
	.count {
		font-size: 13px;
		font-weight: 500;
		color: var(--muted);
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
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		height: 100%;
		padding: 18px 12px 16px;
		text-decoration: none;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		transition:
			border-color 0.15s ease,
			transform 0.15s ease;
	}
	.channels a:hover {
		border-color: var(--border-strong);
		transform: translateY(-2px);
	}
	.channels a:active {
		transform: scale(0.98);
	}
	.channels a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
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
