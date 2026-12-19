(function () {
  'use strict';

  /** Aynı butona kısa sürede ikinci tıklamayı yoksay (çift tıklama / yanlışlıkla çift vuruş) */
  var BTN_DOUBLE_CLICK_MS = 500;
  var btnLastClickAt = new WeakMap();

  /** DB yazma / kritik onay: yanıt gelene kadar butonu kilitler (yavaş ağda çift gönderimi önler) */
  function submitLock(btn) {
    if (!btn) return function () {};
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    return function unlock() {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
    };
  }

  function supabaseErrorMsg(err, fallback) {
    var msg = (err && err.message) ? String(err.message) : '';
    if (/ekim_no/i.test(msg)) return 'Ekim no için veritabanında ekim_no kolonu gerekir.';
    if (/kargo/i.test(msg)) return 'Kargo kutusu için veritabanında kargo kolonu gerekir.';
    if (/notlar/i.test(msg)) return 'Notlar alanı için veritabanında notlar kolonu gerekir.';
    if (/adres/i.test(msg)) return 'Adres için veritabanında adres kolonu gerekir. meldus/sql/fide_stok_adres.sql çalıştırın.';
    if (/siparisler/i.test(msg) && /schema cache|does not exist|could not find/i.test(msg)) {
      return 'Siparişler tablosu yok. meldus/sql/siparisler.sql dosyasını Supabase SQL Editor’da çalıştırın.';
    }
    return msg || fallback || 'İşlem başarısız.';
  }

  function foldSearchText(s) {
    return String(s == null ? '' : s)
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .replace(/ı/g, 'i')
      .toLocaleLowerCase('tr-TR');
  }

  function currentMeldusUser() {
    if (window.meldusAuth && typeof window.meldusAuth.getUser === 'function') {
      return window.meldusAuth.getUser() || 'bilinmiyor';
    }
    return 'bilinmiyor';
  }

  function logIslem(islem, detay) {
    if (!supabase) return;
    var payload = {
      kullanici: currentMeldusUser(),
      islem: String(islem || '').slice(0, 80),
      detay: String(detay || '').slice(0, 1200)
    };
    supabase.from('meldus_islem_log').insert(payload).then(function () {}).catch(function () {});
  }

  function joinLogDetay(parts) {
    return (parts || []).filter(function (p) {
      return p != null && String(p).trim() !== '';
    }).join(' · ');
  }

  function logSayi(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '0';
    return formatNum(n);
  }

  function logOk(eski, yeni) {
    return logSayi(eski) + ' → ' + logSayi(yeni);
  }

  function logOkMetin(eski, yeni) {
    var a = (eski == null || String(eski).trim() === '' || String(eski).trim() === '—') ? '—' : String(eski).trim();
    var b = (yeni == null || String(yeni).trim() === '' || String(yeni).trim() === '—') ? '—' : String(yeni).trim();
    return a + ' → ' + b;
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDateTime(iso) {
    if (iso == null || iso === '') return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return formatDate(iso);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return formatDate(iso) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function stokAlanListesi(r) {
    r = r || {};
    return [
      ['Çeşit', r.cesit ? String(r.cesit) : '—'],
      ['Ekim tarihi', formatDate(r.ekim_tarihi)],
      ['Ekim no', parseEkimNo(r.ekim_no) || '—'],
      ['Teslim tarihi', formatDate(r.teslim_tarihi)],
      ['Ekilen', (r.ekilen_miktar == null || r.ekilen_miktar === '') ? '0' : formatNum(r.ekilen_miktar)],
      ['Çıkan', (r.cikan_fide == null || r.cikan_fide === '') ? '0' : formatNum(r.cikan_fide)],
      ['Extra', (r.extra_fide == null || r.extra_fide === '') ? '0' : formatNum(r.extra_fide)],
      ['Adres', (r.adres && String(r.adres).trim()) || '—']
    ];
  }

  function stokOzetSatir(r) {
    return stokAlanListesi(r).map(function (p) { return p[0] + '=' + p[1]; }).join('; ');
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

  function parseDegistirDetay(detay) {
    var s = String(detay || '');
    var idxOnce = s.search(/önce:\s*/i);
    var idxSonra = s.search(/·\s*sonra:\s*/i);
    if (idxOnce < 0 || idxSonra < 0) return null;
    var oncePart = s.slice(idxOnce).replace(/^önce:\s*/i, '');
    var sonraMatch = oncePart.match(/^(.*?)\s*·\s*sonra:\s*(.*)$/i);
    if (!sonraMatch) return null;
    return { once: parseOzetSatir(sonraMatch[1]), sonra: parseOzetSatir(sonraMatch[2]) };
  }

  function stokAlanTablosuHtml(title, source) {
    var keys = ['Çeşit', 'Ekim tarihi', 'Ekim no', 'Teslim tarihi', 'Ekilen', 'Çıkan', 'Extra', 'Adres'];
    var pairs;
    if (Array.isArray(source)) {
      pairs = source;
    } else if (source && source['Çeşit'] != null && source.cesit == null) {
      pairs = keys.map(function (k) { return [k, source[k] || '—']; });
    } else {
      pairs = stokAlanListesi(source);
    }
    var rows = pairs.map(function (p) {
      return '<tr><th>' + escHtml(p[0]) + '</th><td>' + escHtml(p[1]) + '</td></tr>';
    }).join('');
    return '<div class="silinen-snap"><h4>' + escHtml(title) + '</h4><table class="silinen-snap-table">' + rows + '</table></div>';
  }

  function stokLogLabel(idOrRow) {
    var r = idOrRow;
    if (r == null || r === '') return '';
    if (typeof r !== 'object') {
      r = stok.find(function (x) { return String(x.id) === String(idOrRow); });
    }
    if (!r) return '';
    var parts = [];
    if (r.cesit) parts.push(String(r.cesit));
    if (r.ekim_tarihi) parts.push('ekim ' + formatDate(r.ekim_tarihi));
    var eno = parseEkimNo(r.ekim_no);
    if (eno) parts.push('ekim no ' + eno);
    return parts.join(' · ');
  }

  document.querySelectorAll('.modal-backdrop > .modal-box').forEach(function (box) {
    if (box.querySelector('.modal-close-x')) return;
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'modal-close-x';
    x.setAttribute('aria-label', 'Kapat');
    x.innerHTML = '&times;';
    x.addEventListener('click', function () {
      var orig = box.querySelector('[data-modal-close]:not(.modal-close-x)');
      if (orig) orig.click();
    });
    box.insertBefore(x, box.firstChild);
  });

  document.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest && ev.target.closest('button');
    if (!btn || btn.disabled) return;
    var inMeldus =
      btn.closest('.panel-card') ||
      btn.closest('.modal-backdrop') ||
      btn.closest('.btn-teslim-wrap');
    if (!inMeldus) return;
    var now = Date.now();
    var prev = btnLastClickAt.get(btn);
    if (prev != null && now - prev < BTN_DOUBLE_CLICK_MS) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      return;
    }
    btnLastClickAt.set(btn, now);
  }, true);

  var supabase = null;
  if (typeof window.SUPABASE_URL !== 'undefined' && typeof window.SUPABASE_ANON_KEY !== 'undefined' && window.supabase) {
    supabase = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  }

  var modalYeni = document.getElementById('modal-yeni-kayit');
  var btnYeniKayit = document.getElementById('btn-yeni-kayit');
  var yeniCesit = document.getElementById('yeni-cesit');
  var yeniEkim = document.getElementById('yeni-ekim_tarihi');
  var yeniGun = document.getElementById('yeni-gun_sayisi');
  var yeniEkimNo = document.getElementById('yeni-ekim_no');
  var yeniMiktar = document.getElementById('yeni-ekilen_miktar');
  var btnKaydet = document.getElementById('btn-yeni-kayit-onay');
  var cesitDatalist = document.getElementById('yeni-cesit-list');
  var stok = [];
  var hiddenRowIds = {};
  var selectedStokIds = {};
  var quickFilterCesit = [];
  var quickFilterEkim = [];
  var quickFilterTeslim = [];
  var DATE_FILTER_EMPTY = '__empty__';
  var FILTER_ALL = '__all__';
  var tableSearchQuery = '';
  var cesitAutocompletePrevLen = 0;
  var stokSortKey = 'ekim_tarihi';
  var stokSortDir = 'asc';
  /** Satır sırası; sadece sütun başlığı tıklanınca yeniden kurulur. */
  var stokDisplayOrder = [];
  var EKIM_CUTOFF_DATE = '2026-06-01';
  var EKIM_CUTOFF_STORAGE_KEY = 'meldus-show-ekim-before-cutoff';
  var showEkimBeforeCutoff = false;

  try {
    showEkimBeforeCutoff = localStorage.getItem(EKIM_CUTOFF_STORAGE_KEY) === '1';
  } catch (e) {}

  function ekimTarihiIso(r) {
    return toSortableIsoDate(r && r.ekim_tarihi);
  }

  function teslimTarihiIso(r) {
    return toSortableIsoDate(r && r.teslim_tarihi);
  }

  function dateFilterMatches(iso, filterVals) {
    if (!filterVals || !filterVals.length) return true;
    if (!iso) return filterVals.indexOf(DATE_FILTER_EMPTY) !== -1;
    return filterVals.indexOf(iso) !== -1;
  }

  function isEkimBeforeCutoff(r) {
    var d = ekimTarihiIso(r);
    return Boolean(d && d < EKIM_CUTOFF_DATE);
  }

  function filterStokByEkimCutoff(list) {
    if (showEkimBeforeCutoff) return list;
    return list.filter(function (r) { return !isEkimBeforeCutoff(r); });
  }

  function isShowingHiddenStokRows() {
    var el = document.getElementById('show-hidden-rows');
    return !!(el && el.checked);
  }

  function isStokRowHiddenInTable(r) {
    if (!r || r.id == null) return false;
    if (hiddenRowIds[r.id] || hiddenRowIds[String(r.id)]) return true;
    var extraFide = extraGoster(r);
    return !isNaN(extraFide) && extraFide === 0;
  }

  function filterStokVisibleInTable(list) {
    if (isShowingHiddenStokRows()) return list;
    return list.filter(function (r) { return !isStokRowHiddenInTable(r); });
  }

  function filterRowsByRelatedEkimCutoff(rows, stokMap) {
    if (showEkimBeforeCutoff) return rows;
    return rows.filter(function (r) {
      var info = stokMap[r.fide_id];
      if (!info) return true;
      return !isEkimBeforeCutoff({ ekim_tarihi: info.ekim_tarihi });
    });
  }

  function relatedRowsHiddenByEkimCutoff(rows, stokMap) {
    if (showEkimBeforeCutoff) return false;
    return rows.some(function (r) {
      var info = stokMap[r.fide_id];
      return info && isEkimBeforeCutoff({ ekim_tarihi: info.ekim_tarihi });
    });
  }

  function sortStokList(list) {
    if (!stokSortKey) return list;
    list.sort(function (a, b) {
      var key = stokSortKey;
      var va = a[key];
      var vb = b[key];
      var cmp = 0;
      if (key === 'cesit') {
        va = (va || '').trim();
        vb = (vb || '').trim();
        cmp = stokSortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      } else if (key === 'ekim_tarihi' || key === 'teslim_tarihi') {
        va = toSortableIsoDate(va) || '9999-99-99';
        vb = toSortableIsoDate(vb) || '9999-99-99';
        cmp = stokSortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      } else if (key === 'adres') {
        va = String(va || '').trim().toUpperCase();
        vb = String(vb || '').trim().toUpperCase();
        if (!va && vb) cmp = 1;
        else if (va && !vb) cmp = -1;
        else cmp = stokSortDir === 'asc' ? va.localeCompare(vb, 'tr') : vb.localeCompare(va, 'tr');
      } else if (key === 'ekim_no') {
        var sa = String(va == null ? '' : va).trim();
        var sb = String(vb == null ? '' : vb).trim();
        if (!sa && sb) cmp = 1;
        else if (sa && !sb) cmp = -1;
        else {
          var na = Number(sa);
          var nb = Number(sb);
          if (sa !== '' && sb !== '' && !isNaN(na) && !isNaN(nb)) {
            cmp = stokSortDir === 'asc' ? na - nb : nb - na;
          } else {
            cmp = stokSortDir === 'asc' ? sa.localeCompare(sb, 'tr') : sb.localeCompare(sa, 'tr');
          }
        }
      } else if (key === 'ekilen_miktar' || key === 'extra_fide') {
        va = Number(va);
        vb = Number(vb);
        if (isNaN(va)) va = 0;
        if (isNaN(vb)) vb = 0;
        cmp = stokSortDir === 'asc' ? va - vb : vb - va;
      }
      if (cmp !== 0) return cmp;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
    return list;
  }

  function captureStokDisplayOrder(list) {
    stokDisplayOrder = (list || []).map(function (r) {
      return r && r.id != null ? String(r.id) : '';
    }).filter(Boolean);
  }

  function applyStokDisplayOrder(list) {
    if (!stokDisplayOrder.length) return list;
    var byId = {};
    list.forEach(function (r) {
      if (r && r.id != null) byId[String(r.id)] = r;
    });
    var ordered = [];
    var used = {};
    stokDisplayOrder.forEach(function (id) {
      var sid = String(id);
      if (byId[sid] && !used[sid]) {
        ordered.push(byId[sid]);
        used[sid] = true;
      }
    });
    list.forEach(function (r) {
      if (!r || r.id == null) return;
      var sid = String(r.id);
      if (!used[sid]) {
        ordered.push(r);
        used[sid] = true;
      }
    });
    return ordered;
  }

  function getStokListForDateOptions() {
    var list = stok.slice();
    if (quickFilterCesit.length) {
      list = list.filter(function (r) {
        return quickFilterCesit.some(function (name) { return cesitAdEsit(r.cesit, name); });
      });
    }
    return filterStokByEkimCutoff(list);
  }

  function getStokListFiltered() {
    var list = getStokListForDateOptions();
    if (quickFilterEkim.length) {
      list = list.filter(function (r) { return dateFilterMatches(ekimTarihiIso(r), quickFilterEkim); });
    }
    if (quickFilterTeslim.length) {
      list = list.filter(function (r) { return dateFilterMatches(teslimTarihiIso(r), quickFilterTeslim); });
    }
    if (tableSearchQuery) {
      var q = foldSearchText(tableSearchQuery);
      list = list.filter(function (r) {
        var cesitStr = foldSearchText(r.cesit);
        var ekimStr = foldSearchText(formatDate(r.ekim_tarihi));
        var teslimStr = foldSearchText(formatDate(r.teslim_tarihi));
        var miktarStr = foldSearchText(formatNum(r.ekilen_miktar));
        var extraStr = foldSearchText(formatNum(extraGoster(r)));
        var ekimNoStr = foldSearchText(r.ekim_no);
        var adresStr = foldSearchText(r.adres);
        var musteriStr = stokMusteriIndex[String(r.id)] || '';
        return cesitStr.indexOf(q) !== -1 || ekimStr.indexOf(q) !== -1 || teslimStr.indexOf(q) !== -1 || miktarStr.indexOf(q) !== -1 || extraStr.indexOf(q) !== -1 || ekimNoStr.indexOf(q) !== -1 || adresStr.indexOf(q) !== -1 || musteriStr.indexOf(q) !== -1;
      });
    }
    return list;
  }

  function getStokListForView() {
    var list = getStokListFiltered();
    if (stokDisplayOrder.length) return applyStokDisplayOrder(list);
    list = sortStokList(list.slice());
    captureStokDisplayOrder(list);
    return list;
  }

  function uniqueIsoDates(list, getIso) {
    var map = {};
    var hasEmpty = false;
    list.forEach(function (r) {
      var iso = getIso(r);
      if (!iso) hasEmpty = true;
      else map[iso] = true;
    });
    var keys = Object.keys(map).sort();
    return { keys: keys, hasEmpty: hasEmpty };
  }

  function dateFilterLabel(vals) {
    if (!vals || !vals.length) return 'Tümü';
    if (vals.length === 1) return vals[0] === DATE_FILTER_EMPTY ? '—' : formatDate(vals[0]);
    return vals.length + ' tarih';
  }

  function updateDateFilterButton(btn, vals) {
    if (!btn) return;
    btn.textContent = dateFilterLabel(vals);
    btn.classList.toggle('filter-active', vals.length > 0);
    var kind = 'Filtre';
    if (btn.id === 'stok-filter-ekim') kind = 'Ekim tarihi filtresi';
    else if (btn.id === 'stok-filter-teslim') kind = 'Teslim tarihi filtresi';
    else if (btn.id === 'stok-filter-cesit') kind = 'Çeşit filtresi';
    btn.setAttribute('aria-label', kind + ', ' + dateFilterLabel(vals));
  }

  function dateMultiAllHtml(isAll) {
    return '<label class="date-multi-option date-multi-all"><input type="checkbox" value="' + FILTER_ALL + '"' + (isAll ? ' checked' : '') + '> Tümü</label>';
  }

  function syncDateMultiChecks(panel, selected) {
    if (!panel) return;
    var isAll = !selected || !selected.length;
    panel.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
      if (cb.value === FILTER_ALL) cb.checked = isAll;
      else cb.checked = selected.indexOf(cb.value) !== -1;
    });
  }

  function applyDateMultiChange(wrap, input) {
    if (!wrap || !input) return [];
    if (input.value === FILTER_ALL) {
      input.checked = true;
      wrap.querySelectorAll('.date-multi-option input').forEach(function (cb) {
        if (cb.value !== FILTER_ALL) cb.checked = false;
      });
      return [];
    }
    var vals = readDateFilterValues(wrap);
    var allCb = wrap.querySelector('.date-multi-all input');
    if (allCb) allCb.checked = vals.length === 0;
    return vals;
  }

  function fillStokDateFilter(host, isoInfo, currentArr) {
    if (!host) return [];
    var panel = host.querySelector('.date-multi-panel');
    var btn = host.querySelector('.date-multi-btn');
    if (!panel || !btn) return [];
    var valid = {};
    isoInfo.keys.forEach(function (k) { valid[k] = true; });
    if (isoInfo.hasEmpty) valid[DATE_FILTER_EMPTY] = true;
    var next = (currentArr || []).filter(function (v) { return valid[v]; });
    var keySig = isoInfo.keys.join('|') + (isoInfo.hasEmpty ? '|__empty__' : '');
    if (host.getAttribute('data-keys') !== keySig) {
      host.setAttribute('data-keys', keySig);
      var html = dateMultiAllHtml(next.length === 0);
      isoInfo.keys.forEach(function (iso) {
        html += '<label class="date-multi-option"><input type="checkbox" value="' + iso + '"' + (next.indexOf(iso) !== -1 ? ' checked' : '') + '> ' + formatDate(iso) + '</label>';
      });
      if (isoInfo.hasEmpty) {
        html += '<label class="date-multi-option"><input type="checkbox" value="' + DATE_FILTER_EMPTY + '"' + (next.indexOf(DATE_FILTER_EMPTY) !== -1 ? ' checked' : '') + '> —</label>';
      }
      if (!isoInfo.keys.length && !isoInfo.hasEmpty) html += '<p class="date-multi-empty">Tarih yok</p>';
      panel.innerHTML = html;
    } else {
      syncDateMultiChecks(panel, next);
    }
    updateDateFilterButton(btn, next);
    return next;
  }

  function updateStokFiltersClearBtn() {
    var clearBtn = document.getElementById('stok-date-filters-clear');
    if (clearBtn) clearBtn.hidden = !(quickFilterCesit.length || quickFilterEkim.length || quickFilterTeslim.length);
  }

  function fillStokDateFilterSelects() {
    var list = filterStokVisibleInTable(getStokListForDateOptions());
    quickFilterEkim = fillStokDateFilter(document.getElementById('stok-filter-ekim-wrap'), uniqueIsoDates(list, ekimTarihiIso), quickFilterEkim);
    quickFilterTeslim = fillStokDateFilter(document.getElementById('stok-filter-teslim-wrap'), uniqueIsoDates(list, teslimTarihiIso), quickFilterTeslim);
    updateStokFiltersClearBtn();
  }

  function closeAllDateMultis(exceptWrap) {
    document.querySelectorAll('.date-multi').forEach(function (wrap) {
      if (exceptWrap && wrap === exceptWrap) return;
      var panel = wrap.querySelector('.date-multi-panel');
      var btn = wrap.querySelector('.date-multi-btn');
      if (panel) panel.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    });
  }

  function toggleDateMulti(wrap) {
    if (!wrap) return;
    var panel = wrap.querySelector('.date-multi-panel');
    var btn = wrap.querySelector('.date-multi-btn');
    var open = panel && panel.hidden;
    closeAllDateMultis(open ? wrap : null);
    if (!panel || !btn) return;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function readDateFilterValues(wrap) {
    var vals = [];
    if (!wrap) return vals;
    wrap.querySelectorAll('.date-multi-option input:checked').forEach(function (cb) {
      if (cb.value && cb.value !== FILTER_ALL) vals.push(cb.value);
    });
    return vals;
  }

  function listMultiFilterLabel(vals, kind) {
    if (!vals || !vals.length) return 'Tümü';
    if (vals.length === 1) return vals[0];
    return vals.length + (kind === 'musteri' ? ' müşteri' : ' tarih');
  }

  function multiFilterIncludes(selected, value) {
    return !selected || !selected.length || selected.indexOf(value) !== -1;
  }

  function fillListMultiFilter(host, values, currentArr, kind) {
    if (!host) return currentArr || [];
    var panel = host.querySelector('.date-multi-panel');
    var btn = host.querySelector('.date-multi-btn');
    if (!panel || !btn) return currentArr || [];
    var valid = {};
    values.forEach(function (v) { valid[String(v)] = true; });
    var next = (currentArr || []).filter(function (v) { return valid[String(v)]; });
    var keySig = values.join('\u0001');
    if (host.getAttribute('data-keys') !== keySig) {
      host.setAttribute('data-keys', keySig);
      var html = dateMultiAllHtml(next.length === 0);
      values.forEach(function (v) {
        var sv = String(v);
        html += '<label class="date-multi-option"><input type="checkbox" value="' + sv.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"' +
          (next.indexOf(sv) !== -1 ? ' checked' : '') + '> ' + sv.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</label>';
      });
      if (!values.length) html += '<p class="date-multi-empty">Yok</p>';
      panel.innerHTML = html;
    } else {
      syncDateMultiChecks(panel, next);
    }
    var label = listMultiFilterLabel(next, kind);
    btn.textContent = label;
    btn.classList.toggle('filter-active', next.length > 0);
    btn.setAttribute('aria-label', (kind === 'musteri' ? 'Müşteri filtresi' : 'Tarih filtresi') + ', ' + label);
    return next;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    var s = String(iso).trim().slice(0, 10);
    if (s.length !== 10) return '—';
    return s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4);
  }

  function displayDateSortKey(display) {
    var s = String(display == null ? '' : display).trim();
    if (!s || s === '—') return '9999-99-99';
    var dmy = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
    if (dmy) {
      var dd = dmy[1].length === 1 ? '0' + dmy[1] : dmy[1];
      var mm = dmy[2].length === 1 ? '0' + dmy[2] : dmy[2];
      return dmy[3] + '-' + mm + '-' + dd;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    return s;
  }

  function toSortableIsoDate(val) {
    if (val == null || val === '') return '';
    var key = displayDateSortKey(val);
    return key === '9999-99-99' ? '' : key;
  }

  function uniqSorted(arr, dateLike) {
    var s = {};
    arr.forEach(function (v) { s[v] = true; });
    var keys = Object.keys(s);
    if (!dateLike) return keys.sort(function (a, b) { return String(a).localeCompare(String(b), 'tr'); });
    return keys.sort(function (a, b) {
      return displayDateSortKey(a).localeCompare(displayDateSortKey(b));
    });
  }

  function parseEkimNo(str) {
    var v = String(str == null ? '' : str).trim();
    return v ? v : null;
  }

  function formatEkimNo(v) {
    var s = parseEkimNo(v);
    return s ? s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '—';
  }

  function parseStokAdres(str) {
    var raw = String(str == null ? '' : str).trim();
    return raw || null;
  }

  function formatStokAdres(v) {
    var s = parseStokAdres(v);
    if (!s) return '—';
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function isKargo(row) {
    return !!(row && (row.kargo === true || row.kargo === 'true' || row.kargo === 't'));
  }

  function kargoBadgeHtml(row) {
    return isKargo(row) ? ' <span class="kargo-badge">Kargo</span>' : '';
  }

  /** Teslim edilenler listesi: en son teslim üstte (tam ISO zaman damgası). */
  function tsTeslimEdildiSort(s) {
    if (!s) return 0;
    var t1 = s.teslim_edildi_tarihi != null ? Date.parse(String(s.teslim_edildi_tarihi).trim()) : NaN;
    if (!isNaN(t1)) return t1;
    var t2 = s.satis_tarihi != null ? Date.parse(String(s.satis_tarihi).trim()) : NaN;
    if (!isNaN(t2)) return t2;
    return 0;
  }

  function formatNum(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '—';
    var s = String(Math.floor(Number(n)));
    var parts = [];
    while (s.length > 3) { parts.unshift(s.slice(-3)); s = s.slice(0, -3); }
    if (s) parts.unshift(s);
    return parts.join('.');
  }

  /** Tabloda ve inputta kullanılan 10.000 biçimini tam sayıya çevirir (Onayla ile uyumlu). */
  function parseFormattedAdet(str) {
    var s = String(str || '').trim();
    if (s === '') return NaN;
    var digits = s.replace(/\D/g, '');
    if (digits === '') return NaN;
    var n = parseInt(digits, 10);
    return isNaN(n) ? NaN : n;
  }

  /** tr-TR büyük harf + İngilizce yazım varyantları (KANARYOLE, PRESİDENTİAL, …) */
  function stokCesitKey(cesit) {
    var raw = (cesit || '').trim();
    if (!raw) return '';
    var tr = raw.toLocaleUpperCase('tr-TR');
    if (tr === 'KANARYOLE') return 'kanaryole';
    if (tr === 'PRESİDENTİAL') return 'presidential';
    if (tr === 'COSPİRİNA') return 'cospirina';
    if (tr === 'VERNALİA' || tr === 'VERNELİA') return 'vernalia';
    var en = raw.toUpperCase().replace(/İ/g, 'I');
    if (en === 'PRESIDENTIAL') return 'presidential';
    if (en === 'COSPIRINA') return 'cospirina';
    if (en === 'VERNALIA' || en === 'VERNELIA') return 'vernalia';
    return '';
  }

  function stokRowCesitClass(cesit) {
    var k = stokCesitKey(cesit);
    return k ? ('stok-row-cesit-' + k) : '';
  }

  var CESIT_EXPORT_ROW_BG = {
    kanaryole: '#ffffff',
    presidential: '#fef9c3',
    cospirina: '#dbeafe',
    vernalia: '#ffedd5'
  };

  var CESIT_STORAGE_KEY = 'meldus-cesit-tanimlari';
  var DEFAULT_CESITLER = ['KANARYOLE', 'PRESİDENTİAL', 'COSPİRİNA', 'VERNALİA'];
  var cesitTanimlari = [];

  function canonicalizeCesitAd(ad) {
    var raw = (ad || '').trim();
    if (!raw) return '';
    var tr = raw.toLocaleUpperCase('tr-TR');
    var en = raw.toUpperCase().replace(/İ/g, 'I');
    if (tr === 'VERNELİA' || tr === 'VERNALIA' || en === 'VERNELIA' || en === 'VERNALIA') return 'VERNALİA';
    return raw;
  }

  function normalizeCesitAd(ad) {
    return canonicalizeCesitAd(ad).toLocaleUpperCase('tr-TR');
  }

  function cesitAdEsit(a, b) {
    return normalizeCesitAd(a) === normalizeCesitAd(b);
  }

  function loadCesitTanimlari() {
    try {
      var raw = localStorage.getItem(CESIT_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          var seenNames = {};
          cesitTanimlari = [];
          parsed.forEach(function (x) {
            var name = normalizeCesitAd(x.name);
            if (!name) return;
            if (seenNames[name]) {
              if (!x.hidden) seenNames[name].hidden = false;
              return;
            }
            var item = { name: name, hidden: Boolean(x.hidden) };
            seenNames[name] = item;
            cesitTanimlari.push(item);
          });
          sortCesitTanimlari();
          saveCesitTanimlari();
          return;
        }
      }
    } catch (e) {}
    cesitTanimlari = DEFAULT_CESITLER.map(function (n) { return { name: n, hidden: false }; });
    sortCesitTanimlari();
    saveCesitTanimlari();
  }

  function saveCesitTanimlari() {
    try {
      localStorage.setItem(CESIT_STORAGE_KEY, JSON.stringify(cesitTanimlari));
    } catch (e) {}
  }

  function sortCesitTanimlari() {
    cesitTanimlari.sort(function (a, b) { return a.name.localeCompare(b.name, 'tr'); });
  }

  function findCesitTanim(ad) {
    var key = normalizeCesitAd(ad);
    for (var i = 0; i < cesitTanimlari.length; i++) {
      if (cesitTanimlari[i].name === key) return cesitTanimlari[i];
    }
    return null;
  }

  function syncCesitTanimlariFromStok() {
    var seen = {};
    cesitTanimlari.forEach(function (c) { seen[c.name] = true; });
    var changed = false;
    stok.forEach(function (r) {
      var n = normalizeCesitAd(r.cesit);
      if (n && !seen[n]) {
        cesitTanimlari.push({ name: n, hidden: false });
        seen[n] = true;
        changed = true;
      }
    });
    if (changed) {
      sortCesitTanimlari();
      saveCesitTanimlari();
    }
  }

  function cesitKullanimda(ad) {
    var key = normalizeCesitAd(ad);
    return stok.some(function (r) {
      if (normalizeCesitAd(r.cesit) !== key) return false;
      if (!showEkimBeforeCutoff && isEkimBeforeCutoff(r)) return false;
      return true;
    });
  }

  function getVisibleCesitTanimlari() {
    return cesitTanimlari.filter(function (c) { return !c.hidden; });
  }

  function getCesitNamesForForms() {
    var names = {};
    cesitTanimlari.forEach(function (c) {
      if (!c.hidden) names[c.name] = true;
    });
    stok.forEach(function (r) {
      var n = normalizeCesitAd(r.cesit);
      if (n) names[n] = true;
    });
    return Object.keys(names).sort(function (a, b) { return a.localeCompare(b, 'tr'); });
  }

  function updateCesitDatalists() {
    var list = getCesitNamesForForms();
    var html = list.map(function (c) { return '<option value="' + c.replace(/"/g, '&quot;') + '">'; }).join('');
    if (cesitDatalist) cesitDatalist.innerHTML = html;
    var degistirList = document.getElementById('degistir-cesit-list');
    if (degistirList) degistirList.innerHTML = html;
    var siparisList = document.getElementById('siparis-cesit-list');
    if (siparisList) siparisList.innerHTML = html;
  }

  function cesitFilterLabel(vals) {
    if (!vals || !vals.length) return 'Tümü';
    if (vals.length === 1) return vals[0];
    return vals.length + ' çeşit';
  }

  function renderCesitFilters() {
    var host = document.getElementById('stok-filter-cesit-wrap');
    if (!host) return;
    var panel = host.querySelector('.date-multi-panel');
    var btn = host.querySelector('.date-multi-btn');
    if (!panel || !btn) return;
    var names = getVisibleCesitTanimlari().map(function (c) { return c.name; }).filter(function (name) {
      return filterStokVisibleInTable(filterStokByEkimCutoff(stok)).some(function (r) {
        return cesitAdEsit(r.cesit, name);
      });
    });
    var valid = {};
    names.forEach(function (n) { valid[n] = true; });
    quickFilterCesit = (quickFilterCesit || []).filter(function (n) { return valid[n]; });
    var keySig = names.join('|');
    if (host.getAttribute('data-keys') !== keySig) {
      host.setAttribute('data-keys', keySig);
      var html = dateMultiAllHtml(quickFilterCesit.length === 0);
      names.forEach(function (name) {
        html += '<label class="date-multi-option"><input type="checkbox" value="' + name.replace(/"/g, '&quot;') + '"' + (quickFilterCesit.indexOf(name) !== -1 ? ' checked' : '') + '> ' + name.replace(/</g, '&lt;') + '</label>';
      });
      if (!names.length) html += '<p class="date-multi-empty">Çeşit yok</p>';
      panel.innerHTML = html;
    } else {
      syncDateMultiChecks(panel, quickFilterCesit);
    }
    btn.textContent = cesitFilterLabel(quickFilterCesit);
    btn.classList.toggle('filter-active', quickFilterCesit.length > 0);
    btn.setAttribute('aria-label', 'Çeşit filtresi, ' + cesitFilterLabel(quickFilterCesit));
    updateStokFiltersClearBtn();
  }

  function renderCesitGizleList() {
    var host = document.getElementById('cesit-gizle-list');
    if (!host) return;

    var visible = cesitTanimlari.filter(function (c) { return !c.hidden; });
    var hidden = cesitTanimlari.filter(function (c) { return c.hidden; });
    var html = '';

    if (!visible.length && !hidden.length) {
      host.innerHTML = '<p class="empty-msg">Henüz çeşit tanımı yok.</p>';
      return;
    }

    if (visible.length) {
      html += '<p class="cesit-gizle-section-title">Görünür çeşitler</p>';
      visible.forEach(function (c) {
        var kullanimda = cesitKullanimda(c.name);
        html += '<div class="cesit-gizle-row">' +
          '<div><div class="cesit-gizle-row-name">' + c.name.replace(/</g, '&lt;') + '</div>' +
          '<div class="cesit-gizle-row-meta">' + (kullanimda ? 'Tabloda görünür stok kaydı var' : 'Görünür kayıt yok — gizlenebilir') + '</div></div>' +
          '<button type="button" class="btn-cesit-gizle-row" data-cesit-hide="' + c.name.replace(/"/g, '&quot;') + '"' + (kullanimda ? ' disabled title="Tabloda görünen stok kaydı olduğu için gizlenemez"' : '') + '>Gizle</button>' +
          '</div>';
      });
    }

    if (hidden.length) {
      html += '<p class="cesit-gizle-section-title">Gizli çeşitler</p>';
      hidden.forEach(function (c) {
        html += '<div class="cesit-gizle-row">' +
          '<div><div class="cesit-gizle-row-name">' + c.name.replace(/</g, '&lt;') + '</div>' +
          '<div class="cesit-gizle-row-meta">' + (cesitKullanimda(c.name) ? 'Tabloda görünür stok kaydı var' : 'Filtrede gizli') + '</div></div>' +
          '<button type="button" class="btn-cesit-goster-row" data-cesit-show="' + c.name.replace(/"/g, '&quot;') + '">Göster</button>' +
          '</div>';
      });
    }

    host.innerHTML = html;
  }

  function openModalCesitEkle() {
    var modal = document.getElementById('modal-cesit-ekle');
    var input = document.getElementById('cesit-ekle-ad');
    if (!modal) return;
    if (input) input.value = '';
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    if (input) input.focus();
  }

  function closeModalCesitEkle() {
    var modal = document.getElementById('modal-cesit-ekle');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function openModalCesitGizle() {
    var modal = document.getElementById('modal-cesit-gizle');
    if (!modal) return;
    renderCesitGizleList();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModalCesitGizle() {
    var modal = document.getElementById('modal-cesit-gizle');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function refreshCesitGizleModalIfOpen() {
    var m = document.getElementById('modal-cesit-gizle');
    if (m && m.classList.contains('open')) renderCesitGizleList();
  }

  var yetistirmeKartlari = [];
  var yetistirmeDbEksik = false;
  var yetistirmeAktifCesit = 'KANARYOLE';
  var YETISTIRME_SIRA = ['KANARYOLE', 'PRESİDENTİAL', 'COSPİRİNA', 'VERNALİA'];
  var YETISTIRME_SEED = [
    { cesit: 'KANARYOLE', ad: 'KANARYOLE MARUL FİDESİ 300', gunler: [32,32,32,32,32,31,31,30,30,30,30,30,28,28,28,28,28,26,26,26,25,25,24,24,24,24,23,25,25,25,25,25,25,25,25,25,25,25,25,25,28,28,28,28,28,28,30,30,30,32,32,32,32] },
    { cesit: 'PRESİDENTİAL', ad: 'PRESİDENTİAL MARUL FİDESİ 300', gunler: [33,33,33,33,33,33,33,33,30,30,30,30,30,30,30,30,30,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30,33,33,33,33,33,33,33] },
    { cesit: 'COSPİRİNA', ad: 'COSPİRİNA MARUL FİDESİ 300', gunler: [33,33,33,33,33,33,33,33,30,30,30,30,30,30,30,30,30,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30,33,33,33,33,33,33,33] },
    { cesit: 'VERNALİA', ad: 'VERNALİA MARUL FİDESİ 300', gunler: [35,35,35,35,35,35,35,35,32,32,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,31,31,32,32,32,33,33,35,35,35,35,35,35] }
  ];

  function yetistirmeHaftaNo(dateObj) {
    var d = dateObj instanceof Date ? dateObj : new Date();
    var y = d.getFullYear();
    var day = Math.floor((Date.UTC(y, d.getMonth(), d.getDate()) - Date.UTC(y, 0, 1)) / 86400000) + 1;
    if (day >= 365) return 53;
    return Math.ceil(day / 7);
  }

  function parseIsoDateLocal(isoStr) {
    var s = String(isoStr || '').trim().slice(0, 10);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime())) return null;
    return d;
  }

  function findYetistirmeKartOrSeed(cesit) {
    var kart = findYetistirmeKart(cesit);
    if (kart) return kart;
    for (var i = 0; i < YETISTIRME_SEED.length; i++) {
      if (cesitAdEsit(YETISTIRME_SEED[i].cesit, cesit)) return YETISTIRME_SEED[i];
    }
    return null;
  }

  function yetistirmeGunSayisi(cesit, ekimIso) {
    var d = parseIsoDateLocal(ekimIso);
    if (!d) return 25;
    var kart = findYetistirmeKartOrSeed(cesit);
    if (!kart) return 25;
    var gunler = yetistirmeGunlerOf(kart);
    var hafta = yetistirmeHaftaNo(d);
    var gun = gunler[hafta - 1];
    if (gun == null || isNaN(gun) || gun < 1) return 25;
    return Number(gun);
  }

  function teslimTarihiFromYetistirme(cesit, ekimIso) {
    return addDays(ekimIso, yetistirmeGunSayisi(cesit, ekimIso));
  }

  function isoGunFarki(aIso, bIso) {
    var a = parseIsoDateLocal(aIso);
    var b = parseIsoDateLocal(bIso);
    if (!a || !b) return null;
    return Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000);
  }

  function ekimPlaniFromTeslim(cesit, teslimIso) {
    var teslim = String(teslimIso || '').trim().slice(0, 10);
    if (!parseIsoDateLocal(teslim)) return null;
    var exact = null;
    var best = null;
    for (var back = 1; back <= 60; back++) {
      var ekim = addDays(teslim, -back);
      if (!ekim) continue;
      var gun = yetistirmeGunSayisi(cesit, ekim);
      var teslimCalc = addDays(ekim, gun);
      if (!teslimCalc) continue;
      var d = parseIsoDateLocal(ekim);
      var plan = {
        ekim: ekim,
        gun: gun,
        hafta: d ? yetistirmeHaftaNo(d) : 0,
        teslimHesap: teslimCalc,
        exact: teslimCalc === teslim
      };
      if (plan.exact) {
        exact = plan;
        break;
      }
      var diff = isoGunFarki(teslimCalc, teslim);
      if (diff == null) continue;
      var abs = Math.abs(diff);
      if (!best || abs < best.abs || (abs === best.abs && diff < 0 && best.diff > 0)) {
        best = plan;
        best.abs = abs;
        best.diff = diff;
      }
    }
    return exact || best;
  }

  var yeniGunAutoKey = '';
  var yeniGunWatchTimer = null;
  var yeniGunFillSeq = 0;
  var yetistirmeFocusHafta = 0;
  var yetistirmeReturnYeni = false;
  var yetistirmeReturnHaftaGun = null;
  var yeniGunLabel = document.getElementById('yeni-gun-label');

  function yeniGunKey(cesit, ekim) {
    return normalizeCesitAd(cesit) + '|' + String(ekim || '');
  }

  function stopYeniGunWatch() {
    if (yeniGunWatchTimer) {
      clearInterval(yeniGunWatchTimer);
      yeniGunWatchTimer = null;
    }
  }

  function startYeniGunWatch() {
    stopYeniGunWatch();
    yeniGunWatchTimer = setInterval(function () {
      if (!modalYeni || !modalYeni.classList.contains('open')) {
        stopYeniGunWatch();
        return;
      }
      var cesit = canonicalizeCesitAd(yeniCesit && yeniCesit.value);
      var ekim = (yeniEkim && yeniEkim.value || '').trim();
      if (!cesit || !ekim) return;
      var key = yeniGunKey(cesit, ekim);
      if (key !== yeniGunAutoKey || !String(yeniGun && yeniGun.value || '').trim()) fillYeniGunSayisi();
    }, 250);
  }

  function yeniEkimHaftaNo() {
    var d = parseIsoDateLocal(yeniEkim && yeniEkim.value);
    return d ? yetistirmeHaftaNo(d) : 0;
  }

  function updateYeniGunLabel() {
    if (!yeniGunLabel) yeniGunLabel = document.getElementById('yeni-gun-label');
    if (!yeniGunLabel) return;
    var hafta = yeniEkimHaftaNo();
    if (!hafta) {
      yeniGunLabel.textContent = 'Gün';
      return;
    }
    yeniGunLabel.innerHTML = 'Gün(&nbsp;<button type="button" class="yeni-gun-hafta" title="Bu haftayı yetiştirme kartında değiştir">Hafta ' + hafta + '</button>)';
  }

  function applyYeniGunFromKart() {
    if (!yeniGun) return;
    var cesit = canonicalizeCesitAd(yeniCesit && yeniCesit.value);
    var ekim = (yeniEkim && yeniEkim.value || '').trim();
    updateYeniGunLabel();
    if (!cesit || !ekim) {
      yeniGun.value = '';
      yeniGunAutoKey = '';
      return;
    }
    yeniGun.value = String(yetistirmeGunSayisi(cesit, ekim));
    yeniGunAutoKey = yeniGunKey(cesit, ekim);
  }

  function fillYeniGunSayisi() {
    if (!yeniGun) return;
    updateYeniGunLabel();
    var cesit = canonicalizeCesitAd(yeniCesit && yeniCesit.value);
    var ekim = (yeniEkim && yeniEkim.value || '').trim();
    if (!cesit || !ekim) {
      yeniGun.value = '';
      yeniGunAutoKey = '';
      return;
    }
    var key = yeniGunKey(cesit, ekim);
    if (key === yeniGunAutoKey && String(yeniGun.value || '').trim()) return;
    var seq = ++yeniGunFillSeq;
    loadYetistirmeKartlari(function () {
      if (seq !== yeniGunFillSeq || !yeniGun) return;
      var cesitNow = canonicalizeCesitAd(yeniCesit && yeniCesit.value);
      var ekimNow = (yeniEkim && yeniEkim.value || '').trim();
      if (!cesitAdEsit(cesitNow, cesit) || ekimNow !== ekim) return;
      var keyNow = yeniGunKey(cesitNow, ekimNow);
      if (keyNow === yeniGunAutoKey && String(yeniGun.value || '').trim()) return;
      yeniGun.value = String(yetistirmeGunSayisi(cesitNow, ekimNow));
      yeniGunAutoKey = keyNow;
      updateYeniGunLabel();
    });
  }

  function openYetistirmeForYeniHafta() {
    var cesit = canonicalizeCesitAd(yeniCesit && yeniCesit.value);
    var ekim = (yeniEkim && yeniEkim.value || '').trim();
    var hafta = yeniEkimHaftaNo();
    if (!cesit) {
      openModalUyari('Önce çeşit seçiniz.');
      if (yeniCesit) yeniCesit.focus();
      return;
    }
    if (!ekim || !hafta) {
      openModalUyari('Ekim tarihi giriniz.');
      if (yeniEkim) yeniEkim.focus();
      return;
    }
    var kart = findYetistirmeKartOrSeed(cesit);
    var gunler = kart ? yetistirmeGunlerOf(kart) : [];
    yetistirmeReturnHaftaGun = gunler[hafta - 1];
    yetistirmeFocusHafta = hafta;
    yetistirmeReturnYeni = true;
    stopYeniGunWatch();
    if (modalYeni) {
      modalYeni.classList.remove('open');
      modalYeni.setAttribute('aria-hidden', 'true');
    }
    openModalYetistirme(cesit);
  }

  function restoreYeniKayitAfterYetistirme() {
    if (!yetistirmeReturnYeni) return;
    yetistirmeReturnYeni = false;
    var hafta = yetistirmeFocusHafta;
    yetistirmeFocusHafta = 0;
    if (modalYeni) {
      modalYeni.classList.add('open');
      modalYeni.setAttribute('aria-hidden', 'false');
    }
    var cesit = canonicalizeCesitAd(yeniCesit && yeniCesit.value);
    var kart = findYetistirmeKartOrSeed(cesit);
    var gunler = kart ? yetistirmeGunlerOf(kart) : [];
    var yeniKartGun = hafta ? gunler[hafta - 1] : null;
    if (yeniKartGun !== yetistirmeReturnHaftaGun) applyYeniGunFromKart();
    else updateYeniGunLabel();
    yetistirmeReturnHaftaGun = null;
    startYeniGunWatch();
  }

  function ensureYetistirmeKartlari(done) {
    if (yetistirmeKartlari && yetistirmeKartlari.length) {
      if (done) done();
      return;
    }
    loadYetistirmeKartlari(function () {
      if (done) done();
    });
  }

  function yetistirmeGunlerOf(kart) {
    var g = kart && kart.gunler;
    if (Array.isArray(g)) return g.map(function (n) { return Number(n); });
    if (typeof g === 'string') {
      try {
        var parsed = JSON.parse(g);
        if (Array.isArray(parsed)) return parsed.map(function (n) { return Number(n); });
      } catch (e) {}
    }
    return [];
  }

  function findYetistirmeKart(cesit) {
    var key = normalizeCesitAd(cesit);
    for (var i = 0; i < yetistirmeKartlari.length; i++) {
      if (normalizeCesitAd(yetistirmeKartlari[i].cesit) === key) return yetistirmeKartlari[i];
    }
    return null;
  }

  function loadYetistirmeKartlari(done) {
    if (!supabase) {
      yetistirmeKartlari = [];
      if (done) done();
      return;
    }
    supabase.from('yetistirme_kartlari').select('cesit, ad, gunler').then(function (res) {
      if (res.error) {
        yetistirmeDbEksik = true;
        yetistirmeKartlari = YETISTIRME_SEED.slice();
        if (done) done(res.error);
        return;
      }
      yetistirmeDbEksik = false;
      yetistirmeKartlari = (res.data && res.data.length) ? res.data.slice() : [];
      if (!yetistirmeKartlari.length) {
        supabase.from('yetistirme_kartlari').upsert(YETISTIRME_SEED, { onConflict: 'cesit' }).then(function (up) {
          yetistirmeKartlari = YETISTIRME_SEED.slice();
          if (done) done(up.error || null);
        });
        return;
      }
      if (done) done();
    });
  }

  function renderYetistirmeModal() {
    var tabs = document.getElementById('yetistirme-tabs');
    var grid = document.getElementById('yetistirme-grid');
    var title = document.getElementById('yetistirme-title');
    var nowEl = document.getElementById('yetistirme-now');
    if (!tabs || !grid) return;
    var names = YETISTIRME_SIRA.filter(function (n) { return !!findYetistirmeKart(n); });
    yetistirmeKartlari.forEach(function (k) {
      var n = normalizeCesitAd(k.cesit);
      if (n && names.indexOf(n) === -1) names.push(n);
    });
    if (!names.length) {
      tabs.innerHTML = '';
      grid.innerHTML = '<p class="yetistirme-help">Yetiştirme kartı yüklenemedi. Supabase’de meldus/sql/yetistirme_kartlari.sql dosyasını çalıştırın.</p>';
      if (title) title.textContent = 'Yetiştirme kartı';
      if (nowEl) nowEl.textContent = '';
      return;
    }
    if (names.indexOf(yetistirmeAktifCesit) === -1) yetistirmeAktifCesit = names[0];
    tabs.innerHTML = names.map(function (n) {
      return '<button type="button" class="yetistirme-tab' + (n === yetistirmeAktifCesit ? ' is-active' : '') + '" data-cesit="' + n.replace(/"/g, '&quot;') + '">' + n.replace(/</g, '&lt;') + '</button>';
    }).join('');
    var kart = findYetistirmeKart(yetistirmeAktifCesit);
    var gunler = yetistirmeGunlerOf(kart);
    if (title) title.textContent = (kart && kart.ad) ? kart.ad : (yetistirmeAktifCesit + ' yetiştirme kartı');
    var html = '<div></div>';
    for (var h = 1; h <= 10; h++) html += '<div class="yh">' + h + '</div>';
    var buHafta = yetistirmeHaftaNo(new Date());
    var hedefHafta = yetistirmeFocusHafta || buHafta;
    for (var w = 1; w <= 53; w++) {
      if ((w - 1) % 10 === 0) html += '<div class="yl">' + (w === 1 ? '' : String(w)) + '</div>';
      var gun = gunler[w - 1];
      var cls = 'yc' + (w === buHafta ? ' is-now' : '') + (yetistirmeFocusHafta && w === yetistirmeFocusHafta ? ' is-target' : '');
      html += '<input class="' + cls + '" data-hafta="' + w + '" inputmode="numeric" maxlength="3" title="Hafta ' + w + '" aria-label="Hafta ' + w + ' yetişme günü" value="' + (gun != null && !isNaN(gun) ? String(gun) : '') + '" />';
    }
    for (var pad = 54; pad <= 60; pad++) html += '<div class="yc is-empty"></div>';
    grid.innerHTML = html;
    if (yetistirmeFocusHafta) {
      var hedefInp = grid.querySelector('input.yc[data-hafta="' + yetistirmeFocusHafta + '"]');
      if (hedefInp) {
        hedefInp.focus();
        hedefInp.select();
        if (hedefInp.scrollIntoView) hedefInp.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    if (nowEl) {
      var hedefGun = gunler[hedefHafta - 1];
      nowEl.textContent = (yetistirmeFocusHafta ? 'Hafta ' : 'Bu hafta: ') + hedefHafta + (hedefGun != null && !isNaN(hedefGun) ? ' · ' + hedefGun + ' gün' : '');
      if (yetistirmeDbEksik) {
        nowEl.textContent += ' · Kartlar henüz veritabanında yok. meldus/sql/yetistirme_kartlari.sql dosyasını Supabase SQL Editor’da çalıştırın.';
      }
    }
  }

  function openModalYetistirme(cesit) {
    var modal = document.getElementById('modal-yetistirme');
    if (!modal) return;
    if (cesit) yetistirmeAktifCesit = normalizeCesitAd(cesit) || yetistirmeAktifCesit;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    loadYetistirmeKartlari(function () {
      renderYetistirmeModal();
    });
  }

  function closeModalYetistirme() {
    var modal = document.getElementById('modal-yetistirme');
    if (!modal) return;
    var inp = modal.querySelector('input.yc:focus[data-hafta]') || modal.querySelector('input.yc.is-dirty[data-hafta]');
    if (inp) {
      var hafta = parseInt(inp.getAttribute('data-hafta'), 10);
      if (hafta) saveYetistirmeHaftaGun(hafta, inp.value, inp);
    }
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    restoreYeniKayitAfterYetistirme();
    restoreSiparisAfterYetistirme();
  }

  function refreshYetistirmeNowLine() {
    var nowEl = document.getElementById('yetistirme-now');
    if (!nowEl) return;
    var kart = findYetistirmeKart(yetistirmeAktifCesit);
    var gunler = yetistirmeGunlerOf(kart);
    var buHafta = yetistirmeHaftaNo(new Date());
    var buGun = gunler[buHafta - 1];
    nowEl.textContent = 'Bu hafta: ' + buHafta + (buGun != null && !isNaN(buGun) ? ' · ' + buGun + ' gün' : '');
    if (yetistirmeDbEksik) {
      nowEl.textContent += ' · Kartlar henüz veritabanında yok. meldus/sql/yetistirme_kartlari.sql dosyasını Supabase SQL Editor’da çalıştırın.';
    }
  }

  function saveYetistirmeHaftaGun(hafta, raw, inputEl) {
    var n = parseInt(String(raw == null ? '' : raw).replace(/\D/g, ''), 10);
    var kart = findYetistirmeKart(yetistirmeAktifCesit);
    if (!kart) return;
    var gunler = yetistirmeGunlerOf(kart);
    var onceki = gunler[hafta - 1];
    if (isNaN(n) || n < 1 || n > 90) {
      if (inputEl) inputEl.value = onceki != null && !isNaN(onceki) ? String(onceki) : '';
      openModalUyari('Yetişme günü 1 ile 90 arasında olmalı.');
      return;
    }
    if (n === onceki) {
      if (inputEl) inputEl.classList.remove('is-dirty');
      return;
    }
    gunler[hafta - 1] = n;
    kart.gunler = gunler;
    if (!supabase || yetistirmeDbEksik) {
      if (inputEl) {
        inputEl.value = onceki != null && !isNaN(onceki) ? String(onceki) : '';
        inputEl.classList.remove('is-dirty');
      }
      gunler[hafta - 1] = onceki;
      kart.gunler = gunler;
      openModalUyari('Değişiklik kaydedilemedi. Yetiştirme kartı tablosu veritabanında yok.');
      return;
    }
    supabase.from('yetistirme_kartlari').update({ gunler: gunler }).eq('cesit', kart.cesit).then(function (res) {
      if (res.error) {
        gunler[hafta - 1] = onceki;
        kart.gunler = gunler;
        if (inputEl) {
          inputEl.value = onceki != null && !isNaN(onceki) ? String(onceki) : '';
          inputEl.classList.remove('is-dirty');
        }
        openModalUyari('Yetişme günü kaydedilemedi: ' + (res.error.message || res.error));
        return;
      }
      if (inputEl) {
        inputEl.value = String(n);
        inputEl.classList.remove('is-dirty');
      }
      refreshYetistirmeNowLine();
    });
  }

  function addCesitTanim(ad) {
    var name = normalizeCesitAd(ad);
    if (!name) {
      openModalUyari('Çeşit adı boş olamaz.');
      return false;
    }
    if (findCesitTanim(name)) {
      var existing = findCesitTanim(name);
      if (existing.hidden) {
        existing.hidden = false;
        saveCesitTanimlari();
        renderCesitFilters();
        updateCesitDatalists();
        return true;
      }
      openModalUyari('Bu çeşit zaten listede.');
      return false;
    }
    cesitTanimlari.push({ name: name, hidden: false });
    sortCesitTanimlari();
    saveCesitTanimlari();
    renderCesitFilters();
    updateCesitDatalists();
    return true;
  }

  function hideCesitTanim(ad) {
    var item = findCesitTanim(ad);
    if (!item || item.hidden) return;
    if (cesitKullanimda(item.name)) {
      openModalUyari('Bu çeşitte tabloda görünen stok kaydı var; gizlenemez. Eski kayıtlar 1 Haz. 2026 filtresiyle gizliyse çeşit gizlenebilir.');
      return;
    }
    item.hidden = true;
    quickFilterCesit = quickFilterCesit.filter(function (n) { return n !== item.name; });
    saveCesitTanimlari();
    renderCesitFilters();
    renderStok();
    renderCesitGizleList();
  }

  function showCesitTanim(ad) {
    var item = findCesitTanim(ad);
    if (!item || !item.hidden) return;
    item.hidden = false;
    saveCesitTanimlari();
    renderCesitFilters();
    renderCesitGizleList();
  }

  var stokLoadedOnce = false;
  var STOK_SKELETON_ROWS = 8;
  var SKELETON_DEFAULT_ROWS = 6;

  function skeletonBlock(className) {
    return '<span class="skeleton-block' + (className ? ' ' + className : '') + '"></span>';
  }

  function skeletonTableRow(cells) {
    var tds = cells.map(function (c) {
      var tdClass = c.className ? ' class="' + c.className + '"' : '';
      return '<td' + tdClass + '>' + skeletonBlock(c.block || 'skeleton-block-sm') + '</td>';
    }).join('');
    return '<tr class="skeleton-row" aria-hidden="true">' + tds + '</tr>';
  }

  function skeletonTableRows(cells, rowCount) {
    var html = '';
    for (var i = 0; i < rowCount; i++) html += skeletonTableRow(cells);
    return html;
  }

  var STOK_SKELETON_CELLS = [
    { className: 'col-cesit' },
    {},
    { className: 'col-ekim-no', block: 'skeleton-block-num' },
    {},
    { className: 'col-fide-qty', block: 'skeleton-block-num' },
    { className: 'col-fide-qty', block: 'skeleton-block-num' },
    { className: 'col-adres', block: 'skeleton-block-num' },
    { block: 'skeleton-block-actions' },
    { className: 'td-sec', block: 'skeleton-block-check' }
  ];

  var COP_SKELETON_CELLS = [{}, {}, {}, { block: 'skeleton-block-num' }, { block: 'skeleton-block-btn' }];
  var TESLIM_SKELETON_CELLS = [{}, {}, {}, { block: 'skeleton-block-num' }, {}, { block: 'skeleton-block-btn' }, {}, {}];
  var TESLIM_EDILENLER_SKELETON_CELLS = [{}, {}, {}, {}, {}, { block: 'skeleton-block-num' }, { block: 'skeleton-block-btn' }];
  var KIME_SATILDI_SKELETON_CELLS = [{}, {}, {}, {}, { block: 'skeleton-block-num' }, {}, { block: 'skeleton-block-btn' }];

  function stokSkeletonRowHtml() {
    return skeletonTableRow(STOK_SKELETON_CELLS);
  }

  function renderStokSkeleton() {
    var tbody = document.getElementById('stok-tbody');
    if (!tbody) return;
    tbody.innerHTML = skeletonTableRows(STOK_SKELETON_CELLS, STOK_SKELETON_ROWS);
    tbody.setAttribute('aria-busy', 'true');
  }

  function renderCopSkeleton(wrapTable) {
    var rows = skeletonTableRows(COP_SKELETON_CELLS, 5);
    if (wrapTable) {
      return '<table class="panel-table"><thead><tr><th>Tarih</th><th>Çeşit</th><th>Ekim tarihi</th><th>Atılan miktar</th><th>İşlemler</th></tr></thead><tbody>' + rows + '</tbody></table>';
    }
    return rows;
  }

  function renderStokHareketlerSkeleton() {
    var summary = '<p class="px-4 py-2 skeleton-section">' + skeletonBlock('skeleton-block-md') + '</p>';
    var satisTable = '<table class="panel-table" style="margin-bottom:1rem;"><thead><tr><th>Tarih</th><th>Müşteri</th><th>Miktar</th><th>Notlar</th><th>İşlem</th></tr></thead><tbody>' +
      skeletonTableRows([{}, {}, { block: 'skeleton-block-num' }, {}, {}], 3) + '</tbody></table>';
    var copTable = '<table class="panel-table" style="margin-bottom:1rem;"><thead><tr><th>Tarih</th><th>Miktar</th><th>İşlem</th></tr></thead><tbody>' +
      skeletonTableRows([{}, { block: 'skeleton-block-num' }, {}], 2) + '</tbody></table>';
    var aktarTable = '<table class="panel-table" style="margin-bottom:1rem;"><thead><tr><th>Tarih</th><th>Hedef (ekim · çeşit)</th><th>Miktar</th><th>İşlem</th></tr></thead><tbody>' +
      skeletonTableRows([{}, {}, { block: 'skeleton-block-num' }, {}], 2) + '</tbody></table>';
    var gelenTable = '<table class="panel-table" style="margin-bottom:1rem;"><thead><tr><th>Tarih</th><th>Kaynak (ekim · çeşit)</th><th>Miktar</th><th>İşlem</th></tr></thead><tbody>' +
      skeletonTableRows([{}, {}, { block: 'skeleton-block-num' }, {}], 2) + '</tbody></table>';
    return summary + satisTable + summary + copTable + summary + aktarTable + summary + aktarTable + summary + gelenTable + summary + gelenTable;
  }

  function renderKimeSatildiSkeleton() {
    return '<table class="panel-table"><thead><tr><th>Tarih</th><th>Müşteri</th><th>Ekim Tarihi</th><th>Teslim Tarihi</th><th>Adet</th><th>Not</th><th>İşlemler</th></tr></thead><tbody>' +
      skeletonTableRows(KIME_SATILDI_SKELETON_CELLS, 5) + '</tbody></table>';
  }

  function persistVernaliaRename() {
    if (!supabase) return;
    supabase.from('fide_stok').update({ cesit: 'VERNALİA' }).in('cesit', ['VERNELİA', 'VERNELIA', 'Vernelia', 'vernelia', 'VERNALIA', 'Vernalia']).then(function () {});
  }

  function loadStok() {
    if (!supabase) {
      var tbodyNoConn = document.getElementById('stok-tbody');
      if (tbodyNoConn) {
        tbodyNoConn.removeAttribute('aria-busy');
        tbodyNoConn.innerHTML = '<tr><td colspan="9" class="empty-state px-4 py-8">Veritabanı bağlantısı yok.</td></tr>';
      }
      return;
    }
    if (!stokLoadedOnce) renderStokSkeleton();
    supabase.from('fide_stok').select('*').is('deleted_at', null).order('ekim_tarihi', { ascending: false }).then(function (res) {
      if (res.error) {
        var tbodyErr = document.getElementById('stok-tbody');
        var errMsg = String(res.error.message || res.error);
        if (tbodyErr) {
          tbodyErr.removeAttribute('aria-busy');
          tbodyErr.innerHTML = '<tr><td colspan="9" class="empty-state px-4 py-8">Stok yüklenemedi: ' +
            errMsg.replace(/</g, '&lt;') + '</td></tr>';
        }
        if (/deleted_at/i.test(errMsg)) {
          openModalUyari('Stok listesi için deleted_at kolonu gerekir. Supabase’de meldus/sql/fide_stok_soft_delete.sql dosyasını çalıştırın.');
        } else {
          openModalUyari('Stok listesi yüklenemedi: ' + supabaseErrorMsg(res.error));
        }
        return;
      }
      stok = ((res.data && res.data.slice()) || []).map(function (r) {
        if (!r) return r;
        r.cesit = canonicalizeCesitAd(r.cesit) || r.cesit;
        return r;
      });
      persistVernaliaRename();
      syncCesitTanimlariFromStok();
      renderCesitFilters();
      updateCesitDatalists();
      stokLoadedOnce = true;
      refreshStokHareketIds(function () { renderStok(); });
    });
  }

  function satisKalanAdet(s) {
    var m = s && s.miktar != null ? Number(s.miktar) : 0;
    var del = s && s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : 0;
    if (isNaN(m)) m = 0;
    if (isNaN(del)) del = 0;
    return m - del;
  }

  function withNoOpenTeslimSatis(ids, onOk) {
    if (!supabase || !ids || !ids.length) {
      if (onOk) onOk();
      return;
    }
    supabase.from('satislar').select('fide_id, miktar, teslim_edilen_miktar').in('fide_id', ids).then(function (res) {
      if (res.error) {
        openModalUyari('Satış kontrolü yapılamadı: ' + (res.error.message || 'Bağlantı hatası.'));
        return;
      }
      var n = ((res.data || []).filter(function (s) { return satisKalanAdet(s) > 0; })).length;
      if (n > 0) {
        openModalUyari('Teslim bekleyen satış varken stok silinemez. Önce Teslim edilecekler’den satışı iptal edin.');
        return;
      }
      if (onOk) onOk();
    });
  }

  function softDeleteStokByIds(ids, done) {
    if (!supabase || !ids || !ids.length) {
      if (done) done({ error: { message: 'Silinecek kayıt yok.' } });
      return;
    }
    var nowIso = new Date().toISOString();
    supabase.from('fide_stok').update({ deleted_at: nowIso }).in('id', ids).then(function (res) {
      if (done) done(res);
    });
  }

  function restoreStokById(id, done) {
    if (!supabase || !id) {
      if (done) done({ error: { message: 'Kayıt yok.' } });
      return;
    }
    supabase.from('fide_stok').update({ deleted_at: null }).eq('id', id).then(function (res) {
      if (done) done(res);
    });
  }

  function isMeldusMaster() {
    return !!(window.meldusAuth && typeof window.meldusAuth.isMaster === 'function' && window.meldusAuth.isMaster());
  }

  function deleteByIdsIn(table, col, ids) {
    var i = 0;
    var size = 80;
    function next() {
      if (i >= ids.length) return Promise.resolve({ error: null });
      var chunk = ids.slice(i, i + size);
      i += size;
      return supabase.from(table).delete().in(col, chunk).then(function (res) {
        if (res.error) return res;
        return next();
      });
    }
    return next();
  }

  function hardDeleteStokByIds(ids, done) {
    ids = (ids || []).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    if (!supabase || !ids.length) {
      if (done) done({ error: { message: 'Kayıt yok.' } });
      return;
    }
    function fail(res) {
      if (done) done(res && res.error ? res : { error: { message: 'Kalıcı silinemedi.' } });
    }
    deleteByIdsIn('extra_aktar_hareketleri', 'kaynak_fide_id', ids).then(function (a) {
      if (a.error) { fail(a); return; }
      return deleteByIdsIn('extra_aktar_hareketleri', 'hedef_fide_id', ids).then(function (b) {
        if (b.error) { fail(b); return; }
        return deleteByIdsIn('cop_kayitlari', 'fide_id', ids).then(function (c) {
          if (c.error) { fail(c); return; }
          return deleteByIdsIn('satislar', 'fide_id', ids).then(function (d) {
            if (d.error) { fail(d); return; }
            return deleteByIdsIn('fide_stok', 'id', ids).then(function (e) {
              if (done) done(e && e.error ? e : { error: null });
            });
          });
        });
      });
    }).catch(function (err) {
      fail({ error: err || { message: 'Kalıcı silinemedi.' } });
    });
  }

  function hardDeleteStokById(id, done) {
    hardDeleteStokByIds([id], done);
  }

  var silinenlerCache = {};

  function getSelectedSilinenIds() {
    var body = document.getElementById('modal-silinenler-body');
    if (!body) return [];
    return Array.prototype.map.call(body.querySelectorAll('.silinen-row-select:checked'), function (el) {
      return el.getAttribute('data-id');
    }).filter(Boolean);
  }

  function syncSilinenTopluBtn() {
    var btn = document.getElementById('btn-silinen-toplu-kalici');
    if (!btn) return;
    var n = getSelectedSilinenIds().length;
    var master = isMeldusMaster();
    btn.hidden = !master;
    btn.disabled = !master || n === 0;
    btn.textContent = n ? ('Seçilenleri kalıcı sil (' + n + ')') : 'Seçilenleri kalıcı sil';
  }

  function silinenStokTablosu(rows) {
    silinenlerCache = {};
    var inner = rows.map(function (r) {
      var id = String(r.id || '').replace(/"/g, '');
      silinenlerCache[id] = r;
      var cesit = escHtml(canonicalizeCesitAd(r.cesit) || '—');
      var ekimStr = formatDate(r.ekim_tarihi);
      var silStr = formatDate(r.deleted_at);
      var viyol = formatNum(r.ekilen_miktar);
      var extra = formatNum(r.extra_fide);
      var master = isMeldusMaster();
      var kalici = master
        ? ' <button type="button" class="btn-silinen-kalici-sil" data-id="' + id + '">Kalıcı sil</button>'
        : '';
      var sec = master
        ? '<td class="td-sec"><input type="checkbox" class="silinen-row-select" data-id="' + id + '" aria-label="Seç" /></td>'
        : '';
      return '<tr data-silinen-id="' + id + '"><td class="px-4 py-2">' + silStr + '</td><td class="px-4 py-2">' + cesit +
        '</td><td class="px-4 py-2">' + ekimStr + '</td><td class="px-4 py-2">' + viyol +
        '</td><td class="px-4 py-2">' + extra +
        '</td><td class="px-4 py-2"><button type="button" class="btn-silinen-detay" data-id="' + id + '">Detay</button> <button type="button" class="btn-silinen-geri-al" data-id="' + id + '">Geri al</button>' + kalici + '</td>' + sec + '</tr>';
    }).join('');
    var master = isMeldusMaster();
    var headSec = master
      ? '<th class="th-sec"><input type="checkbox" id="silinen-sec-all" aria-label="Tümünü seç" /></th>'
      : '';
    return '<h4 class="silinen-bolum">Stok</h4><table class="panel-table"><thead><tr><th>Silinme</th><th>Çeşit</th><th>Ekim tarihi</th><th>Ekilen</th><th>Extra</th><th>İşlem</th>' + headSec + '</tr></thead><tbody>' + inner + '</tbody></table>';
  }

  function loadSilinenlerInto(hostEl) {
    if (!hostEl) return;
    if (!supabase) {
      hostEl.innerHTML = '<p class="px-4 py-2">Bağlantı yok.</p>';
      syncSilinenTopluBtn();
      return;
    }
    hostEl.innerHTML = '<p class="px-4 py-2">Yükleniyor…</p>';
    hostEl.setAttribute('aria-busy', 'true');
    supabase.from('fide_stok').select('*').not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(200).then(function (stokRes) {
      hostEl.removeAttribute('aria-busy');
      if (stokRes.error) {
        var errMsg = String(stokRes.error.message || stokRes.error);
        if (/deleted_at/i.test(errMsg)) {
          hostEl.innerHTML = '<p class="px-4 py-2">Silinenler için deleted_at kolonu gerekir. Supabase’de meldus/sql/fide_stok_soft_delete.sql çalıştırın.</p>';
        } else {
          hostEl.innerHTML = '<p class="px-4 py-2">Liste yüklenemedi: ' + errMsg.replace(/</g, '&lt;') + '</p>';
        }
        syncSilinenTopluBtn();
        return;
      }
      var stokRows = stokRes.data || [];
      if (!stokRows.length) {
        silinenlerCache = {};
        hostEl.innerHTML = '<p class="px-4 py-2">Silinen kayıt yok.</p>';
        syncSilinenTopluBtn();
        return;
      }
      hostEl.innerHTML = silinenStokTablosu(stokRows);
      syncSilinenTopluBtn();
    });
  }

  function renderSilinenDegisimler(logs) {
    if (!logs || !logs.length) {
      return '<p class="silinen-detay-empty">Bu kayıt için değiştirme kaydı yok. Bundan sonra yapılan Değiştir işlemlerinde önce ve sonra burada görünür.</p>';
    }
    return logs.map(function (lg) {
      var parsed = parseDegistirDetay(lg.detay);
      var meta = '<div class="silinen-degisim-meta">' + escHtml(formatDateTime(lg.created_at)) +
        (lg.kullanici ? ' · ' + escHtml(lg.kullanici) : '') + '</div>';
      if (parsed) {
        return '<div class="silinen-degisim-item">' + meta +
          '<div class="silinen-detay-grid">' +
          stokAlanTablosuHtml('Değiştirmeden önce', parsed.once) +
          stokAlanTablosuHtml('Değiştirmeden sonra', parsed.sonra) +
          '</div></div>';
      }
      return '<div class="silinen-degisim-item">' + meta + '<div>' + escHtml(lg.detay || '—') + '</div></div>';
    }).join('');
  }

  function toggleSilinenDetay(btn) {
    var id = btn.getAttribute('data-id');
    var tr = btn.closest('tr');
    if (!id || !tr) return;
    var next = tr.nextElementSibling;
    if (next && next.classList.contains('silinen-detay-row')) {
      next.parentNode.removeChild(next);
      btn.textContent = 'Detay';
      return;
    }
    var tbody = tr.parentNode;
    tbody.querySelectorAll('.silinen-detay-row').forEach(function (row) {
      var prev = row.previousElementSibling;
      if (prev) {
        var other = prev.querySelector('.btn-silinen-detay');
        if (other) other.textContent = 'Detay';
      }
      row.parentNode.removeChild(row);
    });
    var detayTr = document.createElement('tr');
    detayTr.className = 'silinen-detay-row';
    detayTr.innerHTML = '<td colspan="' + (isMeldusMaster() ? '7' : '6') + '" class="silinen-detay-cell">Yükleniyor…</td>';
    if (tr.nextSibling) tbody.insertBefore(detayTr, tr.nextSibling);
    else tbody.appendChild(detayTr);
    btn.textContent = 'Gizle';
    var row = silinenlerCache[id] || {};
    var cell = detayTr.querySelector('td');
    cell.innerHTML = '<div class="silinen-detay-wrap">' +
      '<div class="silinen-detay-grid">' + stokAlanTablosuHtml('Son hali (silinirken)', row) + '</div>' +
      '<h4 class="silinen-degisim-title">Değiştirme kayıtları</h4>' +
      '<div class="silinen-degisim-list">Yükleniyor…</div></div>';
    var listEl = cell.querySelector('.silinen-degisim-list');
    if (!supabase) {
      if (listEl) listEl.innerHTML = renderSilinenDegisimler([]);
      return;
    }
    supabase.from('meldus_islem_log').select('kullanici, islem, detay, created_at')
      .eq('islem', 'Kayıt değiştir')
      .filter('detay', 'like', '%' + id + '%')
      .order('created_at', { ascending: false })
      .limit(30)
      .then(function (res) {
        if (!listEl || !listEl.isConnected) return;
        listEl.innerHTML = renderSilinenDegisimler((res && res.data) || []);
      });
  }

  function openModalSilinenler() {
    var modal = document.getElementById('modal-silinenler');
    var body = document.getElementById('modal-silinenler-body');
    if (!modal || !body) return;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    syncSilinenTopluBtn();
    loadSilinenlerInto(body);
  }

  function closeModalSilinenler() {
    var modal = document.getElementById('modal-silinenler');
    if (modal) {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    }
  }

  function refreshSilinenlerModalIfOpen() {
    var m = document.getElementById('modal-silinenler');
    var b = document.getElementById('modal-silinenler-body');
    if (m && b && m.classList.contains('open')) loadSilinenlerInto(b);
  }

  var stokHareketIds = {};
  var stokMusteriIndex = {};

  function markStokHareket(fideId) {
    if (fideId == null || fideId === '') return;
    stokHareketIds[String(fideId)] = true;
  }

  function hasStokHareket(fideId) {
    return !!stokHareketIds[String(fideId)];
  }

  function refreshStokHareketIds(done) {
    var finish = typeof done === 'function' ? done : function () {};
    if (!supabase) {
      stokHareketIds = {};
      stokMusteriIndex = {};
      finish();
      return;
    }
    var ids = [];
    var seen = {};
    stok.forEach(function (r) {
      if (r.id == null) return;
      var sid = String(r.id);
      if (seen[sid]) return;
      seen[sid] = true;
      ids.push(r.id);
    });
    if (ids.length === 0) {
      stokHareketIds = {};
      stokMusteriIndex = {};
      finish();
      return;
    }
    Promise.all([
      supabase.from('satislar').select('fide_id, musteri_adi, notlar').range(0, 4999),
      supabase.from('cop_kayitlari').select('fide_id').in('fide_id', ids),
      supabase.from('extra_aktar_hareketleri').select('kaynak_fide_id, hedef_fide_id').in('kaynak_fide_id', ids),
      supabase.from('extra_aktar_hareketleri').select('kaynak_fide_id, hedef_fide_id').in('hedef_fide_id', ids)
    ]).then(function (results) {
      var map = {};
      function addId(v) {
        if (v == null || v === '') return;
        map[String(v)] = true;
      }
      function addAktar(row) {
        addId(row.kaynak_fide_id);
        addId(row.hedef_fide_id);
      }
      function applySatisRows(satisRows) {
        var musteriMap = {};
        (satisRows || []).forEach(function (row) {
          addId(row.fide_id);
          var fid = String(row.fide_id || '');
          var extra = [foldSearchText(row.musteri_adi), foldSearchText(row.notlar)].filter(Boolean).join(' ');
          if (!fid || !extra) return;
          musteriMap[fid] = musteriMap[fid] ? (musteriMap[fid] + ' ' + extra) : extra;
        });
        ((results[1] && results[1].data) || []).forEach(function (row) { addId(row.fide_id); });
        ((results[2] && results[2].data) || []).forEach(addAktar);
        ((results[3] && results[3].data) || []).forEach(addAktar);
        stokHareketIds = map;
        stokMusteriIndex = musteriMap;
        syncExtraUretimKayitlari();
        finish();
      }
      if (results[0] && results[0].error) {
        supabase.from('satislar').select('fide_id, musteri_adi').range(0, 4999).then(function (retry) {
          applySatisRows((retry && retry.data) || []);
        }).catch(function () {
          applySatisRows([]);
        });
        return;
      }
      applySatisRows((results[0] && results[0].data) || []);
    }).catch(function () {
      finish();
    });
  }

  function loadCopInto(hostEl, wrapTable) {
    if (!hostEl) return;
    var copTfoot = document.getElementById('cop-tfoot');
    function clearCopTfoot() {
      if (copTfoot && !wrapTable) copTfoot.innerHTML = '';
    }
    function clearCopBusy() {
      if (!wrapTable) hostEl.removeAttribute('aria-busy');
    }
    if (!supabase) {
      if (wrapTable) hostEl.innerHTML = '<p class="px-4 py-2">Bağlantı yok.</p>';
      else hostEl.innerHTML = '<tr><td colspan="5" class="px-4 py-2">Bağlantı yok.</td></tr>';
      clearCopTfoot();
      return;
    }
    if (wrapTable) hostEl.innerHTML = renderCopSkeleton(true);
    else {
      hostEl.innerHTML = renderCopSkeleton(false);
      hostEl.setAttribute('aria-busy', 'true');
    }
    clearCopTfoot();
    supabase.from('cop_kayitlari').select('*').order('id', { ascending: false }).then(function (res) {
      if (res.error) {
        clearCopBusy();
        if (wrapTable) hostEl.innerHTML = '<p class="px-4 py-2">Liste yüklenemedi.</p>';
        else hostEl.innerHTML = '<tr><td colspan="5" class="px-4 py-2">Liste yüklenemedi.</td></tr>';
        clearCopTfoot();
        return;
      }
      var rows = res.data || [];
      if (rows.length === 0) {
        clearCopBusy();
        if (wrapTable) hostEl.innerHTML = '<p class="px-4 py-2">Henüz çöp kaydı yok.</p>';
        else hostEl.innerHTML = '<tr><td colspan="5" class="px-4 py-2">Henüz çöp kaydı yok.</td></tr>';
        clearCopTfoot();
        return;
      }
      var fideIds = [];
      var seen = {};
      rows.forEach(function (r) {
        var fid = r.fide_id;
        if (fid != null && !seen[fid]) { seen[fid] = true; fideIds.push(fid); }
      });
      function fillCopRows(stokMap) {
        clearCopBusy();
        var visibleRows = filterRowsByRelatedEkimCutoff(rows, stokMap);
        if (visibleRows.length === 0) {
          var copEmptyMsg = relatedRowsHiddenByEkimCutoff(rows, stokMap)
            ? '1 Haziran 2026 öncesi çöp kayıtları gizli. Göstermek için «1 Haz. 2026 öncesini göster» kutusunu işaretleyin.'
            : 'Henüz çöp kaydı yok.';
          if (wrapTable) hostEl.innerHTML = '<p class="px-4 py-2">' + copEmptyMsg + '</p>';
          else hostEl.innerHTML = '<tr><td colspan="5" class="px-4 py-2">' + copEmptyMsg + '</td></tr>';
          clearCopTfoot();
          return;
        }
        var toplam = visibleRows.reduce(function (s, r) {
          var n = r.miktar != null ? Number(r.miktar) : 0;
          return s + (isNaN(n) ? 0 : n);
        }, 0);
        var inner = visibleRows.map(function (r) {
          var info = stokMap[r.fide_id];
          var cesit = (info && info.cesit ? info.cesit : '—').replace(/</g, '&lt;');
          if (info && info.deleted_at) cesit += ' <span class="kargo-badge">silindi</span>';
          var ekimStr = info && info.ekim_tarihi ? formatDate(String(info.ekim_tarihi)) : '—';
          var t = r.created_at || r.tarih || r.inserted_at;
          var tarihStr = t ? formatDate(String(t)) : '—';
          var copId = String(r.id || '').replace(/"/g, '');
          var fid = String(r.fide_id || '').replace(/"/g, '');
          var mNum = r.miktar != null ? Number(r.miktar) : 0;
          if (isNaN(mNum)) mNum = 0;
          var act = '<button type="button" class="btn-degistir row-act btn-cop-kaydi-degistir" data-cop-id="' + copId + '" data-fide-id="' + fid + '" data-miktar="' + mNum + '">Değiştir</button>' +
            ' <button type="button" class="btn-hareket-cop-geri-al row-act" data-cop-id="' + copId + '" data-fide-id="' + fid + '" data-miktar="' + mNum + '">Geri al</button>';
          return '<tr><td class="px-4 py-2">' + tarihStr + '</td><td class="px-4 py-2">' + cesit + '</td><td class="px-4 py-2">' + ekimStr + '</td><td class="px-4 py-2">' + formatNum(r.miktar) + '</td><td class="px-4 py-2">' + act + '</td></tr>';
        }).join('');
        var footRow = '<tr><td colspan="3" class="px-4 py-2" style="text-align:right;font-weight:700;">Toplam</td><td class="px-4 py-2" style="font-weight:700;">' + formatNum(toplam) + '</td><td class="px-4 py-2"></td></tr>';
        if (wrapTable) {
          hostEl.innerHTML = '<table class="panel-table"><thead><tr><th>Tarih</th><th>Çeşit</th><th>Ekim tarihi</th><th>Atılan miktar</th><th>İşlemler</th></tr></thead><tbody>' + inner + '</tbody><tfoot>' + footRow + '</tfoot></table>';
        } else {
          hostEl.innerHTML = inner;
          if (copTfoot) copTfoot.innerHTML = footRow;
        }
      }
      if (fideIds.length === 0) {
        fillCopRows({});
        return;
      }
      supabase.from('fide_stok').select('id, cesit, ekim_tarihi, deleted_at').in('id', fideIds).then(function (r2) {
        var stokMap = {};
        (r2.data || []).forEach(function (f) {
          stokMap[f.id] = { cesit: canonicalizeCesitAd(f.cesit) || '—', ekim_tarihi: f.ekim_tarihi, deleted_at: f.deleted_at || null };
        });
        fillCopRows(stokMap);
      });
    });
  }

  function loadCop() {
    var tbody = document.getElementById('cop-tbody');
    loadCopInto(tbody, false);
  }

  function openModalCopKaydi() {
    var modal = document.getElementById('modal-cop-kaydi');
    var body = document.getElementById('modal-cop-kaydi-body');
    if (!modal || !body) return;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    loadCopInto(body, true);
  }

  function closeModalCopKaydi() {
    var modal = document.getElementById('modal-cop-kaydi');
    if (modal) {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    }
  }

  function refreshCopKaydiModalIfOpen() {
    var m = document.getElementById('modal-cop-kaydi');
    var b = document.getElementById('modal-cop-kaydi-body');
    if (m && b && m.classList.contains('open')) loadCopInto(b, true);
  }

  var modalStokHareketler = document.getElementById('modal-stok-hareketler');
  var modalStokHareketlerBody = document.getElementById('modal-stok-hareketler-body');
  var modalStokHareketlerTitle = document.getElementById('modal-stok-hareketler-title');
  var stokHareketlerFideId = null;

  function openModalStokHareketler(fideId) {
    if (!modalStokHareketler || !modalStokHareketlerBody) return;
    stokHareketlerFideId = fideId;
    var r = stok.find(function (x) { return String(x.id) === String(fideId); });
    var baslik = (r && r.cesit) ? (r.cesit + ' – ' + formatDate(r.ekim_tarihi)) : 'Hareketler';
    if (modalStokHareketlerTitle) modalStokHareketlerTitle.textContent = baslik;
    modalStokHareketlerBody.innerHTML = renderStokHareketlerSkeleton();
    modalStokHareketlerBody.setAttribute('aria-busy', 'true');
    modalStokHareketler.classList.add('open');
    modalStokHareketler.setAttribute('aria-hidden', 'false');
    if (!supabase) {
      modalStokHareketlerBody.removeAttribute('aria-busy');
      modalStokHareketlerBody.innerHTML = '<p class="px-4 py-2">Bağlantı yok.</p>';
      return;
    }
    Promise.all([
      supabase.from('satislar').select('id, miktar, musteri_adi, satis_tarihi, teslim_edildi_tarihi, teslim_edilen_miktar, notlar').eq('fide_id', fideId).order('satis_tarihi', { ascending: false }),
      supabase.from('cop_kayitlari').select('id, miktar, created_at, tarih, fide_id').eq('fide_id', fideId).order('id', { ascending: false }),
      supabase.from('extra_aktar_hareketleri').select('id, miktar, tip, kaynak_fide_id, hedef_fide_id, created_at').eq('kaynak_fide_id', fideId).order('created_at', { ascending: false }),
      supabase.from('extra_aktar_hareketleri').select('id, miktar, tip, kaynak_fide_id, hedef_fide_id, created_at').eq('hedef_fide_id', fideId).order('created_at', { ascending: false })
    ]).then(function (results) {
      var satisRes = results[0];
      var copRes = results[1];
      var gidenRes = results[2];
      var gelenRes = results[3];
      var satisList = (satisRes.data && satisRes.data.slice()) || [];
      var copList = (copRes.data && copRes.data.slice()) || [];
      var gidenList = (!gidenRes.error && gidenRes.data && gidenRes.data.slice()) || [];
      var gelenList = (!gelenRes.error && gelenRes.data && gelenRes.data.slice()) || [];
      var toplamSatis = satisList.reduce(function (s, x) {
        var n = x.miktar != null ? Number(x.miktar) : 0;
        return s + (isNaN(n) ? 0 : n);
      }, 0);
      var toplamCop = copList.reduce(function (s, x) {
        var n = x.miktar != null ? Number(x.miktar) : 0;
        return s + (isNaN(n) ? 0 : n);
      }, 0);
      function toplamMiktar(list) {
        return list.reduce(function (s, x) {
          var n = x.miktar != null ? Number(x.miktar) : 0;
          return s + (isNaN(n) ? 0 : n);
        }, 0);
      }
      var sonrakineRows = gidenList.filter(function (x) { return x.tip === 'sonrakine'; });
      var oncekineRows = gidenList.filter(function (x) { return x.tip === 'oncekine'; });
      var gelenOncekidenRows = gelenList.filter(function (x) { return x.tip === 'sonrakine'; });
      var gelenSonrakindenRows = gelenList.filter(function (x) { return x.tip === 'oncekine'; });
      var ilgiliSeen = {};
      gidenList.concat(gelenList).forEach(function (x) {
        if (x.hedef_fide_id) ilgiliSeen[String(x.hedef_fide_id)] = true;
        if (x.kaynak_fide_id) ilgiliSeen[String(x.kaynak_fide_id)] = true;
      });
      var ilgiliIds = Object.keys(ilgiliSeen);

      function stokHareketEtiket(map, hid) {
        var row = map[hid];
        if (!row) return '—';
        var c = (row.cesit || '—').replace(/</g, '&lt;');
        return formatDate(row.ekim_tarihi) + ' · ' + c;
      }

      function aktarHareketTable(rows, toplam, map, otherIdKey, colTitle) {
        var footCell = ' class="px-4 py-2" style="font-weight:700;"';
        if (!rows.length) {
          return '<p class="px-4 py-2" style="margin-bottom:1rem;color:#64748b;">Kayıt yok · Toplam ' + formatNum(0) + '</p>';
        }
        var html = '<table class="panel-table" style="margin-bottom:1rem;"><thead><tr><th>Tarih</th><th>' + colTitle + '</th><th>Miktar</th><th>İşlem</th></tr></thead><tbody>';
        rows.forEach(function (x) {
          var t = x.created_at ? formatDate(String(x.created_at)) : '—';
          var otherId = String(x[otherIdKey] || '');
          var hid = String(x.hedef_fide_id || '').replace(/"/g, '');
          var kid = String(x.kaynak_fide_id || '').replace(/"/g, '');
          var aid = String(x.id || '').replace(/"/g, '');
          var tip = String(x.tip || '').replace(/"/g, '');
          var mNum = x.miktar != null ? Number(x.miktar) : 0;
          if (isNaN(mNum)) mNum = 0;
          html += '<tr><td class="px-4 py-2">' + t + '</td><td class="px-4 py-2">' + stokHareketEtiket(map, otherId) +
            '</td><td class="px-4 py-2">' + formatNum(x.miktar) +
            '</td><td class="px-4 py-2"><button type="button" class="btn-aktar-geri-al" data-aktar-id="' + aid +
            '" data-kaynak-id="' + kid + '" data-hedef-id="' + hid + '" data-miktar="' + mNum + '" data-tip="' + tip + '">Geri al</button></td></tr>';
        });
        html += '</tbody><tfoot><tr><td colspan="2"' + footCell + '>Toplam</td><td' + footCell + '>' + formatNum(toplam) + '</td><td class="px-4 py-2"></td></tr></tfoot></table>';
        return html;
      }

      function buildHtml(stokMap) {
        var parts = [];
        var footCell = ' class="px-4 py-2" style="font-weight:700;"';
        parts.push('<p class="px-4 py-2" style="font-weight:700; margin-bottom:0.5rem;">Satılan</p>');
        if (satisList.length > 0) {
          parts.push('<table class="panel-table" style="margin-bottom:1rem;"><thead><tr><th>Tarih</th><th>Müşteri</th><th>Miktar</th><th>Notlar</th><th>İşlem</th></tr></thead><tbody>');
          satisList.forEach(function (x) {
            var tarih = formatDate(x.satis_tarihi);
            var musteri = (x.musteri_adi || '—').replace(/</g, '&lt;');
            var notStr = (x.notlar || '—').replace(/</g, '&lt;');
            var sid = String(x.id || '').replace(/"/g, '');
            var del = x.teslim_edilen_miktar != null ? Number(x.teslim_edilen_miktar) : 0;
            if (isNaN(del)) del = 0;
            var total = x.miktar != null ? Number(x.miktar) : 0;
            if (isNaN(total)) total = 0;
            var remaining = total - del;
            var delivered = del > 0 || !!x.teslim_edildi_tarihi;
            var iptalBtn = delivered
              ? '<button type="button" class="btn-hareket-satis-iptal" disabled title="Önce teslimi geri alın">Satış iptal</button>'
              : '<button type="button" class="btn-hareket-satis-iptal" data-satis-id="' + sid + '">Satış iptal</button>';
            var kapatBtn = (remaining > 0 && del > 0)
              ? ' <button type="button" class="btn-siparis-kapandi" data-satis-id="' + sid + '">Kapandı</button>'
              : '';
            parts.push('<tr><td class="px-4 py-2">' + tarih + '</td><td class="px-4 py-2">' + musteri + '</td><td class="px-4 py-2">' + formatNum(x.miktar) + '</td><td class="px-4 py-2">' + notStr + '</td><td class="px-4 py-2">' + iptalBtn + kapatBtn + '</td></tr>');
          });
          parts.push('</tbody><tfoot><tr><td colspan="2"' + footCell + '>Toplam</td><td' + footCell + '>' + formatNum(toplamSatis) + '</td><td class="px-4 py-2"></td><td class="px-4 py-2"></td></tr></tfoot></table>');
        } else {
          parts.push('<p class="px-4 py-2" style="margin-bottom:1rem;color:#64748b;">Kayıt yok · Toplam ' + formatNum(0) + '</p>');
        }
        parts.push('<p class="px-4 py-2" style="font-weight:700; margin-bottom:0.5rem;">Çöpe atılan</p>');
        if (copList.length > 0) {
          parts.push('<table class="panel-table" style="margin-bottom:1rem;"><thead><tr><th>Tarih</th><th>Miktar</th><th>İşlem</th></tr></thead><tbody>');
          copList.forEach(function (x) {
            var t = x.created_at || x.tarih;
            var tarih = t ? formatDate(String(t)) : '—';
            var cid = String(x.id || '').replace(/"/g, '');
            var fid = String(x.fide_id || fideId || '').replace(/"/g, '');
            var mNum = x.miktar != null ? Number(x.miktar) : 0;
            if (isNaN(mNum)) mNum = 0;
            parts.push(
              '<tr><td class="px-4 py-2">' + tarih + '</td><td class="px-4 py-2">' + formatNum(x.miktar) +
              '</td><td class="px-4 py-2"><button type="button" class="btn-hareket-cop-geri-al" data-cop-id="' + cid +
              '" data-fide-id="' + fid + '" data-miktar="' + mNum + '">Geri al</button></td></tr>'
            );
          });
          parts.push('</tbody><tfoot><tr><td' + footCell + '>Toplam</td><td' + footCell + '>' + formatNum(toplamCop) + '</td><td class="px-4 py-2"></td></tr></tfoot></table>');
        } else {
          parts.push('<p class="px-4 py-2" style="margin-bottom:1rem;color:#64748b;">Kayıt yok · Toplam ' + formatNum(0) + '</p>');
        }
        parts.push('<p class="px-4 py-2" style="font-weight:700; margin-bottom:0.5rem;">Sonrakine aktarılan</p>');
        parts.push(aktarHareketTable(sonrakineRows, toplamMiktar(sonrakineRows), stokMap, 'hedef_fide_id', 'Hedef (ekim · çeşit)'));
        parts.push('<p class="px-4 py-2" style="font-weight:700; margin-bottom:0.5rem;">Öncekine aktarılan</p>');
        parts.push(aktarHareketTable(oncekineRows, toplamMiktar(oncekineRows), stokMap, 'hedef_fide_id', 'Hedef (ekim · çeşit)'));
        parts.push('<p class="px-4 py-2" style="font-weight:700; margin-bottom:0.5rem;">Öncekiden gelen</p>');
        parts.push(aktarHareketTable(gelenOncekidenRows, toplamMiktar(gelenOncekidenRows), stokMap, 'kaynak_fide_id', 'Kaynak (ekim · çeşit)'));
        parts.push('<p class="px-4 py-2" style="font-weight:700; margin-bottom:0.5rem;">Sonrakinden gelen</p>');
        parts.push(aktarHareketTable(gelenSonrakindenRows, toplamMiktar(gelenSonrakindenRows), stokMap, 'kaynak_fide_id', 'Kaynak (ekim · çeşit)'));
        if (gidenRes.error || gelenRes.error) {
          parts.push('<p class="px-4 py-2" style="color:#b45309; font-size:0.9rem;">Aktarım kayıtları okunamadı. Supabase’de <code>extra_aktar_hareketleri</code> tablosunu oluşturduğunuzdan emin olun (SUPABASE_SETUP.md 1.4).</p>');
        }
        modalStokHareketlerBody.removeAttribute('aria-busy');
        modalStokHareketlerBody.innerHTML = parts.join('');
      }

      if (ilgiliIds.length === 0) {
        buildHtml({});
        return;
      }
      supabase.from('fide_stok').select('id, cesit, ekim_tarihi').in('id', ilgiliIds).then(function (rH) {
        var stokMap = {};
        (rH.data || []).forEach(function (row) {
          if (row) row.cesit = canonicalizeCesitAd(row.cesit) || row.cesit;
          stokMap[String(row.id)] = row;
        });
        buildHtml(stokMap);
      }).catch(function () { buildHtml({}); });
    }).catch(function () {
      modalStokHareketlerBody.removeAttribute('aria-busy');
      modalStokHareketlerBody.innerHTML = '<p class="px-4 py-2">Yüklenemedi.</p>';
    });
  }

  function closeModalStokHareketler() {
    stokHareketlerFideId = null;
    if (modalStokHareketler) {
      modalStokHareketler.classList.remove('open');
      modalStokHareketler.setAttribute('aria-hidden', 'true');
    }
  }

  function refreshStokHareketlerIfOpen() {
    if (stokHareketlerFideId) openModalStokHareketler(stokHareketlerFideId);
  }

  function iptalSatisById(satisId, done) {
    if (!satisId || !supabase) return;
    supabase.from('satislar').select('fide_id, miktar, musteri_adi, teslim_tarihi, kargo, notlar, teslim_edildi_tarihi, teslim_edilen_miktar').eq('id', satisId).maybeSingle().then(function (res) {
      if (res.error) {
        openModalUyari('Satış okunamadı: ' + supabaseErrorMsg(res.error));
        return;
      }
      var s = res.data || {};
      if (!res.data) {
        openModalUyari('Satış bulunamadı.');
        return;
      }
      var del = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : 0;
      if (isNaN(del)) del = 0;
      if (del > 0 || s.teslim_edildi_tarihi) {
        openModalUyari('Bu satış kısmen veya tamamen teslim edilmiş. Önce Teslim Edilenler’den teslimi geri alın.');
        return;
      }
      openModalOnay('Bu satışı iptal etmek istediğinize emin misiniz?', function () {
        var fideId = s.fide_id || null;
        var miktar = (s.miktar != null) ? Number(s.miktar) : 0;
        var musteri = s.musteri_adi || '—';
        supabase.from('satislar').delete().eq('id', satisId).then(function (delRes) {
          if (delRes.error) {
            openModalUyari('Satış kaydı silinemedi: ' + (delRes.error.message || 'Yetki hatası olabilir.'));
            return;
          }
          function bitti(extraOnce, extraSonra) {
            logIslem('Satış iptal', joinLogDetay([
              stokLogLabel(fideId),
              musteri,
              logOk(extraOnce, extraSonra)
            ]));
            loadStok();
            refreshKimeSatildiList();
            refreshStokHareketlerIfOpen();
            refreshTeslimModalIfOpen();
            if (done) done();
          }
          if (fideId && miktar > 0) {
            supabase.from('fide_stok').select('extra_fide').eq('id', fideId).maybeSingle().then(function (r2) {
              var extra = (r2.data && r2.data.extra_fide != null ? Number(r2.data.extra_fide) : 0);
              if (isNaN(extra)) extra = 0;
              supabase.from('fide_stok').update({ extra_fide: extra + miktar }).eq('id', fideId).then(function () {
                bitti(extra, extra + miktar);
              });
            });
          } else {
            bitti(0, 0);
          }
        });
      }, { confirmText: 'İptal et', cancelText: 'Vazgeç' });
    });
  }

  function kapatSiparisById(satisId) {
    if (!satisId || !supabase) return;
    supabase.from('satislar').select('fide_id, miktar, teslim_edilen_miktar, teslim_edildi_tarihi, musteri_adi, teslim_tarihi, notlar').eq('id', satisId).maybeSingle().then(function (res) {
      if (res.error || !res.data) {
        openModalUyari('Satış bulunamadı.');
        return;
      }
      var s = res.data;
      var total = s.miktar != null ? Number(s.miktar) : 0;
      var del = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : 0;
      if (isNaN(total)) total = 0;
      if (isNaN(del)) del = 0;
      total = Math.floor(total);
      del = Math.floor(del);
      var kalan = total - del;
      if (del < 1) {
        openModalUyari('Henüz teslim yok. Tüm siparişi düşürmek için Satış iptal kullanın.');
        return;
      }
      if (kalan < 1) {
        openModalUyari('Kapanacak kalan adet yok.');
        return;
      }
      openModalOnay(
        'Kalan ' + formatNum(kalan) + ' extra’ya döner. Teslim edilen ' + formatNum(del) + ' teslim edilenlerde kalır. Sipariş kapanır.',
        function () {
          var notEski = String(s.notlar || '').trim();
          var notEk = 'Kapandı: ' + formatNum(kalan) + ' extra’ya döndü';
          var notlar = notEski ? (notEski + ' · ' + notEk) : notEk;
          if (notlar.length > 800) notlar = notlar.slice(0, 800);
          var payload = {
            miktar: del,
            teslim_edilen_miktar: del,
            teslim_edildi_tarihi: s.teslim_edildi_tarihi || new Date().toISOString(),
            notlar: notlar
          };
          supabase.from('satislar').update(payload).eq('id', satisId).then(function (up) {
            if (up.error) {
              openModalUyari('Sipariş kapatılamadı: ' + (up.error.message || ''));
              return;
            }
            function afterExtra(extraOnce, extraSonra) {
              logIslem('Sipariş kapandı', joinLogDetay([
                stokLogLabel(s.fide_id),
                s.musteri_adi || '—',
                logOk(extraOnce, extraSonra),
                logOk(total, del)
              ]));
              loadStok();
              refreshKimeSatildiList();
              refreshStokHareketlerIfOpen();
              refreshTeslimModalIfOpen();
              refreshTeslimEdilenlerModalIfOpen();
            }
            if (s.fide_id && kalan > 0) {
              supabase.from('fide_stok').select('extra_fide').eq('id', s.fide_id).maybeSingle().then(function (r2) {
                var extra = (r2.data && r2.data.extra_fide != null ? Number(r2.data.extra_fide) : 0);
                if (isNaN(extra)) extra = 0;
                supabase.from('fide_stok').update({ extra_fide: extra + kalan }).eq('id', s.fide_id).then(function () {
                  afterExtra(extra, extra + kalan);
                });
              });
            } else {
              afterExtra(0, 0);
            }
          });
        },
        { confirmText: 'Siparişi kapat' }
      );
    });
  }

  function geriAlCopKaydi(copId, fideId, miktar, done) {
    if (!copId || !fideId || !supabase) return;
    var m = Number(miktar);
    if (isNaN(m) || m < 1) m = 0;
    openModalOnay('Bu çöp kaydı geri alınacak. Atılan miktar extra fideye eklenecek. Emin misiniz?', function () {
      supabase.from('cop_kayitlari').delete().eq('id', copId).then(function (del) {
        if (del.error) {
          openModalUyari('Geri alınamadı: kayıt bağımlılığı olabilir.');
          return;
        }
        return supabase.from('fide_stok').select('extra_fide').eq('id', fideId).maybeSingle().then(function (r) {
          var extra = (r.data && r.data.extra_fide != null ? Number(r.data.extra_fide) : 0);
          if (isNaN(extra)) extra = 0;
          return supabase.from('fide_stok').update({ extra_fide: extra + m }).eq('id', fideId).then(function (u) {
            if (u.error) openModalUyari('Stok güncellenemedi.');
            logIslem('Çöp geri al', joinLogDetay([
              stokLogLabel(fideId),
              logOk(extra, extra + m)
            ]));
            loadStok();
            loadCop();
            refreshCopKaydiModalIfOpen();
            refreshStokHareketlerIfOpen();
            if (done) done();
          });
        });
      });
    }, { confirmText: 'Geri al', cancelText: 'Vazgeç' });
  }

  function geriAlAktarHareket(aktarId, hedefId, miktar, tip, kaynakId) {
    kaynakId = kaynakId || stokHareketlerFideId;
    if (!supabase || !aktarId || !hedefId || !kaynakId) return;
    var m = Number(miktar);
    if (isNaN(m) || m < 1) {
      openModalUyari('Geçersiz aktarım miktarı.');
      return;
    }
    var tipLabel = tip === 'oncekine' ? 'Öncekine aktarım' : 'Sonrakine aktarım';
    openModalOnay(tipLabel + ' geri alınacak (' + formatNum(m) + ' extra fide). Emin misiniz?', function () {
      Promise.all([
        supabase.from('fide_stok').select('id, extra_fide, cesit, ekim_tarihi, ekim_no').eq('id', kaynakId).maybeSingle(),
        supabase.from('fide_stok').select('id, extra_fide, cesit, ekim_tarihi').eq('id', hedefId).maybeSingle()
      ]).then(function (rows) {
        var kaynak = rows[0] && rows[0].data;
        var hedef = rows[1] && rows[1].data;
        if (!kaynak || !hedef) {
          openModalUyari('Stok kayıtları bulunamadı.');
          return;
        }
        var kaynakExtra = kaynak.extra_fide != null ? Number(kaynak.extra_fide) : 0;
        var hedefExtra = hedef.extra_fide != null ? Number(hedef.extra_fide) : 0;
        if (isNaN(kaynakExtra)) kaynakExtra = 0;
        if (isNaN(hedefExtra)) hedefExtra = 0;
        if (hedefExtra < m) {
          openModalUyari('Hedef stokta yeterli extra fide yok (mevcut: ' + formatNum(hedefExtra) + ', gerekli: ' + formatNum(m) + ').');
          return;
        }
        return supabase.from('fide_stok').update({ extra_fide: hedefExtra - m }).eq('id', hedefId).then(function (a) {
          if (a.error) {
            openModalUyari('Geri alınamadı: ' + supabaseErrorMsg(a.error));
            return;
          }
          return supabase.from('fide_stok').update({ extra_fide: kaynakExtra + m }).eq('id', kaynakId).then(function (b) {
            if (b.error) {
              return supabase.from('fide_stok').update({ extra_fide: hedefExtra }).eq('id', hedefId).then(function () {
                openModalUyari('Geri alınamadı. Hedef stok eski haline getirildi.');
                loadStok();
              });
            }
            return supabase.from('extra_aktar_hareketleri').delete().eq('id', aktarId).then(function (d) {
              if (d.error) {
                openModalUyari('Stoklar düzeltildi ama aktarım kaydı silinemedi. Supabase’de delete politikasını ekleyin (meldus/sql/extra_aktar_delete_policy.sql).');
              } else {
                logIslem('Aktarım geri al', joinLogDetay([
                  stokLogLabel(kaynak),
                  tipLabel,
                  logOk(kaynakExtra, kaynakExtra + m),
                  logOk(hedefExtra, hedefExtra - m)
                ]));
              }
              loadStok();
              if (stokHareketlerFideId) openModalStokHareketler(stokHareketlerFideId);
            });
          });
        });
      });
    }, { confirmText: 'Geri al' });
  }

  if (modalStokHareketlerBody) {
    modalStokHareketlerBody.addEventListener('click', function (e) {
      var btnAktar = e.target.closest('.btn-aktar-geri-al');
      if (btnAktar) {
        e.preventDefault();
        e.stopPropagation();
        geriAlAktarHareket(
          btnAktar.getAttribute('data-aktar-id'),
          btnAktar.getAttribute('data-hedef-id'),
          btnAktar.getAttribute('data-miktar'),
          btnAktar.getAttribute('data-tip'),
          btnAktar.getAttribute('data-kaynak-id')
        );
        return;
      }
      var btnIptal = e.target.closest('.btn-hareket-satis-iptal');
      if (btnIptal) {
        e.preventDefault();
        e.stopPropagation();
        if (btnIptal.disabled) {
          openModalUyari('Bu satış teslim edilmiş. Önce Teslim Edilenler’den teslimi geri alın.');
          return;
        }
        var satisId = (btnIptal.getAttribute('data-satis-id') || '').trim();
        if (satisId) iptalSatisById(satisId);
        return;
      }
      var btnKapat = e.target.closest('.btn-siparis-kapandi');
      if (btnKapat) {
        e.preventDefault();
        e.stopPropagation();
        var kapatSid = (btnKapat.getAttribute('data-satis-id') || '').trim();
        if (kapatSid) kapatSiparisById(kapatSid);
        return;
      }
      var btnCopGeri = e.target.closest('.btn-hareket-cop-geri-al');
      if (btnCopGeri) {
        e.preventDefault();
        e.stopPropagation();
        geriAlCopKaydi(
          btnCopGeri.getAttribute('data-cop-id'),
          btnCopGeri.getAttribute('data-fide-id'),
          btnCopGeri.getAttribute('data-miktar')
        );
      }
    });
  }

  document.querySelectorAll('[data-modal-close="stok-hareketler"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalStokHareketler);
  });

  function renderStok() {
    var tbody = document.getElementById('stok-tbody');
    if (!tbody) return;
    if (!stokLoadedOnce) return;
    try { hiddenRowIds = JSON.parse(localStorage.getItem('meldus_hidden_row_ids') || '{}'); } catch (e) {}
    renderCesitFilters();
    fillStokDateFilterSelects();
    tbody.removeAttribute('aria-busy');
    var list = getStokListForView();
    var topEl = document.getElementById('stok-extra-fide-toplam');
    var topEkilenEl = document.getElementById('stok-ekilen-toplam');
    if (list.length === 0) {
      if (topEl) topEl.textContent = formatNum(0);
      if (topEkilenEl) topEkilenEl.textContent = formatNum(0);
      var emptyMsg = tableSearchQuery
        ? 'Arama ile eşleşen kayıt yok.'
        : ((quickFilterEkim.length || quickFilterTeslim.length)
          ? 'Bu tarih filtresine uyan kayıt yok.'
          : (quickFilterCesit.length
            ? 'Bu çeşit filtresine uyan kayıt yok.'
            : (!showEkimBeforeCutoff && stok.some(isEkimBeforeCutoff)
              ? '1 Haziran 2026 öncesi kayıtlar gizli. Göstermek için «1 Haz. 2026 öncesini göster» kutusunu işaretleyin.'
              : 'Henüz kayıt yok. Yeni kayıt ekleyin.')));
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state px-4 py-8">' + emptyMsg + '</td></tr>';
      return;
    }
    var hideLowExtra = !!(document.getElementById('hide-low-extra') && document.getElementById('hide-low-extra').checked);
    var toplamExtra = list.reduce(function (sum, r) {
      var n = extraGoster(r);
      if (isNaN(n)) return sum;
      if (hideLowExtra && n > 0 && n <= 10000) return sum;
      return sum + n;
    }, 0);
    var toplamEkilen = list.reduce(function (sum, r) {
      var n = r.ekilen_miktar != null ? Number(r.ekilen_miktar) : 0;
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    if (topEl) topEl.textContent = formatNum(toplamExtra);
    if (topEkilenEl) topEkilenEl.textContent = formatNum(toplamEkilen);
    tbody.innerHTML = list.map(function (r) {
      var id = r.id || '';
      var extraFide = extraGoster(r);
      var hidden = !tableSearchQuery && (hiddenRowIds[id] || (isNaN(extraFide) ? false : extraFide === 0));
      var lowExtra = !isNaN(extraFide) && extraFide > 0 && extraFide <= 10000;
      var sel = selectedStokIds[id];
      var cesitCls = stokRowCesitClass(r.cesit);
      var trClasses = [];
      if (hidden) trClasses.push('row-hidden');
      if (lowExtra) trClasses.push('row-low-extra');
      if (cesitCls) trClasses.push(cesitCls);
      var trClassAttr = trClasses.length ? ' class="' + trClasses.join(' ') + '"' : '';
      return '<tr data-id="' + id + '"' + trClassAttr + '>' +
        '<td class="px-4 py-2 col-cesit" title="Yetiştirme kartı">' + (r.cesit || '—').replace(/</g, '&lt;') + '</td>' +
        '<td class="px-4 py-2">' + formatDate(r.ekim_tarihi) + '</td>' +
        '<td class="px-4 py-2 col-ekim-no">' + formatEkimNo(r.ekim_no) + '</td>' +
        '<td class="px-4 py-2">' + formatDate(r.teslim_tarihi) + '</td>' +
        '<td class="px-4 py-2 col-fide-qty">' + formatNum(r.ekilen_miktar) + '</td>' +
        '<td class="px-4 py-2 col-fide-qty col-extra-fide"><div class="extra-fide-cell"><span class="extra-fide-sayi">' + formatNum(extraFide) + '</span><span class="extra-kaynak ' + (hasCikanFide(r) ? 'cimlenme' : 'ekim') + '">' +
          (hasCikanFide(r) ? 'Çimlenme' : 'Ekim') + '</span></div></td>' +
        '<td class="px-4 py-2 col-adres">' + formatStokAdres(r.adres) + '</td>' +
        '<td class="px-4 py-2"><button type="button" class="btn-sat row-act" data-id="' + id + '">Sat</button> <button type="button" class="btn-kime-satildi row-act" data-id="' + id + '">Kime satıldı</button> <button type="button" class="btn-aktar row-act" data-id="' + id + '">Sonrakine aktar</button> <button type="button" class="btn-onceki-aktar row-act" data-id="' + id + '">Öncekine aktar</button> <button type="button" class="btn-cope-at row-act" data-id="' + id + '">Çöpe at</button> <button type="button" class="btn-degistir row-act" data-id="' + id + '">Değiştir</button> <button type="button" class="btn-gizle row-act" data-id="' + id + '">' + (hidden ? 'Göster' : 'Gizle') + '</button> <button type="button" class="btn-sil" data-id="' + id + '">Sil</button> <button type="button" class="btn-hareketler row-act" data-id="' + id + '"' + (hasStokHareket(id) ? '' : ' disabled title="Henüz hareket yok"') + '>Hareketler</button></td>' +
        '<td class="td-sec"><input type="checkbox" class="row-select" data-id="' + id + '"' + (sel ? ' checked' : '') + ' aria-label="Seç" /></td></tr>';
    }).join('');

    tbody.querySelectorAll('.btn-gizle').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        var tr = btn.closest('tr');
        if (hiddenRowIds[id]) {
          delete hiddenRowIds[id];
          if (tr) tr.classList.remove('row-hidden');
        } else {
          hiddenRowIds[id] = true;
          if (tr) tr.classList.add('row-hidden');
        }
        try { localStorage.setItem('meldus_hidden_row_ids', JSON.stringify(hiddenRowIds)); } catch (e) {}
        renderCesitFilters();
        fillStokDateFilterSelects();
      });
    });
    tbody.querySelectorAll('.row-select').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var id = cb.getAttribute('data-id');
        selectedStokIds[id] = cb.checked;
        updateSecilenInfo();
      });
    });

    var selectAll = document.getElementById('stok-select-all');
    if (selectAll) {
      selectAll.onclick = function () {
        var checked = this.checked;
        tbody.querySelectorAll('.row-select').forEach(function (cb) {
          cb.checked = checked;
          selectedStokIds[cb.getAttribute('data-id')] = checked;
        });
        updateSecilenInfo();
      };
    }
    updateSecilenInfo();
  }

  function updateSecilenInfo() {
    var ids = Object.keys(selectedStokIds).filter(function (id) { return selectedStokIds[id]; });
    var n = ids.length;
    var info = document.getElementById('stok-secilen-info');
    var countEl = document.getElementById('stok-secilen-count');
    var btnToplu = document.getElementById('btn-toplu-sil');
    if (info) info.style.display = n ? 'table-row' : 'none';
    if (countEl) countEl.textContent = n;
    if (btnToplu) btnToplu.disabled = n === 0;
  }

  function topluSil() {
    var btnToplu = document.getElementById('btn-toplu-sil');
    var ids = Object.keys(selectedStokIds).filter(function (id) { return selectedStokIds[id]; });
    if (ids.length === 0) return;
    if (!supabase) return;
    var hareketIds = ids.filter(function (id) { return hasStokHareket(id); });
    var msg = hareketIds.length
      ? (hareketIds.length + ' satırda hareket var, yine de silmek istiyor musunuz?')
      : (ids.length + ' kayıt silinecek (geri alınabilir). Emin misiniz?');
    withNoOpenTeslimSatis(ids, function () {
    openModalOnay(msg, function () {
      var unlock = submitLock(btnToplu);
      softDeleteStokByIds(ids, function (res) {
        try {
          if (!res.error) {
            ids.forEach(function (id) { delete selectedStokIds[id]; });
            var extraToplam = 0;
            ids.forEach(function (id) {
              var row = stok.find(function (x) { return String(x.id) === String(id); });
              if (row && row.extra_fide != null && !isNaN(Number(row.extra_fide))) extraToplam += Number(row.extra_fide);
            });
            var ozet = ids.slice(0, 8).map(function (id) {
              return stokLogLabel(id) || ('id ' + id);
            }).join('; ');
            if (ids.length > 8) ozet += ' …';
            logIslem('Toplu silme', joinLogDetay([ozet, logOk(extraToplam, 0)]));
            refreshSilinenlerModalIfOpen();
            loadStok();
          } else {
            var msg = (res.error && res.error.message) ? res.error.message : 'Silme yapılamadı.';
            if (/deleted_at/i.test(msg)) {
              openModalUyari('Silme için deleted_at kolonu gerekir. Supabase’de meldus/sql/fide_stok_soft_delete.sql çalıştırın.');
            } else {
              openModalUyari('Silinemedi: ' + msg);
            }
          }
        } finally {
          unlock();
        }
      });
    }, { confirmText: 'Sil' });
    });
  }

  function openModalYeniKayit() {
    if (modalYeni) {
      if (yeniEkim) yeniEkim.value = new Date().toISOString().slice(0, 10);
      if (yeniEkimNo) yeniEkimNo.value = '';
      if (yeniCesit) { yeniCesit.value = ''; cesitAutocompletePrevLen = 0; }
      if (yeniGun) yeniGun.value = '';
      yeniGunAutoKey = '';
      if (yeniMiktar) yeniMiktar.value = '';
      updateCesitDatalists();
      modalYeni.classList.add('open');
      modalYeni.setAttribute('aria-hidden', 'false');
      if (yeniCesit) yeniCesit.focus();
      fillYeniGunSayisi();
      updateYeniGunLabel();
      startYeniGunWatch();
    }
  }

  function closeModalYeniKayit() {
    stopYeniGunWatch();
    if (modalYeni) {
      modalYeni.classList.remove('open');
      modalYeni.setAttribute('aria-hidden', 'true');
    }
  }

  if (btnYeniKayit) btnYeniKayit.addEventListener('click', openModalYeniKayit);

  document.querySelectorAll('[data-modal-close="yeni-kayit"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalYeniKayit);
  });
  if (yeniCesit && cesitDatalist) {
    yeniCesit.addEventListener('input', function (ev) {
      excelCompleteCesitInput(yeniCesit, ev);
      cesitAutocompletePrevLen = excelTypedValue(yeniCesit).length;
      fillYeniGunSayisi();
    });
    yeniCesit.addEventListener('change', fillYeniGunSayisi);
    yeniCesit.addEventListener('blur', fillYeniGunSayisi);
  }
  if (yeniEkim) {
    yeniEkim.addEventListener('change', fillYeniGunSayisi);
    yeniEkim.addEventListener('input', fillYeniGunSayisi);
    yeniEkim.addEventListener('blur', fillYeniGunSayisi);
  }
  if (modalYeni) {
    modalYeni.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('.yeni-gun-hafta')) {
        ev.preventDefault();
        openYetistirmeForYeniHafta();
      }
    });
  }
  if (yeniGun) {
    yeniGun.addEventListener('focus', function () {
      if (!String(yeniGun.value || '').trim()) fillYeniGunSayisi();
    });
  }

  function onEnterGoNext(current, next) {
    if (!current || !next) return;
    current.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        next.focus();
      }
    });
  }
  onEnterGoNext(yeniCesit, yeniEkim);
  onEnterGoNext(yeniEkim, yeniGun);
  onEnterGoNext(yeniGun, yeniMiktar);
  onEnterGoNext(yeniMiktar, yeniEkimNo);
  onEnterGoNext(yeniEkimNo, btnKaydet);

  function parseMiktar(str) {
    if (str == null || str === '') return null;
    var n = parseInt(String(str).replace(/\D/g, ''), 10);
    return isNaN(n) ? null : n;
  }

  function formatMiktarBinlik(str) {
    var digits = String(str).replace(/\D/g, '');
    if (digits === '') return '';
    var n = digits.length;
    var parts = [];
    while (n > 3) {
      parts.unshift(digits.slice(n - 3, n));
      n -= 3;
    }
    if (n > 0) parts.unshift(digits.slice(0, n));
    return parts.join('.');
  }

  function addDays(isoStr, days) {
    if (!isoStr) return null;
    var d = new Date(String(isoStr).slice(0, 10));
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function extraFromEkilenTahmini(ekilen) {
    var n = Number(ekilen);
    if (isNaN(n) || n < 1) return 0;
    return n * 300;
  }

  function extraFromEkilenEskiYuzde5(ekilen) {
    var n = Number(ekilen);
    if (isNaN(n) || n < 1) return 0;
    return Math.round(n * 0.95) * 300;
  }

  function extraYuzde5Farki(ekilen) {
    return extraFromEkilenTahmini(ekilen) - extraFromEkilenEskiYuzde5(ekilen);
  }

  function cimlenmeOrani(r) {
    if (!hasCikanFide(r)) return null;
    var ekilen = r && r.ekilen_miktar != null ? Number(r.ekilen_miktar) : NaN;
    var cikan = Number(r.cikan_fide);
    if (isNaN(ekilen) || ekilen <= 0) return null;
    return (cikan / ekilen) * 100;
  }

  function formatCimlenmeYuzde(n) {
    if (n == null || isNaN(n)) return '—';
    var r = Math.round(n * 10) / 10;
    var s = (r % 1 === 0) ? String(r) : String(r).replace('.', ',');
    return s + ' %';
  }

  function hasCikanFide(r) {
    var n = r && r.cikan_fide != null ? Number(r.cikan_fide) : 0;
    return !isNaN(n) && n > 0;
  }

  function extraFromCikanViyol(cikan) {
    var n = Number(cikan);
    if (isNaN(n) || n < 0) return 0;
    return n * 300;
  }

  function extraUretimBaz(cikan, ekilen) {
    if (cikan != null && cikan > 0) return extraFromCikanViyol(cikan);
    return extraFromEkilenTahmini(ekilen);
  }

  function extraUretimEksiSatilan(cikan, ekilen, satilan) {
    var baz = extraUretimBaz(cikan, ekilen);
    var s = Number(satilan);
    if (isNaN(s) || s < 0) s = 0;
    var n = baz - s;
    return n < 0 ? 0 : n;
  }

  function extraGoster(r) {
    var extra = Number(r && r.extra_fide);
    if (isNaN(extra)) extra = 0;
    if (extra < 0) extra = 0;
    if (r && r.id != null && hasStokHareket(r.id)) return extra;
    if (extra > 0) return extra;
    var ekilen = Number(r && r.ekilen_miktar) || 0;
    return extraUretimBaz(r && r.cikan_fide, ekilen);
  }

  function extraAktarRow(dbRow) {
    var mem = dbRow && dbRow.id != null
      ? stok.find(function (x) { return String(x.id) === String(dbRow.id); })
      : null;
    return {
      id: dbRow && dbRow.id,
      extra_fide: dbRow && dbRow.extra_fide != null ? dbRow.extra_fide : (mem && mem.extra_fide),
      ekilen_miktar: dbRow && dbRow.ekilen_miktar != null ? dbRow.ekilen_miktar : (mem && mem.ekilen_miktar),
      cikan_fide: dbRow && dbRow.cikan_fide != null ? dbRow.cikan_fide : (mem && mem.cikan_fide)
    };
  }

  function syncExtraUretimKayitlari() {
    if (!supabase) return;
    stok.forEach(function (r) {
      if (!r || r.id == null) return;
      if (hasStokHareket(r.id)) return;
      var want = extraUretimBaz(r.cikan_fide, r.ekilen_miktar);
      var cur = Number(r.extra_fide);
      if (isNaN(cur)) cur = 0;
      if (cur >= want) return;
      if (cur > 0) return;
      r.extra_fide = want;
      supabase.from('fide_stok').update({ extra_fide: want }).eq('id', r.id);
    });
  }

  function extraToStored(shown, r) {
    var n = Number(shown);
    if (isNaN(n)) n = 0;
    if (hasCikanFide(r)) return n;
    var ekilen = Number(r && r.ekilen_miktar) || 0;
    var old95 = extraFromEkilenEskiYuzde5(ekilen);
    if (n > old95) return n;
    return n - extraYuzde5Farki(ekilen);
  }

  if (btnKaydet) {
    btnKaydet.addEventListener('click', function () {
      var cesit = canonicalizeCesitAd(yeniCesit && yeniCesit.value);
      var ekim = (yeniEkim && yeniEkim.value || '').trim() || null;
      var ekimNo = parseEkimNo(yeniEkimNo && yeniEkimNo.value);
      var miktar = parseMiktar(yeniMiktar && yeniMiktar.value);
      if (!cesit) {
        openModalUyari('Çeşit giriniz.');
        if (yeniCesit) yeniCesit.focus();
        return;
      }
      if (!ekim) {
        openModalUyari('Ekim tarihi giriniz.');
        if (yeniEkim) yeniEkim.focus();
        return;
      }
      if (miktar === null || miktar < 1) {
        openModalUyari('Ekilen viyol sayısı giriniz.');
        if (yeniMiktar) yeniMiktar.focus();
        return;
      }
      var extraFide = extraFromEkilenTahmini(miktar);
      if (!supabase) return;
      var unlock = submitLock(btnKaydet);
      loadYetistirmeKartlari(function () {
        var gun = parseMiktar(yeniGun && yeniGun.value);
        if ((gun === null || gun < 1) && yeniGun && !String(yeniGun.value || '').trim()) {
          gun = yetistirmeGunSayisi(cesit, ekim);
          yeniGun.value = String(gun);
        }
        if (gun === null || gun < 1) {
          unlock();
          openModalUyari('Gün sayısı giriniz.');
          if (yeniGun) yeniGun.focus();
          return;
        }
        var teslim = addDays(ekim, gun);
        var payload = {
          cesit: cesit,
          ekim_tarihi: ekim,
          teslim_tarihi: teslim,
          ekilen_miktar: miktar,
          cikan_fide: 0,
          extra_fide: extraFide
        };
        if (ekimNo) payload.ekim_no = ekimNo;
        supabase.from('fide_stok').insert(payload).then(function (res) {
          if (res.error) {
            openModalUyari('Kayıt eklenemedi: ' + supabaseErrorMsg(res.error));
            return;
          }
          logIslem('Yeni kayıt', joinLogDetay([
            cesit,
            'ekim ' + formatDate(ekim),
            gun + ' gün',
            'teslim ' + formatDate(teslim),
            ekimNo ? 'ekim no ' + ekimNo : '',
            logOk(0, miktar),
            logOk(0, extraFide)
          ]));
          closeModalYeniKayit();
          loadStok();
        }).finally(unlock);
      });
    });
  }

  function stokJpgList() {
    return getStokListForView().filter(function (r) {
      var n = extraGoster(r);
      return !isNaN(n) && n > 3000;
    });
  }

  function downloadStokJpg(list) {
    list = list || stokJpgList();
    if (!list.length) {
      openModalUyari('İndirilecek kayıt yok.');
      return;
    }
    var headerImg = new Image();
    headerImg.onload = function () { renderStokJpgDownload(list, headerImg); };
    headerImg.onerror = function () { renderStokJpgDownload(list, null); };
    headerImg.src = '/meldus/jpg-baslik.jpg';
  }

  var modalJpgOnay = document.getElementById('modal-jpg-onay');
  var modalJpgOnayBody = document.getElementById('modal-jpg-onay-body');
  var jpgOnayPendingList = null;

  function closeModalJpgOnay() {
    jpgOnayPendingList = null;
    if (modalJpgOnay) {
      modalJpgOnay.classList.remove('open');
      modalJpgOnay.setAttribute('aria-hidden', 'true');
    }
  }

  function isoDateForInput(iso) {
    if (!iso) return '';
    var s = String(iso).trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  function teslimForJpg(r) {
    if (r && r.jpgTeslim != null && String(r.jpgTeslim).trim() !== '') return r.jpgTeslim;
    return r && r.teslim_tarihi;
  }

  function extraForJpg(r) {
    if (r && Object.prototype.hasOwnProperty.call(r, 'jpgExtra')) {
      var n = Number(r.jpgExtra);
      return isNaN(n) ? 0 : n;
    }
    return extraGoster(r);
  }

  function jpgModalToplamExtra() {
    if (!modalJpgOnayBody) return 0;
    var inputs = modalJpgOnayBody.querySelectorAll('.jpg-extra');
    var sum = 0;
    for (var i = 0; i < inputs.length; i++) {
      var n = parseFormattedAdet(inputs[i].value);
      if (!isNaN(n)) sum += n;
    }
    return sum;
  }

  function refreshJpgModalToplam() {
    var el = document.getElementById('modal-jpg-onay-toplam');
    if (el) el.textContent = formatNum(jpgModalToplamExtra());
  }

  function collectJpgExportList() {
    if (!jpgOnayPendingList || !modalJpgOnayBody) return [];
    var trs = modalJpgOnayBody.querySelectorAll('tbody tr');
    var out = [];
    for (var i = 0; i < trs.length; i++) {
      var src = jpgOnayPendingList[i];
      if (!src) continue;
      var teslimEl = trs[i].querySelector('.jpg-teslim');
      var extraEl = trs[i].querySelector('.jpg-extra');
      var teslim = teslimEl ? teslimEl.value : isoDateForInput(src.teslim_tarihi);
      var extraN = extraEl ? parseFormattedAdet(extraEl.value) : extraGoster(src);
      if (isNaN(extraN)) extraN = 0;
      out.push(Object.assign({}, src, {
        jpgTeslim: teslim,
        teslim_tarihi: teslim || src.teslim_tarihi,
        jpgExtra: extraN
      }));
    }
    return out;
  }

  function bindJpgOnayInputs() {
    if (!modalJpgOnayBody) return;
    modalJpgOnayBody.querySelectorAll('.jpg-extra').forEach(function (inp) {
      inp.addEventListener('blur', function () {
        var n = parseFormattedAdet(inp.value);
        inp.value = isNaN(n) ? '' : formatNum(n);
        refreshJpgModalToplam();
      });
      inp.addEventListener('input', refreshJpgModalToplam);
    });
  }

  function openModalJpgOnay() {
    var list = stokJpgList();
    if (!list.length) {
      openModalUyari('İndirilecek kayıt yok.');
      return;
    }
    jpgOnayPendingList = list;
    var toplam = list.reduce(function (s, r) {
      var n = extraGoster(r);
      return s + (isNaN(n) ? 0 : n);
    }, 0);
    var rows = list.map(function (r, i) {
      var extraN = extraGoster(r);
      var teslimVal = isoDateForInput(r.teslim_tarihi);
      return '<tr data-jpg-i="' + i + '"><td class="px-4 py-2">' + (r.cesit || '—').replace(/</g, '&lt;') +
        '</td><td class="px-4 py-2"><input type="date" class="cell cell-edit jpg-teslim" value="' + teslimVal + '" /></td>' +
        '<td class="px-4 py-2"><input type="text" inputmode="numeric" class="cell cell-edit cell-extra jpg-extra" value="' + (isNaN(extraN) ? '' : formatNum(extraN)) + '" /></td>' +
        '<td class="px-4 py-2 jpg-col-viyol">300\'LÜK</td></tr>';
    }).join('');
    if (modalJpgOnayBody) {
      modalJpgOnayBody.innerHTML =
        '<table class="panel-table"><thead><tr><th>Çeşit</th><th>Teslim Tarihi</th><th>Miktar</th><th class="jpg-col-viyol">Viyol Tipi</th></tr></thead><tbody>' +
        rows +
        '</tbody><tfoot><tr><td colspan="2" class="px-4 py-2" style="font-weight:700;">Toplam · ' + list.length + ' satır</td><td class="px-4 py-2" style="font-weight:700;" id="modal-jpg-onay-toplam">' + formatNum(toplam) + '</td><td class="jpg-col-viyol"></td></tr></tfoot></table>';
      bindJpgOnayInputs();
    }
    if (modalJpgOnay) {
      modalJpgOnay.classList.add('open');
      modalJpgOnay.setAttribute('aria-hidden', 'false');
    }
  }

  function renderStokJpgDownload(list, headerImg) {
    var pad = 20;
    var rowH = 36;
    var wCesit = 200;
    var wTeslim = 160;
    var wExtra = 140;
    var wViyol = 108;
    var innerW = wCesit + wTeslim + wExtra + wViyol;
    var W = pad * 2 + innerW;
    var titleH = 52;
    var tableLeft = pad;
    var tableW = innerW;
    var cornerR = 14;
    if (headerImg && headerImg.naturalWidth > 0 && headerImg.naturalHeight > 0) {
      W = headerImg.naturalWidth;
      titleH = Math.round(W * headerImg.naturalHeight / headerImg.naturalWidth);
      tableLeft = 0;
      tableW = W;
      wCesit = 220;
      var rest = tableW - wCesit;
      wTeslim = Math.round(rest * 0.38);
      wExtra = Math.round(rest * 0.34);
      wViyol = rest - wTeslim - wExtra;
    }
    var footerH = 48;
    var H = (headerImg ? titleH + 8 : pad + titleH) + rowH + list.length * rowH + footerH + pad;
    var exportScale = 4;
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(W * exportScale);
    canvas.height = Math.round(H * exportScale);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    var navyBold = '#1e3a8a';
    var line = '#000000';
    var theadBg = '#166534';
    var theadText = '#ffffff';
    var rowA = '#ffffff';
    var rowB = '#f8fafc';
    var cellText = '#1e293b';
    var accentBar = '#15803d';

    function setSharpStroke(w) {
      ctx.strokeStyle = line;
      ctx.lineWidth = w != null ? w : 1.5;
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'butt';
    }

    function strokeSharpRect(x, y, w, h, lw) {
      setSharpStroke(lw);
      ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    }

    function strokeSharpVLine(x, y1, y2, lw) {
      setSharpStroke(lw);
      x = Math.round(x) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, Math.round(y1));
      ctx.lineTo(x, Math.round(y2));
      ctx.stroke();
    }

    function strokeSharpHLine(x1, x2, y, lw) {
      setSharpStroke(lw);
      y = Math.round(y) + 0.5;
      ctx.beginPath();
      ctx.moveTo(Math.round(x1), y);
      ctx.lineTo(Math.round(x2), y);
      ctx.stroke();
    }

    function pathRoundRect(x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    pathRoundRect(0, 0, W, H, cornerR);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    if (headerImg && headerImg.naturalWidth > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(headerImg, tableLeft, 0, tableW, titleH);
      ctx.imageSmoothingEnabled = false;
    } else {
      var title = 'İKLİM FİDE EKSTRA LİSTESİ';
      ctx.font = 'bold 24px Arial, Helvetica, sans-serif';
      var titleY = pad + 32;
      ctx.fillStyle = accentBar;
      ctx.fillRect(Math.floor(W / 2) - 36, pad + 4, 72, 3);
      ctx.fillStyle = navyBold;
      ctx.textAlign = 'center';
      ctx.fillText(title, W / 2, titleY);
      strokeSharpHLine(tableLeft, tableLeft + tableW, pad + titleH - 6, 1.5);
    }
    var y = headerImg && headerImg.naturalWidth > 0 ? titleH : pad + titleH;
    ctx.fillStyle = theadBg;
    ctx.fillRect(tableLeft, y, tableW, rowH);
    strokeSharpRect(tableLeft, y, tableW, rowH, 2);
    ctx.fillStyle = theadText;
    ctx.font = 'bold 20px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Çeşit', tableLeft + 12, y + 24);
    ctx.textAlign = 'center';
    ctx.fillText('Teslim Tarihi', tableLeft + wCesit + wTeslim / 2, y + 24);
    ctx.fillText('Miktar', tableLeft + wCesit + wTeslim + wExtra / 2, y + 24);
    ctx.fillText('Viyol Tipi', tableLeft + wCesit + wTeslim + wExtra + wViyol / 2, y + 24);
    ctx.textAlign = 'left';
    strokeSharpVLine(tableLeft + wCesit, y, y + rowH);
    strokeSharpVLine(tableLeft + wCesit + wTeslim, y, y + rowH);
    strokeSharpVLine(tableLeft + wCesit + wTeslim + wExtra, y, y + rowH);
    y += rowH;
    ctx.font = '21px Arial, Helvetica, sans-serif';
    list.forEach(function (r, i) {
      var ck = stokCesitKey(r.cesit);
      var rowBg = ck && CESIT_EXPORT_ROW_BG[ck] ? CESIT_EXPORT_ROW_BG[ck] : (i % 2 === 0 ? rowA : rowB);
      ctx.fillStyle = rowBg;
      ctx.fillRect(tableLeft, y, tableW, rowH);
      strokeSharpRect(tableLeft, y, tableW, rowH, 1.5);
      strokeSharpVLine(tableLeft + wCesit, y, y + rowH);
      strokeSharpVLine(tableLeft + wCesit + wTeslim, y, y + rowH);
      strokeSharpVLine(tableLeft + wCesit + wTeslim + wExtra, y, y + rowH);
      ctx.fillStyle = cellText;
      var cesit = String(r.cesit || '—');
      if (cesit.length > 28) cesit = cesit.slice(0, 27) + '…';
      ctx.textAlign = 'left';
      ctx.fillText(cesit, tableLeft + 12, y + 24);
      ctx.textAlign = 'center';
      ctx.fillText(formatDate(teslimForJpg(r)), tableLeft + wCesit + wTeslim / 2, y + 24);
      ctx.fillText(formatNum(extraForJpg(r)), tableLeft + wCesit + wTeslim + wExtra / 2, y + 24);
      ctx.fillText("300'LÜK", tableLeft + wCesit + wTeslim + wExtra + wViyol / 2, y + 24);
      ctx.textAlign = 'left';
      y += rowH;
    });
    ctx.textAlign = 'center';
    ctx.font = 'bold 21px Arial, Helvetica, sans-serif';
    ctx.fillStyle = navyBold;
    ctx.fillText('İletişim: 0533 735 99 68', tableLeft + tableW / 2, y + 30);
    ctx.textAlign = 'left';
    ctx.restore();
    var dName = new Date();
    var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var tarihStr = pad2(dName.getDate()) + '-' + pad2(dName.getMonth() + 1) + '-' + dName.getFullYear() + '-' + pad2(dName.getHours()) + '-' + pad2(dName.getMinutes());
    var fname = 'İKLİM FİDE EXTRA LİSTESİ ' + tarihStr + '.JPG';
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (!blob) return;
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fname;
        a.click();
        URL.revokeObjectURL(a.href);
      }, 'image/jpeg', 1);
    } else {
      var a = document.createElement('a');
      a.href = canvas.toDataURL('image/jpeg', 1);
      a.download = fname;
      a.click();
    }
  }

  var btnTopluSil = document.getElementById('btn-toplu-sil');
  if (btnTopluSil) {
    btnTopluSil.addEventListener('click', topluSil);
    btnTopluSil.disabled = true;
  }

  var btnStokJpg = document.getElementById('btn-stok-jpg-indir');
  if (btnStokJpg) btnStokJpg.addEventListener('click', openModalJpgOnay);
  var btnStokYazdir = document.getElementById('btn-stok-yazdir');
  if (btnStokYazdir) {
    btnStokYazdir.addEventListener('click', function () {
      window.print();
    });
  }
  document.querySelectorAll('[data-modal-close="jpg-onay"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalJpgOnay);
  });
  var btnJpgOnayIndir = document.getElementById('btn-jpg-onay-indir');
  if (btnJpgOnayIndir) {
    btnJpgOnayIndir.addEventListener('click', function () {
      var list = collectJpgExportList();
      closeModalJpgOnay();
      if (list && list.length) downloadStokJpg(list);
    });
  }

  var showHiddenEl = document.getElementById('show-hidden-rows');
  var hideLowExtraEl = document.getElementById('hide-low-extra');
  var showEkimBeforeCutoffEl = document.getElementById('show-ekim-before-cutoff');
  var viewStok = document.getElementById('view-stok');
  if (showHiddenEl && viewStok) {
    showHiddenEl.addEventListener('change', function () {
      viewStok.classList.toggle('show-hidden-rows', showHiddenEl.checked);
      renderCesitFilters();
      fillStokDateFilterSelects();
    });
  }
  if (hideLowExtraEl && viewStok) {
    viewStok.classList.toggle('hide-low-extra', hideLowExtraEl.checked);
    hideLowExtraEl.addEventListener('change', function () {
      viewStok.classList.toggle('hide-low-extra', hideLowExtraEl.checked);
      renderStok();
    });
  }
  if (showEkimBeforeCutoffEl) {
    showEkimBeforeCutoffEl.checked = showEkimBeforeCutoff;
    showEkimBeforeCutoffEl.addEventListener('change', function () {
      showEkimBeforeCutoff = showEkimBeforeCutoffEl.checked;
      try {
        localStorage.setItem(EKIM_CUTOFF_STORAGE_KEY, showEkimBeforeCutoff ? '1' : '0');
      } catch (e) {}
      renderStok();
      refreshCopKaydiModalIfOpen();
      refreshCesitGizleModalIfOpen();
      refreshTeslimEdilenlerModalIfOpen();
      refreshTeslimModalIfOpen();
      loadCop();
    });
  }

  var btnCesitEkle = document.getElementById('btn-cesit-ekle');
  if (btnCesitEkle) btnCesitEkle.addEventListener('click', openModalCesitEkle);

  var btnCesitGizle = document.getElementById('btn-cesit-gizle');
  if (btnCesitGizle) btnCesitGizle.addEventListener('click', openModalCesitGizle);

  var btnYetistirmeKarti = document.getElementById('btn-yetistirme-karti');
  if (btnYetistirmeKarti) btnYetistirmeKarti.addEventListener('click', function () { openModalYetistirme(); });
  var btnToolbarYetistirme = document.getElementById('btn-toolbar-yetistirme');
  if (btnToolbarYetistirme) btnToolbarYetistirme.addEventListener('click', function () { openModalYetistirme(); });
  document.querySelectorAll('[data-modal-close="yetistirme"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalYetistirme);
  });
  var yetistirmeTabs = document.getElementById('yetistirme-tabs');
  if (yetistirmeTabs) {
    yetistirmeTabs.addEventListener('click', function (ev) {
      var tab = ev.target.closest('[data-cesit]');
      if (!tab) return;
      var inp = document.querySelector('#yetistirme-grid input.yc:focus[data-hafta]') || document.querySelector('#yetistirme-grid input.yc.is-dirty[data-hafta]');
      if (inp) {
        var hafta = parseInt(inp.getAttribute('data-hafta'), 10);
        if (hafta) saveYetistirmeHaftaGun(hafta, inp.value, inp);
      }
      yetistirmeAktifCesit = normalizeCesitAd(tab.getAttribute('data-cesit'));
      renderYetistirmeModal();
    });
  }
  var yetistirmeGrid = document.getElementById('yetistirme-grid');
  if (yetistirmeGrid) {
    yetistirmeGrid.addEventListener('input', function (ev) {
      var inp = ev.target.closest('input.yc[data-hafta]');
      if (!inp) return;
      inp.classList.add('is-dirty');
    });
    yetistirmeGrid.addEventListener('keydown', function (ev) {
      var inp = ev.target.closest('input.yc[data-hafta]');
      if (!inp) return;
      if (ev.key === 'Enter') {
        ev.preventDefault();
        inp.blur();
      }
    });
    function commitYetistirmeInput(inp) {
      if (!inp) return;
      var hafta = parseInt(inp.getAttribute('data-hafta'), 10);
      if (!hafta) return;
      saveYetistirmeHaftaGun(hafta, inp.value, inp);
    }
    yetistirmeGrid.addEventListener('change', function (ev) {
      commitYetistirmeInput(ev.target.closest('input.yc[data-hafta]'));
    });
    yetistirmeGrid.addEventListener('focusout', function (ev) {
      commitYetistirmeInput(ev.target.closest('input.yc[data-hafta]'));
    });
  }

  document.querySelectorAll('[data-modal-close="cesit-ekle"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalCesitEkle);
  });
  document.querySelectorAll('[data-modal-close="cesit-gizle"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalCesitGizle);
  });

  var btnCesitEkleOnay = document.getElementById('btn-cesit-ekle-onay');
  if (btnCesitEkleOnay) {
    btnCesitEkleOnay.addEventListener('click', function () {
      var input = document.getElementById('cesit-ekle-ad');
      if (addCesitTanim(input && input.value)) closeModalCesitEkle();
    });
  }

  var cesitGizleList = document.getElementById('cesit-gizle-list');
  if (cesitGizleList) {
    cesitGizleList.addEventListener('click', function (ev) {
      var hideBtn = ev.target.closest('[data-cesit-hide]');
      if (hideBtn) {
        hideCesitTanim(hideBtn.getAttribute('data-cesit-hide'));
        return;
      }
      var showBtn = ev.target.closest('[data-cesit-show]');
      if (showBtn) showCesitTanim(showBtn.getAttribute('data-cesit-show'));
    });
  }

  var cesitEkleAd = document.getElementById('cesit-ekle-ad');
  if (cesitEkleAd) {
    cesitEkleAd.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (addCesitTanim(cesitEkleAd.value)) closeModalCesitEkle();
      }
    });
  }

  var searchTableEl = document.getElementById('search-table');
  if (searchTableEl) {
    searchTableEl.addEventListener('input', function () {
      tableSearchQuery = (searchTableEl.value || '').trim();
      renderStok();
    });
  }

  var panelDateFilters = document.getElementById('panel-date-filters');
  var stokDateFiltersClear = document.getElementById('stok-date-filters-clear');
  if (panelDateFilters) {
    panelDateFilters.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.date-multi-btn');
      if (!btn) return;
      ev.preventDefault();
      toggleDateMulti(btn.closest('.date-multi'));
    });
    panelDateFilters.addEventListener('change', function (ev) {
      var input = ev.target;
      if (!input || !input.matches || !input.matches('.date-multi-option input')) return;
      var wrap = input.closest('.date-multi');
      if (!wrap) return;
      var field = wrap.getAttribute('data-filter-field') || wrap.getAttribute('data-date-field');
      var vals = applyDateMultiChange(wrap, input);
      if (field === 'cesit') quickFilterCesit = vals;
      else if (field === 'ekim') quickFilterEkim = vals;
      else if (field === 'teslim') quickFilterTeslim = vals;
      renderStok();
    });
  }
  document.addEventListener('click', function (ev) {
    if (ev.target.closest && ev.target.closest('.date-multi')) return;
    closeAllDateMultis();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeAllDateMultis();
  });
  if (stokDateFiltersClear) {
    stokDateFiltersClear.addEventListener('click', function () {
      quickFilterCesit = [];
      quickFilterEkim = [];
      quickFilterTeslim = [];
      closeAllDateMultis();
      renderStok();
    });
  }

  var mainTable = document.getElementById('mainTable');
  if (mainTable) {
    mainTable.querySelectorAll('thead th.sortable').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.getAttribute('data-sort');
        if (!key) return;
        if (stokSortKey === key) stokSortDir = stokSortDir === 'asc' ? 'desc' : 'asc';
        else { stokSortKey = key; stokSortDir = 'asc'; }
        captureStokDisplayOrder(sortStokList(getStokListFiltered().slice()));
        renderStok();
      });
    });
  }

  function toIsoDate(val) {
    if (!val) return '';
    var s = String(val).trim().slice(0, 10);
    return s.length === 10 ? s : '';
  }

  var modalDegistir = document.getElementById('modal-degistir');
  var degistirCesit = document.getElementById('degistir-cesit');
  if (degistirCesit) {
    degistirCesit.addEventListener('input', function (ev) {
      excelCompleteCesitInput(degistirCesit, ev);
    });
  }
  var degistirEkim = document.getElementById('degistir-ekim_tarihi');
  var degistirEkimNo = document.getElementById('degistir-ekim_no');
  var degistirTeslim = document.getElementById('degistir-teslim_tarihi');
  var degistirEkilen = document.getElementById('degistir-ekilen_miktar');
  var degistirCikan = document.getElementById('degistir-cikan_fide');
  var degistirExtra = document.getElementById('degistir-extra_fide');
  var degistirAdres = document.getElementById('degistir-adres');
  var degistirCesitList = document.getElementById('degistir-cesit-list');
  var editingStokId = null;
  var editingDegistirOrigEkim = '';
  var editingDegistirOrigEkilen = null;
  var editingDegistirOrigCikan = null;
  var editingDegistirOrigExtra = null;
  var editingDegistirSatilan = 0;
  var editingDegistirExtraManual = false;

  function loadDegistirSatilan(id, done) {
    editingDegistirSatilan = 0;
    if (!supabase || !id) {
      if (done) done(0);
      return;
    }
    supabase.from('satislar').select('miktar').eq('fide_id', id).then(function (res) {
      var sum = 0;
      ((res && res.data) || []).forEach(function (x) {
        var n = Number(x.miktar);
        if (!isNaN(n)) sum += n;
      });
      if (String(editingStokId) === String(id)) editingDegistirSatilan = sum;
      if (done) done(sum);
    });
  }

  function openModalDegistir(id) {
    var r = stok.find(function (x) { return String(x.id) === String(id); });
    if (!r) return;
    editingStokId = id;
    editingDegistirOrigEkim = toIsoDate(r.ekim_tarihi);
    editingDegistirOrigEkilen = r.ekilen_miktar != null && r.ekilen_miktar !== '' && !isNaN(Number(r.ekilen_miktar)) ? Number(r.ekilen_miktar) : 0;
    editingDegistirOrigCikan = r.cikan_fide != null && r.cikan_fide !== '' && !isNaN(Number(r.cikan_fide)) ? Number(r.cikan_fide) : 0;
    editingDegistirOrigExtra = r.extra_fide != null && r.extra_fide !== '' && !isNaN(Number(r.extra_fide)) ? Number(r.extra_fide) : 0;
    editingDegistirExtraManual = false;
    if (degistirCesit) degistirCesit.value = r.cesit || '';
    if (degistirEkim) degistirEkim.value = toIsoDate(r.ekim_tarihi);
    if (degistirEkimNo) degistirEkimNo.value = parseEkimNo(r.ekim_no) || '';
    if (degistirTeslim) degistirTeslim.value = toIsoDate(r.teslim_tarihi);
    if (degistirEkilen) degistirEkilen.value = r.ekilen_miktar != null && r.ekilen_miktar !== '' ? String(r.ekilen_miktar) : '';
    if (degistirCikan) degistirCikan.value = r.cikan_fide != null && r.cikan_fide !== '' ? String(r.cikan_fide) : '';
    if (degistirExtra) degistirExtra.value = String(extraGoster(r));
    if (degistirAdres) degistirAdres.value = r.adres ? String(r.adres) : '';
    updateCesitDatalists();
    if (modalDegistir) {
      modalDegistir.classList.add('open');
      modalDegistir.setAttribute('aria-hidden', 'false');
      if (degistirCesit) degistirCesit.focus();
    }
    loadDegistirSatilan(id);
  }

  function closeModalDegistir() {
    editingStokId = null;
    editingDegistirOrigEkim = '';
    editingDegistirOrigEkilen = null;
    editingDegistirOrigCikan = null;
    editingDegistirOrigExtra = null;
    editingDegistirSatilan = 0;
    editingDegistirExtraManual = false;
    if (modalDegistir) {
      modalDegistir.classList.remove('open');
      modalDegistir.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="degistir"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalDegistir);
  });
  function syncExtraFromCikanInput() {
    if (!degistirCikan || !degistirExtra) return;
    if (editingDegistirExtraManual) return;
    var n = parseMiktar(degistirCikan.value);
    if (n == null || n < 0) n = 0;
    var origEkilen = editingDegistirOrigEkilen != null ? editingDegistirOrigEkilen : 0;
    var ekilenNow = parseMiktar(degistirEkilen && degistirEkilen.value);
    if (ekilenNow == null) ekilenNow = origEkilen;
    if (editingStokId && hasStokHareket(editingStokId)) {
      var origCikan = editingDegistirOrigCikan != null ? editingDegistirOrigCikan : 0;
      var origBaz = extraUretimBaz(origCikan, origEkilen);
      var newBaz = extraUretimBaz(n, ekilenNow);
      var cur = editingDegistirOrigExtra != null ? editingDegistirOrigExtra : 0;
      var v = cur + (newBaz - origBaz);
      degistirExtra.value = String(v < 0 ? 0 : v);
      return;
    }
    degistirExtra.value = String(extraUretimEksiSatilan(n, ekilenNow, editingDegistirSatilan));
  }
  if (degistirCikan) {
    degistirCikan.addEventListener('input', syncExtraFromCikanInput);
  }
  if (degistirEkilen) {
    degistirEkilen.addEventListener('input', syncExtraFromCikanInput);
  }
  if (degistirExtra) {
    degistirExtra.addEventListener('input', function () {
      editingDegistirExtraManual = true;
    });
  }
  var modalSat = document.getElementById('modal-sat');
  var satMusteri = document.getElementById('sat-musteri');
  var satTeslimTarihi = document.getElementById('sat-teslim-tarihi');
  var satMiktar = document.getElementById('sat-miktar');
  var satNotlar = document.getElementById('sat-notlar');
  var satKargo = document.getElementById('sat-kargo');
  var satStokId = null;

  function openModalSat(id) {
    satStokId = id;
    if (satMusteri) satMusteri.value = '';
    if (satTeslimTarihi) {
      var d = new Date();
      satTeslimTarihi.value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    if (satMiktar) satMiktar.value = '';
    if (satNotlar) satNotlar.value = '';
    if (satKargo) satKargo.checked = false;
    if (modalSat) {
      modalSat.classList.add('open');
      modalSat.setAttribute('aria-hidden', 'false');
      loadSiparisBayiKaynak(function () {});
      if (satMusteri) satMusteri.focus();
    }
  }

  function closeModalSat() {
    satStokId = null;
    closeSatCariDd();
    if (modalSat) {
      modalSat.classList.remove('open');
      modalSat.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="sat"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSat);
  });

  var modalSiparis = document.getElementById('modal-siparis');
  var btnSiparis = document.getElementById('btn-siparis');
  var siparisNo = document.getElementById('siparis-no');
  var siparisTarih = document.getElementById('siparis-tarih');
  var siparisBayi = document.getElementById('siparis-bayi');
  var siparisCesit = document.getElementById('siparis-cesit');
  var siparisTeslimTarihi = document.getElementById('siparis-teslim-tarihi');
  var siparisMiktar = document.getElementById('siparis-miktar');
  var siparisFiyat = document.getElementById('siparis-fiyat');
  var siparisCiftci = document.getElementById('siparis-ciftci');
  var siparisNotlar = document.getElementById('siparis-notlar');
  var siparisKargo = document.getElementById('siparis-kargo');
  var SIPARIS_NO_KEY = 'meldus_siparis_son_no';
  var siparisNoOnaylandi = false;
  var siparisBayiDd = document.getElementById('siparis-bayi-dd');
  var siparisCariler = [];
  var siparisCarilerLoaded = false;
  var siparisCarilerLoading = false;
  var siparisCarilerWaiters = [];
  var siparisCariWarnedNorm = '';
  var siparisCariAdding = {};
  var siparisBayiBlurTimer = null;
  var siparisBayiActiveIdx = -1;
  var siparisBayiDdMode = 'input';
  var SIPARIS_CARI_USAGE_KEY = 'iklim_cari_usage_by_mode_v1';
  var siparisCariUsageMap = {};
  var siparisCariUsageByMode = {};
  var siparisCariUsageLoaded = false;
  var siparisCariUsageLoading = false;
  var siparisCariUsageWaiters = [];
  var siparisEkimTarihi = document.getElementById('siparis-ekim-tarihi');
  var siparisGun = document.getElementById('siparis-gun');
  var siparisGunLabel = document.getElementById('siparis-gun-label');
  var siparisCesitPrevLen = 0;
  var siparisFillSeq = 0;
  var siparisReturnHafta = 0;
  var siparisReturnHaftaGun = null;
  var yetistirmeReturnSiparis = false;

  function updateSiparisGunLabel(hafta) {
    if (!siparisGunLabel) siparisGunLabel = document.getElementById('siparis-gun-label');
    if (!siparisGunLabel) return;
    if (!hafta) {
      siparisGunLabel.textContent = 'Gün';
      return;
    }
    siparisGunLabel.innerHTML = 'Gün(&nbsp;<button type="button" class="yeni-gun-hafta siparis-gun-hafta" title="Bu haftayı yetiştirme kartında değiştir">Hafta ' + hafta + '</button>)';
  }

  function clearSiparisEkim() {
    if (siparisEkimTarihi) siparisEkimTarihi.value = '';
    if (siparisGun) siparisGun.value = '';
    updateSiparisGunLabel(0);
  }

  function applySiparisEkimFromKart() {
    var cesit = canonicalizeCesitAd(siparisCesit && siparisCesit.value);
    var teslim = (siparisTeslimTarihi && siparisTeslimTarihi.value || '').trim();
    if (!cesit || !teslim) {
      clearSiparisEkim();
      return;
    }
    var plan = ekimPlaniFromTeslim(cesit, teslim);
    if (!plan) {
      clearSiparisEkim();
      return;
    }
    if (siparisEkimTarihi) siparisEkimTarihi.value = plan.ekim;
    if (siparisGun) siparisGun.value = String(plan.gun);
    updateSiparisGunLabel(plan.hafta);
  }

  function fillSiparisEkim() {
    var cesit = canonicalizeCesitAd(siparisCesit && siparisCesit.value);
    var teslim = (siparisTeslimTarihi && siparisTeslimTarihi.value || '').trim();
    if (!cesit || !teslim) {
      clearSiparisEkim();
      return;
    }
    var seq = ++siparisFillSeq;
    loadYetistirmeKartlari(function () {
      if (seq !== siparisFillSeq) return;
      var cesitNow = canonicalizeCesitAd(siparisCesit && siparisCesit.value);
      var teslimNow = (siparisTeslimTarihi && siparisTeslimTarihi.value || '').trim();
      if (!cesitAdEsit(cesitNow, cesit) || teslimNow !== teslim) return;
      applySiparisEkimFromKart();
    });
  }

  function openYetistirmeForSiparisHafta() {
    var cesit = canonicalizeCesitAd(siparisCesit && siparisCesit.value);
    var ekim = (siparisEkimTarihi && siparisEkimTarihi.value || '').trim();
    var d = parseIsoDateLocal(ekim);
    var hafta = d ? yetistirmeHaftaNo(d) : 0;
    if (!cesit) {
      openModalUyari('Önce çeşit seçiniz.');
      if (siparisCesit) siparisCesit.focus();
      return;
    }
    if (!ekim || !hafta) {
      openModalUyari('Önce teslim tarihi ve çeşit giriniz.');
      if (siparisTeslimTarihi) siparisTeslimTarihi.focus();
      return;
    }
    var kart = findYetistirmeKartOrSeed(cesit);
    var gunler = kart ? yetistirmeGunlerOf(kart) : [];
    siparisReturnHaftaGun = gunler[hafta - 1];
    siparisReturnHafta = hafta;
    yetistirmeReturnSiparis = true;
    if (modalSiparis) {
      modalSiparis.classList.remove('open');
      modalSiparis.setAttribute('aria-hidden', 'true');
    }
    openModalYetistirme(cesit);
  }

  function restoreSiparisAfterYetistirme() {
    if (!yetistirmeReturnSiparis) return;
    yetistirmeReturnSiparis = false;
    var hafta = siparisReturnHafta;
    siparisReturnHafta = 0;
    if (modalSiparis) {
      modalSiparis.classList.add('open');
      modalSiparis.setAttribute('aria-hidden', 'false');
    }
    var cesit = canonicalizeCesitAd(siparisCesit && siparisCesit.value);
    var kart = findYetistirmeKartOrSeed(cesit);
    var gunler = kart ? yetistirmeGunlerOf(kart) : [];
    var yeniKartGun = hafta ? gunler[hafta - 1] : null;
    if (yeniKartGun !== siparisReturnHaftaGun) fillSiparisEkim();
    else applySiparisEkimFromKart();
    siparisReturnHaftaGun = null;
  }

  function isoFromDate(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function bugunIso() {
    return isoFromDate(new Date());
  }

  function gunSonraIso(gun) {
    var d = new Date();
    d.setDate(d.getDate() + gun);
    return isoFromDate(d);
  }

  function siparisNoSayi(no) {
    var n = parseInt(String(no || '').replace(/\D/g, ''), 10);
    return n || 0;
  }

  function sonrakiSiparisNo() {
    var son = 306;
    try {
      var stored = parseInt(localStorage.getItem(SIPARIS_NO_KEY) || '', 10);
      if (stored >= 307) son = stored;
    } catch (e) {}
    return String(son + 1);
  }

  function yukleSiparisNo() {
    var yerel = sonrakiSiparisNo();
    if (siparisNo) siparisNo.value = yerel;
    if (!supabase) return;
    supabase.from('siparisler').select('siparis_no').order('siparis_no', { ascending: false }).limit(1).then(function (res) {
      if (res.error || !siparisNo) return;
      if (!modalSiparis || !modalSiparis.classList.contains('open')) return;
      if (String(siparisNo.value || '') !== yerel) return;
      var son = 306;
      if (res.data && res.data[0]) {
        var n = parseInt(res.data[0].siparis_no, 10);
        if (n >= 307) son = n;
      }
      siparisNo.value = String(son + 1);
    });
  }

  function parseSiparisFiyat(str) {
    var s = String(str || '').trim();
    if (!s) return null;
    s = s.replace(/\./g, '').replace(',', '.');
    var n = Number(s);
    return isNaN(n) ? null : n;
  }

  function kaydetSiparisNo(no) {
    var n = parseInt(String(no || '').replace(/\D/g, ''), 10);
    if (!n) return;
    var son = 306;
    try {
      var stored = parseInt(localStorage.getItem(SIPARIS_NO_KEY) || '', 10);
      if (stored >= 307) son = stored;
    } catch (e) {}
    if (n > son) {
      try { localStorage.setItem(SIPARIS_NO_KEY, String(n)); } catch (e2) {}
    }
  }

  function formatSiparisFiyat(str) {
    var s = String(str || '').replace(/[^\d,]/g, '');
    var virgul = s.indexOf(',');
    if (virgul >= 0) {
      var tam = s.slice(0, virgul).replace(/\D/g, '');
      var kurus = s.slice(virgul + 1).replace(/\D/g, '').slice(0, 2);
      return (tam ? formatMiktarBinlik(tam) : '') + ',' + kurus;
    }
    var digits = s.replace(/\D/g, '');
    return digits ? formatMiktarBinlik(digits) : '';
  }

  function normalizeCariUnvan(str) {
    return String(str || '').trim().toLocaleUpperCase('tr-TR');
  }

  function excelTypedValue(inp) {
    if (!inp) return '';
    if (inp.selectionStart != null && inp.selectionEnd > inp.selectionStart) {
      return inp.value.slice(0, inp.selectionStart);
    }
    return inp.value;
  }

  function excelForwardInput(inp, ev) {
    if (!inp) return false;
    var typed = inp.value;
    var prev = Number(inp.dataset.excelTypedLen || '0');
    var inputType = ev && ev.inputType ? String(ev.inputType) : '';
    if (inputType.indexOf('delete') === 0 || typed.length < prev) {
      inp.dataset.excelTypedLen = String(typed.length);
      return false;
    }
    inp.dataset.excelTypedLen = String(typed.length);
    return typed.length > 0;
  }

  function excelFillInput(inp, matchText) {
    if (!inp || !matchText) return false;
    var typed = inp.value;
    if (!typed || matchText === typed || matchText.length <= typed.length) return false;
    if (matchText.toLocaleUpperCase('tr-TR').indexOf(typed.toLocaleUpperCase('tr-TR')) !== 0) return false;
    inp.value = matchText;
    try { inp.setSelectionRange(typed.length, matchText.length); } catch (e) {}
    return true;
  }

  function excelCariMatch(typed) {
    var q = normalizeCariUnvan(typed);
    if (!q) return '';
    var list = siparisCariDropdownList(typed, false);
    if (!list.length) list = siparisCariMatches(typed);
    return list.length ? list[0].unvan : '';
  }

  function excelCompleteCariInput(inp, ev, snapshot) {
    if (!inp) return;
    var typed = snapshot != null ? snapshot : inp.value;
    if (snapshot != null && inp.value !== snapshot) return;
    if (!excelForwardInput(inp, ev)) return;
    var match = excelCariMatch(typed);
    if (match) excelFillInput(inp, match);
  }

  function excelCesitMatch(typed) {
    var q = String(typed || '').toLocaleUpperCase('tr-TR');
    if (!q) return '';
    var names = getCesitNamesForForms();
    for (var i = 0; i < names.length; i++) {
      if (String(names[i] || '').toLocaleUpperCase('tr-TR').indexOf(q) === 0) return names[i];
    }
    return '';
  }

  function excelCompleteCesitInput(inp, ev) {
    if (!excelForwardInput(inp, ev)) return;
    var match = excelCesitMatch(inp.value);
    if (match) excelFillInput(inp, match);
  }

  function findSiparisCari(name) {
    var norm = normalizeCariUnvan(name);
    if (!norm) return null;
    for (var i = 0; i < siparisCariler.length; i++) {
      if (normalizeCariUnvan(siparisCariler[i].unvan) === norm) return siparisCariler[i];
    }
    return null;
  }

  function loadSiparisCariler(done) {
    if (siparisCarilerLoaded) {
      if (done) done(null);
      return;
    }
    if (done) siparisCarilerWaiters.push(done);
    if (siparisCarilerLoading) return;
    if (!supabase) {
      siparisCarilerLoaded = true;
      var noDb = siparisCarilerWaiters.splice(0);
      noDb.forEach(function (fn) { fn(null); });
      return;
    }
    siparisCarilerLoading = true;
    var all = [];
    function finish(err) {
      siparisCarilerLoading = false;
      if (!err) {
        siparisCariler = all;
        siparisCarilerLoaded = true;
      }
      var waiters = siparisCarilerWaiters.splice(0);
      waiters.forEach(function (fn) { fn(err || null); });
    }
    function page(from) {
      supabase.from('cariler').select('unvan,tel,vd,vkn,adres,ilce,il').order('unvan').range(from, from + 999).then(function (res) {
        if (res.error) {
          finish(res.error);
          return;
        }
        var chunk = res.data || [];
        for (var i = 0; i < chunk.length; i++) {
          if (chunk[i] && chunk[i].unvan) all.push(chunk[i]);
        }
        if (chunk.length < 1000 || from > 20000) finish(null);
        else page(from + 1000);
      });
    }
    page(0);
  }

  function closeSiparisBayiDd() {
    siparisBayiActiveIdx = -1;
    if (siparisBayiDd) {
      siparisBayiDd.hidden = true;
      siparisBayiDd.innerHTML = '';
    }
  }

  function placeSiparisBayiDd() {
    if (!siparisBayiDd || !siparisBayi || siparisBayiDd.hidden) return;
    var r = siparisBayi.getBoundingClientRect();
    siparisBayiDd.style.left = Math.round(r.left) + 'px';
    siparisBayiDd.style.top = Math.round(r.bottom + 2) + 'px';
    siparisBayiDd.style.width = Math.round(r.width) + 'px';
  }

  function siparisCariCombinedAdres(c) {
    var a = String(c && c.adres || '').trim();
    var d = normalizeCariUnvan(c && c.ilce);
    var il = normalizeCariUnvan(c && c.il);
    var parts = a ? [a] : [];
    var loc = '';
    if (d && il) loc = d + ' / ' + il;
    else if (d) loc = d;
    else if (il) loc = il;
    if (loc && a.toLocaleUpperCase('tr-TR').slice(-loc.length) !== loc) parts.push(loc);
    return parts.join(' ').trim();
  }

  function siparisCariSubline(c) {
    return [c && c.tel, c && c.vd, c && c.vkn, siparisCariCombinedAdres(c)].filter(function (x) {
      return String(x || '').trim();
    }).join(' · ') || 'Kayıtlı cari';
  }

  function loadSiparisCariUsageStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(SIPARIS_CARI_USAGE_KEY) || '{}');
      siparisCariUsageByMode = raw && typeof raw === 'object' ? raw : {};
    } catch (e) {
      siparisCariUsageByMode = {};
    }
  }

  function persistSiparisCariUsageStore() {
    try { localStorage.setItem(SIPARIS_CARI_USAGE_KEY, JSON.stringify(siparisCariUsageByMode)); } catch (e) {}
  }

  function mergeSiparisCariUsageMap() {
    siparisCariUsageMap = {};
    Object.keys(siparisCariUsageByMode || {}).forEach(function (mode) {
      var m = siparisCariUsageByMode[mode] || {};
      Object.keys(m).forEach(function (cn) {
        var n = Number(m[cn]) || 0;
        if (!cn || n <= 0) return;
        siparisCariUsageMap[cn] = (siparisCariUsageMap[cn] || 0) + n;
      });
    });
  }

  function countSiparisCariUsageRows(rows, field) {
    var map = {};
    (rows || []).forEach(function (row) {
      var cn = normalizeCariUnvan(row && row[field]);
      if (cn) map[cn] = (map[cn] || 0) + 1;
    });
    return map;
  }

  function siparisCariUsageCount(name) {
    return siparisCariUsageMap[normalizeCariUnvan(name)] || 0;
  }

  function sortSiparisCarilerByUsage(list) {
    return (list || []).slice().sort(function (a, b) {
      var da = siparisCariUsageCount(a && a.unvan);
      var db = siparisCariUsageCount(b && b.unvan);
      if (db !== da) return db - da;
      return normalizeCariUnvan(a && a.unvan).localeCompare(normalizeCariUnvan(b && b.unvan), 'tr');
    });
  }

  function loadSiparisCariUsage(done) {
    if (siparisCariUsageLoaded) {
      if (done) done();
      return;
    }
    if (done) siparisCariUsageWaiters.push(done);
    if (siparisCariUsageLoading) return;
    siparisCariUsageLoading = true;
    loadSiparisCariUsageStore();
    mergeSiparisCariUsageMap();
    function finish() {
      mergeSiparisCariUsageMap();
      persistSiparisCariUsageStore();
      siparisCariUsageLoaded = true;
      siparisCariUsageLoading = false;
      var waiters = siparisCariUsageWaiters.splice(0);
      waiters.forEach(function (fn) { fn(); });
    }
    if (!supabase) {
      finish();
      return;
    }
    var needMal = !(siparisCariUsageByMode.mal_teslim && typeof siparisCariUsageByMode.mal_teslim === 'object' && Object.keys(siparisCariUsageByMode.mal_teslim).length);
    var jobs = [
      supabase.from('siparisler').select('bayi').limit(8000).then(function (res) {
        if (res && !res.error) siparisCariUsageByMode.siparis = countSiparisCariUsageRows(res.data, 'bayi');
      })
    ];
    if (needMal) {
      jobs.push(supabase.from('mal_teslimler').select('musteri').limit(8000).then(function (res) {
        if (res && !res.error) siparisCariUsageByMode.mal_teslim = countSiparisCariUsageRows(res.data, 'musteri');
      }));
    }
    Promise.all(jobs).then(finish).catch(finish);
  }

  function bumpSiparisCariUsage(name) {
    var cn = normalizeCariUnvan(name);
    if (!cn) return;
    loadSiparisCariUsageStore();
    var map = siparisCariUsageByMode.siparis && typeof siparisCariUsageByMode.siparis === 'object'
      ? siparisCariUsageByMode.siparis
      : {};
    map[cn] = (Number(map[cn]) || 0) + 1;
    siparisCariUsageByMode.siparis = map;
    persistSiparisCariUsageStore();
    mergeSiparisCariUsageMap();
    siparisCariUsageLoaded = true;
  }

  function cariUnvanBul(name) {
    var c = findSiparisCari(name);
    return c && c.unvan ? c.unvan : '';
  }

  function satMusteriCariIste(name, input, sonra) {
    loadSiparisBayiKaynak(function (err) {
      if (err) {
        openModalUyari('Cari listesi okunamadı.');
        return;
      }
      var unvan = cariUnvanBul(name);
      if (!unvan) {
        openModalUyari('Müşteri carilerden seçilmelidir.');
        if (input) input.focus();
        return;
      }
      if (input) input.value = unvan;
      sonra(unvan);
    });
  }

  function baglaCariSecici(input, dd, sonraki) {
    if (!input || !dd) return null;
    var blurTimer = null;
    var activeIdx = -1;
    function kapat() {
      activeIdx = -1;
      dd.hidden = true;
      dd.innerHTML = '';
    }
    function yerlestir() {
      if (dd.hidden) return;
      var r = input.getBoundingClientRect();
      dd.style.left = Math.round(r.left) + 'px';
      dd.style.top = Math.round(r.bottom + 2) + 'px';
      dd.style.width = Math.round(r.width) + 'px';
    }
    function ciz(focusMode) {
      var typed = focusMode ? input.value : excelTypedValue(input);
      var matches = siparisCariDropdownList(typed, !!focusMode);
      if (!matches.length && !focusMode) matches = siparisCariMatches(typed).slice(0, 60);
      activeIdx = -1;
      if (!matches.length) {
        kapat();
        return;
      }
      dd.innerHTML = '';
      matches.forEach(function (c, idx) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-idx', String(idx));
        btn.setAttribute('data-unvan', c.unvan);
        btn.innerHTML = '<span class="siparis-bayi-dd-name">' + escHtml(c.unvan) + '</span>' +
          '<span class="siparis-bayi-dd-sub">' + escHtml(siparisCariSubline(c)) + '</span>';
        btn.addEventListener('mousedown', function (ev) {
          ev.preventDefault();
          if (blurTimer) {
            clearTimeout(blurTimer);
            blurTimer = null;
          }
          input.value = c.unvan;
          kapat();
          if (sonraki) sonraki.focus();
        });
        dd.appendChild(btn);
      });
      dd.hidden = false;
      yerlestir();
    }
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('focus', function () {
      loadSiparisBayiKaynak(function (err) {
        if (err || document.activeElement !== input) return;
        ciz(true);
      });
    });
    input.addEventListener('click', function () {
      loadSiparisBayiKaynak(function (err) {
        if (err || document.activeElement !== input) return;
        ciz(true);
      });
    });
    input.addEventListener('input', function () {
      loadSiparisBayiKaynak(function (err) {
        if (err || document.activeElement !== input) return;
        ciz(false);
      });
    });
    input.addEventListener('blur', function () {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(function () {
        blurTimer = null;
        kapat();
        var unvan = cariUnvanBul(input.value);
        if (unvan) input.value = unvan;
      }, 140);
    });
    input.addEventListener('keydown', function (e) {
      var buttons = !dd.hidden ? dd.querySelectorAll('button') : [];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!buttons.length) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'ArrowDown') activeIdx = Math.min(buttons.length - 1, activeIdx + 1);
        else activeIdx = Math.max(0, activeIdx < 0 ? 0 : activeIdx - 1);
        for (var i = 0; i < buttons.length; i++) buttons[i].classList.toggle('is-active', i === activeIdx);
        if (buttons[activeIdx]) buttons[activeIdx].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Escape') {
        kapat();
        return;
      }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      if (buttons.length && activeIdx >= 0 && buttons[activeIdx]) {
        input.value = siparisBayiUnvanFromBtn(buttons[activeIdx]);
      } else {
        var unvan = cariUnvanBul(input.value);
        if (unvan) input.value = unvan;
      }
      kapat();
      if (sonraki) sonraki.focus();
    }, true);
    window.addEventListener('resize', yerlestir);
    if (input.closest('.modal-backdrop')) {
      input.closest('.modal-backdrop').addEventListener('scroll', yerlestir, true);
    }
    return { kapat: kapat };
  }

  function siparisCariMatches(query) {
    var q = normalizeCariUnvan(query);
    var starts = [];
    var contains = [];
    for (var i = 0; i < siparisCariler.length; i++) {
      var c = siparisCariler[i];
      var n = normalizeCariUnvan(c.unvan);
      if (!q) starts.push(c);
      else if (n.indexOf(q) === 0) starts.push(c);
      else if (n.indexOf(q) !== -1) contains.push(c);
    }
    return sortSiparisCarilerByUsage(starts).concat(sortSiparisCarilerByUsage(contains));
  }

  function siparisCariDropdownList(query, isFocusOrClick) {
    var q = normalizeCariUnvan(query);
    var list = [];
    if (isFocusOrClick || !q) {
      list = siparisCariler.slice();
    } else {
      return siparisCariMatches(query).slice(0, 60);
    }
    return sortSiparisCarilerByUsage(list).slice(0, 60);
  }

  function siparisBayiUnvanFromBtn(btn) {
    return btn ? String(btn.getAttribute('data-unvan') || '').trim() : '';
  }

  function renderSiparisBayiDd(isFocusOrClick) {
    if (!siparisBayiDd || !siparisBayi) return;
    if (typeof isFocusOrClick === 'boolean') siparisBayiDdMode = isFocusOrClick ? 'focus' : 'input';
    var bayiTyped = siparisBayiDdMode === 'focus' ? siparisBayi.value : excelTypedValue(siparisBayi);
    var matches = siparisCariDropdownList(bayiTyped, siparisBayiDdMode === 'focus');
    if (!matches.length && siparisBayiDdMode !== 'focus') {
      matches = siparisCariMatches(bayiTyped).slice(0, 60);
    }
    siparisBayiActiveIdx = -1;
    if (!matches.length) {
      closeSiparisBayiDd();
      return;
    }
    siparisBayiDd.innerHTML = '';
    matches.forEach(function (c, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-idx', String(idx));
      btn.setAttribute('data-unvan', c.unvan);
      btn.innerHTML = '<span class="siparis-bayi-dd-name">' + escHtml(c.unvan) + '</span>' +
        '<span class="siparis-bayi-dd-sub">' + escHtml(siparisCariSubline(c)) + '</span>';
      btn.addEventListener('mousedown', function (ev) {
        ev.preventDefault();
        if (siparisBayiBlurTimer) {
          clearTimeout(siparisBayiBlurTimer);
          siparisBayiBlurTimer = null;
        }
        siparisBayi.value = c.unvan;
        closeSiparisBayiDd();
        if (siparisCesit) siparisCesit.focus();
      });
      siparisBayiDd.appendChild(btn);
    });
    siparisBayiDd.hidden = false;
    placeSiparisBayiDd();
  }

  function loadSiparisBayiKaynak(done) {
    var left = 2;
    var errOut = null;
    function step(err) {
      if (err && !errOut) errOut = err;
      left -= 1;
      if (left <= 0 && done) done(errOut);
    }
    loadSiparisCariler(step);
    loadSiparisCariUsage(function () { step(null); });
  }

  function cacheSiparisCariLocal(name) {
    try {
      var raw = JSON.parse(localStorage.getItem('iklim_cariler_excel_v1') || 'null');
      if (!Array.isArray(raw)) return;
      var norm = normalizeCariUnvan(name);
      for (var i = 0; i < raw.length; i++) {
        if (normalizeCariUnvan(raw[i] && (raw[i].name || raw[i].unvan)) === norm) return;
      }
      raw.push({ name: name, tel: '', vd: '', vkn: '', adres: '' });
      localStorage.setItem('iklim_cariler_excel_v1', JSON.stringify(raw));
    } catch (e) {}
  }

  function addSiparisCari(name) {
    if (!supabase || !name || siparisCariAdding[name] || findSiparisCari(name)) return;
    siparisCariAdding[name] = true;
    supabase.from('cariler').insert({
      unvan: name,
      unvan_norm: name,
      tel: '',
      vd: '',
      vkn: '',
      adres: '',
      ilce: '',
      il: ''
    }).then(function (res) {
      siparisCariAdding[name] = false;
      if (res.error) {
        if (/duplicate|unique/i.test(res.error.message || '')) {
          if (!findSiparisCari(name)) siparisCariler.push({ unvan: name, tel: '', vd: '', vkn: '', adres: '', ilce: '', il: '' });
          return;
        }
        openModalUyari('Cari kaydedilemedi: ' + (res.error.message || ''));
        return;
      }
      if (!findSiparisCari(name)) siparisCariler.push({ unvan: name, tel: '', vd: '', vkn: '', adres: '', ilce: '', il: '' });
      cacheSiparisCariLocal(name);
      logIslem('Cari eklendi', name);
    });
  }

  function ensureSiparisBayiCari() {
    if (!siparisBayi) return;
    if (!modalSiparis || !modalSiparis.classList.contains('open')) return;
    var name = normalizeCariUnvan(siparisBayi.value);
    if (!name) return;
    closeSiparisBayiDd();
    siparisBayi.value = name;
    if (!siparisCarilerLoaded) {
      loadSiparisBayiKaynak(function (err) {
        if (err) {
          openModalUyari('Cari listesi okunamadı.');
          return;
        }
        ensureSiparisBayiCari();
      });
      return;
    }
    if (findSiparisCari(name)) return;
    if (siparisCariMatches(name).length) {
      if (document.activeElement !== siparisBayi) siparisBayi.focus();
      else renderSiparisBayiDd(false);
      return;
    }
    if (siparisCariWarnedNorm !== name) {
      siparisCariWarnedNorm = name;
      openModalUyari('Bu cari listede yok. Adres, telefon ve TC/Vergi No almayı unutma.');
    }
    addSiparisCari(name);
  }

  var siparisDuzenleId = null;
  var siparisModalBaslik = document.getElementById('siparis-modal-baslik');

  function openModalSiparis() {
    siparisDuzenleId = null;
    if (siparisModalBaslik) siparisModalBaslik.textContent = 'SİPARİŞ FİŞİ';
    yukleSiparisNo();
    if (siparisTarih) siparisTarih.value = bugunIso();
    if (siparisBayi) siparisBayi.value = '';
    if (siparisCesit) { siparisCesit.value = ''; siparisCesitPrevLen = 0; }
    if (siparisTeslimTarihi) siparisTeslimTarihi.value = gunSonraIso(35);
    clearSiparisEkim();
    if (siparisMiktar) siparisMiktar.value = '';
    if (siparisFiyat) siparisFiyat.value = '1,80';
    if (siparisCiftci) siparisCiftci.value = '';
    if (siparisNotlar) siparisNotlar.value = '';
    if (siparisKargo) siparisKargo.checked = false;
    siparisCariWarnedNorm = '';
    siparisNoOnaylandi = false;
    closeSiparisBayiDd();
    updateCesitDatalists();
    siparisCariUsageLoaded = false;
    loadSiparisBayiKaynak(function () {
      if (modalSiparis && modalSiparis.classList.contains('open') && siparisBayi && document.activeElement === siparisBayi) {
        renderSiparisBayiDd(true);
      }
    });
    if (modalSiparis) {
      modalSiparis.classList.add('open');
      modalSiparis.setAttribute('aria-hidden', 'false');
      if (siparisBayi) siparisBayi.focus();
    }
  }

  function closeModalSiparis() {
    if (siparisBayiBlurTimer) {
      clearTimeout(siparisBayiBlurTimer);
      siparisBayiBlurTimer = null;
    }
    closeSiparisBayiDd();
    closeSiparisMiktarUyari(false);
    siparisDuzenleId = null;
    if (siparisModalBaslik) siparisModalBaslik.textContent = 'SİPARİŞ FİŞİ';
    if (modalSiparis) {
      modalSiparis.classList.remove('open');
      modalSiparis.setAttribute('aria-hidden', 'true');
    }
  }

  if (btnSiparis) btnSiparis.addEventListener('click', openModalSiparis);
  document.querySelectorAll('[data-modal-close="siparis"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSiparis);
  });
  if (siparisBayi) {
    siparisBayi.addEventListener('focus', function () {
      loadSiparisBayiKaynak(function (err) { if (!err) renderSiparisBayiDd(true); });
    });
    siparisBayi.addEventListener('click', function () {
      loadSiparisBayiKaynak(function (err) { if (!err) renderSiparisBayiDd(true); });
    });
    siparisBayi.addEventListener('input', function (ev) {
      var typed = siparisBayi.value;
      loadSiparisBayiKaynak(function (err) {
        if (err) return;
        excelCompleteCariInput(siparisBayi, ev, typed);
        renderSiparisBayiDd(false);
      });
    });
    siparisBayi.addEventListener('blur', function () {
      if (siparisBayiBlurTimer) clearTimeout(siparisBayiBlurTimer);
      siparisBayiBlurTimer = setTimeout(function () {
        siparisBayiBlurTimer = null;
        closeSiparisBayiDd();
        ensureSiparisBayiCari();
      }, 140);
    });
    siparisBayi.addEventListener('keydown', function (e) {
      var buttons = siparisBayiDd && !siparisBayiDd.hidden ? siparisBayiDd.querySelectorAll('button') : [];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!buttons.length) return;
        e.preventDefault();
        if (e.key === 'ArrowDown') siparisBayiActiveIdx = Math.min(buttons.length - 1, siparisBayiActiveIdx + 1);
        else siparisBayiActiveIdx = Math.max(0, siparisBayiActiveIdx < 0 ? 0 : siparisBayiActiveIdx - 1);
        for (var i = 0; i < buttons.length; i++) buttons[i].classList.toggle('is-active', i === siparisBayiActiveIdx);
        if (buttons[siparisBayiActiveIdx]) buttons[siparisBayiActiveIdx].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Escape') {
        closeSiparisBayiDd();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (buttons.length && siparisBayiActiveIdx >= 0 && buttons[siparisBayiActiveIdx]) {
          siparisBayi.value = siparisBayiUnvanFromBtn(buttons[siparisBayiActiveIdx]);
        } else if (buttons.length === 1) {
          siparisBayi.value = siparisBayiUnvanFromBtn(buttons[0]);
        }
        closeSiparisBayiDd();
        if (siparisCesit) siparisCesit.focus();
      }
    });
  }
  if (modalSiparis) {
    modalSiparis.addEventListener('scroll', placeSiparisBayiDd, true);
  }
  window.addEventListener('resize', placeSiparisBayiDd);
  if (siparisCesit) {
    siparisCesit.addEventListener('focus', function () {
      if (siparisBayiBlurTimer) {
        clearTimeout(siparisBayiBlurTimer);
        siparisBayiBlurTimer = null;
      }
      closeSiparisBayiDd();
      ensureSiparisBayiCari();
    });
    siparisCesit.addEventListener('input', function (ev) {
      excelCompleteCesitInput(siparisCesit, ev);
      siparisCesitPrevLen = excelTypedValue(siparisCesit).length;
      fillSiparisEkim();
    });
    siparisCesit.addEventListener('change', fillSiparisEkim);
    siparisCesit.addEventListener('blur', fillSiparisEkim);
  }
  if (siparisTeslimTarihi) {
    siparisTeslimTarihi.addEventListener('change', fillSiparisEkim);
    siparisTeslimTarihi.addEventListener('input', fillSiparisEkim);
    siparisTeslimTarihi.addEventListener('blur', fillSiparisEkim);
  }
  if (modalSiparis) {
    modalSiparis.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('.siparis-gun-hafta')) {
        ev.preventDefault();
        openYetistirmeForSiparisHafta();
      }
    });
  }
  onEnterGoNext(siparisNo, siparisTarih);
  onEnterGoNext(siparisTarih, siparisBayi);
  onEnterGoNext(siparisCesit, siparisTeslimTarihi);
  onEnterGoNext(siparisTeslimTarihi, siparisMiktar);
  onEnterGoNext(siparisFiyat, siparisCiftci);
  onEnterGoNext(siparisCiftci, siparisNotlar);
  onEnterGoNext(siparisNotlar, document.getElementById('btn-siparis-onay'));
  var SIPARIS_MIKTAR_KAT = 300;
  var modalSiparisMiktarUyari = document.getElementById('modal-siparis-miktar-uyari');
  var siparisMiktarUyariMesaj = document.getElementById('modal-siparis-miktar-uyari-mesaj');
  var siparisMiktarSecenekAlt = document.getElementById('siparis-miktar-secenek-alt');
  var siparisMiktarSecenekUst = document.getElementById('siparis-miktar-secenek-ust');
  var btnSiparisMiktarUyariTamam = document.getElementById('btn-siparis-miktar-uyari-tamam');
  var miktarUyariKaynak = null;
  var miktarUyariSonraki = null;

  function siparisMiktarGecerli(n) {
    return n != null && n >= SIPARIS_MIKTAR_KAT && n % SIPARIS_MIKTAR_KAT === 0;
  }

  function siparisMiktarOneriler(n) {
    var alt = Math.floor(n / SIPARIS_MIKTAR_KAT) * SIPARIS_MIKTAR_KAT;
    var ust = Math.ceil(n / SIPARIS_MIKTAR_KAT) * SIPARIS_MIKTAR_KAT;
    if (alt < SIPARIS_MIKTAR_KAT) alt = 0;
    if (ust < SIPARIS_MIKTAR_KAT) ust = SIPARIS_MIKTAR_KAT;
    return { alt: alt, ust: ust };
  }

  function closeSiparisMiktarUyari(focusField) {
    if (modalSiparisMiktarUyari) {
      modalSiparisMiktarUyari.classList.remove('open');
      modalSiparisMiktarUyari.setAttribute('aria-hidden', 'true');
    }
    if (focusField && miktarUyariKaynak) miktarUyariKaynak.focus();
  }

  function setSiparisMiktarSecenek(btn, value) {
    if (!btn) return;
    if (value >= SIPARIS_MIKTAR_KAT) {
      btn.hidden = false;
      btn.textContent = formatNum(value);
      btn.setAttribute('data-miktar', String(value));
    } else {
      btn.hidden = true;
      btn.textContent = '';
      btn.removeAttribute('data-miktar');
    }
  }

  function openSiparisMiktarUyari(n) {
    miktarUyariKaynak = siparisMiktar;
    miktarUyariSonraki = siparisFiyat;
    if (siparisMiktarUyariMesaj) siparisMiktarUyariMesaj.textContent = 'Sipariş 300 ve katları şeklinde olmak zorundadır.';
    var oneri = siparisMiktarOneriler(n);
    setSiparisMiktarSecenek(siparisMiktarSecenekAlt, oneri.alt);
    setSiparisMiktarSecenek(siparisMiktarSecenekUst, oneri.ust);
    if (modalSiparisMiktarUyari) {
      modalSiparisMiktarUyari.classList.add('open');
      modalSiparisMiktarUyari.setAttribute('aria-hidden', 'false');
    }
  }

  function openSatMiktarUyari(n) {
    miktarUyariKaynak = satMiktar;
    miktarUyariSonraki = satNotlar;
    if (siparisMiktarUyariMesaj) siparisMiktarUyariMesaj.textContent = 'Satış 300 ve katları şeklinde olmak zorundadır.';
    var oneri = siparisMiktarOneriler(n);
    setSiparisMiktarSecenek(siparisMiktarSecenekAlt, oneri.alt);
    setSiparisMiktarSecenek(siparisMiktarSecenekUst, oneri.ust);
    if (modalSiparisMiktarUyari) {
      modalSiparisMiktarUyari.classList.add('open');
      modalSiparisMiktarUyari.setAttribute('aria-hidden', 'false');
    }
  }

  function satMiktarKontrol() {
    var miktar = parseMiktar(satMiktar && satMiktar.value);
    if (miktar === null) return true;
    if (siparisMiktarGecerli(miktar)) return true;
    openSatMiktarUyari(miktar);
    return false;
  }

  function siparisMiktarKontrol() {
    var miktar = parseMiktar(siparisMiktar && siparisMiktar.value);
    if (miktar === null) return true;
    if (siparisMiktarGecerli(miktar)) return true;
    openSiparisMiktarUyari(miktar);
    return false;
  }

  function applySiparisMiktarSecenek(btn) {
    var n = btn ? parseInt(btn.getAttribute('data-miktar') || '', 10) : NaN;
    if (!miktarUyariKaynak || isNaN(n) || n < SIPARIS_MIKTAR_KAT) return;
    miktarUyariKaynak.value = formatMiktarBinlik(String(n));
    closeSiparisMiktarUyari(false);
    if (miktarUyariSonraki) miktarUyariSonraki.focus();
  }

  if (siparisMiktar) {
    siparisMiktar.addEventListener('input', function () {
      this.value = formatMiktarBinlik(this.value);
    });
    siparisMiktar.addEventListener('blur', function () {
      if (!modalSiparis || !modalSiparis.classList.contains('open')) return;
      if (modalSiparisMiktarUyari && modalSiparisMiktarUyari.classList.contains('open')) return;
      siparisMiktarKontrol();
    });
    siparisMiktar.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (!siparisMiktarKontrol()) return;
      if (siparisFiyat) siparisFiyat.focus();
    });
  }
  if (siparisMiktarSecenekAlt) {
    siparisMiktarSecenekAlt.addEventListener('click', function () {
      applySiparisMiktarSecenek(siparisMiktarSecenekAlt);
    });
  }
  if (siparisMiktarSecenekUst) {
    siparisMiktarSecenekUst.addEventListener('click', function () {
      applySiparisMiktarSecenek(siparisMiktarSecenekUst);
    });
  }
  if (btnSiparisMiktarUyariTamam) {
    btnSiparisMiktarUyariTamam.addEventListener('click', function () {
      closeSiparisMiktarUyari(true);
    });
  }
  document.querySelectorAll('[data-modal-close="siparis-miktar-uyari"]').forEach(function (btn) {
    if (btn === btnSiparisMiktarUyariTamam) return;
    btn.addEventListener('click', function () {
      closeSiparisMiktarUyari(true);
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!modalSiparisMiktarUyari || !modalSiparisMiktarUyari.classList.contains('open')) return;
    e.preventDefault();
    closeSiparisMiktarUyari(true);
  });
  if (siparisFiyat) {
    siparisFiyat.addEventListener('input', function () {
      this.value = formatSiparisFiyat(this.value);
    });
  }
  var btnSiparisOnay = document.getElementById('btn-siparis-onay');
  if (btnSiparisOnay) {
    btnSiparisOnay.addEventListener('click', function () {
      var sipNo = (siparisNo && siparisNo.value || '').trim();
      var tarih = (siparisTarih && siparisTarih.value || '').trim();
      var bayi = (siparisBayi && siparisBayi.value || '').trim();
      var cesit = canonicalizeCesitAd(siparisCesit && siparisCesit.value);
      var teslimTarihi = (siparisTeslimTarihi && siparisTeslimTarihi.value || '').trim();
      var miktar = parseMiktar(siparisMiktar && siparisMiktar.value);
      if (!sipNo) {
        openModalUyari('Sipariş no giriniz.');
        return;
      }
      if (!tarih) {
        openModalUyari('Tarih giriniz.');
        if (siparisTarih) siparisTarih.focus();
        return;
      }
      if (!bayi) {
        openModalUyari('Bayi adı giriniz.');
        if (siparisBayi) siparisBayi.focus();
        return;
      }
      if (!cesit) {
        openModalUyari('Çeşit giriniz.');
        if (siparisCesit) siparisCesit.focus();
        return;
      }
      if (!teslimTarihi) {
        openModalUyari('Teslim tarihi giriniz.');
        if (siparisTeslimTarihi) siparisTeslimTarihi.focus();
        return;
      }
      if (miktar === null || miktar < 1) {
        openModalUyari('Miktar 1 veya daha fazla olmalıdır.');
        if (siparisMiktar) siparisMiktar.focus();
        return;
      }
      if (!siparisMiktarGecerli(miktar)) {
        openSiparisMiktarUyari(miktar);
        if (siparisMiktar) siparisMiktar.focus();
        return;
      }
      var sipNoSayi = siparisNoSayi(sipNo);
      if (!sipNoSayi) {
        openModalUyari('Sipariş no giriniz.');
        if (siparisNo) siparisNo.focus();
        return;
      }
      if (!supabase) {
        openModalUyari('Sipariş kaydedilemedi. Veritabanı bağlantısı yok.');
        return;
      }
      var fiyat = parseSiparisFiyat(siparisFiyat && siparisFiyat.value);
      var ekimTarihi = (siparisEkimTarihi && siparisEkimTarihi.value || '').trim() || null;
      var gunSayisi = siparisNoSayi(siparisGun && siparisGun.value) || null;
      var ciftci = (siparisCiftci && siparisCiftci.value || '').trim() || null;
      var notlar = (siparisNotlar && siparisNotlar.value || '').trim() || null;
      var kargo = !!(siparisKargo && siparisKargo.checked);
      var unlock = submitLock(btnSiparisOnay);
      var payload = {
        siparis_no: sipNoSayi,
        tarih: tarih,
        bayi: bayi,
        cesit: cesit,
        teslim_tarihi: teslimTarihi,
        ekim_tarihi: ekimTarihi,
        gun_sayisi: gunSayisi,
        miktar: miktar,
        fiyat: fiyat,
        ciftci: ciftci,
        notlar: notlar,
        kargo: kargo
      };
      var duzenleme = !!siparisDuzenleId;
      function siparisKaydiBitti() {
        if (!duzenleme) {
          kaydetSiparisNo(sipNoSayi);
          siparisNoOnaylandi = true;
        }
        bumpSiparisCariUsage(bayi);
        logIslem(duzenleme ? 'Sipariş değiştir' : 'Sipariş', joinLogDetay([
          'No ' + sipNoSayi,
          bayi,
          cesit,
          logSayi(miktar)
        ]));
        ensureSiparisBayiCari();
        closeModalSiparis();
        kontrolSiparisEkim();
        if (modalSiparisler && modalSiparisler.classList.contains('open')) yukleSiparislerListe();
      }
      function siparisKaydet() {
        var kaydet = siparisDuzenleId
          ? supabase.from('siparisler').update(payload).eq('id', siparisDuzenleId)
          : supabase.from('siparisler').insert(payload);
        return kaydet.then(function (res) {
          if (res.error) {
            if (/duplicate|unique|siparis_no/i.test(res.error.message || '')) {
              openModalUyari('Bu sipariş no zaten kayıtlı.');
              if (siparisNo) siparisNo.focus();
              return;
            }
            openModalUyari((duzenleme ? 'Sipariş değiştirilemedi: ' : 'Sipariş kaydedilemedi: ') + supabaseErrorMsg(res.error));
            return;
          }
          siparisKaydiBitti();
        });
      }
      siparisKaydet().then(unlock, unlock);
    });
  }

  var btnEkim = document.getElementById('btn-ekim');
  var btnEkimSayi = document.getElementById('btn-ekim-sayi');
  var modalEkim = document.getElementById('modal-ekim');
  var ekimOzet = document.getElementById('ekim-ozet');
  var ekimListBody = document.getElementById('ekim-list-body');
  var siparisEkimCache = [];

  function ekimEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function siparisEkimGunFarki(ekimIso) {
    var ekim = parseIsoDateLocal(ekimIso);
    var bugun = parseIsoDateLocal(bugunIso());
    if (!ekim || !bugun) return null;
    return Math.round((ekim.getTime() - bugun.getTime()) / 86400000);
  }

  function siparisEkimGrubu(diff) {
    if (diff == null) return null;
    if (diff < 0) return 'gecen';
    if (diff <= 1) return 'gun1';
    if (diff <= 3) return 'gun3';
    if (diff <= 7) return 'hafta1';
    return null;
  }

  function siparisViyolYazi(miktar) {
    var n = Number(miktar);
    if (!isFinite(n) || n <= 0) return '—';
    return formatNum(n / 300);
  }

  function ekimKalanYazi(diff) {
    if (diff == null) return '—';
    if (diff < 0) return Math.abs(diff) + ' gün geçti';
    if (diff === 0) return 'Bugün';
    if (diff === 1) return '1 gün';
    return diff + ' gün';
  }

  function siparisEkimGruplari(list) {
    var gruplar = { gecen: [], gun1: [], gun3: [], hafta1: [], sonra: [] };
    var tarihsiz = 0;
    (list || []).forEach(function (r) {
      var ekim = toSortableIsoDate(r && r.ekim_tarihi);
      if (!ekim) {
        tarihsiz += 1;
        return;
      }
      var diff = siparisEkimGunFarki(ekim);
      var grup = siparisEkimGrubu(diff) || 'sonra';
      gruplar[grup].push({ row: r, ekim: ekim, diff: diff });
    });
    ['gecen', 'gun1', 'gun3', 'hafta1', 'sonra'].forEach(function (key) {
      gruplar[key].sort(function (a, b) {
        if (a.ekim !== b.ekim) return a.ekim < b.ekim ? -1 : 1;
        return (Number(a.row.siparis_no) || 0) - (Number(b.row.siparis_no) || 0);
      });
    });
    return { gruplar: gruplar, sonra: gruplar.sonra.length, tarihsiz: tarihsiz };
  }

  function siparisEkimYakinSayisi(sonuc) {
    var g = sonuc.gruplar;
    return g.gecen.length + g.gun1.length + g.gun3.length + g.hafta1.length;
  }

  function guncelleEkimButon(sonuc) {
    if (!btnEkim || !btnEkimSayi) return;
    var n = sonuc ? siparisEkimYakinSayisi(sonuc) : 0;
    var gecen = sonuc ? sonuc.gruplar.gecen.length : 0;
    btnEkim.classList.toggle('has-gecen', gecen > 0);
    if (n > 0) {
      btnEkimSayi.hidden = false;
      btnEkimSayi.textContent = String(n);
      btnEkim.setAttribute('aria-label', 'Ekim, ' + n + ' sipariş');
    } else {
      btnEkimSayi.hidden = true;
      btnEkimSayi.textContent = '';
      btnEkim.setAttribute('aria-label', 'Ekim');
    }
  }

  function renderEkimGrup(baslik, key, items) {
    if (!items.length) return '';
    var html = '<section class="ekim-grup ekim-grup-' + key + '"><h4>' + baslik + ' (' + items.length + ')</h4>';
    html += '<table class="panel-table"><thead><tr>' +
      '<th class="ekim-sec"><input type="checkbox" class="ekim-sec-grup" aria-label="' + ekimEsc(baslik) + ' tümünü seç" /></th>' +
      '<th>Sip. no</th><th>Bayi</th><th>Çeşit</th><th>Ekim tarihi</th><th>Kalan</th><th>Teslim tarihi</th><th>Miktar</th><th>Viyol</th>' +
      '</tr></thead><tbody>';
    items.forEach(function (item) {
      var r = item.row;
      html += '<tr>' +
        '<td class="ekim-sec"><input type="checkbox" class="ekim-sec-row" data-id="' + ekimEsc(r.id) + '" aria-label="Sipariş ' + ekimEsc(r.siparis_no) + '" /></td>' +
        '<td class="px-4 py-2">' + ekimEsc(r.siparis_no) + '</td>' +
        '<td class="px-4 py-2">' + ekimEsc(r.bayi || '—') + '</td>' +
        '<td class="px-4 py-2">' + ekimEsc(canonicalizeCesitAd(r.cesit) || r.cesit || '—') + '</td>' +
        '<td class="px-4 py-2">' + ekimEsc(formatDate(item.ekim)) + '</td>' +
        '<td class="px-4 py-2">' + ekimEsc(ekimKalanYazi(item.diff)) + '</td>' +
        '<td class="px-4 py-2">' + ekimEsc(formatDate(r.teslim_tarihi)) + '</td>' +
        '<td class="px-4 py-2">' + ekimEsc(formatNum(r.miktar)) + '</td>' +
        '<td class="px-4 py-2">' + ekimEsc(siparisViyolYazi(r.miktar)) + '</td>' +
        '</tr>';
    });
    html += '</tbody></table></section>';
    return html;
  }

  function renderSiparisEkimListe(list) {
    var sonuc = siparisEkimGruplari(list);
    guncelleEkimButon(sonuc);
    if (!ekimListBody) return sonuc;
    var yakin = siparisEkimYakinSayisi(sonuc);
    if (ekimOzet) {
      ekimOzet.textContent = yakin
        ? 'Ekimi yaklaşan ' + yakin + ' sipariş var.'
        : 'Ekimi yaklaşan sipariş yok.';
    }
    var html = '';
    html += renderEkimGrup('Ekimi geçenler', 'gecen', sonuc.gruplar.gecen);
    html += renderEkimGrup('1 gün kalanlar', 'gun1', sonuc.gruplar.gun1);
    html += renderEkimGrup('3 gün kalanlar', 'gun3', sonuc.gruplar.gun3);
    html += renderEkimGrup('1 hafta kalanlar', 'hafta1', sonuc.gruplar.hafta1);
    html += renderEkimGrup('1 haftadan sonra', 'sonra', sonuc.gruplar.sonra);
    if (!html) html = '<p class="ekim-bos">Kayıt yok</p>';
    if (sonuc.tarihsiz) html += '<p class="ekim-not">Ekim tarihi olmayan ' + sonuc.tarihsiz + ' sipariş var.</p>';
    ekimListBody.innerHTML = html;
    return sonuc;
  }

  function yukleSiparisEkim(sonra) {
    if (!supabase) {
      if (ekimOzet) ekimOzet.textContent = 'Veritabanı bağlantısı yok.';
      if (ekimListBody) ekimListBody.innerHTML = '';
      if (sonra) sonra(null);
      return;
    }
    function ekimSiparisleriGeldi(res) {
      if (res.error) {
        if (ekimOzet) ekimOzet.textContent = 'Siparişler okunamadı: ' + supabaseErrorMsg(res.error);
        if (ekimListBody) ekimListBody.innerHTML = '';
        if (sonra) sonra(null);
        return;
      }
      siparisEkimCache = res.data || [];
      var sonuc = renderSiparisEkimListe(siparisEkimCache);
      if (sonra) sonra(sonuc);
    }
    supabase.from('siparisler').select('id,siparis_no,bayi,cesit,ekim_tarihi,teslim_tarihi,miktar,notlar,kargo').order('ekim_tarihi', { ascending: true }).then(ekimSiparisleriGeldi);
  }

  function kontrolSiparisEkim() {
    yukleSiparisEkim();
  }

  var modalEkimDikkat = document.getElementById('modal-ekim-dikkat');
  var ekimDikkatListe = document.getElementById('ekim-dikkat-liste');
  var ekimDikkatAcilistaGosterildi = false;

  function siparisEkimIkiGunKalanlar(list) {
    var items = [];
    (list || []).forEach(function (r) {
      var ekim = toSortableIsoDate(r && r.ekim_tarihi);
      if (!ekim) return;
      if (siparisEkimGunFarki(ekim) !== 2) return;
      items.push({ row: r, ekim: ekim });
    });
    items.sort(function (a, b) {
      return (Number(a.row.siparis_no) || 0) - (Number(b.row.siparis_no) || 0);
    });
    return items;
  }

  function closeModalEkimDikkat() {
    if (!modalEkimDikkat) return;
    modalEkimDikkat.classList.remove('open');
    modalEkimDikkat.setAttribute('aria-hidden', 'true');
  }

  function gosterEkimIkiGunUyarisi() {
    if (ekimDikkatAcilistaGosterildi) return;
    var items = siparisEkimIkiGunKalanlar(siparisEkimCache);
    if (!items.length || !modalEkimDikkat) return;
    ekimDikkatAcilistaGosterildi = true;
    if (ekimDikkatListe) {
      ekimDikkatListe.innerHTML = items.map(function (item) {
        var r = item.row;
        return '<li>Sip. ' + ekimEsc(r.siparis_no) + ' · ' + ekimEsc(r.bayi || '—') + ' · ' +
          ekimEsc(canonicalizeCesitAd(r.cesit) || r.cesit || '—') + '<br>Ekim ' + ekimEsc(formatDate(item.ekim)) +
          ' · ' + ekimEsc(formatNum(r.miktar)) + '</li>';
      }).join('');
    }
    modalEkimDikkat.classList.add('open');
    modalEkimDikkat.setAttribute('aria-hidden', 'false');
  }

  var modalEkimKontrol = document.getElementById('modal-ekim-kontrol');
  var ekimKontrolAcilistaGosterildi = false;

  function closeModalEkimKontrol() {
    if (!modalEkimKontrol) return;
    modalEkimKontrol.classList.remove('open');
    modalEkimKontrol.setAttribute('aria-hidden', 'true');
  }

  function gosterEkimKontrolUyarisi(sonuc) {
    if (ekimKontrolAcilistaGosterildi) return;
    if (!sonuc || !modalEkimKontrol) return;
    if (siparisEkimYakinSayisi(sonuc) <= 0) return;
    if (siparisEkimIkiGunKalanlar(siparisEkimCache).length) return;
    ekimKontrolAcilistaGosterildi = true;
    modalEkimKontrol.classList.add('open');
    modalEkimKontrol.setAttribute('aria-hidden', 'false');
  }

  function kontrolSiparisEkimAcilis() {
    yukleSiparisEkim(function (sonuc) {
      gosterEkimIkiGunUyarisi();
      gosterEkimKontrolUyarisi(sonuc);
    });
  }

  document.querySelectorAll('[data-modal-close="ekim-dikkat"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalEkimDikkat);
  });
  document.querySelectorAll('[data-modal-close="ekim-kontrol"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalEkimKontrol);
  });
  var btnEkimKontrolTamam = document.getElementById('btn-ekim-kontrol-tamam');
  if (btnEkimKontrolTamam) {
    btnEkimKontrolTamam.addEventListener('click', function () {
      closeModalEkimKontrol();
      openModalEkim();
    });
  }

  function openModalEkim() {
    if (!modalEkim) return;
    if (ekimOzet) ekimOzet.textContent = 'Siparişlerin ekim tarihleri kontrol ediliyor.';
    if (ekimListBody) ekimListBody.innerHTML = '';
    modalEkim.classList.add('open');
    modalEkim.setAttribute('aria-hidden', 'false');
    yukleSiparisEkim();
  }

  function closeModalEkim() {
    if (!modalEkim) return;
    modalEkim.classList.remove('open');
    modalEkim.setAttribute('aria-hidden', 'true');
  }

  function guncelleEkimSecim() {
    if (!ekimListBody) return;
    ekimListBody.querySelectorAll('.ekim-grup').forEach(function (grup) {
      var all = grup.querySelector('.ekim-sec-grup');
      var boxes = grup.querySelectorAll('.ekim-sec-row');
      var checked = grup.querySelectorAll('.ekim-sec-row:checked');
      if (all) all.checked = boxes.length > 0 && checked.length === boxes.length;
    });
  }

  var btnEkimYap = document.getElementById('btn-ekim-yap');
  var modalEkimYap = document.getElementById('modal-ekim-yap');
  var ekimYapOzet = document.getElementById('ekim-yap-ozet');
  var ekimYapTarih = document.getElementById('ekim-yap-tarih');
  var ekimYapNo = document.getElementById('ekim-yap-no');
  var btnEkimYapOnay = document.getElementById('btn-ekim-yap-onay');
  var ekimYapSecilen = [];
  var ekimYapNoElle = false;
  var ekimYapMenuNo = 0;

  function seciliEkimSiparisler() {
    if (!ekimListBody) return [];
    var ids = [];
    ekimListBody.querySelectorAll('.ekim-sec-row:checked').forEach(function (cb) {
      var id = cb.getAttribute('data-id');
      if (id) ids.push(id);
    });
    return siparisEkimCache.filter(function (r) { return ids.indexOf(String(r.id)) !== -1; });
  }

  function ekimYapOrtakTarih(rows) {
    var tarih = '';
    for (var i = 0; i < rows.length; i++) {
      var iso = toIsoDate(rows[i].ekim_tarihi) || '';
      if (!iso) return '';
      if (!tarih) tarih = iso;
      else if (tarih !== iso) return '';
    }
    return tarih;
  }

  function ekimYapOrtakCesit(rows) {
    var cesit = '';
    for (var i = 0; i < rows.length; i++) {
      var ad = canonicalizeCesitAd(rows[i].cesit) || rows[i].cesit || '';
      if (!ad) return '';
      if (!cesit) cesit = ad;
      else if (!cesitAdEsit(cesit, ad)) return '';
    }
    return cesit;
  }

  function doldurEkimYapNo() {
    if (!ekimYapNo || ekimYapNoElle || !supabase) return;
    var tarih = (ekimYapTarih && ekimYapTarih.value || '').trim();
    var cesit = ekimYapOrtakCesit(ekimYapSecilen);
    if (!tarih || !cesit) {
      ekimYapNo.value = '';
      return;
    }
    supabase.from('fide_stok').select('cesit,ekim_tarihi,ekim_no').eq('ekim_tarihi', tarih).is('deleted_at', null).then(function (res) {
      if (ekimYapNoElle) return;
      if ((ekimYapTarih && ekimYapTarih.value || '').trim() !== tarih) return;
      var bulunan = '';
      (res.data || []).forEach(function (r) {
        if (!cesitAdEsit(r.cesit, cesit)) return;
        var no = parseEkimNo(r.ekim_no);
        if (no && !bulunan) bulunan = no;
        else if (no && bulunan && bulunan !== no) bulunan = '';
      });
      ekimYapNo.value = bulunan;
    });
  }

  function doldurEkimYapTarihMenu() {
    if (!ekimYapTarih) return;
    var token = ++ekimYapMenuNo;
    var istenen = ekimYapOrtakTarih(ekimYapSecilen);
    var tarihler = {};
    var haftaBas = gunSonraIso(-7);
    var bugun = bugunIso();
    function yaz() {
      if (token !== ekimYapMenuNo || !ekimYapTarih) return;
      var list = Object.keys(tarihler).sort();
      ekimYapTarih.innerHTML = '<option value="">Seçin...</option>';
      list.forEach(function (iso) {
        var opt = document.createElement('option');
        opt.value = iso;
        opt.textContent = formatDate(iso);
        ekimYapTarih.appendChild(opt);
      });
      ekimYapTarih.value = (istenen && tarihler[istenen]) ? istenen : '';
      doldurEkimYapNo();
    }
    if (!supabase) {
      yaz();
      return;
    }
    supabase.from('fide_stok').select('cesit,ekim_tarihi').is('deleted_at', null).then(function (res) {
      if (token !== ekimYapMenuNo) return;
      (res.data || []).forEach(function (r) {
        var uygun = false;
        for (var i = 0; i < ekimYapSecilen.length; i++) {
          var ad = canonicalizeCesitAd(ekimYapSecilen[i].cesit) || ekimYapSecilen[i].cesit || '';
          if (ad && cesitAdEsit(r.cesit, ad)) { uygun = true; break; }
        }
        if (!uygun) return;
        var iso = toIsoDate(r.ekim_tarihi) || toSortableIsoDate(r.ekim_tarihi);
        if (iso && iso >= haftaBas && iso <= bugun) tarihler[iso] = true;
      });
      yaz();
    });
  }

  function closeModalEkimYap() {
    ekimYapSecilen = [];
    ekimYapNoElle = false;
    ekimYapMenuNo += 1;
    if (!modalEkimYap) return;
    modalEkimYap.classList.remove('open');
    modalEkimYap.setAttribute('aria-hidden', 'true');
  }

  function openModalEkimYap() {
    var secilen = seciliEkimSiparisler();
    if (!secilen.length) {
      openModalUyari('Ekilecek sipariş seçiniz.');
      return;
    }
    ekimYapSecilen = secilen;
    ekimYapNoElle = false;
    if (ekimYapOzet) {
      ekimYapOzet.textContent = secilen.map(function (r) {
        return 'Sip. ' + r.siparis_no + ' · ' + (r.bayi || '—') + ' · ' + formatNum(r.miktar);
      }).join(' | ');
    }
    if (ekimYapTarih) {
      ekimYapTarih.innerHTML = '<option value="">Seçin...</option>';
      ekimYapTarih.value = '';
    }
    if (ekimYapNo) ekimYapNo.value = '';
    if (modalEkimYap) {
      modalEkimYap.classList.add('open');
      modalEkimYap.setAttribute('aria-hidden', 'false');
    }
    doldurEkimYapTarihMenu();
    if (ekimYapTarih) ekimYapTarih.focus();
  }

  if (btnEkim) btnEkim.addEventListener('click', openModalEkim);
  document.querySelectorAll('[data-modal-close="ekim"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalEkim);
  });
  if (btnEkimYap) btnEkimYap.addEventListener('click', openModalEkimYap);
  if (ekimYapTarih) ekimYapTarih.addEventListener('change', function () {
    ekimYapNoElle = false;
    doldurEkimYapNo();
  });
  if (ekimYapNo) ekimYapNo.addEventListener('input', function () {
    ekimYapNoElle = true;
  });
  function ekimYapGrupBul(stokRows, cesit, ekimNo) {
    var ad = canonicalizeCesitAd(cesit) || cesit || '';
    var aday = (stokRows || []).filter(function (r) {
      if (!ad || !cesitAdEsit(r.cesit, ad)) return false;
      if (!ekimNo) return true;
      return parseEkimNo(r.ekim_no) === ekimNo;
    });
    if (aday.length === 1) return { row: aday[0] };
    if (!aday.length) {
      return { hata: ekimNo ? 'Bu ekim no ile ekim bulunamadı.' : 'Bu tarihte ekim bulunamadı.' };
    }
    return { hata: 'Bu tarihte birden fazla ekim var. Ekim no giriniz.' };
  }

  function ekimYapSatisaDonustur(isler) {
    var i = 0;
    var yapilan = 0;
    function bitti(hata) {
      if (btnEkimYapOnay) {
        btnEkimYapOnay.disabled = false;
        btnEkimYapOnay.removeAttribute('aria-busy');
      }
      if (yapilan) {
        closeModalEkimYap();
        kontrolSiparisEkim();
        if (modalSiparisler && modalSiparisler.classList.contains('open')) yukleSiparislerListe();
        loadStok();
      }
      if (hata) openModalUyari(hata);
    }
    function sonraki() {
      if (i >= isler.length) {
        bitti();
        return;
      }
      var is = isler[i++];
      var sip = is.siparis;
      var stokId = is.stok.id;
      var musteri = String(sip.bayi || '').trim();
      var teslimTarihi = toIsoDate(sip.teslim_tarihi);
      var miktar = Number(sip.miktar) || 0;
      var notlar = String(sip.notlar || '').trim() || null;
      var kargo = !!sip.kargo;
      var satOk = false;
      var extraOnce = null;
      var extraSonra = null;
      supabase.from('satislar').insert({
        fide_id: stokId,
        musteri_adi: musteri,
        teslim_tarihi: teslimTarihi,
        miktar: miktar,
        satis_tarihi: new Date().toISOString(),
        notlar: notlar,
        kargo: kargo
      }).then(function (res) {
        if (res.error) {
          bitti('Satış kaydedilemedi: ' + supabaseErrorMsg(res.error));
          return null;
        }
        satOk = true;
        return supabase.from('fide_stok').select('extra_fide').eq('id', stokId).maybeSingle();
      }).then(function (r) {
        if (!satOk) return null;
        if (!r || !r.data) {
          yapilan += 1;
          bitti('Satış kaydedildi ama stok okunamadı. Stoku kontrol edin.');
          return null;
        }
        var extra = (r.data.extra_fide != null ? Number(r.data.extra_fide) : 0);
        if (isNaN(extra)) extra = 0;
        extraOnce = extra;
        extraSonra = extra - miktar;
        return supabase.from('fide_stok').update({ extra_fide: extraSonra }).eq('id', stokId);
      }).then(function (upd) {
        if (!upd) return null;
        if (upd.error) {
          yapilan += 1;
          bitti('Satış kaydedildi ama stok düşülemedi: ' + supabaseErrorMsg(upd.error));
          return null;
        }
        logIslem('Satış', joinLogDetay([
          stokLogLabel(is.stok),
          musteri,
          logOk(extraOnce, extraSonra)
        ]));
        markStokHareket(stokId);
        return supabase.from('siparisler').delete().eq('id', sip.id);
      }).then(function (sil) {
        if (!sil) return;
        if (sil.error) {
          yapilan += 1;
          bitti('Satış kaydedildi ama sipariş silinemedi: ' + supabaseErrorMsg(sil.error));
          return;
        }
        yapilan += 1;
        sonraki();
      }).catch(function () {
        bitti('Satış kaydedilemedi.');
      });
    }
    if (btnEkimYapOnay) {
      btnEkimYapOnay.disabled = true;
      btnEkimYapOnay.setAttribute('aria-busy', 'true');
    }
    sonraki();
  }

  if (btnEkimYapOnay) btnEkimYapOnay.addEventListener('click', function () {
    var tarih = (ekimYapTarih && ekimYapTarih.value || '').trim();
    if (!tarih) {
      openModalUyari('Ekim tarihi seçiniz.');
      if (ekimYapTarih) ekimYapTarih.focus();
      return;
    }
    if (!ekimYapSecilen.length) {
      openModalUyari('Ekilecek sipariş seçiniz.');
      return;
    }
    if (!supabase) {
      openModalUyari('Satış kaydedilemedi. Veritabanı bağlantısı yok.');
      return;
    }
    var ekimNo = parseEkimNo(ekimYapNo && ekimYapNo.value);
    var ids = ekimYapSecilen.map(function (r) { return r.id; });
    var unlock = submitLock(btnEkimYapOnay);
    supabase.from('siparisler').select('id,siparis_no,bayi,cesit,teslim_tarihi,miktar,notlar,kargo').in('id', ids).then(function (sipRes) {
      if (sipRes.error) {
        unlock();
        openModalUyari('Siparişler okunamadı: ' + supabaseErrorMsg(sipRes.error));
        return;
      }
      var siparisler = (sipRes.data || []).slice().sort(function (a, b) {
        return (Number(a.siparis_no) || 0) - (Number(b.siparis_no) || 0);
      });
      if (siparisler.length !== ids.length) {
        unlock();
        openModalUyari('Seçilen sipariş bulunamadı.');
        return;
      }
      for (var s = 0; s < siparisler.length; s++) {
        var sip = siparisler[s];
        var musteri = String(sip.bayi || '').trim();
        var teslimTarihi = toIsoDate(sip.teslim_tarihi);
        var miktar = Number(sip.miktar);
        if (!musteri) {
          unlock();
          openModalUyari('Sipariş ' + sip.siparis_no + ' için bayi yok.');
          return;
        }
        if (!teslimTarihi) {
          unlock();
          openModalUyari('Sipariş ' + sip.siparis_no + ' için teslim tarihi yok.');
          return;
        }
        if (!siparisMiktarGecerli(miktar)) {
          unlock();
          openModalUyari('Sipariş ' + sip.siparis_no + ' miktarı 300 ve katları olmalıdır.');
          return;
        }
      }
      loadSiparisBayiKaynak(function (cariErr) {
        if (cariErr) {
          unlock();
          openModalUyari('Cari listesi okunamadı.');
          return;
        }
        for (var c = 0; c < siparisler.length; c++) {
          var cariUnvan = cariUnvanBul(siparisler[c].bayi);
          if (!cariUnvan) {
            unlock();
            openModalUyari('Sipariş ' + siparisler[c].siparis_no + ' bayisi carilerde yok: ' + siparisler[c].bayi);
            return;
          }
          siparisler[c].bayi = cariUnvan;
        }
      supabase.from('fide_stok').select('id,cesit,ekim_tarihi,ekim_no,extra_fide').eq('ekim_tarihi', tarih).is('deleted_at', null).then(function (stokRes) {
        if (stokRes.error) {
          unlock();
          openModalUyari('Ekim grubu okunamadı: ' + supabaseErrorMsg(stokRes.error));
          return;
        }
        var stokRows = (stokRes.data || []).filter(function (r) {
          var iso = toIsoDate(r.ekim_tarihi) || toSortableIsoDate(r.ekim_tarihi);
          return iso === tarih;
        });
        var isler = [];
        var ihtiyac = {};
        for (var k = 0; k < siparisler.length; k++) {
          var bulunan = ekimYapGrupBul(stokRows, siparisler[k].cesit, ekimNo);
          if (bulunan.hata) {
            unlock();
            openModalUyari('Sipariş ' + siparisler[k].siparis_no + ': ' + bulunan.hata);
            return;
          }
          isler.push({ siparis: siparisler[k], stok: bulunan.row });
          var sid = String(bulunan.row.id);
          ihtiyac[sid] = (ihtiyac[sid] || 0) + (Number(siparisler[k].miktar) || 0);
          if (bulunan.row.extra_fide == null) bulunan.row.extra_fide = 0;
        }
        var eksik = false;
        Object.keys(ihtiyac).forEach(function (sid) {
          var row = stokRows.filter(function (r) { return String(r.id) === sid; })[0];
          var extra = row && row.extra_fide != null ? Number(row.extra_fide) : 0;
          if (isNaN(extra)) extra = 0;
          if (ihtiyac[sid] > extra) eksik = true;
        });
        function baslat() {
          unlock();
          ekimYapSatisaDonustur(isler);
        }
        if (eksik) {
          unlock();
          openModalOnay(
            'Bu grupta sattığınız miktar kadar extra fide yok. Yine de satmak istiyor musunuz?',
            baslat,
            { confirmText: 'Evet', cancelText: 'Hayır' }
          );
        } else {
          baslat();
        }
      }).catch(function () {
        unlock();
        openModalUyari('Ekim grubu okunamadı.');
      });
      });
    }).catch(function () {
      unlock();
      openModalUyari('Siparişler okunamadı.');
    });
  });
  document.querySelectorAll('[data-modal-close="ekim-yap"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalEkimYap);
  });
  if (ekimListBody) {
    ekimListBody.addEventListener('change', function (e) {
      if (e.target && e.target.classList.contains('ekim-sec-grup')) {
        var grup = e.target.closest('.ekim-grup');
        var checked = !!e.target.checked;
        if (grup) grup.querySelectorAll('.ekim-sec-row').forEach(function (cb) { cb.checked = checked; });
      }
      if (e.target && (e.target.classList.contains('ekim-sec-grup') || e.target.classList.contains('ekim-sec-row'))) {
        guncelleEkimSecim();
      }
    });
  }

  var btnSiparisler = document.getElementById('btn-siparisler');
  var modalSiparisler = document.getElementById('modal-siparisler');
  var siparislerOzet = document.getElementById('siparisler-ozet');
  var siparislerListBody = document.getElementById('siparisler-list-body');
  var siparislerCache = [];

  function siparisFiyatYazi(n) {
    if (n == null || n === '') return '—';
    var num = Number(n);
    if (isNaN(num)) return '—';
    return num.toFixed(2).replace('.', ',');
  }

  function siparisTarihInput(val) {
    var s = String(val || '').trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  function seciliSiparisler() {
    if (!siparislerListBody) return [];
    var ids = [];
    siparislerListBody.querySelectorAll('.siparisler-sec-row:checked').forEach(function (cb) {
      var id = cb.getAttribute('data-id');
      if (id) ids.push(id);
    });
    return siparislerCache.filter(function (r) { return ids.indexOf(String(r.id)) !== -1; });
  }

  function guncelleSiparislerSecim() {
    var secilen = seciliSiparisler();
    var all = document.getElementById('siparisler-sec-all');
    var boxes = siparislerListBody ? siparislerListBody.querySelectorAll('.siparisler-sec-row') : [];
    if (all) all.checked = boxes.length > 0 && secilen.length === boxes.length;
    var foot = document.getElementById('siparisler-secilen-toplam');
    if (foot) {
      var miktar = 0;
      secilen.forEach(function (r) { miktar += Number(r.miktar) || 0; });
      foot.textContent = secilen.length
        ? 'Seçilen ' + secilen.length + ' sipariş · ' + formatNum(miktar)
        : '';
    }
  }

  function renderSiparislerListe(list) {
    if (!siparislerListBody) return;
    var rows = (list || []).slice().sort(function (a, b) {
      return (Number(b.siparis_no) || 0) - (Number(a.siparis_no) || 0);
    });
    siparislerCache = rows;
    if (siparislerOzet) {
      siparislerOzet.textContent = rows.length
        ? rows.length + ' sipariş var.'
        : 'Kayıtlı sipariş yok.';
    }
    if (!rows.length) {
      siparislerListBody.innerHTML = '<p class="ekim-bos">Kayıt yok</p>';
      guncelleSiparislerSecim();
      return;
    }
    var toplamMiktar = 0;
    var html = '<table class="panel-table"><thead><tr>' +
      '<th class="siparisler-sec"><input type="checkbox" id="siparisler-sec-all" aria-label="Tümünü seç" /></th>' +
      '<th>Sip. no</th><th>Tarih</th><th>Bayi</th><th>Çeşit</th><th>Teslim tarihi</th><th>Ekim tarihi</th><th>Miktar</th><th>Fiyatı</th><th>Çiftçi</th><th>Notlar</th><th>Kargo</th><th>İşlem</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      toplamMiktar += Number(r.miktar) || 0;
      html += '<tr>' +
        '<td class="siparisler-sec"><input type="checkbox" class="siparisler-sec-row" data-id="' + ekimEsc(r.id) + '" aria-label="Sipariş ' + ekimEsc(r.siparis_no) + '" /></td>' +
        '<td>' + ekimEsc(r.siparis_no) + '</td>' +
        '<td>' + ekimEsc(formatDate(r.tarih)) + '</td>' +
        '<td>' + ekimEsc(r.bayi || '—') + '</td>' +
        '<td>' + ekimEsc(canonicalizeCesitAd(r.cesit) || r.cesit || '—') + '</td>' +
        '<td>' + ekimEsc(formatDate(r.teslim_tarihi)) + '</td>' +
        '<td>' + ekimEsc(formatDate(r.ekim_tarihi)) + '</td>' +
        '<td>' + ekimEsc(formatNum(r.miktar)) + '</td>' +
        '<td>' + ekimEsc(siparisFiyatYazi(r.fiyat)) + '</td>' +
        '<td>' + ekimEsc(r.ciftci || '—') + '</td>' +
        '<td>' + ekimEsc(r.notlar || '—') + '</td>' +
        '<td>' + (r.kargo ? 'Evet' : 'Hayır') + '</td>' +
        '<td><div class="siparisler-islem">' +
          '<button type="button" class="btn-siparis-satir-degistir" data-id="' + ekimEsc(r.id) + '">Değiştir</button>' +
          '<button type="button" class="btn-siparis-satir-iptal" data-id="' + ekimEsc(r.id) + '">İptal</button>' +
        '</div></td>' +
        '</tr>';
    });
    html += '</tbody><tfoot><tr>' +
      '<td colspan="7">Toplam</td>' +
      '<td>' + ekimEsc(formatNum(toplamMiktar)) + '</td>' +
      '<td colspan="4"></td>' +
      '<td id="siparisler-secilen-toplam"></td>' +
      '</tr></tfoot></table>';
    siparislerListBody.innerHTML = html;
    guncelleSiparislerSecim();
  }

  function yukleSiparislerListe() {
    if (!supabase) {
      if (siparislerOzet) siparislerOzet.textContent = 'Veritabanı bağlantısı yok.';
      if (siparislerListBody) siparislerListBody.innerHTML = '';
      return;
    }
    if (siparislerOzet) siparislerOzet.textContent = 'Siparişler yükleniyor.';
    function siparislerListeGeldi(res) {
      if (res.error) {
        if (siparislerOzet) siparislerOzet.textContent = 'Siparişler okunamadı: ' + supabaseErrorMsg(res.error);
        if (siparislerListBody) siparislerListBody.innerHTML = '';
        return;
      }
      renderSiparislerListe(res.data || []);
    }
    supabase.from('siparisler').select('id,siparis_no,tarih,bayi,cesit,teslim_tarihi,ekim_tarihi,miktar,fiyat,ciftci,notlar,kargo').order('siparis_no', { ascending: false }).then(siparislerListeGeldi);
  }

  function openModalSiparisler() {
    if (!modalSiparisler) return;
    modalSiparisler.classList.add('open');
    modalSiparisler.setAttribute('aria-hidden', 'false');
    yukleSiparislerListe();
  }

  function closeModalSiparisler() {
    if (!modalSiparisler) return;
    modalSiparisler.classList.remove('open');
    modalSiparisler.setAttribute('aria-hidden', 'true');
  }


  function openModalSiparisDuzenle(row) {
    if (!row) return;
    siparisDuzenleId = row.id;
    if (siparisModalBaslik) siparisModalBaslik.textContent = 'SİPARİŞ DEĞİŞTİR';
    if (siparisNo) siparisNo.value = String(row.siparis_no || '');
    if (siparisTarih) siparisTarih.value = siparisTarihInput(row.tarih);
    if (siparisBayi) siparisBayi.value = row.bayi || '';
    if (siparisCesit) { siparisCesit.value = canonicalizeCesitAd(row.cesit) || row.cesit || ''; siparisCesitPrevLen = 0; }
    if (siparisTeslimTarihi) siparisTeslimTarihi.value = siparisTarihInput(row.teslim_tarihi);
    if (siparisMiktar) siparisMiktar.value = formatNum(row.miktar);
    if (siparisFiyat) siparisFiyat.value = row.fiyat == null || row.fiyat === '' ? '1,80' : siparisFiyatYazi(row.fiyat);
    if (siparisCiftci) siparisCiftci.value = row.ciftci || '';
    if (siparisNotlar) siparisNotlar.value = row.notlar || '';
    if (siparisKargo) siparisKargo.checked = !!row.kargo;
    siparisCariWarnedNorm = '';
    siparisNoOnaylandi = false;
    closeSiparisBayiDd();
    updateCesitDatalists();
    fillSiparisEkim();
    if (modalSiparis) {
      modalSiparis.classList.add('open');
      modalSiparis.setAttribute('aria-hidden', 'false');
      if (siparisBayi) siparisBayi.focus();
    }
  }

  function iptalSiparisler(rows) {
    if (!rows || !rows.length) {
      openModalUyari('Sipariş seçiniz.');
      return;
    }
    var mesaj = rows.length === 1
      ? 'Sipariş ' + rows[0].siparis_no + ' iptal edilecek. Emin misiniz?'
      : rows.length + ' sipariş iptal edilecek. Emin misiniz?';
    openModalOnay(mesaj, function () {
      if (!supabase) {
        openModalUyari('Sipariş iptal edilemedi. Veritabanı bağlantısı yok.');
        return;
      }
      var ids = rows.map(function (r) { return r.id; });
      supabase.from('siparisler').delete().in('id', ids).then(function (res) {
        if (res.error) {
          openModalUyari('Sipariş iptal edilemedi: ' + supabaseErrorMsg(res.error));
          return;
        }
        logIslem('Sipariş iptal', rows.map(function (r) { return 'No ' + r.siparis_no; }).join(', '));
        kontrolSiparisEkim();
        yukleSiparislerListe();
      });
    }, { confirmText: 'İptal' });
  }

  if (btnSiparisler) btnSiparisler.addEventListener('click', openModalSiparisler);
  document.querySelectorAll('[data-modal-close="siparisler"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSiparisler);
  });
  if (siparislerListBody) {
    siparislerListBody.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'siparisler-sec-all') {
        var checked = !!e.target.checked;
        siparislerListBody.querySelectorAll('.siparisler-sec-row').forEach(function (cb) { cb.checked = checked; });
      }
      if (e.target && (e.target.id === 'siparisler-sec-all' || e.target.classList.contains('siparisler-sec-row'))) {
        guncelleSiparislerSecim();
      }
    });
    siparislerListBody.addEventListener('click', function (e) {
      var degistir = e.target.closest('.btn-siparis-satir-degistir');
      if (degistir) {
        var id = degistir.getAttribute('data-id');
        var row = siparislerCache.filter(function (r) { return String(r.id) === String(id); })[0];
        openModalSiparisDuzenle(row);
        return;
      }
      var iptal = e.target.closest('.btn-siparis-satir-iptal');
      if (iptal) {
        var iptalId = iptal.getAttribute('data-id');
        var iptalRow = siparislerCache.filter(function (r) { return String(r.id) === String(iptalId); })[0];
        if (iptalRow) iptalSiparisler([iptalRow]);
      }
    });
  }
  onEnterGoNext(satTeslimTarihi, satMiktar);
  onEnterGoNext(satNotlar, document.getElementById('btn-sat-onay'));
  var satCariSecici = baglaCariSecici(satMusteri, document.getElementById('sat-musteri-dd'), satTeslimTarihi);
  function closeSatCariDd() {
    if (satCariSecici) satCariSecici.kapat();
  }
  if (satMiktar) {
    satMiktar.addEventListener('input', function () {
      this.value = formatMiktarBinlik(this.value);
    });
    satMiktar.addEventListener('blur', function () {
      if (!modalSat || !modalSat.classList.contains('open')) return;
      if (modalSiparisMiktarUyari && modalSiparisMiktarUyari.classList.contains('open')) return;
      satMiktarKontrol();
    });
    satMiktar.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (!satMiktarKontrol()) return;
      if (satNotlar) satNotlar.focus();
    });
  }
  var btnSatOnay = document.getElementById('btn-sat-onay');
  if (btnSatOnay) {
    btnSatOnay.addEventListener('click', function () {
      if (!satStokId || !supabase) { closeModalSat(); return; }
      var musteri = (satMusteri && satMusteri.value || '').trim();
      var teslimTarihi = (satTeslimTarihi && satTeslimTarihi.value || '').trim();
      var miktar = parseMiktar(satMiktar && satMiktar.value);
      if (!musteri) {
        openModalUyari('Müşteri ismi giriniz.');
        if (satMusteri) satMusteri.focus();
        return;
      }
      if (!teslimTarihi) {
        openModalUyari('Teslim tarihi giriniz.');
        if (satTeslimTarihi) satTeslimTarihi.focus();
        return;
      }
      if (miktar === null || miktar < 1) {
        openModalUyari('Kaç adet 1 veya daha fazla olmalıdır.');
        if (satMiktar) satMiktar.focus();
        return;
      }
      if (!siparisMiktarGecerli(miktar)) {
        openSatMiktarUyari(miktar);
        if (satMiktar) satMiktar.focus();
        return;
      }
      satMusteriCariIste(musteri, satMusteri, function (cariUnvan) {
      musteri = cariUnvan;
      var notlar = (satNotlar && satNotlar.value || '').trim() || null;
      var kargo = !!(satKargo && satKargo.checked);
      var stokId = satStokId;

      function kaydetSatis() {
        var unlock = submitLock(btnSatOnay);
        var satOk = false;
        var extraOnce = null;
        var extraSonra = null;
        supabase.from('satislar').insert({
          fide_id: stokId,
          musteri_adi: musteri,
          teslim_tarihi: teslimTarihi,
          miktar: miktar,
          satis_tarihi: new Date().toISOString(),
          notlar: notlar,
          kargo: kargo
        }).then(function (res) {
          if (res.error) {
            openModalUyari('Satış kaydedilemedi: ' + supabaseErrorMsg(res.error));
            return null;
          }
          satOk = true;
          return supabase.from('fide_stok').select('extra_fide').eq('id', stokId).maybeSingle();
        }).then(function (r) {
          if (!satOk) return null;
          if (!r || !r.data) {
            openModalUyari('Satış kaydedildi ama stok okunamadı. Stoku kontrol edin.');
            closeModalSat();
            loadStok();
            return null;
          }
          var extra = (r.data.extra_fide != null ? Number(r.data.extra_fide) : 0);
          if (isNaN(extra)) extra = 0;
          extraOnce = extra;
          extraSonra = extra - miktar;
          return supabase.from('fide_stok').update({ extra_fide: extraSonra }).eq('id', stokId);
        }).then(function (upd) {
          if (!upd) return;
          if (upd.error) {
            openModalUyari('Satış kaydedildi ama stok düşülemedi: ' + supabaseErrorMsg(upd.error));
          }
          logIslem('Satış', joinLogDetay([
            stokLogLabel(stokId),
            musteri,
            logOk(extraOnce, extraSonra)
          ]));
          markStokHareket(stokId);
          closeModalSat();
          loadStok();
        }).finally(unlock);
      }

      supabase.from('fide_stok').select('extra_fide').eq('id', stokId).maybeSingle().then(function (res) {
        if (res.error) {
          openModalUyari('Stok kontrol edilemedi: ' + supabaseErrorMsg(res.error));
          return;
        }
        var extra = (res.data && res.data.extra_fide != null) ? Number(res.data.extra_fide) : 0;
        if (isNaN(extra)) extra = 0;
        if (miktar > extra) {
          openModalOnay(
            'Bu grupta sattığınız miktar kadar extra fide yok. Yine de satmak istiyor musunuz?',
            kaydetSatis,
            { confirmText: 'Evet', cancelText: 'Hayır' }
          );
        } else {
          kaydetSatis();
        }
      });
      });
    });
  }

  var btnDegistirOnay = document.getElementById('btn-degistir-onay');
  if (btnDegistirOnay) {
    btnDegistirOnay.addEventListener('click', function () {
      if (!editingStokId || !supabase) return;
      var cesit = canonicalizeCesitAd(degistirCesit && degistirCesit.value);
      var ekim = (degistirEkim && degistirEkim.value || '').trim() || null;
      var ekimNo = parseEkimNo(degistirEkimNo && degistirEkimNo.value);
      var teslim = (degistirTeslim && degistirTeslim.value || '').trim() || null;
      var ekilen = parseMiktar(degistirEkilen && degistirEkilen.value);
      var cikan = parseMiktar(degistirCikan && degistirCikan.value);
      var extra = parseMiktar(degistirExtra && degistirExtra.value);
      var adres = parseStokAdres(degistirAdres && degistirAdres.value);
      if (!cesit) {
        openModalUyari('Çeşit giriniz.');
        if (degistirCesit) degistirCesit.focus();
        return;
      }
      if (!ekim) {
        openModalUyari('Ekim tarihi giriniz.');
        if (degistirEkim) degistirEkim.focus();
        return;
      }
      if (ekilen === null || ekilen < 1) {
        openModalUyari('Ekilen viyol sayısı giriniz.');
        if (degistirEkilen) degistirEkilen.focus();
        return;
      }
      if (cikan === null) cikan = 0;
      if (cikan < 0) {
        openModalUyari('Çıkan fide negatif olamaz.');
        if (degistirCikan) degistirCikan.focus();
        return;
      }
      if (cikan > ekilen) {
        openModalUyari('Çıkan fide, ekilen viyolden fazla olamaz.');
        if (degistirCikan) degistirCikan.focus();
        return;
      }
      if (extra === null) extra = 0;
      if (extra < 0) {
        openModalUyari('Extra fide negatif olamaz.');
        if (degistirExtra) degistirExtra.focus();
        return;
      }
      var origEkilen = editingDegistirOrigEkilen != null ? editingDegistirOrigEkilen : 0;
      var ekimNorm = ekim ? String(ekim).slice(0, 10) : '';
      var ekimChanged = ekimNorm !== (editingDegistirOrigEkim || '');
      var origRowNow = stok.find(function (x) { return String(x.id) === String(editingStokId); });
      var cesitChanged = !cesitAdEsit(cesit, origRowNow && origRowNow.cesit);
      if (ekimChanged || cesitChanged) teslim = teslimTarihiFromYetistirme(cesit, ekim);
      if (!editingDegistirExtraManual) {
        if (hasStokHareket(editingStokId)) {
          var origCikanSave = editingDegistirOrigCikan != null ? editingDegistirOrigCikan : 0;
          var origExtraSave = editingDegistirOrigExtra != null ? editingDegistirOrigExtra : 0;
          extra = origExtraSave + (extraUretimBaz(cikan, ekilen) - extraUretimBaz(origCikanSave, origEkilen));
          if (extra < 0) extra = 0;
        } else {
          extra = extraUretimEksiSatilan(cikan, ekilen, editingDegistirSatilan);
        }
      }
      var unlock = submitLock(btnDegistirOnay);
      var payload = {
        cesit: cesit,
        ekim_tarihi: ekim,
        teslim_tarihi: teslim,
        ekilen_miktar: ekilen,
        cikan_fide: cikan,
        extra_fide: extra,
        adres: adres || null
      };
      var origRow = stok.find(function (x) { return String(x.id) === String(editingStokId); });
      var origEkimNo = origRow ? parseEkimNo(origRow.ekim_no) : null;
      if (ekimNo || origEkimNo) payload.ekim_no = ekimNo;
      supabase.from('fide_stok').update(payload).eq('id', editingStokId).then(function (res) {
        if (res.error) {
          openModalUyari('Kayıt güncellenemedi: ' + supabaseErrorMsg(res.error));
          return;
        }
        var sonraSnap = {
          cesit: cesit,
          ekim_tarihi: ekim,
          teslim_tarihi: teslim,
          ekilen_miktar: ekilen,
          cikan_fide: cikan,
          extra_fide: extra,
          adres: adres,
          ekim_no: ekimNo
        };
        logIslem('Kayıt değiştir', joinLogDetay([
          'id ' + editingStokId,
          'önce: ' + stokOzetSatir(origRow || {}),
          'sonra: ' + stokOzetSatir(sonraSnap)
        ]));
        closeModalDegistir();
        loadStok();
      }).finally(unlock);
    });
  }

  var modalKimeSatildi = document.getElementById('modal-kime-satildi');
  var modalKimeSatildiTitle = document.getElementById('modal-kime-satildi-title');
  var modalKimeSatildiEkim = document.getElementById('modal-kime-satildi-ekim');
  var modalKimeSatildiBody = document.getElementById('modal-kime-satildi-body');
  var modalKimeSatildiToplam = document.getElementById('modal-kime-satildi-toplam');
  var kimeSatildiFideId = null;

  var modalTeslim = document.getElementById('modal-teslim');
  var modalTeslimTbody = document.getElementById('modal-teslim-tbody');
  var modalTeslimEdilenler = document.getElementById('modal-teslim-edilenler');
  var modalTeslimEdilenlerTbody = document.getElementById('modal-teslim-edilenler-tbody');
  var teslimDisplayRows = [];
  var teslimEdilenlerDisplayRows = [];
  var teslimFilterMusteri = [];
  var teslimFilterTeslim = [];
  var teslimEdilenlerFilterTarih = [];
  var teslimEdilenlerFilterMusteri = [];
  var teslimEdilenlerFilterTeslim = [];

  function fillTeslimFilterSelects() {
    var cesit = uniqSorted(teslimDisplayRows.map(function (r) { return r.cesitStr; }));
    var musteri = uniqSorted(teslimDisplayRows.map(function (r) { return r.musteri; }));
    var ekim = uniqSorted(teslimDisplayRows.map(function (r) { return r.ekimStr; }), true);
    var teslim = uniqSorted(teslimDisplayRows.map(function (r) { return r.teslim; }), true);
    var adet = uniqSorted(teslimDisplayRows.map(function (r) { return r.miktarNum; }));
    function setOptions(id, values) {
      var sel = document.getElementById(id);
      if (!sel) return;
      var prev = sel.value;
      sel.innerHTML = '<option value="">Tümü</option>';
      values.forEach(function (v) {
        var opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        sel.appendChild(opt);
      });
      if (prev && Array.prototype.some.call(sel.options, function (o) { return o.value === prev; })) sel.value = prev;
    }
    setOptions('teslim-filter-cesit', cesit);
    setOptions('teslim-filter-ekim', ekim);
    setOptions('teslim-filter-adet', adet);
    teslimFilterMusteri = fillListMultiFilter(document.getElementById('teslim-filter-musteri-wrap'), musteri, teslimFilterMusteri, 'musteri');
    teslimFilterTeslim = fillListMultiFilter(document.getElementById('teslim-filter-teslim-wrap'), teslim, teslimFilterTeslim, 'tarih');
  }

  function fillTeslimEdilenlerFilterSelects() {
    var tarih = uniqSorted(teslimEdilenlerDisplayRows.map(function (r) { return r.tarih; }), true);
    var cesit = uniqSorted(teslimEdilenlerDisplayRows.map(function (r) { return r.cesitStr; }));
    var musteri = uniqSorted(teslimEdilenlerDisplayRows.map(function (r) { return r.musteri; }));
    var ekim = uniqSorted(teslimEdilenlerDisplayRows.map(function (r) { return r.ekimStr; }), true);
    var teslim = uniqSorted(teslimEdilenlerDisplayRows.map(function (r) { return r.teslim; }), true);
    var adet = uniqSorted(teslimEdilenlerDisplayRows.map(function (r) { return r.miktarNum; }));
    function setOptions(id, values) {
      var sel = document.getElementById(id);
      if (!sel) return;
      var prev = sel.value;
      sel.innerHTML = '<option value="">Tümü</option>';
      values.forEach(function (v) {
        var opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        sel.appendChild(opt);
      });
      if (prev && Array.prototype.some.call(sel.options, function (o) { return o.value === prev; })) sel.value = prev;
    }
    setOptions('teslim-edilenler-filter-cesit', cesit);
    setOptions('teslim-edilenler-filter-ekim', ekim);
    setOptions('teslim-edilenler-filter-adet', adet);
    teslimEdilenlerFilterTarih = fillListMultiFilter(document.getElementById('teslim-edilenler-filter-tarih-wrap'), tarih, teslimEdilenlerFilterTarih, 'tarih');
    teslimEdilenlerFilterMusteri = fillListMultiFilter(document.getElementById('teslim-edilenler-filter-musteri-wrap'), musteri, teslimEdilenlerFilterMusteri, 'musteri');
    teslimEdilenlerFilterTeslim = fillListMultiFilter(document.getElementById('teslim-edilenler-filter-teslim-wrap'), teslim, teslimEdilenlerFilterTeslim, 'tarih');
  }

  function getTeslimFilteredRows() {
    var fKargo = (document.getElementById('teslim-filter-kargo') || {}).value || '';
    var fCesit = (document.getElementById('teslim-filter-cesit') || {}).value || '';
    var fEkim = (document.getElementById('teslim-filter-ekim') || {}).value || '';
    var fAdet = (document.getElementById('teslim-filter-adet') || {}).value || '';
    return teslimDisplayRows.filter(function (r) {
      var kargoOk = fKargo === '' || (fKargo === '1' && r.kargo) || (fKargo === '0' && !r.kargo);
      return kargoOk && (fCesit === '' || r.cesitStr === fCesit) && multiFilterIncludes(teslimFilterMusteri, r.musteri) && (fEkim === '' || r.ekimStr === fEkim) && multiFilterIncludes(teslimFilterTeslim, r.teslim) && (fAdet === '' || r.miktarNum === fAdet);
    }).sort(function (a, b) {
      var cmp = displayDateSortKey(a.teslim).localeCompare(displayDateSortKey(b.teslim));
      if (cmp) return cmp;
      return displayDateSortKey(a.ekimStr).localeCompare(displayDateSortKey(b.ekimStr));
    });
  }

  function downloadTeslimExcel() {
    var rows = getTeslimFilteredRows();
    if (!rows.length) {
      openModalUyari('Aktarılacak kayıt yok.');
      return;
    }
    if (typeof XLSX === 'undefined' || !XLSX.utils) {
      openModalUyari('Excel kütüphanesi yüklenemedi. Sayfayı yenileyip tekrar deneyin.');
      return;
    }
    var unescapeHtml = function (s) {
      return String(s == null ? '' : s)
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');
    };
    var displayText = function (v) {
      return unescapeHtml(v == null ? '' : v);
    };
    var toJsDate = function (str) {
      var s = displayText(str);
      if (!s || s === '—') return null;
      var dmy = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
      if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
      var iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
      return null;
    };
    var headers = ['Çeşit', 'Müşteri', 'Teslim Tarihi', 'Adet', 'Not', 'Ekim Tarihi', 'Kargo'];
    var aoa = [headers];
    var toplam = 0;
    var colLens = headers.map(function (h) { return String(h).length; });
    rows.forEach(function (r) {
      var adet = Number(r.miktarRaw);
      if (isNaN(adet)) adet = 0;
      toplam += adet;
      var row = [
        displayText(r.cesitStr),
        displayText(r.musteri),
        toJsDate(r.teslim) || displayText(r.teslim),
        adet,
        displayText(r.notStr === '—' ? '' : r.notStr),
        toJsDate(r.ekimStr) || displayText(r.ekimStr),
        r.kargo ? 'Evet' : 'Hayır'
      ];
      row.forEach(function (v, i) {
        var len = (i === 3) ? formatNum(v).length : (v instanceof Date ? 10 : String(v == null ? '' : v).length);
        if (len > colLens[i]) colLens[i] = len;
      });
      aoa.push(row);
    });
    aoa.push(['Toplam', '', '', toplam, '', '', '']);
    if (formatNum(toplam).length > colLens[3]) colLens[3] = formatNum(toplam).length;

    var thinBorder = { style: 'thin', color: { rgb: '000000' } };
    var borderAll = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };
    var alignCenter = { horizontal: 'center', vertical: 'center', wrapText: false };
    var styleBase = { alignment: alignCenter, border: borderAll };
    var styleHead = {
      alignment: alignCenter,
      border: borderAll,
      font: { bold: true },
      fill: { patternType: 'solid', fgColor: { rgb: 'E0F2FE' } }
    };
    var styleTotal = {
      alignment: alignCenter,
      border: borderAll,
      font: { bold: true }
    };

    var ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    ws['!cols'] = colLens.map(function (len) {
      return { wch: Math.min(40, Math.max(10, len + 2)) };
    });
    var range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    var lastRow = range.e.r;
    var lastCol = range.e.c;
    var rowH = { hpt: 22, hpx: 22 };
    ws['!rows'] = [];
    for (var rh = 0; rh <= lastRow; rh++) ws['!rows'][rh] = { hpt: rowH.hpt, hpx: rowH.hpx };
    for (var R = 0; R <= lastRow; R++) {
      var isHead = R === 0;
      var isTotal = R === lastRow;
      var rowHasValue = false;
      for (var C0 = 0; C0 <= lastCol; C0++) {
        var c0 = ws[XLSX.utils.encode_cell({ r: R, c: C0 })];
        if (c0 && c0.v != null && c0.v !== '') { rowHasValue = true; break; }
      }
      if (!rowHasValue) continue;
      for (var C = 0; C <= lastCol; C++) {
        var addr = XLSX.utils.encode_cell({ r: R, c: C });
        var cell = ws[addr];
        if (!cell) {
          cell = { t: 's', v: '' };
          ws[addr] = cell;
        }
        if (typeof cell.v === 'number' && C === 3) {
          cell.t = 'n';
          cell.z = '#,##0';
        }
        if (!isTotal && (C === 2 || C === 5) && (cell.t === 'd' || cell.v instanceof Date)) {
          cell.t = 'd';
          cell.z = 'dd/mm/yyyy';
        }
        if (isHead) cell.s = styleHead;
        else if (isTotal) cell.s = styleTotal;
        else cell.s = styleBase;
      }
    }

    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Teslim edilecekler');
    var d = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var fileName = 'teslim-edilecekler-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.xlsx';
    XLSX.writeFile(wb, fileName, { bookType: 'xlsx', cellDates: true });
  }

  function downloadTeslimJpg() {
    var rows = getTeslimFilteredRows();
    if (!rows.length) {
      openModalUyari('Aktarılacak kayıt yok.');
      return;
    }
    var logoImg = new Image();
    logoImg.onload = function () { renderTeslimJpgDownload(rows, logoImg); };
    logoImg.onerror = function () { renderTeslimJpgDownload(rows, null); };
    logoImg.src = '/meldus/logo.png';
  }

  function renderTeslimJpgDownload(list, logoImg) {
    var unescapeHtml = function (s) {
      return String(s == null ? '' : s)
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');
    };
    var textOf = function (v) { return unescapeHtml(v == null ? '' : v); };
    var pad = 18;
    var rowH = 34;
    var wCesit = 150;
    var wMusteri = 200;
    var wTeslim = 118;
    var wAdet = 96;
    var wNot = 200;
    var wEkim = 118;
    var wKargo = 78;
    var W = pad * 2 + wCesit + wMusteri + wTeslim + wAdet + wNot + wEkim + wKargo;
    var titleH = 52;
    var footerH = 52;
    var colXs = [0, wCesit, wCesit + wMusteri, wCesit + wMusteri + wTeslim, wCesit + wMusteri + wTeslim + wAdet, wCesit + wMusteri + wTeslim + wAdet + wNot, wCesit + wMusteri + wTeslim + wAdet + wNot + wEkim];
    var colWs = [wCesit, wMusteri, wTeslim, wAdet, wNot, wEkim, wKargo];
    var headers = ['Çeşit', 'Müşteri', 'Teslim Tarihi', 'Adet', 'Not', 'Ekim Tarihi', 'Kargo'];
    var exportScale = 3;
    var maxPageH = 1120;
    var rowsPerPage = Math.max(8, Math.floor((maxPageH - pad * 2 - titleH - rowH - footerH) / rowH));
    var pageCount = Math.max(1, Math.ceil(list.length / rowsPerPage));
    var toplam = list.reduce(function (sum, r) {
      var n = Number(r.miktarRaw);
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    var navyBold = '#1e3a8a';
    var line = '#000000';
    var theadBg = '#0f766e';
    var theadText = '#ffffff';
    var rowA = '#ffffff';
    var rowB = '#f1f5f9';
    var cellText = '#1e293b';
    var accentBar = '#0d9488';
    var tarihStr = new Date().toISOString().slice(0, 10);

    function downloadCanvas(canvas, fname) {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (!blob) return;
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = fname;
          a.click();
          URL.revokeObjectURL(a.href);
        }, 'image/jpeg', 0.95);
      } else {
        var a = document.createElement('a');
        a.href = canvas.toDataURL('image/jpeg', 0.95);
        a.download = fname;
        a.click();
      }
    }

    function renderPage(pageIndex) {
      var start = pageIndex * rowsPerPage;
      var pageRows = list.slice(start, start + rowsPerPage);
      var isLast = pageIndex === pageCount - 1;
      var dataRows = pageRows.length + (isLast ? 1 : 0);
      var H = pad + titleH + rowH + dataRows * rowH + footerH + pad;
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(W * exportScale);
      canvas.height = Math.round(H * exportScale);
      var ctx = canvas.getContext('2d');
      ctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      ctx.imageSmoothingEnabled = false;

      function setSharpStroke(w) {
        ctx.strokeStyle = line;
        ctx.lineWidth = w != null ? w : 1.5;
        ctx.lineJoin = 'miter';
        ctx.lineCap = 'butt';
      }
      function strokeSharpRect(x, y, w, h, lw) {
        setSharpStroke(lw);
        ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
      }
      function strokeSharpVLine(x, y1, y2, lw) {
        setSharpStroke(lw);
        x = Math.round(x) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, Math.round(y1));
        ctx.lineTo(x, Math.round(y2));
        ctx.stroke();
      }
      function strokeSharpHLine(x1, x2, y, lw) {
        setSharpStroke(lw);
        y = Math.round(y) + 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.round(x1), y);
        ctx.lineTo(Math.round(x2), y);
        ctx.stroke();
      }
      function clipText(s, maxW) {
        s = String(s == null ? '' : s);
        if (ctx.measureText(s).width <= maxW) return s;
        while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
        return s + '…';
      }
      function drawRowGrid(y0) {
        strokeSharpRect(pad, y0, tableW, rowH, 1.5);
        for (var i = 1; i < colXs.length; i++) {
          strokeSharpVLine(pad + colXs[i], y0, y0 + rowH);
        }
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      var title = 'İKLİM FİDE TESLİM EDİLECEKLER';
      ctx.font = 'bold 17px Arial, Helvetica, sans-serif';
      var titleW = ctx.measureText(title).width;
      var titleY = pad + 32;
      var logoSize = 34;
      var logoGap = 10;
      var headerBlockW = logoImg ? logoSize + logoGap + titleW : titleW;
      var headerLeft = W / 2 - headerBlockW / 2;
      ctx.fillStyle = accentBar;
      ctx.fillRect(Math.floor(W / 2) - 36, pad + 4, 72, 3);
      ctx.fillStyle = navyBold;
      if (logoImg) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(logoImg, headerLeft, pad + 8, logoSize, logoSize);
        ctx.imageSmoothingEnabled = false;
        ctx.textAlign = 'left';
        ctx.fillText(title, headerLeft + logoSize + logoGap, titleY);
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(title, W / 2, titleY);
      }
      strokeSharpHLine(pad, W - pad, pad + titleH - 6, 1.5);

      var tableW = W - pad * 2;
      var y = pad + titleH;
      ctx.fillStyle = theadBg;
      ctx.fillRect(pad, y, tableW, rowH);
      drawRowGrid(y);
      ctx.fillStyle = theadText;
      ctx.font = 'bold 13px Arial, Helvetica, sans-serif';
      headers.forEach(function (h, i) {
        ctx.textAlign = 'center';
        ctx.fillText(h, pad + colXs[i] + colWs[i] / 2, y + 22);
      });
      y += rowH;
      ctx.font = '13px Arial, Helvetica, sans-serif';
      pageRows.forEach(function (r, i) {
        ctx.fillStyle = i % 2 === 0 ? rowA : rowB;
        ctx.fillRect(pad, y, tableW, rowH);
        drawRowGrid(y);
        ctx.fillStyle = cellText;
        var vals = [
          textOf(r.cesitStr),
          textOf(r.musteri),
          textOf(r.teslim),
          textOf(r.miktarNum),
          textOf(r.notStr === '—' ? '' : r.notStr),
          textOf(r.ekimStr),
          r.kargo ? 'Evet' : 'Hayır'
        ];
        vals.forEach(function (v, ci) {
          ctx.textAlign = 'center';
          ctx.fillText(clipText(v, colWs[ci] - 10), pad + colXs[ci] + colWs[ci] / 2, y + 22);
        });
        y += rowH;
      });

      if (isLast) {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(pad, y, tableW, rowH);
        drawRowGrid(y);
        ctx.fillStyle = navyBold;
        ctx.font = 'bold 13px Arial, Helvetica, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Toplam', pad + colXs[0] + colWs[0] / 2, y + 22);
        ctx.fillText(formatNum(toplam), pad + colXs[3] + colWs[3] / 2, y + 22);
        y += rowH;
      }

      ctx.textAlign = 'center';
      ctx.font = 'bold 13px Arial, Helvetica, sans-serif';
      ctx.fillStyle = navyBold;
      var pageLabel = pageCount > 1 ? (' · Sayfa ' + (pageIndex + 1) + '/' + pageCount) : '';
      ctx.fillText('İletişim: 0533 735 99 68' + pageLabel, W / 2, y + 28);
      ctx.textAlign = 'left';

      var fname = pageCount > 1
        ? ('teslim-edilecekler-' + tarihStr + '-sayfa-' + (pageIndex + 1) + '.JPG')
        : ('teslim-edilecekler-' + tarihStr + '.JPG');
      downloadCanvas(canvas, fname);
    }

    var i = 0;
    function next() {
      if (i >= pageCount) return;
      renderPage(i);
      i += 1;
      if (i < pageCount) setTimeout(next, 350);
    }
    next();
  }

  function renderTeslimTable() {
    var filtered = getTeslimFilteredRows();
    var esc = function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var rows = filtered.map(function (r) {
      var sid = (r.satisId || '');
      var kargoCell = r.kargo ? '<span class="kargo-badge">Evet</span>' : '—';
      var kapatBtn = (r.already > 0)
        ? '<button type="button" class="btn-siparis-kapandi" data-satis-id="' + sid + '">Kapandı</button>'
        : '';
      return '<tr data-satis-id="' + sid + '"><td class="px-4 py-2">' + esc(r.cesitStr || '—') + '</td><td class="px-4 py-2">' + esc(r.musteri) + '</td><td class="px-4 py-2">' + esc(r.teslim) + '</td><td class="px-4 py-2">' + esc(r.miktarNum) + '</td><td class="px-4 py-2">' + esc(r.notStr || '—') + '</td><td class="px-4 py-2"><button type="button" class="btn-teslim-et" data-satis-id="' + sid + '">Teslim et</button><button type="button" class="btn-teslim-kismi" data-satis-id="' + sid + '">Kısmen Teslim</button><button type="button" class="btn-satis-degistir" data-satis-id="' + sid + '">Değiştir</button><button type="button" class="btn-hareket-satis-iptal" data-satis-id="' + sid + '">Satış iptal</button>' + kapatBtn + '</td><td class="px-4 py-2">' + esc(r.ekimStr) + '</td><td class="px-4 py-2">' + kargoCell + '</td></tr>';
    });
    if (modalTeslimTbody) modalTeslimTbody.innerHTML = rows.join('');
    var toplam = filtered.reduce(function (sum, r) { return sum + (r.miktarRaw || 0); }, 0);
    var toplamEl = document.getElementById('modal-teslim-toplam');
    if (toplamEl) toplamEl.textContent = formatNum(toplam);
  }

  function renderTeslimEdilenlerTable() {
    var fCesit = (document.getElementById('teslim-edilenler-filter-cesit') || {}).value || '';
    var fEkim = (document.getElementById('teslim-edilenler-filter-ekim') || {}).value || '';
    var fAdet = (document.getElementById('teslim-edilenler-filter-adet') || {}).value || '';
    var filtered = teslimEdilenlerDisplayRows.filter(function (r) {
      return multiFilterIncludes(teslimEdilenlerFilterTarih, r.tarih) && (fCesit === '' || r.cesitStr === fCesit) && multiFilterIncludes(teslimEdilenlerFilterMusteri, r.musteri) && (fEkim === '' || r.ekimStr === fEkim) && multiFilterIncludes(teslimEdilenlerFilterTeslim, r.teslim) && (fAdet === '' || r.miktarNum === fAdet);
    });
    filtered.sort(function (a, b) { return (b.tarihTs || 0) - (a.tarihTs || 0); });
    var esc = function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var rows = filtered.map(function (r) {
      var sid = (r.satisId || '');
      return '<tr data-satis-id="' + sid + '"><td class="px-4 py-2">' + esc(r.tarih) + '</td><td class="px-4 py-2">' + esc(r.cesitStr || '—') + '</td><td class="px-4 py-2">' + esc(r.musteri) + kargoBadgeHtml(r) + '</td><td class="px-4 py-2">' + esc(r.ekimStr) + '</td><td class="px-4 py-2">' + esc(r.teslim) + '</td><td class="px-4 py-2">' + esc(r.miktarNum) + '</td><td class="px-4 py-2"><button type="button" class="btn-teslim-geri-al" data-satis-id="' + sid + '">Geri al</button></td></tr>';
    });
    if (modalTeslimEdilenlerTbody) modalTeslimEdilenlerTbody.innerHTML = rows.join('');
    var toplam = filtered.reduce(function (sum, r) { return sum + (r.miktarRaw || 0); }, 0);
    var toplamEl = document.getElementById('modal-teslim-edilenler-toplam');
    if (toplamEl) toplamEl.textContent = formatNum(toplam);
  }

  function openModalKimeSatildi(fideId) {
    kimeSatildiFideId = fideId;
    var r = stok.find(function (x) { return String(x.id) === String(fideId); });
    var cesitAd = r ? (r.cesit || 'Stok') : 'Stok';
    if (modalKimeSatildiTitle) modalKimeSatildiTitle.textContent = 'Kime satıldı – ' + cesitAd;
    if (modalKimeSatildiEkim) modalKimeSatildiEkim.textContent = r && r.ekim_tarihi ? 'Ekim tarihi: ' + formatDate(r.ekim_tarihi) : '';
    if (modalKimeSatildi) {
      modalKimeSatildi.classList.add('open');
      modalKimeSatildi.setAttribute('aria-hidden', 'false');
    }
    if (!supabase || !modalKimeSatildiBody) {
      if (modalKimeSatildiBody) modalKimeSatildiBody.innerHTML = '<p style="padding:1rem;">Bağlantı yok.</p>';
      return;
    }
    modalKimeSatildiBody.innerHTML = renderKimeSatildiSkeleton();
    modalKimeSatildiBody.setAttribute('aria-busy', 'true');
    supabase.from('satislar').select('*').eq('fide_id', fideId).order('satis_tarihi', { ascending: false }).then(function (res) {
      modalKimeSatildiBody.removeAttribute('aria-busy');
      if (res.error) {
        modalKimeSatildiBody.innerHTML = '<p style="padding:1rem;">Liste yüklenemedi: ' +
          String(res.error.message || res.error).replace(/</g, '&lt;') + '</p>';
        return;
      }
      var list = (res.data && res.data.slice()) || [];
      var toplam = 0;
      var ekimStr = r && r.ekim_tarihi ? formatDate(r.ekim_tarihi) : '—';
      var rows = list.map(function (s) {
        var displayMiktar = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : (s.miktar != null ? Number(s.miktar) : 0);
        if (isNaN(displayMiktar)) displayMiktar = 0;
        toplam += displayMiktar;
        var tarih = formatDate(s.satis_tarihi);
        var teslim = formatDate(s.teslim_tarihi);
        var musteri = (s.musteri_adi || '—').replace(/</g, '&lt;');
        var notStr = (s.notlar || '—').replace(/</g, '&lt;');
        var sid = s.id || '';
        var total = s.miktar != null ? Number(s.miktar) : 0;
        if (isNaN(total)) total = 0;
        var del = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : 0;
        if (isNaN(del)) del = 0;
        var remaining = total - del;
        if (remaining < 0) remaining = 0;
        var teslimBtn = remaining > 0
          ? '<button type="button" class="btn-teslim-et" data-satis-id="' + sid + '" data-kalan="' + formatNum(remaining) + '">Teslim et</button> '
          : '<button type="button" class="btn-t-edildi" disabled>T. Edildi</button> ';
        var rowCls = remaining > 0 ? '' : ' class="row-teslim-edildi"';
        var delivered = del > 0 || !!s.teslim_edildi_tarihi;
        var iptalBtn = delivered
          ? '<button type="button" class="btn-hareket-satis-iptal" disabled title="Önce teslimi geri alın">Satış iptal</button>'
          : '<button type="button" class="btn-hareket-satis-iptal" data-satis-id="' + sid + '">Satış iptal</button>';
        var kapatBtn = (remaining > 0 && del > 0)
          ? ' <button type="button" class="btn-siparis-kapandi" data-satis-id="' + sid + '">Kapandı</button>'
          : '';
        return '<tr data-satis-id="' + sid + '"' + rowCls + '><td class="px-4 py-2">' + tarih + '</td><td class="px-4 py-2">' + musteri + kargoBadgeHtml(s) + '</td><td class="px-4 py-2">' + ekimStr + '</td><td class="px-4 py-2">' + teslim + '</td><td class="px-4 py-2">' + formatNum(displayMiktar) + '</td><td class="px-4 py-2">' + notStr + '</td><td class="px-4 py-2">' + teslimBtn + '<button type="button" class="btn-satis-degistir" data-satis-id="' + sid + '">Değiştir</button> <button type="button" class="btn-satis-aktar" data-satis-id="' + sid + '">Satışı aktar</button> ' + iptalBtn + kapatBtn + '</td></tr>';
      });
      var toplamRow = '<tfoot><tr><td colspan="4" class="px-4 py-2">Toplam</td><td class="px-4 py-2">' + formatNum(toplam) + '</td><td></td><td></td></tr></tfoot>';
      var html = '<table class="panel-table"><thead><tr><th>Tarih</th><th>Müşteri</th><th>Ekim Tarihi</th><th>Teslim Tarihi</th><th>Adet</th><th>Not</th><th>İşlemler</th></tr></thead><tbody>' + rows.join('') + '</tbody>' + toplamRow + '</table>';
      modalKimeSatildiBody.innerHTML = list.length ? html : '<p style="padding:1rem;">Henüz satış kaydı yok.</p>';
    });
  }

  function refreshKimeSatildiList() {
    if (kimeSatildiFideId) openModalKimeSatildi(kimeSatildiFideId);
  }

  function closeModalKimeSatildi() {
    kimeSatildiFideId = null;
    if (modalKimeSatildi) {
      modalKimeSatildi.classList.remove('open');
      modalKimeSatildi.setAttribute('aria-hidden', 'true');
    }
  }

  function openModalTeslim() {
    if (modalTeslimTbody) {
      modalTeslimTbody.innerHTML = skeletonTableRows(TESLIM_SKELETON_CELLS, SKELETON_DEFAULT_ROWS);
      modalTeslimTbody.setAttribute('aria-busy', 'true');
    }
    var toplamEl = document.getElementById('modal-teslim-toplam');
    if (toplamEl) toplamEl.textContent = '0';
    if (modalTeslim) {
      modalTeslim.classList.add('open');
      modalTeslim.setAttribute('aria-hidden', 'false');
    }
    if (!supabase || !modalTeslimTbody) {
      if (modalTeslimTbody) {
        modalTeslimTbody.removeAttribute('aria-busy');
        modalTeslimTbody.innerHTML = '<tr><td colspan="8" class="px-4 py-2">Bağlantı yok.</td></tr>';
      }
      return;
    }
    supabase.from('satislar').select('*').order('teslim_tarihi', { ascending: true }).then(function (res) {
      if (res.error) {
        teslimDisplayRows = [];
        if (modalTeslimTbody) {
          modalTeslimTbody.removeAttribute('aria-busy');
          modalTeslimTbody.innerHTML = '<tr><td colspan="8" class="px-4 py-2">Liste yüklenemedi: ' +
            String(res.error.message || res.error).replace(/</g, '&lt;') + '</td></tr>';
        }
        return;
      }
      var list = (res.data && res.data.slice()) || [];
      list = list.filter(function (s) { return satisKalanAdet(s) > 0; });
      if (list.length === 0) {
        teslimDisplayRows = [];
        if (modalTeslimTbody) modalTeslimTbody.removeAttribute('aria-busy');
        modalTeslimTbody.innerHTML = '<tr><td colspan="8" class="px-4 py-2">Henüz teslim edilecek kayıt yok.</td></tr>';
        if (toplamEl) toplamEl.textContent = '0';
        return;
      }
      var fideIds = [];
      var seen = {};
      list.forEach(function (s) {
        var fid = s.fide_id;
        if (fid != null && !seen[fid]) { seen[fid] = true; fideIds.push(fid); }
      });
      function fillTeslimDisplay(list, stokMap) {
        if (modalTeslimTbody) modalTeslimTbody.removeAttribute('aria-busy');
        list = list.filter(function (s) { return s.fide_id != null && stokMap[s.fide_id]; });
        var visibleList = filterRowsByRelatedEkimCutoff(list, stokMap);
        if (visibleList.length === 0) {
          teslimDisplayRows = [];
          var emptyMsg = relatedRowsHiddenByEkimCutoff(list, stokMap)
            ? '1 Haziran 2026 öncesi teslim kayıtları gizli. Göstermek için «1 Haz. 2026 öncesini göster» kutusunu işaretleyin.'
            : 'Henüz teslim edilecek kayıt yok.';
          modalTeslimTbody.innerHTML = '<tr><td colspan="8" class="px-4 py-2">' + emptyMsg + '</td></tr>';
          if (toplamEl) toplamEl.textContent = '0';
          return;
        }
        var miktarRaw = function (s) { var n = s.miktar != null ? Number(s.miktar) : 0; return isNaN(n) ? 0 : n; };
        teslimDisplayRows = visibleList.map(function (s) {
          var tarih = formatDate(s.satis_tarihi);
          var musteri = (s.musteri_adi || '—').replace(/</g, '&lt;');
          var stokRow = stokMap ? stokMap[s.fide_id] : null;
          var ekimStr = stokRow && stokRow.ekim_tarihi ? formatDate(stokRow.ekim_tarihi) : '—';
          var teslim = formatDate(s.teslim_tarihi);
          var total = miktarRaw(s);
          var del = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : 0;
          if (isNaN(del)) del = 0;
          var remaining = total - del;
          if (remaining < 0) remaining = 0;
          var notStr = (s.notlar || '—').replace(/</g, '&lt;');
          var cesitStr = stokRow && stokRow.cesit ? stokRow.cesit : '—';
          return { tarih: tarih, cesitStr: cesitStr, musteri: musteri, ekimStr: ekimStr, teslim: teslim, miktarNum: formatNum(remaining), miktarRaw: remaining, already: del, satisId: s.id || '', notStr: notStr, kargo: isKargo(s) };
        });
        teslimDisplayRows.sort(function (a, b) {
          var cmp = displayDateSortKey(a.teslim).localeCompare(displayDateSortKey(b.teslim));
          if (cmp) return cmp;
          return displayDateSortKey(a.ekimStr).localeCompare(displayDateSortKey(b.ekimStr));
        });
        fillTeslimFilterSelects();
        renderTeslimTable();
      }
      if (fideIds.length === 0) {
        fillTeslimDisplay(list, {});
        return;
      }
      supabase.from('fide_stok').select('id, cesit, ekim_tarihi').in('id', fideIds).is('deleted_at', null).then(function (r2) {
        var stokMap = {};
        (r2.data || []).forEach(function (row) {
          stokMap[row.id] = { cesit: canonicalizeCesitAd(row.cesit) || '—', ekim_tarihi: row.ekim_tarihi };
        });
        fillTeslimDisplay(list, stokMap);
      });
    });
  }

  function resetListMultiWrap(id) {
    var wrap = document.getElementById(id);
    if (wrap) wrap.removeAttribute('data-keys');
  }

  function resetTeslimFilters() {
    teslimFilterMusteri = [];
    teslimFilterTeslim = [];
    ['teslim-filter-kargo', 'teslim-filter-cesit', 'teslim-filter-ekim', 'teslim-filter-adet'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    resetListMultiWrap('teslim-filter-musteri-wrap');
    resetListMultiWrap('teslim-filter-teslim-wrap');
  }

  function resetTeslimEdilenlerFilters() {
    teslimEdilenlerFilterTarih = [];
    teslimEdilenlerFilterMusteri = [];
    teslimEdilenlerFilterTeslim = [];
    ['teslim-edilenler-filter-cesit', 'teslim-edilenler-filter-ekim', 'teslim-edilenler-filter-adet'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    resetListMultiWrap('teslim-edilenler-filter-tarih-wrap');
    resetListMultiWrap('teslim-edilenler-filter-musteri-wrap');
    resetListMultiWrap('teslim-edilenler-filter-teslim-wrap');
  }

  function closeModalTeslim() {
    resetTeslimFilters();
    if (modalTeslim) {
      modalTeslim.classList.remove('open');
      modalTeslim.setAttribute('aria-hidden', 'true');
    }
  }

  function refreshTeslimModalIfOpen() {
    if (modalTeslim && modalTeslim.classList.contains('open')) openModalTeslim();
  }

  function openModalTeslimEdilenler() {
    if (modalTeslimEdilenlerTbody) {
      modalTeslimEdilenlerTbody.innerHTML = skeletonTableRows(TESLIM_EDILENLER_SKELETON_CELLS, SKELETON_DEFAULT_ROWS);
      modalTeslimEdilenlerTbody.setAttribute('aria-busy', 'true');
    }
    var toplamElEdilenler = document.getElementById('modal-teslim-edilenler-toplam');
    if (toplamElEdilenler) toplamElEdilenler.textContent = '0';
    if (modalTeslimEdilenler) {
      modalTeslimEdilenler.classList.add('open');
      modalTeslimEdilenler.setAttribute('aria-hidden', 'false');
    }
    if (!supabase || !modalTeslimEdilenlerTbody) {
      if (modalTeslimEdilenlerTbody) {
        modalTeslimEdilenlerTbody.removeAttribute('aria-busy');
        modalTeslimEdilenlerTbody.innerHTML = '<tr><td colspan="7" class="px-4 py-2">Bağlantı yok.</td></tr>';
      }
      return;
    }
    supabase.from('satislar').select('*').then(function (res) {
      if (res.error) {
        teslimEdilenlerDisplayRows = [];
        if (modalTeslimEdilenlerTbody) {
          modalTeslimEdilenlerTbody.removeAttribute('aria-busy');
          modalTeslimEdilenlerTbody.innerHTML = '<tr><td colspan="7" class="px-4 py-2">Veri alınamadı: ' +
            String(res.error.message || res.error).replace(/</g, '&lt;') + '</td></tr>';
        }
        if (toplamElEdilenler) toplamElEdilenler.textContent = '0';
        return;
      }
      var list = (res.data && res.data.slice()) || [];
      list = list.filter(function (s) {
        if (s.teslim_edildi_tarihi) return true;
        var del = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : 0;
        return !isNaN(del) && del > 0;
      });
      list.sort(function (a, b) { return tsTeslimEdildiSort(b) - tsTeslimEdildiSort(a); });
      if (list.length === 0) {
        teslimEdilenlerDisplayRows = [];
        if (modalTeslimEdilenlerTbody) modalTeslimEdilenlerTbody.removeAttribute('aria-busy');
        modalTeslimEdilenlerTbody.innerHTML = '<tr><td colspan="7" class="px-4 py-2">Henüz teslim edilen kayıt yok.</td></tr>';
        if (toplamElEdilenler) toplamElEdilenler.textContent = '0';
        return;
      }
      var fideIds = [];
      var seen = {};
      list.forEach(function (s) {
        var fid = s.fide_id;
        if (fid != null && !seen[fid]) { seen[fid] = true; fideIds.push(fid); }
      });
      function fillTeslimEdilenlerDisplay(list, stokMap) {
        if (modalTeslimEdilenlerTbody) modalTeslimEdilenlerTbody.removeAttribute('aria-busy');
        var visibleList = filterRowsByRelatedEkimCutoff(list, stokMap);
        if (visibleList.length === 0) {
          teslimEdilenlerDisplayRows = [];
          var emptyMsg = relatedRowsHiddenByEkimCutoff(list, stokMap)
            ? '1 Haziran 2026 öncesi teslim kayıtları gizli. Göstermek için «1 Haz. 2026 öncesini göster» kutusunu işaretleyin.'
            : 'Henüz teslim edilen kayıt yok.';
          modalTeslimEdilenlerTbody.innerHTML = '<tr><td colspan="7" class="px-4 py-2">' + emptyMsg + '</td></tr>';
          if (toplamElEdilenler) toplamElEdilenler.textContent = '0';
          return;
        }
        var miktarRaw = function (s) { var n = s.miktar != null ? Number(s.miktar) : 0; return isNaN(n) ? 0 : n; };
        teslimEdilenlerDisplayRows = visibleList.map(function (s) {
          var tarih = formatDate(s.teslim_edildi_tarihi || s.satis_tarihi);
          var musteri = (s.musteri_adi || '—').replace(/</g, '&lt;');
          var stokRow = stokMap ? stokMap[s.fide_id] : null;
          var ekimStr = stokRow && stokRow.ekim_tarihi ? formatDate(stokRow.ekim_tarihi) : '—';
          var teslim = formatDate(s.teslim_tarihi);
          var displayMiktar = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : miktarRaw(s);
          if (isNaN(displayMiktar)) displayMiktar = miktarRaw(s);
          var cesitStr = stokRow && stokRow.cesit ? stokRow.cesit : '—';
          return { tarih: tarih, tarihTs: tsTeslimEdildiSort(s), cesitStr: cesitStr, musteri: musteri, ekimStr: ekimStr, teslim: teslim, miktarNum: formatNum(displayMiktar), miktarRaw: displayMiktar, satisId: s.id || '', kargo: isKargo(s) };
        });
        fillTeslimEdilenlerFilterSelects();
        renderTeslimEdilenlerTable();
      }
      if (fideIds.length === 0) {
        fillTeslimEdilenlerDisplay(list, {});
        return;
      }
      supabase.from('fide_stok').select('id, cesit, ekim_tarihi').in('id', fideIds).then(function (r2) {
        var stokMap = {};
        (r2.data || []).forEach(function (row) {
          stokMap[row.id] = { cesit: canonicalizeCesitAd(row.cesit) || '—', ekim_tarihi: row.ekim_tarihi };
        });
        fillTeslimEdilenlerDisplay(list, stokMap);
      });
    });
  }

  function closeModalTeslimEdilenler() {
    resetTeslimEdilenlerFilters();
    if (modalTeslimEdilenler) {
      modalTeslimEdilenler.classList.remove('open');
      modalTeslimEdilenler.setAttribute('aria-hidden', 'true');
    }
  }

  function refreshTeslimEdilenlerModalIfOpen() {
    if (modalTeslimEdilenler && modalTeslimEdilenler.classList.contains('open')) openModalTeslimEdilenler();
  }

  var btnTeslimFixed = document.getElementById('btn-teslim-fixed');
  if (btnTeslimFixed) btnTeslimFixed.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openModalTeslim(); });
  var btnTeslimEdilenlerFixed = document.getElementById('btn-teslim-edilenler-fixed');
  if (btnTeslimEdilenlerFixed) btnTeslimEdilenlerFixed.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openModalTeslimEdilenler(); });

  var modalTeslimAdet = document.getElementById('modal-teslim-adet');
  var teslimAdetMiktarInput = document.getElementById('teslim-adet-miktar');
  var teslimAdetBaslik = document.getElementById('modal-teslim-adet-baslik');
  var teslimAdetSatisId = null;
  var teslimAdetKismen = false;
  var teslimAdetMaxMiktar = NaN;

  function openModalTeslimAdet(satisId, adetStr, kismen) {
    teslimAdetSatisId = satisId;
    teslimAdetKismen = !!kismen;
    teslimAdetMaxMiktar = NaN;
    if (adetStr) {
      var mx = parseInt(String(adetStr).replace(/\D/g, ''), 10);
      if (!isNaN(mx)) teslimAdetMaxMiktar = mx;
    }
    if (teslimAdetBaslik) teslimAdetBaslik.textContent = kismen ? 'Kısmen teslim' : 'Kaç adet teslim edildi?';
    if (teslimAdetMiktarInput) {
      if (kismen) {
        teslimAdetMiktarInput.value = '';
        teslimAdetMiktarInput.placeholder = !isNaN(teslimAdetMaxMiktar) ? 'Maks. ' + formatNum(teslimAdetMaxMiktar) : 'Teslim edilen adet';
      } else {
        teslimAdetMiktarInput.value = adetStr || '';
        teslimAdetMiktarInput.placeholder = adetStr ? 'örn. ' + adetStr : 'örn. 10.000';
      }
    }
    if (modalTeslimAdet) {
      modalTeslimAdet.classList.add('open');
      modalTeslimAdet.setAttribute('aria-hidden', 'false');
    }
  }

  function closeModalTeslimAdet() {
    teslimAdetSatisId = null;
    teslimAdetKismen = false;
    teslimAdetMaxMiktar = NaN;
    if (teslimAdetBaslik) teslimAdetBaslik.textContent = 'Kaç adet teslim edildi?';
    if (teslimAdetMiktarInput) teslimAdetMiktarInput.value = '';
    if (modalTeslimAdet) {
      modalTeslimAdet.classList.remove('open');
      modalTeslimAdet.setAttribute('aria-hidden', 'true');
    }
  }

  if (modalTeslimTbody) {
    modalTeslimTbody.addEventListener('click', function (e) {
      var degistirBtn = e.target.closest('.btn-satis-degistir');
      if (degistirBtn) {
        e.preventDefault();
        e.stopPropagation();
        var sid = (degistirBtn.getAttribute('data-satis-id') || '').trim();
        if (sid) openModalSatisDegistir(sid);
        return;
      }
      var iptalBtn = e.target.closest('.btn-hareket-satis-iptal');
      if (iptalBtn) {
        e.preventDefault();
        e.stopPropagation();
        var iptalSid = (iptalBtn.getAttribute('data-satis-id') || '').trim();
        if (iptalSid) iptalSatisById(iptalSid);
        return;
      }
      var kapatBtnEl = e.target.closest('.btn-siparis-kapandi');
      if (kapatBtnEl) {
        e.preventDefault();
        e.stopPropagation();
        var kapatSid = (kapatBtnEl.getAttribute('data-satis-id') || '').trim();
        if (kapatSid) kapatSiparisById(kapatSid);
        return;
      }
      var btnEt = e.target.closest('.btn-teslim-et');
      var btnKismi = e.target.closest('.btn-teslim-kismi');
      var btn = btnEt || btnKismi;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var satisId = (btn.getAttribute('data-satis-id') || '').trim();
      if (!satisId) return;
      var tr = btn.closest('tr');
      var adetStr = '';
      if (tr && tr.cells && tr.cells[3]) adetStr = (tr.cells[3].textContent || '').trim();
      openModalTeslimAdet(satisId, adetStr, !!btnKismi);
    });
  }

  document.querySelectorAll('[data-modal-close="teslim-adet"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalTeslimAdet);
  });
  var btnTeslimAdetOnay = document.getElementById('btn-teslim-adet-onay');
  if (btnTeslimAdetOnay) {
    btnTeslimAdetOnay.addEventListener('click', function () {
      if (!teslimAdetSatisId || !supabase) return;
      var satisId = teslimAdetSatisId;
      var enteredStr = (teslimAdetMiktarInput && teslimAdetMiktarInput.value) ? String(teslimAdetMiktarInput.value).trim() : '';
      var enteredAmount = enteredStr === '' ? NaN : parseFormattedAdet(enteredStr);
      if (isNaN(enteredAmount) || enteredAmount < 0) enteredAmount = null;
      if (teslimAdetKismen) {
        if (enteredStr === '' || enteredAmount == null || isNaN(enteredAmount) || enteredAmount < 1) {
          openModalUyari('Kısmen teslim için teslim edilen adeti girin.');
          return;
        }
        if (!isNaN(teslimAdetMaxMiktar) && enteredAmount > teslimAdetMaxMiktar) {
          openModalUyari('Kalan adetten fazla giremezsiniz (maks. ' + formatNum(teslimAdetMaxMiktar) + ').');
          return;
        }
      }
      var unlock = submitLock(btnTeslimAdetOnay);
      supabase.from('satislar').select('miktar, teslim_edilen_miktar, musteri_adi, fide_id, teslim_tarihi').eq('id', satisId).maybeSingle().then(function (res) {
        var s = res.data;
        if (!s) {
          openModalUyari('Kayıt bulunamadı.');
          return;
        }
        var saleMiktar = s.miktar != null ? Number(s.miktar) : 0;
        if (isNaN(saleMiktar)) saleMiktar = 0;
        saleMiktar = Math.floor(saleMiktar);
        var already = s.teslim_edilen_miktar != null ? Number(s.teslim_edilen_miktar) : 0;
        if (isNaN(already)) already = 0;
        already = Math.floor(already);
        var remaining = saleMiktar - already;
        if (remaining < 1) {
          openModalUyari('Bu satırda teslim edilecek adet kalmadı.');
          return;
        }
        var teslimThis;
        if (teslimAdetKismen) {
          teslimThis = enteredAmount;
        } else if (enteredStr === '' || enteredAmount == null || isNaN(enteredAmount)) {
          teslimThis = remaining;
        } else {
          teslimThis = enteredAmount;
        }
        if (teslimThis < 1) {
          openModalUyari('En az 1 adet girin.');
          return;
        }
        if (teslimThis > remaining) {
          openModalUyari('Kalan adetten fazla giremezsiniz (kalan: ' + formatNum(remaining) + ').');
          return;
        }
        closeModalTeslimAdet();
        teslimThis = Math.floor(Number(teslimThis));
        var newDelivered = already + teslimThis;
        var nowIso = new Date().toISOString();
        var payload = {
          teslim_edildi_tarihi: nowIso,
          teslim_edilen_miktar: saleMiktar > 0 && newDelivered >= saleMiktar ? saleMiktar : newDelivered
        };
        return supabase.from('satislar').update(payload).eq('id', satisId).then(function (r) {
          if (r.error) { openModalUyari('Güncellenemedi: ' + (r.error.message || '')); return; }
          logIslem('Teslim', joinLogDetay([
            stokLogLabel(s.fide_id),
            s.musteri_adi || '—',
            logOk(already, newDelivered)
          ]));
          loadStok();
          refreshTeslimModalIfOpen();
          refreshKimeSatildiList();
          refreshTeslimEdilenlerModalIfOpen();
        });
      }).finally(unlock);
    });
  }

  document.querySelectorAll('[data-modal-close="teslim"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalTeslim);
  });
  var btnTeslimExcel = document.getElementById('btn-teslim-excel');
  if (btnTeslimExcel) btnTeslimExcel.addEventListener('click', downloadTeslimExcel);
  var btnTeslimYazdir = document.getElementById('btn-teslim-yazdir');
  if (btnTeslimYazdir) {
    btnTeslimYazdir.addEventListener('click', function () {
      document.body.classList.add('print-teslim');
      window.print();
    });
  }
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('print-teslim');
  });
  if (window.matchMedia) {
    window.matchMedia('print').addEventListener('change', function (mq) {
      if (!mq.matches) {
        document.body.classList.remove('print-teslim');
      }
    });
  }
  var btnTeslimJpg = document.getElementById('btn-teslim-jpg');
  if (btnTeslimJpg) btnTeslimJpg.addEventListener('click', downloadTeslimJpg);
  if (modalTeslimEdilenlerTbody) {
    modalTeslimEdilenlerTbody.addEventListener('click', function (e) {
      var btn = e.target.closest('.btn-teslim-geri-al');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var satisId = (btn.getAttribute('data-satis-id') || '').trim();
      if (!satisId || !supabase) return;
      var unlock = submitLock(btn);
      supabase.from('satislar').select('musteri_adi, miktar, fide_id, teslim_tarihi, teslim_edilen_miktar').eq('id', satisId).maybeSingle().then(function (pre) {
        var s = pre.data || {};
        return supabase.from('satislar').update({ teslim_edildi_tarihi: null, teslim_edilen_miktar: null }).eq('id', satisId).then(function (r) {
          if (r.error) {
            openModalUyari('Güncellenemedi: ' + (r.error.message || ''));
            return;
          }
          logIslem('Teslim geri al', joinLogDetay([
            stokLogLabel(s.fide_id),
            s.musteri_adi || '—',
            logOk(s.teslim_edilen_miktar != null ? s.teslim_edilen_miktar : s.miktar, 0)
          ]));
          openModalTeslimEdilenler();
        });
      }).finally(unlock);
    });
  }
  document.querySelectorAll('[data-modal-close="teslim-edilenler"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalTeslimEdilenler);
  });
  ['teslim-filter-kargo', 'teslim-filter-cesit', 'teslim-filter-ekim', 'teslim-filter-adet'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('change', renderTeslimTable);
  });
  ['teslim-edilenler-filter-cesit', 'teslim-edilenler-filter-ekim', 'teslim-edilenler-filter-adet'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('change', renderTeslimEdilenlerTable);
  });
  function bindTeslimListMulti(root, onField) {
    if (!root) return;
    root.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.date-multi-btn');
      if (!btn || !root.contains(btn)) return;
      ev.preventDefault();
      toggleDateMulti(btn.closest('.date-multi'));
    });
    root.addEventListener('change', function (ev) {
      var input = ev.target;
      if (!input || !input.matches || !input.matches('.date-multi-option input')) return;
      var wrap = input.closest('.date-multi');
      if (!wrap || !root.contains(wrap)) return;
      onField(wrap, applyDateMultiChange(wrap, input));
    });
  }
  bindTeslimListMulti(modalTeslim, function (wrap, vals) {
    var field = wrap.getAttribute('data-teslim-multi');
    if (field === 'musteri') teslimFilterMusteri = vals;
    else if (field === 'teslim') teslimFilterTeslim = vals;
    var btn = wrap.querySelector('.date-multi-btn');
    if (btn) {
      var kind = field === 'musteri' ? 'musteri' : 'tarih';
      var label = listMultiFilterLabel(vals, kind);
      btn.textContent = label;
      btn.classList.toggle('filter-active', vals.length > 0);
      btn.setAttribute('aria-label', (kind === 'musteri' ? 'Müşteri filtresi' : 'Tarih filtresi') + ', ' + label);
    }
    renderTeslimTable();
  });
  bindTeslimListMulti(modalTeslimEdilenler, function (wrap, vals) {
    var field = wrap.getAttribute('data-teslim-edilenler-multi');
    if (field === 'tarih') teslimEdilenlerFilterTarih = vals;
    else if (field === 'musteri') teslimEdilenlerFilterMusteri = vals;
    else if (field === 'teslim') teslimEdilenlerFilterTeslim = vals;
    var btn = wrap.querySelector('.date-multi-btn');
    if (btn) {
      var kind = field === 'musteri' ? 'musteri' : 'tarih';
      var label = listMultiFilterLabel(vals, kind);
      btn.textContent = label;
      btn.classList.toggle('filter-active', vals.length > 0);
      btn.setAttribute('aria-label', (kind === 'musteri' ? 'Müşteri filtresi' : 'Tarih filtresi') + ', ' + label);
    }
    renderTeslimEdilenlerTable();
  });

  document.querySelectorAll('[data-modal-close="kime-satildi"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalKimeSatildi);
  });
  if (modalKimeSatildiBody) {
    modalKimeSatildiBody.addEventListener('click', function (e) {
      var teslimBtn = e.target.closest('.btn-teslim-et');
      if (teslimBtn) {
        e.preventDefault();
        e.stopPropagation();
        var teslimSatisId = (teslimBtn.getAttribute('data-satis-id') || '').trim();
        if (!teslimSatisId) return;
        var adetStr = (teslimBtn.getAttribute('data-kalan') || '').trim();
        openModalTeslimAdet(teslimSatisId, adetStr, false);
        return;
      }
      var degistirBtn = e.target.closest('.btn-satis-degistir');
      if (degistirBtn) {
        var satisId = degistirBtn.getAttribute('data-satis-id');
        if (satisId) openModalSatisDegistir(satisId);
        return;
      }
      var aktarBtn = e.target.closest('.btn-satis-aktar');
      if (aktarBtn) {
        var satisId = aktarBtn.getAttribute('data-satis-id');
        if (satisId) openModalSatisAktar(satisId);
        return;
      }
      var iptalBtn = e.target.closest('.btn-hareket-satis-iptal');
      if (iptalBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (iptalBtn.disabled) {
          openModalUyari('Bu satış teslim edilmiş. Önce Teslim Edilenler’den teslimi geri alın.');
          return;
        }
        var iptalSatisId = (iptalBtn.getAttribute('data-satis-id') || '').trim();
        if (iptalSatisId) iptalSatisById(iptalSatisId);
        return;
      }
      var kapatBtnKime = e.target.closest('.btn-siparis-kapandi');
      if (kapatBtnKime) {
        e.preventDefault();
        e.stopPropagation();
        var kapatSidKime = (kapatBtnKime.getAttribute('data-satis-id') || '').trim();
        if (kapatSidKime) kapatSiparisById(kapatSidKime);
      }
    });
  }

  var modalSatisAktar = document.getElementById('modal-satis-aktar');
  var satisAktarHedefEkim = document.getElementById('satis-aktar-hedef-ekim');
  var aktarSatisId = null;
  var aktarFideId = null;
  var aktarMiktar = 0;
  var aktarCesit = '';
  var aktarMusteri = '';
  var aktarKaynakEkim = '';

  function openModalSatisAktar(satisId) {
    if (!supabase || !satisId) return;
    aktarSatisId = satisId;
    if (satisAktarHedefEkim) {
      satisAktarHedefEkim.innerHTML = '<option value="">Yükleniyor...</option>';
      satisAktarHedefEkim.value = '';
      satisAktarHedefEkim.disabled = true;
    }
    if (modalSatisAktar) {
      modalSatisAktar.classList.add('open');
      modalSatisAktar.setAttribute('aria-hidden', 'false');
    }
    supabase.from('satislar').select('fide_id, miktar, musteri_adi').eq('id', satisId).maybeSingle().then(function (res) {
      if (res.error) {
        closeModalSatisAktar();
        openModalUyari('Satış bilgisi alınamadı: ' + supabaseErrorMsg(res.error));
        return;
      }
      var s = res.data;
      if (!s || !s.fide_id) {
        closeModalSatisAktar();
        openModalUyari('Satış kaydı bulunamadı.');
        return;
      }
      aktarFideId = s.fide_id;
      aktarMiktar = (s.miktar != null ? Number(s.miktar) : 0);
      aktarMusteri = s.musteri_adi ? String(s.musteri_adi) : '';
      supabase.from('fide_stok').select('id, cesit, ekim_tarihi').eq('id', s.fide_id).maybeSingle().then(function (r2) {
        aktarCesit = (r2.data && r2.data.cesit) ? String(r2.data.cesit) : '';
        aktarKaynakEkim = (r2.data && r2.data.ekim_tarihi) ? r2.data.ekim_tarihi : '';
        supabase.from('fide_stok').select('id, ekim_tarihi, extra_fide').eq('cesit', aktarCesit).is('deleted_at', null).gt('extra_fide', 0).then(function (r3) {
          var rows = (r3.data && r3.data.length) ? r3.data : [];
          var seen = {};
          var dates = [];
          rows.forEach(function (row) {
            if (row.id === aktarFideId) return;
            var ekim = row.ekim_tarihi ? toIsoDate(row.ekim_tarihi) : '';
            if (ekim && !seen[ekim]) { seen[ekim] = true; dates.push(ekim); }
          });
          dates.sort();
          if (satisAktarHedefEkim) {
            satisAktarHedefEkim.disabled = false;
            satisAktarHedefEkim.innerHTML = '<option value="">Seçin...</option>';
            dates.forEach(function (ekim) {
              var opt = document.createElement('option');
              opt.value = ekim;
              opt.textContent = formatDate(ekim);
              satisAktarHedefEkim.appendChild(opt);
            });
            satisAktarHedefEkim.focus();
          }
          if (dates.length === 0) {
            openModalUyari('Aktarılacak alternatif ekim tarihi bulunamadı.');
          }
        });
      });
    });
  }

  function closeModalSatisAktar() {
    aktarSatisId = null;
    aktarFideId = null;
    aktarMiktar = 0;
    aktarCesit = '';
    aktarMusteri = '';
    aktarKaynakEkim = '';
    if (satisAktarHedefEkim) {
      satisAktarHedefEkim.disabled = false;
      satisAktarHedefEkim.innerHTML = '<option value="">Seçin...</option>';
    }
    if (modalSatisAktar) {
      modalSatisAktar.classList.remove('open');
      modalSatisAktar.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="satis-aktar"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSatisAktar);
  });
  var btnSatisAktarOnay = document.getElementById('btn-satis-aktar-onay');
  if (btnSatisAktarOnay) {
    btnSatisAktarOnay.addEventListener('click', function () {
      if (!aktarSatisId || !aktarFideId || !supabase) return;
      var hedefEkim = (satisAktarHedefEkim && satisAktarHedefEkim.value || '').trim();
      if (!hedefEkim) { openModalUyari('Hedef ekim tarihi seçin.'); return; }
      var unlock = submitLock(btnSatisAktarOnay);
      supabase.from('fide_stok').select('id, extra_fide').eq('ekim_tarihi', hedefEkim).eq('cesit', aktarCesit).is('deleted_at', null).limit(1).then(function (rNew) {
        var newRows = rNew.data && rNew.data.length ? rNew.data : [];
        var newStok = newRows[0];
        if (!newStok) {
          openModalUyari('Bu ekim tarihine ait stok kaydı bulunamadı.');
          return;
        }
        if (newStok.id === aktarFideId) {
          openModalUyari('Satış zaten bu gruba ait.');
          return;
        }
        var newExtra = (newStok.extra_fide != null ? Number(newStok.extra_fide) : 0);
        if (newExtra < aktarMiktar) {
          openModalUyari('Hedef stokta yeterli extra fide yok (' + newExtra + ').');
          return;
        }
        return supabase.from('fide_stok').select('extra_fide').eq('id', aktarFideId).maybeSingle().then(function (rOld) {
          var oldExtra = (rOld.data && rOld.data.extra_fide != null ? Number(rOld.data.extra_fide) : 0);
          var miktar = aktarMiktar;
          return supabase.from('fide_stok').update({ extra_fide: oldExtra + miktar }).eq('id', aktarFideId).then(function (a) {
            if (a.error) {
              openModalUyari('Satış aktarılamadı: ' + supabaseErrorMsg(a.error));
              return;
            }
            return supabase.from('fide_stok').update({ extra_fide: newExtra - miktar }).eq('id', newStok.id).then(function (b) {
              if (b.error) {
                return supabase.from('fide_stok').update({ extra_fide: oldExtra }).eq('id', aktarFideId).then(function () {
                  openModalUyari('Satış aktarılamadı. Stok geri alındı.');
                  loadStok();
                });
              }
              return supabase.from('satislar').update({ fide_id: newStok.id }).eq('id', aktarSatisId).then(function (c) {
                if (c.error) {
                  return Promise.all([
                    supabase.from('fide_stok').update({ extra_fide: oldExtra }).eq('id', aktarFideId),
                    supabase.from('fide_stok').update({ extra_fide: newExtra }).eq('id', newStok.id)
                  ]).then(function () {
                    openModalUyari('Satış aktarılamadı. Stok geri alındı: ' + supabaseErrorMsg(c.error));
                    loadStok();
                  });
                }
                logIslem('Satış aktar', joinLogDetay([
                  aktarCesit,
                  'ekim ' + formatDate(aktarKaynakEkim),
                  aktarMusteri || '—',
                  logOkMetin(formatDate(aktarKaynakEkim), formatDate(hedefEkim)),
                  logOk(oldExtra, oldExtra + miktar),
                  logOk(newExtra, newExtra - miktar)
                ]));
                closeModalSatisAktar();
                refreshKimeSatildiList();
                loadStok();
              });
            });
          });
        });
      }).finally(unlock);
    });
  }

  function satisVeExtraGuncelle(satis, yeni) {
    var eskiMiktar = Number(satis && satis.miktar) || 0;
    var yeniMiktar = Number(yeni && yeni.miktar) || 0;
    var fideId = satis && satis.fide_id;
    return supabase.from('satislar').update({
      musteri_adi: yeni.musteri_adi,
      teslim_tarihi: yeni.teslim_tarihi,
      miktar: yeniMiktar,
      notlar: yeni.notlar,
      kargo: !!yeni.kargo
    }).eq('id', satis.id).then(function (res) {
      if (res.error) throw new Error(supabaseErrorMsg(res.error));
      if (!fideId || eskiMiktar === yeniMiktar) return { extraOnce: null, extraSonra: null };
      return supabase.from('fide_stok').select('extra_fide').eq('id', fideId).maybeSingle().then(function (stokRes) {
        if (stokRes.error || !stokRes.data) throw new Error('Satış güncellendi ama stok okunamadı.');
        var extra = stokRes.data.extra_fide != null ? Number(stokRes.data.extra_fide) : 0;
        if (isNaN(extra)) extra = 0;
        var extraSonra = extra + eskiMiktar - yeniMiktar;
        return supabase.from('fide_stok').update({ extra_fide: extraSonra }).eq('id', fideId).then(function (upd) {
          if (upd.error) throw new Error('Satış güncellendi ama extra fide yazılamadı: ' + supabaseErrorMsg(upd.error));
          return { extraOnce: extra, extraSonra: extraSonra };
        });
      });
    });
  }


  var satisDegistirModal = document.getElementById('modal-satis-degistir');
  var satisDegistirMusteri = document.getElementById('satis-degistir-musteri');
  var satisDegistirTeslim = document.getElementById('satis-degistir-teslim');
  var satisDegistirCariSecici = baglaCariSecici(satisDegistirMusteri, document.getElementById('satis-degistir-musteri-dd'), satisDegistirTeslim);
  function closeSatisDegistirCariDd() {
    if (satisDegistirCariSecici) satisDegistirCariSecici.kapat();
  }
  var satisDegistirMiktar = document.getElementById('satis-degistir-miktar');
  var satisDegistirNotlar = document.getElementById('satis-degistir-notlar');
  var satisDegistirKargo = document.getElementById('satis-degistir-kargo');
  var editingSatisId = null;
  var editingSatisSnap = null;

  function openModalSatisDegistir(satisId) {
    if (!supabase || !satisId) return;
    editingSatisId = satisId;
    editingSatisSnap = null;
    supabase.from('satislar').select('*').eq('id', satisId).single().then(function (res) {
      var s = res.data;
      if (!s) return;
      editingSatisSnap = s;
      if (satisDegistirMusteri) satisDegistirMusteri.value = s.musteri_adi || '';
      if (satisDegistirTeslim) satisDegistirTeslim.value = toIsoDate(s.teslim_tarihi);
      if (satisDegistirMiktar) satisDegistirMiktar.value = s.miktar != null ? String(s.miktar) : '';
      if (satisDegistirNotlar) satisDegistirNotlar.value = s.notlar || '';
      if (satisDegistirKargo) satisDegistirKargo.checked = isKargo(s);
      if (satisDegistirModal) {
        satisDegistirModal.classList.add('open');
        satisDegistirModal.setAttribute('aria-hidden', 'false');
        if (satisDegistirMusteri) satisDegistirMusteri.focus();
      }
    });
  }

  function closeModalSatisDegistir() {
    editingSatisId = null;
    editingSatisSnap = null;
    closeSatisDegistirCariDd();
    if (satisDegistirModal) {
      satisDegistirModal.classList.remove('open');
      satisDegistirModal.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="satis-degistir"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSatisDegistir);
  });
  var btnSatisDegistirOnay = document.getElementById('btn-satis-degistir-onay');
  if (btnSatisDegistirOnay) {
    btnSatisDegistirOnay.addEventListener('click', function () {
      if (!editingSatisId || !supabase) return;
      var musteri = (satisDegistirMusteri && satisDegistirMusteri.value || '').trim();
      var teslim = (satisDegistirTeslim && satisDegistirTeslim.value || '').trim();
      var miktar = parseMiktar(satisDegistirMiktar && satisDegistirMiktar.value);
      if (!musteri) {
        openModalUyari('Müşteri ismi giriniz.');
        if (satisDegistirMusteri) satisDegistirMusteri.focus();
        return;
      }
      if (!teslim) {
        openModalUyari('Teslim tarihi giriniz.');
        if (satisDegistirTeslim) satisDegistirTeslim.focus();
        return;
      }
      if (miktar === null || miktar < 1) {
        openModalUyari('Kaç adet 1 veya daha fazla olmalıdır.');
        if (satisDegistirMiktar) satisDegistirMiktar.focus();
        return;
      }
      satMusteriCariIste(musteri, satisDegistirMusteri, function (cariUnvan) {
      musteri = cariUnvan;
      var notlar = (satisDegistirNotlar && satisDegistirNotlar.value || '').trim() || null;
      var kargo = !!(satisDegistirKargo && satisDegistirKargo.checked);
      var oldS = editingSatisSnap || {};
      var eskiMiktar = Number(oldS.miktar) || 0;
      function kaydetSatisDegistir() {
        var unlock = submitLock(btnSatisDegistirOnay);
        satisVeExtraGuncelle(oldS.id ? oldS : { id: editingSatisId, miktar: eskiMiktar, fide_id: oldS.fide_id }, {
          musteri_adi: musteri,
          teslim_tarihi: teslim,
          miktar: miktar,
          notlar: notlar,
          kargo: kargo
        }).then(function (extraSonuc) {
          logIslem('Satış değiştir', joinLogDetay([
            stokLogLabel(oldS.fide_id),
            musteri,
            logOk(eskiMiktar, miktar),
            extraSonuc && extraSonuc.extraOnce != null ? logOk(extraSonuc.extraOnce, extraSonuc.extraSonra) : '',
            logOkMetin(formatDate(oldS.teslim_tarihi), formatDate(teslim)),
            logOkMetin(oldS.musteri_adi, musteri)
          ]));
          closeModalSatisDegistir();
          refreshKimeSatildiList();
          refreshTeslimModalIfOpen();
          loadStok();
        }).catch(function (err) {
          openModalUyari(err && err.message ? err.message : 'Satış güncellenemedi.');
          loadStok();
        }).then(unlock, unlock);
      }
      var artis = miktar - eskiMiktar;
      if (artis > 0 && oldS.fide_id) {
        supabase.from('fide_stok').select('extra_fide').eq('id', oldS.fide_id).maybeSingle().then(function (stokRes) {
          var extra = (stokRes.data && stokRes.data.extra_fide != null) ? Number(stokRes.data.extra_fide) : 0;
          if (isNaN(extra)) extra = 0;
          if (artis > extra) {
            openModalOnay(
              'Bu grupta sattığınız miktar kadar extra fide yok. Yine de satmak istiyor musunuz?',
              kaydetSatisDegistir,
              { confirmText: 'Evet', cancelText: 'Hayır' }
            );
            return;
          }
          kaydetSatisDegistir();
        });
        return;
      }
      kaydetSatisDegistir();
      });
    });
  }

  var sonrakineAktarPendingId = null;
  var modalSonrakineAktarOnay = document.getElementById('modal-sonrakine-aktar-onay');

  function closeModalSonrakineAktarOnay() {
    sonrakineAktarPendingId = null;
    if (modalSonrakineAktarOnay) {
      modalSonrakineAktarOnay.classList.remove('open');
      modalSonrakineAktarOnay.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="sonrakine-aktar-onay"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSonrakineAktarOnay);
  });
  var btnSonrakineAktarOnay = document.getElementById('btn-sonrakine-aktar-onay');
  if (btnSonrakineAktarOnay) {
    btnSonrakineAktarOnay.addEventListener('click', function () {
      var id = sonrakineAktarPendingId;
      if (!id || !supabase) return;
      var unlock = submitLock(btnSonrakineAktarOnay);
      supabase.from('fide_stok').select('id, cesit, ekim_tarihi, extra_fide, ekilen_miktar, cikan_fide').eq('id', id).maybeSingle().then(function (res) {
        var curr = res.data;
        var miktar = extraGoster(extraAktarRow(curr));
        if (!curr || miktar < 1) {
          closeModalSonrakineAktarOnay();
          openModalUyari('Bu satırda aktarılacak extra fide yok.');
          return;
        }
        var cesit = (curr.cesit || '').trim();
        var ekim = curr.ekim_tarihi || '';
        return supabase.from('fide_stok').select('id, extra_fide, ekim_tarihi, ekilen_miktar, cikan_fide').eq('cesit', cesit).is('deleted_at', null).gt('ekim_tarihi', ekim).order('ekim_tarihi', { ascending: true }).limit(1).then(function (r2) {
          var nextRows = (r2.data && r2.data.length) ? r2.data : [];
          var nextStok = nextRows[0];
          if (!nextStok) {
            closeModalSonrakineAktarOnay();
            openModalUyari('Sonraki ekim tarihine ait stok kaydı bulunamadı.');
            return;
          }
          var nextExtra = extraGoster(extraAktarRow(nextStok));
          return supabase.from('fide_stok').update({ extra_fide: 0 }).eq('id', id).then(function (a) {
            if (a.error) {
              closeModalSonrakineAktarOnay();
              openModalUyari('Aktarım yapılamadı: ' + supabaseErrorMsg(a.error));
              return;
            }
            return supabase.from('fide_stok').update({ extra_fide: nextExtra + miktar }).eq('id', nextStok.id).then(function (b) {
              if (b.error) {
                return supabase.from('fide_stok').update({ extra_fide: miktar }).eq('id', id).then(function () {
                  closeModalSonrakineAktarOnay();
                  openModalUyari('Aktarım yapılamadı. Kaynak stok geri alındı.');
                  loadStok();
                });
              }
              closeModalSonrakineAktarOnay();
              var hedefEkimSonraki = nextStok.ekim_tarihi;
              if (!hedefEkimSonraki) {
                var hedefRowS = stok.find(function (x) { return String(x.id) === String(nextStok.id); });
                if (hedefRowS) hedefEkimSonraki = hedefRowS.ekim_tarihi;
              }
              logIslem('Sonrakine aktar', joinLogDetay([
                cesit,
                'ekim ' + formatDate(ekim),
                logOk(miktar, 0),
                logOk(nextExtra, nextExtra + miktar)
              ]));
              markStokHareket(id);
              markStokHareket(nextStok.id);
              return supabase.from('extra_aktar_hareketleri').insert({
                kaynak_fide_id: id,
                hedef_fide_id: nextStok.id,
                miktar: miktar,
                tip: 'sonrakine'
              }).then(function () { loadStok(); }).catch(function () { loadStok(); });
            });
          });
        });
      }).finally(unlock);
    });
  }

  var oncekineAktarPendingId = null;
  var modalOncekineAktarOnay = document.getElementById('modal-onceki-aktar-onay');

  function closeModalOncekineAktarOnay() {
    oncekineAktarPendingId = null;
    if (modalOncekineAktarOnay) {
      modalOncekineAktarOnay.classList.remove('open');
      modalOncekineAktarOnay.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="onceki-aktar-onay"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalOncekineAktarOnay);
  });
  var btnOncekineAktarOnay = document.getElementById('btn-onceki-aktar-onay-confirm');
  if (btnOncekineAktarOnay) {
    btnOncekineAktarOnay.addEventListener('click', function () {
      var id = oncekineAktarPendingId;
      if (!id || !supabase) return;
      var unlock = submitLock(btnOncekineAktarOnay);
      supabase.from('fide_stok').select('id, cesit, ekim_tarihi, extra_fide, ekilen_miktar, cikan_fide').eq('id', id).maybeSingle().then(function (res) {
        var curr = res.data;
        var miktar = extraGoster(extraAktarRow(curr));
        if (!curr || miktar < 1) {
          closeModalOncekineAktarOnay();
          openModalUyari('Bu satırda aktarılacak extra fide yok.');
          return;
        }
        var cesit = (curr.cesit || '').trim();
        var ekim = curr.ekim_tarihi || '';
        return supabase.from('fide_stok').select('id, extra_fide, ekim_tarihi, ekilen_miktar, cikan_fide').eq('cesit', cesit).is('deleted_at', null).lt('ekim_tarihi', ekim).order('ekim_tarihi', { ascending: false }).limit(1).then(function (r2) {
          var prevRows = (r2.data && r2.data.length) ? r2.data : [];
          var prevStok = prevRows[0];
          if (!prevStok) {
            closeModalOncekineAktarOnay();
            openModalUyari('Önceki ekim tarihine ait stok kaydı bulunamadı.');
            return;
          }
          var prevExtra = extraGoster(extraAktarRow(prevStok));
          return supabase.from('fide_stok').update({ extra_fide: 0 }).eq('id', id).then(function (a) {
            if (a.error) {
              closeModalOncekineAktarOnay();
              openModalUyari('Aktarım yapılamadı: ' + supabaseErrorMsg(a.error));
              return;
            }
            return supabase.from('fide_stok').update({ extra_fide: prevExtra + miktar }).eq('id', prevStok.id).then(function (b) {
              if (b.error) {
                return supabase.from('fide_stok').update({ extra_fide: miktar }).eq('id', id).then(function () {
                  closeModalOncekineAktarOnay();
                  openModalUyari('Aktarım yapılamadı. Kaynak stok geri alındı.');
                  loadStok();
                });
              }
              closeModalOncekineAktarOnay();
              var hedefEkimOnceki = prevStok.ekim_tarihi;
              if (!hedefEkimOnceki) {
                var hedefRowO = stok.find(function (x) { return String(x.id) === String(prevStok.id); });
                if (hedefRowO) hedefEkimOnceki = hedefRowO.ekim_tarihi;
              }
              logIslem('Öncekine aktar', joinLogDetay([
                cesit,
                'ekim ' + formatDate(ekim),
                logOk(miktar, 0),
                logOk(prevExtra, prevExtra + miktar)
              ]));
              markStokHareket(id);
              markStokHareket(prevStok.id);
              return supabase.from('extra_aktar_hareketleri').insert({
                kaynak_fide_id: id,
                hedef_fide_id: prevStok.id,
                miktar: miktar,
                tip: 'oncekine'
              }).then(function () { loadStok(); }).catch(function () { loadStok(); });
            });
          });
        });
      }).finally(unlock);
    });
  }

  var copFideId = null;
  var copFideMaxExtra = 0;
  var modalCop = document.getElementById('modal-cop');
  var copMiktarEl = document.getElementById('cop-miktar');

  function openModalCop(fideId) {
    copFideId = fideId;
    copFideMaxExtra = 0;
    var row = stok.find(function (r) { return String(r.id) === String(fideId); });
    if (row) {
      copFideMaxExtra = Math.max(0, Math.floor(Number(extraGoster(row)) || 0));
    }
    if (copMiktarEl) copMiktarEl.value = '';
    if (modalCop) {
      modalCop.classList.add('open');
      modalCop.setAttribute('aria-hidden', 'false');
      if (copMiktarEl) copMiktarEl.focus();
    }
  }

  function closeModalCop() {
    copFideId = null;
    copFideMaxExtra = 0;
    if (modalCop) {
      modalCop.classList.remove('open');
      modalCop.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="cop"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalCop);
  });
  if (copMiktarEl) {
    copMiktarEl.addEventListener('input', function () {
      this.value = formatMiktarBinlik(this.value);
    });
  }
  var btnCopHepsini = document.getElementById('btn-cop-hepsini');
  if (btnCopHepsini) {
    btnCopHepsini.addEventListener('click', function () {
      if (!copFideId) return;
      if (copFideMaxExtra < 1) {
        openModalUyari('Bu satırda çöpe atılacak extra fide yok.');
        return;
      }
      if (copMiktarEl) {
        copMiktarEl.value = formatMiktarBinlik(String(copFideMaxExtra));
        copMiktarEl.focus();
      }
    });
  }
  document.querySelectorAll('[data-modal-close="cop-kaydi"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalCopKaydi);
  });
  document.querySelectorAll('[data-modal-close="silinenler"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSilinenler);
  });
  var cimlenmeSortKey = 'oran';
  var cimlenmeSortDir = 'desc';
  var cimlenmeFilterCesit = [];
  var cimlenmeFilterEkim = [];
  var cimlenmeFilterDurum = '';

  function getCimlenmeBaseList() {
    return filterStokByEkimCutoff(stok.slice());
  }

  function getCimlenmeFilteredList() {
    var list = getCimlenmeBaseList();
    if (cimlenmeFilterCesit.length) {
      list = list.filter(function (r) {
        return cimlenmeFilterCesit.some(function (name) { return cesitAdEsit(r.cesit, name); });
      });
    }
    if (cimlenmeFilterEkim.length) {
      list = list.filter(function (r) { return dateFilterMatches(ekimTarihiIso(r), cimlenmeFilterEkim); });
    }
    if (cimlenmeFilterDurum === 'girilmis') {
      list = list.filter(function (r) { return hasCikanFide(r); });
    } else if (cimlenmeFilterDurum === 'girilmemis') {
      list = list.filter(function (r) { return !hasCikanFide(r); });
    }
    return list;
  }

  function fillCimlenmeCesitFilter() {
    var host = document.getElementById('cimlenme-filter-cesit-wrap');
    if (!host) return;
    var panel = host.querySelector('.date-multi-panel');
    var btn = host.querySelector('.date-multi-btn');
    if (!panel || !btn) return;
    var names = [];
    var seen = {};
    getCimlenmeBaseList().forEach(function (r) {
      var n = (r.cesit || '').trim();
      if (!n || seen[n]) return;
      seen[n] = true;
      names.push(n);
    });
    names.sort(function (a, b) { return a.localeCompare(b, 'tr'); });
    var valid = {};
    names.forEach(function (n) { valid[n] = true; });
    cimlenmeFilterCesit = (cimlenmeFilterCesit || []).filter(function (n) { return valid[n]; });
    var keySig = names.join('|');
    if (host.getAttribute('data-keys') !== keySig) {
      host.setAttribute('data-keys', keySig);
      var html = dateMultiAllHtml(cimlenmeFilterCesit.length === 0);
      names.forEach(function (name) {
        html += '<label class="date-multi-option"><input type="checkbox" value="' + name.replace(/"/g, '&quot;') + '"' +
          (cimlenmeFilterCesit.indexOf(name) !== -1 ? ' checked' : '') + '> ' + name.replace(/</g, '&lt;') + '</label>';
      });
      if (!names.length) html += '<p class="date-multi-empty">Çeşit yok</p>';
      panel.innerHTML = html;
    } else {
      syncDateMultiChecks(panel, cimlenmeFilterCesit);
    }
    btn.textContent = cesitFilterLabel(cimlenmeFilterCesit);
    btn.classList.toggle('filter-active', cimlenmeFilterCesit.length > 0);
    btn.setAttribute('aria-label', 'Çeşit filtresi, ' + cesitFilterLabel(cimlenmeFilterCesit));
  }

  function fillCimlenmeFilters() {
    fillCimlenmeCesitFilter();
    var forDates = getCimlenmeBaseList();
    if (cimlenmeFilterCesit.length) {
      forDates = forDates.filter(function (r) {
        return cimlenmeFilterCesit.some(function (name) { return cesitAdEsit(r.cesit, name); });
      });
    }
    cimlenmeFilterEkim = fillStokDateFilter(
      document.getElementById('cimlenme-filter-ekim-wrap'),
      uniqueIsoDates(forDates, ekimTarihiIso),
      cimlenmeFilterEkim
    );
    var ekimBtn = document.getElementById('cimlenme-filter-ekim');
    if (ekimBtn) ekimBtn.setAttribute('aria-label', 'Ekim tarihi filtresi, ' + dateFilterLabel(cimlenmeFilterEkim));
    fillCimlenmeDurumFilter();
    var clearBtn = document.getElementById('cimlenme-filters-clear');
    if (clearBtn) clearBtn.hidden = !(cimlenmeFilterCesit.length || cimlenmeFilterEkim.length || cimlenmeFilterDurum);
  }

  function fillCimlenmeDurumFilter() {
    var host = document.getElementById('cimlenme-filter-durum-wrap');
    if (!host) return;
    var panel = host.querySelector('.date-multi-panel');
    var btn = host.querySelector('.date-multi-btn');
    if (!panel || !btn) return;
    var selected = cimlenmeFilterDurum ? [cimlenmeFilterDurum] : [];
    if (host.getAttribute('data-keys') !== 'durum') {
      host.setAttribute('data-keys', 'durum');
      panel.innerHTML = dateMultiAllHtml(!cimlenmeFilterDurum) +
        '<label class="date-multi-option"><input type="checkbox" value="girilmis"' + (cimlenmeFilterDurum === 'girilmis' ? ' checked' : '') + '> Girilmiş</label>' +
        '<label class="date-multi-option"><input type="checkbox" value="girilmemis"' + (cimlenmeFilterDurum === 'girilmemis' ? ' checked' : '') + '> Girilmemiş</label>';
    } else {
      syncDateMultiChecks(panel, selected);
    }
    var label = !cimlenmeFilterDurum ? 'Tümü' : (cimlenmeFilterDurum === 'girilmis' ? 'Girilmiş' : 'Girilmemiş');
    btn.textContent = label;
    btn.classList.toggle('filter-active', !!cimlenmeFilterDurum);
    btn.setAttribute('aria-label', 'Çimlenme filtresi, ' + label);
  }

  function sortCimlenmeList(list) {
    var dir = cimlenmeSortDir === 'asc' ? 1 : -1;
    list.sort(function (a, b) {
      var cmp = 0;
      var key = cimlenmeSortKey;
      if (key === 'oran') {
        var oa = cimlenmeOrani(a);
        var ob = cimlenmeOrani(b);
        if (oa == null && ob == null) cmp = 0;
        else if (oa == null) return 1;
        else if (ob == null) return -1;
        else cmp = oa - ob;
      } else if (key === 'cesit') {
        cmp = String(a.cesit || '').localeCompare(String(b.cesit || ''), 'tr');
      } else if (key === 'ekim_tarihi') {
        cmp = ekimTarihiIso(a).localeCompare(ekimTarihiIso(b));
      } else if (key === 'ekim_no') {
        var sa = String(a.ekim_no == null ? '' : a.ekim_no).trim();
        var sb = String(b.ekim_no == null ? '' : b.ekim_no).trim();
        var na = Number(sa);
        var nb = Number(sb);
        if (sa !== '' && sb !== '' && !isNaN(na) && !isNaN(nb)) cmp = na - nb;
        else cmp = sa.localeCompare(sb, 'tr');
      } else if (key === 'ekilen_miktar' || key === 'cikan_fide') {
        var aMissing = key === 'cikan_fide' && !hasCikanFide(a);
        var bMissing = key === 'cikan_fide' && !hasCikanFide(b);
        if (aMissing && bMissing) cmp = 0;
        else if (aMissing) return 1;
        else if (bMissing) return -1;
        else {
          var va = Number(a[key]);
          var vb = Number(b[key]);
          if (isNaN(va)) va = 0;
          if (isNaN(vb)) vb = 0;
          cmp = va - vb;
        }
      }
      if (cmp === 0) {
        cmp = ekimTarihiIso(b).localeCompare(ekimTarihiIso(a));
        if (cmp === 0) cmp = String(a.cesit || '').localeCompare(String(b.cesit || ''), 'tr');
      }
      return cmp * dir;
    });
    return list;
  }

  function cimlenmeSortTh(key, label) {
    var arrow = cimlenmeSortKey === key ? (cimlenmeSortDir === 'asc' ? ' ▲' : ' ▼') : '';
    return '<th class="sortable" data-sort="' + key + '" style="cursor:pointer;user-select:none">' +
      escHtml(label) + arrow + '</th>';
  }

  function loadCimlenmeInto(hostEl) {
    if (!hostEl) return;
    fillCimlenmeFilters();
    var list = getCimlenmeFilteredList();
    if (!list.length) {
      hostEl.innerHTML = '<p class="px-4 py-2">Kayıt yok.</p>';
      return;
    }
    sortCimlenmeList(list);
    var toplamEkilen = 0;
    var toplamCikan = 0;
    var inner = list.map(function (r) {
      var ekilenN = r.ekilen_miktar != null ? Number(r.ekilen_miktar) : 0;
      var cikanN = r.cikan_fide != null ? Number(r.cikan_fide) : NaN;
      if (isNaN(ekilenN)) ekilenN = 0;
      var cikanVar = hasCikanFide(r);
      if (cikanVar && ekilenN > 0) {
        toplamEkilen += ekilenN;
        toplamCikan += cikanN;
      }
      var oran = cimlenmeOrani(r);
      return '<tr>' +
        '<td class="px-4 py-2">' + escHtml(r.cesit || '—') + '</td>' +
        '<td class="px-4 py-2">' + formatDate(r.ekim_tarihi) + '</td>' +
        '<td class="px-4 py-2">' + formatEkimNo(r.ekim_no) + '</td>' +
        '<td class="px-4 py-2">' + formatNum(ekilenN) + '</td>' +
        '<td class="px-4 py-2">' + (cikanVar ? formatNum(cikanN) : '—') + '</td>' +
        '<td class="px-4 py-2">' + formatCimlenmeYuzde(oran) + '</td>' +
        '</tr>';
    }).join('');
    var ort = toplamEkilen > 0 ? (toplamCikan / toplamEkilen) * 100 : null;
    hostEl.innerHTML = '<table class="panel-table"><thead><tr>' +
      cimlenmeSortTh('cesit', 'Çeşit') +
      cimlenmeSortTh('ekim_tarihi', 'Ekim tarihi') +
      cimlenmeSortTh('ekim_no', 'Ekim no') +
      cimlenmeSortTh('ekilen_miktar', 'Ekilen') +
      cimlenmeSortTh('cikan_fide', 'Çıkan') +
      cimlenmeSortTh('oran', 'Çimlenme') +
      '</tr></thead><tbody>' + inner + '</tbody>' +
      '<tfoot><tr><td class="px-4 py-2" colspan="3">Ağırlıklı ortalama</td>' +
      '<td class="px-4 py-2">' + formatNum(toplamEkilen) + '</td>' +
      '<td class="px-4 py-2">' + formatNum(toplamCikan) + '</td>' +
      '<td class="px-4 py-2">' + formatCimlenmeYuzde(ort) + '</td></tr></tfoot></table>';
  }

  function openModalCimlenme() {
    var modal = document.getElementById('modal-cimlenme');
    var body = document.getElementById('modal-cimlenme-body');
    if (!modal || !body) return;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    loadCimlenmeInto(body);
  }

  function closeModalCimlenme() {
    var modal = document.getElementById('modal-cimlenme');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  var btnToolbarCimlenme = document.getElementById('btn-toolbar-cimlenme');
  if (btnToolbarCimlenme) {
    btnToolbarCimlenme.addEventListener('click', openModalCimlenme);
  }
  var cimlenmeFiltersEl = document.getElementById('cimlenme-filters');
  if (cimlenmeFiltersEl) {
    cimlenmeFiltersEl.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.date-multi-btn');
      if (!btn) return;
      ev.preventDefault();
      toggleDateMulti(btn.closest('.date-multi'));
    });
    cimlenmeFiltersEl.addEventListener('change', function (ev) {
      var input = ev.target;
      if (!input || !input.matches || !input.matches('.date-multi-option input')) return;
      var wrap = input.closest('.date-multi');
      if (!wrap) return;
      var field = wrap.getAttribute('data-filter-field');
      if (field === 'durum') {
        if (input.value === FILTER_ALL || !input.checked) {
          cimlenmeFilterDurum = '';
          wrap.querySelectorAll('.date-multi-option input').forEach(function (cb) {
            cb.checked = cb.value === FILTER_ALL;
          });
        } else {
          cimlenmeFilterDurum = input.value;
          wrap.querySelectorAll('.date-multi-option input').forEach(function (cb) {
            cb.checked = cb.value === input.value;
          });
        }
      } else {
        var vals = applyDateMultiChange(wrap, input);
        if (field === 'cesit') cimlenmeFilterCesit = vals;
        else if (field === 'ekim') cimlenmeFilterEkim = vals;
      }
      var body = document.getElementById('modal-cimlenme-body');
      if (body) loadCimlenmeInto(body);
    });
  }
  var cimlenmeFiltersClear = document.getElementById('cimlenme-filters-clear');
  if (cimlenmeFiltersClear) {
    cimlenmeFiltersClear.addEventListener('click', function () {
      cimlenmeFilterCesit = [];
      cimlenmeFilterEkim = [];
      cimlenmeFilterDurum = '';
      closeAllDateMultis();
      var body = document.getElementById('modal-cimlenme-body');
      if (body) loadCimlenmeInto(body);
    });
  }
  var cimlenmeBodyEl = document.getElementById('modal-cimlenme-body');
  if (cimlenmeBodyEl) {
    cimlenmeBodyEl.addEventListener('click', function (e) {
      var th = e.target.closest('th.sortable');
      if (!th) return;
      var key = th.getAttribute('data-sort');
      if (!key) return;
      if (cimlenmeSortKey === key) {
        cimlenmeSortDir = cimlenmeSortDir === 'asc' ? 'desc' : 'asc';
      } else {
        cimlenmeSortKey = key;
        cimlenmeSortDir = key === 'oran' || key === 'ekim_tarihi' ? 'desc' : 'asc';
      }
      loadCimlenmeInto(cimlenmeBodyEl);
    });
  }
  document.querySelectorAll('[data-modal-close="cimlenme"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalCimlenme);
  });

  var btnToolbarSilinenler = document.getElementById('btn-toolbar-silinenler');
  if (btnToolbarSilinenler) {
    btnToolbarSilinenler.addEventListener('click', function () { openModalSilinenler(); });
  }
  var modalSilinenlerBody = document.getElementById('modal-silinenler-body');
  if (modalSilinenlerBody) {
    modalSilinenlerBody.addEventListener('change', function (e) {
      var all = e.target.closest('#silinen-sec-all');
      if (all) {
        modalSilinenlerBody.querySelectorAll('.silinen-row-select').forEach(function (cb) {
          cb.checked = all.checked;
        });
        syncSilinenTopluBtn();
        return;
      }
      if (e.target && e.target.classList.contains('silinen-row-select')) {
        var boxes = modalSilinenlerBody.querySelectorAll('.silinen-row-select');
        var checked = modalSilinenlerBody.querySelectorAll('.silinen-row-select:checked');
        var head = document.getElementById('silinen-sec-all');
        if (head) head.checked = boxes.length > 0 && checked.length === boxes.length;
        syncSilinenTopluBtn();
      }
    });
    modalSilinenlerBody.addEventListener('click', function (e) {
      var detayBtn = e.target.closest('.btn-silinen-detay');
      if (detayBtn) {
        e.preventDefault();
        toggleSilinenDetay(detayBtn);
        return;
      }
      var hardBtn = e.target.closest('.btn-silinen-kalici-sil');
      if (hardBtn) {
        e.preventDefault();
        if (!isMeldusMaster()) {
          openModalUyari('Kalıcı silme yalnızca master kullanıcıya açık.');
          return;
        }
        var hid = hardBtn.getAttribute('data-id');
        if (!hid) return;
        openModalOnay('Bu kayıt kalıcı silinecek. Satış, çöp ve aktarım kayıtları da silinir. Geri alınamaz. Emin misiniz?', function () {
          var unlock = submitLock(hardBtn);
          var row = silinenlerCache[hid] || {};
          hardDeleteStokById(hid, function (res) {
            try {
              if (!res.error) {
                logIslem('Stok kalıcı sil', joinLogDetay([
                  stokLogLabel(row) || ('id ' + hid),
                  'kalıcı'
                ]));
                refreshSilinenlerModalIfOpen();
                loadStok();
              } else {
                var msg = (res.error && res.error.message) ? res.error.message : 'Kalıcı silinemedi.';
                openModalUyari('Kalıcı silinemedi: ' + msg);
              }
            } finally {
              unlock();
            }
          });
        }, { confirmText: 'Kalıcı sil' });
        return;
      }
      var btn = e.target.closest('.btn-silinen-geri-al');
      if (!btn) return;
      var id = btn.getAttribute('data-id');
      if (!id) return;
      openModalOnay('Bu kayıt geri alınacak ve stok listesine dönecek. Emin misiniz?', function () {
        var unlock = submitLock(btn);
        supabase.from('fide_stok').select('cesit, ekim_tarihi, ekim_no, ekilen_miktar, extra_fide').eq('id', id).maybeSingle().then(function (pre) {
          var row = pre.data || {};
          restoreStokById(id, function (res) {
            try {
              if (!res.error) {
                logIslem('Stok geri al', joinLogDetay([
                  stokLogLabel(row) || ('id ' + id),
                  logOk(0, row.extra_fide)
                ]));
                refreshSilinenlerModalIfOpen();
                loadStok();
              } else {
                var msg = (res.error && res.error.message) ? res.error.message : 'Geri alınamadı.';
                openModalUyari('Geri alınamadı: ' + msg);
              }
            } finally {
              unlock();
            }
          });
        });
      }, { confirmText: 'Geri al' });
    });
  }
  var btnSilinenTopluKalici = document.getElementById('btn-silinen-toplu-kalici');
  if (btnSilinenTopluKalici) {
    btnSilinenTopluKalici.addEventListener('click', function () {
      if (!isMeldusMaster()) {
        openModalUyari('Kalıcı silme yalnızca master kullanıcıya açık.');
        return;
      }
      var ids = getSelectedSilinenIds();
      if (!ids.length) {
        openModalUyari('Kalıcı silmek için kayıt seçin.');
        return;
      }
      openModalOnay(ids.length + ' kayıt kalıcı silinecek. Satış, çöp ve aktarım kayıtları da silinir. Geri alınamaz. Emin misiniz?', function () {
        var unlock = submitLock(btnSilinenTopluKalici);
        var labels = ids.map(function (hid) {
          return stokLogLabel(silinenlerCache[hid] || {}) || ('id ' + hid);
        });
        hardDeleteStokByIds(ids, function (res) {
          try {
            if (!res.error) {
              logIslem('Stok kalıcı sil', joinLogDetay([
                labels.join(', '),
                ids.length + ' kayıt'
              ]));
              refreshSilinenlerModalIfOpen();
              loadStok();
            } else {
              var msg = (res.error && res.error.message) ? res.error.message : 'Kalıcı silinemedi.';
              openModalUyari('Kalıcı silinemedi: ' + msg);
            }
          } finally {
            unlock();
          }
        });
      }, { confirmText: 'Kalıcı sil' });
    });
  }
  var silOnayPendingId = null;
  var modalSilOnay = document.getElementById('modal-sil-onay');
  function openModalSilOnay(id) {
    silOnayPendingId = id;
    var p = document.getElementById('modal-sil-onay-mesaj');
    if (p) {
      p.textContent = hasStokHareket(id)
        ? 'Bu kayıtta hareket var. Yine de silmek istiyor musunuz? (geri alınabilir)'
        : 'Bu kayıt silinecek (geri alınabilir). Emin misiniz?';
    }
    if (modalSilOnay) { modalSilOnay.classList.add('open'); modalSilOnay.setAttribute('aria-hidden', 'false'); }
  }
  function closeModalSilOnay() {
    silOnayPendingId = null;
    if (modalSilOnay) { modalSilOnay.classList.remove('open'); modalSilOnay.setAttribute('aria-hidden', 'true'); }
  }
  document.querySelectorAll('[data-modal-close="sil-onay"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalSilOnay);
  });
  var btnSilOnay = document.getElementById('btn-sil-onay');
  if (btnSilOnay) {
    btnSilOnay.addEventListener('click', function () {
      var id = silOnayPendingId;
      closeModalSilOnay();
      if (!id || !supabase) return;
      var unlock = submitLock(btnSilOnay);
      var silRow = stok.find(function (x) { return String(x.id) === String(id); });
      var silDetay = silRow
        ? joinLogDetay([
          stokLogLabel(silRow),
          logOk(silRow.extra_fide, 0)
        ])
        : joinLogDetay(['id ' + id, logOk(0, 0)]);
      softDeleteStokByIds([id], function (res) {
        try {
          if (!res.error) {
            logIslem('Stok silme', silDetay);
            refreshSilinenlerModalIfOpen();
            loadStok();
          } else {
            var msg = (res.error && res.error.message) ? res.error.message : 'Silme yapılamadı.';
            if (/deleted_at/i.test(msg)) {
              openModalUyari('Silme için deleted_at kolonu gerekir. Supabase’de meldus/sql/fide_stok_soft_delete.sql çalıştırın.');
            } else {
              openModalUyari('Silinemedi: ' + msg);
            }
          }
        } finally {
          unlock();
        }
      });
    });
  }

  var modalUyari = document.getElementById('modal-uyari');
  var modalUyariMesaj = document.getElementById('modal-uyari-mesaj');
  function openModalUyari(msg) {
    if (modalUyariMesaj) modalUyariMesaj.textContent = msg || '';
    if (modalUyari) { modalUyari.classList.add('open'); modalUyari.setAttribute('aria-hidden', 'false'); }
  }
  function closeModalUyari() {
    if (modalUyari) { modalUyari.classList.remove('open'); modalUyari.setAttribute('aria-hidden', 'true'); }
  }
  document.querySelectorAll('[data-modal-close="uyari"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalUyari);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    if (!modalUyari || !modalUyari.classList.contains('open')) return;
    e.preventDefault();
    closeModalUyari();
  });

  var modalOnay = document.getElementById('modal-onay');
  var modalOnayMesaj = document.getElementById('modal-onay-mesaj');
  var btnOnayEvet = document.getElementById('btn-onay-evet');
  var onayPendingFn = null;
  function openModalOnay(msg, onConfirm, opts) {
    opts = opts || {};
    onayPendingFn = typeof onConfirm === 'function' ? onConfirm : null;
    if (modalOnayMesaj) modalOnayMesaj.textContent = msg || '';
    if (btnOnayEvet) btnOnayEvet.textContent = opts.confirmText || 'Onayla';
    var cancelBtn = document.querySelector('#modal-onay [data-modal-close="onay"]');
    if (cancelBtn) cancelBtn.textContent = opts.cancelText || 'Vazgeç';
    if (modalOnay) { modalOnay.classList.add('open'); modalOnay.setAttribute('aria-hidden', 'false'); }
  }
  function closeModalOnay() {
    onayPendingFn = null;
    if (modalOnay) { modalOnay.classList.remove('open'); modalOnay.setAttribute('aria-hidden', 'true'); }
  }
  if (btnOnayEvet) {
    btnOnayEvet.addEventListener('click', function () {
      var fn = onayPendingFn;
      closeModalOnay();
      if (fn) fn();
    });
  }
  document.querySelectorAll('[data-modal-close="onay"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalOnay);
  });

  var copKaydiDegistirId = null;
  var copKaydiDegistirFideId = null;
  var copKaydiDegistirOldMiktar = 0;
  var modalCopKaydiDegistir = document.getElementById('modal-cop-kaydi-degistir');
  var copKaydiDegistirMiktarEl = document.getElementById('cop-kaydi-degistir-miktar');

  function openModalCopKaydiDegistir(copId, fideId, oldMiktar) {
    copKaydiDegistirId = copId;
    copKaydiDegistirFideId = fideId;
    copKaydiDegistirOldMiktar = oldMiktar;
    if (copKaydiDegistirMiktarEl) copKaydiDegistirMiktarEl.value = oldMiktar > 0 ? String(oldMiktar) : '';
    if (modalCopKaydiDegistir) {
      modalCopKaydiDegistir.classList.add('open');
      modalCopKaydiDegistir.setAttribute('aria-hidden', 'false');
      if (copKaydiDegistirMiktarEl) copKaydiDegistirMiktarEl.focus();
    }
  }

  function closeModalCopKaydiDegistir() {
    copKaydiDegistirId = null;
    copKaydiDegistirFideId = null;
    copKaydiDegistirOldMiktar = 0;
    if (modalCopKaydiDegistir) {
      modalCopKaydiDegistir.classList.remove('open');
      modalCopKaydiDegistir.setAttribute('aria-hidden', 'true');
    }
  }

  var copKaydiSilCopId = null;
  var copKaydiSilFideId = null;
  var copKaydiSilMiktar = 0;
  var modalCopKaydiSil = document.getElementById('modal-cop-kaydi-sil');

  function openModalCopKaydiSil(copId, fideId, miktar) {
    copKaydiSilCopId = copId;
    copKaydiSilFideId = fideId;
    copKaydiSilMiktar = miktar;
    if (modalCopKaydiSil) {
      modalCopKaydiSil.classList.add('open');
      modalCopKaydiSil.setAttribute('aria-hidden', 'false');
    }
  }

  function closeModalCopKaydiSil() {
    copKaydiSilCopId = null;
    copKaydiSilFideId = null;
    copKaydiSilMiktar = 0;
    if (modalCopKaydiSil) {
      modalCopKaydiSil.classList.remove('open');
      modalCopKaydiSil.setAttribute('aria-hidden', 'true');
    }
  }

  document.querySelectorAll('[data-modal-close="cop-kaydi-degistir"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalCopKaydiDegistir);
  });
  document.querySelectorAll('[data-modal-close="cop-kaydi-sil"]').forEach(function (btn) {
    btn.addEventListener('click', closeModalCopKaydiSil);
  });

  document.addEventListener('click', function (e) {
    var bDeg = e.target.closest('.btn-cop-kaydi-degistir');
    if (bDeg) {
      var cid = bDeg.getAttribute('data-cop-id');
      var fid = bDeg.getAttribute('data-fide-id');
      var mm = Number(bDeg.getAttribute('data-miktar'));
      if (cid && fid) openModalCopKaydiDegistir(cid, fid, isNaN(mm) ? 0 : mm);
      return;
    }
    var bGeri = e.target.closest('#modal-cop-kaydi .btn-hareket-cop-geri-al, #cop-tbody .btn-hareket-cop-geri-al');
    if (bGeri) {
      geriAlCopKaydi(
        bGeri.getAttribute('data-cop-id'),
        bGeri.getAttribute('data-fide-id'),
        bGeri.getAttribute('data-miktar')
      );
    }
  });

  var btnCopKaydiDegistirOnay = document.getElementById('btn-cop-kaydi-degistir-onay');
  if (btnCopKaydiDegistirOnay) {
    btnCopKaydiDegistirOnay.addEventListener('click', function () {
      if (!copKaydiDegistirId || !copKaydiDegistirFideId || !supabase) return;
      var newM = parseMiktar(copKaydiDegistirMiktarEl && copKaydiDegistirMiktarEl.value);
      if (newM === null || newM < 1) {
        openModalUyari('Miktar 1 veya daha fazla olmalıdır.');
        return;
      }
      var oldM = copKaydiDegistirOldMiktar;
      var delta = newM - oldM;
      var unlock = submitLock(btnCopKaydiDegistirOnay);
      supabase.from('fide_stok').select('extra_fide').eq('id', copKaydiDegistirFideId).maybeSingle().then(function (r) {
        var extra = (r.data && r.data.extra_fide != null ? Number(r.data.extra_fide) : 0);
        if (isNaN(extra)) extra = 0;
        var newExtra = extra - delta;
        if (newExtra < 0) {
          openModalUyari('Stokta yeterli extra fide yok (mevcut: ' + extra + ', gerekli ek düşüş: ' + delta + ').');
          return;
        }
        return supabase.from('cop_kayitlari').update({ miktar: newM }).eq('id', copKaydiDegistirId).then(function (up) {
          if (up.error) {
            openModalUyari('Güncellenemedi.');
            return;
          }
          return supabase.from('fide_stok').update({ extra_fide: newExtra }).eq('id', copKaydiDegistirFideId).then(function (u2) {
            if (u2.error) {
              openModalUyari('Stok güncellenemedi.');
              return;
            }
            logIslem('Çöp değiştir', joinLogDetay([
              stokLogLabel(copKaydiDegistirFideId),
              logOk(oldM, newM),
              logOk(extra, newExtra)
            ]));
            closeModalCopKaydiDegistir();
            loadStok();
            loadCop();
            refreshCopKaydiModalIfOpen();
            refreshStokHareketlerIfOpen();
          });
        });
      }).finally(unlock);
    });
  }

  var btnCopKaydiSilOnay = document.getElementById('btn-cop-kaydi-sil-onay');
  if (btnCopKaydiSilOnay) {
    btnCopKaydiSilOnay.addEventListener('click', function () {
      var cid = copKaydiSilCopId;
      var fid = copKaydiSilFideId;
      var m = copKaydiSilMiktar;
      closeModalCopKaydiSil();
      if (!cid || !fid) return;
      geriAlCopKaydi(cid, fid, m);
    });
  }

  var btnCopOnay = document.getElementById('btn-cop-onay');
  if (btnCopOnay) {
    btnCopOnay.addEventListener('click', function () {
      if (!copFideId || !supabase) return;
      var miktar = parseMiktar(copMiktarEl && copMiktarEl.value);
      if (miktar === null || miktar < 1) {
        openModalUyari('Çöpe atılacak miktar 1 veya daha fazla olmalıdır.');
        return;
      }
      var unlock = submitLock(btnCopOnay);
      supabase.from('fide_stok').select('extra_fide').eq('id', copFideId).maybeSingle().then(function (r) {
        var extra = (r.data && r.data.extra_fide != null ? Number(r.data.extra_fide) : 0);
        if (miktar > extra) {
          openModalUyari('Stokta yeterli extra fide yok (mevcut: ' + extra + ').');
          return;
        }
        return supabase.from('cop_kayitlari').insert({ fide_id: copFideId, miktar: miktar }).then(function (res) {
          if (res.error) {
            openModalUyari('Çöp kaydı eklenemedi: ' + supabaseErrorMsg(res.error));
            return;
          }
          return supabase.from('fide_stok').update({ extra_fide: extra - miktar }).eq('id', copFideId).then(function (u) {
            closeModalCop();
            if (u.error) {
              openModalUyari('Çöp kaydı eklendi ama stok düşülemedi: ' + supabaseErrorMsg(u.error));
            }
            logIslem('Çöpe at', joinLogDetay([
              stokLogLabel(copFideId),
              logOk(extra, extra - miktar)
            ]));
            markStokHareket(copFideId);
            loadStok();
            loadCop();
            refreshCopKaydiModalIfOpen();
          });
        });
      }).finally(unlock);
    });
  }

  var stokTbody = document.getElementById('stok-tbody');
  if (stokTbody) {
    stokTbody.addEventListener('click', function (e) {
      var id;
      var cesitCell = e.target.closest('td.col-cesit');
      if (cesitCell) {
        var cesitAd = (cesitCell.textContent || '').trim();
        if (cesitAd && cesitAd !== '—') openModalYetistirme(cesitAd);
        return;
      }
      var btnSat = e.target.closest('.btn-sat');
      if (btnSat) {
        id = btnSat.getAttribute('data-id');
        if (id) openModalSat(id);
        return;
      }
      var btnKimeSatildi = e.target.closest('.btn-kime-satildi');
      if (btnKimeSatildi) {
        id = btnKimeSatildi.getAttribute('data-id');
        if (id) openModalKimeSatildi(id);
        return;
      }
      var btnDegistir = e.target.closest('.btn-degistir');
      if (btnDegistir) {
        id = btnDegistir.getAttribute('data-id');
        if (id) openModalDegistir(id);
        return;
      }
      var btnAktar = e.target.closest('.btn-aktar');
      if (btnAktar) {
        id = btnAktar.getAttribute('data-id');
        if (id && supabase) {
          supabase.from('fide_stok').select('id, cesit, ekim_tarihi, extra_fide').eq('id', id).maybeSingle().then(function (res) {
            var curr = res.data;
            if (!curr || curr.extra_fide == null || Number(curr.extra_fide) < 1) {
              openModalUyari('Bu satırda aktarılacak extra fide yok.');
              return;
            }
            var cesit = (curr.cesit || '').trim();
            var ekim = curr.ekim_tarihi || '';
            supabase.from('fide_stok').select('id, extra_fide').eq('cesit', cesit).is('deleted_at', null).gt('ekim_tarihi', ekim).order('ekim_tarihi', { ascending: true }).limit(1).then(function (r2) {
              var nextRows = (r2.data && r2.data.length) ? r2.data : [];
              if (!nextRows[0]) {
                openModalUyari('Sonraki ekim tarihine ait stok kaydı bulunamadı.');
                return;
              }
              sonrakineAktarPendingId = id;
              var modalOnay = document.getElementById('modal-sonrakine-aktar-onay');
              if (modalOnay) {
                modalOnay.classList.add('open');
                modalOnay.setAttribute('aria-hidden', 'false');
              }
            });
          });
        }
        return;
      }
      var btnOncekiAktar = e.target.closest('.btn-onceki-aktar');
      if (btnOncekiAktar) {
        id = btnOncekiAktar.getAttribute('data-id');
        if (id && supabase) {
          supabase.from('fide_stok').select('id, cesit, ekim_tarihi, extra_fide').eq('id', id).maybeSingle().then(function (res) {
            var curr = res.data;
            if (!curr || curr.extra_fide == null || Number(curr.extra_fide) < 1) {
              openModalUyari('Bu satırda aktarılacak extra fide yok.');
              return;
            }
            var cesit = (curr.cesit || '').trim();
            var ekim = curr.ekim_tarihi || '';
            supabase.from('fide_stok').select('id, extra_fide').eq('cesit', cesit).is('deleted_at', null).lt('ekim_tarihi', ekim).order('ekim_tarihi', { ascending: false }).limit(1).then(function (r2) {
              var prevRows = (r2.data && r2.data.length) ? r2.data : [];
              if (!prevRows[0]) {
                openModalUyari('Önceki ekim tarihine ait stok kaydı bulunamadı.');
                return;
              }
              oncekineAktarPendingId = id;
              var modalOnay = document.getElementById('modal-onceki-aktar-onay');
              if (modalOnay) {
                modalOnay.classList.add('open');
                modalOnay.setAttribute('aria-hidden', 'false');
              }
            });
          });
        }
        return;
      }
      var btnCopeAt = e.target.closest('.btn-cope-at');
      if (btnCopeAt) {
        id = btnCopeAt.getAttribute('data-id');
        if (id) openModalCop(id);
        return;
      }
      var btn = e.target.closest('.btn-sil');
      if (btn) {
        id = btn.getAttribute('data-id');
        if (id && supabase) withNoOpenTeslimSatis([id], function () { openModalSilOnay(id); });
        return;
      }
      var btnHareketler = e.target.closest('.btn-hareketler');
      if (btnHareketler) {
        id = btnHareketler.getAttribute('data-id');
        if (id) openModalStokHareketler(id);
        return;
      }
    });
  }

  function switchMainView(v) {
    document.querySelectorAll('.panel-nav[data-view]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === v);
    });
    document.querySelectorAll('main.panel-main section[data-view]').forEach(function (sec) {
      sec.classList.toggle('active', sec.getAttribute('data-view') === v);
    });
  }

  document.querySelectorAll('.panel-nav[data-view]').forEach(function (navBtn) {
    navBtn.addEventListener('click', function () {
      var view = navBtn.getAttribute('data-view');
      if (!view) return;
      switchMainView(view);
      if (view === 'cop') loadCop();
    });
  });

  var btnToolbarCop = document.getElementById('btn-toolbar-cop');
  if (btnToolbarCop) {
    btnToolbarCop.addEventListener('click', function () { openModalCopKaydi(); });
  }

  function startMeldusApp() {
    loadCesitTanimlari();
    renderCesitFilters();
    loadYetistirmeKartlari();
    loadStok();
    kontrolSiparisEkimAcilis();
  }
  if (window.meldusAuth && typeof window.meldusAuth.whenReady === 'function') {
    window.meldusAuth.whenReady(startMeldusApp);
  } else {
    startMeldusApp();
  }
})();
