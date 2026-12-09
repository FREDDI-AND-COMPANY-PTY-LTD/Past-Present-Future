// Pure helpers for the D-ID portrait-animation function — no network, so the
// auth-header shaping and status handling can be unit tested.

// D-ID authenticates with `Authorization: Basic <token>`. The token from D-ID
// Studio is used verbatim after "Basic ". Accept it with or without the prefix.
export function authValue(key: string): string {
  const k = (key || '').trim();
  return k.toLowerCase().startsWith('basic ') ? k : `Basic ${k}`;
}

// D-ID animation lifecycle statuses that mean "stop polling".
const TERMINAL = new Set(['done', 'error', 'rejected', 'deleted']);
export function isTerminal(status: string | undefined): boolean {
  return !!status && TERMINAL.has(status);
}

export function isSuccess(status: string | undefined): boolean {
  return status === 'done';
}
