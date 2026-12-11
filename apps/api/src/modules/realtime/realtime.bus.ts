import { EventEmitter } from 'node:events';

export type RealtimeEvent =
  | {
      type: 'attendance.punch';
      payload: {
        employeeId: string;
        employeeCode: string;
        name: string;
        status: string;
        punchTimeIso: string;
        source: string;
      };
    }
  | {
      type: 'biometric.unmapped';
      payload: {
        deviceCode: string;
        biometricUserId: string;
        count: number;
      };
    };

export class RealtimeEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(200);
  }

  publish(event: RealtimeEvent) {
    this.emitter.emit('event', event);
  }

  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    this.emitter.on('event', listener);
    return () => {
      this.emitter.off('event', listener);
    };
  }
}
