<script lang="ts">
	// Clean play-badge wordmark for Tube.
	let { size = 28 }: { size?: number } = $props();
</script>

<span class="mark" style:font-size="{size}px" aria-label="Tube">
	<span class="badge" aria-hidden="true">
		<svg viewBox="0 0 16 16" fill="currentColor">
			<path d="M4.5 3.2L13 8l-8.5 4.8V3.2z" />
		</svg>
	</span>
	<span aria-hidden="true">Tube</span>
</span>

<style>
	.mark {
		display: inline-flex;
		align-items: center;
		gap: 0.36em;
		font-weight: 800;
		letter-spacing: -0.03em;
		line-height: 1;
		color: var(--text);
	}
	.badge {
		display: grid;
		place-items: center;
		width: 1.15em;
		height: 1.15em;
		border-radius: 0.3em;
		background: var(--accent);
		color: var(--accent-text);
		flex: none;
	}
	.badge svg {
		width: 0.56em;
		height: 0.56em;
	}
</style>
