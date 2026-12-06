import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// Past-Present-Future — GEDCOM import (relationship-aware).
// Parses a GEDCOM 5.5.1 file, creates each INDI as a review_status 'staged'
// Ancestor, links the denormalised father/mother/partner pointers, AND creates
// Relationship records (unions with marriage dates/divorce; parentage with
// type from PEDI) so the full model round-trips. Everything STAGED -> review
// queue; the duplicate-scan workflow fires on each created ancestor.

const MAX_INDIVIDUALS = 2000;

function nameParts(n) {
  const m = String(n || '').match(/^([^/]*)\/([^/]*)\/?(.*)$/);
  if (m) return { given: m[1].trim(), surname: m[2].trim(), suffix: (m[3] || '').trim() };
  return { given: String(n || '').trim(), surname: '', suffix: '' };
}
function displayName(n) {
  const p = nameParts(n);
  return [p.given, p.surname, p.suffix].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}
function sexValue(s) {
  const v = String(s || '').trim().toUpperCase();
  if (v === 'M') return 'male';
  if (v === 'F') return 'female';
  return '';
}
function parentageTypeFromPedi(pedi) {
  if (pedi === 'adopted') return 'adoptive';
  if (pedi === 'foster') return 'foster';
  return 'biological';
}

function parseGedcom(text) {
  const lines = String(text || '').split(/\r?\n/);
  const indis = [];
  const fams = [];
  let cur = null, curType = null, ctx1 = null, lastFamc = null;
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const m = raw.match(/^(\d+)\s+(@[^@]+@)?\s*(\S+)(?:\s(.*))?$/);
    if (!m) continue;
    const level = parseInt(m[1], 10);
    const xref = m[2];
    const tag = m[3];
    const val = (m[4] || '').replace(/@@/g, '@');

    if (level === 0) {
      ctx1 = null; lastFamc = null;
      if (tag === 'INDI') { cur = { xref, full: '', lastName: '', maiden: '', sex: '', birt: {}, deat: {}, nati: '', refn: '', note: '', hasDeat: false, famc: [] }; curType = 'INDI'; indis.push(cur); }
      else if (tag === 'FAM') { cur = { xref, husb: '', wife: '', chil: [], marr: null, div: null }; curType = 'FAM'; fams.push(cur); }
      else { cur = null; curType = null; }
      continue;
    }
    if (!cur) continue;

    if (curType === 'INDI') {
      if (level === 1) {
        ctx1 = tag; lastFamc = null;
        if (tag === 'NAME') { if (!cur.full) cur.full = val; cur.lastName = val; }
        else if (tag === 'SEX') cur.sex = val;
        else if (tag === 'NATI') cur.nati = val;
        else if (tag === 'REFN') cur.refn = val;
        else if (tag === 'DEAT') cur.hasDeat = true;
        else if (tag === 'NOTE') cur.note = (cur.note ? cur.note + ' ' : '') + val;
        else if (tag === 'FAMC') { lastFamc = { xref: val, pedi: '' }; cur.famc.push(lastFamc); }
      } else if (level === 2) {
        if (ctx1 === 'BIRT') { if (tag === 'DATE') cur.birt.date = val; else if (tag === 'PLAC') cur.birt.place = val; }
        else if (ctx1 === 'DEAT') { cur.hasDeat = true; if (tag === 'DATE') cur.deat.date = val; else if (tag === 'PLAC') cur.deat.place = val; }
        else if (ctx1 === 'NAME' && tag === 'TYPE' && /maiden/i.test(val)) { const mm = String(cur.lastName).match(/\/([^/]*)\//); if (mm) cur.maiden = mm[1].trim(); }
        else if (ctx1 === 'FAMC' && tag === 'PEDI' && lastFamc) lastFamc.pedi = val.trim().toLowerCase();
        else if (ctx1 === 'NOTE' && tag === 'CONC') cur.note += val;
        else if (ctx1 === 'NOTE' && tag === 'CONT') cur.note += '\n' + val;
      }
    } else if (curType === 'FAM') {
      if (level === 1) {
        ctx1 = tag;
        if (tag === 'HUSB') cur.husb = val;
        else if (tag === 'WIFE') cur.wife = val;
        else if (tag === 'CHIL') cur.chil.push(val);
        else if (tag === 'MARR') cur.marr = {};
        else if (tag === 'DIV') cur.div = {};
      } else if (level === 2) {
        if (ctx1 === 'MARR') { if (!cur.marr) cur.marr = {}; if (tag === 'DATE') cur.marr.date = val; else if (tag === 'PLAC') cur.marr.place = val; }
        else if (ctx1 === 'DIV') { if (!cur.div) cur.div = {}; if (tag === 'DATE') cur.div.date = val; }
      }
    }
  }
  return { indis, fams };
}

Deno.serve(async (req) => {
  try {
    const body = await req.json().catch(() => ({}));
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Admin access required' }, { status: 403 });

    const text = body.gedcom_text;
    if (!text || typeof text !== 'string') return Response.json({ error: 'gedcom_text (file contents) is required' }, { status: 400 });

    const { indis, fams } = parseGedcom(text);
    if (indis.length === 0) return Response.json({ error: 'No INDI (individual) records found — is this a valid GEDCOM file?' }, { status: 400 });
    if (indis.length > MAX_INDIVIDUALS) return Response.json({ error: `GEDCOM has ${indis.length} individuals; this importer caps at ${MAX_INDIVIDUALS} per run.` }, { status: 400 });

    const sr = base44.asServiceRole;
    const importTag = `[Imported from GEDCOM ${new Date().toISOString().slice(0, 10)}]`;
    const targetBranch = body.branch_id || undefined;

    // Pass 1 — create every individual as a STAGED ancestor.
    const created = await Promise.all(indis.map(async (ind) => {
      const name = displayName(ind.full) || 'Unknown';
      const provenance = [importTag, ind.refn ? `(source ref: ${ind.refn})` : ''].filter(Boolean).join(' ');
      const payload = {
        full_name: name,
        review_status: 'staged',
        created_by_name: 'GEDCOM import',
        living: ind.hasDeat || ind.deat.date ? false : true,
        biography: [ind.note, provenance].filter(Boolean).join('\n\n'),
      };
      const sx = sexValue(ind.sex); if (sx) payload.sex = sx;
      if (ind.maiden) payload.maiden_name = ind.maiden;
      if (ind.birt.date) payload.birth_date = ind.birt.date;
      if (ind.birt.place) payload.birth_place = ind.birt.place;
      if (ind.deat.date) payload.death_date = ind.deat.date;
      if (ind.deat.place) payload.death_place = ind.deat.place;
      if (ind.nati) payload.nationality = ind.nati;
      if (targetBranch) payload.branch_id = targetBranch;
      try { const rec = await sr.entities.Ancestor.create(payload); return { xref: ind.xref, id: rec.id }; }
      catch (e) { return { xref: ind.xref, error: e.message }; }
    }));

    const idByXref = new Map();
    const indiByXref = new Map();
    indis.forEach((ind) => indiByXref.set(ind.xref, ind));
    let createdCount = 0, failed = 0;
    created.forEach((c) => { if (c.id) { idByXref.set(c.xref, c.id); createdCount++; } else failed++; });

    // Pass 2 — denormalised pointers (tree backbone).
    const patches = new Map();
    const setField = (id, field, value) => {
      if (!id || !value) return;
      if (!patches.has(id)) patches.set(id, {});
      const p = patches.get(id);
      if (p[field] == null) p[field] = value;
    };
    fams.forEach((f) => {
      const H = idByXref.get(f.husb);
      const W = idByXref.get(f.wife);
      if (H && W) { setField(H, 'partner_id', W); setField(W, 'partner_id', H); }
      f.chil.forEach((cx) => { const C = idByXref.get(cx); if (!C) return; if (H) setField(C, 'father_id', H); if (W) setField(C, 'mother_id', W); });
    });
    await Promise.all([...patches.entries()].map(([id, p]) => sr.entities.Ancestor.update(id, p).catch(() => null)));

    // Pass 3 — Relationship records (full model).
    const relPayloads = [];
    fams.forEach((f) => {
      const H = idByXref.get(f.husb);
      const W = idByXref.get(f.wife);
      if (H && W) {
        relPayloads.push({
          category: 'union', from_ancestor_id: H, to_ancestor_id: W, union_type: 'marriage',
          start_date: f.marr?.date || '', place: f.marr?.place || '',
          status: f.div ? 'divorced' : 'current', end_date: f.div?.date || '', is_primary: true,
        });
      }
      f.chil.forEach((cx) => {
        const C = idByXref.get(cx);
        if (!C) return;
        const childIndi = indiByXref.get(cx);
        const fe = childIndi?.famc?.find((e) => e.xref === f.xref);
        const ptype = parentageTypeFromPedi(fe?.pedi || '');
        if (H) relPayloads.push({ category: 'parentage', from_ancestor_id: H, to_ancestor_id: C, parentage_type: ptype, is_primary: true });
        if (W) relPayloads.push({ category: 'parentage', from_ancestor_id: W, to_ancestor_id: C, parentage_type: ptype, is_primary: true });
      });
    });
    await Promise.all(relPayloads.map((r) => sr.entities.Relationship.create({
      ...r, created_by_id: user.id, created_by_name: user.full_name || '',
      ...(targetBranch ? { branch_id: targetBranch } : {}),
    }).catch(() => null)));

    try {
      await sr.entities.ActivityLog.create({
        action_type: 'upload',
        user_name: user.full_name || 'Admin',
        description: `GEDCOM import: ${createdCount} staged ancestors, ${fams.length} families, ${relPayloads.length} relationship records`,
      });
    } catch (_) {}

    return Response.json({
      status: 'success',
      message: `Imported ${createdCount} people as staged records for review${failed ? ` (${failed} failed)` : ''}.`,
      counts: {
        individuals_parsed: indis.length,
        ancestors_created: createdCount,
        failed,
        families_parsed: fams.length,
        relationships_created: relPayloads.length,
      },
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
