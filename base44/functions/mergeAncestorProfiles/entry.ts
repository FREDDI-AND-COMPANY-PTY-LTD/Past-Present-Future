import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { authorizeBranchAdminAction } from '../../shared/branchAdminAuth.ts';
import { performMerge } from './core.ts';

// Merge a duplicate ancestor into a surviving one. REVERSIBLE: before it
// removes the duplicate it records a MergeRecord — a full snapshot of the
// removed profile, the values it overwrites on the survivor, and every
// reference it re-points — so unmergeAncestorProfiles can restore the archive
// exactly. The visible outcome is unchanged (the duplicate goes away). The
// merge logic lives in ./core.ts so the undo round-trip can be tested.

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { keep_ancestor_id, remove_ancestor_id } = body;
    if (!keep_ancestor_id || !remove_ancestor_id) {
      return Response.json({ error: 'keep_ancestor_id and remove_ancestor_id are required' }, { status: 400 });
    }
    if (keep_ancestor_id === remove_ancestor_id) {
      return Response.json({ error: 'Cannot merge a profile with itself' }, { status: 400 });
    }

    const auth = await authorizeBranchAdminAction(base44, user, {
      ancestorIds: [keep_ancestor_id, remove_ancestor_id],
    });
    if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

    const result = await performMerge(base44.asServiceRole, user, keep_ancestor_id, remove_ancestor_id);
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status || 500 });
    return Response.json(result.payload);
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
