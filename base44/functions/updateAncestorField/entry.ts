import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { authorizeBranchAdminAction } from '../../shared/branchAdminAuth.ts';
import { isEditableField, fieldLabel } from '../../shared/ancestorFields.ts';

// Set a single biographical detail on an ancestor (e.g. a maiden name). Runs
// with the service role because Ancestor row-level security only lets the
// record's creator or a global admin update it — a branch admin correcting a
// detail would otherwise be silently blocked (the same trap Verify & Connect
// hit). Only whitelisted fields are writable; identity, scope, lineage and
// review-state fields are off-limits here. The previous value is recorded in
// the activity log so a wrong change can be put back by hand.

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { ancestor_id, field } = body;
    let value = body.value;
    if (!ancestor_id || !field) {
      return Response.json({ error: 'ancestor_id and field are required' }, { status: 400 });
    }
    if (!isEditableField(field)) {
      return Response.json({ error: `"${field}" isn't a field I can change here` }, { status: 400 });
    }
    if (typeof value === 'string') value = value.trim();

    const auth = await authorizeBranchAdminAction(base44, user, { ancestorIds: [ancestor_id] });
    if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

    const sr = base44.asServiceRole;
    const ancestor = await sr.entities.Ancestor.get(ancestor_id).catch(() => null);
    if (!ancestor) return Response.json({ error: 'Ancestor not found' }, { status: 404 });

    const previous = ancestor[field] ?? null;
    await sr.entities.Ancestor.update(ancestor_id, { [field]: value });

    await sr.entities.ActivityLog.create({
      action_type: 'edit',
      user_id: user.id,
      user_name: user.full_name,
      ancestor_id,
      description: `Set ${fieldLabel(field)} to "${value}"${previous ? ` (was "${previous}")` : ''}.`,
    }).catch(() => {});

    return Response.json({ success: true, ancestor_id, field, value, previous });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
