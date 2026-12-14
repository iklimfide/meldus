(function () {
  'use strict';

  var denied = document.getElementById('arif-denied');
  var app = document.getElementById('arif-app');
  var usersTbody = document.getElementById('arif-users-tbody');
  var logsTbody = document.getElementById('arif-logs-tbody');
  var userLabel = document.getElementById('arif-user-label');
  var btnLogout = document.getElementById('arif-logout');
  var editModal = document.getElementById('arif-edit-modal');
  var editOld = document.getElementById('arif-edit-old');
  var editUser = document.getElementById('arif-edit-user');
  var editAdSoyad = document.getElementById('arif-edit-ad-soyad');
  var editPass = document.getElementById('arif-edit-pass');
  var editErr = document.getElementById('arif-edit-error');
  var editCancel = document.getElementById('arif-edit-cancel');
  var editSave = document.getElementById('arif-edit-save');

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function up(s) {
    return String(s == null ? '' : s).toLocaleUpperCase('tr-TR');
  }

  function parseOzetSatir(part) {
    var m = {};
    String(part || '').split(';').forEach(function (bit) {
      var i = bit.indexOf('=');
      if (i < 1) return;
      m[bit.slice(0, i).trim()] = bit.slice(i + 1).trim();
    });
    return m;
  }

  function satirKimligi(onceMap, sonraMap, prefix) {
    var m = (sonraMap && Object.keys(sonraMap).length) ? sonraMap : (onceMap || {});
    var bits = [];
    if (m['Çeşit'] && m['Çeşit'] !== '—') bits.push(m['Çeşit']);
    if (m['Ekim tarihi'] && m['Ekim tarihi'] !== '—') bits.push('ekim ' + m['Ekim tarihi']);
    if (m['Ekim no'] && m['Ekim no'] !== '—') bits.push('ekim no ' + m['Ekim no']);
    if (m['Adres'] && m['Adres'] !== '—') bits.push('adres ' + m['Adres']);
    if (bits.length) return bits.join(' · ');
    var p = String(prefix || '').replace(/^id\s+[0-9a-f-]{8,}[·\s]*/i, '').trim();
    return p || '—';
  }

  function okHtml(eski, yeni) {
    return '<span class="log-eski">' + esc(up(eski)) + '</span> → <span class="log-yeni">' + esc(up(yeni)) + '</span>';
  }

  function okParcaHtml(p) {
    var m = String(p || '').match(/^(.*?)\s→\s(.*)$/);
    if (!m) return esc(up(p));
    return okHtml(m[1], m[2]);
  }

  function alanBos(k, v) {
    var sayi = k === 'Ekilen' || k === 'Çıkan' || k === 'Extra';
    if (v == null || v === '' || v === '—') return sayi ? '0' : '—';
    return v;
  }

  function alanFarklari(onceMap, sonraMap) {
    var keys = ['Çeşit', 'Ekim tarihi', 'Ekim no', 'Teslim tarihi', 'Ekilen', 'Çıkan', 'Extra', 'Adres'];
    var lines = [];
    keys.forEach(function (k) {
      var a = alanBos(k, onceMap && onceMap[k]);
      var b = alanBos(k, sonraMap && sonraMap[k]);
      if (a !== b || k === 'Extra') lines.push(esc(up(k)) + ': ' + okHtml(a, b));
    });
    return lines.length ? lines.join('\n') : okHtml('0', '0');
  }

  var ISLEM_MODAL = {
    'Yeni kayıt': 'Yeni kayıt',
    'Kayıt değiştir': 'Kayıt değiştir',
    'Satış': 'SATIŞ YAP',
    'Satış iptal': 'Kime satıldı',
    'Satış değiştir': 'Satış değiştir',
    'Satış aktar': 'Satışı aktar',
    'Sipariş kapandı': 'Kime satıldı',
    'Teslim': 'Teslim Edilecekler',
    'Teslim geri al': 'Teslim Edilenler',
    'Stok silme': 'Kayıt sil',
    'Toplu silme': 'Kayıt sil',
    'Stok geri al': 'Silinenler',
    'Çöpe at': 'FİRE KAYDI',
    'Çöp değiştir': 'Çöp kaydını düzenle',
    'Çöp geri al': 'Çöp kaydı',
    'Sonrakine aktar': 'Sonrakine aktar',
    'Öncekine aktar': 'Öncekine aktar',
    'Aktarım geri al': 'Hareketler'
  };

  function modalAdi(islem) {
    var key = String(islem || '').trim();
    return ISLEM_MODAL[key] || key || '—';
  }

  function splitLogDetay(detay) {
    var s = String(detay == null ? '' : detay).trim();
    if (!s) return { satir: '—', degisim: '—' };
    var idxOnce = s.search(/önce:\s*/i);
    var idxSonra = s.search(/·\s*sonra:\s*/i);
    if (idxOnce >= 0 && idxSonra > idxOnce) {
      var prefix = s.slice(0, idxOnce).replace(/[·\s]+$/, '').trim();
      var rest = s.slice(idxOnce).replace(/^önce:\s*/i, '');
      var m = rest.match(/^(.*?)\s*·\s*sonra:\s*(.*)$/i);
      if (m) {
        var onceMap = parseOzetSatir(m[1]);
        var sonraMap = parseOzetSatir(m[2]);
        return {
          satir: up(satirKimligi(onceMap, sonraMap, prefix)),
          degisim: alanFarklari(onceMap, sonraMap)
        };
      }
    }
    var parts = s.split(/\s*·\s*/);
    var satir = [];
    var degisim = [];
    parts.forEach(function (p) {
      if (/\s→\s/.test(p)) degisim.push(p);
      else satir.push(p);
    });
    if (degisim.length) {
      return {
        satir: up(satir.filter(Boolean).join(' · ') || '—'),
        degisim: degisim.map(okParcaHtml).join('\n')
      };
    }
    return { satir: up(s), degisim: '—' };
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  if (!window.meldusAuth || !window.meldusAuth.isMaster || !window.meldusAuth.isMaster()) {
    if (denied) denied.hidden = false;
    if (app) app.hidden = true;
    return;
  }

  if (denied) denied.hidden = true;
  if (app) app.hidden = false;
  if (userLabel) userLabel.textContent = window.meldusAuth.getUser() || 'ARİF GÜVENÇ';

  if (btnLogout) {
    btnLogout.addEventListener('click', function () {
      if (window.meldusAuth.setSession) window.meldusAuth.setSession('');
      window.location.href = '/meldus/';
    });
  }

  function showEditError(msg) {
    if (!editErr) return;
    editErr.textContent = msg || '';
    editErr.hidden = !msg;
  }

  function openEditModal(username) {
    var row = window.meldusAuth.findUser ? window.meldusAuth.findUser(username) : null;
    if (!row) return;
    if (editOld) editOld.value = row.username || '';
    if (editUser) editUser.value = row.username || '';
    if (editAdSoyad) editAdSoyad.value = row.ad_soyad || '';
    if (editPass) editPass.value = '';
    showEditError('');
    if (editModal) {
      editModal.classList.add('open');
      editModal.setAttribute('aria-hidden', 'false');
    }
    if (editUser) editUser.focus();
  }

  function closeEditModal() {
    if (editModal) {
      editModal.classList.remove('open');
      editModal.setAttribute('aria-hidden', 'true');
    }
  }

  function saveEdit() {
    var oldName = editOld ? editOld.value : '';
    var newName = editUser ? editUser.value : '';
    var newAd = editAdSoyad ? editAdSoyad.value : '';
    var newPass = editPass ? editPass.value : '';
    var fields = { username: newName, ad_soyad: newAd };
    if (String(newPass || '').trim() !== '') fields.password = newPass;
    Promise.resolve(window.meldusAuth.updateUser(oldName, fields)).then(function (result) {
      if (!result || !result.ok) {
        var map = {
          master: 'Master hesabı düzenlenemez.',
          missing: 'Kullanıcı bulunamadı.',
          'user-short': 'Kullanıcı adı en az 2 karakter olmalı.',
          'user-chars': 'Kullanıcı adında sadece harf, rakam, . _ - kullanın.',
          reserved: 'Bu kullanıcı adı kullanılamaz.',
          taken: 'Bu kullanıcı adı zaten kayıtlı.',
          'ad-short': 'Ad soyad giriniz.',
          'pass-short': 'Şifre en az 4 karakter olmalı.'
        };
        showEditError((result && map[result.reason]) || 'Güncellenemedi.');
        return;
      }
      closeEditModal();
      reloadUsers();
    }).catch(function () {
      showEditError('Güncellenemedi.');
    });
  }

  function renderUsers(list) {
    if (!usersTbody) return;
    var rows = [];
    rows.push(
      '<tr>' +
        '<td><strong>ARİF</strong></td>' +
        '<td>ARİF GÜVENÇ</td>' +
        '<td><span class="badge-master">Master</span></td>' +
        '<td>—</td>' +
      '</tr>'
    );
    if (!list) list = window.meldusAuth.loadUsers ? window.meldusAuth.loadUsers() : [];
    if (!list.length) {
      rows.push('<tr><td colspan="4" class="empty">Henüz kayıtlı başka kullanıcı yok.</td></tr>');
    } else {
      list.forEach(function (u) {
        var name = esc(u.username || '');
        var ad = esc(u.ad_soyad || '—');
        rows.push(
          '<tr data-user="' + name + '">' +
            '<td>' + name + '</td>' +
            '<td>' + ad + '</td>' +
            '<td>Kullanıcı</td>' +
            '<td>' +
              '<button type="button" class="btn-muted" data-edit="' + name + '">Düzenle</button>' +
              '<button type="button" class="btn-danger" data-delete="' + name + '">Sil</button>' +
            '</td>' +
          '</tr>'
        );
      });
    }
    usersTbody.innerHTML = rows.join('');
  }

  function reloadUsers() {
    if (usersTbody) usersTbody.innerHTML = '<tr><td colspan="4" class="empty">Yükleniyor…</td></tr>';
    var ready = window.meldusAuth.refreshUsers
      ? window.meldusAuth.refreshUsers()
      : Promise.resolve(window.meldusAuth.loadUsers ? window.meldusAuth.loadUsers() : []);
    ready.then(renderUsers).catch(function () {
      if (usersTbody) {
        usersTbody.innerHTML = '<tr><td colspan="4" class="empty">Kullanıcılar yüklenemedi. Supabase’de <code>users</code> tablosunu oluşturun (meldus/sql/users.sql).</td></tr>';
      }
    });
  }

  if (usersTbody) {
    usersTbody.addEventListener('click', function (e) {
      var edit = e.target.closest('[data-edit]');
      if (edit) {
        openEditModal(edit.getAttribute('data-edit'));
        return;
      }
      var del = e.target.closest('[data-delete]');
      if (del) {
        var uname = del.getAttribute('data-delete');
        if (!uname) return;
        if (!window.confirm('«' + uname + '» kullanıcısı silinsin mi?')) return;
        Promise.resolve(window.meldusAuth.deleteUser(uname)).then(reloadUsers).catch(function () {
          window.alert('Kullanıcı silinemedi.');
        });
      }
    });
  }

  if (editCancel) editCancel.addEventListener('click', closeEditModal);
  if (editSave) editSave.addEventListener('click', saveEdit);
  if (editModal) {
    editModal.addEventListener('click', function (e) {
      if (e.target === editModal) closeEditModal();
    });
  }
  [editUser, editAdSoyad, editPass].forEach(function (el) {
    if (!el) return;
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveEdit(); }
      if (e.key === 'Escape') { e.preventDefault(); closeEditModal(); }
    });
  });

  reloadUsers();

  var logRows = [];

  function logTarihKey(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function logTarihLabel(key) {
    var m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return key || '—';
    return m[3] + '.' + m[2] + '.' + m[1];
  }

  function logFold(s) {
    return String(s == null ? '' : s).toLocaleLowerCase('tr-TR');
  }

  function logPlain(html) {
    return String(html == null ? '' : html).replace(/<[^>]+>/g, ' ');
  }

  function fillLogFilterSelects() {
    function setOptions(id, values, labels) {
      var sel = document.getElementById(id);
      if (!sel) return;
      var prev = sel.value;
      sel.innerHTML = '<option value="">TÜMÜ</option>';
      values.forEach(function (v, i) {
        var opt = document.createElement('option');
        opt.value = v;
        opt.textContent = labels && labels[i] != null ? labels[i] : v;
        sel.appendChild(opt);
      });
      if (prev && Array.prototype.some.call(sel.options, function (o) { return o.value === prev; })) sel.value = prev;
    }
    var tarihMap = {};
    var kullaniciMap = {};
    var modalMap = {};
    logRows.forEach(function (r) {
      if (r.tarihKey) tarihMap[r.tarihKey] = true;
      kullaniciMap[r.kullanici || '—'] = true;
      modalMap[r.modal || '—'] = true;
    });
    var tarihler = Object.keys(tarihMap).sort().reverse();
    var kullanicilar = Object.keys(kullaniciMap).sort(function (a, b) { return a.localeCompare(b, 'tr'); });
    var modallar = Object.keys(modalMap).sort(function (a, b) { return a.localeCompare(b, 'tr'); });
    setOptions('log-filter-tarih', tarihler, tarihler.map(logTarihLabel));
    setOptions('log-filter-kullanici', kullanicilar);
    setOptions('log-filter-modal', modallar);
  }

  function getFilteredLogRows() {
    var fTarih = (document.getElementById('log-filter-tarih') || {}).value || '';
    var fUser = (document.getElementById('log-filter-kullanici') || {}).value || '';
    var fModal = (document.getElementById('log-filter-modal') || {}).value || '';
    var f1 = logFold((document.getElementById('log-filter-detay1') || {}).value || '');
    var f2 = logFold((document.getElementById('log-filter-detay2') || {}).value || '');
    return logRows.filter(function (r) {
      if (fTarih && r.tarihKey !== fTarih) return false;
      if (fUser && (r.kullanici || '—') !== fUser) return false;
      if (fModal && (r.modal || '—') !== fModal) return false;
      if (f1 && logFold(r.satir).indexOf(f1) === -1) return false;
      if (f2 && logFold(logPlain(r.degisim)).indexOf(f2) === -1) return false;
      return true;
    });
  }

  function renderLogsTable() {
    if (!logsTbody) return;
    var rows = getFilteredLogRows();
    if (!logRows.length) {
      logsTbody.innerHTML = '<tr><td colspan="5" class="empty">HENÜZ İŞLEM KAYDI YOK.</td></tr>';
      return;
    }
    if (!rows.length) {
      logsTbody.innerHTML = '<tr><td colspan="5" class="empty">FİLTREYE UYAN KAYIT YOK.</td></tr>';
      return;
    }
    logsTbody.innerHTML = rows.map(function (r) {
      return '<tr>' +
        '<td>' + esc(r.zaman) + '</td>' +
        '<td>' + esc(r.kullanici) + '</td>' +
        '<td>' + esc(r.modal) + '</td>' +
        '<td>' + esc(r.satir) + '</td>' +
        '<td>' + (r.degisim || '—') + '</td>' +
        '</tr>';
    }).join('');
  }

  function loadLogs() {
    if (!logsTbody) return;
    var supabase = null;
    if (typeof window.SUPABASE_URL !== 'undefined' && typeof window.SUPABASE_ANON_KEY !== 'undefined' && window.supabase) {
      supabase = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
    }
    if (!supabase) {
      logsTbody.innerHTML = '<tr><td colspan="5" class="empty">Veritabanı bağlantısı yok.</td></tr>';
      return;
    }
    supabase.from('meldus_islem_log').select('kullanici, islem, detay, created_at').order('created_at', { ascending: false }).limit(300).then(function (res) {
      if (res.error) {
        logsTbody.innerHTML = '<tr><td colspan="5" class="empty">Log yüklenemedi. <code>meldus_islem_log</code> tablosunu oluşturduğunuzdan emin olun.</td></tr>';
        return;
      }
      logRows = (res.data || []).map(function (r) {
        var split = splitLogDetay(r.detay);
        return {
          zaman: formatDateTime(r.created_at),
          tarihKey: logTarihKey(r.created_at),
          kullanici: up(r.kullanici || '—'),
          modal: up(modalAdi(r.islem)),
          satir: up(split.satir),
          degisim: split.degisim || '—'
        };
      });
      fillLogFilterSelects();
      renderLogsTable();
    });
  }

  ['log-filter-tarih', 'log-filter-kullanici', 'log-filter-modal'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('change', renderLogsTable);
  });
  ['log-filter-detay1', 'log-filter-detay2'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('input', renderLogsTable);
  });

  loadLogs();

  function getSupabase() {
    if (typeof window.SUPABASE_URL === 'undefined' || typeof window.SUPABASE_ANON_KEY === 'undefined' || !window.supabase) {
      return null;
    }
    return window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  }

  function toInt(v) {
    var n = parseInt(v, 10);
    return isNaN(n) ? 0 : n;
  }

  function formatNum(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '0';
    var s = String(Math.floor(Number(n)));
    var parts = [];
    while (s.length > 3) {
      parts.unshift(s.slice(-3));
      s = s.slice(0, -3);
    }
    if (s) parts.unshift(s);
    return parts.join('.') || '0';
  }

  function formatEkimDate(iso) {
    if (!iso) return 'Tarihsiz';
    var s = String(iso).trim().slice(0, 10);
    if (s.length !== 10) return 'Tarihsiz';
    return s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4);
  }

  function ekimIso(v) {
    if (v == null || v === '') return '';
    var s = String(v).trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  function fetchAllRows(sb, table, select) {
    var page = 1000;
    var from = 0;
    var acc = [];
    function next() {
      return sb.from(table).select(select).range(from, from + page - 1).then(function (res) {
        if (res.error) throw res.error;
        var rows = res.data || [];
        acc = acc.concat(rows);
        if (rows.length < page) return acc;
        from += page;
        return next();
      });
    }
    return next();
  }

  function fetchInChunks(sb, table, select, col, ids) {
    var acc = [];
    var i = 0;
    var size = 100;
    function next() {
      if (i >= ids.length) return Promise.resolve(acc);
      var chunk = ids.slice(i, i + size);
      i += size;
      return sb.from(table).select(select).in(col, chunk).then(function (res) {
        if (res.error) throw res.error;
        acc = acc.concat(res.data || []);
        return next();
      });
    }
    return next();
  }

  var ekimStokRows = [];
  var ekimRaporLoaded = false;
  var ekimTbody = document.getElementById('ekim-rapor-tbody');
  var ekimTfoot = document.getElementById('ekim-rapor-tfoot');
  function numKey(n) {
    return String(toInt(n));
  }

  var EKIM_FILTERS = [
    { kind: 'cesit', get: function (r) { return r.cesit; }, sort: 'tr' },
    { kind: 'tarih', get: function (r) { return r.tarihIso || ''; }, sort: 'iso', label: formatEkimDate },
    { kind: 'no', get: function (r) { return r.ekimNo; }, sort: 'numstr' },
    { kind: 'ekilen', get: function (r) { return numKey(r.ekilen); }, sort: 'num', label: formatNum },
    { kind: 'cikan', get: function (r) { return numKey(r.cikan); }, sort: 'num', label: formatNum },
    { kind: 'cikanFide', get: function (r) { return numKey(r.cikanFide); }, sort: 'num', label: formatNum },
    { kind: 'satis', get: function (r) { return numKey(r.satis); }, sort: 'num', label: formatNum },
    { kind: 'teslimEdilen', get: function (r) { return numKey(r.teslimEdilen); }, sort: 'num', label: formatNum },
    { kind: 'teslimDurum', get: function (r) { return r.teslimDurum; }, sort: 'tr' },
    { kind: 'sonrakine', get: function (r) { return numKey(r.sonrakine); }, sort: 'num', label: formatNum },
    { kind: 'oncekine', get: function (r) { return numKey(r.oncekine); }, sort: 'num', label: formatNum },
    { kind: 'sonrakinden', get: function (r) { return numKey(r.sonrakinden); }, sort: 'num', label: formatNum },
    { kind: 'oncekinden', get: function (r) { return numKey(r.oncekinden); }, sort: 'num', label: formatNum },
    { kind: 'havuz', get: function (r) { return numKey(r.havuz); }, sort: 'num', label: formatNum },
    { kind: 'havuz2', get: function (r) { return numKey(r.havuz2); }, sort: 'num', label: formatNum },
    { kind: 'fark', get: function (r) { return numKey(r.fark); }, sort: 'num', label: formatNum },
    { kind: 'cop', get: function (r) { return numKey(r.cop); }, sort: 'num', label: formatNum },
    { kind: 'extra', get: function (r) { return numKey(r.extra); }, sort: 'num', label: formatNum }
  ];
  var EKIM_FILTER_KINDS = EKIM_FILTERS.map(function (f) { return f.kind; });
  var ekimSel = {};
  EKIM_FILTER_KINDS.forEach(function (k) { ekimSel[k] = {}; });
  var ekimReportAll = [];
  var ekimSortKey = 'tarih';
  var ekimSortDir = 'asc';
  var EKIM_CUTOFF_DATE = '2026-06-01';
  var EKIM_CUTOFF_STORAGE_KEY = 'meldus-show-ekim-before-cutoff';
  var ekimCutoffEl = document.getElementById('ekim-rapor-show-before-cutoff');

  function readShowEkimBeforeCutoff() {
    try {
      return localStorage.getItem(EKIM_CUTOFF_STORAGE_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function isEkimBeforeCutoff(r) {
    var d = ekimIso(r && r.ekim_tarihi);
    return Boolean(d && d < EKIM_CUTOFF_DATE);
  }

  function visibleEkimStokRows() {
    if (readShowEkimBeforeCutoff()) return ekimStokRows;
    return ekimStokRows.filter(function (r) { return !isEkimBeforeCutoff(r); });
  }

  function setEkimMsg(msg, colSpan) {
    if (ekimTbody) ekimTbody.innerHTML = '<tr><td colspan="' + (colSpan || 18) + '" class="empty">' + esc(msg) + '</td></tr>';
    if (ekimTfoot) ekimTfoot.innerHTML = '';
  }

  function ekimNoKey(v) {
    var s = String(v == null ? '' : v).trim();
    return s || '—';
  }

  function cesitKey(v) {
    var s = String(v == null ? '' : v).trim();
    return s || '—';
  }

  function selectedList(map) {
    return Object.keys(map).filter(function (k) { return map[k]; });
  }

  function ekimFilterBtnLabel(kind, selected, labelFn) {
    if (!selected.length) return 'Tümü';
    if (selected.length === 1) return labelFn(selected[0]);
    return selected.length + ' seçili';
  }

  function fillEkimFilterPanel(kind, values, labelFn) {
    var panel = document.getElementById('ekim-filter-' + kind + '-panel');
    var btn = document.getElementById('ekim-filter-' + kind + '-btn');
    if (!panel || !btn) return;
    var map = ekimSel[kind];
    panel.innerHTML = values.map(function (val) {
      var id = 'ekim-f-' + kind + '-' + encodeURIComponent(val).replace(/[^a-zA-Z0-9]/g, '_');
      var checked = map[val] ? ' checked' : '';
      return '<label><input type="checkbox" data-ekim-filter="' + kind + '" value="' + esc(val) + '"' + checked + '> ' + esc(labelFn(val)) + '</label>';
    }).join('') || '<label style="color:#6b7280;cursor:default;">Kayıt yok</label>';
    btn.textContent = ekimFilterBtnLabel(kind, selectedList(map), labelFn);
  }

  function sortFilterValues(values, sort) {
    var list = values.slice();
    if (sort === 'num') {
      list.sort(function (a, b) { return Number(a) - Number(b); });
    } else if (sort === 'iso') {
      list.sort();
    } else if (sort === 'numstr') {
      list.sort(function (a, b) { return String(a).localeCompare(String(b), 'tr', { numeric: true }); });
    } else {
      list.sort(function (a, b) { return String(a).localeCompare(String(b), 'tr'); });
    }
    return list;
  }

  function rowsForEkimFilterDropdown(kind) {
    return ekimReportAll.filter(function (r) {
      return EKIM_FILTERS.every(function (f) {
        if (f.kind === kind) return true;
        var sel = selectedList(ekimSel[f.kind]);
        if (!sel.length) return true;
        return sel.indexOf(f.get(r)) !== -1;
      });
    });
  }

  function fillEkimFilters() {
    EKIM_FILTERS.forEach(function (f) {
      var seen = {};
      rowsForEkimFilterDropdown(f.kind).forEach(function (r) {
        var v = f.get(r);
        if (v == null || v === '') return;
        seen[v] = true;
      });
      selectedList(ekimSel[f.kind]).forEach(function (k) {
        seen[k] = true;
      });
      var labelFn = f.label || function (v) { return v; };
      fillEkimFilterPanel(f.kind, sortFilterValues(Object.keys(seen), f.sort), labelFn);
    });
  }

  function ekimRowMatchesFilters(row) {
    return EKIM_FILTERS.every(function (f) {
      var sel = selectedList(ekimSel[f.kind]);
      if (!sel.length) return true;
      return sel.indexOf(f.get(row)) !== -1;
    });
  }

  function closeEkimFilterPanels(except) {
    EKIM_FILTER_KINDS.forEach(function (kind) {
      var panel = document.getElementById('ekim-filter-' + kind + '-panel');
      var btn = document.getElementById('ekim-filter-' + kind + '-btn');
      if (panel && panel !== except) {
        panel.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  function emptyTotals() {
    return { ekilen: 0, cikan: 0, satis: 0, teslimEdilen: 0, sonrakine: 0, oncekine: 0, sonrakinden: 0, oncekinden: 0, havuz: 0, havuz2: 0, fark: 0, cop: 0, extra: 0 };
  }

  function teslimEdilenOfSale(x) {
    var del = toInt(x.teslim_edilen_miktar);
    if (del > 0) return del;
    if (x.teslim_edildi_tarihi) return toInt(x.miktar);
    return 0;
  }

  function teslimDurumOf(row) {
    if (toInt(row.satis) <= 0) return 'Satış yok';
    if (toInt(row.teslimEdilen) >= toInt(row.satis)) return 'Teslim bitti';
    return 'Teslim bekliyor';
  }

  function havuzOf(row) {
    return toInt(row.cikan) * 300 + toInt(row.oncekinden) + toInt(row.sonrakinden);
  }

  function havuz2Of(row) {
    return toInt(row.satis) + toInt(row.sonrakine) + toInt(row.oncekine) + toInt(row.cop);
  }

  function farkOf(row) {
    return havuzOf(row) - havuz2Of(row);
  }

  function addTo(t, k, n) {
    t[k] += n;
  }

  function ekimGroupKey(r) {
    return cesitKey(r.cesit) + '\t' + ekimIso(r.ekim_tarihi) + '\t' + ekimNoKey(r.ekim_no);
  }

  function ekimFilterByKind(kind) {
    var i;
    for (i = 0; i < EKIM_FILTERS.length; i++) {
      if (EKIM_FILTERS[i].kind === kind) return EKIM_FILTERS[i];
    }
    return null;
  }

  function compareEkimField(a, b, kind) {
    var f = ekimFilterByKind(kind);
    var av = f ? f.get(a) : '';
    var bv = f ? f.get(b) : '';
    if (f && f.sort === 'num') {
      var na = Number(av);
      var nb = Number(bv);
      if (isNaN(na)) na = 0;
      if (isNaN(nb)) nb = 0;
      return na - nb;
    }
    if (kind === 'tarih') {
      av = av || '9999-99-99';
      bv = bv || '9999-99-99';
    }
    return String(av || '').localeCompare(String(bv || ''), 'tr', { numeric: true });
  }

  function sortEkimRows(list) {
    var dir = ekimSortDir === 'desc' ? -1 : 1;
    return (list || []).slice().sort(function (ra, rb) {
      var cmp = compareEkimField(ra, rb, ekimSortKey);
      if (!cmp) cmp = compareEkimField(ra, rb, 'tarih');
      if (!cmp) cmp = compareEkimField(ra, rb, 'no');
      if (!cmp) cmp = compareEkimField(ra, rb, 'cesit');
      return cmp * dir;
    });
  }

  function updateEkimSortMarks() {
    document.querySelectorAll('.ekim-report-table .ekim-multi').forEach(function (box) {
      var span = box.querySelector('span');
      if (!span) return;
      span.classList.remove('sort-asc', 'sort-desc');
      span.title = 'Sıralamak için tıkla';
      if (box.getAttribute('data-filter') === ekimSortKey) {
        span.classList.add(ekimSortDir === 'desc' ? 'sort-desc' : 'sort-asc');
      }
    });
  }

  function renderEkimRows(list) {
    var rows = sortEkimRows(list);
    updateEkimSortMarks();
    if (!rows.length) {
      setEkimMsg('Süzgece uyan kayıt yok.');
      return;
    }
    var toplam = emptyTotals();
    rows.forEach(function (row) {
      addTo(toplam, 'ekilen', toInt(row.ekilen));
      addTo(toplam, 'cikan', toInt(row.cikan));
      addTo(toplam, 'satis', toInt(row.satis));
      addTo(toplam, 'teslimEdilen', toInt(row.teslimEdilen));
      addTo(toplam, 'sonrakine', toInt(row.sonrakine));
      addTo(toplam, 'oncekine', toInt(row.oncekine));
      addTo(toplam, 'sonrakinden', toInt(row.sonrakinden));
      addTo(toplam, 'oncekinden', toInt(row.oncekinden));
      addTo(toplam, 'havuz', havuzOf(row));
      addTo(toplam, 'havuz2', havuz2Of(row));
      addTo(toplam, 'fark', farkOf(row));
      addTo(toplam, 'cop', toInt(row.cop));
      addTo(toplam, 'extra', toInt(row.extra));
    });
    function cells(row) {
      return '<td class="num">' + formatNum(row.ekilen) + '</td>' +
        '<td class="num">' + formatNum(row.cikan) + '</td>' +
        '<td class="num">' + formatNum(toInt(row.cikan) * 300) + '</td>' +
        '<td class="num">' + formatNum(row.satis) + '</td>' +
        '<td class="num">' + formatNum(row.sonrakine) + '</td>' +
        '<td class="num">' + formatNum(row.oncekine) + '</td>' +
        '<td class="num">' + formatNum(row.sonrakinden) + '</td>' +
        '<td class="num">' + formatNum(row.oncekinden) + '</td>' +
        '<td class="num">' + formatNum(row.cop) + '</td>' +
        '<td class="num">' + formatNum(row.extra) + '</td>' +
        '<td class="num">' + formatNum(row.teslimEdilen) + '</td>' +
        '<td>' + esc(row.teslimDurum || teslimDurumOf(row)) + '</td>' +
        '<td class="num">' + formatNum(row.havuz != null ? row.havuz : havuzOf(row)) + '</td>' +
        '<td class="num">' + formatNum(row.havuz2 != null ? row.havuz2 : havuz2Of(row)) + '</td>' +
        '<td class="num' + (function () {
          var fv = row.fark != null ? toInt(row.fark) : farkOf(row);
          if (fv > 0) return ' fark-pos';
          if (fv < 0) return ' fark-neg';
          return '';
        }()) + '">' + formatNum(row.fark != null ? row.fark : farkOf(row)) + '</td>';
    }
    ekimTbody.innerHTML = rows.map(function (row) {
      return '<tr><td>' + esc(row.cesit) + '</td><td>' + esc(formatEkimDate(row.tarihIso)) + '</td><td>' + esc(row.ekimNo) + '</td>' + cells(row) + '</tr>';
    }).join('');
    ekimTfoot.innerHTML = '<tr><td colspan="3">Toplam</td>' + cells(toplam) + '</tr>';
  }

  function applyEkimDisplay() {
    fillEkimFilters();
    renderEkimRows(ekimReportAll.filter(ekimRowMatchesFilters));
  }

  function finishEkimGroups(byGroup) {
    ekimReportAll = Object.keys(byGroup).map(function (key) {
      var row = byGroup[key];
      row.cikanFide = toInt(row.cikan) * 300;
      row.havuz = havuzOf(row);
      row.havuz2 = havuz2Of(row);
      row.fark = farkOf(row);
      row.teslimDurum = teslimDurumOf(row);
      return row;
    });
    applyEkimDisplay();
  }

  function loadEkimRapor() {
    var rows = visibleEkimStokRows();
    if (!rows.length) {
      ekimReportAll = [];
      applyEkimDisplay();
      return;
    }
    var byGroup = {};
    var toplam = emptyTotals();
    var ids = [];
    var idGroup = {};
    rows.forEach(function (r) {
      var key = ekimGroupKey(r);
      if (!byGroup[key]) {
        byGroup[key] = emptyTotals();
        byGroup[key].cesit = cesitKey(r.cesit);
        byGroup[key].tarihIso = ekimIso(r.ekim_tarihi);
        byGroup[key].ekimNo = ekimNoKey(r.ekim_no);
      }
      var ekilen = toInt(r.ekilen_miktar);
      var cikan = toInt(r.cikan_fide);
      var extra = toInt(r.extra_fide);
      addTo(byGroup[key], 'ekilen', ekilen);
      addTo(byGroup[key], 'cikan', cikan);
      addTo(byGroup[key], 'extra', extra);
      addTo(toplam, 'ekilen', ekilen);
      addTo(toplam, 'cikan', cikan);
      addTo(toplam, 'extra', extra);
      var id = String(r.id || '');
      if (id) {
        ids.push(id);
        idGroup[id] = key;
      }
    });
    var sb = getSupabase();
    if (!sb || !ids.length) {
      finishEkimGroups(byGroup);
      return;
    }
    setEkimMsg('Yükleniyor…');
    Promise.all([
      fetchInChunks(sb, 'satislar', 'fide_id, miktar, teslim_edilen_miktar, teslim_edildi_tarihi', 'fide_id', ids),
      fetchInChunks(sb, 'cop_kayitlari', 'fide_id, miktar', 'fide_id', ids),
      fetchInChunks(sb, 'extra_aktar_hareketleri', 'kaynak_fide_id, miktar, tip', 'kaynak_fide_id', ids),
      fetchInChunks(sb, 'extra_aktar_hareketleri', 'hedef_fide_id, miktar, tip', 'hedef_fide_id', ids)
    ]).then(function (parts) {
      (parts[0] || []).forEach(function (x) {
        var c = idGroup[String(x.fide_id || '')];
        if (!c || !byGroup[c]) return;
        var n = toInt(x.miktar);
        addTo(byGroup[c], 'satis', n);
        addTo(toplam, 'satis', n);
        var t = teslimEdilenOfSale(x);
        addTo(byGroup[c], 'teslimEdilen', t);
        addTo(toplam, 'teslimEdilen', t);
      });
      (parts[1] || []).forEach(function (x) {
        var c = idGroup[String(x.fide_id || '')];
        if (!c || !byGroup[c]) return;
        var n = toInt(x.miktar);
        addTo(byGroup[c], 'cop', n);
        addTo(toplam, 'cop', n);
      });
      (parts[2] || []).forEach(function (x) {
        var c = idGroup[String(x.kaynak_fide_id || '')];
        if (!c || !byGroup[c]) return;
        var n = toInt(x.miktar);
        if (x.tip === 'sonrakine') {
          addTo(byGroup[c], 'sonrakine', n);
          addTo(toplam, 'sonrakine', n);
        } else if (x.tip === 'oncekine') {
          addTo(byGroup[c], 'oncekine', n);
          addTo(toplam, 'oncekine', n);
        }
      });
      (parts[3] || []).forEach(function (x) {
        var c = idGroup[String(x.hedef_fide_id || '')];
        if (!c || !byGroup[c]) return;
        var n = toInt(x.miktar);
        if (x.tip === 'oncekine') {
          addTo(byGroup[c], 'sonrakinden', n);
          addTo(toplam, 'sonrakinden', n);
        } else if (x.tip === 'sonrakine') {
          addTo(byGroup[c], 'oncekinden', n);
          addTo(toplam, 'oncekinden', n);
        }
      });
      finishEkimGroups(byGroup);
    }).catch(function () {
      setEkimMsg('Satış / aktarım / çöp kayıtları okunamadı. Stok toplamları gösteriliyor.');
      finishEkimGroups(byGroup);
    });
  }

  function loadEkimStok() {
    var sb = getSupabase();
    if (!sb) {
      setEkimMsg('Veritabanı bağlantısı yok.');
      return;
    }
    setEkimMsg('Yükleniyor…');
    fetchAllRows(sb, 'fide_stok', 'id, cesit, ekim_tarihi, ekim_no, ekilen_miktar, cikan_fide, extra_fide').then(function (rows) {
      ekimStokRows = rows || [];
      loadEkimRapor();
    }).catch(function () {
      setEkimMsg('Stok yüklenemedi.');
    });
  }

  function showArifTab(name) {
    ['ekim', 'log', 'users'].forEach(function (tab) {
      var panel = document.getElementById('arif-tab-' + tab);
      var btn = document.getElementById('arif-tab-btn-' + tab);
      var on = tab === name;
      if (panel) panel.hidden = !on;
      if (btn) {
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      }
    });
    if (name === 'ekim' && !ekimRaporLoaded) {
      ekimRaporLoaded = true;
      loadEkimStok();
    }
  }

  document.querySelectorAll('.arif-tab[data-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      showArifTab(btn.getAttribute('data-tab'));
    });
  });
  EKIM_FILTER_KINDS.forEach(function (kind) {
    var btn = document.getElementById('ekim-filter-' + kind + '-btn');
    var panel = document.getElementById('ekim-filter-' + kind + '-panel');
    if (btn && panel) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = panel.hidden;
        closeEkimFilterPanels(panel);
        panel.hidden = !open;
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      panel.addEventListener('click', function (e) { e.stopPropagation(); });
      panel.addEventListener('change', function (e) {
        var inp = e.target;
        if (!inp || inp.getAttribute('data-ekim-filter') !== kind) return;
        var val = inp.value;
        if (inp.checked) ekimSel[kind][val] = true;
        else delete ekimSel[kind][val];
        applyEkimDisplay();
      });
    }
  });
  var ekimThead = document.querySelector('.ekim-report-table thead');
  if (ekimThead) {
    ekimThead.addEventListener('click', function (e) {
      var span = e.target.closest('.ekim-multi > span');
      if (!span) return;
      e.stopPropagation();
      var box = span.closest('[data-filter]');
      var kind = box ? box.getAttribute('data-filter') : '';
      if (!kind) return;
      if (ekimSortKey === kind) ekimSortDir = ekimSortDir === 'asc' ? 'desc' : 'asc';
      else {
        ekimSortKey = kind;
        ekimSortDir = 'asc';
      }
      applyEkimDisplay();
    });
  }
  document.addEventListener('click', function () { closeEkimFilterPanels(); });
  if (ekimCutoffEl) {
    ekimCutoffEl.checked = readShowEkimBeforeCutoff();
    ekimCutoffEl.addEventListener('change', function () {
      try {
        localStorage.setItem(EKIM_CUTOFF_STORAGE_KEY, ekimCutoffEl.checked ? '1' : '0');
      } catch (e) {}
      fillEkimFilters();
      loadEkimRapor();
    });
  }
  window.addEventListener('storage', function (e) {
    if (!e || e.key !== EKIM_CUTOFF_STORAGE_KEY) return;
    if (ekimCutoffEl) ekimCutoffEl.checked = readShowEkimBeforeCutoff();
    if (ekimRaporLoaded) {
      fillEkimFilters();
      loadEkimRapor();
    }
  });
  showArifTab('log');
})();
