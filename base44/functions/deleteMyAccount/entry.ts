import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Self-service account deletion. The archive is never destroyed: the person's
// sign-in is removed and their claim on an ancestor profile is unlinked, so the
// historical record they contributed stays available to the family.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    if (body?.confirm !== true) {
      return Response.json({ error: 'Confirmation is required before deleting an account' }, { status: 400 });
    }

    // Record the deletion for the family admins before the user record goes.
    await base44.asServiceRole.entities.ActivityLog.create({
      action_type: 'delete',
      user_id: user.id,
      user_name: user.full_name || user.email,
      description: `${user.full_name || user.email} deleted their own account. Their ancestor profile remains in the archive, unlinked from the account.`,
    }).catch(() => {});

    // Remove the sign-in record.
    try {
      await base44.asServiceRole.entities.User.delete(user.id);
    } catch (e) {
      return Response.json(
        { error: 'Your account could not be deleted automatically. Please contact the archive administrator.' },
        { status: 500 },
      );
    }

    // Unlink their ancestor claim — the profile itself is preserved.
    const ancestors = await base44.asServiceRole.entities.Ancestor
      .filter({ user_account_id: user.id })
      .catch(() => []);
    for (const a of (ancestors || [])) {
      await base44.asServiceRole.entities.Ancestor.update(a.id, { user_account_id: null }).catch(() => {});
    }

    return Response.json({ success: true, unlinked_ancestors: (ancestors || []).length });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}