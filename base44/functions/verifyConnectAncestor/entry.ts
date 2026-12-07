import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { ensurePrimaryParentage, ensurePrimaryUnion } from './relationships.ts';

// Verify & Connect a staged ancestor: an admin links them to their father,
// mother and/or partner, assigns a branch, and promotes them into the archive.
// Runs with the service role because Ancestor row-level security only lets the
// record's creator or a global admin update it — a branch admin verifying a
// family member's staged ancestor would otherwise be blocked.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const ancestorId = body.ancestor_id;
    if (!ancestorId) return Response.json({ error: 'ancestor_id is required' }, { status: 400 });

    const sr = base44.asServiceRole;
    const ancestor = await sr.entities.Ancestor
      .get(ancestorId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!ancestor) return Response.json({ error: 'Ancestor not found' }, { status: 404 });

    const fatherId = body.father_id || null;
    const motherId = body.mother_id || null;
    const partnerId = body.partner_id || null;
    let branchId = body.branch_id || ancestor.branch_id || null;

    // Authorization: global admin, or branch admin of the branch this ancestor
    // is being verified into (or already belongs to).
    if (user.role !== 'admin') {
      const branches = await sr.entities.Branch.list().catch(() => []);
      const myBranchIds = new Set((branches || []).filter((b) => b.admin_user_id === user.id).map((b) => b.id));
      if (myBranchIds.size === 0) {
        return Response.json({ error: 'Branch admin access required' }, { status: 403 });
      }
      // A branch admin with a single branch gets it assigned automatically.
      if (!branchId && myBranchIds.size === 1) branchId = [...myBranchIds][0];
      if (!branchId || !myBranchIds.has(branchId)) {
        return Response.json({ error: 'Choose a branch you administer to verify this ancestor into.' }, { status: 403 });
      }
    }

    if (fatherId === ancestorId || motherId === ancestorId || partnerId === ancestorId) {
      return Response.json({ error: 'An ancestor cannot be linked to themselves.' }, { status: 400 });
    }

    const updated = await sr.entities.Ancestor.update(ancestorId, {
      father_id: fatherId,
      mother_id: motherId,
      partner_id: partnerId,
      branch_id: branchId,
      review_status: 'admin_verified',
    });

    const meta = {
      branch_id: branchId,
      created_by_id: user.id,
      created_by_name: user.full_name || user.email || '',
    };
    await ensurePrimaryParentage(sr, fatherId, ancestorId, meta);
    await ensurePrimaryParentage(sr, motherId, ancestorId, meta);
    await ensurePrimaryUnion(sr, ancestorId, partnerId, meta);

    return Response.json({ success: true, ancestor: updated });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}