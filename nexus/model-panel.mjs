// Browser bridge: explicit same-origin local check; one opt-in prompt; human-reviewed publication.
const $=id=>document.getElementById(id);
const scopeOf=s=>s.state.phase==='granted'&&s.state.seat?.kind==='local-model'? [s.sessionId,s.seatId,s.grantId].join('/') : null;
export function installModelPanel({getSession, dispatch, onChange, fetchImpl=globalThis.fetch, isLocal=()=>globalThis.location?.origin==='http://127.0.0.1:8765'}) {
  let conn=null, checking=null, pending=null, draft=null, boundScope=null;
  function note(text,error=false){$('model-status').textContent=text;$('model-status').classList.toggle('error',error);}
  function clearDraft(){
    const old=pending;pending=null;old?.controller.abort();
    draft=null;$('model-draft').value='';$('model-consent').checked=false;
  }
  function currentScope(){const s=getSession();return conn?.model===s.state.seat?.model?scopeOf(s):null;}
  function render(){
    const scope=currentScope();
    if(scope!==boundScope){
      clearDraft();$('model-prompt').value='';boundScope=scope;
      if(conn)note(scope?'Model has one granted contribution. Enter the exact prompt and approve it.':'Local companion checked; waiting for an admitted model seat with floor.');
    }
    const active=!!conn&&!!scope;
    $('model-connect').disabled=!!conn||!!checking;
    $('model-disconnect').disabled=!conn&&!checking;
    $('model-prompt').disabled=!active||!!pending;
    $('model-consent').disabled=!active||!!pending||!$('model-prompt').value.trim();
    $('model-generate').disabled=!active||!!pending||!$('model-consent').checked||!$('model-prompt').value.trim()||$('model-prompt').value.length>2000;
    $('model-cancel').disabled=!pending&&!draft;
    $('model-publish').disabled=!active||!!pending||!draft||draft.scope!==scope;
  }
  async function connect(){
    if(conn||checking)return;
    if(!isLocal())return note('Use the dedicated companion at http://127.0.0.1:8765/nexus/. No model call made.',true);
    checking=new AbortController();const attempt=checking;render();
    const timeout=setTimeout(()=>attempt.abort(),5000);
    try{
      const r=await fetchImpl('/api/status',{headers:{'X-Nexus-Intent':'status'},cache:'no-store',redirect:'error',signal:attempt.signal});
      if(!r.ok)throw new Error('Status failed');
      const result=await r.json();
      if(checking!==attempt||attempt.signal.aborted)return;
      if(result.mode!=='isolated-ollama'||typeof result.model!=='string'||!/^[a-f0-9]{64}$/.test(result.token??''))throw new Error('Invalid companion response');
      conn={model:result.model,token:result.token};
      note('Local companion checked: '+conn.model+'. No prompt sent.');
    } catch{if(checking===attempt)note('Local companion unavailable. Manual mode remains available.',true);}
    finally{clearTimeout(timeout);if(checking===attempt)checking=null;onChange();render();}
  }
  function disconnect(){
    checking?.abort();checking=null;conn=null;clearDraft();$('model-prompt').value='';
    note('Adapter disconnected. Unpublished draft discarded.');onChange();render();
  }
  async function generate(){
    const scope=currentScope(), prompt=$('model-prompt').value;
    if(!conn||!scope||pending||!$('model-consent').checked||!prompt.trim()||prompt.length>2000)return;
    clearDraft();
    const attempt={scope,controller:new AbortController(),model:conn.model};pending=attempt;
    $('model-consent').checked=false;note('Requesting a local draft; nothing is published yet.');render();
    const timer=setTimeout(()=>attempt.controller.abort(),65000);
    try{
      const response=await fetchImpl('/api/draft',{method:'POST',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-Nexus-Token':conn.token},body:JSON.stringify({prompt}),signal:attempt.controller.signal});
      if(!response.ok)throw new Error('Draft failed');
      const result=await response.json();
      if(pending!==attempt||currentScope()!==scope||attempt.controller.signal.aborted)return;
      if(result.model!==attempt.model||typeof result.text!=='string'||!result.text.trim()||result.text.length>1200)throw new Error('Invalid draft');
      draft={scope,text:result.text.trim()};$('model-draft').value=draft.text;
      note('Draft ready. Review it; only Publish puts it in the seat.');
    }catch{if(pending===attempt)note('Draft failed or was canceled. No contribution published.',true);}
    finally{clearTimeout(timer);if(pending===attempt)pending=null;render();}
  }
  function publish(){
    if(!conn||!draft||pending||draft.scope!==currentScope())return;
    const text=draft.text;clearDraft();
    dispatch('agent',{type:'message.submit',text});
  }
  $('model-connect').addEventListener('click',connect);
  $('model-disconnect').addEventListener('click',disconnect);
  $('model-prompt').addEventListener('input',()=>{clearDraft();render();});
  $('model-consent').addEventListener('input',render);
  $('model-generate').addEventListener('click',generate);
  $('model-cancel').addEventListener('click',()=>{clearDraft();note('Draft discarded; no contribution published.');render();});
  $('model-publish').addEventListener('click',publish);
  return Object.freeze({render,disconnect,isReady:()=>!!conn,model:()=>conn?.model??null});
}
