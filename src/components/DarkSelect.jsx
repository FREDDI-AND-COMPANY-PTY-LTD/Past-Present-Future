import React from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Radix-backed single select styled for the archive's dark gold theme.
// Radix forbids an empty item value, so "" is carried through a sentinel and
// handed back to onChange unchanged.
const EMPTY = '__empty__';

export default function DarkSelect({
  value,
  onChange,
  options = [],
  placeholder,
  className = '',
  ariaLabel,
  disabled = false,
}) {
  const current = value === '' || value === null || value === undefined ? EMPTY : String(value);
  return (
    <Select
      value={current}
      onValueChange={(v) => onChange?.(v === EMPTY ? '' : v)}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={ariaLabel || placeholder}
        className={`w-full min-h-[44px] bg-[#0D0B0A] border border-[rgba(201,145,58,0.2)] rounded-lg px-3 py-2.5 text-sm text-parchment focus:ring-0 focus:border-[#C9913A] disabled:opacity-50 ${className}`}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="bg-[#1A1614] border border-[rgba(201,145,58,0.25)] text-parchment max-h-72">
        {options.map((o) => (
          <SelectItem
            key={String(o.value)}
            value={o.value === '' ? EMPTY : String(o.value)}
            className="text-sm py-2.5 focus:bg-[rgba(201,145,58,0.15)] focus:text-amber-light"
          >
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}