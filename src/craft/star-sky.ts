// 只缓存最近一个尺寸的静态星野，不持有已关闭的对话框。
let sky: HTMLCanvasElement | undefined;
let size = '';
export function paintSky(canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const scale = Math.min(devicePixelRatio, 2, 3200 / Math.max(w, h));
  const key = [w,h,scale].join('/');
  if (!sky || size !== key) {
    sky = document.createElement('canvas');
    sky.width = w * scale;
    sky.height = h * scale;
    drawSky(sky.getContext('2d')!, w, h, scale);
    size = key;
  }
  canvas.width = sky.width;
  canvas.height = sky.height;
  canvas.getContext('2d')!.drawImage(sky, 0, 0);
}

function drawSky(ctx: CanvasRenderingContext2D, w: number, h: number, scale: number) {
  ctx.scale(scale, scale);
  let seed = 7812;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const cloud = document.createElement('canvas');
  cloud.width = Math.ceil(w / 3);
  cloud.height = Math.ceil(h / 3);
  const brush = cloud.getContext('2d')!;
  const pixels = brush.createImageData(cloud.width, cloud.height);
  const field = new Float32Array(65536);
  for (let i = 0; i < field.length; i++) field[i] = random();
  const at = (x: number, y: number) => field[(x & 255) + ((y & 255) << 8)];
  const mix = (a: number, b: number, f: number) => a + (b - a) * f * f * (3 - 2 * f);
  function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    return mix(mix(at(i, j), at(i + 1, j), x - i), mix(at(i, j + 1), at(i + 1, j + 1), x - i), y - j);
  }
  for (let y = 0, i = 0; y < cloud.height; y++) {
    for (let x = 0; x < cloud.width; x++) {
      const u = x / cloud.width, v = y / cloud.height;
      const a = 8 * u, b = 6 * v;
      const t = v - .8 + .64 * u + (noise(a, b) - .5) * .23;
      const mist = Math.pow(.46 * noise(a, b) + .3 * noise(3*a, 3*b) +
        .16 * noise(9*a, 9*b) + .08 * noise(25*a, 25*b), 3) * Math.exp(-14 * t*t);
      pixels.data[i++] = mist * (170 - 125 * u);
      pixels.data[i++] = mist * (85 + 150 * u);
      pixels.data[i++] = mist * 320;
      pixels.data[i++] = 155;
    }
  }
  brush.putImageData(pixels, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(cloud, 0, 0, w, h);
  for (let i = 0; i < w * h / 285; i++) {
    const x = random() * w, y = random() * h, r = random() ** 5;
    ctx.fillStyle = i % 6 ? '#c7eaff' : '#ffd995';
    ctx.globalAlpha = .13 + .64 * random();
    ctx.beginPath();
    ctx.arc(x, y, .35 + .8 * r, 0, Math.PI * 2);
    ctx.fill();
    if (r > .954) {
      const size = 5 + random() * 13;
      const halo = ctx.createRadialGradient(x, y, 0, x, y, size);
      halo.addColorStop(0, '#97ddffbb');
      halo.addColorStop(.22, '#68baff38');
      halo.addColorStop(1, '#318fff00');
      ctx.fillStyle = halo;
      ctx.fillRect(x - size, y - size, 2 * size, 2 * size);
      ctx.fillStyle = '#c3eeff88';
      ctx.fillRect(x - size / 3, y, size * 2 / 3, .7);
      ctx.fillRect(x, y - size / 2, .7, size);
    }
  }
}
