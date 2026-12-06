import { base44 } from '@/api/base44Client';

/**
 * Soft-deletes (quarantines) a ContentItem: it is hidden from the main archive
 * views but RETAINED, so removal is reversible and logged. Its provenance
 * records (comments, conflict flags, edit requests, family links, sources) are
 * deliberately kept — archival integrity means not destroying linked evidence.
 *
 * Returns true on success, throws on failure.
 */
export async function deleteContentItem(item, actor, reason) {
  const id = item?.id;
  if (!id) throw new Error('No item to delete');

  await base44.entities.ContentItem.update(id, {
    is_deleted: true,
    deleted_date: new Date().toISOString(),
    deleted_by_id: actor?.id || null,
    deletion_reason: reason || '',
  });

  if (actor) {
    await base44.entities.ActivityLog.create({
      action_type: 'delete',
      user_id: actor.id || null,
      user_name: actor.full_name || actor.email || 'Admin',
      content_item_id: id,
      content_item_title: item.title || '',
      description: `Quarantined (soft-deleted) upload "${item.title || 'Untitled'}"${reason ? ` — ${reason}` : ''}`,
    }).catch(() => {});
  }

  return true;
}

/**
 * Restores a previously quarantined ContentItem back into the archive.
 */
export async function restoreContentItem(item, actor) {
  const id = item?.id;
  if (!id) throw new Error('No item to restore');

  await base44.entities.ContentItem.update(id, {
    is_deleted: false,
    deleted_date: '',
    deleted_by_id: '',
    deletion_reason: '',
  });

  if (actor) {
    await base44.entities.ActivityLog.create({
      action_type: 'edit',
      user_id: actor.id || null,
      user_name: actor.full_name || actor.email || 'Admin',
      content_item_id: id,
      content_item_title: item.title || '',
      description: `Restored upload "${item.title || 'Untitled'}" from quarantine`,
    }).catch(() => {});
  }

  return true;
}
