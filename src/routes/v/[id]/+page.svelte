<script lang="ts">
	import { goto } from '$app/navigation';
	import Avatar from '#lib/components/Avatar.svelte';
	import BackIcon from '#lib/components/BackIcon.svelte';
	import Player from '#lib/components/Player.svelte';
	import { addToHistory } from '#lib/history.ts';
	import { publishedDate } from '#lib/time.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	// Into this device's history, for the home page's Continue watching row.
	$effect(() => addToHistory(data.video));
	const date = $derived(publishedDate(data.video.publishedAt));
	const backUrl = $derived(
		data.playlist
			? `/c/${data.playlist.channelId}/p/${data.playlist.id}`
			: `/c/${data.video.channelId}`
	);
	const backLabel = $derived(
		data.playlist ? `Back to ${data.playlist.title}` : `Back to ${data.video.channelTitle}`
	);
</script>

<svelte:head>
	<title>{data.video.title} · Tube</title>
</svelte:head>

<header class="topbar">
	<div class="topbar-inner">
		<a class="back" href={backUrl} aria-label={backLabel}>
			<BackIcon />
		</a>
		<Avatar src={data.video.avatar} title={data.video.channelTitle} size={40} />
		<div class="meta">
			<h1>{data.video.title}</h1>
			<p class="muted">
				<span class="channel">{data.video.channelTitle}</span>{#if date}
					<span aria-hidden="true">·</span>
					<time datetime={data.video.publishedAt}>{date}</time>
				{/if}
			</p>
		</div>
	</div>
</header>

<main class="page">
	{#key data.video.id}
		<!-- No autoplay of the next one: when it ends, back to the playlist or channel. -->
		<Player
			id={data.video.id}
			title={data.video.title}
			onended={() => goto(backUrl, { replaceState: true })}
		/>
	{/key}
</main>

<style>
	.topbar-inner,
	.page {
		max-width: 1100px;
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
		display: flex;
		align-items: center;
		gap: 5px;
		margin: 2px 0 0;
		font-size: 12.5px;
		white-space: nowrap;
		overflow: hidden;
	}
	.meta .channel {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.meta time {
		flex: none;
	}
</style>
