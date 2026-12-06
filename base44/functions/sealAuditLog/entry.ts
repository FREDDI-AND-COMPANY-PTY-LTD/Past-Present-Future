import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// Past-Present-Future — tamper-evident audit trail (archival integrity A2).
// Walks the ActivityLog in created-date order and maintains a hash chain:
// each entry's entry_hash = SHA-256(prev_hash + its immutable fields). New
// entries are sealed; already-sealed entries are re-checked, so a changed,
// reordered or deleted past entry breaks the chain and is reported. Admin-only.

async function sha256Hex(str) {
  const buf = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const canonical = (prevHash, seq, e) => [
  prevHash, seq, e.created_date || '', e.action_type || '', e.user_id || '',
  e.content_item_id || '', e.ancestor_id || '', e.branch_id || '', e.description || '',
].join('|');

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Admin access required' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const verifyOnly = !!body.verify_only;

    const sr = base44.asServiceRole;
    const all = (await sr.entities.ActivityLog.list('created_date', 5000)) || [];
    // Deterministic order: created_date then id.
    all.sort((a, b) => (a.created_date || '').localeCompare(b.created_date || '') || String(a.id).localeCompare(String(b.id)));

    let prevHash = 'GENESIS';
    const result = { total: all.length, sealed: 0, verified: 0, breaks: [] };

    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      const expected = await sha256Hex(canonical(prevHash, i, e));
      if (e.entry_hash) {
        if (e.entry_hash === expected && e.sequence === i) result.verified++;
        else result.breaks.push({ id: e.id, sequence: i, description: e.description });
      } else if (!verifyOnly) {
        await sr.entities.ActivityLog.update(e.id, { sequence: i, prev_hash: prevHash, entry_hash: expected }).catch(() => {});
        result.sealed++;
      }
      prevHash = expected;
    }

    return Response.json({
      status: result.breaks.length ? 'broken' : 'intact',
      message: result.breaks.length
        ? `Audit chain BROKEN — ${result.breaks.length} entr(y/ies) altered, reordered or deleted.`
        : `Audit chain intact — ${result.verified} verified, ${result.sealed} newly sealed.`,
      ...result,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
