<script lang="ts">
	import { goto } from '$app/navigation';
	import Avatar from '#lib/components/Avatar.svelte';
	import BackIcon from '#lib/components/BackIcon.svelte';
	import Player from '#lib/components/Player.svelte';
	import { addToHistory } from '#lib/history.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	// Into this device's history, for the home page's Continue watching row.
	$effect(() => addToHistory(data.video));
	const channelUrl = $derived(`/c/${data.video.channelId}`);
</script>

<svelte:head>
	<title>{data.video.title} · Tube</title>
</svelte:head>

<div class="watch">
	<header class="topbar">
		<div class="topbar-inner">
			<a class="back" href={channelUrl} aria-label="Back to {data.video.channelTitle}">
				<BackIcon />
			</a>
			<Avatar src={data.video.avatar} title={data.video.channelTitle} size={40} />
			<div class="meta">
				<h1>{data.video.title}</h1>
				<p class="muted">{data.video.channelTitle}</p>
			</div>
		</div>
	</header>

	<main class="page">
		{#key data.video.id}
			<!-- No autoplay of the next one: when it ends, back to the channel. -->
			<Player
				id={data.video.id}
				title={data.video.title}
				onended={() => goto(channelUrl, { replaceState: true })}
			/>
		{/key}
	</main>
</div>

<style>
	.watch {
		--page-max: 1100px;
	}
	.meta {
		min-width: 0;
	}
	h1 {
		font-weight: 600;
		font-size: 16px;
		line-height: 1.25;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.meta p {
		margin: 2px 0 0;
		font-size: 12.5px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
