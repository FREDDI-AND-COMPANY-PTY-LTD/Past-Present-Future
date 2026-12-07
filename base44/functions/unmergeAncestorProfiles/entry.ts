import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { authorizeBranchAdminAction } from '../../shared/branchAdminAuth.ts';
import { performUnmerge } from './core.ts';

// Undo a merge from its MergeRecord. Gated on the surviving profile (the branch
// admin who could merge can undo). Logic lives in ./core.ts so the round-trip
// can be tested against an in-memory store.

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { merge_record_id } = body;
    if (!merge_record_id) return Response.json({ error: 'merge_record_id is required' }, { status: 400 });

    // Gate on the surviving profile named in the receipt.
    const record = await base44.asServiceRole.entities.MergeRecord.get(merge_record_id).catch(() => null);
    if (!record) return Response.json({ error: 'Merge record not found' }, { status: 404 });
    const auth = await authorizeBranchAdminAction(base44, user, { ancestorIds: [record.keep_ancestor_id] });
    if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

    const result = await performUnmerge(base44.asServiceRole, user, merge_record_id);
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status || 500 });
    return Response.json(result.payload);
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
