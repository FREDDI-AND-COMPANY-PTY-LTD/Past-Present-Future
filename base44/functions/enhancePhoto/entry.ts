import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { authorizeBranchAdminAction } from '../../shared/branchAdminAuth.ts';
import { planOperations, pickOutputUrl, resolveStepConfig, enhancementLabel, type Step } from './replicate.ts';

// Restore and/or colourise a photo via Replicate, NON-DESTRUCTIVELY: the result
// is saved as a NEW ContentItem linked to the original, which is never touched.
// Model versions are resolved live (GET /v1/models/{model}) so there are no
// brittle version hashes to go stale; models are overridable by env.

const REPLICATE = 'https://api.replicate.com/v1';

async function resolveVersion(model: string, token: string): Promise<string> {
  const r = await fetch(`${REPLICATE}/models/${model}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`couldn't find the model "${model}" (${r.status})`);
  const j = await r.json();
  const v = j?.latest_version?.id;
  if (!v) throw new Error(`model "${model}" has no runnable version`);
  return v;
}

async function getPrediction(url: string, token: string): Promise<any> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  return r.json();
}

// Create a prediction and wait for it. Prefer: wait holds the connection up to
// 60s; if it's still running we poll until a terminal state or the deadline.
async function runModel(model: string, input: Record<string, unknown>, token: string, deadline: number): Promise<string> {
  const version = await resolveVersion(model, token);
  const res = await fetch(`${REPLICATE}/predictions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'wait' },
    body: JSON.stringify({ version, input }),
  });
  let pred = await res.json();
  if (!res.ok && !pred?.id) throw new Error(pred?.detail || `Replicate rejected the request (${res.status})`);

  while (pred?.status && pred.status !== 'succeeded' && pred.status !== 'failed' && pred.status !== 'canceled') {
    if (Date.now() > deadline) throw new Error('PENDING');
    await new Promise((r) => setTimeout(r, 2500));
    const getUrl = pred?.urls?.get || `${REPLICATE}/predictions/${pred.id}`;
    pred = await getPrediction(getUrl, token);
  }
  if (pred?.status !== 'succeeded') throw new Error(pred?.error || `the ${pred?.status || 'prediction'} didn't produce a result`);
  const out = pickOutputUrl(pred.output);
  if (!out) throw new Error('the model finished but returned no image');
  return out;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { content_item_id, operation } = body;
    if (!content_item_id) return Response.json({ error: 'content_item_id is required' }, { status: 400 });

    const token = Deno.env.get('REPLICATE_API_TOKEN');
    if (!token) return Response.json({ error: "The photo service isn't configured yet (no Replicate token)." }, { status: 400 });

    const sr = base44.asServiceRole;
    const item = await sr.entities.ContentItem.get(content_item_id).catch(() => null);
    if (!item) return Response.json({ error: 'Photo not found' }, { status: 404 });

    // Gate to a branch admin over the photo's people (or a global admin).
    const auth = await authorizeBranchAdminAction(base44, user, { ancestorIds: item.ancestor_ids || [] });
    if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

    const sourceUrl = item.file_url || item.original_file_url || item.external_url;
    if (!sourceUrl) return Response.json({ error: 'That item has no image file to work from' }, { status: 400 });

    const steps: Step[] = planOperations(operation);
    const env = Deno.env.toObject();
    const deadline = Date.now() + 100_000; // overall ~100s budget

    // Run each step, feeding one result into the next.
    let currentUrl = sourceUrl;
    const modelsUsed: string[] = [];
    try {
      for (const step of steps) {
        const cfg = resolveStepConfig(step, env);
        modelsUsed.push(cfg.model);
        currentUrl = await runModel(cfg.model, { [cfg.imageField]: currentUrl, ...cfg.extra }, token, deadline);
      }
    } catch (e) {
      if ((e as Error).message === 'PENDING') {
        return Response.json({ pending: true, message: "The photo service is taking longer than usual — it's still working. Try again on this photo in a minute." }, { status: 202 });
      }
      return Response.json({ error: `The enhancement didn't complete — ${(e as Error).message}. Your original is untouched.` }, { status: 502 });
    }

    // Pull the finished image and store it in the archive as a new item.
    const imgResp = await fetch(currentUrl);
    if (!imgResp.ok) return Response.json({ error: 'Could not retrieve the finished image' }, { status: 502 });
    const blob = await imgResp.blob();
    const baseName = (item.title || 'photo').replace(/\.[a-z0-9]+$/i, '');
    const file = new File([blob], `${baseName}-enhanced.jpg`, { type: blob.type || 'image/jpeg' });
    const uploaded = await sr.integrations.Core.UploadFile({ file });
    const newUrl = uploaded?.file_url;
    if (!newUrl) return Response.json({ error: 'Could not save the finished image' }, { status: 502 });

    const label = enhancementLabel(steps);
    const created = await sr.entities.ContentItem.create({
      title: `${baseName} (${label === 'restore+colourise' ? 'restored & colourised' : label === 'restore' ? 'restored' : 'colourised'})`,
      content_type: item.content_type || 'photo',
      ancestor_ids: item.ancestor_ids || [],
      branch_id: item.branch_id,
      file_url: newUrl,
      original_file_url: sourceUrl,
      enhanced_from_id: item.id,
      enhancement_type: label,
      enhancement_provider: `replicate:${modelsUsed.join(' + ')}`,
      description: `AI ${label} of "${item.title || 'the original'}". The original is preserved unchanged.`,
      review_status: 'staged',
    });

    await sr.entities.ActivityLog.create({
      action_type: 'edit',
      user_id: user.id,
      user_name: user.full_name,
      description: `Created a ${label} copy of "${item.title || 'a photo'}" (original preserved).`,
    }).catch(() => {});

    return Response.json({ success: true, new_content_item_id: created.id, new_file_url: newUrl, enhancement_type: label });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
});
