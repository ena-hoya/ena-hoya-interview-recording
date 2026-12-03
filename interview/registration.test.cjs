const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');const{test}=require('node:test');
const c={Date,LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}};vm.createContext(c);vm.runInContext(fs.readFileSync(__dirname+'/registration.gs','utf8'),c);
const source={requestId:'12345678-1234-4234-8234-123456789abc',recordingId:'87654321-4321-4321-8321-cba987654321',studentNo:12345678,actorEmail:'test@ena.co.jp',dateJst:'2026-12-03',testOnly:false};
const students=[{studentNo:12345678,grade:'中１',recordingId:source.recordingId}],staff=[{name:'先生A',email:'test@ena.co.jp'},{name:'先生B',email:'test@ena.co.jp'}];
function plan(p={},text='毎日20分復習する。',summary='毎日20分復習し、次回に確認する。',name='先生A',ss=students){return c.録音面談行を準備_({...source,...p},text,summary,name,ss,staff);}
test('既存9列に生徒・担当・文字起こし・要約を対応させる',()=>{const r=plan();assert.equal(r.length,9);assert.equal(r[1],12345678);assert.equal(r[2],'中１');assert.equal(r[4],'先生A');assert.equal(r[7],'');assert.equal(r[3],46359);assert.match(r[8],/^=IF/);});
test('同じメールでも指定した担当を使い、未指定は拒否する',()=>{assert.equal(plan({},undefined,undefined,'先生B')[4],'先生B');assert.throws(()=>plan({},undefined,undefined,''));});
test('テスト・用途不明の音声を登録しない',()=>{for(const testOnly of [true,undefined])assert.throws(()=>plan({testOnly}));});
test('文字起こしや要約が未完了なら登録しない',()=>{assert.throws(()=>plan({},''));assert.throws(()=>plan({},'text',''));});
test('生徒番号・録音ID・重複生徒の不一致を拒否する',()=>{assert.throws(()=>plan({studentNo:999}));assert.throws(()=>plan({recordingId:source.requestId}));assert.throws(()=>plan({},undefined,undefined,undefined,[...students,...students]));});
test('日付誤り・長すぎる文字起こし・未知の担当を拒否する',()=>{assert.throws(()=>plan({dateJst:'2026-02-30'}));assert.throws(()=>plan({},'a'.repeat(45001)));assert.throws(()=>plan({},undefined,undefined,'未知'));});
test('文字起こしや要約を数式として実行しない',()=>{const r=plan({},'=IMPORTXML("x")','+test');assert.equal(r[5][0],"'");assert.equal(r[6][0],"'");});
test('同じ録音を二重登録せず、内容が変われば上書きを拒否する',()=>{let writes=0;const data=[['面談番号','生徒番号','学年','面談日','担当','内容','AI要約','Gmail ID','AI要約用テキスト']];const sheet={getLastRow:()=>data.length,getRange:(r,col,n,w)=>({getValues:()=>data.slice(r-1,r-1+n).map(row=>row.slice(col-1,col-1+w))}),appendRow:r=>{writes++;data.push([...r]);}};const ss={getSheetByName:()=>sheet};const call=(summary='要約')=>c.録音面談を追記_(ss,source,'文字起こし',summary,'先生A',students,staff);assert.equal(call().created,true);assert.equal(call().created,false);assert.equal(writes,1);assert.throws(()=>call('変更'));assert.equal(writes,1);});
