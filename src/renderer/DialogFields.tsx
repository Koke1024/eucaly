import type { Translate } from '../shared/i18n';

export type Run = (action: () => Promise<unknown>, close?: boolean) => Promise<unknown>;
export function Toggle({
  label,
  detail,
  value,
  change
}: {
  label: string;
  detail: string;
  value: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <label className="toggle-label">
      <span>
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <input type="checkbox" checked={value} onChange={(e) => change(e.target.checked)} />
      <span className="toggle-track" />
    </label>
  );
}
export function parseJson(text: string, field: string, t: Translate): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(t('Invalid JSON in {field}.', { field }));
  }
}
