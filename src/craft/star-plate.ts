// The bands are seats, not depth levels. A shared component can move between
// bands when that shortens the total distance to all of its parents.
export function plateSeats(n: number, radius: number, vertical: number) {
  const points = [{ x: 0, y: 0 }];
  const caps = Math.min(Math.max(0, Math.floor((vertical / radius - 1.02) * 5)), 3);
  const outer = Math.min(Math.max(0, n - 68), caps * 14);
  const count = n - 1 - outer;
  const bands = count <= 4 ? 1 : count < 20 ? 2 : count <= 32 ? 3 : count <= 68 ? 4 : count <= 90 ? 5 : 6;
  const inner = bands === 1 ? 215 : bands === 2 ? 152 : bands === 3 ? 135 : bands === 4 ? 113 : 92;
  const end = bands === 2 ? 294 : bands === 3 ? 339 : bands === 4 ? 350 : 368;
  const rings = Array.from({ length: bands }, (_, i) => inner + (i * (end - inner)) / Math.max(1, bands - 1));
  let remaining = count;
  const seat = (angle: number, r: number) => {
    const a = (angle * Math.PI) / 180;
    points.push({ x: (r * Math.cos(a) * radius) / 411, y: (r * Math.sin(a) * radius) / 411 });
  };
  for (let k = 0; k < bands; k++) {
    const r = rings[k];
    const total = rings.slice(k).reduce((a, b) => a + b, 0);
    // With three bands, round a little inward so the longest outside chords have space.
    const m =
      k === bands - 1
        ? remaining
        : k === 0
          ? Math.min(6, Math.max(2, Math.round(count * 0.25)))
          : Math.round((remaining * r) / total + (bands === 3 ? 0.2 : 0));
    for (let j = 0; j < m; j++)
      seat(-75 + (j * 360) / m + k * 14.5 + Math.sin(j * 18.9 + k * 7) * 1.65, r + Math.cos(j * 2.7 + k * 1.89) * 7);
    remaining -= m;
  }
  // Continue the circular field above and below the dial on tall screens.
  const rows = Math.min(caps, Math.ceil(outer / 14));
  for (let i = 0; i < rows * 2; i++) {
    const row = Math.floor(i / 2);
    const r = 425 + (((vertical / radius) * 411 - 445) * (row + 1)) / rows;
    const arc = (Math.asin(345 / r) * 180) / Math.PI;
    const m = Math.ceil((n - points.length) / (rows * 2 - i));
    for (let j = 0; j < m; j++) seat((i % 2 ? 90 : -90) + (m < 2 ? 0 : arc * ((2 * j) / (m - 1) - 1)), r);
  }
  return { points, rings };
}

// All ornament lives in the same SVG coordinate system as the graph. No
// clipping or interaction surface. Tick marks share one path per weight.
export function dial(radius: number, core: number, rings: number[]) {
  const f = (x: number) => x.toFixed(2);
  const pt = (a: number, r: number) =>
    f(Math.cos((a * Math.PI) / 180) * r) + ' ' + f(Math.sin((a * Math.PI) / 180) * r);
  const arc = (r: number, a: number, b: number) => 'M' + pt(a, r) + 'A' + r + ' ' + r + ' 0 0 1 ' + pt(b, r);
  const line = (d: string, w: number, o: number) =>
    '<path d="' + d + '" stroke-width="' + w + '" opacity="' + o + '"/>';
  const circle = (r: number, o: number) => '<circle r="' + r + '" opacity="' + o + '"/>';
  const k = radius / 411;
  let marks = '',
    ticks = '',
    glints = '',
    halo = '';
  for (let i = 0; i < 180; i++) {
    const d = 'M' + pt(2 * i, 408) + 'L' + pt(2 * i, i % 15 === 0 ? 398 : i % 5 === 0 ? 401 : 405);
    if (i % 5 === 0) marks += d;
    else ticks += d;
  }
  for (let i = 0; i < 8; i++) {
    const a = 45 * i,
      b = a + 11 + ((i * 3) % 12);
    marks += 'M' + pt(a - 1.6, 404) + 'L' + pt(a, 399) + 'L' + pt(a + 1.6, 404) + 'L' + pt(a, 409) + 'Z';
    glints += arc(396, b, b + (i % 3 ? 6 : 12)) + 'M' + pt(b, 393) + 'L' + pt(b, 399);
  }
  const r = core / k + 14;
  for (let i = 0; i < 3; i++) halo += arc(r, 120 * i + 16, 120 * i + 84);
  return (
    '<g class="cs-dial" stroke="#a2c5eb" transform="scale(' +
    k +
    ')">' +
    circle(411, 0.26) +
    circle(397, 0.21) +
    circle(391, 0.1) +
    line(ticks, 0.9, 0.27) +
    line(marks, 1.1, 0.62) +
    line(glints, 1.5, 0.83) +
    rings.map((v) => circle(v, 0.12)).join('') +
    circle(r - 4, 0.48) +
    circle(r + 5, 0.28) +
    line(halo, 1.3, 0.84) +
    '</g>'
  );
}
