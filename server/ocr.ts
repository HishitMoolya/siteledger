// Prefer the explicit final total. Ambiguous or unlabelled amounts need manual entry.
export function extractTotal(text: string) {
  const groups = [
    /^(?:grand total|invoice total|total including tax|total payable|net payable)\b/i,
    /^(?:amount due|balance due)\b/i,
    /^total\b/i,
  ]
  for (const pattern of groups) {
    const lines = text
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter((x) => pattern.test(x))
    if (!lines.length) continue
    const values = lines.map((line) =>
      line
        .replace(pattern, '')
        .trim()
        .match(
          /^[:=-]?\s*(?:INR|Rs\.?|₹)?\s*((?:\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:INR|\/-)?$/i,
        )?.[1]
        .replaceAll(',', ''),
    )
    if (values.some((x) => !x) || new Set(values).size !== 1) return
    return values[0]
  }
}
