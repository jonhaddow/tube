<script lang="ts">
	import { clock } from '#lib/time.ts';

	// A video's thumbnail and title, linking to the player. `position` is where it
	// was left on this device, shown as a bar.
	let {
		id,
		title,
		seconds,
		position
	}: { id: string; title: string; seconds: number; position?: number } = $props();
</script>

<a class="card" href="/v/{id}">
	<span class="thumb">
		<img
			src="https://i.ytimg.com/vi/{id}/hqdefault.jpg"
			alt=""
			loading="lazy"
			referrerpolicy="no-referrer"
		/>
		<span class="length">{clock(seconds)}</span>
		{#if position && seconds}
			<span class="watched" style:width="{Math.min(100, (position / seconds) * 100)}%"></span>
		{/if}
	</span>
	<span class="title"><span>{title}</span></span>
</a>

<style>
	.card {
		display: flex;
		flex-direction: column;
		height: 100%;
		text-decoration: none;
		background: var(--panel);
		border: var(--line);
		border-radius: 2px;
		overflow: hidden;
	}
	.card:active,
	.card:hover {
		border-color: var(--green);
		box-shadow: var(--glow);
	}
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
		right: 6px;
		bottom: 6px;
		padding: 1px 6px;
		font-size: 13px;
		font-weight: 700;
		color: var(--amber);
		background: rgb(0 0 0 / 0.8);
		border-radius: 2px;
	}
	.watched {
		position: absolute;
		left: 0;
		bottom: 0;
		height: 4px;
		background: var(--green);
		box-shadow: var(--glow);
	}
	.title {
		padding: 10px 12px 12px;
		font-size: 14px;
		font-weight: 500;
	}
	.title span {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
</style>
