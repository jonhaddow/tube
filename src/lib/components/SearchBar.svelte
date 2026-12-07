<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';

	let {
		value = '',
		placeholder = 'Search…',
		label = 'Search',
		params = {}
	}: {
		value?: string;
		placeholder?: string;
		label?: string;
		params?: Record<string, string>;
	} = $props();

	let text = $state(untrack(() => value));
	let submitted = untrack(() => value);
	let input: HTMLInputElement | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	// Sync from URL changes (e.g. Back/Forward or Clear link), without overwriting active typing.
	$effect(() => {
		if (value !== submitted) {
			text = value;
			submitted = value;
		}
	});

	$effect(() => () => clearTimeout(timer));
	beforeNavigate(() => clearTimeout(timer));

	function navigate(raw: string) {
		const q = raw.trim();
		if (q === submitted) return;
		submitted = q;
		const qs = new URLSearchParams({ ...params, ...(q ? { q } : {}) }).toString();
		const target = qs ? `${page.url.pathname}?${qs}` : page.url.pathname;
		void goto(target, { replace: true, reset: false }).then(() => window.scrollTo(0, 0));
	}

	function oninput() {
		clearTimeout(timer);
		timer = setTimeout(() => navigate(text), 220);
	}

	function onsubmit(e: SubmitEvent) {
		e.preventDefault();
		clearTimeout(timer);
		navigate(text);
		input?.blur();
	}

	function clear() {
		clearTimeout(timer);
		text = '';
		navigate('');
		input?.focus();
	}
</script>

<form class="search" method="GET" action={page.url.pathname} {onsubmit}>
	{#each Object.entries(params) as [k, v] (k)}
		<input type="hidden" name={k} value={v} />
	{/each}
	<svg class="icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
		<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2.2" />
		<path
			d="M20 20l-3.5-3.5"
			fill="none"
			stroke="currentColor"
			stroke-width="2.2"
			stroke-linecap="round"
		/>
	</svg>
	<input
		bind:this={input}
		bind:value={text}
		{oninput}
		type="search"
		name="q"
		{placeholder}
		aria-label={label}
		enterkeyhint="search"
		autocomplete="off"
		spellcheck="false"
	/>
	{#if text}
		<button type="button" class="clear" onclick={clear} aria-label="Clear search">
			<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
				<path
					d="M6 6l12 12M18 6L6 18"
					fill="none"
					stroke="currentColor"
					stroke-width="2.4"
					stroke-linecap="round"
				/>
			</svg>
		</button>
	{/if}
</form>

<style>
	.search {
		position: relative;
		display: flex;
		align-items: center;
	}
	.icon {
		position: absolute;
		left: 13px;
		color: var(--muted);
		pointer-events: none;
	}
	input {
		width: 100%;
		min-width: 0;
		height: 40px;
		padding: 0 38px 0 38px;
		font: 16px/1 var(--sans);
		color: var(--text);
		caret-color: var(--accent);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 999px;
		-webkit-appearance: none;
		appearance: none;
		transition: border-color 0.15s ease;
	}
	input::placeholder {
		color: var(--muted);
	}
	input:focus {
		border-color: var(--accent);
	}
	input::-webkit-search-cancel-button {
		-webkit-appearance: none;
		appearance: none;
	}
	.clear {
		position: absolute;
		right: 6px;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: var(--surface-2);
		color: var(--muted);
		cursor: pointer;
	}
	.clear:hover {
		color: var(--text);
	}
</style>
