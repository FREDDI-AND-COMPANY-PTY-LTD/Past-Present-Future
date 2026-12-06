import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// Past-Present-Future — file fixity (archival integrity A1).
// Computes a SHA-256 checksum for each ContentItem's file at first sight, then
// on later runs re-hashes and compares to detect bit-rot or silent tampering
// of the source object. Baseline first (unchecked -> verified); thereafter
// verified / mismatch / missing. Admin-only.

async function sha256Hex(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${res.status}`);
  const buf = await res.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  try {
    const body = await req.json().catch(() => ({}));
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Admin access required' }, { status: 403 });

    const sr = base44.asServiceRole;
    const limit = Math.min(body.limit || 500, 1000);
    const items = (await sr.entities.ContentItem.list('-created_date', limit)) || [];
    const withFiles = items.filter((it) => it.file_url && !it.is_deleted);

    const counts = { checked: 0, baselined: 0, verified: 0, mismatch: 0, missing: 0 };
    const mismatches = [];
    const now = new Date().toISOString();

    // Process in small concurrent batches (files can be large).
    const BATCH = 5;
    for (let i = 0; i < withFiles.length; i += BATCH) {
      const slice = withFiles.slice(i, i + BATCH);
      await Promise.all(slice.map(async (it) => {
        counts.checked++;
        let status, patch = { fixity_checked_date: now };
        try {
          const hex = await sha256Hex(it.file_url);
          if (!it.file_sha256) { patch.file_sha256 = hex; status = 'verified'; counts.baselined++; counts.verified++; }
          else if (it.file_sha256 === hex) { status = 'verified'; counts.verified++; }
          else { status = 'mismatch'; counts.mismatch++; mismatches.push({ id: it.id, title: it.title }); }
        } catch (_) {
          status = 'missing'; counts.missing++;
        }
        patch.fixity_status = status;
        await sr.entities.ContentItem.update(it.id, patch).catch(() => {});
      }));
    }

    try {
      await sr.entities.ActivityLog.create({
        action_type: 'edit',
        user_name: user.full_name || 'Admin',
        description: `Fixity check: ${counts.checked} files — ${counts.baselined} baselined, ${counts.verified} verified, ${counts.mismatch} mismatch, ${counts.missing} missing`,
      });
    } catch (_) {}

    return Response.json({ status: 'success', counts, mismatches });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
