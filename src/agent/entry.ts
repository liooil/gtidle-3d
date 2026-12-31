import { racing } from '../gtidle/navigation';
import { getPageWindow, waitForGtIdleBridge } from '../userscript/bridge';
import { GtIdleAgentWidget } from './panel';

declare global {
  interface Window {
    __GTIDLE_AGENT_WIDGET__?: boolean;
  }
}

async function main(): Promise<void> {
  const pw = getPageWindow();
  // The native client waits for authenticated hydration. Never mount an unscoped second panel.
  if (pw.__GTIDLE_AGENT_WIDGET__ || pw.__GTIDLE_AGENT_MP__ || document.querySelector('script[src*="mp-client.js"]')) return;
  const bridge = await waitForGtIdleBridge(20000);
  if (!bridge) {
    console.warn('[GTIdle AI 助手] 未检测到 GTIdle 运行时（Game.state），插件未激活。');
    return;
  }
  if (racing(bridge.Game) || pw.__GTIDLE_AGENT_WIDGET__) return;
  new GtIdleAgentWidget(bridge);
  pw.__GTIDLE_AGENT_WIDGET__ = true;
  console.info('[GTIdle AI 助手] 已挂载 DeepSeek 工程助手（按 F8 或点击顶栏「AI 助手」按钮打开）。');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void main(), { once: true });
} else {
  void main();
}
