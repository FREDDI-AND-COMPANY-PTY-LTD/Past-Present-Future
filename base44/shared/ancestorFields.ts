// The ancestor fields the Elder (and its updateAncestorField endpoint) may set
// from a plain-language request — biographical details only. Deliberately
// EXCLUDES anything that changes identity, scope, lineage or review state:
// ref_code, branch_id, mother_id/father_id/partner_id (use relationships),
// user_account_id, review_status, created_by_*, and the media/geo fields.
// Keyed field -> human label for confirmations.

export const EDITABLE_ANCESTOR_FIELDS: Record<string, string> = {
  full_name: 'name',
  maiden_name: 'maiden name',
  sex: 'sex',
  birth_date: 'date of birth',
  birth_place: 'place of birth',
  death_date: 'date of death',
  death_place: 'place of death',
  residence_place: 'place of residence',
  nationality: 'nationality',
  biography: 'biography',
  bloodline: 'bloodline',
  era: 'era',
};

export function isEditableField(field: string): boolean {
  return Object.prototype.hasOwnProperty.call(EDITABLE_ANCESTOR_FIELDS, field);
}

export function fieldLabel(field: string): string {
  return EDITABLE_ANCESTOR_FIELDS[field] || field;
}
