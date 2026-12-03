/** 認証の準備版。既存のdoGet/doPostへはまだ接続していません。 */
const ENA_AUTH_KEY_PROPERTY_ = 'ENA_RECORDER_AUTH_KEY';
const ENA_AUTH_USERS_PROPERTY_ = 'ENA_RECORDER_ALLOWED_EMAILS';
const ENA_AUTH_TTL_MS_ = 2 * 60 * 60 * 1000;

function 診断_録音の本人確認() {
  const active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const effective = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  // メールアドレスそのものや秘密鍵・トークンはログに残しません。
  Logger.log(JSON.stringify({identityAvailable:!!active,schoolAccount:/^[^@]+@ena\.co\.jp$/.test(active),ownerAccount:!!active && active===effective,configured:!!PropertiesService.getScriptProperties().getProperty(ENA_AUTH_KEY_PROPERTY_)}));
}

function 録音認証の初期設定() {
  const active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const owner = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  if (!active || active !== owner || !/^[^@]+@ena\.co\.jp$/.test(active)) throw new Error('校舎アカウントの所有者として本人確認できませんでした。');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    if (!props.getProperty(ENA_AUTH_KEY_PROPERTY_)) props.setProperty(ENA_AUTH_KEY_PROPERTY_,Utilities.getUuid()+Utilities.getUuid()+Utilities.getUuid());
    if (!props.getProperty(ENA_AUTH_USERS_PROPERTY_)) props.setProperty(ENA_AUTH_USERS_PROPERTY_,JSON.stringify([active]));
    Logger.log('認証の秘密設定を準備しました。公開中の録音処理への適用はまだ行っていません。');
  } finally { lock.releaseLock(); }
}

function 録音認証設定_() {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty(ENA_AUTH_KEY_PROPERTY_);
  const users = JSON.parse(props.getProperty(ENA_AUTH_USERS_PROPERTY_) || '[]');
  if (!key || key.length < 64 || !Array.isArray(users) || !users.length || users.some(e=>typeof e!=='string'||!/^[^@]+@ena\.co\.jp$/.test(e))) throw new Error('認証の設定が完了していません。');
  return {key:key,users:users};
}

function 録音認証署名_(value,key) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(value,key)).replace(/=+$/,''); }
function 録音認証文字列一致_(a,b) { if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0; }
function 録音UUID確認_(id) { if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('録音用IDが正しくありません。'); }

function 録音許可証を発行_(recordingId) {
  録音UUID確認_(recordingId);
  const config=録音認証設定_();
  // effectiveUserはウェブアプリの所有者。送信者の本人確認には必ずactiveUserを使います。
  const email=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  if(!email||!config.users.includes(email))throw new Error('利用を許可された校舎アカウントでログインしてください。');
  録音IDを照合_(recordingId);
  const now=Date.now();
  // URLに氏名・生徒番号・メールアドレスを入れないため、利用者は不可逆な識別子にします。
  const payload={v:1,aud:'ena-recorder-upload',rid:recordingId,sub:録音認証署名_('actor:'+email,config.key),jti:Utilities.getUuid(),iat:now,exp:now+ENA_AUTH_TTL_MS_};
  const encoded=Utilities.base64EncodeWebSafe(JSON.stringify(payload),Utilities.Charset.UTF_8).replace(/=+$/,'');
  return encoded+'.'+録音認証署名_(encoded,config.key);
}

function 録音許可証を検証_(token,recordingId) {
  録音UUID確認_(recordingId);
  if(typeof token!=='string'||token.length>2048)throw new Error('録音の本人確認が必要です。');
  const parts=token.split('.');
  if(parts.length!==2||!/^[A-Za-z0-9_-]+$/.test(parts[0])||!/^[A-Za-z0-9_-]+$/.test(parts[1]))throw new Error('録音の本人確認が必要です。');
  const config=録音認証設定_();
  if(!録音認証文字列一致_(録音認証署名_(parts[0],config.key),parts[1]))throw new Error('録音の本人確認に失敗しました。');
  const payload=JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8'));
  const now=Date.now();
  if(payload.v!==1||payload.aud!=='ena-recorder-upload'||payload.rid!==recordingId||!Number.isFinite(payload.iat)||!Number.isFinite(payload.exp)||payload.iat>now+30000||payload.exp<=now||payload.exp-payload.iat>ENA_AUTH_TTL_MS_||payload.exp<=payload.iat)throw new Error('録音の許可が無効または期限切れです。音声を端末に保存してから、本人確認をやり直してください。');
  録音UUID確認_(payload.jti);
  const email=config.users.find(e=>録音認証文字列一致_(録音認証署名_('actor:'+e,config.key),payload.sub));
  if(!email)throw new Error('このアカウントの録音利用は許可されていません。');
  return {recordingId:recordingId,actorEmail:email,permitId:payload.jti,expiresAt:payload.exp};
}
