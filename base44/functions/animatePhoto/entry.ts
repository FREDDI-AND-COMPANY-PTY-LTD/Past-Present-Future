import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { authorizeBranchAdminAction } from '../../shared/branchAdminAuth.ts';
import { authValue, isTerminal, isSuccess } from './did.ts';

// Gently animate a portrait (the children's "make this photo move" feature) via
// D-ID's animations API with a nostalgia-style driver — no speech. NON-
// DESTRUCTIVE: the moving version is saved as a NEW ContentItem linked to the
// original, which is never touched. Endpoint/driver are env-overridable in case
// D-ID changes the path, and the whole thing is gated behind the D_ID_API_KEY
// secret.

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { content_item_id } = body;
    if (!content_item_id) return Response.json({ error: 'content_item_id is required' }, { status: 400 });

    const key = Deno.env.get('D_ID_API_KEY');
    if (!key) return Response.json({ error: "The animation service isn't set up yet (no D-ID key)." }, { status: 400 });

    const sr = base44.asServiceRole;
    const item = await sr.entities.ContentItem.get(content_item_id).catch(() => null);
    if (!item) return Response.json({ error: 'Photo not found' }, { status: 404 });

    const auth = await authorizeBranchAdminAction(base44, user, { ancestorIds: item.ancestor_ids || [] });
    if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

    const sourceUrl = item.file_url || item.original_file_url || item.external_url;
    if (!sourceUrl) return Response.json({ error: 'That item has no image file to animate' }, { status: 400 });

    const base = (Deno.env.get('D_ID_API_BASE') || 'https://api.d-id.com').replace(/\/$/, '');
    const path = Deno.env.get('D_ID_ANIMATE_PATH') || '/animations';
    const driver = Deno.env.get('D_ID_DRIVER') || 'bank://nostalgia/';
    const headers = { Authorization: authValue(key), 'Content-Type': 'application/json' };

    // Create the animation.
    const createRes = await fetch(`${base}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ source_url: sourceUrl, driver_url: driver, config: { mute: true } }),
    });
    const created = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created?.id) {
      return Response.json({ error: `The animation service refused the request — ${created?.description || created?.message || createRes.status}. Your original is untouched.` }, { status: 502 });
    }

    // Poll for the result within a ~100s budget.
    const deadline = Date.now() + 100_000;
    let pred = created;
    while (!isTerminal(pred?.status)) {
      if (Date.now() > deadline) {
        return Response.json({ pending: true, message: "The animation is still rendering — check this photo again in a minute." }, { status: 202 });
      }
      await new Promise((r) => setTimeout(r, 3000));
      const r = await fetch(`${base}${path}/${created.id}`, { headers });
      pred = await r.json().catch(() => ({}));
    }
    if (!isSuccess(pred?.status) || !pred?.result_url) {
      return Response.json({ error: `The animation didn't complete — ${pred?.error?.description || pred?.status || 'no result'}. Your original is untouched.` }, { status: 502 });
    }

    // Store the finished video in the archive as a new, linked item.
    const vid = await fetch(pred.result_url);
    if (!vid.ok) return Response.json({ error: 'Could not retrieve the finished animation' }, { status: 502 });
    const blob = await vid.blob();
    const baseName = (item.title || 'photo').replace(/\.[a-z0-9]+$/i, '');
    const file = new File([blob], `${baseName}-animated.mp4`, { type: blob.type || 'video/mp4' });
    const uploaded = await sr.integrations.Core.UploadFile({ file });
    const newUrl = uploaded?.file_url;
    if (!newUrl) return Response.json({ error: 'Could not save the finished animation' }, { status: 502 });

    const created2 = await sr.entities.ContentItem.create({
      title: `${baseName} (animated)`,
      content_type: item.content_type || 'photo',
      ancestor_ids: item.ancestor_ids || [],
      branch_id: item.branch_id,
      file_url: newUrl,
      original_file_url: sourceUrl,
      enhanced_from_id: item.id,
      enhancement_type: 'animation',
      enhancement_provider: 'd-id:animations',
      description: `A gentle animated version of "${item.title || 'the original'}". The original photo is preserved unchanged.`,
      review_status: 'staged',
    });

    await sr.entities.ActivityLog.create({
      action_type: 'edit', user_id: user.id, user_name: user.full_name,
      description: `Created an animated version of "${item.title || 'a photo'}" (original preserved).`,
    }).catch(() => {});

    return Response.json({ success: true, new_content_item_id: created2.id, new_file_url: newUrl });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
});
