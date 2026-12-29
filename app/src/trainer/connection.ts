import { HeartRateBle, TrainerBle } from './ble';
import { Strip, SimulatedHeartRate } from './heartRate';
import { Session } from './trainer';
import { sensors } from './sensors';
import { Simulated } from './simulated';

/** Connects from any screen. `onChange` is called on start and on finish. */
export async function connectTrainer(simulated: boolean, onChange: () => void): Promise<void> {
  await sensors.session?.closeUp();
  sensors.simulatedOnes = simulated;
  const s = (sensors.session = new Session(simulated ? new Simulated() : new TrainerBle())),
    waiting = s.connect();
  onChange();
  await waiting;
  onChange();
}
export async function connectStrap(simulated: boolean, onChange: () => void): Promise<void> {
  await sensors.strip?.closeUp();
  const b = (sensors.strip = new Strip(simulated ? new SimulatedHeartRate(true) : new HeartRateBle())),
    waiting = b.connect();
  onChange();
  await waiting;
  onChange();
}
