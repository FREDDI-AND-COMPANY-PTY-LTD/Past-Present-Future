// Pure helpers for the reversible-merge receipt. No Base44 imports, so the
// reversal maths can be unit tested on its own. The merge records a receipt of
// everything it changed; unmerge uses these to compute each change's reversal.

// System fields never written back when re-creating the removed ancestor on
// undo (the platform assigns fresh ones).
const SYSTEM_FIELDS = new Set(['id', 'created_date', 'updated_date']);

export function stripSystemFields(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (!SYSTEM_FIELDS.has(k)) out[k] = v;
  }
  return out;
}

// Reverse an array re-point (e.g. ContentItem.ancestor_ids). The merge removed
// the removed-id and made sure the kept-id was present; undo puts the (new)
// removed-id back and, if the merge had ADDED the kept-id, takes it out again.
export function reverseAncestorIds(
  current: string[] | undefined,
  keepId: string,
  restoredId: string,
  addedKeep: boolean,
): string[] {
  let ids = Array.isArray(current) ? [...current] : [];
  if (addedKeep) ids = ids.filter((x) => x !== keepId);
  if (!ids.includes(restoredId)) ids.push(restoredId);
  // De-duplicate while preserving order.
  return ids.filter((x, i) => ids.indexOf(x) === i);
}

// For a scalar re-point (mother_id / father_id / partner_id / entity_id /
// ancestor_id that the merge set from removed-id to kept-id), undo sets it to
// the new restored id — but only if it is still pointing at the kept id. If
// something changed it since, we leave it alone (the receipt reversal is
// conservative, never clobbering a later edit).
export function reverseScalar(currentValue: unknown, keepId: string, restoredId: string): unknown {
  return currentValue === keepId ? restoredId : currentValue;
}

// Restore the surviving profile's pre-merge values for the fields the merge
// overwrote. keep_prior holds field -> prior value (prior may be null/empty,
// which is exactly what we want to set back).
export function keepRestorePatch(keepPrior: Record<string, unknown>): Record<string, unknown> {
  return { ...(keepPrior || {}) };
}

export interface Repoint {
  entity: string;
  id: string;
  field?: string;
  kind: 'scalar' | 'array' | 'conflict_flag';
  added_keep?: boolean;
  prior?: Record<string, unknown>;
}
