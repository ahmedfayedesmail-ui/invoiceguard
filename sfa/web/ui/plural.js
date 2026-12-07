// Real plurals. "1 finding", "2 findings". Never "finding(s)".
export const plural = (n, one, many = one + 's') => `${n} ${Number(String(n).replace(/[^\d.-]/g, '')) === 1 ? one : many}`;
