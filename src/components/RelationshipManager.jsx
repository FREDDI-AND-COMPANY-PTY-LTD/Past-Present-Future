import React, { useState, useEffect, useCallback } from 'react';
import { base44 } from '@/api/base44Client';
import DarkSelect from '@/components/DarkSelect';
import DateSelectInput from '@/components/DateSelectInput';
import { Plus, Trash2, Loader2, Star, Users, Baby, X } from 'lucide-react';
import { formatAncestorName } from '@/lib/ancestorName';

const UNION_TYPES = [
  { value: 'marriage', label: 'Marriage' },
  { value: 'de_facto', label: 'De facto' },
  { value: 'civil_union', label: 'Civil union' },
  { value: 'partner', label: 'Partner' },
  { value: 'engaged', label: 'Engaged' },
];
const UNION_STATUS = [
  { value: 'current', label: 'Current' },
  { value: 'separated', label: 'Separated' },
  { value: 'divorced', label: 'Divorced' },
  { value: 'widowed', label: 'Widowed' },
  { value: 'annulled', label: 'Annulled' },
  { value: 'ended', label: 'Ended' },
];
const PARENTAGE_TYPES = [
  { value: 'biological', label: 'Biological' },
  { value: 'adoptive', label: 'Adoptive' },
  { value: 'step', label: 'Step' },
  { value: 'foster', label: 'Foster' },
  { value: 'guardian', label: 'Guardian' },
];
const LABEL = (list, v) => (list.find((o) => o.value === v) || {}).label || v;

const initialForm = () => ({
  kind: 'union', direction: 'parent_of', other: '',
  union_type: 'marriage', status: 'current', parentage_type: 'biological',
  start_date: '', end_date: '', place: '', is_primary: false,
});

export default function RelationshipManager({ ancestor, allAncestors = [], canEdit = true }) {
  const [rels, setRels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(initialForm);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        base44.entities.Relationship.filter({ from_ancestor_id: ancestor.id }).catch(() => []),
        base44.entities.Relationship.filter({ to_ancestor_id: ancestor.id }).catch(() => []),
      ]);
      const seen = new Set();
      const merged = [...(a || []), ...(b || [])].filter((r) => (seen.has(r.id) ? false : seen.add(r.id)));
      setRels(merged);
    } catch (_) { setRels([]); }
    setLoading(false);
  }, [ancestor.id]);

  useEffect(() => { load(); }, [load]);

  const nameFor = (aid) => {
    const a = allAncestors.find((x) => x.id === aid);
    return a ? formatAncestorName(a) : 'Unknown';
  };

  const otherOptions = allAncestors
    .filter((a) => a.id !== ancestor.id)
    .map((a) => ({ value: a.id, label: formatAncestorName(a) }));

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleAdd = async () => {
    if (!form.other) { setError('Choose the other person.'); return; }
    setSaving(true); setError(null);
    let rel;
    if (form.kind === 'union') {
      rel = {
        category: 'union', from_ancestor_id: ancestor.id, to_ancestor_id: form.other,
        union_type: form.union_type, status: form.status,
        start_date: form.start_date, end_date: form.end_date, place: form.place, is_primary: form.is_primary,
      };
    } else {
      const parent = form.direction === 'parent_of' ? ancestor.id : form.other;
      const child = form.direction === 'parent_of' ? form.other : ancestor.id;
      rel = {
        category: 'parentage', from_ancestor_id: parent, to_ancestor_id: child,
        parentage_type: form.parentage_type, start_date: form.start_date, is_primary: form.is_primary,
      };
    }
    if (ancestor.branch_id) rel.branch_id = ancestor.branch_id;
    try {
      const res = await base44.functions.invoke('manageRelationship', { action: 'create', relationship: rel });
      if (res.data?.error) throw new Error(res.data.error);
      setForm(initialForm()); setAdding(false);
      await load();
    } catch (e) { setError(e.message || 'Could not save relationship.'); }
    setSaving(false);
  };

  const handleDelete = async (relId) => {
    try {
      await base44.functions.invoke('manageRelationship', { action: 'delete', id: relId });
      await load();
    } catch (_) { /* leave list; next load reconciles */ }
  };

  const describe = (r) => {
    if (r.category === 'union') {
      const who = r.from_ancestor_id === ancestor.id ? r.to_ancestor_id : r.from_ancestor_id;
      const bits = [LABEL(UNION_TYPES, r.union_type)];
      if (r.status && r.status !== 'current') bits.push(LABEL(UNION_STATUS, r.status));
      if (r.start_date) bits.push(r.start_date);
      return { icon: <Users size={16} className="text-gold" />, title: nameFor(who), sub: bits.filter(Boolean).join(' · ') };
    }
    const isParent = r.from_ancestor_id === ancestor.id;
    const who = isParent ? r.to_ancestor_id : r.from_ancestor_id;
    return {
      icon: <Baby size={16} className="text-gold" />,
      title: `${isParent ? 'Parent of' : 'Child of'} ${nameFor(who)}`,
      sub: LABEL(PARENTAGE_TYPES, r.parentage_type),
    };
  };

  return (
    <div className="aged-card rounded-2xl p-6 mb-8">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-2xl text-parchment">Relationships &amp; Marriages</h2>
        {canEdit && !adding && (
          <button
            onClick={() => { setError(null); setAdding(true); }}
            className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)] transition-colors"
          >
            <Plus size={16} /> Add
          </button>
        )}
      </div>

      {loading ? (
        <div className="h-16 rounded-lg bg-[rgba(201,145,58,0.05)] animate-pulse" />
      ) : rels.length === 0 && !adding ? (
        <p className="text-sm text-parchment/40">No relationships recorded yet. Use Add to record a marriage, partnership or parent link — including second marriages, adoptive, step or foster relationships.</p>
      ) : (
        <div className="space-y-2">
          {rels.map((r) => {
            const d = describe(r);
            return (
              <div key={r.id} className="flex items-center gap-3 p-3 rounded-lg bg-[rgba(201,145,58,0.04)]">
                {d.icon}
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-parchment flex items-center gap-2">
                    {d.title}
                    {r.is_primary && <Star size={12} className="text-gold" title="Primary — shown on the family tree" />}
                  </p>
                  {d.sub && <p className="text-xs text-parchment/40">{d.sub}</p>}
                </div>
                {canEdit && (
                  <button onClick={() => handleDelete(r.id)} aria-label="Remove relationship" className="text-parchment/30 hover:text-red-400 transition-colors">
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {adding && (
        <div className="mt-4 p-4 rounded-xl border border-[rgba(201,145,58,0.2)] space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-parchment/70">New relationship</p>
            <button onClick={() => { setAdding(false); setError(null); }} className="text-parchment/40 hover:text-parchment"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <DarkSelect
              value={form.kind}
              onChange={(v) => setField('kind', v)}
              options={[{ value: 'union', label: 'Marriage / partnership' }, { value: 'parentage', label: 'Parent / child' }]}
              placeholder="Type of relationship"
            />
            {form.kind === 'parentage' && (
              <DarkSelect
                value={form.direction}
                onChange={(v) => setField('direction', v)}
                options={[{ value: 'parent_of', label: `${formatAncestorName(ancestor)} is the parent` }, { value: 'child_of', label: `${formatAncestorName(ancestor)} is the child` }]}
                placeholder="Direction"
              />
            )}
            <DarkSelect
              value={form.other}
              onChange={(v) => setField('other', v)}
              options={otherOptions}
              placeholder="Choose person"
            />
            {form.kind === 'union' ? (
              <>
                <DarkSelect value={form.union_type} onChange={(v) => setField('union_type', v)} options={UNION_TYPES} placeholder="Union type" />
                <DarkSelect value={form.status} onChange={(v) => setField('status', v)} options={UNION_STATUS} placeholder="Status" />
                <div><p className="text-xs text-parchment/40 mb-1">Began</p><DateSelectInput value={form.start_date} onChange={(v) => setField('start_date', v)} /></div>
                <div><p className="text-xs text-parchment/40 mb-1">Ended (if applicable)</p><DateSelectInput value={form.end_date} onChange={(v) => setField('end_date', v)} /></div>
                <input value={form.place} onChange={(e) => setField('place', e.target.value)} placeholder="Place (optional)" className="sm:col-span-2 min-h-[44px] bg-[#0D0B0A] border border-[rgba(201,145,58,0.2)] rounded-lg px-3 text-sm text-parchment focus:border-[#C9913A] outline-none" />
              </>
            ) : (
              <>
                <DarkSelect value={form.parentage_type} onChange={(v) => setField('parentage_type', v)} options={PARENTAGE_TYPES} placeholder="Parentage type" />
                <div><p className="text-xs text-parchment/40 mb-1">Date (e.g. adoption)</p><DateSelectInput value={form.start_date} onChange={(v) => setField('start_date', v)} /></div>
              </>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm text-parchment/70 cursor-pointer">
            <input type="checkbox" checked={form.is_primary} onChange={(e) => setField('is_primary', e.target.checked)} className="accent-[#C9913A]" />
            Show this one on the family tree (primary)
          </label>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button onClick={handleAdd} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold text-sm hover:opacity-90 disabled:opacity-50">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
