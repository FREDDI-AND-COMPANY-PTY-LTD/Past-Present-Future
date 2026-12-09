// Pure helpers for the photo-enhancement function — no network, no Base44, so
// the operation planning and the Replicate-output parsing can be unit tested.

export type Step = 'restore' | 'colourise';

// Which model passes a request needs. "both" restores first, then colourises
// the restored result.
export function planOperations(operation: string | undefined): Step[] {
  const op = (operation || 'both').toLowerCase();
  if (op === 'restore') return ['restore'];
  if (op === 'colourise' || op === 'colorize' || op === 'colour' || op === 'color') return ['colourise'];
  return ['restore', 'colourise'];
}

// Replicate outputs vary by model: a single URL string, an array of URLs, or
// an object with a URL somewhere in it. Pull out the first usable http(s) URL.
export function pickOutputUrl(output: unknown): string | null {
  const isUrl = (s: unknown): s is string => typeof s === 'string' && /^https?:\/\//.test(s);
  if (isUrl(output)) return output;
  if (Array.isArray(output)) {
    for (let i = output.length - 1; i >= 0; i--) if (isUrl(output[i])) return output[i];
    return null;
  }
  if (output && typeof output === 'object') {
    for (const v of Object.values(output as Record<string, unknown>)) if (isUrl(v)) return v;
  }
  return null;
}

export interface StepConfig { model: string; imageField: string; extra: Record<string, unknown>; }

// Model + input-field for each step, overridable by environment so a model can
// be swapped (or a field renamed) without a code change. Defaults are two
// high-use, durable public models.
export function resolveStepConfig(step: Step, env: Record<string, string | undefined>): StepConfig {
  const g = (k: string, d: string) => (env[k] && String(env[k]).trim()) || d;
  if (step === 'restore') {
    return {
      model: g('REPLICATE_RESTORE_MODEL', 'microsoft/bringing-old-photos-back-to-life'),
      imageField: g('REPLICATE_RESTORE_IMAGE_FIELD', 'image'),
      extra: {},
    };
  }
  return {
    model: g('REPLICATE_COLORIZE_MODEL', 'arielreplicate/deoldify_image'),
    imageField: g('REPLICATE_COLORIZE_IMAGE_FIELD', 'input_image'),
    extra: {},
  };
}

export function enhancementLabel(steps: Step[]): string {
  if (steps.length === 2) return 'restore+colourise';
  return steps[0] === 'restore' ? 'restore' : 'colourise';
}
