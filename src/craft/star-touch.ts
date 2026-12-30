type Point = { x: number; y: number };
type Camera = Point & { zoom: number };

// Pointer capture belongs to the stationary viewport, never to the transformed SVG.
export function starGestures(
  dialog: HTMLDialogElement,
  stage: HTMLElement,
  camera: () => Camera,
  start: () => void,
  paint: () => void,
  tap: (index: number) => void,
  home: () => void,
) {
  const layer = stage.parentElement!;
  const reset = dialog.querySelector<HTMLElement>('[data-cs=reset]')!;
  const points = new Map<number, Point>();
  const origin = { x: 0, y: 0 };
  let mode: 'idle' | 'tap' | 'drag' | 'pair' | 'zoom' | 'resume' = 'idle';
  let base = { x: 0, y: 0, dx: 0, dy: 0, d: 0, z: 1 };
  let target = -1,
    frame = 0,
    mouse = false,
    block = false,
    scaling = false,
    aim: PointerEvent | undefined;
  const schedule = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
  };
  const span = () => {
    const [p, q] = points.values();
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, d: Math.hypot(p.x - q.x, p.y - q.y) };
  };
  function pair() {
    const { x, y, d } = span(),
      c = camera();
    base = { x, y, d, z: c.zoom, dx: (x - c.x) / c.zoom, dy: (y - c.y) / c.zoom };
    scaling = false;
    mode = 'pair';
  }
  function cancel() {
    mode = 'idle';
    aim = undefined;
    if (points.size) block = true;
    points.clear();
    cancelAnimationFrame(frame);
    frame = 0;
  }
  window.addEventListener('blur', cancel);
  dialog.addEventListener(
    'pointerdown',
    (e) => {
      if (!points.size) block = false;
      else if (!layer.contains(e.target as Node)) {
        block = true;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  layer.onpointerdown = (e) => {
    if (e.button || points.size >= 2 || (points.size && (e.pointerType !== 'touch' || mouse))) return;
    if (!points.size) {
      if (!e.isPrimary) return;
      start();
      const r = stage.getBoundingClientRect();
      origin.x = r.left + r.width / 2;
      origin.y = r.top + r.height / 2;
      mouse = e.pointerType !== 'touch';
    }
    e.preventDefault();
    const p = { x: e.clientX - origin.x, y: e.clientY - origin.y };
    points.set(e.pointerId, p);
    if (!mouse) layer.setPointerCapture(e.pointerId);
    if (points.size === 2) {
      block = true;
      pair();
      return;
    }
    const c = camera();
    base = { ...p, dx: c.x, dy: c.y, z: c.zoom, d: 0 };
    target = Number((e.target as Element).closest<HTMLElement>('[data-star]')?.dataset.star ?? -1);
    mode = 'tap';
  };
  layer.onpointermove = (e) => {
    if (!points.has(e.pointerId)) return;
    const p = { x: e.clientX - origin.x, y: e.clientY - origin.y };
    points.set(e.pointerId, p);
    const c = camera();
    if (points.size === 2) {
      const { x, y, d } = span();
      if (base.d < 20) {
        if (d >= 20) pair();
        return;
      }
      if (Math.abs(d - base.d) >= Math.max(4, base.d * 0.025)) scaling = true;
      const jitter = !scaling;
      if (jitter && Math.hypot(x - base.x, y - base.y) < 6) return;
      mode = 'zoom';
      c.zoom = Math.min(Math.max(5, base.z), Math.max(1, base.z * (jitter ? 1 : d / base.d)));
      c.x = x - base.dx * c.zoom;
      c.y = y - base.dy * c.zoom;
    } else {
      const dx = p.x - base.x,
        dy = p.y - base.y;
      if (mode !== 'drag' && Math.hypot(dx, dy) < (mode === 'resume' ? 3 : 6)) return;
      if (mouse && mode !== 'drag') layer.setPointerCapture(e.pointerId);
      mode = 'drag';
      block = true;
      c.x = base.dx + dx;
      c.y = base.dy + dy;
    }
    schedule();
  };
  function release(e: PointerEvent) {
    if (!points.delete(e.pointerId)) return;
    const c = camera();
    if (e.type !== 'pointerup') block = true;
    if (points.size) {
      const p = points.values().next().value!;
      base = { ...p, dx: c.x, dy: c.y, z: c.zoom, d: 0 };
      mode = 'resume';
      return;
    }
    if (!mouse) {
      block = true;
      if (
        mode === 'tap' &&
        e.type === 'pointerup' &&
        Math.hypot(e.clientX - origin.x - base.x, e.clientY - origin.y - base.y) < 6
      )
        tap(target);
      if ((mode === 'zoom' || mode === 'resume') && c.zoom === 1) home();
    }
    mode = 'idle';
  }
  layer.onpointerup = layer.onpointercancel = layer.onlostpointercapture = release;
  layer.onpointerleave = (e) => {
    if (mouse && mode === 'tap') release(e);
  };
  // Some mobile browsers suppress the synthetic click immediately after a drag.
  reset.onpointerdown = (e) => {
    aim = e.pointerType === 'touch' && e.isPrimary ? e : undefined;
  };
  reset.onpointercancel = () => {
    aim = undefined;
  };
  reset.onpointerup = (e) => {
    if (aim?.pointerId === e.pointerId && Math.hypot(e.clientX - aim.clientX, e.clientY - aim.clientY) < 6) home();
    aim = undefined;
  };
  dialog.addEventListener(
    'click',
    (e) => {
      if (block && e.detail) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  return {
    cancel,
    busy: () => points.size > 0,
    destroy() {
      cancel();
      window.removeEventListener('blur', cancel);
    },
  };
}
