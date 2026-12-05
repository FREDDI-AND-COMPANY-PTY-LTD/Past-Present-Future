import React, { useState, useEffect, useRef } from 'react';
import DarkSelect from '@/components/DarkSelect';

const MONTHS = [
  { value: 1, label: 'Jan' }, { value: 2, label: 'Feb' }, { value: 3, label: 'Mar' },
  { value: 4, label: 'Apr' }, { value: 5, label: 'May' }, { value: 6, label: 'Jun' },
  { value: 7, label: 'Jul' }, { value: 8, label: 'Aug' }, { value: 9, label: 'Sep' },
  { value: 10, label: 'Oct' }, { value: 11, label: 'Nov' }, { value: 12, label: 'Dec' },
];

function parseValue(value) {
  if (!value) return { day: '', month: '', year: '' };
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) return { year: m[1], month: String(Number(m[2])), day: String(Number(m[3])) };
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (m) return { day: String(Number(m[1])), month: String(Number(m[2])), year: m[3] };
  const d = new Date(value);
  if (!isNaN(d.getTime())) return { year: String(d.getFullYear()), month: String(d.getMonth() + 1), day: String(d.getDate()) };
  return { day: '', month: '', year: '' };
}

function toISO(y, mo, d) {
  if (!y || !mo || !d) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export default function DateSelectInput({ value, onChange, className = '' }) {
  const [parts, setParts] = useState(() => parseValue(value));
  const lastEmitted = useRef(value);

  useEffect(() => {
    if (value !== lastEmitted.current) {
      setParts(parseValue(value));
      lastEmitted.current = value;
    }
  }, [value]);

  const emit = (next) => {
    setParts(next);
    const full = toISO(next.year, next.month, next.day);
    lastEmitted.current = full;
    onChange(full);
  };

  const selectClass =
    'flex-1 min-w-0 bg-[#0D0B0A] border border-[rgba(201,145,58,0.2)] rounded-lg px-2 py-2.5 text-sm text-parchment focus:outline-none focus:border-[#C9913A] cursor-pointer';

  const inputClass =
    'flex-1 min-w-0 bg-[#0D0B0A] border border-[rgba(201,145,58,0.2)] rounded-lg px-2 py-2.5 text-sm text-parchment focus:outline-none focus:border-[#C9913A]';

  const handleYearChange = (e) => {
    const raw = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
    emit({ ...parts, year: raw });
  };

  return (
    <div className={`flex gap-2 ${className}`}>
      <DarkSelect
        value={parts.day}
        onChange={(v) => emit({ ...parts, day: v })}
        options={[
          { value: '', label: 'Day' },
          ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
        ]}
        placeholder="Day"
        ariaLabel="Day"
        className="px-2 py-2 text-sm"
      />
      <DarkSelect
        value={parts.month}
        onChange={(v) => emit({ ...parts, month: v })}
        options={[
          { value: '', label: 'Month' },
          ...MONTHS.map((mo) => ({ value: String(mo.value), label: mo.label })),
        ]}
        placeholder="Month"
        ariaLabel="Month"
        className="px-2 py-2 text-sm"
      />
      <input
        type="text"
        inputMode="numeric"
        value={parts.year}
        onChange={handleYearChange}
        className={inputClass}
        placeholder="Year"
        aria-label="Year"
        data-testid="birth-year"
        maxLength={4}
      />
    </div>
  );
}