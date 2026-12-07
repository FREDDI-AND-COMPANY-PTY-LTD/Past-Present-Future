import { reverseAncestorIds, reverseScalar, keepRestorePatch, type Repoint } from '../mergeAncestorProfiles/receipt.ts';

// Post-authorisation unmerge logic against an abstract service-role store.
// Re-creates the removed profile from the snapshot (new id), restores the
// survivor's overwritten fields, and re-points every captured reference to the
// re-created profile. Conservative: a scalar is only flipped back if it still
// points at the kept id, so a later edit is never clobbered.

const ENTITY_OK = new Set(['Ancestor', 'ContentItem', 'MigrationRoute', 'Source', 'Comment', 'ConflictFlag', 'FamilyLink']);

export interface UnmergeResult {
  ok: boolean;
  status?: number;
  error?: string;
  payload?: Record<string, unknown>;
}

export async function performUnmerge(
  sr: any,
  user: { id: string; full_name?: string },
  merge_record_id: string,
): Promise<UnmergeResult> {
  const record = await sr.entities.MergeRecord.get(merge_record_id).catch(() => null);
  if (!record) return { ok: false, status: 404, error: 'Merge record not found' };
  if (record.status === 'reverted') return { ok: false, status: 400, error: 'This merge has already been undone.' };

  const keepId = record.keep_ancestor_id;
  const removedOriginalId = record.removed_ancestor_id;

  const keep = await sr.entities.Ancestor.get(keepId).catch(() => null);
  if (!keep) return { ok: false, status: 409, error: "The surviving profile no longer exists, so this merge can't be undone automatically." };

  // 1. Re-create the removed profile first — if this fails the archive is untouched.
  const snapshot = { ...(record.removed_snapshot || {}) };
  delete (snapshot as Record<string, unknown>).id;
  let restored;
  try {
    restored = await sr.entities.Ancestor.create(snapshot);
  } catch (e) {
    return { ok: false, status: 500, error: `Could not re-create the removed profile: ${(e as Error).message}` };
  }
  const restoredId = restored.id;

  // 2. Restore the survivor's pre-merge values.
  const keepPatch = keepRestorePatch(record.keep_prior || {});
  if (Object.keys(keepPatch).length) await sr.entities.Ancestor.update(keepId, keepPatch).catch(() => {});

  // 3. Re-point every captured reference back.
  const repoints: Repoint[] = record.repoints || [];
  for (const rp of repoints) {
    if (!ENTITY_OK.has(rp.entity)) continue;
    const api = (sr.entities as Record<string, any>)[rp.entity];
    if (!api) continue;
    const cur = await api.get(rp.id).catch(() => null);
    if (!cur) continue;

    if (rp.kind === 'array' && rp.field) {
      const next = reverseAncestorIds(cur[rp.field], keepId, restoredId, !!rp.added_keep);
      await api.update(rp.id, { [rp.field]: next }).catch(() => {});
    } else if (rp.kind === 'conflict_flag') {
      const prior = rp.prior || {};
      const patch: Record<string, unknown> = { ...prior };
      if (prior.ancestor_id === removedOriginalId) patch.ancestor_id = restoredId;
      await api.update(rp.id, patch).catch(() => {});
    } else if (rp.field) {
      const reverted = reverseScalar(cur[rp.field], keepId, restoredId);
      if (reverted !== cur[rp.field]) await api.update(rp.id, { [rp.field]: reverted }).catch(() => {});
    }
  }

  // 4. Mark the receipt reverted.
  await sr.entities.MergeRecord.update(merge_record_id, {
    status: 'reverted', restored_ancestor_id: restoredId, reverted_date: new Date().toISOString(),
  }).catch(() => {});

  await sr.entities.ActivityLog.create({
    action_type: 'edit', user_id: user.id, user_name: user.full_name, ancestor_id: restoredId,
    description: `Undid the merge of "${record.removed_name || 'a profile'}" — the profile has been restored.`,
  }).catch(() => {});

  return {
    ok: true,
    payload: {
      success: true, restored_ancestor_id: restoredId,
      restored_name: restored.full_name || record.removed_name || '', kept_ancestor_id: keepId,
    },
  };
}
