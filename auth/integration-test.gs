/** 所有者がエディタから実行する診断。個人の会話を含まない合成音声だけを作成します。 */
function 診断_本人確認付き保存() {
  let recordingId = '';
  const folders = DriveApp.getFolderById(ROOT_FOLDER_ID).getFolders();
  while(folders.hasNext() && !recordingId) {
    const files = folders.next().getFiles();
    while(files.hasNext() && !recordingId) {
      try { const m=JSON.parse(files.next().getDescription()||'{}'); if(m.recordingId)recordingId=m.recordingId; } catch(error) {}
    }
  }
  if(!recordingId)throw new Error('診断対象の録音用IDがありません。');
  const token=録音許可証を発行_(recordingId);
  const requestId=Utilities.getUuid();
  // PCM WAV、8kHz、16bit、1秒の無音。生徒や保護者の会話は使用しません。
  const b=new Uint8Array(16044); const v=new DataView(b.buffer);
  function word(at,s){for(let i=0;i<s.length;i++)b[at+i]=s.charCodeAt(i);}
  word(0,'RIFF');v.setUint32(4,16036,true);word(8,'WAVE');word(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);word(36,'data');v.setUint32(40,16000,true);
  const data={requestId:requestId,recordingId:recordingId,permit:token,mimeType:'audio/wav',audio:Utilities.base64Encode(Array.from(b,x=>x>127?x-256:x))};
  function result(p){const html=doPost({parameter:{payload:JSON.stringify(p)}}).getContent();return JSON.parse(html.match(/window.top.postMessage\((.*),"https:\/\/ena-hoya.github.io"\);/)[1]);}
  const saved=result(data);
  if(!saved.success || saved.size!==b.length)throw new Error('認証付き保存が完了しませんでした。');
  const file=DriveApp.getFileById(saved.fileId);
  const meta=JSON.parse(file.getDescription()||'{}');meta.testOnly=true;meta.testPurpose='本人確認付き保存の合成音声テスト';file.setDescription(JSON.stringify(meta));
  const again=result(data);
  if(!again.success||again.fileId!==saved.fileId)throw new Error('同一IDの再送確認に失敗しました。');
  for(const permit of ['',token.slice(0,-1)+(token.endsWith('A')?'B':'A')]) {
    const rejected=result(Object.assign({},data,{requestId:Utilities.getUuid(),permit:permit}));
    if(rejected.success||!rejected.authRequired)throw new Error('未認証送信を拒否できませんでした。');
  }
  const legacy=doPost({postData:{contents:JSON.stringify(data)}}).getContent();
  const blocked=JSON.parse(legacy.match(/window.top.postMessage\((.*),"https:\/\/ena-hoya.github.io"\);/)[1]);
  if(blocked.success||!blocked.authRequired)throw new Error('旧経路を拒否できませんでした。');
  Logger.log('認証付き保存テスト成功: 保存サイズ一致・再送の重複なし・未認証/改ざん/旧JSON経路を拒否');
}
