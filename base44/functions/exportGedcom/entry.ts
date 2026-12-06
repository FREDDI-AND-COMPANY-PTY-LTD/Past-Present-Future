import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// Past-Present-Future — GEDCOM 5.5.1 export (relationship-aware).
// Each Ancestor -> INDI. Families come from the Relationship entity when
// present (unions with marriage dates/places/divorce; parentage with PEDI for
// adoptive/foster), falling back to the denormalised father_id/mother_id/
// partner_id pointers so older data still exports. Exports to Ancestry,
// MyHeritage, FamilySearch and desktop genealogy software.

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function escText(v) {
  return String(v == null ? '' : v).replace(/\r?\n/g, ' ').replace(/@/g, '@@').trim();
}
function gedDate(v) {
  if (!v) return '';
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})$/);
  if (m) return `${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
  return escText(s);
}
function gedName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '/Unknown/';
  if (parts.length === 1) return `${escText(parts[0])} //`;
  const surname = parts.pop();
  return `${escText(parts.join(' '))} /${escText(surname)}/`;
}
function sexCode(sex) {
  const s = String(sex || '').trim().toLowerCase();
  if (s.startsWith('m')) return 'M';
  if (s.startsWith('f')) return 'F';
  return '';
}
function emitNote(lines, level, text) {
  if (!text) return;
  const paras = String(text).replace(/\r/g, '').split('\n');
  let first = true;
  paras.forEach((para) => {
    let s = para;
    const chunks = [];
    while (s.length > 200) { chunks.push(s.slice(0, 200)); s = s.slice(200); }
    chunks.push(s);
    chunks.forEach((chunk, ci) => {
      if (first) { lines.push(`${level} NOTE ${escText(chunk)}`); first = false; }
      else if (ci === 0) lines.push(`${level + 1} CONT ${escText(chunk)}`);
      else lines.push(`${level + 1} CONC ${escText(chunk)}`);
    });
  });
}
const coupleKey = (a, b) => [a, b].sort().join('|');
function pediFor(type) {
  if (type === 'adoptive') return 'adopted';
  if (type === 'foster' || type === 'guardian') return 'foster';
  return ''; // biological/step -> birth implied; no PEDI line
}

function buildGedcom(ancestors, relationships) {
  const lines = [];
  const indiXref = new Map();
  const ancById = new Map();
  ancestors.forEach((a, i) => { indiXref.set(a.id, `@I${i + 1}@`); ancById.set(a.id, a); });

  // Families from denormalised parent links.
  const famByKey = new Map();
  const pkey = (f, m) => `couple:${coupleKey(f || '0', m || '0')}`;
  ancestors.forEach((a) => {
    if (a.father_id || a.mother_id) {
      const key = pkey(a.father_id, a.mother_id);
      if (!famByKey.has(key)) {
        famByKey.set(key, { husb: indiXref.has(a.father_id) ? a.father_id : null, wife: indiXref.has(a.mother_id) ? a.mother_id : null, children: new Set() });
      }
      famByKey.get(key).children.add(a.id);
    }
  });
  const findCoupleFam = (x, y) => {
    for (const f of famByKey.values()) if ((f.husb === x && f.wife === y) || (f.husb === y && f.wife === x)) return f;
    return null;
  };

  // Enrich / add families from union relationships (marriage dates, multiple marriages).
  (relationships || []).filter((r) => r.category === 'union' && indiXref.has(r.from_ancestor_id) && indiXref.has(r.to_ancestor_id)).forEach((r) => {
    const aMale = sexCode((ancById.get(r.from_ancestor_id) || {}).sex) === 'M';
    const aFemale = sexCode((ancById.get(r.from_ancestor_id) || {}).sex) === 'F';
    let husb, wife;
    if (aFemale) { wife = r.from_ancestor_id; husb = r.to_ancestor_id; }
    else { husb = r.from_ancestor_id; wife = r.to_ancestor_id; }
    const existing = findCoupleFam(husb, wife);
    const target = existing || { husb, wife, children: new Set() };
    target.marr = r.start_date || target.marr;
    target.place = r.place || target.place;
    target.status = r.status || target.status;
    target.end = r.end_date || target.end;
    if (!existing) famByKey.set(`union:${coupleKey(husb, wife)}`, target);
  });

  // Back-compat: partner_id pairs not covered by any family.
  const seenPartner = new Set();
  ancestors.forEach((a) => {
    if (!a.partner_id || !indiXref.has(a.partner_id)) return;
    const k = coupleKey(a.id, a.partner_id);
    if (seenPartner.has(k)) return;
    seenPartner.add(k);
    if (findCoupleFam(a.id, a.partner_id)) return;
    const husb = sexCode(a.sex) === 'F' ? a.partner_id : a.id;
    const wife = sexCode(a.sex) === 'F' ? a.id : a.partner_id;
    famByKey.set(`partner:${k}`, { husb, wife, children: new Set() });
  });

  // Child -> PEDI from non-biological parentage relationships.
  const childPedi = new Map();
  (relationships || []).filter((r) => r.category === 'parentage' && indiXref.has(r.to_ancestor_id)).forEach((r) => {
    const pedi = pediFor(r.parentage_type);
    if (pedi && !childPedi.has(r.to_ancestor_id)) childPedi.set(r.to_ancestor_id, pedi);
  });

  // Attach children to their parents' family from parentage relationships
  // (covers children, e.g. adoptive, that have no denormalised father/mother).
  const parentageByChild = new Map();
  (relationships || []).filter((r) => r.category === 'parentage' && indiXref.has(r.from_ancestor_id) && indiXref.has(r.to_ancestor_id)).forEach((r) => {
    if (!parentageByChild.has(r.to_ancestor_id)) parentageByChild.set(r.to_ancestor_id, []);
    parentageByChild.get(r.to_ancestor_id).push(r.from_ancestor_id);
  });
  for (const [child, parents] of parentageByChild) {
    let father = null, mother = null;
    parents.forEach((p) => { const s = sexCode((ancById.get(p) || {}).sex); if (s === 'F' && !mother) mother = p; else if (!father) father = p; });
    let fam = findCoupleFam(father, mother);
    if (!fam) { fam = { husb: father, wife: mother, children: new Set() }; famByKey.set(`parentage:${coupleKey(father || '0', mother || '0')}`, fam); }
    fam.children.add(child);
  }

  // Assign FAM xrefs and index spouse/child family links.
  const famXref = new Map();
  const fams = new Map();
  const famc = new Map();
  let fi = 0;
  for (const [key, fam] of famByKey) {
    const xref = `@F${++fi}@`;
    famXref.set(key, xref);
    fam._xref = xref;
    if (fam.husb) { if (!fams.has(fam.husb)) fams.set(fam.husb, []); fams.get(fam.husb).push(xref); }
    if (fam.wife) { if (!fams.has(fam.wife)) fams.set(fam.wife, []); fams.get(fam.wife).push(xref); }
    fam.children.forEach((cid) => { if (!famc.has(cid)) famc.set(cid, xref); });
  }

  const today = gedDate(new Date().toISOString().slice(0, 10));
  lines.push('0 HEAD');
  lines.push('1 SOUR Past-Present-Future');
  lines.push('2 NAME Past-Present-Future Family Archive');
  lines.push('2 VERS 1.0');
  lines.push('1 DEST ANY');
  lines.push(`1 DATE ${today}`);
  lines.push('1 SUBM @SUB1@');
  lines.push('1 GEDC');
  lines.push('2 VERS 5.5.1');
  lines.push('2 FORM LINEAGE-LINKED');
  lines.push('1 CHAR UTF-8');
  lines.push('0 @SUB1@ SUBM');
  lines.push('1 NAME Past-Present-Future');

  ancestors.forEach((a) => {
    lines.push(`0 ${indiXref.get(a.id)} INDI`);
    lines.push(`1 NAME ${gedName(a.full_name)}`);
    if (a.maiden_name && sexCode(a.sex) === 'F') {
      lines.push(`1 NAME ${gedName((String(a.full_name || '').trim().split(/\s+/).slice(0, -1).join(' ') + ' ' + a.maiden_name).trim())}`);
      lines.push('2 TYPE maiden');
    }
    const sx = sexCode(a.sex);
    if (sx) lines.push(`1 SEX ${sx}`);
    if (a.birth_date || a.birth_place) { lines.push('1 BIRT'); if (a.birth_date) lines.push(`2 DATE ${gedDate(a.birth_date)}`); if (a.birth_place) lines.push(`2 PLAC ${escText(a.birth_place)}`); }
    if (a.death_date || a.death_place) { lines.push('1 DEAT'); if (a.death_date) lines.push(`2 DATE ${gedDate(a.death_date)}`); if (a.death_place) lines.push(`2 PLAC ${escText(a.death_place)}`); }
    else if (a.living === false) lines.push('1 DEAT Y');
    if (a.nationality) lines.push(`1 NATI ${escText(a.nationality)}`);
    if (a.ref_code) lines.push(`1 REFN ${escText(a.ref_code)}`);
    (fams.get(a.id) || []).forEach((fx) => lines.push(`1 FAMS ${fx}`));
    if (famc.get(a.id)) {
      lines.push(`1 FAMC ${famc.get(a.id)}`);
      if (childPedi.get(a.id)) lines.push(`2 PEDI ${childPedi.get(a.id)}`);
    }
    const bio = a.biography || (a.ai_biography ? `(AI-generated) ${a.ai_biography}` : '');
    emitNote(lines, 1, bio);
  });

  for (const [, fam] of famByKey) {
    lines.push(`0 ${fam._xref} FAM`);
    if (fam.husb && indiXref.has(fam.husb)) lines.push(`1 HUSB ${indiXref.get(fam.husb)}`);
    if (fam.wife && indiXref.has(fam.wife)) lines.push(`1 WIFE ${indiXref.get(fam.wife)}`);
    if (fam.marr || fam.place) { lines.push('1 MARR'); if (fam.marr) lines.push(`2 DATE ${gedDate(fam.marr)}`); if (fam.place) lines.push(`2 PLAC ${escText(fam.place)}`); }
    if (fam.status === 'divorced' || fam.status === 'annulled') { lines.push('1 DIV'); if (fam.end) lines.push(`2 DATE ${gedDate(fam.end)}`); }
    fam.children.forEach((cid) => { if (indiXref.has(cid)) lines.push(`1 CHIL ${indiXref.get(cid)}`); });
  }

  lines.push('0 TRLR');
  return { gedcom: lines.join('\r\n') + '\r\n', individuals: ancestors.length, families: famByKey.size };
}

Deno.serve(async (req) => {
  try {
    const body = await req.json().catch(() => ({}));
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Admin access required' }, { status: 403 });

    const sr = base44.asServiceRole;
    const [ancestors, relationships] = await Promise.all([
      sr.entities.Ancestor.list('-created_date', 5000),
      sr.entities.Relationship.list('-created_date', 5000).catch(() => []),
    ]);

    const { gedcom, individuals, families } = buildGedcom(ancestors || [], relationships || []);
    const dateStr = new Date().toISOString().slice(0, 10);
    const fileName = `Freddi_Archive_${dateStr}.ged`;

    if (body.download) {
      return new Response(gedcom, {
        status: 200,
        headers: { 'Content-Type': 'text/vnd.familysearch.gedcom; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileName}"` },
      });
    }
    return Response.json({ gedcom, file_name: fileName, counts: { individuals, families } });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
