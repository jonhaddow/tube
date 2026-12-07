<script lang="ts">
	import { clock } from '#lib/time.ts';

	// A video's thumbnail and title, linking to the player. `position` is where it
	// was left on this device, shown as a bar.
	let {
		id,
		title,
		seconds,
		position,
		channel,
		href = `/v/${id}`
	}: {
		id: string;
		title: string;
		seconds: number;
		position?: number;
		channel?: string;
		href?: string;
	} = $props();
</script>

<a class="card" {href}>
	<span class="thumb">
		<img
			src="https://i.ytimg.com/vi/{id}/hqdefault.jpg"
			alt=""
			loading="lazy"
			referrerpolicy="no-referrer"
		/>
		<span class="length">{clock(seconds)}</span>
		{#if position && seconds}
			<span class="track">
				<span class="watched" style:width="{Math.min(100, (position / seconds) * 100)}%"></span>
			</span>
		{/if}
	</span>
	<span class="meta">
		<span class="title">{title}</span>
		{#if channel}<span class="channel">{channel}</span>{/if}
	</span>
</a>

<style>
	.thumb {
		position: relative;
		display: block;
		aspect-ratio: 16 / 9;
		background: #000;
		overflow: hidden;
	}
	/* hqdefault is 4:3 with black bars above and below: centred in 16:9, they're cut off. */
	.thumb img {
		position: absolute;
		top: 50%;
		width: 100%;
		aspect-ratio: 4 / 3;
		transform: translateY(-50%);
	}
	.length {
		position: absolute;
		right: 8px;
		bottom: 8px;
		padding: 2px 7px;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.01em;
		color: #fff;
		background: rgb(0 0 0 / 0.78);
		border-radius: 6px;
	}
	.track {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 4px;
		background: rgb(255 255 255 / 0.24);
	}
	.watched {
		display: block;
		height: 100%;
		background: var(--accent);
	}
	.meta {
		display: flex;
		flex-direction: column;
		gap: 4px;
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
	.channel {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
