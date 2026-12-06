// One place for "1 line" / "2 lines" and the verbs that agree with the count. Nothing a person reads says "line(s)".
// count(2, 'line') -> "2 lines"; agree(1, 'was', 'were') -> "was". The noun takes a plain "s"; a noun that needs more is passed as two words (count(n, 'box', 'boxes')).
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const agree = (n, one, many) => (n === 1 ? one : many);
