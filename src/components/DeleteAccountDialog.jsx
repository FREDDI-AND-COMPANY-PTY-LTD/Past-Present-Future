import React, { useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';

// Permanent account deletion. The family archive itself is preserved — only the
// person's sign-in and their claim on an ancestor profile are removed.
export default function DeleteAccountDialog({ open, onClose, user }) {
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleDelete = async () => {
    if (!understood) return;
    setBusy(true);
    setError('');
    try {
      const res = await base44.functions.invoke('deleteMyAccount', { confirm: true });
      if (res?.data?.error) throw new Error(res.data.error);
      await base44.auth.logout(window.location.origin);
    } catch (e) {
      setError(e?.response?.data?.error || e?.message || 'Your account could not be deleted just now.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4 animate-fade-in" onClick={onClose}>
      <div className="aged-card rounded-2xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-full bg-red-900/20 border border-red-800/30 flex items-center justify-center flex-shrink-0">
            <AlertTriangle size={18} className="text-red-400" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl text-parchment">Delete my account</h2>
            <p className="text-xs text-parchment/40 truncate">{user?.email}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-parchment/40 hover:text-parchment p-1">
            <X size={18} />
          </button>
        </div>

        <div className="rounded-lg bg-[#0D0B0A] border border-red-900/25 p-4 mb-4">
          <p className="text-sm text-parchment/70 mb-2">This cannot be undone. What happens:</p>
          <ul className="text-xs text-parchment/55 space-y-1.5 list-disc pl-4">
            <li>Your sign-in and personal details are permanently deleted.</li>
            <li>You lose access to this archive and any branch you helped build.</li>
            <li>Your ancestor profile is unlinked from your account, but the historical record — documents, events and claims you contributed — stays in the archive for the family.</li>
            <li>Branch admins are not able to restore your account afterwards.</li>
          </ul>
        </div>

        <label className="flex items-start gap-2.5 mb-4 cursor-pointer">
          <input
            type="checkbox"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
            className="mt-0.5 accent-[#C9913A]"
          />
          <span className="text-xs text-parchment/60">
            I understand my account will be permanently deleted and my access to the archive removed.
          </span>
        </label>

        {error && <p className="text-xs text-red-400 mb-3">{error}</p>}

        <div className="flex gap-2">
          <button
            onClick={handleDelete}
            disabled={!understood || busy}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-900/30 border border-red-800/40 text-red-300 text-sm font-semibold hover:bg-red-900/45 transition-colors disabled:opacity-40"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            Delete permanently
          </button>
          <button
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.25)] text-parchment/60 text-sm hover:text-amber-light transition-colors"
          >
            Keep my account
          </button>
        </div>
      </div>
    </div>
  );
}