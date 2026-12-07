import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Printer, Download, GitBranch } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import Layout from '@/components/Layout';
import DarkSelect from '@/components/DarkSelect';
import { formatAncestorName } from '@/lib/ancestorName';

const polar = (cx, cy, r, deg) => { const a = (deg * Math.PI) / 180; return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }; };
function sector(cx, cy, ri, ro, a0, a1) {
  const p0 = polar(cx, cy, ro, a0), p1 = polar(cx, cy, ro, a1), p2 = polar(cx, cy, ri, a1), p3 = polar(cx, cy, ri, a0);
  const large = (a1 - a0) > 180 ? 1 : 0;
  return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} A ${ro} ${ro} 0 ${large} 1 ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} A ${ri} ${ri} 0 ${large} 0 ${p3.x.toFixed(1)} ${p3.y.toFixed(1)} Z`;
}
const short = (a) => { const n = formatAncestorName(a); return n.length > 22 ? n.slice(0, 21) + '…' : n; };

// Build ancestry cells: gen g has 2^g slots; cell i's father -> (g+1, 2i), mother -> (g+1, 2i+1).
function buildCells(rootId, byId, maxGen) {
  const gens = [];
  gens[0] = [rootId || null];
  for (let g = 1; g <= maxGen; g++) {
    const prev = gens[g - 1];
    const row = new Array(2 ** g).fill(null);
    prev.forEach((aid, i) => {
      const a = aid ? byId.get(aid) : null;
      if (a) { row[2 * i] = a.father_id && byId.has(a.father_id) ? a.father_id : null; row[2 * i + 1] = a.mother_id && byId.has(a.mother_id) ? a.mother_id : null; }
    });
    gens[g] = row;
  }
  return gens;
}

export default function AncestryChart() {
  const [params, setParams] = useSearchParams();
  const [ancestors, setAncestors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rootId, setRootId] = useState(params.get('id') || '');
  const [maxGen, setMaxGen] = useState(4);
  const [view, setView] = useState('pedigree');
  const svgRef = useRef(null);

  useEffect(() => {
    base44.entities.Ancestor.list('-created_date', 5000).then((a) => {
      const list = (a || []).filter((x) => !x.is_deleted);
      setAncestors(list);
      if (!rootId && list.length) setRootId(list[0].id);
    }).finally(() => setLoading(false));
  }, []);

  const byId = useMemo(() => new Map(ancestors.map((a) => [a.id, a])), [ancestors]);
  const gens = useMemo(() => (rootId ? buildCells(rootId, byId, maxGen) : []), [rootId, byId, maxGen]);
  const rootOptions = ancestors.map((a) => ({ value: a.id, label: formatAncestorName(a) }));

  const setRoot = (id) => { setRootId(id); setParams(id ? { id } : {}); };
  const printChart = () => window.print();
  const downloadSvg = () => {
    if (!svgRef.current) return;
    const blob = new Blob([svgRef.current.outerHTML], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'ancestry-fan.svg'; a.click(); URL.revokeObjectURL(url);
  };

  // Pedigree (bracket) layout
  const colW = 190, rowH = 46, leafRows = 2 ** maxGen;
  const pedH = leafRows * rowH, pedW = (maxGen + 1) * colW;
  const cellY = (g, i) => ((i + 0.5) * pedH) / (2 ** g);

  // Fan layout
  const fanCx = 440, fanCy = 440, hub = 46, ring = 74;
  const fanSize = hub + maxGen * ring + 10;

  return (
    <Layout>
      <style>{`@media print { body * { visibility: hidden !important; } #ancestry-chart, #ancestry-chart * { visibility: visible !important; } #ancestry-chart { position: absolute; left: 0; top: 0; } .no-print { display: none !important; } }`}</style>
      <div className="px-6 lg:px-12 py-8 max-w-6xl mx-auto">
        <div className="no-print">
          <h1 className="font-display text-3xl text-parchment mb-2">Ancestry Chart</h1>
          <p className="text-sm text-parchment/50 mb-5">Pedigree and fan views of a person's direct ancestors. Print or export to share at a gathering.</p>
          <div className="flex flex-wrap items-end gap-3 mb-6">
            <div className="min-w-[220px]">
              <p className="text-xs text-parchment/40 mb-1">Root person</p>
              <DarkSelect value={rootId} onChange={setRoot} options={rootOptions} placeholder="Choose a person" />
            </div>
            <div className="w-32">
              <p className="text-xs text-parchment/40 mb-1">Generations</p>
              <DarkSelect value={String(maxGen)} onChange={(v) => setMaxGen(Number(v))} options={[{ value: '3', label: '3' }, { value: '4', label: '4' }, { value: '5', label: '5' }]} />
            </div>
            <div className="flex rounded-lg overflow-hidden border border-[rgba(201,145,58,0.3)]">
              {['pedigree', 'fan'].map((v) => (
                <button key={v} onClick={() => setView(v)} className={`px-4 py-2.5 text-sm capitalize ${view === v ? 'bg-[rgba(201,145,58,0.18)] text-gold' : 'text-parchment/60'}`}>{v}</button>
              ))}
            </div>
            <button onClick={printChart} className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)]"><Printer size={16} /> Print / PDF</button>
            {view === 'fan' && <button onClick={downloadSvg} className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)]"><Download size={16} /> SVG</button>}
          </div>
        </div>

        {loading ? (
          <div className="aged-card rounded-xl h-64 animate-pulse" />
        ) : !rootId ? (
          <p className="text-sm text-parchment/40">No ancestors yet.</p>
        ) : (
          <div id="ancestry-chart" className="overflow-auto aged-card rounded-xl p-4">
            {view === 'pedigree' ? (
              <div className="relative" style={{ width: pedW, height: pedH, minWidth: pedW }}>
                <svg width={pedW} height={pedH} className="absolute inset-0 pointer-events-none">
                  {gens.slice(0, maxGen).map((row, g) => row.map((aid, i) => {
                    if (!aid) return null;
                    const x1 = g * colW + 150, y1 = cellY(g, i);
                    return [2 * i, 2 * i + 1].map((ci) => {
                      if (!gens[g + 1] || !gens[g + 1][ci]) return null;
                      const x2 = (g + 1) * colW + 20, y2 = cellY(g + 1, ci);
                      return <path key={`${g}-${i}-${ci}`} d={`M ${x1} ${y1} C ${x1 + 30} ${y1}, ${x2 - 30} ${y2}, ${x2} ${y2}`} stroke="rgba(201,145,58,0.35)" fill="none" />;
                    });
                  }))}
                </svg>
                {gens.map((row, g) => row.map((aid, i) => {
                  const a = aid ? byId.get(aid) : null;
                  const y = cellY(g, i);
                  return (
                    <div key={`${g}-${i}`} style={{ position: 'absolute', left: g * colW + 20, top: y - 18, width: 150, height: 36 }}>
                      {a ? (
                        <Link to={`/ancestor/${a.id}`} className="block h-full px-2 py-1 rounded-md bg-[rgba(201,145,58,0.08)] border border-[rgba(201,145,58,0.25)] hover:bg-[rgba(201,145,58,0.16)] overflow-hidden">
                          <p className="text-[11px] leading-tight text-parchment truncate">{short(a)}</p>
                          <p className="text-[9px] text-parchment/40 truncate">{[a.birth_date, a.death_date].filter(Boolean).join('–')}</p>
                        </Link>
                      ) : (
                        <div className="h-full px-2 py-1 rounded-md border border-dashed border-[rgba(201,145,58,0.15)]"><p className="text-[10px] text-parchment/25">unknown</p></div>
                      )}
                    </div>
                  );
                }))}
              </div>
            ) : (
              <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" width={fanSize * 2} height={fanSize + 20} viewBox={`${fanCx - fanSize} ${fanCy - fanSize} ${fanSize * 2} ${fanSize + 20}`} style={{ background: '#140F0B' }}>
                {/* hub */}
                {(() => { const r = byId.get(rootId); return (
                  <g>
                    <circle cx={fanCx} cy={fanCy} r={hub} fill="rgba(201,145,58,0.18)" stroke="#C9913A" />
                    <text x={fanCx} y={fanCy - 2} textAnchor="middle" fontSize="10" fill="#EDE3D0">{r ? short(r).split(' ')[0] : ''}</text>
                    <text x={fanCx} y={fanCy + 10} textAnchor="middle" fontSize="8" fill="rgba(237,227,208,0.6)">{r?.birth_date || ''}</text>
                  </g>
                ); })()}
                {gens.slice(1).map((row, gi) => { const g = gi + 1, cells = 2 ** g, span = 180 / cells, ri = hub + (g - 1) * ring, ro = hub + g * ring;
                  return row.map((aid, i) => {
                    const a = aid ? byId.get(aid) : null;
                    const a0 = 180 + i * span, a1 = a0 + span, mid = (a0 + a1) / 2;
                    const c = polar(fanCx, fanCy, (ri + ro) / 2, mid);
                    let rot = mid + 90; if (rot > 90 && rot < 270) rot += 180;
                    return (
                      <g key={`${g}-${i}`}>
                        <path d={sector(fanCx, fanCy, ri, ro, a0, a1)} fill={a ? 'rgba(201,145,58,0.1)' : 'rgba(201,145,58,0.02)'} stroke="rgba(201,145,58,0.3)" />
                        {a && <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="middle" fontSize={g >= 4 ? 7 : 9} fill="#EDE3D0" transform={`rotate(${rot.toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)})`}>{short(a)}</text>}
                      </g>
                    );
                  });
                })}
              </svg>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
