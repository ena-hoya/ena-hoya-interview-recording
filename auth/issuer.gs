/** 校舎アカウントを確認し、録音画面だけに許可証を返す。 */
function 録音本人確認画面_(e) {
  const p = e && e.parameter || {};
  const result = {channel:'ena-recording-auth',version:1,state:String(p.state||''),recordingId:String(p.rid||''),success:false};
  try {
    録音UUID確認_(result.state);
    const permit = 録音許可証を発行_(result.recordingId);
    const checked = 録音許可証を検証_(permit,result.recordingId);
    result.success = true;
    result.permit = permit;
    result.expiresAt = checked.expiresAt;
  } catch(error) {
    // 内部例外や個人情報をページへ出さない。
    result.error = '利用を許可された校舎アカウントで本人確認できませんでした。Googleのログインアカウントを確認してください。';
  }
  const json = JSON.stringify(result).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  return HtmlService.createHtmlOutput('<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>ena保谷 録音の本人確認</title></head><body style="font-family:sans-serif;padding:24px;line-height:1.8"><h1>録音の本人確認</h1><p id="notice"></p><button id="return" type="button">録音画面に確認結果を返す</button><script>"use strict";const result='+json+';function send(){try{if(!window.top.opener)throw new Error();window.top.opener.postMessage(result,"https://ena-hoya.github.io");document.getElementById("notice").textContent=result.success?"校舎アカウントを確認しました。元の録音画面に戻ってください。":"本人確認できませんでした。利用を許可されたGoogleアカウントか確認してください。";}catch(e){document.getElementById("notice").textContent="元の録音画面から「校舎アカウントで本人確認」を押して開いてください。録音済みの音声がある場合は、その画面を閉じないでください。";}}document.getElementById("return").addEventListener("click",send);send();</script></body></html>').setTitle('ena保谷 録音の本人確認');
}
