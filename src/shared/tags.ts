export const MAX_TAG_LENGTH = 80;
export const MAX_TAG_COUNT = 100;
export type TagMatch = 'all' | 'any';

// Tags are exact, case-sensitive names. An empty selection leaves all commands visible.
export function matchesTags(tags: readonly string[], selected: readonly string[], match: TagMatch = 'all') {
  if (!selected.length) return true;
  const names = new Set(tags);
  return match === 'all' ? selected.every(tag => names.has(tag)) : selected.some(tag => names.has(tag));
}
