<script lang="ts">
	// A channel's circular picture; its first letter if it has none.
	let { src, title, size = 96 }: { src: string | null; title: string; size?: number } = $props();
</script>

<span class="avatar" style:width="{size}px" style:height="{size}px">
	{#if src}
		<img {src} alt="" referrerpolicy="no-referrer" loading="lazy" />
	{:else}
		<span style:font-size="{size * 0.42}px">{title.slice(0, 1).toUpperCase()}</span>
	{/if}
</span>

<style>
	.avatar {
		display: grid;
		place-items: center;
		flex: none;
		background: linear-gradient(135deg, var(--surface-2), var(--surface));
		border: 1px solid var(--border);
		border-radius: 50%;
		overflow: hidden;
		font-weight: 700;
		color: var(--text);
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
