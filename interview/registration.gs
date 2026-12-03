/** 準備版: 公開doGet/doPost・トリガーには未接続。文字起こし方法確定後に接続する。 */
function 録音面談行を準備_(source, transcript, summary, staffName, students, staff) {
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(!source||!uuid.test(source.requestId)||!uuid.test(source.recordingId))throw Error('録音の識別情報を確認できません。');
  if(source.testOnly!==false)throw Error('テストまたは用途未確認の録音は面談へ登録しません。');
  if(typeof transcript!=='string'||!transcript.trim()||transcript.length>45000)throw Error('文字起こしが未完了または長すぎます。');
  if(typeof summary!=='string'||!summary.trim()||summary.length>10000)throw Error('要約が未完了または長すぎます。');
  const matches=students.filter(s=>String(s.studentNo).trim()===String(source.studentNo).trim());
  if(matches.length!==1)throw Error('生徒台帳との一意な照合が必要です。');
  const student=matches[0];
  if(student.recordingId!==source.recordingId)throw Error('生徒と録音用IDが一致しません。');
  if(!student.grade)throw Error('学年を確認できません。');
  if(typeof staffName!=='string'||!staffName.trim())throw Error('担当教師の指定が必要です。');
  const allowed=staff.filter(s=>s.name===staffName&&s.email===source.actorEmail);
  if(allowed.length!==1)throw Error('設定に一致する担当教師を指定してください。');
  // 書式設定やスプレッドシートのタイムゾーンに依存せず、日本の日付を記録。
  if(typeof source.dateJst!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(source.dateJst))throw Error('面談日が不正です。');
  const date=new Date(source.dateJst+'T00:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==source.dateJst)throw Error('面談日が不正です。');
  const plain=s=>/^[=+@-]/.test(s)?"'"+s:s;
  const id='録音_'+source.requestId;
  // Gmail IDは録音識別子に流用しない。重複防止は面談番号で行う。
  const helper='=IF(INDEX(F:F,ROW())="","","【生徒番号】"&INDEX(B:B,ROW())&CHAR(10)&"【担当】"&INDEX(E:E,ROW())&CHAR(10)&"【連絡内容】"&CHAR(10)&INDEX(F:F,ROW()))';
  return [id,student.studentNo,student.grade,date.getTime()/86400000+25569,plain(staffName),plain(transcript.trim()),plain(summary.trim()),'',helper];
}

/** ssとsourceはサーバーで検証した値だけを渡す。外部送信の値を直接渡さないこと。 */
function 録音面談を追記_(ss, source, transcript, summary, staffName, students, staff) {
  const row=録音面談行を準備_(source,transcript,summary,staffName,students,staff);
  const sheet=ss.getSheetByName('面談記録');
  if(!sheet)throw Error('面談記録シートがありません。');
  const expected=['面談番号','生徒番号','学年','面談日','担当','内容','AI要約','Gmail ID','AI要約用テキスト'];
  if(JSON.stringify(sheet.getRange(1,1,1,9).getValues()[0])!==JSON.stringify(expected))throw Error('面談記録の9列構成が一致しません。');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    const ids=sheet.getRange(1,1,Math.max(1,sheet.getLastRow()),1).getValues();
    const hits=ids.map((r,i)=>r[0]===row[0]?i+1:0).filter(Boolean);
    if(hits.length>1)throw Error('同じ録音の面談番号が複数あります。');
    if(hits.length===1){
      const saved=sheet.getRange(hits[0],1,1,9).getValues()[0];
      if(saved.slice(0,8).some((v,i)=>i===3&&v instanceof Date?Utilities.formatDate(v,ss.getSpreadsheetTimeZone(),'yyyy-MM-dd')!==source.dateJst:String(v)!==String(row[i])))throw Error('登録済みの内容と異なります。上書きはしません。');
      return {created:false,interviewId:row[0]};
    }
    sheet.appendRow(row);
    return {created:true,interviewId:row[0]};
  } finally {lock.releaseLock();}
}
