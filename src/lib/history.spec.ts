import { describe, expect, it } from 'vitest';
import { addToHistory, history } from './history.ts';

function memory(): Storage {
	const data = new Map<string, string>();
	return {
		getItem: (k) => data.get(k) ?? null,
		setItem: (k, v) => void data.set(k, v),
		removeItem: (k) => void data.delete(k),
		clear: () => data.clear(),
		key: (i) => [...data.keys()][i] ?? null,
		get length() {
			return data.size;
		}
	};
}

const video = (id: string) => ({ id, title: `Video ${id}`, channelId: 'c', seconds: 60 });

describe('history', () => {
	it('lists videos newest first, each once', () => {
		const s = memory();
		addToHistory(video('a'), s);
		addToHistory(video('b'), s);
		addToHistory(video('a'), s);
		expect(history(s).map((v) => v.id)).toEqual(['a', 'b']);
	});

	it('keeps only the most recent 30', () => {
		const s = memory();
		for (let i = 0; i < 35; i++) addToHistory(video(String(i)), s);
		const ids = history(s).map((v) => v.id);
		expect(ids).toHaveLength(30);
		expect(ids[0]).toBe('34');
		expect(ids).not.toContain('4');
	});

	it('stores only what it needs', () => {
		const s = memory();
		addToHistory({ ...video('a'), avatar: 'x' } as never, s);
		expect(history(s)[0]).toEqual(video('a'));
	});

	it('copes with junk in storage', () => {
		const s = memory();
		s.setItem('tube:history', '{nope');
		expect(history(s)).toEqual([]);
	});
});
