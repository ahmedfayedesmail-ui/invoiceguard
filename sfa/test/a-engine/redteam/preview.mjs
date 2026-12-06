// A synthetic Fee Preview covering the given SKUs on the US store, in the shape the generator writes. Used by tests that need a finding on a store with a
// verified route to read claimable. Rows are copies of one generated row with the SKU swapped in.
import { generate } from '../../../gen/generate.js';
export const previewFor = (skus, store = 'Amazon.com') => {
  const lines = generate({ seed: 1 }).feePreview.split('\n'); const head = lines[0]; const row = lines.find((l, i) => i > 0 && l.trim());
  return [head, ...skus.map((s) => row.replaceAll('SYN-SKU-001', s).replaceAll('Amazon.es', store))].join('\n') + '\n';
};
