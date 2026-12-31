// ASP369 v1 local envelopes. Actor comes from trusted caller, NEVER the payload.
import { initialState, applyEvent } from './seat-protocol.mjs';
export const VERSION = 1;
const envelopeKeys = ['version','sessionId','seatId','grantId','seq','event'];
export function createSession({ makeId = () => globalThis.crypto.randomUUID() } = {}) {
  let state = initialState(), sessionId = makeId(), seatId = null, grantId = null;
  let seq = { host: 0, agent: 0 };
  const snapshot = () => ({ state: structuredClone(state), sessionId, seatId, grantId, seq: {...seq} });
  function envelope(actor, event) {
    if (!Object.hasOwn(seq,actor)) throw new TypeError('Invalid local actor.');
    return { version: VERSION, sessionId, seatId, grantId, seq: seq[actor]+1, event };
  }
  function receive(actor, msg) {
    const reject = reason => ({ ok:false, reason, ...snapshot() });
    if (!Object.hasOwn(seq,actor)) return reject('Invalid local actor.');
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) ||
        Object.keys(msg).length !== envelopeKeys.length || !envelopeKeys.every(k=>Object.hasOwn(msg,k)))
      return reject('Invalid envelope fields.');
    if (msg.version !== VERSION) return reject('Unsupported protocol version.');
    if (msg.sessionId !== sessionId || msg.seatId !== seatId || msg.grantId !== grantId) return reject('Stale or foreign session/seat/grant.');
    if (!Number.isSafeInteger(msg.seq) || msg.seq !== seq[actor]+1) return reject('Replay or out-of-order envelope.');
    const result = applyEvent(state,actor,msg.event);
    if (!result.ok) return reject(result.reason);
    state = result.state;
    seq[actor] = msg.seq;
    if (msg.event.type === 'seat.join' || msg.event.type === 'seat.join.model') seatId = makeId();
    if (msg.event.type === 'floor.grant') grantId = makeId();
    if (state.phase !== 'granted') grantId = null;
    if (state.phase === 'empty') { seatId = null; seq.agent = 0; }
    if (msg.event.type === 'session.end') { sessionId = makeId(); seq = { host:0,agent:0 }; }
    return { ok:true, reason:result.reason, ...snapshot() };
  }
  return Object.freeze({ snapshot, envelope, receive, dispatch:(actor,event)=>receive(actor,envelope(actor,event)) });
}
