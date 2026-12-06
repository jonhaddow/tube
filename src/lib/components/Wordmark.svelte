<script lang="ts">
	// Channel-stack play mark + wordmark for Tube.
	let { size = 28 }: { size?: number } = $props();
</script>

<span class="mark" style:font-size="{size}px">
	<svg class="badge" viewBox="0 0 36 36" aria-hidden="true">
		<rect x="8" y="3" width="20" height="14" rx="4" fill="#38bdf8" />
		<rect x="5" y="7" width="26" height="16" rx="4.5" fill="#fbbf24" />
		<rect x="2" y="11" width="32" height="22" rx="6" fill="var(--accent)" />
		<path d="M15 17.2 L23.5 22 L15 26.8 Z" fill="var(--accent-text)" />
	</svg>
	Tube
</span>

<style>
	.mark {
		display: inline-flex;
		align-items: center;
		gap: 0.34em;
		font-weight: 800;
		letter-spacing: -0.03em;
		line-height: 1;
		color: var(--text);
	}
	.badge {
		width: 1.2em;
		height: 1.2em;
		flex: none;
		display: block;
	}
</style>
