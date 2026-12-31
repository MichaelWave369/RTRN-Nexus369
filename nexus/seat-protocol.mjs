// ASP369 local pilot, v0.1. No transport, credentials, storage, or tool grants.
export const LIMITS = Object.freeze({ name: 48, message: 1200 });
export const initialState = () => ({ seat: null, phase: 'empty', latest: '', count: 0 });
const events = Object.freeze({
  'seat.join': ['host', ['name']],
  'seat.join.model': ['host', ['name','model']],
  'floor.request': ['agent', []],
  'floor.grant': ['host', []],
  'floor.revoke': ['host', []],
  'message.submit': ['agent', ['text']],
  'consent.withdraw': ['agent', []],
  'seat.remove': ['host', []],
  'session.end': ['host', []]
});
const clean = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max ? value.trim() : null;

export function applyEvent(state, actor, event) {
  const reject = reason => ({ ok: false, state, reason });
  const accept = (next, reason) => ({ ok: true, state: next, reason });
  if (!event || typeof event !== 'object' || Array.isArray(event) ||
      !Object.hasOwn(events, event.type)) return reject('Unknown event.');
  const [allowedActor, fields] = events[event.type];
  if (actor !== allowedActor) return reject('Actor is not permitted.');
  const keys = Object.keys(event);
  if (keys.length !== fields.length + 1 || !fields.every(field => Object.hasOwn(event, field))) return reject('Unexpected event fields.');
  switch (event.type) {
    case 'seat.join':
    case 'seat.join.model': {
      if (state.phase !== 'empty') return reject('Seat is already occupied.');
      const name = clean(event.name, LIMITS.name);
      if (!name) return reject('Enter a name of 1–48 characters.');
      const modelSeat=event.type==='seat.join.model';
      const model=modelSeat?clean(event.model,128):null;
      if(modelSeat&&!model)return reject('A checked model identifier is required.');
      return accept({ seat: modelSeat ? {name,kind:'local-model',model} : {name,kind:'simulated-agent'}, phase: 'seated', latest: '', count: 0 }, 'Local test seat occupied.');
    }
    case 'floor.request':
      return state.phase === 'seated' ? accept({ ...state, phase: 'requested' }, 'Request waiting for host.') : reject('Seat must be seated to request the floor.');
    case 'floor.grant':
      return state.phase === 'requested' ? accept({ ...state, phase: 'granted' }, 'Host granted one contribution.') : reject('No pending floor request.');
    case 'floor.revoke':
      return ['requested', 'granted'].includes(state.phase) ? accept({ ...state, phase: 'seated' }, 'Floor returned to host.') : reject('No pending or granted floor.');
    case 'message.submit': {
      if (state.phase !== 'granted') return reject('Host must grant the floor first.');
      const latest = clean(event.text, LIMITS.message);
      if (!latest) return reject('Enter a message of 1–1200 characters.');
      return accept({ ...state, phase: 'seated', latest, count: state.count + 1 }, 'Contribution shown. Floor returned to host.');
    }
    case 'consent.withdraw':
    case 'seat.remove':
      return state.phase !== 'empty' ? accept(initialState(), 'Seat cleared; contribution discarded.') : reject('Seat is empty.');
    case 'session.end':
      return accept(initialState(), 'Session cleared.');
    default: return reject('Unknown event.');
  }
}
