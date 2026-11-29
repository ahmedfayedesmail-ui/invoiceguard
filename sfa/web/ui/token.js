// A file-controlled value printed in prose is either a plain token ([A-Za-z0-9._:-], at most 64 characters), printed as it is,
// or it is not printed at all and a positional reference ("settlement 1", "currency 2") stands in. There is no sanitise-and-truncate middle path:
// a shortened instruction still reads as an instruction. File names are the seller's own and do not go through this.
const TOKEN = /^[A-Za-z0-9._:-]{1,64}$/;
export const proseToken = (value, kind, index) => (typeof value === 'string' && TOKEN.test(value) ? value : `${kind} ${index + 1}`);
export const proseTokens = (values, kind) => values.map((v, i) => proseToken(v, kind, i));
