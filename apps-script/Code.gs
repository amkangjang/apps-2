/**
 * 학생상담: 학생이 보낸 상담 신청을 구글 스프레드시트에 저장합니다.
 * '학생상담' 스프레드시트에서 확장 프로그램 > Apps Script를 열어 붙여넣고,
 * 처음 한 번 setup 함수를 실행하세요.
 */
const FILE_NAME = '학생상담';
const SHEET_NAME = '상담신청';
const TIME_ZONE = 'Asia/Seoul';
const HEADERS = ['신청 시각', '학년', '반', '번호', '이름', '희망 날짜', '희망 시간', '상담 내용'];

/** 편집기에서 직접 실행하세요. 이 코드가 들어 있는 스프레드시트를 저장할 곳으로 정합니다. */
function setup() {
  const book = connectBook_();
  console.log('연결된 스프레드시트: ' + book.getName() + ' ' + book.getUrl());
}

/** 배포 주소를 브라우저에서 열면 연결 상태를 볼 수 있습니다. 신청 내용은 보여 주지 않습니다. */
function doGet() {
  return json_({ ok: true, message: '학생상담이 연결되어 있습니다.' });
}

function doPost(e) {
  let entry;
  try {
    entry = validate_(JSON.parse(e.postData.contents));
  } catch (err) {
    return json_({ ok: false, code: 'INVALID' });
  }

  // 여러 학생이 동시에 보내도 기록이 섞이지 않게 차례로 저장합니다.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, code: 'BUSY' });
  try {
    // 응답이 끊겨 같은 신청을 다시 보낸 경우 한 번만 저장합니다.
    const cache = CacheService.getScriptCache();
    if (cache.get(entry.id)) return json_({ ok: true });

    getSheet_().appendRow([
      new Date(), entry.grade, entry.classNo, entry.number, asText_(entry.name),
      entry.date, entry.period + '교시', asText_(entry.content)
    ]);
    SpreadsheetApp.flush();
    cache.put(entry.id, '1', 21600);
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, code: 'SAVE_FAILED' });
  } finally {
    lock.releaseLock();
  }
}

function validate_(d) {
  const int = (v, max) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error('범위 오류');
    return n;
  };
  const text = (v, max) => {
    const s = String(v == null ? '' : v).trim();
    if (!s || s.length > max) throw new Error('글자 수 오류');
    return s;
  };
  return {
    id: text(d.id, 64),
    grade: int(d.grade, 3),
    classNo: int(d.classNo, 7),
    number: int(d.number, 32),
    name: text(d.name, 20),
    date: day_(d.date),
    period: int(d.period, 9),
    content: text(d.content, 1000)
  };
}

/** 'yyyy-MM-dd' 글자를 날짜로 바꿉니다. 없는 날짜, 지난 날짜, 주말은 받지 않습니다. */
function day_(v) {
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('날짜 오류');
  const date = Utilities.parseDate(s, TIME_ZONE, 'yyyy-MM-dd');
  if (Utilities.formatDate(date, TIME_ZONE, 'yyyy-MM-dd') !== s) throw new Error('날짜 오류');
  if (s < Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd')) throw new Error('지난 날짜');
  if (Number(Utilities.formatDate(date, TIME_ZONE, 'u')) > 5) throw new Error('주말');
  return date;
}

/** 학생이 쓴 글이 수식이나 날짜로 바뀌지 않고 글자 그대로 저장되게 합니다. */
function asText_(s) {
  return "'" + s;
}

function getSheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  const book = id ? SpreadsheetApp.openById(id) : connectBook_();
  return book.getSheetByName(SHEET_NAME) || prepareSheet_(book.insertSheet(SHEET_NAME));
}

/** 스프레드시트 안에서 연 코드가 아니면 '학생상담' 파일을 새로 만들어 연결합니다. */
function connectBook_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SPREADSHEET_ID');
  let book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book && id) {
    try { book = SpreadsheetApp.openById(id); } catch (e) { book = null; }
  }
  if (!book) {
    book = SpreadsheetApp.create(FILE_NAME);
    book.getSheets()[0].setName(SHEET_NAME);
  }
  book.setSpreadsheetLocale('ko_KR');
  book.setSpreadsheetTimeZone(TIME_ZONE);
  const sheet = book.getSheetByName(SHEET_NAME) || book.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() <= 1) prepareSheet_(sheet); // 신청이 쌓인 시트는 건드리지 않습니다.
  props.setProperty('SPREADSHEET_ID', book.getId());
  return book;
}

function prepareSheet_(sheet) {
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    .setFontWeight('bold').setBackground('#FFDDA8');
  sheet.setFrozenRows(1);
  sheet.getRange('A2:A').setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.getRange('F2:F').setNumberFormat('yyyy-mm-dd (ddd)');
  sheet.getRange('H2:H').setWrap(true);
  sheet.setColumnWidth(1, 140);
  sheet.setColumnWidth(6, 130);
  sheet.setColumnWidth(8, 480);
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
