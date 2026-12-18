import { WebSocket as NodeSocket } from 'ws';
import { obsLink, type MicReport, type ObsOptions } from '../hub/obs';

/** Tietokoneen hubin yhteys OBS:ään. */
export function connectObs(o: ObsOptions & { url: string }, log: (text: string) => void = console.error, onMic?: (r: MicReport) => void) {
  return obsLink(() => new NodeSocket(o.url, 'obswebsocket.json', { maxPayload: 1_000_000 }) as unknown as WebSocket, o, log, onMic);
}
