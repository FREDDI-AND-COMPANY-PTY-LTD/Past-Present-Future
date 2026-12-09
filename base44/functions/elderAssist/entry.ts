import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { getUserBranchScope } from '../../shared/branchAdminAuth.ts';
import { resolveDecision, TOOLS } from './decide.ts';

// The Elder: one in-app assistant that turns a plain-language request into a
// single action from a fixed menu. This function is the "brain" — it reads the
// request and decides WHAT to do, but it performs NO writes itself. For an
// action that changes a record it returns a proposal the person confirms; the
// actual write then goes through that action's own already-authorised endpoint
// (e.g. mergeAncestorProfiles), so every change is gated twice. The guardrails
// (only real ids, admin-only writes, honest hand-off) live in ./decide.ts.

const year = (d?: string | null) => {
  if (!d) return '';
  const m = String(d).match(/\d{4}/);
  return m ? m[0] : '';
};

function personLine(a: any): string {
  const years = [year(a.birth_date), year(a.death_date)].filter(Boolean).join('–');
  const maiden = a.maiden_name ? ` (née ${a.maiden_name})` : '';
  const bits = [
    `id=${a.id}`,
    `${a.full_name || 'Unknown'}${maiden}`,
    years ? `(${years})` : '',
    a.birth_place ? `b. ${a.birth_place}` : '',
    a.review_status ? `[${a.review_status}]` : '',
  ].filter(Boolean);
  return bits.join(' · ');
}

const menuForPrompt = Object.entries(TOOLS)
  .filter(([k]) => !['handoff', 'clarify', 'smalltalk'].includes(k))
  .map(([k, v]) => `- ${k}: ${v.label}${v.wired ? '' : '  (not available to you directly yet)'}`)
  .join('\n');

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const message = (body.message || '').toString().slice(0, 2000);
    if (!message.trim()) return Response.json({ error: 'message is required' }, { status: 400 });
    const context = body.context || {};
    const currentAncestorId = context.ancestor_id || null;
    const currentContentItemId = context.content_item_id || null;

    const sr = base44.asServiceRole;

    // Who is this, and what may they act on?
    const { isGlobalAdmin, branchIds, ancestorIds: ownedAncestorIds } =
      await getUserBranchScope(base44, user);
    const canWrite = isGlobalAdmin || branchIds.size > 0;

    // The real records the person may act on — the only people the Elder is
    // allowed to name. Branch admins see their own branch; a global admin sees
    // all. Capped to keep the prompt bounded.
    const all = await sr.entities.Ancestor.list('-created_date', 500).catch(() => []);
    // A branch admin may only act within their branch; anyone else can point the
    // Elder at any person in the archive, because their request is only ever
    // queued for a branch admin to approve — never executed.
    const scoped = (all || []).filter((a: any) =>
      isGlobalAdmin || ownedAncestorIds.has(a.id) || branchIds.size === 0
    );
    const candidateIds = new Set<string>(scoped.map((a: any) => a.id));

    // Prefer the person in view + their likely duplicates at the top of the list.
    const current = currentAncestorId ? scoped.find((a: any) => a.id === currentAncestorId) : null;
    const listForPrompt = scoped.slice(0, 150);

    // The photo/document in view, if any.
    let currentItem: any = null;
    const itemIds = new Set<string>();
    if (currentContentItemId) {
      currentItem = await sr.entities.ContentItem.get(currentContentItemId).catch(() => null);
      if (currentItem) itemIds.add(currentItem.id);
    }

    // Open conflict flags on the person in view — what "clear this flag" can act on.
    const flagIds = new Set<string>();
    let flagsForPrompt: any[] = [];
    if (currentAncestorId) {
      const flags = await sr.entities.ConflictFlag.filter({ ancestor_id: currentAncestorId }).catch(() => []);
      flagsForPrompt = (flags || []).filter((f: any) => f.status === 'open' || f.review_state === 'open').slice(0, 10);
      for (const f of flagsForPrompt) flagIds.add(f.id);
    }

    const roleLabel = isGlobalAdmin ? 'a global administrator'
      : branchIds.size > 0 ? 'a branch administrator'
      : 'a family member (not an administrator)';

    const prompt = `You are "the Elder" — the warm, plain-spoken guide of a family history archive. You help everyone from children to older relatives, so you speak simply and kindly and keep replies short. You are a TOOL-USING assistant: you turn the person's request into ONE action from the menu below.

The person talking to you is ${roleLabel}.

ACTION MENU (choose exactly one "tool"):
${menuForPrompt}
Plus: tell_story, run_quiz, explain_relationship, report_problem, smalltalk, handoff, clarify.

IRON RULES — these keep you trustworthy:
1. You may ONLY refer to the people listed under PEOPLE below, and only by their exact id. NEVER invent a person or an id. If the person you need is not in the list, choose tool "clarify" and ask which record they mean.
2. Choose a tool ONLY if the request clearly matches it. If the request is not on the menu, choose "handoff" and briefly say so in handoff_reason — do NOT pretend you did something.
3. For "merge_ancestors": set keep_ancestor_id to the fuller / already-verified record and remove_ancestor_id to the duplicate. In confirmation_message, name plainly which person's record survives.
4. For "set_field": set target_ancestor_id (default to the person in view), "field" to one of [full_name, maiden_name, sex, birth_date, birth_place, death_date, death_place, residence_place, nationality, biography, bloodline, era], and "value" to the new value. For anything outside that list, choose "handoff".
5. For "set_relationship": the person IN VIEW is the subject. Set other_ancestor_id to the other person (from the list), relationship_category to "union" (marriage/partnership) or "parentage" (parent–child), and for parentage set relationship_role to "parent_of_subject" (the other person is the subject's parent) or "child_of_subject" (the other person is the subject's child).
6. For "resolve_flag": pick flag_id from the OPEN FLAGS listed below, and flag_action "dismiss" (not an issue) or "resolve" (sorted out). If none are listed, don't use this tool.
6b. For "enhance_photo" (restore / colourise an old photo): set content_item_id to the photo in view and enhance_operation to "restore", "colourise", or "both" (default "both").
7. If anything is ambiguous (which person, which photo, which flag), choose "clarify" rather than guessing. Never promise an outcome you can't see; be honest when something isn't yours to do.

${current ? `PERSON IN VIEW: ${personLine(current)}` : 'No specific person is open.'}
${currentItem ? `PHOTO/DOCUMENT IN VIEW: id=${currentItem.id} · ${currentItem.title || currentItem.content_type || 'item'}` : 'No specific photo is open.'}
${flagsForPrompt.length ? `OPEN FLAGS on the person in view:\n${flagsForPrompt.map((f: any) => `- id=${f.id} · ${f.flag_type || 'flag'}${f.dispute_description ? `: ${String(f.dispute_description).slice(0, 100)}` : ''}`).join('\n')}` : 'No open flags on the person in view.'}

PEOPLE you may act on (${listForPrompt.length} shown):
${listForPrompt.map(personLine).join('\n') || '(none in your scope)'}

THE PERSON SAYS: "${message}"

Return JSON with your chosen tool and only the fields that apply.`;

    const llm = await sr.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: 'object',
        properties: {
          tool: { type: 'string', enum: Object.keys(TOOLS) },
          keep_ancestor_id: { type: 'string' },
          remove_ancestor_id: { type: 'string' },
          target_ancestor_id: { type: 'string' },
          other_ancestor_id: { type: 'string' },
          content_item_id: { type: 'string' },
          field: { type: 'string' },
          value: { type: 'string' },
          relationship_category: { type: 'string', enum: ['union', 'parentage'] },
          relationship_role: { type: 'string', enum: ['parent_of_subject', 'child_of_subject'] },
          union_type: { type: 'string' },
          parentage_type: { type: 'string' },
          flag_id: { type: 'string' },
          flag_action: { type: 'string', enum: ['dismiss', 'resolve'] },
          enhance_operation: { type: 'string', enum: ['restore', 'colourise', 'both'] },
          confirmation_message: { type: 'string' },
          reply: { type: 'string' },
          clarification: { type: 'string' },
          handoff_reason: { type: 'string' },
        },
        required: ['tool', 'reply'],
      },
    }).catch((e: any) => ({ tool: 'handoff', reply: '', handoff_reason: `I had trouble understanding that (${e.message}).` }));

    const decision = resolveDecision(llm as Record<string, unknown>, {
      candidateIds,
      itemIds,
      flagIds,
      currentAncestorId,
      currentContentItemId,
      canWrite,
    });

    // For storytelling and relationship explanations the Elder actually writes the
    // answer here, from the record — a focused second pass so the reply is a real
    // story/explanation rather than the classifier's one-liner. Read-only.
    if ((decision.tool === 'tell_story' || decision.tool === 'explain_relationship') && current) {
      const byId = new Map(scoped.map((a: any) => [a.id, a]));
      const nameOf = (id?: string) => (id && byId.get(id)?.full_name) || null;
      const kids = scoped.filter((a: any) => a.mother_id === current.id || a.father_id === current.id).map((a: any) => a.full_name).filter(Boolean);
      const family = [
        nameOf(current.mother_id) && `mother ${nameOf(current.mother_id)}`,
        nameOf(current.father_id) && `father ${nameOf(current.father_id)}`,
        nameOf(current.partner_id) && `partner ${nameOf(current.partner_id)}`,
        kids.length ? `children ${kids.join(', ')}` : null,
      ].filter(Boolean).join('; ');
      const facts = personLine(current) + (family ? `\nFamily: ${family}` : '');
      const genPrompt = decision.tool === 'tell_story'
        ? `You are "the Elder", a warm family storyteller speaking to a family member (sometimes a child). In 120–180 words, tell a gentle, true-to-the-record short story about this person. Use ONLY the facts given — do not invent events, dates or places. If little is known, say so kindly and tell what the few facts suggest about their life and times. Warm, simple language.\n\nFACTS:\n${facts}`
        : `You are "the Elder". In 2–4 plain sentences, explain how this person connects to their family, using ONLY the facts given. Do not invent relationships. If the person asked about someone not in the facts, say you can only see the immediate family recorded here.\n\nFACTS:\n${facts}\n\nTHEY ASKED: "${message}"`;
      const gen = await sr.integrations.Core.InvokeLLM({ prompt: genPrompt }).catch(() => null);
      const text = typeof gen === 'string' ? gen : (gen && (gen.text || gen.output)) || null;
      if (text) decision.reply = text;
    }

    // Transcribe / summarise a scanned document — a vision read over the image
    // in view. Read-only; invents nothing.
    if (decision.tool === 'transcribe_document' && currentItem?.file_url) {
      const gen = await sr.integrations.Core.InvokeLLM({
        prompt: 'You are "the Elder". Read this old document image and give its text as faithfully as you can, then a one-line plain-language summary. Transcribe only what is legible; where words are unclear write [unclear]. Do not invent or guess content that is not visible.',
        file_urls: [currentItem.file_url],
      }).catch(() => null);
      const text = typeof gen === 'string' ? gen : (gen && (gen.text || gen.output)) || null;
      decision.reply = text || "I couldn't make out that document clearly enough to read it back. Opening it full-size may help.";
    }

    // A non-admin's change request is captured as a pending proposal in the
    // branch's review queue. The branch admin approves it there, and only then
    // is the same gated endpoint run — the record is untouched until then.
    if (decision.mode === 'queued' && decision.queue) {
      const target: any = decision.queue.target_type === 'ancestor'
        ? (all || []).find((a: any) => a.id === decision.queue!.target_id)
        : await sr.entities.ContentItem.get(decision.queue.target_id).catch(() => null);
      const branchId = target?.branch_id || null;
      const branch = branchId ? await sr.entities.Branch.get(branchId).catch(() => null) : null;
      const targetLabel = decision.queue.target_type === 'ancestor'
        ? (target?.full_name || '')
        : (target?.title || '');

      const proposal = await sr.entities.ElderProposal.create({
        tool: decision.tool,
        summary: `${TOOLS[decision.tool]?.label || decision.tool}${targetLabel ? ` — ${targetLabel}` : ''}`,
        fn: decision.execute?.fn || null,
        args: decision.execute?.args || {},
        target_type: decision.queue.target_type,
        target_id: decision.queue.target_id,
        target_label: targetLabel,
        request_text: message,
        confirm_message: decision.confirm_message || null,
        requested_by_id: user.id,
        requested_by_name: user.full_name || user.email || 'A family member',
        branch_id: branchId,
        branch_name: branch?.name || null,
        status: 'pending',
        review_state: 'open',
      }).catch(() => null);

      return Response.json({ decision: { ...decision, proposal_id: proposal?.id || null } });
    }

    return Response.json({ decision });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
});