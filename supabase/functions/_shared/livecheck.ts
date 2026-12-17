// Pure compare for the live routine round-trip check (CONTRACT "5b live check").
const SET_FIELDS = ['type', 'weight_kg', 'reps', 'rep_range', 'distance_meters', 'duration_seconds', 'custom_metric'];
const EX_FIELDS = ['exercise_template_id', 'superset_id', 'rest_seconds', 'notes'];

const show = (v: unknown) => v === undefined ? 'null' : JSON.stringify(v ?? null);
// Pinned note ids change on every update, so compare content only.
const noteText = (e: any) => (e?.pinned_notes ?? []).map((n: any) => n.content);

export function diffRoutines(before: any, after: any): string[] {
  const out: string[] = [];
  const be = before?.exercises ?? [], ae = after?.exercises ?? [];
  if (be.length !== ae.length) out.push(`exercise count: ${be.length} -> ${ae.length}`);
  for (let i = 0; i < Math.min(be.length, ae.length); i++) {
    const b = be[i], a = ae[i];
    const name = b.title ?? b.exercise_template_id ?? `exercise ${i + 1}`;
    for (const f of EX_FIELDS) {
      if (show(b[f]) !== show(a[f])) out.push(`${name} ${f}: ${show(b[f])} -> ${show(a[f])}`);
    }
    if (show(noteText(b)) !== show(noteText(a))) out.push(`${name} pinned_notes: ${show(noteText(b))} -> ${show(noteText(a))}`);
    const bs = b.sets ?? [], as = a.sets ?? [];
    if (bs.length !== as.length) out.push(`${name} set count: ${bs.length} -> ${as.length}`);
    for (let j = 0; j < Math.min(bs.length, as.length); j++) {
      for (const f of SET_FIELDS) {
        if (show(bs[j][f]) !== show(as[j][f])) out.push(`${name} set ${j + 1} ${f}: ${show(bs[j][f])} -> ${show(as[j][f])}`);
      }
    }
  }
  return out;
}
