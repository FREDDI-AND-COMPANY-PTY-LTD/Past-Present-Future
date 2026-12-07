import { stripSystemFields, type Repoint } from './receipt.ts';

// Post-authorisation merge logic, written against an abstract service-role
// store (anything exposing entities.<Name>.get/list/filter/create/update/delete
// returning promises). entry.ts passes the real Base44 service role; the test
// harness passes an in-memory mock. Keeping it store-agnostic lets the full
// merge→unmerge round-trip be verified without the platform.

export interface MergeResult {
  ok: boolean;
  status?: number;
  error?: string;
  payload?: Record<string, unknown>;
}

export async function performMerge(
  sr: any,
  user: { id: string; full_name?: string },
  keep_ancestor_id: string,
  remove_ancestor_id: string,
): Promise<MergeResult> {
  const keep = await sr.entities.Ancestor.get(keep_ancestor_id);
  const remove = await sr.entities.Ancestor.get(remove_ancestor_id);
  if (!keep) return { ok: false, status: 404, error: 'Keep profile not found' };
  if (!remove) return { ok: false, status: 404, error: 'Remove profile not found' };

  const removedSnapshot = stripSystemFields(remove);

  const merged: Record<string, any> = { ...keep };
  const scalars = [
    'birth_date', 'birth_place', 'death_date', 'death_place',
    'nationality', 'biography', 'bloodline', 'era',
    'profile_photo', 'birth_certificate', 'marriage_certificate', 'passport_document',
  ];
  for (const f of scalars) {
    if ((!keep[f] || keep[f] === '') && remove[f]) merged[f] = remove[f];
  }
  if (remove.living === false) merged.living = false;
  if (!keep.user_account_id && remove.user_account_id) merged.user_account_id = remove.user_account_id;
  for (const f of ['mother_id', 'father_id', 'partner_id']) {
    if (!keep[f] && remove[f] && remove[f] !== keep.id && remove[f] !== remove.id) merged[f] = remove[f];
  }

  const keepPayload: Record<string, unknown> = {
    birth_date: merged.birth_date, birth_place: merged.birth_place,
    death_date: merged.death_date, death_place: merged.death_place,
    nationality: merged.nationality, biography: merged.biography,
    bloodline: merged.bloodline, era: merged.era,
    profile_photo: merged.profile_photo, birth_certificate: merged.birth_certificate,
    marriage_certificate: merged.marriage_certificate, passport_document: merged.passport_document,
    living: merged.living, user_account_id: merged.user_account_id,
    mother_id: merged.mother_id, father_id: merged.father_id, partner_id: merged.partner_id,
    review_status: 'admin_verified',
  };

  const keepPrior: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(keepPayload)) {
    if (v !== (keep as Record<string, unknown>)[k]) keepPrior[k] = (keep as Record<string, unknown>)[k] ?? null;
  }

  await sr.entities.Ancestor.update(keep.id, keepPayload);

  const repoints: Repoint[] = [];

  const allAncestors = await sr.entities.Ancestor.list('-created_date', 500);
  for (const a of (allAncestors || [])) {
    if (a.id === keep.id || a.id === remove.id) continue;
    const upd: Record<string, unknown> = {};
    for (const f of ['mother_id', 'father_id', 'partner_id']) {
      if (a[f] === remove.id) { upd[f] = keep.id; repoints.push({ entity: 'Ancestor', id: a.id, field: f, kind: 'scalar' }); }
    }
    if (Object.keys(upd).length) await sr.entities.Ancestor.update(a.id, upd).catch(() => {});
  }

  const items = await sr.entities.ContentItem.list('-created_date', 500);
  for (const it of (items || [])) {
    const ids = it.ancestor_ids || [];
    if (!ids.includes(remove.id)) continue;
    const addedKeep = !ids.includes(keep.id);
    const next = ids.filter((x: string) => x !== remove.id);
    if (!next.includes(keep.id)) next.push(keep.id);
    await sr.entities.ContentItem.update(it.id, { ancestor_ids: next }).catch(() => {});
    repoints.push({ entity: 'ContentItem', id: it.id, field: 'ancestor_ids', kind: 'array', added_keep: addedKeep });
  }

  const routes = await sr.entities.MigrationRoute.list('-created_date', 200);
  for (const r of (routes || [])) {
    if (r.ancestor_id === remove.id) {
      await sr.entities.MigrationRoute.update(r.id, { ancestor_id: keep.id }).catch(() => {});
      repoints.push({ entity: 'MigrationRoute', id: r.id, field: 'ancestor_id', kind: 'scalar' });
    }
  }

  const sources = await sr.entities.Source.filter({ entity_type: 'Ancestor', entity_id: remove.id });
  for (const s of (sources || [])) {
    await sr.entities.Source.update(s.id, { entity_id: keep.id }).catch(() => {});
    repoints.push({ entity: 'Source', id: s.id, field: 'entity_id', kind: 'scalar' });
  }
  const comments = await sr.entities.Comment.filter({ entity_type: 'Ancestor', entity_id: remove.id });
  for (const c of (comments || [])) {
    await sr.entities.Comment.update(c.id, { entity_id: keep.id }).catch(() => {});
    repoints.push({ entity: 'Comment', id: c.id, field: 'entity_id', kind: 'scalar' });
  }

  const flags = await sr.entities.ConflictFlag.filter({ ancestor_id: remove.id });
  for (const f of (flags || [])) {
    if (f.flag_type === 'duplicate_ancestor' && f.duplicate_of_ancestor_id === keep.id) {
      repoints.push({
        entity: 'ConflictFlag', id: f.id, kind: 'conflict_flag',
        prior: {
          ancestor_id: f.ancestor_id, status: f.status, review_state: f.review_state,
          resolution_note: f.resolution_note ?? null, reviewed_date: f.reviewed_date ?? null,
        },
      });
      await sr.entities.ConflictFlag.update(f.id, {
        ancestor_id: keep.id, status: 'resolved', review_state: 'resolved',
        resolution_note: `Profiles merged into ${keep.full_name || 'the surviving profile'} — no longer a duplicate.`,
        reviewed_date: new Date().toISOString(),
      }).catch(() => {});
      continue;
    }
    await sr.entities.ConflictFlag.update(f.id, { ancestor_id: keep.id }).catch(() => {});
    repoints.push({ entity: 'ConflictFlag', id: f.id, field: 'ancestor_id', kind: 'scalar' });
  }

  const flFields = ['subject_ancestor_id', 'mother_ancestor_id', 'father_ancestor_id', 'partner_ancestor_id'];
  const allLinks = await sr.entities.FamilyLink.list('-created_date', 500);
  for (const fl of (allLinks || [])) {
    const upd: Record<string, unknown> = {};
    for (const f of flFields) if (fl[f] === remove.id) { upd[f] = keep.id; repoints.push({ entity: 'FamilyLink', id: fl.id, field: f, kind: 'scalar' }); }
    if (Object.keys(upd).length) await sr.entities.FamilyLink.update(fl.id, upd).catch(() => {});
  }

  await sr.entities.Ancestor.delete(remove.id);

  let mergeRecordId: string | null = null;
  try {
    const rec = await sr.entities.MergeRecord.create({
      keep_ancestor_id: keep.id, removed_ancestor_id: remove.id, removed_name: remove.full_name || '',
      removed_snapshot: removedSnapshot, keep_prior: keepPrior, repoints, status: 'active',
      performed_by_id: user.id, performed_by_name: user.full_name || '',
    });
    mergeRecordId = rec?.id || null;
  } catch (_e) {
    mergeRecordId = null;
  }

  await sr.entities.ActivityLog.create({
    action_type: 'edit', user_id: user.id, user_name: user.full_name, ancestor_id: keep.id,
    description: `Merged ancestor profile "${remove.full_name}" into "${keep.full_name}" and approved.`,
  }).catch(() => {});

  return {
    ok: true,
    payload: {
      success: true, kept_ancestor_id: keep.id, removed_ancestor_id: remove.id,
      kept_name: keep.full_name, merge_record_id: mergeRecordId, reversible: !!mergeRecordId,
    },
  };
}
