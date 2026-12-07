import { describe, expect, it } from 'vitest';
import { clock, publishedDate } from './time.ts';

describe('time', () => {
	it('formats durations as a clock', () => {
		expect(clock(0)).toBe('0:00');
		expect(clock(245)).toBe('4:05');
		expect(clock(3723)).toBe('1:02:03');
	});

	it('formats ISO timestamps as short UK dates in UTC', () => {
		expect(publishedDate('2026-10-30T00:00:00Z')).toBe('30 Oct 2026');
		expect(publishedDate('2024-01-05T23:59:59Z')).toBe('5 Jan 2024');
		expect(publishedDate('not-a-date')).toBe('');
	});
});
