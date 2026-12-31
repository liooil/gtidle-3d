import { racing } from '../gtidle/navigation';
import { getPageWindow, waitForGtIdleBridge } from './bridge';
import { GtIdle3DWidget } from './widget';

declare global {
  interface Window {
    __GTIDLE_3D_WIDGET__?: GtIdle3DWidget;
  }
}

async function main(): Promise<void> {
  const pw = getPageWindow();
  if (pw.__GTIDLE_3D_WIDGET__) return;
  const bridge = await waitForGtIdleBridge(20000);
  if (!bridge) {
    console.warn('[GTIdle 3D] 未检测到 GTIdle 运行时（Game.state），插件未激活。');
    return;
  }
  if (racing(bridge.Game) || pw.__GTIDLE_3D_WIDGET__) return;
  const widget = new GtIdle3DWidget(bridge);
  pw.__GTIDLE_3D_WIDGET__ = widget;
  console.info('[GTIdle 3D] 已挂载 3D 工厂视图插件（按 F9 或点击 3D 视图打开）。');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void main(), { once: true });
} else {
  void main();
}
