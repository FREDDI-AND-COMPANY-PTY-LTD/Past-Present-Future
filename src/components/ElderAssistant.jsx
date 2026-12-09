import React, { useState, useRef, useEffect, useCallback } from 'react';
import { base44 } from '@/api/base44Client';
import { Send, Loader2, Check, X, Sparkles, Flag, Undo2 } from 'lucide-react';

// The Elder — one in-app assistant with a single warm persona (the same one
// the children meet in storytelling and the quiz). You tell it in plain words
// what you want; it works out the one action that matches and either does it
// (photos) or proposes it for you to confirm (record changes). It can only do
// what it has a tool for — anything else, it says so honestly and points you
// to the right place. The decision-making and guardrails live server-side in
// the elderAssist function; this panel just carries the conversation and runs
// the confirmed action through its own existing endpoint.

const WELCOME =
  "I'm the Elder. Tell me in your own words what you'd like to do with this record — for example, \"this is the same person as …\", or \"re-crop the photo so everyone's face shows\". I'll check with you before I change anything.";

function isImageItem(i) {
  if (!i) return false;
  if (i.is_deleted) return false;
  const t = i.content_type;
  const imageish = ['photo', 'uncategorized', 'certificate', 'passport', 'identity_document', 'press_clipping', 'narrative', 'correspondence', 'memorial'];
  return (!!i.thumbnail_url || !!i.file_url) && (!t || imageish.includes(t));
}

export default function ElderAssistant({ ancestor = null, contentItems = [], currentUser = null, onChanged }) {
  const [messages, setMessages] = useState([{ from: 'elder', text: WELCOME }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  const say = useCallback((msg) => setMessages((m) => [...m, msg]), []);

  // If exactly one photo is in view, it's an unambiguous re-crop target.
  // With none or several, we send no photo id and the Elder asks which one.
  const photos = (contentItems || []).filter(isImageItem);
  const defaultPhotoId = photos.length === 1 ? photos[0].id : undefined;

  // Run a confirmed/auto action through its own existing endpoint.
  async function runExecute(execute) {
    const res = await base44.functions.invoke(execute.fn, execute.args).catch((e) => ({ error: e.message }));
    const payload = res?.data ?? res; // invoke may wrap the body in .data
    if (payload?.error) return { ok: false, text: `I couldn't finish that — ${payload.error}. Nothing has been changed.` };

    if (execute.fn === 'mergeAncestorProfiles') {
      const undo = payload?.merge_record_id ? { merge_record_id: payload.merge_record_id } : null;
      return {
        ok: true, changed: true, undo,
        text: `Done — I've merged them into "${payload.kept_name || 'the record you kept'}".${undo ? ' Changed your mind? Use Undo below.' : " (Heads up: I couldn't save an undo point for this one.)"}`,
      };
    }
    if (execute.fn === 'analyzeImageCrop') {
      if (payload?.skipped) return { ok: false, text: `I wasn't able to re-crop that one (${payload.reason}). You can adjust it by hand in the photo editor.` };
      const r = payload?.reasoning ? ` ${payload.reasoning}` : '';
      return { ok: true, text: `Done — I've re-framed it to keep everyone in the picture.${r} Take a look at the thumbnail, and if it's not quite right tell me "wider" or open the photo editor to nudge it.`, changed: true };
    }
    if (execute.fn === 'enhancePhoto') {
      if (payload?.pending) return { ok: false, text: payload.message || "It's still processing — try again on this photo in a minute." };
      const t = payload?.enhancement_type;
      const what = t === 'restore' ? 'restored' : t === 'colourise' ? 'colourised' : 'restored and colourised';
      return { ok: true, changed: true, text: `Done — I've made a ${what} copy and added it to the archive next to the original, which is untouched. Have a look, and keep it or delete it if you'd rather.` };
    }
    if (execute.fn === 'animatePhoto') {
      if (payload?.pending) return { ok: false, text: payload.message || "It's still rendering — check this photo again in a minute." };
      return { ok: true, changed: true, text: "Done — I've made a gentle moving version and saved it next to the original, which is untouched. Have a look, and keep it or delete it if you'd rather." };
    }
    if (execute.fn === 'generateAncestorBiography') return { ok: true, text: "Done — I've drafted a short life story and added it to the profile. Have a read, and change anything that's not right.", changed: true };
    if (execute.fn === 'updateAncestorField') return { ok: true, text: "Done — I've saved that detail.", changed: true };
    if (execute.fn === 'manageRelationship') return { ok: true, text: "Done — I've added that relationship.", changed: true };
    if (execute.fn === 'resolveReviewItem') return { ok: true, text: "Done — I've cleared that flag.", changed: true };
    return { ok: true, text: 'Done.', changed: true };
  }

  async function handleDecision(decision) {
    if (decision.mode === 'proposal') {
      say({ from: 'elder', text: decision.reply, proposal: { confirm_message: decision.confirm_message, execute: decision.execute } });
      return;
    }
    if (decision.mode === 'do') {
      say({ from: 'elder', text: decision.reply });
      setBusy(true);
      const out = await runExecute(decision.execute);
      setBusy(false);
      say({ from: 'elder', text: out.text });
      if (out.changed && onChanged) onChanged();
      return;
    }
    if (decision.mode === 'handoff') {
      say({ from: 'elder', text: decision.reply, canLog: !!decision.can_log });
      return;
    }
    // reply | clarify
    say({ from: 'elder', text: decision.reply });
  }

  async function send() {
    const message = input.trim();
    if (!message || busy) return;
    setInput('');
    say({ from: 'you', text: message });
    setBusy(true);
    const res = await base44.functions
      .invoke('elderAssist', { message, context: { ancestor_id: ancestor?.id || null, content_item_id: defaultPhotoId } })
      .catch((e) => ({ error: e.message }));
    setBusy(false);
    const payload = res?.data ?? res;
    if (payload?.error || !payload?.decision) {
      say({ from: 'elder', text: `Sorry — I had trouble with that just now${payload?.error ? ` (${payload.error})` : ''}. Please try again in a moment.` });
      return;
    }
    await handleDecision(payload.decision);
  }

  async function confirmProposal(idx, execute) {
    setMessages((m) => m.map((msg, i) => (i === idx ? { ...msg, proposal: { ...msg.proposal, resolved: 'confirmed' } } : msg)));
    setBusy(true);
    const out = await runExecute(execute);
    setBusy(false);
    say({ from: 'elder', text: out.text, undo: out.undo || undefined });
    if (out.changed && onChanged) onChanged();
  }

  async function undoMerge(idx, mergeRecordId) {
    setBusy(true);
    const res = await base44.functions.invoke('unmergeAncestorProfiles', { merge_record_id: mergeRecordId }).catch((e) => ({ error: e.message }));
    setBusy(false);
    const payload = res?.data ?? res;
    if (payload?.error) { say({ from: 'elder', text: `I couldn't undo that — ${payload.error}` }); return; }
    setMessages((m) => m.map((msg, i) => (i === idx ? { ...msg, undo: { ...msg.undo, done: true } } : msg)));
    say({ from: 'elder', text: `Undone — I've restored "${payload.restored_name || 'the profile'}", and the two are separate again.` });
    if (onChanged) onChanged();
  }

  function cancelProposal(idx) {
    setMessages((m) => m.map((msg, i) => (i === idx ? { ...msg, proposal: { ...msg.proposal, resolved: 'cancelled' } } : msg)));
    say({ from: 'elder', text: "No problem — I haven't changed anything." });
  }

  async function logToJason(sourceText) {
    setBusy(true);
    const ok = await base44.entities.ProblemReport.create({
      title: 'Elder hand-off: a request I could not complete',
      description: `A ${currentUser?.full_name || 'user'} asked the Elder assistant for something it couldn't do:\n\n"${sourceText}"\n\n${ancestor ? `While viewing: ${ancestor.full_name || ancestor.id}` : ''}`,
      source: 'ai_handoff',
      category: 'general_problem',
      ...(ancestor?.branch_id ? { branch_id: ancestor.branch_id } : {}),
    }).then(() => true).catch(() => false);
    setBusy(false);
    say({ from: 'elder', text: ok ? "I've flagged it to Jason with a note — he'll take a look." : "I wasn't able to send that just now. You can also use the Report a Problem option on your profile menu." });
  }

  return (
    <div className="aged-card rounded-2xl p-6 mb-8">
      <div className="flex items-center gap-2 mb-4">
        <Sparkles className="w-5 h-5 text-gold" />
        <h2 className="font-display text-2xl text-parchment">Ask the Elder</h2>
      </div>

      <div ref={scrollRef} className="max-h-80 overflow-y-auto space-y-3 mb-4 pr-1">
        {messages.map((m, i) => (
          <div key={i} className={m.from === 'you' ? 'text-right' : 'text-left'}>
            <div className={`inline-block rounded-2xl px-4 py-2 text-sm max-w-[85%] ${m.from === 'you' ? 'bg-gold/20 text-parchment' : 'bg-black/20 text-parchment/90'}`}>
              {m.text}
            </div>

            {m.proposal && !m.proposal.resolved && (
              <div className="mt-2 rounded-xl border border-gold/30 bg-black/20 p-3 text-left">
                <p className="text-sm text-parchment/90 mb-3">{m.proposal.confirm_message}</p>
                <div className="flex gap-2">
                  <button onClick={() => confirmProposal(i, m.proposal.execute)} disabled={busy}
                    className="inline-flex items-center gap-1 rounded-lg bg-gold/80 hover:bg-gold text-charcoal px-3 py-1.5 text-sm font-medium disabled:opacity-50">
                    <Check className="w-4 h-4" /> Yes, go ahead
                  </button>
                  <button onClick={() => cancelProposal(i)} disabled={busy}
                    className="inline-flex items-center gap-1 rounded-lg border border-parchment/30 text-parchment/80 px-3 py-1.5 text-sm hover:bg-black/20 disabled:opacity-50">
                    <X className="w-4 h-4" /> No
                  </button>
                </div>
              </div>
            )}
            {m.proposal?.resolved === 'confirmed' && <p className="text-xs text-parchment/40 mt-1">Confirmed</p>}
            {m.proposal?.resolved === 'cancelled' && <p className="text-xs text-parchment/40 mt-1">Cancelled</p>}

            {m.canLog && (
              <div className="mt-2 text-left">
                <button onClick={() => logToJason(m.text)} disabled={busy}
                  className="inline-flex items-center gap-1 rounded-lg border border-gold/30 text-gold px-3 py-1.5 text-xs hover:bg-gold/10 disabled:opacity-50">
                  <Flag className="w-3.5 h-3.5" /> Flag this to Jason
                </button>
              </div>
            )}

            {m.undo && !m.undo.done && (
              <div className="mt-2 text-left">
                <button onClick={() => undoMerge(i, m.undo.merge_record_id)} disabled={busy}
                  className="inline-flex items-center gap-1 rounded-lg border border-gold/30 text-gold px-3 py-1.5 text-xs hover:bg-gold/10 disabled:opacity-50">
                  <Undo2 className="w-3.5 h-3.5" /> Undo this merge
                </button>
              </div>
            )}
            {m.undo?.done && <p className="text-xs text-parchment/40 mt-1">Merge undone</p>}
          </div>
        ))}
        {busy && (
          <div className="text-left">
            <div className="inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-sm bg-black/20 text-parchment/60">
              <Loader2 className="w-4 h-4 animate-spin" /> thinking…
            </div>
          </div>
        )}
      </div>

      <div className="flex items-end gap-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          rows={2}
          placeholder="Tell the Elder what you'd like to do…"
          className="flex-1 resize-none rounded-xl bg-black/20 border border-parchment/20 text-parchment placeholder:text-parchment/30 px-3 py-2 text-sm focus:outline-none focus:border-gold/50"
        />
        <button onClick={send} disabled={busy || !input.trim()}
          className="inline-flex items-center justify-center rounded-xl bg-gold/80 hover:bg-gold text-charcoal w-10 h-10 disabled:opacity-40">
          <Send className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
