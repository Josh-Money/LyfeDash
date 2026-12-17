// API origin ('' = demo mode). window.__LD_API_BASE__ lets the smoke test pick one without a rebuild.
const built = typeof __API_BASE__ === 'undefined' ? '' : __API_BASE__;
export const apiBase = (): string =>
  String((typeof window !== 'undefined' && window.__LD_API_BASE__) ?? built).replace(/\/$/, '');
