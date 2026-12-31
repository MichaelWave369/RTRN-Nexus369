import { createSession } from './seat-session.mjs';
import { installModelPanel } from './model-panel.mjs';
const $ = id => document.getElementById(id);
const session = createSession();
let state = session.snapshot().state, stream = null, cameraEpoch = 0, pendingCamera = false;
const say = (text, error = false) => {
  $('feedback').textContent = text;
  $('feedback').classList.toggle('error', error);
};
const cameraControls = () => {
  $('camera-start').disabled = pendingCamera || !!stream;
  $('camera-stop').disabled = !pendingCamera && !stream;
  $('camera-state').textContent = stream ? 'Camera on · local' : pendingCamera ? 'Permission pending' : 'Camera off';
};
function stopCamera() {
  cameraEpoch++;
  pendingCamera = false;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  $('camera').srcObject = null;
  $('camera').hidden = true;
  $('host-placeholder').hidden = false;
  cameraControls();
}
async function startCamera() {
  if (stream || pendingCamera) return;
  if (!navigator.mediaDevices?.getUserMedia) return say('Camera unavailable. Use localhost or HTTPS.', true);
  const epoch = ++cameraEpoch;
  pendingCamera = true;
  cameraControls();
  try {
    const incoming = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    if (epoch !== cameraEpoch) { incoming.getTracks().forEach(track => track.stop()); return; }
    stream = incoming;
    pendingCamera = false;
    for (const track of stream.getTracks()) track.addEventListener('ended', () => { if (stream === incoming) { stopCamera(); say('Camera disconnected.'); } }, { once: true });
    $('camera').srcObject = stream;
    $('camera').hidden = false;
    $('host-placeholder').hidden = true;
    cameraControls();
    say('Camera preview enabled on this device only.');
  } catch {
    if (epoch !== cameraEpoch) return;
    pendingCamera = false;
    cameraControls();
    say('Camera unavailable or permission denied. Text pilot still works.', true);
  }
}
function render() {
  const { seat, phase, latest, count } = state;
  const occupied = !!seat, modelSeat=seat?.kind==='local-model', requested = phase === 'requested', granted = phase === 'granted';
  $('occupancy').textContent = (occupied ? '2' : '1') + ' of 2 seats occupied';
  $('host-name').textContent = $('host-input').value.trim() || 'Host';
  $('agent-name').textContent = seat?.name || 'Open agent seat';
  $('agent-kind').textContent = occupied ? (modelSeat ? 'Local model · '+seat.model+' · human-reviewed text' : 'Simulated agent · manual text') : 'No participant connected';
  $('agent-avatar').textContent = occupied ? Array.from(seat.name)[0].toUpperCase() : '+';
  $('agent-state').textContent = !occupied ? 'Empty' : requested ? 'Hand raised' : granted ? 'Has the floor' : 'Seated';
  $('agent-caption').textContent = latest || (occupied ? 'No contribution yet.' : 'Awaiting a participant.');
  $('host-floor').textContent = granted ? 'One contribution granted to the guest.' : requested ? 'Agent requested the floor.' : 'You have the floor.';
  $('floor-chip').textContent = granted ? (modelSeat?'Floor: local model seat':'Floor: test agent') : 'Floor: host';
  $('host-seat').classList.toggle('active', !granted);
  $('guest-seat').classList.toggle('active', granted);
  $('guest-seat').classList.toggle('requested', requested);
  $('contribution-count').textContent = count + (count === 1 ? ' contribution' : ' contributions');
  $('seat-input').disabled = occupied;
  $('seat-mode').disabled = occupied;
  $('consent').disabled = occupied;
  $('join').disabled = occupied || !$('consent').checked || !$('seat-input').value.trim() || ($('seat-mode').value==='model'&&!modelPanel.isReady());
  $('remove').disabled = !occupied;
  $('leave').disabled = !occupied;
  $('request').disabled = phase !== 'seated';
  $('grant').disabled = !requested;
  $('revoke').disabled = !requested && !granted;
  $('message').disabled = !occupied || modelSeat;
  $('sample').disabled = !occupied || modelSeat;
  $('submit').disabled = !granted || modelSeat || !$('message').value.trim();
  $('harness-note').textContent = modelSeat ? 'Raise a hand and use the local adapter below. Only a reviewed draft is published.' : 'Manual simulation only. No model or external agent is connected to this seat.';
  modelPanel.render();
}
function clearGuestInputs() {
  $('message').value = '';
  $('seat-input').value = '';
  $('seat-mode').value = 'manual';
  $('consent').checked = false;
}
function dispatch(actor, event) {
  const result = session.dispatch(actor, event);
  if (!result.ok) return say(result.reason, true);
  state = result.state;
  if (['seat.remove','consent.withdraw','session.end'].includes(event.type)) clearGuestInputs();
  if (event.type === 'message.submit') $('message').value = '';
  say(result.reason);
  render();
}
$('host-input').addEventListener('input',render);
for (const id of ['seat-input','seat-mode','consent','message']) $(id).addEventListener('input',render);
$('camera-start').addEventListener('click',startCamera);
$('camera-stop').addEventListener('click',()=>{stopCamera();say('Camera stopped.');});
$('join').addEventListener('click',()=>{if ($('consent').checked) {const kind=$('seat-mode').value==='model';if(kind&&!modelPanel.isReady())return; dispatch('host',kind?{type:'seat.join.model',name:$('seat-input').value,model:modelPanel.model()}:{type:'seat.join',name:$('seat-input').value});}});
$('remove').addEventListener('click',()=>dispatch('host',{type:'seat.remove'}));
$('leave').addEventListener('click',()=>dispatch('agent',{type:'consent.withdraw'}));
$('request').addEventListener('click',()=>dispatch('agent',{type:'floor.request'}));
$('grant').addEventListener('click',()=>dispatch('host',{type:'floor.grant'}));
$('revoke').addEventListener('click',()=>dispatch('host',{type:'floor.revoke'}));
$('sample').addEventListener('click',()=>{$('message').value='Hello, Roundtable. This is a manually inserted test contribution, not a model response.';render();});
$('submit').addEventListener('click',()=>{if(state.seat?.kind==='simulated-agent')dispatch('agent',{type:'message.submit',text:$('message').value});});
const modelPanel=installModelPanel({getSession:session.snapshot,dispatch,onChange:render});
function endSession() {stopCamera(); $('host-input').value='Host'; dispatch('host',{type:'session.end'});modelPanel.disconnect();}
$('end').addEventListener('click',endSession);
window.addEventListener('pagehide',endSession);
cameraControls();render();
