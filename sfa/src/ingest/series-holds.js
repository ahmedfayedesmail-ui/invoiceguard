// Holds from two unread columns (W2). A fee step claims "Amazon raised this fee". It is not safe to claim when the lines behind it
// (the earlier level and the new level) show more than one fulfilment channel, or when any of them was posted outside its own settlement's period.
// Blank channels are ignored (some line types carry none). Returns hold objects for the engine's existing f.holds path, so the gate sets needs_review.
export function seriesHolds(rows) {
  const out = []; const ch = new Set(); let outside = 0;
  for (const r of rows) { if (r.channel) ch.add(r.channel); if (r.outsidePeriod) outside++; }
  if (ch.size > 1) out.push({ code: 'CHANNEL_CHANGE', text: 'The lines behind this step show more than one fulfilment channel in the fulfillment-id column. A change of channel can change the fee without Amazon changing its rate, so the step is held for review. Which values mean which channel is not confirmed against a real file.' });
  if (outside) out.push({ code: 'OUTSIDE_PERIOD', text: `${outside} of the lines behind this figure were posted outside the start and end dates their own settlement states (one day of slack), so a date may have been read wrongly. It is held for review. Whether real files ever do this is not confirmed.` });
  return out;
}
