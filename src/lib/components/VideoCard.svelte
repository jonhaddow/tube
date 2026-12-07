<script lang="ts">
	import { clock, publishedDate } from '#lib/time.ts';

	// A video's thumbnail and title, linking to the player. `position` is where it
	// was left on this device, shown as a bar.
	let {
		id,
		title,
		seconds,
		publishedAt,
		position,
		channel,
		href = `/v/${id}`
	}: {
		id: string;
		title: string;
		seconds: number;
		publishedAt?: string;
		position?: number;
		channel?: string;
		href?: string;
	} = $props();

	const date = $derived(publishedAt ? publishedDate(publishedAt) : '');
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
		{#if channel || date}
			<span class="sub">
				{#if channel}<span>{channel}</span>{/if}
				{#if channel && date}<span aria-hidden="true">·</span>{/if}
				{#if date}<time datetime={publishedAt}>{date}</time>{/if}
			</span>
		{/if}
	</span>
</a>

<style>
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
	.sub {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sub span:first-child {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sub time {
		flex: none;
	}
</style>
