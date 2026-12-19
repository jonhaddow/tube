<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import Avatar from '#lib/components/Avatar.svelte';
	import BackIcon from '#lib/components/BackIcon.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	let busy = $state(false);

	function summary(c: (typeof data.channels)[number]) {
		const base = `${c.videos} videos${c.fetchingOlder ? ', fetching older ones…' : ''}`;
		const banned = [
			c.bannedVideos ? `${c.bannedVideos} banned` : '',
			c.bannedPlaylists
				? `${c.bannedPlaylists} banned playlist${c.bannedPlaylists === 1 ? '' : 's'}`
				: ''
		].filter(Boolean);
		return banned.length ? `${base} · ${banned.join(', ')}` : base;
	}

	const submitting: SubmitFunction = () => {
		busy = true;
		return async ({ update }) => {
			await update();
			busy = false;
		};
	};
</script>

<svelte:head>
	<title>Grown-ups · Tube</title>
</svelte:head>

<header class="topbar">
	<div class="topbar-inner">
		<a class="back" href="/" aria-label="Back to the kids’ page"><BackIcon /></a>
		<h1>Channels</h1>
		<form method="POST" action="/logout" class="signout">
			<button class="btn small">Sign out</button>
		</form>
	</div>
</header>

<main class="page">
	<section class="panel add">
		<h2 class="bar">Add a channel</h2>
		<div class="body">
			<p class="muted">Paste a channel link or @handle from YouTube, or type a name to search.</p>
			<form method="POST" action="?/add" use:enhance={submitting}>
				<label class="visually-hidden" for="q">Channel</label>
				<input
					id="q"
					class="field"
					name="q"
					value={form?.q ?? ''}
					placeholder="@channel or a name"
					autocomplete="off"
					autocapitalize="off"
					required
				/>
				<button class="btn go" disabled={busy}>{busy ? '…' : 'Add'}</button>
			</form>

			{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
			{#if form && 'added' in form}<p class="added" role="status">Added {form.added}.</p>{/if}

			{#if form && 'results' in form && form.results}
				{#if form.results.length}
					<ul class="results">
						{#each form.results as r (r.id)}
							<li>
								<Avatar src={r.avatar} title={r.title} size={46} />
								<span class="who">
									<strong>{r.title}</strong>
									{#if r.handle}<span class="muted">{r.handle}</span>{/if}
								</span>
								{#if r.known}
									<span class="muted">Added</span>
								{:else}
									<form method="POST" action="?/pick" use:enhance={submitting}>
										<button class="btn small go" name="id" value={r.id} disabled={busy}>
											Add
										</button>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<p class="muted">No channels called that.</p>
				{/if}
			{/if}
		</div>
	</section>

	<section class="panel">
		<h2 class="bar">Allowed <span>({data.channels.length})</span></h2>
		<div class="body">
			{#if data.channels.length}
				<ul class="list">
					{#each data.channels as c (c.id)}
						<li>
							<Avatar src={c.avatar} title={c.title} size={46} />
							<span class="who">
								<a href="/parent/c/{c.id}"><strong>{c.title}</strong></a>
								<span class="muted">{summary(c)}</span>
							</span>
							<a class="btn small" href="/parent/c/{c.id}">Manage</a>
							<form
								method="POST"
								action="?/remove"
								use:enhance={({ cancel }) => {
									if (!confirm(`Remove ${c.title}?`)) cancel();
								}}
							>
								<button class="btn small danger" name="id" value={c.id}>Remove</button>
							</form>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="muted">None yet: the kids see only the channels added here.</p>
			{/if}
		</div>
	</section>
</main>

<style>
	.topbar-inner,
	.page {
		max-width: 760px;
	}
	.page {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	h1 {
		flex: 1;
		font-size: 22px;
	}
	.body > p:first-child {
		margin-top: 0;
		font-size: 14px;
	}
	.add form {
		display: flex;
		gap: 10px;
		margin-top: 12px;
	}
	.add .error,
	.added {
		margin: 14px 0 0;
	}
	.added {
		color: var(--success);
		font-size: 14px;
		font-weight: 500;
	}
	.results,
	.list {
		list-style: none;
		margin: 14px 0 0;
		padding: 0;
	}
	.list {
		margin: 0;
	}
	.results li,
	.list li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px 0;
		border-top: 1px solid var(--border);
	}
	@media (max-width: 480px) {
		.list li {
			flex-wrap: wrap;
		}
		.list .who {
			flex-basis: calc(100% - 60px);
		}
		.list .btn {
			flex: 1;
		}
		.list form {
			flex: 1;
			display: flex;
		}
		.list form .btn {
			width: 100%;
		}
	}
	.results li:first-child,
	.list li:first-child {
		border-top: 0;
		padding-top: 2px;
	}
	.results li:last-child,
	.list li:last-child {
		padding-bottom: 2px;
	}
	.results form {
		margin: 0;
	}
	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 13px;
	}
	.who strong {
		font-size: 15px;
		color: var(--text);
	}
	.who a {
		text-decoration: none;
	}
	.who a:hover strong {
		color: var(--accent);
	}
</style>
