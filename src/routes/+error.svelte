<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head>
	<title>Oops · Tube</title>
</svelte:head>

<main class="page">
	<div class="empty">
		<span class="status">{page.status}</span>
		<h2>{page.status === 404 ? 'Nothing here' : 'Something went wrong'}</h2>
		<p class="muted">
			{page.status === 404
				? 'That page doesn’t exist or isn’t available.'
				: 'Please try again in a moment.'}
		</p>
		<p><a class="btn go" href="/">Back to the channels</a></p>
	</div>
</main>

<style>
	.status {
		display: inline-block;
		margin-bottom: 12px;
		padding: 4px 10px;
		border-radius: 999px;
		font-size: 13px;
		font-weight: 700;
		color: var(--accent);
		background: var(--accent-soft);
	}
</style>
