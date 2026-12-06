import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// Past-Present-Future — relationship management.
// The Relationship entity is the system of record for the full, datable,
// typed set of family relationships (multiple marriages, adoption, step,
// foster, guardian). The family tree still reads the denormalised
// father_id / mother_id / partner_id pointers on Ancestor for its fast
// lineage backbone, so this function keeps those "primary" pointers in step
// whenever a relationship flagged is_primary is created, changed or removed.

async function getAncestor(sr, id) {
  if (!id) return null;
  try { return await sr.entities.Ancestor.get(id); } catch (_) { return null; }
}

// Reflect a primary relationship onto the denormalised Ancestor pointers.
async function syncPrimary(sr, rel) {
  if (!rel || !rel.is_primary) return;
  if (rel.category === 'union') {
    await sr.entities.Ancestor.update(rel.from_ancestor_id, { partner_id: rel.to_ancestor_id }).catch(() => {});
    await sr.entities.Ancestor.update(rel.to_ancestor_id, { partner_id: rel.from_ancestor_id }).catch(() => {});
  } else if (rel.category === 'parentage') {
    const parent = await getAncestor(sr, rel.from_ancestor_id);
    const field = parent && String(parent.sex || '').toLowerCase().startsWith('f') ? 'mother_id' : 'father_id';
    await sr.entities.Ancestor.update(rel.to_ancestor_id, { [field]: rel.from_ancestor_id }).catch(() => {});
  }
}

// Clear the denormalised pointer a primary relationship had set, on delete.
async function clearPrimary(sr, rel) {
  if (!rel || !rel.is_primary) return;
  if (rel.category === 'union') {
    const a = await getAncestor(sr, rel.from_ancestor_id);
    const b = await getAncestor(sr, rel.to_ancestor_id);
    if (a && a.partner_id === rel.to_ancestor_id) await sr.entities.Ancestor.update(rel.from_ancestor_id, { partner_id: '' }).catch(() => {});
    if (b && b.partner_id === rel.from_ancestor_id) await sr.entities.Ancestor.update(rel.to_ancestor_id, { partner_id: '' }).catch(() => {});
  } else if (rel.category === 'parentage') {
    const parent = await getAncestor(sr, rel.from_ancestor_id);
    const field = parent && String(parent.sex || '').toLowerCase().startsWith('f') ? 'mother_id' : 'father_id';
    const child = await getAncestor(sr, rel.to_ancestor_id);
    if (child && child[field] === rel.from_ancestor_id) await sr.entities.Ancestor.update(rel.to_ancestor_id, { [field]: '' }).catch(() => {});
  }
}

// Ensure only one primary of each kind per person: demote any existing primary
// that would clash with the one being set.
async function demoteClashingPrimaries(sr, rel, keepId) {
  if (!rel.is_primary) return;
  let existing = [];
  if (rel.category === 'union') {
    existing = await sr.entities.Relationship
      .filter({ category: 'union', is_primary: true, from_ancestor_id: rel.from_ancestor_id }).catch(() => []);
    const other = await sr.entities.Relationship
      .filter({ category: 'union', is_primary: true, to_ancestor_id: rel.from_ancestor_id }).catch(() => []);
    existing = existing.concat(other || []);
  } else if (rel.category === 'parentage') {
    // one primary parent of each sex per child
    existing = await sr.entities.Relationship
      .filter({ category: 'parentage', is_primary: true, to_ancestor_id: rel.to_ancestor_id }).catch(() => []);
  }
  for (const e of existing || []) {
    if (e.id === keepId) continue;
    await sr.entities.Relationship.update(e.id, { is_primary: false }).catch(() => {});
  }
}

Deno.serve(async (req) => {
  try {
    const body = await req.json().catch(() => ({}));
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const action = body.action || 'create';
    const sr = base44.asServiceRole;

    if (action === 'create') {
      const rel = body.relationship || {};
      if (!rel.category || !rel.from_ancestor_id || !rel.to_ancestor_id) {
        return Response.json({ error: 'category, from_ancestor_id and to_ancestor_id are required' }, { status: 400 });
      }
      const payload = { ...rel, created_by_id: user.id, created_by_name: user.full_name || '' };
      const rec = await sr.entities.Relationship.create(payload);
      await demoteClashingPrimaries(sr, rec, rec.id);
      await syncPrimary(sr, rec);
      return Response.json({ status: 'success', id: rec.id, relationship: rec });
    }

    if (action === 'update') {
      if (!body.id) return Response.json({ error: 'id is required' }, { status: 400 });
      await sr.entities.Relationship.update(body.id, body.relationship || {});
      const rec = await sr.entities.Relationship.get(body.id);
      await demoteClashingPrimaries(sr, rec, rec.id);
      await syncPrimary(sr, rec);
      return Response.json({ status: 'success', id: rec.id, relationship: rec });
    }

    if (action === 'delete') {
      if (!body.id) return Response.json({ error: 'id is required' }, { status: 400 });
      const rec = await sr.entities.Relationship.get(body.id).catch(() => null);
      await sr.entities.Relationship.delete(body.id);
      if (rec) await clearPrimary(sr, rec);
      return Response.json({ status: 'success', id: body.id });
    }

    return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
