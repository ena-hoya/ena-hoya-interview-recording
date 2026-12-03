const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {test} = require('node:test');
const RID = '12345678-1234-4234-8234-123456789abc';
const REQ = '87654321-4321-4321-8321-cba987654321';
const FID = 'test-file-identifier-12345';
function setup(){
  const files=[];let creates=0;let locked=false;
  const iterator = values=>{let i=0;return{hasNext:()=>i<values.length,next:()=>values[i++]};};
  const folders=[{getFilesByName:name=>iterator(files.filter(f=>f.getName()===name))}];
  const context={console:{error(){},info(){}},ROOT_FOLDER_ID:'test-root',
    録音許可証を検証_:(permit,id)=>{if(permit!=='VALID-PERMIT'||id!==RID)throw Error('本人確認が必要');return{actorEmail:'test@ena.co.jp',permitId:REQ};},
    録音IDを照合_:id=>{if(id!==RID)throw Error('録音用IDが不正');return{recordingId:RID,studentNo:'TEST-STUDENT'};},
    LockService:{getScriptLock:()=>({tryLock:()=>{locked=true;return true;},hasLock:()=>locked,releaseLock:()=>{locked=false;}})},
    Utilities:{base64Decode:s=>[...Buffer.from(s,'base64')],DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,b)=>[...crypto.createHash('sha256').update(Buffer.from(b)).digest()]},
    DriveApp:{getFolderById:()=>({getFolders:()=>iterator(folders)}),getFileById:id=>files.find(f=>f.getId()===id)},
    HtmlService:{XFrameOptionsMode:{ALLOWALL:1},createHtmlOutput:html=>({html,setXFrameOptionsMode(){return this;}})},
    録音保存_既存処理_:e=>{
      if(!e?.postData)return{legacy:true};
      const p=JSON.parse(e.postData.contents);creates++;
      let description=JSON.stringify({recordingId:RID,studentNo:'TEST-STUDENT'});
      files.push({getId:()=>FID,getName:()=>p.fileName,getSize:()=>Buffer.from(p.audio,'base64').length,getDescription:()=>description,setDescription:s=>{description=s;}});
      return{getContent:()=>JSON.stringify({success:true,fileId:FID})};
    }
  };
  vm.createContext(context);vm.runInContext(fs.readFileSync(__dirname+'/receipt.gs','utf8'),context);
  const post=patch=>context.doPost({parameter:{payload:JSON.stringify({requestId:REQ,recordingId:RID,permit:'VALID-PERMIT',mimeType:'audio/wav',audio:Buffer.from('RIFF-test').toString('base64'),...patch})}});
  const result=output=>JSON.parse(output.html.match(/window.top.postMessage\((.*),"https:\/\/ena-hoya.github.io"\);/)[1]);
  return{context,post,result,creates:()=>creates,files,locked:()=>locked};
}
test('保存完了時にファイルID・サイズ・紐付けを応答する',()=>{const s=setup();const r=s.result(s.post());assert.equal(r.success,true);assert.equal(r.fileId,FID);assert.equal(r.size,9);assert.equal(s.creates(),1);assert.equal(JSON.parse(s.files[0].getDescription()).requestId,REQ);assert.equal(s.locked(),false);});
test('同じ送信IDの再送は二重保存しない',()=>{const s=setup();s.post();assert.equal(s.result(s.post()).success,true);assert.equal(s.creates(),1);});
test('同じ送信IDで内容が違う場合は拒否する',()=>{const s=setup();s.post();assert.equal(s.result(s.post({audio:Buffer.from('different').toString('base64')})).success,false);assert.equal(s.creates(),1);});
test('無効な生徒ID・送信ID・MIME・Base64ではファイルを作らない',()=>{for(const patch of [{recordingId:'invalid'},{requestId:'invalid'},{mimeType:'text/html'},{audio:'invalid!'}]){const s=setup();assert.equal(s.result(s.post(patch)).success,false);assert.equal(s.creates(),0);}});
test('古いJSON送信やフォーム以外から認証を回避できない',()=>{for(const e of [{},{postData:{contents:JSON.stringify({audio:'VEVTVA==',recordingId:RID})}}]){const s=setup();const r=s.result(s.context.doPost(e));assert.equal(r.success,false);assert.equal(r.authRequired,true);assert.equal(s.creates(),0);}});
test('許可証がない・改ざんされた送信は保存しない',()=>{for(const permit of [undefined,'','FORGED-PERMIT']){const s=setup();const r=s.result(s.post({permit}));assert.equal(r.success,false);assert.equal(r.authRequired,true);assert.equal(s.creates(),0);}});
test('応答のスクリプト注入を防ぎ宛先を固定する',()=>{const s=setup();const r=s.context.録音結果を返す_({success:false,error:'</script><script>alert(1)</script>'});assert.equal((r.html.match(/<script>/g)||[]).length,1);assert.match(r.html,/https:\/\/ena-hoya.github.io/);assert.equal(s.result(r).error,'</script><script>alert(1)</script>');});

function ui(){
  class Element{constructor(){this.listeners={};this.disabled=false;this.hidden=false;this.checked=false;this.textContent='';}addEventListener(n,fn){this.listeners[n]=fn;}appendChild(e){return e;}remove(){this.removed=true;}submit(){this.submitted=true;}}
  const els={};const listeners={};let confirmCount=0;
  const c={console,URLSearchParams,Uint8Array,Blob,crypto:crypto.webcrypto,location:{hash:'#rid='+RID},navigator:{},URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},FileReader:class{readAsDataURL(){this.result='data:audio/wav;base64,VEVTVA==';this.onload();}},document:{getElementById:id=>els[id]??=(new Element()),createElement:()=>new Element(),body:{append(){}}}};
  c.window={addEventListener:(n,fn)=>listeners[n]=fn,confirm:()=>{confirmCount++;return true;}};
  vm.createContext(c);vm.runInContext(fs.readFileSync(__dirname+'/index.html','utf8').match(/<script>([\s\S]*)<\/script>/)[1],c);
  const run=code=>vm.runInContext(code,c);
  run('permit="test.payload";permitExpiresAt=Date.now()+3600000;pending={requestId:"'+REQ+'",blob:new Blob(["TEST"]),recordingId:recordingId,mimeType:"audio/wav"};');
  return{els,listeners,run,c};
}
test('偽の送信元・異なるID・異なるサイズの成功通知を受理しない',async()=>{const s=ui();await s.run('sendAudio()');const r={channel:'ena-recording-result',version:1,requestId:REQ,success:true,fileId:FID,size:4};for(const e of [{origin:'https://evil.example',data:r},{origin:'https://script.googleusercontent.com',data:{...r,requestId:RID}},{origin:'https://script.googleusercontent.com',data:{...r,size:5}}]){s.listeners.message(e);assert.equal(s.run('confirmed'),false);}s.listeners.message({origin:'https://example-script.googleusercontent.com',data:r});assert.equal(s.run('confirmed'),true);assert.equal(s.els.savedLink.hidden,false);});
test('保存未確認でも音声を保持し、再送時に同じIDを使う',async()=>{const s=ui();await s.run('sendAudio()');s.run('finishTransfer({success:false})');assert.equal(s.run('pending.requestId'),REQ);assert.equal(s.run('pending.blob.size'),4);assert.equal(s.els.retryButton.hidden,false);await s.run('sendAudio()');assert.equal(s.run('activeTransfer.id'),REQ);});
test('同意チェック前は録音を始められない',()=>{const s=ui();s.run('updateStart()');assert.equal(s.els.startButton.disabled,true);s.els.consent.checked=true;s.run('updateStart()');assert.equal(s.els.startButton.disabled,false);});
test('途中で生徒選択が変わっても保持した音声の生徒IDは変えない',()=>{const s=ui();s.c.location.hash='#rid='+REQ;s.els.consent.checked=true;s.listeners.hashchange();assert.equal(s.run('pending.recordingId'),RID);assert.equal(s.els.startButton.disabled,true);assert.equal(s.run('selectionChanged'),true);});
test('120秒を超えても受信を打ち切らず、225秒相当の遅延後に成功を表示する',async()=>{const s=ui();await s.run('sendAudio()');const frame=s.run('activeTransfer.frame');s.run('noteSlowTransfer()');assert.equal(frame.removed,undefined);assert.equal(s.run('pending.blob.size'),4);assert.equal(s.run('confirmed'),false);s.listeners.message({origin:'https://example-script.googleusercontent.com',data:{channel:'ena-recording-result',version:1,requestId:REQ,success:true,fileId:FID,size:4}});assert.equal(s.run('confirmed'),true);assert.equal(frame.removed,true);assert.equal(s.els.savedLink.hidden,false);});
test('待機時間超過後の再送でも送信IDと音声を維持する',async()=>{const s=ui();await s.run('sendAudio()');const first=s.run('activeTransfer.frame');s.run('noteSlowTransfer()');await s.run('sendAudio()');assert.equal(first.removed,true);assert.equal(s.run('activeTransfer.id'),REQ);assert.equal(s.run('pending.blob.size'),4);});

test('本人確認がなければ同意後も録音開始できない',()=>{const s=ui();s.run('requireAuth()');s.els.consent.checked=true;s.run('updateStart()');assert.equal(s.els.startButton.disabled,true);});
test('本人確認の期限切れでも音声と送信IDを保持する',async()=>{const s=ui();s.run('permitExpiresAt=Date.now()-1');await s.run('sendAudio()');assert.equal(s.run('activeTransfer'),null);assert.equal(s.run('pending.blob.size'),4);assert.equal(s.run('pending.requestId'),REQ);assert.equal(s.els.retryButton.hidden,false);});
test('偽の本人確認・異なるstate・異なる生徒の通知を拒否する',()=>{const s=ui();s.run('requireAuth();authAttempt={state:"'+REQ+'"}');const r={channel:'ena-recording-auth',version:1,state:REQ,recordingId:RID,success:true,permit:'signed.token',expiresAt:Date.now()+3600000};for(const event of [{origin:'https://evil.example',data:r},{origin:'https://script.googleusercontent.com',data:{...r,state:RID}},{origin:'https://script.googleusercontent.com',data:{...r,recordingId:REQ}}]){s.listeners.message(event);assert.equal(s.run('authorized()'),false);}s.listeners.message({origin:'https://test-script.googleusercontent.com',data:r});assert.equal(s.run('authorized()'),true);assert.equal(s.run('pending.requestId'),REQ);});
test('期限切れの本人確認通知を受理しない',()=>{const s=ui();s.run('requireAuth();authAttempt={state:"'+REQ+'"}');s.listeners.message({origin:'https://script.googleusercontent.com',data:{channel:'ena-recording-auth',version:1,state:REQ,recordingId:RID,success:true,permit:'signed.token',expiresAt:Date.now()-1000}});assert.equal(s.run('authorized()'),false);});

test('本人確認の成功受信後に確認タブだけを閉じ、音声を保持する',()=>{const s=ui();let closed=0;let focused=0;s.c.window.focus=()=>focused++;s.c.popupForTest={closed:false,close:()=>closed++};s.run('requireAuth();authAttempt={state:"'+REQ+'",popup:popupForTest}');const r={channel:'ena-recording-auth',version:1,state:REQ,recordingId:RID,success:true,permit:'signed.token',expiresAt:Date.now()+3600000};s.listeners.message({origin:'https://evil.example',data:r});assert.equal(closed,0);s.listeners.message({origin:'https://script.googleusercontent.com',data:r});assert.equal(closed,1);assert.equal(focused,1);assert.equal(s.run('authorized()'),true);assert.equal(s.run('pending.blob.size'),4);});
test('確認タブを閉じられないブラウザでも認証と音声を保持する',()=>{const s=ui();s.c.popupForTest={closed:false,close:()=>{throw Error('blocked');}};s.run('requireAuth();authAttempt={state:"'+REQ+'",popup:popupForTest}');s.listeners.message({origin:'https://script.googleusercontent.com',data:{channel:'ena-recording-auth',version:1,state:REQ,recordingId:RID,success:true,permit:'signed.token',expiresAt:Date.now()+3600000}});assert.equal(s.run('authorized()'),true);assert.equal(s.run('pending.requestId'),REQ);assert.match(s.els.authStatus.textContent,/本人確認ができました/);});
