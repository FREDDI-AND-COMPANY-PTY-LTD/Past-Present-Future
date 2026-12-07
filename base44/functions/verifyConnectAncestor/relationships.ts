// Keeps the Relationship entity — the system of record for family links — in
// step with the denormalised father_id / mother_id / partner_id pointers on
// Ancestor when an admin verifies and connects a staged ancestor.
// Runs with the service role so it works for branch admins too.

async function findRelationship(sr, query) {
  const rows = await sr.entities.Relationship.filter(query).catch(() => []);
  return (rows || [])[0] || null;
}

export async function ensurePrimaryParentage(sr, parentId, childId, meta) {
  if (!parentId || !childId) return;
  const existing = await findRelationship(sr, {
    category: 'parentage',
    from_ancestor_id: parentId,
    to_ancestor_id: childId,
  });
  if (existing) {
    if (!existing.is_primary) {
      await sr.entities.Relationship.update(existing.id, { is_primary: true }).catch(() => {});
    }
    return;
  }
  await sr.entities.Relationship.create({
    category: 'parentage',
    parentage_type: 'biological',
    from_ancestor_id: parentId,
    to_ancestor_id: childId,
    is_primary: true,
    ...meta,
  }).catch(() => {});
}

export async function ensurePrimaryUnion(sr, aId, bId, meta) {
  if (!aId || !bId) return;
  const existing =
    (await findRelationship(sr, { category: 'union', from_ancestor_id: aId, to_ancestor_id: bId })) ||
    (await findRelationship(sr, { category: 'union', from_ancestor_id: bId, to_ancestor_id: aId }));
  if (existing) {
    if (!existing.is_primary) {
      await sr.entities.Relationship.update(existing.id, { is_primary: true }).catch(() => {});
    }
    return;
  }
  await sr.entities.Relationship.create({
    category: 'union',
    union_type: 'marriage',
    from_ancestor_id: aId,
    to_ancestor_id: bId,
    is_primary: true,
    ...meta,
  }).catch(() => {});
}