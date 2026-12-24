import { describe, expect, it } from 'vitest';
import { formatDate, parseUtcDate, timeAgo } from '@/lib/utils';

describe('UTC-safe date helpers', () => {
  it('treats naive ISO strings as UTC just like explicit Z timestamps', () => {
    expect(parseUtcDate('2026-12-19T10:00:00').toISOString()).toBe('2026-12-19T10:00:00.000Z');
    expect(parseUtcDate('2026-12-19T10:00:00Z').toISOString()).toBe('2026-12-19T10:00:00.000Z');
    expect(parseUtcDate('2026-12-19T13:00:00+03:00').toISOString()).toBe('2026-12-19T10:00:00.000Z');
    expect(formatDate('2026-12-19T10:00:00')).toBe(formatDate('2026-12-19T10:00:00Z'));
    expect(timeAgo('2026-12-19T10:00:00')).toBe(timeAgo('2026-12-19T10:00:00Z'));
  });

  it('returns placeholders for empty or invalid values', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not-a-date')).toBe('—');
    expect(timeAgo(undefined)).toBe('—');
    expect(timeAgo('not-a-date')).toBe('—');
    expect(Number.isNaN(parseUtcDate('nope').getTime())).toBe(true);
  });

  it('formats naive timestamps relative to now instead of shifting by the local offset', () => {
    const recent = new Date(Date.now() - 5 * 60_000).toISOString().replace('Z', '');
    expect(timeAgo(recent)).toBe('5m ago');
  });
});
