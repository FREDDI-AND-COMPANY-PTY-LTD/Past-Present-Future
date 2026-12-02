import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// Past-Present-Future — GEDCOM 5.5.1 export.
// Maps each Ancestor to an INDI record and derives FAM records from the
// mother_id / father_id / partner_id links, with FAMS/FAMC back-pointers.
// Produces a standard .ged that Ancestry, MyHeritage, FamilySearch and
// desktop genealogy software can import.

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// '@' is a GEDCOM control character inside text and must be doubled.
function escText(v) {
  return String(v == null ? '' : v).replace(/\r?\n/g, ' ').replace(/@/g, '@@').trim();
}

// Best-effort GEDCOM date. ISO dates become "D MON YYYY"; a bare year stays a
// year; anything else (e.g. "circa 1874") passes through unchanged.
function gedDate(v) {
  if (!v) return '';
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})$/);
  if (m) return `${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
  return escText(s);
}

// GEDCOM NAME: given names, then /surname/.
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

// Emit a NOTE, wrapping long text with CONC and preserving breaks with CONT.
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

function buildGedcom(ancestors) {
  const lines = [];
  const indiXref = new Map();     // ancestorId -> @I#@
  const ancById = new Map();
  ancestors.forEach((a, i) => { indiXref.set(a.id, `@I${i + 1}@`); ancById.set(a.id, a); });

  // Families from parent links: group children by (father_id, mother_id).
  const famByKey = new Map();     // key -> { husb, wife, children:Set }
  const pkey = (f, m) => `${f || '0'}|${m || '0'}`;
  ancestors.forEach((a) => {
    if (a.father_id || a.mother_id) {
      const key = pkey(a.father_id, a.mother_id);
      if (!famByKey.has(key)) {
        famByKey.set(key, {
          husb: indiXref.has(a.father_id) ? a.father_id : null,
          wife: indiXref.has(a.mother_id) ? a.mother_id : null,
          children: new Set(),
        });
      }
      famByKey.get(key).children.add(a.id);
    }
  });

  const spousePairExists = (x, y) => {
    for (const f of famByKey.values()) {
      if ((f.husb === x && f.wife === y) || (f.husb === y && f.wife === x)) return true;
    }
    return false;
  };

  // Spouse-only families from partner links (deduped against parent families).
  const seenPartner = new Set();
  ancestors.forEach((a) => {
    if (!a.partner_id || !indiXref.has(a.partner_id)) return;
    const sorted = [a.id, a.partner_id].sort().join('|');
    if (seenPartner.has(sorted)) return;
    seenPartner.add(sorted);
    if (spousePairExists(a.id, a.partner_id)) return;
    let husb, wife;
    if (sexCode(a.sex) === 'F') { wife = a.id; husb = a.partner_id; }
    else { husb = a.id; wife = a.partner_id; }
    famByKey.set(`partner:${sorted}`, { husb, wife, children: new Set() });
  });

  // Assign FAM xrefs and index each individual's spouse/child family links.
  const famXref = new Map();      // key -> @F#@
  const fams = new Map();         // ancestorId -> [@F#@...]  (as spouse)
  const famc = new Map();         // ancestorId -> @F#@       (as child)
  let fi = 0;
  for (const [key, fam] of famByKey) {
    const xref = `@F${++fi}@`;
    famXref.set(key, xref);
    if (fam.husb) { if (!fams.has(fam.husb)) fams.set(fam.husb, []); fams.get(fam.husb).push(xref); }
    if (fam.wife) { if (!fams.has(fam.wife)) fams.set(fam.wife, []); fams.get(fam.wife).push(xref); }
    fam.children.forEach((cid) => { if (!famc.has(cid)) famc.set(cid, xref); });
  }

  // ---- HEAD ----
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

  // ---- INDI ----
  ancestors.forEach((a) => {
    const xref = indiXref.get(a.id);
    lines.push(`0 ${xref} INDI`);
    lines.push(`1 NAME ${gedName(a.full_name)}`);
    if (a.maiden_name && sexCode(a.sex) === 'F') {
      lines.push(`1 NAME ${gedName((String(a.full_name || '').trim().split(/\s+/).slice(0, -1).join(' ') + ' ' + a.maiden_name).trim())}`);
      lines.push('2 TYPE maiden');
    }
    const sx = sexCode(a.sex);
    if (sx) lines.push(`1 SEX ${sx}`);
    if (a.birth_date || a.birth_place) {
      lines.push('1 BIRT');
      if (a.birth_date) lines.push(`2 DATE ${gedDate(a.birth_date)}`);
      if (a.birth_place) lines.push(`2 PLAC ${escText(a.birth_place)}`);
    }
    if (a.death_date || a.death_place) {
      lines.push('1 DEAT');
      if (a.death_date) lines.push(`2 DATE ${gedDate(a.death_date)}`);
      if (a.death_place) lines.push(`2 PLAC ${escText(a.death_place)}`);
    } else if (a.living === false) {
      lines.push('1 DEAT Y');
    }
    if (a.nationality) lines.push(`1 NATI ${escText(a.nationality)}`);
    if (a.ref_code) lines.push(`1 REFN ${escText(a.ref_code)}`);
    (fams.get(a.id) || []).forEach((fx) => lines.push(`1 FAMS ${fx}`));
    if (famc.get(a.id)) lines.push(`1 FAMC ${famc.get(a.id)}`);
    const bio = a.biography || (a.ai_biography ? `(AI-generated) ${a.ai_biography}` : '');
    emitNote(lines, 1, bio);
  });

  // ---- FAM ----
  for (const [key, fam] of famByKey) {
    lines.push(`0 ${famXref.get(key)} FAM`);
    if (fam.husb && indiXref.has(fam.husb)) lines.push(`1 HUSB ${indiXref.get(fam.husb)}`);
    if (fam.wife && indiXref.has(fam.wife)) lines.push(`1 WIFE ${indiXref.get(fam.wife)}`);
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
    const ancestors = await sr.entities.Ancestor.list('-created_date', 5000);

    const { gedcom, individuals, families } = buildGedcom(ancestors || []);
    const dateStr = new Date().toISOString().slice(0, 10);
    const fileName = `Freddi_Archive_${dateStr}.ged`;

    if (body.download) {
      return new Response(gedcom, {
        status: 200,
        headers: {
          'Content-Type': 'text/vnd.familysearch.gedcom; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileName}"`,
        },
      });
    }

    return Response.json({ gedcom, file_name: fileName, counts: { individuals, families } });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
