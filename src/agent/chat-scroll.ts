// The outer transcript owns its scroll position independently of nested tool
// and reasoning panes. All writes (including history compensation) land here.
export class ChatScroll {
  private following = true;
  private landedTop = 0;
  private landedFloor = 0;

  constructor(
    private readonly port: HTMLElement,
    flow: HTMLElement,
    private readonly button: HTMLElement,
    private readonly loadOlder: () => void,
    signal: AbortSignal,
  ) {
    // A fixed-height scrollport alone won't report growing answers or folds.
    const observer = new ResizeObserver(() => this.sync());
    observer.observe(port);
    observer.observe(flow);
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    port.addEventListener('scroll', () => this.sync(), { signal });
  }

  follow(): void {
    this.following = true;
    this.sync(true);
  }

  // Read before writing even on resize: a wheel/keyboard/scrollbar move may
  // already be visible before its queued scroll event. Growth changes the
  // floor, not scrollTop. Shrink can only clamp our previous landing.
  private sync(force = false): void {
    const el = this.port;
    if (!el.clientHeight) return; // display:none has no usable reading position
    const floor = el.scrollHeight - el.clientHeight;
    const movement = force ? 0 : el.scrollTop - Math.min(this.landedTop, floor);
    // A small upward gesture counts immediately. Only give the 24px
    // tolerance on the way back down, never on native layout anchoring.
    if (movement < -1 && floor - el.scrollTop > 1) this.following = false;
    // An answer may grow between reaching the previous bottom and delivery.
    const reachedEnd = Math.abs(this.landedFloor - el.scrollTop) <= 1 || floor - el.scrollTop <= 1;
    if (movement > 0 && (reachedEnd || (floor === this.landedFloor && floor - el.scrollTop <= 24))) {
      this.following = true;
    }
    el.style.overflowAnchor = this.following ? 'none' : 'auto';
    if (this.following && el.scrollTop !== floor) el.scrollTop = floor;
    this.landedTop = el.scrollTop;
    this.landedFloor = floor;
    this.button.style.display = this.following ? 'none' : 'inline-flex';
    if (movement < -1 && el.scrollTop <= 1) this.loadOlder();
  }

  preserve(anchor: Element, change: () => Element): void {
    // Capture at commit, after any async attachment reads. Measure the same
    // row again so any native scroll anchoring is counted only once.
    this.sync();
    const before = anchor.getBoundingClientRect().top;
    const after = change().getBoundingClientRect().top;
    if (!this.following && this.port.clientHeight) {
      this.port.scrollTop += after - before;
      this.landedTop = this.port.scrollTop;
    }
    this.sync();
  }

  // Completing a run folds its process rows. If the reader is inside an
  // answer, preserve that text's offset across the live -> saved DOM swap.
  settle(user: Element, live: Element, saved: Element): void {
    const line = this.port.getBoundingClientRect().top;
    const answers = Array.from(live.querySelectorAll(':scope > .gtag-answer'));
    const index = answers.findIndex(el => {
      const rect = el.getBoundingClientRect();
      return rect.top <= line && rect.bottom > line;
    });
    const answer = saved.querySelectorAll(':scope > .gtag-answer')[index];
    this.preserve(answer ? answers[index] : user, () => {
      user.replaceWith(saved);
      live.remove();
      return answer ?? saved;
    });
  }
}
