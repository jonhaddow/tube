// Videos watched on this device (localStorage), newest first, so the kids can go
// back to one. Only the most recent are kept.

const KEY = 'tube:history';
const KEEP = 30;

export type Watched = { id: string; title: string; channelId: string; seconds: number };

export function history(storage: Storage = localStorage): Watched[] {
	try {
		const value: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
		return Array.isArray(value) ? (value as Watched[]) : [];
	} catch {
		return [];
	}
}

/** Puts a video at the front, once. */
export function addToHistory(v: Watched, storage: Storage = localStorage) {
	const { id, title, channelId, seconds } = v;
	const list = [{ id, title, channelId, seconds }, ...history(storage).filter((w) => w.id !== id)];
	try {
		storage.setItem(KEY, JSON.stringify(list.slice(0, KEEP)));
	} catch {
		// Storage full or blocked (private browsing): no history then.
	}
}
