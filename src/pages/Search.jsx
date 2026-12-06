import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Search as SearchIcon, Users, FileText } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import Layout from '@/components/Layout';
import AncestorAvatar from '@/components/AncestorAvatar';
import { formatAncestorName } from '@/lib/ancestorName';

// Global search across people and documents in the archive.
export default function Search() {
  const [query, setQuery] = useState('');
  const [ancestors, setAncestors] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      base44.entities.Ancestor.list('-created_date', 5000).catch(() => []),
      base44.entities.ContentItem.list('-created_date', 5000).catch(() => []),
    ]).then(([ancs, its]) => {
      setAncestors(ancs || []);
      setItems((its || []).filter((i) => !i.is_deleted && !i.parent_content_item_id));
    }).finally(() => setLoading(false));
  }, []);

  const q = query.trim().toLowerCase();

  const people = useMemo(() => {
    if (q.length < 2) return [];
    const hit = (v) => String(v || '').toLowerCase().includes(q);
    return ancestors.filter((a) =>
      hit(a.full_name) || hit(a.maiden_name) || hit(a.birth_place) || hit(a.death_place) ||
      hit(a.nationality) || hit(a.birth_date) || hit(a.death_date) || hit(a.occupation)
    ).slice(0, 60);
  }, [q, ancestors]);

  const documents = useMemo(() => {
    if (q.length < 2) return [];
    const hit = (v) => String(v || '').toLowerCase().includes(q);
    return items.filter((it) =>
      hit(it.title) || hit(it.description) || hit(it.transcribed_text) ||
      hit(it.english_translation) || hit(it.scan_reference) || hit(it.content_type)
    ).slice(0, 60);
  }, [q, items]);

  return (
    <Layout>
      <div className="px-6 lg:px-12 py-8 max-w-4xl mx-auto">
        <h1 className="font-display text-3xl text-parchment mb-2">Search the Archive</h1>
        <p className="text-sm text-parchment/50 mb-6">Find people and documents by name, place, date, occupation or text within records.</p>

        <div className="relative mb-8">
          <SearchIcon size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-parchment/40" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            placeholder="Search people and documents…"
            className="w-full min-h-[48px] bg-[#0D0B0A] border border-[rgba(201,145,58,0.25)] rounded-xl pl-11 pr-4 text-parchment placeholder-parchment/30 focus:border-[#C9913A] outline-none"
          />
        </div>

        {loading ? (
          <div className="aged-card rounded-xl h-40 animate-pulse" />
        ) : q.length < 2 ? (
          <p className="text-sm text-parchment/40">Type at least two characters to search.</p>
        ) : (
          <div className="space-y-8">
            <section>
              <h2 className="flex items-center gap-2 text-sm uppercase tracking-wide text-parchment/40 mb-3">
                <Users size={15} /> People <span className="text-parchment/30">({people.length})</span>
              </h2>
              {people.length === 0 ? (
                <p className="text-sm text-parchment/30">No people match.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {people.map((a) => (
                    <Link key={a.id} to={`/ancestor/${a.id}`} className="flex items-center gap-3 p-3 rounded-lg aged-card hover:bg-[rgba(201,145,58,0.06)] transition-colors">
                      <AncestorAvatar ancestor={a} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm text-parchment truncate">{formatAncestorName(a)}</p>
                        <p className="text-xs text-parchment/40 truncate">
                          {[a.birth_date, a.birth_place].filter(Boolean).join(' · ') || a.nationality || ''}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h2 className="flex items-center gap-2 text-sm uppercase tracking-wide text-parchment/40 mb-3">
                <FileText size={15} /> Documents <span className="text-parchment/30">({documents.length})</span>
              </h2>
              {documents.length === 0 ? (
                <p className="text-sm text-parchment/30">No documents match.</p>
              ) : (
                <div className="space-y-2">
                  {documents.map((it) => (
                    <Link key={it.id} to={`/content/${it.id}`} className="block p-3 rounded-lg aged-card hover:bg-[rgba(201,145,58,0.06)] transition-colors">
                      <p className="text-sm text-parchment truncate">{it.title || 'Untitled'}</p>
                      <p className="text-xs text-parchment/40 truncate">
                        {[it.content_type, it.scan_reference].filter(Boolean).join(' · ')}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </Layout>
  );
}
