import { useMemo, type ReactNode } from "react";
import type { DeviceSummary } from "../types";
import type { DeviceIconTarget } from "../../../worker/src/device-appearance";
import { resolveTargetsIcon, resolveIconUrl } from "./device-icons";
import { DeviceIcons, DeviceImage, type IconKind } from "./ui";

export function DeviceIconsProvider({ devices, children }: { devices: DeviceSummary[]; children: ReactNode }) {
  const render = useMemo(() => {
    const byId = new Map(devices.map(d => [d.deviceId, d]));
    return (targets: readonly DeviceIconTarget[], fallback: IconKind) => {
      const key = resolveTargetsIcon(byId, targets);
      const src = key && resolveIconUrl(key);
      return src ? <DeviceImage key={src} src={src} fallback={fallback}/> : null;
    };
  }, [devices]);
  return <DeviceIcons.Provider value={render}>{children}</DeviceIcons.Provider>;
}
