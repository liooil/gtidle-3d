import { racing } from '../gtidle/navigation';
import { waitForGtIdleBridge } from '../userscript/bridge';
import { GtIdleAgentWidget } from './panel';

type Scope = { scope: string; isActive(): boolean };
declare global { interface Window { __GTIDLE_AGENT_MP__?: Scope } }

let current: Scope | undefined;
let widget: GtIdleAgentWidget | undefined;
async function reconcile(): Promise<void> {
  const next = window.__GTIDLE_AGENT_MP__;
  if (next === current && next?.isActive()) return;
  widget?.dispose();
  widget = undefined;
  current = next;
  if (!next?.scope || !next.isActive()) return;
  const bridge = await waitForGtIdleBridge(20000);
  if (!bridge || racing(bridge.Game) || current !== next || !next.isActive()) return;
  widget = new GtIdleAgentWidget(bridge, next);
}
window.addEventListener('gtidle-agent-scope', () => void reconcile());
void reconcile();
