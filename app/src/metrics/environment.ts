import { registerPlugin } from '@capacitor/core';
import { Device } from '@capacitor/device';

const Thermal = registerPlugin<{ state(): Promise<{ value: string }>; awake(o: { yes: boolean }): Promise<void> }>('Thermal', {
  web: { state: async () => ({ value: 'unknown' }), awake: async () => {} },
});
/** When false, the iPad turns the screen off again according to its settings. */
export const keepScreenOn = (yes: boolean) => {
  void Thermal.awake({ yes }).catch(() => {});
};
/** iPad heat and battery. If one fails, the benchmark carries on. */
export async function readEnvironment(scale: number) {
  const [t, b] = await Promise.all([
    Thermal.state().catch(() => ({ value: 'unknown' })),
    Device.getBatteryInfo().catch(() => ({ batteryLevel: undefined })),
  ]);
  return { thermal: t.value, battery: Math.round((b.batteryLevel ?? -1) * 100) / 100, scale };
}
