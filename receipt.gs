/** GitHub Pages向け保存応答。すべての保存に校舎アカウントの許可証が必要です。 */
function doPost(e) {
  // 古いJSON経路から認証を回避できないよう、現行フォーム以外は保存しません。
  if (!e || !e.parameter || !e.parameter.payload) return 録音結果を返す_({success:false,requestId:'',authRequired:true,error:'本人確認付きの録音画面から送信してください。'});
  let requestId = '';
  let lock;
  let authChecked = false;
  const startedAt = Date.now();
  try {
    console.info('保存確認: 受信');
    const raw = e.parameter.payload;
    if (raw.length > 36000000) throw new Error('音声が大きすぎます。端末に保存して管理者へご相談ください。');
    const data = JSON.parse(raw);
    requestId = String(data.requestId || '');
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(requestId)) throw new Error('送信IDが正しくありません。');
    // 音声の変換・Driveへの接続より先に検証します。
    const authorization = 録音許可証を検証_(data.permit,data.recordingId);
    authChecked = true;
    const info = 録音IDを照合_(data.recordingId);
    console.info('保存確認: ID照合完了 ' + (Date.now()-startedAt) + 'ms');
    const type = String(data.mimeType || '').toLowerCase().split(';')[0].trim();
    const extensions = {'audio/webm':'.webm','video/webm':'.webm','audio/mp4':'.m4a','audio/x-m4a':'.m4a','audio/ogg':'.ogg','audio/wav':'.wav','audio/x-wav':'.wav'};
    if (!extensions[type]) throw new Error('この音声形式には対応していません。');
    if (typeof data.audio !== 'string' || !data.audio || data.audio.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data.audio)) throw new Error('音声データが正しくありません。');
    const bytes = Utilities.base64Decode(data.audio);
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw new Error('音声は25MB以内で送信してください。音声は端末に保存できます。');
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(b => (b & 255).toString(16).padStart(2,'0')).join('');
    console.info('保存確認: 音声検証完了 ' + (Date.now()-startedAt) + 'ms');
    const fileName = '面談録音_' + requestId + extensions[type];
    lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) throw new Error('別の保存処理が実行中です。少し待って再送してください。');
    const folders = DriveApp.getFolderById(ROOT_FOLDER_ID).getFolders();
    let existing = null;
    while (folders.hasNext()) {
      const files = folders.next().getFilesByName(fileName);
      while (files.hasNext()) {
        if (existing) throw new Error('同じ送信IDのファイルが複数あります。管理者にご相談ください。');
        existing = files.next();
      }
    }
    if (existing) {
      const meta = JSON.parse(existing.getDescription() || '{}');
      if (meta.actorEmail && meta.actorEmail !== authorization.actorEmail) throw new Error('同じ送信IDの利用者を確認できません。管理者にご相談ください。');
      if (meta.recordingId !== info.recordingId || meta.studentNo !== info.studentNo || meta.requestId !== requestId || meta.digest !== digest) throw new Error('同じ送信IDの保存情報を確認できません。管理者にご相談ください。');
      if (existing.getSize() !== bytes.length) throw new Error('保存サイズを確認できません。管理者にご相談ください。');
      return 録音結果を返す_({success:true,requestId:requestId,fileId:existing.getId(),fileName:existing.getName(),size:existing.getSize()});
    }
    console.info('保存確認: 重複確認完了 ' + (Date.now()-startedAt) + 'ms');
    const result = JSON.parse(録音保存_既存処理_({postData:{contents:JSON.stringify({recordingId:info.recordingId,audio:data.audio,fileName:fileName,mimeType:data.mimeType})}},info).getContent());
    if (!result.success) throw new Error('Driveへ保存できませんでした。音声を端末に保存し、管理者にご相談ください。');
    const file = DriveApp.getFileById(result.fileId);
    file.setDescription(JSON.stringify({recordingId:info.recordingId,studentNo:info.studentNo,requestId:requestId,digest:digest,actorEmail:authorization.actorEmail,permitId:authorization.permitId}));
    if (file.getSize() !== bytes.length) throw new Error('保存サイズを確認できません。管理者にご相談ください。');
    console.info('保存確認: 保存・サイズ照合完了 ' + (Date.now()-startedAt) + 'ms');
    return 録音結果を返す_({success:true,requestId:requestId,fileId:file.getId(),fileName:file.getName(),size:file.getSize()});
  } catch(error) {
    console.error('録音保存確認: ' + error.message);
    return 録音結果を返す_({success:false,requestId:requestId,authRequired:!authChecked,error:error.message});
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}

function 録音結果を返す_(result) {
  // 個人情報は応答に含めず、宛先を固定。生徒IDは認証手段ではありません。
  const json = JSON.stringify(Object.assign({channel:'ena-recording-result',version:1},result)).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  return HtmlService.createHtmlOutput('<!doctype html><html lang="ja"><head><meta charset="utf-8"></head><body><p>録音画面で保存結果をご確認ください。</p><script>window.top.postMessage(' + json + ',"https://ena-hoya.github.io");</script></body></html>').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
