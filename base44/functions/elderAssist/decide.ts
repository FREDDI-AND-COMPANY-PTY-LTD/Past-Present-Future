// The Elder's decision logic — pure (only a shared field whitelist imported),
// so it can be unit tested on its own. Given the LLM's classification plus the
// real, in-scope records, it produces a safe "decision" the frontend acts on.
// This layer is where the guardrails live: it never trusts an id the LLM
// invented, never lets a non-admin reach a write tool, and turns anything it
// can't do into an honest hand-off.

import { isEditableField, fieldLabel } from '../../shared/ancestorFields.ts';

// The full tool menu. `wired` marks the actions the frontend can execute today;
// everything else is a real app capability the Elder points you to instead of
// pretending to do. `write` marks actions that change a record (admin-gated).
export const TOOLS = {
  merge_ancestors:      { write: true,  wired: true,  label: 'merge two people into one' },
  recrop_photo:         { write: true,  wired: true,  label: 're-crop a photo to show everyone' },
  set_field:            { write: true,  wired: true,  label: 'change a detail like a maiden name' },
  set_relationship:     { write: true,  wired: true,  label: 'add or change a relationship' },
  resolve_flag:         { write: true,  wired: true,  label: 'clear a flagged review item' },
  integrate_link:       { write: true,  wired: false, label: 'accept a shared record from another branch' },
  rotate_photo:         { write: true,  wired: false, label: 'rotate or straighten a scan' },
  enhance_photo:        { write: true,  wired: true,  label: 'restore or colourise a photo' },
  animate_photo:        { write: true,  wired: true,  label: 'make a portrait gently move' },
  recapture_page:       { write: true,  wired: false, label: 're-take a page of a document' },
  review_queue:         { write: false, wired: false, label: 'see or approve items waiting in the review queue' },
  write_bio:            { write: false, wired: true,  label: 'draft a short biography' },
  transcribe_document:  { write: false, wired: true,  label: 'read out an old document' },
  export_tree:          { write: false, wired: false, label: 'download the family tree' },
  invite_branch:        { write: false, wired: false, label: 'invite someone to a branch' },
  explain_relationship: { write: false, wired: true,  label: 'explain how two people are related' },
  tell_story:           { write: false, wired: true,  label: 'tell a story about an ancestor' },
  run_quiz:             { write: false, wired: false, label: 'run the family quiz' },
  report_problem:       { write: false, wired: false, label: 'flag something to Jason' },
  smalltalk:            { write: false, wired: false, label: 'chat' },
  handoff:              { write: false, wired: false, label: 'hand off' },
  clarify:              { write: false, wired: false, label: 'ask which one' },
} as const;

export type ToolName = keyof typeof TOOLS;

// Accurate, Elder-voiced directions for capabilities that exist but aren't
// wired to the Elder yet. Authored here (not by the LLM) so the hand-off is
// always truthful about where a thing is actually done.
export const WHERE: Partial<Record<ToolName, string>> = {
  integrate_link:
    "Accepting a record shared from another branch is done in the Family Links area, so you can see it in full before it's brought in — open that and approve it there.",
  review_queue:
    "Everything waiting for you is on the Review page — open it and you can look at each item and approve or set it aside. It's best to see them there rather than have me approve them unseen.",
  rotate_photo:
    "To straighten or rotate a scan, open the photo and use the crop/rotate editor.",
  recapture_page:
    "To replace one page of a document, open it and use Re-capture page — it swaps just that page and keeps the rest.",
  export_tree:
    "To save the whole family tree as a file, go to the Archive page and tap Download GEDCOM.",
  invite_branch:
    "To invite someone to your branch, open the branch and use Invite — you'll enter their email, and the form takes care of the rest.",
  run_quiz:
    "The family quiz is on the Quiz page — tap Quiz in the menu to start, and see how well you know the family!",
};

export interface ElderContext {
  candidateIds: Set<string>;        // real ancestor ids the user may act on
  itemIds: Set<string>;             // real content item ids in view/scope
  flagIds?: Set<string>;            // open conflict-flag ids on the person in view
  currentAncestorId?: string | null;
  currentContentItemId?: string | null;
  canWrite: boolean;                // branch admin or global admin
}

export interface Decision {
  mode: 'proposal' | 'do' | 'queued' | 'reply' | 'clarify' | 'handoff';
  tool: ToolName;
  reply: string;                    // what the Elder says
  confirm_message?: string;         // shown above Confirm/Cancel for proposals
  execute?: { fn: string; args: Record<string, unknown> };
  queue?: { target_type: 'ancestor' | 'content_item'; target_id: string }; // record a non-admin's request is filed against
  can_log?: boolean;                // offer "log it to Jason" via ProblemReport
}

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

// The Elder's standard honest-boundary close, used whenever it can't act.
const OFFER_LOG = " If that's not where you expected, tell me and I can flag it to Jason for you.";

export function resolveDecision(llm: Record<string, unknown>, ctx: ElderContext): Decision {
  const decision = evaluateTool(llm, ctx);
  const spec = TOOLS[decision.tool];

  // A write tool for someone who isn't a branch/global admin is never executed.
  // When it has a gated endpoint behind it, the request is captured as a pending
  // proposal for that branch's review queue instead: the branch admin approves
  // it there, and only then is the same endpoint run. Nothing is touched now.
  if (spec.write && !ctx.canWrite) {
    if (decision.execute && decision.queue) {
      return {
        mode: 'queued',
        tool: decision.tool,
        reply:
          "That changes a record, so it isn't mine to make — I've passed it to your branch admin to approve. Nothing has been changed yet.",
        confirm_message: decision.confirm_message,
        execute: decision.execute,
        queue: decision.queue,
      };
    }
    return {
      mode: 'handoff',
      tool: decision.tool,
      reply:
        "That's a change only a branch admin can make, so I haven't touched anything. If you let your branch admin know, they can do it — or I can flag it for you.",
      can_log: true,
    };
  }

  return decision;
}

function evaluateTool(llm: Record<string, unknown>, ctx: ElderContext): Decision {
  const rawTool = str(llm.tool) as ToolName | null;
  const tool: ToolName = rawTool && rawTool in TOOLS ? rawTool : 'handoff';
  const llmReply = str(llm.reply);

  switch (tool) {
    case 'merge_ancestors': {
      const keep = str(llm.keep_ancestor_id);
      const remove = str(llm.remove_ancestor_id);
      // Anti-hallucination: both ids must be real records the user may act on.
      const keepOk = keep && ctx.candidateIds.has(keep);
      const removeOk = remove && ctx.candidateIds.has(remove);
      if (!keepOk || !removeOk || keep === remove) {
        return {
          mode: 'clarify',
          tool: 'clarify',
          reply:
            str(llm.clarification) ||
            "I want to be sure I've got the right two people before I merge anything. Which record should I keep, and which one is the duplicate?",
        };
      }
      return {
        mode: 'proposal',
        tool,
        reply: llmReply || 'I can merge those two into one person.',
        confirm_message:
          str(llm.confirmation_message) ||
          "I'll merge these two into one and keep the fuller record. You can undo it straight afterwards. Go ahead?",
        execute: {
          fn: 'mergeAncestorProfiles',
          args: { keep_ancestor_id: keep, remove_ancestor_id: remove },
        },
        queue: { target_type: 'ancestor', target_id: keep },
      };
    }

    case 'recrop_photo': {
      const cid = str(llm.content_item_id) || ctx.currentContentItemId || null;
      // Must be a real item: the one in view, or one the LLM named that exists.
      const cidOk = cid && (cid === ctx.currentContentItemId || ctx.itemIds.has(cid));
      if (!cidOk) {
        return {
          mode: 'clarify',
          tool: 'clarify',
          reply:
            str(llm.clarification) ||
            "Which photo would you like me to re-crop? Open the one you mean and ask me again.",
        };
      }
      return {
        mode: 'do',
        tool,
        reply: llmReply || "I'll re-frame it so everyone's head is in the picture — one moment.",
        execute: { fn: 'analyzeImageCrop', args: { content_item_id: cid } },
        queue: { target_type: 'content_item', target_id: cid },
      };
    }

    case 'enhance_photo': {
      const cid = str(llm.content_item_id) || ctx.currentContentItemId || null;
      const cidOk = cid && (cid === ctx.currentContentItemId || ctx.itemIds.has(cid));
      if (!cidOk) {
        return {
          mode: 'clarify',
          tool: 'clarify',
          reply: str(llm.clarification) || 'Which photo should I restore? Open the one you mean and ask me again.',
        };
      }
      const op = str(llm.enhance_operation) || 'both';
      return {
        mode: 'do',
        tool,
        reply: llmReply || "I'll make a restored, colourised copy — this can take a minute. Your original stays exactly as it is.",
        execute: { fn: 'enhancePhoto', args: { content_item_id: cid, operation: op } },
        queue: { target_type: 'content_item', target_id: cid },
      };
    }

    case 'animate_photo': {
      const cid = str(llm.content_item_id) || ctx.currentContentItemId || null;
      const cidOk = cid && (cid === ctx.currentContentItemId || ctx.itemIds.has(cid));
      if (!cidOk) {
        return {
          mode: 'clarify',
          tool: 'clarify',
          reply: str(llm.clarification) || 'Which photo should I bring to life? Open the one you mean and ask me again.',
        };
      }
      return {
        mode: 'do',
        tool,
        reply: llmReply || "I'll make a gentle moving version — this takes a minute. The original photo stays exactly as it is.",
        execute: { fn: 'animatePhoto', args: { content_item_id: cid } },
        queue: { target_type: 'content_item', target_id: cid },
      };
    }

    case 'set_field': {
      const aid = str(llm.target_ancestor_id) || ctx.currentAncestorId || null;
      const field = str(llm.field);
      let value = llm.value;
      if (typeof value === 'string') value = value.trim();
      if (!aid || !ctx.candidateIds.has(aid)) {
        return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || 'Whose record should I change? Open the person first.' };
      }
      if (!field || !isEditableField(field)) {
        return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || "I can change details like a name, maiden name, dates, places, nationality or the biography. Which one did you mean?" };
      }
      if (value == null || String(value).trim() === '') {
        return { mode: 'clarify', tool: 'clarify', reply: `What should I set the ${fieldLabel(field)} to?` };
      }
      return {
        mode: 'proposal',
        tool,
        reply: llmReply || `I can set the ${fieldLabel(field)}.`,
        confirm_message:
          str(llm.confirmation_message) ||
          `Set the ${fieldLabel(field)} to "${value}"? Go ahead?`,
        execute: { fn: 'updateAncestorField', args: { ancestor_id: aid, field, value } },
        queue: { target_type: 'ancestor', target_id: aid },
      };
    }

    case 'set_relationship': {
      const subject = ctx.currentAncestorId || null;
      const other = str(llm.other_ancestor_id);
      const category = str(llm.relationship_category); // 'union' | 'parentage'
      const role = str(llm.relationship_role);         // parentage: 'parent_of_subject' | 'child_of_subject'
      if (!subject || !ctx.candidateIds.has(subject)) {
        return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || 'Open the person first, then tell me the relationship to add.' };
      }
      if (!other || !ctx.candidateIds.has(other) || other === subject) {
        return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || "Who's the other person? I couldn't match them to a record — tell me their name as it appears in the archive." };
      }
      if (category !== 'union' && category !== 'parentage') {
        return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || 'Is this a marriage/partnership, or a parent–child link?' };
      }
      let relationship: Record<string, unknown>;
      if (category === 'union') {
        relationship = {
          category: 'union', from_ancestor_id: subject, to_ancestor_id: other,
          union_type: str(llm.union_type) || 'marriage', status: 'current', is_primary: true,
        };
      } else {
        // parentage: from = parent, to = child
        const parentId = role === 'child_of_subject' ? subject : other;
        const childId = role === 'child_of_subject' ? other : subject;
        relationship = {
          category: 'parentage', from_ancestor_id: parentId, to_ancestor_id: childId,
          parentage_type: str(llm.parentage_type) || 'biological', is_primary: true,
        };
      }
      return {
        mode: 'proposal',
        tool,
        reply: llmReply || 'I can add that relationship.',
        confirm_message: str(llm.confirmation_message) || 'Add this relationship? Go ahead?',
        execute: { fn: 'manageRelationship', args: { action: 'create', relationship } },
        queue: { target_type: 'ancestor', target_id: subject },
      };
    }

    case 'resolve_flag': {
      const flags = ctx.flagIds && ctx.flagIds.size ? [...ctx.flagIds] : [];
      if (flags.length === 0) {
        return { mode: 'reply', tool: 'clarify', reply: "There are no open flags on this record for me to clear." };
      }
      let flagId = str(llm.flag_id);
      if (!flagId || !ctx.flagIds!.has(flagId)) {
        if (flags.length === 1) flagId = flags[0];           // unambiguous
        else return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || "There's more than one flag here — which one should I clear?" };
      }
      const action = str(llm.flag_action) === 'resolve' ? 'resolve' : 'dismiss';
      return {
        mode: 'proposal',
        tool,
        reply: llmReply || 'I can clear that flag.',
        confirm_message:
          str(llm.confirmation_message) ||
          (action === 'resolve'
            ? "Mark this flag as resolved? This clears the flag; it doesn't change the record itself. Go ahead?"
            : "Clear this flag as 'not an issue'? This only clears the flag, nothing on the record changes. Go ahead?"),
        execute: { fn: 'resolveReviewItem', args: { source_entity: 'ConflictFlag', id: flagId, action } },
        queue: { target_type: 'ancestor', target_id: ctx.currentAncestorId! },
      };
    }

    case 'transcribe_document': {
      const cid = str(llm.content_item_id) || ctx.currentContentItemId || null;
      const cidOk = cid && (cid === ctx.currentContentItemId || ctx.itemIds.has(cid));
      if (!cidOk) {
        return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || 'Which document should I read? Open it and ask me again.' };
      }
      // Read-only; the transcription itself is produced in entry.ts (vision pass).
      return { mode: 'reply', tool, reply: llmReply || 'Let me take a look at that…' };
    }

    case 'write_bio': {
      const aid = str(llm.target_ancestor_id) || ctx.currentAncestorId || null;
      if (!aid || !ctx.candidateIds.has(aid)) {
        return { mode: 'clarify', tool: 'clarify', reply: str(llm.clarification) || 'Whose life story should I draft? Open the person first.' };
      }
      return {
        mode: 'do',
        tool,
        reply: llmReply || "I'll draft a short life story from what we have — one moment.",
        execute: { fn: 'generateAncestorBiography', args: { ancestor_id: aid } },
      };
    }

    case 'tell_story':
    case 'explain_relationship':
    case 'smalltalk': {
      // Harmless read/chat — the Elder answers in its own voice. For
      // explain_relationship the LLM answers from the context it was given;
      // if it had nothing to go on it will have said so.
      return {
        mode: 'reply',
        tool,
        reply: llmReply || "I'm here to help — what would you like to do?",
      };
    }

    case 'report_problem': {
      return {
        mode: 'handoff',
        tool,
        reply: llmReply || "I can flag this to Jason for you with a note. Want me to send it?",
        can_log: true,
      };
    }

    case 'handoff': {
      return {
        mode: 'handoff',
        tool,
        reply: (str(llm.handoff_reason) || llmReply ||
          "That's not something I can do from here.") + OFFER_LOG,
        can_log: true,
      };
    }

    case 'clarify': {
      return {
        mode: 'clarify',
        tool,
        reply: str(llm.clarification) || llmReply || 'Could you tell me a little more about what you need?',
      };
    }

    default: {
      // A known capability that isn't wired to the Elder yet: point to where it
      // is actually done, truthfully, and offer to flag it.
      const where = WHERE[tool];
      return {
        mode: 'handoff',
        tool,
        reply: (where || "I can't do that one from here yet.") + OFFER_LOG,
        can_log: true,
      };
    }
  }
}