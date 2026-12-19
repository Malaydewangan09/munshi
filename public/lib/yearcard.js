const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Picks the numbers for the year card from the analysis and the records, never from free model text.
 * Anything that rests on a record marked private is left out.
 */
export function cardFacts({ name, year, promises, findings, items, months, story }) {
  const privateIds = new Set(items.filter((i) => i.isPrivate).map((i) => i.id));
  const isPublic = (ids) => !ids.some((id) => privateIds.has(id));
  const open = promises.filter((p) => !privateIds.has(p.saidId));
  const kept = open.filter((p) => p.outcome === 'kept').length;
  const gap = findings.find((f) => f.group === 'blindSpots' && f.saidIds.length && f.didIds.length && isPublic([...f.saidIds, ...f.didIds]));
  const busiest = months.reduce((top, m) => (m.weekendEvents > (top?.weekendEvents ?? 0) ? m : top), null);
  return {
    kicker: `munshi's hisaab, ${year}`,
    name,
    headline: open.length ? [`${plural(open.length, 'promise')}.`, `${kept} kept.`] : [`${plural(findings.length, 'finding')}.`],
    verdict: gap ? `You said it ${plural(gap.saidIds.length, 'time')}. ${plural(gap.didIds.length, 'record')} ${gap.didIds.length === 1 ? 'disagrees' : 'disagree'}.` : '',
    month: busiest ? { name: MONTHS[Number(busiest.month.slice(5, 7)) - 1], weekends: busiest.weekendEvents } : null,
    storyTitle: story.title,
    storyText: story.text,
  };
}

const W = 1080;
const H = 1920;
const PAD = 90;

function wrap(ctx, text, maxWidth, maxLines) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else line = next;
  }
  if (lines.length < maxLines && line) lines.push(line);
  else if (lines.length === maxLines) lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s,.;:]*\S*$/, '...');
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Draws the card on a 1080x1920 canvas. images: { munshi, kites } already decoded. */
export function drawYearCard(canvas, facts, images) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const sans = '-apple-system, "Segoe UI", Helvetica, Arial, sans-serif';
  const mono = 'Menlo, Consolas, monospace';

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  [['#1e1b4b', 0], ['#3730a3', 0.38], ['#7e3fa0', 0.64], ['#e8687a', 0.84], ['#f9a23b', 1]].forEach(([c, s]) => sky.addColorStop(s, c));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(images.kites, 0, 0, W, 300);
  // The pixel strip ends in a dark skyline; fade it into the sky so there is no hard edge.
  const fade = ctx.createLinearGradient(0, 290, 0, 400);
  fade.addColorStop(0, '#1e1b4b');
  fade.addColorStop(1, 'rgba(37, 33, 110, 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 290, W, 110);

  let y = 380;
  ctx.fillStyle = '#fbbf24';
  ctx.font = `600 30px ${mono}`;
  ctx.fillText(facts.kicker.toUpperCase(), PAD, y);
  y += 78;
  ctx.fillStyle = 'rgba(255,255,255,.86)';
  ctx.font = `600 54px ${sans}`;
  ctx.fillText(facts.name, PAD, y);

  y += 150;
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 132px ${sans}`;
  for (const line of facts.headline) {
    ctx.fillText(line, PAD - 6, y);
    y += 138;
  }

  if (facts.verdict) {
    y += 10;
    ctx.font = `500 46px ${sans}`;
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    for (const line of wrap(ctx, facts.verdict, W - PAD * 2, 2)) {
      ctx.fillText(line, PAD, y);
      y += 60;
    }
  }

  if (facts.month) {
    y += 40;
    ctx.fillStyle = 'rgba(30,27,75,.55)';
    roundRect(ctx, PAD, y, W - PAD * 2, 150, 28);
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.font = `800 96px ${sans}`;
    ctx.fillText(String(facts.month.weekends), PAD + 40, y + 112);
    const numW = ctx.measureText(String(facts.month.weekends)).width;
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 40px ${sans}`;
    ctx.fillText(`weekends worked in ${facts.month.name}`, PAD + 70 + numW, y + 70);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.font = `500 32px ${sans}`;
    ctx.fillText('the heaviest month, counted from records', PAD + 70 + numW, y + 116);
    y += 150;
  }

  y += 50;
  const cardH = Math.min(560, H - 260 - y);
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, PAD, y, W - PAD * 2, cardH, 32);
  ctx.fill();
  ctx.fillStyle = '#f9a23b';
  roundRect(ctx, PAD, y + cardH - 10, W - PAD * 2, 10, 5);
  ctx.fill();
  ctx.fillStyle = '#16161a';
  ctx.font = `800 46px ${sans}`;
  let ty = y + 80;
  for (const line of wrap(ctx, facts.storyTitle, W - PAD * 2 - 90, 2)) {
    ctx.fillText(line, PAD + 45, ty);
    ty += 56;
  }
  ty += 14;
  ctx.fillStyle = '#3f3f46';
  ctx.font = `400 36px ${sans}`;
  const room = Math.floor((y + cardH - 50 - ty) / 50) + 1;
  for (const line of wrap(ctx, facts.storyText, W - PAD * 2 - 90, Math.max(1, room))) {
    ctx.fillText(line, PAD + 45, ty);
    ty += 50;
  }

  ctx.drawImage(images.munshi, PAD, H - 200, 120, 110);
  ctx.fillStyle = '#16161a';
  ctx.font = `800 52px ${sans}`;
  ctx.fillText('munshi', PAD + 150, H - 130);
  ctx.font = `500 30px ${mono}`;
  ctx.fillStyle = 'rgba(22,22,26,.78)';
  ctx.fillText('what you said vs what you did', PAD + 150, H - 88);
}
