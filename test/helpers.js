export const item = (id, kind, date, text, extra = {}) => ({ id, source: kind === 'said' ? 'journal' : 'calendar', kind, date, text, amount: null, isPrivate: false, ...extra });
export const finding = (id, group, saidIds, didIds) => ({ id, group, title: 't', observation: 'o', question: 'q', saidIds, didIds, confidence: 'solid', thinReason: '', version: 1 });
export const ITEMS = [
  item('j-1', 'said', '2026-01-02', 'No client work on weekends this year.'),
  item('j-2', 'said', '2026-09-28', 'Therapy session two talked about saying no', { isPrivate: true }),
  item('c-1', 'did', '2026-09-05', 'Northwind weekend fix'),
  item('c-2', 'did', '2026-09-06', 'Northwind weekend fix'),
];
