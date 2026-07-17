// ════════════════════════════════════════════════════════════════════
//  SWI Foods — QA Receiving  |  Google Apps Script Backend
//  FM-QA-31 | SD-QA-08 | v3.0 (4 Photos + RM Temp + Sampling Plan)
// ════════════════════════════════════════════════════════════════════

const SHEET_HEADER  = 'Receiving_Header';
const SHEET_DETAIL  = 'Receiving_Detail';
const SHEET_NC      = 'NC_Log';
const SHEET_SIG     = 'Signatures';
const FOLDER_NAME   = 'QA_Receiving_Photos';

// ── Serve Web App ──────────────────────────────────────────────────
function doGet(e) {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('QA Receiving — SWI Foods')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport',
      'width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no');
}

// ── Spreadsheet Setup ──────────────────────────────────────────────
function getSpreadsheet() {
  const props = PropertiesService.getScriptProperties();
  let ssId = props.getProperty('SPREADSHEET_ID');
  let ss;
  if (ssId) {
    try { ss = SpreadsheetApp.openById(ssId); } catch(e) { ssId = null; }
  }
  if (!ssId) {
    ss = SpreadsheetApp.create('QA Receiving — SWI Foods | FM-QA-31');
    props.setProperty('SPREADSHEET_ID', ss.getId());
    const def = ss.getSheetByName('Sheet1');
    if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
  }
  _ensureSheet(ss, SHEET_HEADER, [
    'doc_no','date','time','supplier_id','supplier_name',
    'car_registration','car_temp','qa_inspector','note',
    'overall_result','signer_name','signed_at','created_at'
  ]);
  _ensureSheet(ss, SHEET_DETAIL, [
    'detail_id','doc_no','date','supplier_name',
    'material_code','material_name','material_type',
    'lot_no','qty','unit','mfg_date','exp_date',
    'temp1','temp2','temp3','avg_temp','temp_status',
    'sampling_qty','sampling_desc',
    'visual_check','leak_check','document_check',
    'result','note',
    'photo1_url','photo2_url','photo3_url','photo4_url',
    'created_at'
  ]);
  _ensureSheet(ss, SHEET_NC, [
    'nc_id','doc_no','supplier_id','supplier_name',
    'fail_type','corrective_action','qa_supervisor',
    'status','closed_date','note','created_at'
  ]);
  _ensureSheet(ss, SHEET_SIG, [
    'doc_no','signer_name','signed_at','sig_base64','created_at'
  ]);
  return ss;
}

function _ensureSheet(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setBackground('#0f2744').setFontColor('#ffffff')
      .setFontWeight('bold').setHorizontalAlignment('center');
    sh.setFrozenRows(1);
  }
  return sh;
}

// ── Google Drive Photo Folder ──────────────────────────────────────
function _getPhotoFolder() {
  const props = PropertiesService.getScriptProperties();
  let fid = props.getProperty('FOLDER_ID');
  if (fid) { try { return DriveApp.getFolderById(fid); } catch(e) {} }
  const folder = DriveApp.createFolder(FOLDER_NAME);
  folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  props.setProperty('FOLDER_ID', folder.getId());
  return folder;
}

function uploadPhoto(base64Data, fileName) {
  if (!base64Data || base64Data.length < 80) return '';
  try {
    const m = base64Data.match(/^data:([^;]+);base64,(.+)$/);
    if (!m) return '';
    const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], fileName);
    const file = _getPhotoFolder().createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return 'https://drive.google.com/uc?export=view&id=' + file.getId();
  } catch(e) {
    Logger.log('uploadPhoto: ' + e);
    return '';
  }
}

// ── Save Receiving Record ──────────────────────────────────────────
function saveRecord(payload) {
  try {
    const ss  = getSpreadsheet();
    const hSh = ss.getSheetByName(SHEET_HEADER);
    const dSh = ss.getSheetByName(SHEET_DETAIL);
    const sSh = ss.getSheetByName(SHEET_SIG);
    const now = new Date().toISOString();
    const h   = payload.header;

    const hVals = [
      h.doc_no, h.date, h.time,
      h.supplier_id || '', h.supplier_name || '',
      h.car_registration || '', h.car_temp != null ? h.car_temp : '',
      h.qa_inspector || '', h.note || '',
      h.overall_result || '',
      h.signer_name || '', h.signed_at || '', now
    ];
    _upsert(hSh, h.doc_no, hVals);

    // Details — upload up to 4 photos each
    const details = payload.details || [];
    for (var i = 0; i < details.length; i++) {
      var d   = details[i];
      var pid = d.detail_id;
      var p1  = d.photo1 ? uploadPhoto(d.photo1, pid + '_1.jpg') : '';
      var p2  = d.photo2 ? uploadPhoto(d.photo2, pid + '_2.jpg') : '';
      var p3  = d.photo3 ? uploadPhoto(d.photo3, pid + '_3.jpg') : '';
      var p4  = d.photo4 ? uploadPhoto(d.photo4, pid + '_4.jpg') : '';

      var t1  = d.temp1 != null ? parseFloat(d.temp1) : null;
      var t2  = d.temp2 != null ? parseFloat(d.temp2) : null;
      var t3  = d.temp3 != null ? parseFloat(d.temp3) : null;
      var ts  = [t1, t2, t3].filter(function(t){ return t !== null && !isNaN(t); });
      var avg = ts.length ? Math.round(ts.reduce(function(a,b){return a+b;},0)/ts.length*10)/10 : null;

      var dVals = [
        pid, h.doc_no, h.date, h.supplier_name || '',
        d.material_code || '', d.material_name || '', d.material_type || '',
        d.lot_no || '', d.qty != null ? d.qty : '',
        d.unit || '', d.mfg_date || '', d.exp_date || '',
        t1 !== null ? t1 : '', t2 !== null ? t2 : '', t3 !== null ? t3 : '',
        avg !== null ? avg : '', d.temp_status || '',
        d.sampling_qty != null ? d.sampling_qty : '', d.sampling_desc || '',
        d.visual_check || '', d.leak_check || '', d.document_check || '',
        d.result || '', d.note || '',
        p1, p2, p3, p4, now
      ];
      _upsert(dSh, pid, dVals);
    }

    // Signature
    if (payload.signatures && payload.signatures.sig_base64) {
      var sig = payload.signatures;
      _upsert(sSh, h.doc_no, [
        h.doc_no, sig.signer_name || '', sig.signed_at || '',
        sig.sig_base64 ? sig.sig_base64.slice(0, 200000) : '', now
      ]);
    }

    _autoFormat(ss);
    return { ok: true, doc_no: h.doc_no };
  } catch(e) {
    Logger.log('saveRecord error: ' + e);
    return { ok: false, error: e.toString() };
  }
}

function _upsert(sh, key, vals) {
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(key)) {
      sh.getRange(i + 1, 1, 1, vals.length).setValues([vals]);
      return;
    }
  }
  sh.appendRow(vals);
}

function _autoFormat(ss) {
  try {
    [SHEET_HEADER, SHEET_DETAIL, SHEET_NC].forEach(function(name) {
      var sh = ss.getSheetByName(name);
      if (sh && sh.getLastRow() > 1) sh.autoResizeColumns(1, sh.getLastColumn());
    });
  } catch(e) {}
}

// ── Get Records ───────────────────────────────────────────────────
function getRecords(opts) {
  try {
    opts = opts || {};
    var ss   = getSpreadsheet();
    var hSh  = ss.getSheetByName(SHEET_HEADER);
    var dSh  = ss.getSheetByName(SHEET_DETAIL);
    var hD   = hSh.getDataRange().getValues();
    var dD   = dSh.getDataRange().getValues();
    var hHdr = hD[0];
    var dHdr = dD[0];

    var detMap = {};
    for (var i = 1; i < dD.length; i++) {
      if (!dD[i][0]) continue;
      var dn = String(dD[i][dHdr.indexOf('doc_no')]);
      if (!detMap[dn]) detMap[dn] = [];
      var d = {};
      dHdr.forEach(function(h,j){ d[h] = dD[i][j]; });
      detMap[dn].push(d);
    }

    var records = [];
    for (var j = 1; j < hD.length; j++) {
      if (!hD[j][0]) continue;
      var rec = {};
      hHdr.forEach(function(h,k){ rec[h] = hD[j][k]; });
      rec.details = detMap[rec.doc_no] || [];
      if (opts.from && String(rec.date) < opts.from) continue;
      if (opts.to   && String(rec.date) > opts.to)   continue;
      if (opts.supplier && rec.supplier_id !== opts.supplier) continue;
      records.push(rec);
    }

    records.sort(function(a,b){ return String(b.date).localeCompare(String(a.date)); });
    var lim = parseInt(opts.limit) || 200;
    return { ok: true, data: records.slice(0, lim) };
  } catch(e) {
    Logger.log('getRecords: ' + e);
    return { ok: false, data: [], error: e.toString() };
  }
}

// ── NC Log ────────────────────────────────────────────────────────
function saveNC(payload) {
  try {
    var ss  = getSpreadsheet();
    var sh  = ss.getSheetByName(SHEET_NC);
    var now = new Date().toISOString();
    _upsert(sh, payload.nc_id, [
      payload.nc_id, payload.doc_no || '', payload.supplier_id || '',
      payload.supplier_name || '', payload.fail_type || '',
      payload.corrective_action || '', payload.qa_supervisor || '',
      payload.status || 'Open', payload.closed_date || '',
      payload.note || '', now
    ]);
    return { ok: true };
  } catch(e) { return { ok: false, error: e.toString() }; }
}

function getNC(opts) {
  try {
    opts = opts || {};
    var ss   = getSpreadsheet();
    var sh   = ss.getSheetByName(SHEET_NC);
    var data = sh.getDataRange().getValues();
    var hdrs = data[0];
    var out  = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      var rec = {};
      hdrs.forEach(function(h,j){ rec[h] = data[i][j]; });
      if (opts.status && rec.status !== opts.status) continue;
      out.push(rec);
    }
    return { ok: true, data: out };
  } catch(e) { return { ok: false, data: [], error: e.toString() }; }
}

function closeNC(ncId, body) {
  try {
    var ss   = getSpreadsheet();
    var sh   = ss.getSheetByName(SHEET_NC);
    var data = sh.getDataRange().getValues();
    var hdrs = data[0];
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(ncId)) {
        sh.getRange(i+1, hdrs.indexOf('status')+1).setValue(body.status || 'Closed');
        sh.getRange(i+1, hdrs.indexOf('closed_date')+1)
          .setValue(body.closed_date || new Date().toISOString().split('T')[0]);
        if (body.corrective_action)
          sh.getRange(i+1, hdrs.indexOf('corrective_action')+1).setValue(body.corrective_action);
        break;
      }
    }
    return { ok: true };
  } catch(e) { return { ok: false, error: e.toString() }; }
}

// ── Stats ─────────────────────────────────────────────────────────
function getStats() {
  try {
    var recs   = (getRecords({ limit: 500 }).data || []);
    var today  = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    var ncOpen = (getNC({}).data || []).filter(function(n){ return n.status === 'Open'; }).length;
    return {
      ok: true,
      data: {
        total:   recs.length,
        today:   recs.filter(function(r){ return String(r.date) === today; }).length,
        pass:    recs.filter(function(r){ return r.overall_result === 'PASS'; }).length,
        hold:    recs.filter(function(r){ return r.overall_result === 'HOLD'; }).length,
        reject:  recs.filter(function(r){ return r.overall_result === 'REJECT'; }).length,
        nc_open: ncOpen
      }
    };
  } catch(e) { return { ok: false, data: {} }; }
}

// ── Spreadsheet URL ───────────────────────────────────────────────
function getSpreadsheetUrl() {
  try {
    return { ok: true, url: getSpreadsheet().getUrl() };
  } catch(e) { return { ok: false, url: '' }; }
}
