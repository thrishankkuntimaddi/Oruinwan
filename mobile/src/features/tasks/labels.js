/**
 * Ticket labels typed as text: "frontend, customer reported" → ['frontend', 'customer reported'].
 * Same rules as the server (tasks.validator.normalizeLabels): trimmed, inner spaces collapsed,
 * duplicates dropped ignoring case, at most 20 of up to 40 characters.
 */
export const MAX_LABELS = 20;
export const MAX_LABEL_LENGTH = 40;

export function parseLabels(text) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text || '').split(',')) {
    const label = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_LABEL_LENGTH);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    out.push(label);
  }
  return out.slice(0, MAX_LABELS);
}

export const labelsText = (labels) => (labels || []).join(', ');
