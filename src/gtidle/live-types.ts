// Type-only: reuse the current host definitions without loading the 3D runtime.
import type { GtIdleLiveBridge as PageBridge } from '../userscript/bridge';
export type { GtIdleRecipe } from '../userscript/bridge';

// 0.13.12 item metadata is optional on older hosts.
type LiveItem = PageBridge['ITEMS'][string] & {
  wirelessCharger?: boolean;
  wirelessTransmitter?: boolean;
  wirelessSandboxOnly?: boolean;
  nativeWirelessRecipe?: string;
  electricTool?: boolean;
  maxCharge?: number;
};

export interface GtIdleLiveBridge extends PageBridge {
  ITEMS: Record<string, LiveItem>;
}
