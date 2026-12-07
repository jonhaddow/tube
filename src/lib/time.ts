/** A video's length as a clock: 4:05, 1:02:03. */
export function clock(seconds: number) {
	const s = Math.max(0, Math.floor(seconds));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, '0');
	return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// Built once at module level (Workers CPU budget). UTC keeps SSR and client identical.
const PUBLISHED_DATE = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'UTC'
});

/** Formats an ISO timestamp as a short UK date: "30 Oct 2026", or "" if invalid. */
export function publishedDate(iso: string) {
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? '' : PUBLISHED_DATE.format(d);
}
