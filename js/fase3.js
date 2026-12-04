/* ==========================================================
   GENIUS · Fase 3 del panel de socios
   Materiales y proveedores · Pagos · Calendario · Gastos
   Se carga antes de admin.js. admin.js le entrega sus
   utilidades con GeniusFase3.init(api) y le pide las vistas.
   ========================================================== */
(function (global) {
  'use strict';

  const U = global.GeniusUtil, DB = global.GeniusDB, esc = U.esc, clp = U.clp;
  let P = null;                       // utilidades del panel (las pone admin.js)
  const $ = function (id) { return document.getElementById(id); };
  const IVA = 1.19;

  const MEDIOS = { transferencia: 'Transferencia', efectivo: 'Efectivo', debito: 'Tarjeta de débito', credito: 'Tarjeta de crédito', link: 'Link de pago', otro: 'Otro' };
  const TIPOS_PAGO = { abono: 'Abono', saldo: 'Saldo', parcial: 'Pago parcial' };
  const CAT_MAT = { ppf: 'PPF', ceramico: 'Cerámico', polarizado: 'Polarizado', pulido: 'Pulido', limpieza: 'Limpieza', seguridad: 'Láminas de seguridad', otro: 'Otro' };
  const CAT_GASTO = { materiales: 'Materiales', herramientas: 'Herramientas y equipos', local: 'Arriendo y cuentas', otro: 'Otros' };
  const UNIDADES = [['m', 'Metro (m)'], ['m2', 'Metro cuadrado (m²)'], ['l', 'Litro (L)'], ['kg', 'Kilo (kg)'], ['un', 'Unidad'], ['kit', 'Kit'], ['rollo', 'Rollo']];
  const TIPOS_EV = { visita: 'Evaluación o visita', ingreso: 'Ingreso de vehículo', revision: 'Revisión postventa', otro: 'Otro' };
  const COLORES_LINEA = ['#4B45FF', '#E8883A', '#1E8A5B', '#B7791F', '#6A2A93'];

  /* ---------- fechas ---------- */
  function ymd(d) { d = new Date(d); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dmy(s) { return String(s || '').split('-').reverse().join('-'); }
  function corta(iso) { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }); }
  function numTxt(s) { const n = parseFloat(String(s == null ? '' : s).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : n; }
  function undTxt(m) { return U.unidades[m ? m.unidad : 'un'] || ''; }
  function pct(n) { return (n > 0 ? '+' : '') + String(Math.round(n * 10) / 10).replace('.', ',') + '%'; }

  /* ---------- compras, materiales y costos ---------- */
  function ivaInc(total) { return total - Math.round(total / IVA); }
  function netoCompra(c) { return c.doc === 'factura' ? c.total - ivaInc(c.total) : c.total; }
  function material(db, id) { return (db.materiales || []).find(function (m) { return m.id === id; }); }
  function proveedor(db, id) { return (db.proveedores || []).find(function (p) { return p.id === id; }); }
  function asegurarProveedor(db, nombre) {
    nombre = String(nombre || '').trim(); if (!nombre) return null;
    db.proveedores = db.proveedores || [];
    let p = db.proveedores.find(function (x) { return x.nombre.trim().toLowerCase() === nombre.toLowerCase(); });
    if (!p) { p = { id: 'pv' + Date.now() + Math.floor(Math.random() * 100), nombre: nombre, telefono: '', correo: '', notas: '' }; db.proveedores.push(p); }
    return p;
  }
  // Una fila por cada línea de material comprada, de la más antigua a la más nueva
  function lineasPlanas(db) {
    const r = [];
    (db.compras || []).forEach(function (c) {
      (c.lineas || []).forEach(function (l, i) {
        const cant = +l.cant || 0; if (!cant) return;
        r.push({ c: c, i: i, f: new Date(c.fecha), mid: l.mid, marca: l.marca || '', prov: c.proveedor || '', doc: c.doc, cant: cant, total: l.total,
          unit: l.total / cant, unitNeto: (c.doc === 'factura' ? l.total / IVA : l.total) / cant });
      });
    });
    return r.sort(function (a, b) { return a.f - b.f; });
  }
  // Historial de un material con la variación frente a la compra anterior de la misma marca
  function historial(db, mid) {
    const lista = lineasPlanas(db).filter(function (x) { return x.mid === mid; }), ult = {};
    lista.forEach(function (x) {
      const k = x.marca.toLowerCase();
      x.prev = ult[k] || null; x.varPct = x.prev ? (x.unit / x.prev.unit - 1) * 100 : null; ult[k] = x;
    });
    return lista;
  }
  function vigente(db, mid, marca) {
    const h = historial(db, mid); if (!h.length) return null;
    if (marca) { const k = marca.toLowerCase(), z = h.filter(function (x) { return x.marca.toLowerCase() === k; }); if (z.length) return z[z.length - 1]; }
    return h[h.length - 1];
  }
  function usos(db, mid) {
    const r = [];
    db.trabajos.forEach(function (t) { (t.materiales || []).forEach(function (l, i) { if (l.mid === mid) r.push({ t: t, l: l, i: i }); }); });
    return r;
  }
  function stock(db, mid) {
    const compr = lineasPlanas(db).filter(function (x) { return x.mid === mid; }).reduce(function (a, x) { return a + x.cant; }, 0);
    const usado = usos(db, mid).reduce(function (a, u) { return a + (+u.l.cant || 0); }, 0);
    return Math.round((compr - usado) * 100) / 100;
  }
  function stockBajo(db) {
    return (db.materiales || []).filter(function (m) { return m.min > 0 && lineasPlanas(db).some(function (x) { return x.mid === m.id; }) && stock(db, m.id) < m.min; });
  }
  // Materiales cuyo último precio subió 5% o más en los últimos 60 días
  function alzas(db) {
    const r = [], lim = Date.now() - 60 * 86400000;
    (db.materiales || []).forEach(function (m) {
      const h = historial(db, m.id), u = h[h.length - 1];
      if (u && u.varPct !== null && u.varPct >= 5 && u.f.getTime() >= lim) r.push({ m: m, x: u });
    });
    return r;
  }
  function costoMateriales(t) { return (t.materiales || []).reduce(function (a, l) { return a + Math.round((+l.cant || 0) * (+l.costoUnit || 0)); }, 0); }
  function resultado(db, t) {
    const precio = t.precioFinal || 0, mat = costoMateriales(t);
    const dir = (db.compras || []).filter(function (c) { return c.folio && c.folio === t.folio && !(c.lineas && c.lineas.length); }).reduce(function (a, c) { return a + netoCompra(c); }, 0);
    const gan = precio - mat - dir;
    return { precio: precio, mat: mat, dir: dir, gan: gan, margen: precio ? gan / precio * 100 : null };
  }
  // Gastos para Finanzas: neto (sin IVA) cuando hay factura
  function gastosLista(db) {
    return (db.compras || []).map(function (c) { return { f: new Date(c.fecha), neto: netoCompra(c), total: c.total, cat: c.cat || 'materiales', c: c }; });
  }
  function sumarG(g, a, b, conIva) { return g.reduce(function (s, x) { return x.f >= a && x.f < b ? s + (conIva ? x.total : x.neto) : s; }, 0); }

  /* ---------- pagos ---------- */
  function pagado(t) { return (t.pagos || []).reduce(function (a, p) { return a + p.monto; }, 0); }
  function pendiente(t) { return Math.max(0, (t.precioFinal || 0) - pagado(t)); }
  function tipoPendiente(t) { if (!t.precioFinal || pendiente(t) <= 0) return null; return t.abonoPagado ? 'saldo' : 'abono'; }
  function sugerido(t, tipo) {
    const abono = Math.round((t.precioFinal || 0) * t.abonoPct / 100);
    return tipo === 'abono' ? Math.min(abono, pendiente(t)) : pendiente(t);
  }
  function recalcularBanderas(t) {
    t.abonoPagado = (t.pagos || []).some(function (p) { return p.tipo === 'abono'; });
    t.saldoPagado = (t.precioFinal || 0) > 0 && pagado(t) >= t.precioFinal;
  }
  function tipoPagoTxt(t) { return TIPOS_PAGO[t] || 'Pago'; }

  /* ---------- pequeños bloques de HTML ---------- */
  function selectOpts(obj, sel) { return Object.keys(obj).map(function (k) { return '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(obj[k]) + '</option>'; }).join(''); }
  function etiquetaVar(v) {
    if (v === null || v === undefined || Math.abs(v) < 0.05) return '<span class="mute">Sin cambio</span>';
    return '<span class="var ' + (v > 0 ? 'sube' : 'baja') + '">' + (v > 0 ? '▲' : '▼') + ' ' + esc(pct(v).replace('+', '')) + '</span>';
  }
  function cabModal(titulo, sub) {
    return '<div class="modal-cab"><div><h2>' + esc(titulo) + '</h2>' + (sub ? '<p class="mute">' + esc(sub) + '</p>' : '') + '</div><button class="cerrar" data-cerrar aria-label="Cerrar">×</button></div>';
  }

  /* ==========================================================
     MATERIALES Y PROVEEDORES
     ========================================================== */
  let mcN = 0;
  function filaCompra(db) {
    const i = mcN++;
    return '<div class="mc-fila" data-fila="' + i + '"><div class="mc-celdas">' +
      '<label>Material<select class="mc-mat"><option value="">Elegir…</option>' + (db.materiales || []).map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(m.nombre) + '</option>'; }).join('') + '<option value="__nuevo">+ Material nuevo…</option></select></label>' +
      '<label>Marca<input type="text" class="mc-marca" list="dlMarca" placeholder="Ej: XPEL" autocomplete="off"></label>' +
      '<label><span>Cantidad <span class="mc-und mute"></span></span><input type="text" inputmode="decimal" class="mc-cant" placeholder="Ej: 15" autocomplete="off"></label>' +
      '<label>Total pagado (con IVA)<input type="text" inputmode="numeric" class="mc-total" data-dinero placeholder="Ej: 588.000" autocomplete="off"></label>' +
      '<button type="button" class="btn-x" data-mc-del aria-label="Quitar esta línea">×</button></div>' +
      '<div class="mc-nuevo" hidden><label>Nombre del material nuevo<input type="text" class="mc-nom" placeholder="Ej: Film de seguridad 4 mil" autocomplete="off"></label>' +
      '<label>Se mide en<select class="mc-und-sel">' + UNIDADES.map(function (u) { return '<option value="' + u[0] + '">' + esc(u[1]) + '</option>'; }).join('') + '</select></label></div>' +
      '<p class="mc-unit mute"></p></div>';
  }
  function formCompraMat(db) {
    mcN = 0;
    const marcas = Array.from(new Set(lineasPlanas(db).map(function (x) { return x.marca; }).filter(Boolean)));
    const provs = (db.proveedores || []).map(function (p) { return '<option value="' + esc(p.nombre) + '">'; }).join('');
    return '<div class="card" id="cardCompraMat" style="margin-bottom:16px"><h3>Registrar compra de materiales</h3>' +
      '<p class="mute" style="margin-bottom:10px">Anota lo que compraste con su proveedor y marca. Queda guardado en el historial de precios, en el stock y en Compras e IVA, así no lo escribes dos veces.</p>' +
      '<div class="mc-cab"><label>Fecha<input type="date" id="mcFecha" value="' + esc(P.hoyYMD()) + '"></label>' +
      '<label>Proveedor<input type="text" id="mcProv" list="dlProv" placeholder="Ej: Distribuidora de films" autocomplete="off"></label>' +
      '<label>Documento<select id="mcDoc"><option value="factura">Factura</option><option value="boleta">Boleta</option><option value="otro">Otro</option></select></label>' +
      '<label>N° (opcional)<input type="text" id="mcNum" autocomplete="off"></label></div>' +
      '<datalist id="dlProv">' + provs + '</datalist><datalist id="dlMarca">' + marcas.map(function (m) { return '<option value="' + esc(m) + '">'; }).join('') + '</datalist>' +
      '<div id="mcLineas">' + filaCompra(db) + '</div>' +
      '<p class="error" id="mcError" role="alert" hidden></p>' +
      '<div class="acciones" style="justify-content:space-between"><button type="button" class="btn-sec" id="mcAddLinea">+ Agregar otra línea</button><button type="button" class="btn" id="mcGuardar">Registrar compra</button></div></div>';
  }

  function vistaMateriales(db) {
    const tab = P.st.mtab || 'materiales';
    const lim30 = new Date(Date.now() - 30 * 86400000);
    const gastoMes = lineasPlanas(db).filter(function (x) { return x.f >= lim30; }).reduce(function (a, x) { return a + x.total; }, 0);
    const bajos = stockBajo(db), subas = alzas(db);
    let h = '<header><div><h1>Materiales y proveedores</h1><p>Lo que compras, a quién y a qué precio. Ves cómo cambian los precios y cuánto te queda.</p></div></header>';
    h += '<div class="kpis">' +
      '<div class="kpi"><span>Gastado en materiales, últimos 30 días</span><b>' + esc(clp(gastoMes)) + '</b><span>Con IVA incluido</span></div>' +
      '<div class="kpi"><span>Materiales registrados</span><b>' + (db.materiales || []).length + '</b><span>Con precio, marca y stock</span></div>' +
      '<div class="kpi"><span>Proveedores</span><b>' + (db.proveedores || []).length + '</b><span>Con su historial de compras</span></div>' +
      '<div class="kpi ' + (bajos.length || subas.length ? 'kpi-pagar' : 'kpi-ok') + '"><span>Para revisar</span><b>' + (bajos.length + subas.length) + '</b><span>' + (bajos.length ? bajos.length + ' con poco stock' : 'Stock al día') + (subas.length ? ' · ' + subas.length + (subas.length === 1 ? ' alza' : ' alzas') + ' de precio' : '') + '</span></div></div>';
    h += formCompraMat(db);
    h += '<div class="herr"><button class="chip' + (tab === 'materiales' ? ' act' : '') + '" data-mtab="materiales">Materiales</button><button class="chip' + (tab === 'proveedores' ? ' act' : '') + '" data-mtab="proveedores">Proveedores</button>' +
      '<span class="buscar" style="margin-left:auto"><button class="btn-sec" id="' + (tab === 'materiales' ? 'mmNuevo' : 'pvNuevo') + '">' + (tab === 'materiales' ? '+ Material nuevo' : '+ Proveedor nuevo') + '</button></span></div>';
    h += tab === 'materiales' ? tablaMateriales(db) : tablaProveedores(db);
    return h;
  }

  function tablaMateriales(db) {
    if (!(db.materiales || []).length) return '<div class="card vacio">Aún no hay materiales. Registra tu primera compra arriba y el material se crea solo.</div>';
    let h = '<div class="tabla-wrap"><table class="tabla-mat"><thead><tr><th>Material</th><th>Marcas</th><th>Último precio por unidad</th><th>Último cambio</th><th>Proveedor</th><th>Stock</th></tr></thead><tbody>';
    db.materiales.forEach(function (m) {
      const hist = historial(db, m.id), u = hist[hist.length - 1], st = stock(db, m.id), marcas = Array.from(new Set(hist.map(function (x) { return x.marca; }).filter(Boolean)));
      const bajo = m.min > 0 && hist.length && st < m.min;
      h += '<tr class="click" data-mat="' + esc(m.id) + '"><td><b>' + esc(m.nombre) + '</b><br><span class="tag tag-est">' + esc(CAT_MAT[m.cat] || 'Otro') + '</span></td>' +
        '<td>' + (marcas.length ? esc(marcas.join(', ')) : '<span class="mute">—</span>') + '</td>' +
        '<td>' + (u ? '<b>' + esc(clp(u.unit)) + '</b> <span class="mute">por ' + esc(undTxt(m)) + '</span>' : '<span class="mute">Sin compras</span>') + '</td>' +
        '<td>' + (u ? etiquetaVar(u.varPct) : '') + '</td>' +
        '<td>' + (u ? esc(u.prov || '—') : '') + '</td>' +
        '<td>' + (hist.length ? '<b>' + esc(U.cantTxt(st)) + '</b> ' + esc(undTxt(m)) + (bajo ? ' <span class="tag tag-mal">Poco stock</span>' : '') : '<span class="mute">—</span>') + '</td></tr>';
    });
    h += '</tbody></table></div>';
    const ult = (db.compras || []).filter(function (c) { return c.lineas && c.lineas.length; }).sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); }).slice(0, 6);
    if (ult.length) {
      h += '<div class="card" style="margin-top:16px"><h3>Últimas compras de materiales</h3><div class="tabla-wrap" style="border:0"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th>Qué se compró</th><th>Documento</th><th>Total</th></tr></thead><tbody>' +
        ult.map(function (c) { return '<tr><td>' + esc(corta(c.fecha)) + '</td><td>' + esc(c.proveedor || '—') + '</td><td>' + esc(c.concepto) + '</td><td>' + esc(P.DOCS[c.doc] || 'Otro') + (c.numero ? ' <span class="mute">N° ' + esc(c.numero) + '</span>' : '') + '</td><td><b>' + esc(clp(c.total)) + '</b></td></tr>'; }).join('') +
        '</tbody></table></div><p class="mute" style="font-size:.85rem;margin-top:6px">Todas las compras, con su IVA, están en <button class="link-btn" data-vista="compras">Compras e IVA</button>.</p></div>';
    }
    return h;
  }
  function tablaProveedores(db) {
    if (!(db.proveedores || []).length) return '<div class="card vacio">Aún no hay proveedores. Se crean solos al registrar una compra.</div>';
    const anio = new Date().getFullYear();
    let h = '<div class="tabla-wrap"><table><thead><tr><th>Proveedor</th><th>Contacto</th><th>Materiales que le compras</th><th>Comprado este año</th><th>Última compra</th></tr></thead><tbody>';
    db.proveedores.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre); }).forEach(function (p) {
      const cs = (db.compras || []).filter(function (c) { return (c.proveedor || '').trim().toLowerCase() === p.nombre.trim().toLowerCase(); });
      const mats = Array.from(new Set([].concat.apply([], cs.map(function (c) { return (c.lineas || []).map(function (l) { const m = material(db, l.mid); return m ? m.nombre : ''; }); })).filter(Boolean)));
      const total = cs.filter(function (c) { return new Date(c.fecha).getFullYear() === anio; }).reduce(function (a, c) { return a + c.total; }, 0);
      const ult = cs.reduce(function (a, c) { return Math.max(a, new Date(c.fecha).getTime()); }, 0);
      h += '<tr class="click" data-prov="' + esc(p.id) + '"><td><b>' + esc(p.nombre) + '</b></td><td>' + esc([p.telefono, p.correo].filter(Boolean).join(' · ') || '—') + '</td><td>' + (mats.length ? esc(mats.join(', ')) : '<span class="mute">Solo compras generales</span>') + '</td><td>' + esc(clp(total)) + '</td><td>' + (ult ? esc(corta(new Date(ult).toISOString())) : '—') + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  // gráfico de líneas: costo por unidad en el tiempo, una línea por marca
  function graficoCosto(db, hist) {
    if (!hist.length) return '<p class="mute">Todavía no hay compras de este material.</p>';
    const W = 640, H = 210, ml = 58, mr = 14, mt = 14, mb = 28, aw = W - ml - mr, ah = H - mt - mb;
    const marcas = Array.from(new Set(hist.map(function (x) { return x.marca || 'Sin marca'; })));
    const t0 = hist[0].f.getTime(), t1 = Math.max(hist[hist.length - 1].f.getTime(), t0 + 86400000);
    const vals = hist.map(function (x) { return x.unit; }), mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    const lo = Math.max(0, mn - (mx - mn) * 0.35 - mx * 0.02), hi = mx + (mx - mn) * 0.2 + mx * 0.02, rng = hi - lo || 1;
    const X = function (t) { return ml + (hist.length === 1 ? aw / 2 : (t - t0) / (t1 - t0) * aw); }, Y = function (v) { return mt + ah - (v - lo) / rng * ah; };
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Costo por unidad en el tiempo" style="width:100%;height:auto">';
    for (let i = 0; i <= 3; i++) {
      const v = lo + rng * i / 3, y = Y(v);
      svg += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y + '" y2="' + y + '" stroke="#D8DBEC"/><text x="' + (ml - 6) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="#5C6285">' + esc(clp(v)) + '</text>';
    }
    marcas.forEach(function (mk, k) {
      const pts = hist.filter(function (x) { return (x.marca || 'Sin marca') === mk; }), col = COLORES_LINEA[k % COLORES_LINEA.length];
      if (pts.length > 1) svg += '<polyline fill="none" stroke="' + col + '" stroke-width="2.5" stroke-linejoin="round" points="' + pts.map(function (x) { return X(x.f.getTime()).toFixed(1) + ',' + Y(x.unit).toFixed(1); }).join(' ') + '"/>';
      pts.forEach(function (x) {
        svg += '<g><title>' + esc(mk + ' · ' + corta(x.f.toISOString()) + ': ' + clp(x.unit) + ' por ' + undTxt(material(db, x.mid)) + (x.prov ? ' · ' + x.prov : '')) + '</title><circle cx="' + X(x.f.getTime()).toFixed(1) + '" cy="' + Y(x.unit).toFixed(1) + '" r="4.5" fill="#fff" stroke="' + col + '" stroke-width="2.5"/></g>';
      });
    });
    const fechas = [hist[0], hist[hist.length - 1]];
    fechas.forEach(function (x, i) { if (i && hist.length === 1) return; svg += '<text x="' + X(x.f.getTime()) + '" y="' + (H - 8) + '" text-anchor="' + (i ? 'end' : 'start') + '" font-size="11" fill="#5C6285">' + esc(x.f.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: '2-digit' })) + '</text>'; });
    svg += '</svg>';
    const leyenda = '<div class="leyenda">' + marcas.map(function (mk, k) { return '<span><i style="background:' + COLORES_LINEA[k % COLORES_LINEA.length] + '"></i>' + esc(mk) + '</span>'; }).join('') + '</div>';
    return leyenda + svg;
  }

  function modalMaterial(db, id) {
    const m = material(db, id); if (!m) return '';
    const hist = historial(db, id), inv = hist.slice().reverse(), us = usos(db, id), st = stock(db, id);
    let h = cabModal(m.nombre, (CAT_MAT[m.cat] || 'Otro') + ' · se mide en ' + undTxt(m));
    h += '<div class="kpis kpis-mini"><div class="kpi"><b>' + esc(U.cantTxt(st)) + ' ' + esc(undTxt(m)) + '</b><span>Stock estimado</span></div>' +
      '<div class="kpi"><b>' + (hist.length ? esc(clp(hist[hist.length - 1].unit)) : '—') + '</b><span>Último precio por ' + esc(undTxt(m)) + '</span></div>' +
      '<div class="kpi"><b>' + (hist.length ? etiquetaVar(hist[hist.length - 1].varPct) : '—') + '</b><span>Último cambio</span></div></div>';
    h += '<div class="sec"><h3>Cómo ha cambiado el precio</h3>' + graficoCosto(db, hist) + '</div>';
    // comparación por proveedor y marca
    const ult = {};
    hist.forEach(function (x) { ult[x.prov + '|' + x.marca] = x; });
    const comp = Object.keys(ult).map(function (k) { return ult[k]; }).sort(function (a, b) { return a.unit - b.unit; });
    if (comp.length > 1) {
      h += '<div class="sec"><h3>Comparar proveedores y marcas</h3><p class="mute" style="margin-bottom:6px">Último precio de cada combinación, del más barato al más caro.</p><table class="lineas">' +
        comp.map(function (x, i) { return '<tr><td>' + esc(x.prov || 'Sin proveedor') + '</td><td>' + esc(x.marca || 'Sin marca') + '</td><td><b>' + esc(clp(x.unit)) + '</b> por ' + esc(undTxt(m)) + '</td><td>' + (i === 0 ? '<span class="tag tag-ok">Más barato</span>' : '<span class="mute">+' + Math.round((x.unit / comp[0].unit - 1) * 100) + '%</span>') + '</td></tr>'; }).join('') + '</table></div>';
    }
    h += '<div class="sec"><h3>Compras</h3>' + (inv.length ? '<div class="tabla-wrap" style="border:0;max-height:240px;overflow:auto"><table class="lineas"><thead><tr><th>Fecha</th><th>Proveedor · marca</th><th>Cantidad</th><th>Total</th><th>Por unidad</th><th>Cambio</th></tr></thead><tbody>' +
      inv.map(function (x) { return '<tr><td>' + esc(corta(x.f.toISOString())) + '</td><td>' + esc(x.prov || '—') + ' · ' + esc(x.marca || 'sin marca') + '</td><td>' + esc(U.cantTxt(x.cant)) + ' ' + esc(undTxt(m)) + '</td><td>' + esc(clp(x.total)) + '</td><td>' + esc(clp(x.unit)) + '</td><td>' + etiquetaVar(x.varPct) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<p class="mute" style="font-size:.85rem;margin-top:6px">Los precios incluyen IVA. En los trabajos, el costo se calcula sin IVA cuando la compra fue con factura, porque ese IVA se recupera.</p>' : '<p class="mute">Todavía no hay compras. Registra una desde esta pantalla.</p>') + '</div>';
    h += '<div class="sec"><h3>Dónde se usó</h3>' + (us.length ? '<table class="lineas">' + us.slice().reverse().slice(0, 8).map(function (u) { const s = P.solicitud(db, u.t.folio); return '<tr><td>' + esc(u.t.folio) + '</td><td>' + esc(s ? P.nombreVeh(s) : '') + '</td><td>' + esc(U.cantTxt(u.l.cant)) + ' ' + esc(undTxt(m)) + '</td></tr>'; }).join('') + '</table>' : '<p class="mute">Todavía no se ha anotado en ningún trabajo.</p>') + '</div>';
    h += '<div class="sec"><h3>Datos del material</h3><div class="grid2"><label>Nombre<input type="text" id="mmNombre" value="' + esc(m.nombre) + '"></label><label>Tipo<select id="mmCat">' + selectOpts(CAT_MAT, m.cat) + '</select></label>' +
      '<label>Se mide en<select id="mmUnidad">' + UNIDADES.map(function (u) { return '<option value="' + u[0] + '"' + (m.unidad === u[0] ? ' selected' : '') + '>' + esc(u[1]) + '</option>'; }).join('') + '</select></label>' +
      '<label>Avisar cuando quede menos de<input type="text" inputmode="decimal" id="mmMin" value="' + esc(m.min ? U.cantTxt(m.min) : '') + '" placeholder="Ej: 8"></label></div><p class="error" id="mmError" role="alert" hidden></p></div>';
    h += '<div class="acciones">' + (!hist.length && !us.length ? '<button class="btn-sec" id="mmQuitar" data-id="' + esc(id) + '" style="margin-right:auto">Quitar material</button>' : '') + '<button class="btn-sec" data-cerrar>Cerrar</button><button class="btn" id="mmGuardar" data-id="' + esc(id) + '">Guardar</button></div>';
    return h;
  }
  function modalMaterialNuevo() {
    return cabModal('Material nuevo', 'Después le registras compras desde Materiales y proveedores.') +
      '<div class="grid2"><label>Nombre<input type="text" id="mmNombre" placeholder="Ej: Film de seguridad 4 mil"></label><label>Tipo<select id="mmCat">' + selectOpts(CAT_MAT, 'otro') + '</select></label>' +
      '<label>Se mide en<select id="mmUnidad">' + UNIDADES.map(function (u) { return '<option value="' + u[0] + '">' + esc(u[1]) + '</option>'; }).join('') + '</select></label>' +
      '<label>Avisar cuando quede menos de<input type="text" inputmode="decimal" id="mmMin" placeholder="Ej: 5"></label></div><p class="error" id="mmError" role="alert" hidden></p>' +
      '<div class="acciones"><button class="btn-sec" data-cerrar>Cancelar</button><button class="btn" id="mmGuardar" data-id="">Crear material</button></div>';
  }
  function modalProveedor(db, id) {
    const p = id ? proveedor(db, id) : null;
    const cs = p ? (db.compras || []).filter(function (c) { return (c.proveedor || '').trim().toLowerCase() === p.nombre.trim().toLowerCase(); }).sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); }) : [];
    let h = cabModal(p ? p.nombre : 'Proveedor nuevo', p ? cs.length + ' compra' + (cs.length === 1 ? '' : 's') + ' registrada' + (cs.length === 1 ? '' : 's') : '');
    h += '<div class="grid2"><label>Nombre<input type="text" id="pvNombre" value="' + esc(p ? p.nombre : '') + '" placeholder="Ej: Distribuidora de films"></label><label>Teléfono<input type="text" id="pvTel" value="' + esc(p ? p.telefono : '') + '" placeholder="+56 9 …"></label>' +
      '<label>Correo<input type="text" id="pvMail" inputmode="email" value="' + esc(p ? p.correo : '') + '"></label><label>Notas<input type="text" id="pvNotas" value="' + esc(p ? p.notas : '') + '" placeholder="Plazos, condiciones, contacto"></label></div><p class="error" id="pvError" role="alert" hidden></p>';
    if (cs.length) h += '<div class="sec"><h3>Compras</h3><div class="tabla-wrap" style="border:0;max-height:240px;overflow:auto"><table class="lineas"><tbody>' + cs.map(function (c) { return '<tr><td>' + esc(corta(c.fecha)) + '</td><td>' + esc(c.concepto || '') + '</td><td>' + esc(P.DOCS[c.doc] || 'Otro') + '</td><td><b>' + esc(clp(c.total)) + '</b></td></tr>'; }).join('') + '</tbody></table></div></div>';
    h += '<div class="acciones">' + (p && !cs.length ? '<button class="btn-sec" id="pvQuitar" data-id="' + esc(id) + '" style="margin-right:auto">Quitar proveedor</button>' : '') + '<button class="btn-sec" data-cerrar>Cerrar</button><button class="btn" id="pvGuardar" data-id="' + esc(id || '') + '">' + (p ? 'Guardar' : 'Crear proveedor') + '</button></div>';
    return h;
  }

  /* ---- registro de la compra de materiales ---- */
  function actualizarFila(fila) {
    const db = DB.get(), sel = fila.querySelector('.mc-mat').value, nuevo = sel === '__nuevo';
    fila.querySelector('.mc-nuevo').hidden = !nuevo;
    const m = material(db, sel), und = nuevo ? fila.querySelector('.mc-und-sel').value : (m ? m.unidad : '');
    fila.querySelector('.mc-und').textContent = und ? '(' + (U.unidades[und] || '') + ')' : '';
    const cant = numTxt(fila.querySelector('.mc-cant').value), total = U.dineroNum(fila.querySelector('.mc-total').value), marca = fila.querySelector('.mc-marca').value.trim();
    const p = fila.querySelector('.mc-unit');
    if (!cant || !total) { p.innerHTML = ''; return; }
    const unit = total / cant; let t = '= <b>' + esc(clp(unit)) + '</b> por ' + esc(U.unidades[und] || 'unidad');
    const v = m ? vigente(db, m.id, marca) : null;
    if (v) t += ' · antes ' + esc(clp(v.unit)) + ' ' + etiquetaVar((unit / v.unit - 1) * 100);
    p.innerHTML = t;
  }
  function guardarCompraMat() {
    const err = $('mcError');
    const falla = function (t) { err.textContent = t; err.hidden = false; };
    err.hidden = true;
    const f = $('mcFecha').value, prov = $('mcProv').value.trim();
    if (!f) return falla('Elige la fecha de la compra.');
    if (!prov) return falla('Escribe el proveedor. Si es nuevo, se crea solo.');
    const db = DB.get(), filas = Array.prototype.slice.call(document.querySelectorAll('#mcLineas .mc-fila')), lineas = [], nuevos = [];
    for (let i = 0; i < filas.length; i++) {
      const fi = filas[i], sel = fi.querySelector('.mc-mat').value, cant = numTxt(fi.querySelector('.mc-cant').value), total = U.dineroNum(fi.querySelector('.mc-total').value);
      const n = filas.length > 1 ? ' (línea ' + (i + 1) + ')' : '';
      if (!sel) return falla('Elige el material' + n + '.');
      if (sel === '__nuevo' && fi.querySelector('.mc-nom').value.trim().length < 2) return falla('Escribe el nombre del material nuevo' + n + '.');
      if (!(cant > 0)) return falla('Escribe cuánto compraste' + n + '. Ejemplo: 15 o 1,5.');
      if (!total) return falla('Escribe el total pagado' + n + ', con IVA incluido.');
      let mid = sel;
      if (sel === '__nuevo') {
        const nombre = fi.querySelector('.mc-nom').value.trim();
        let ex = (db.materiales || []).concat(nuevos).find(function (m) { return m.nombre.toLowerCase() === nombre.toLowerCase(); });
        if (!ex) { ex = { id: 'm' + Date.now() + i, nombre: nombre, cat: 'otro', unidad: fi.querySelector('.mc-und-sel').value, min: 0 }; nuevos.push(ex); }
        mid = ex.id;
      }
      lineas.push({ mid: mid, marca: fi.querySelector('.mc-marca').value.trim(), cant: cant, total: total });
    }
    nuevos.forEach(function (m) { db.materiales.push(m); });
    asegurarProveedor(db, prov);
    const compra = { id: 'k' + Date.now(), fecha: new Date(f + 'T12:00:00').toISOString(), proveedor: prov, doc: $('mcDoc').value, numero: $('mcNum').value.trim(), cat: 'materiales', lineas: lineas, total: lineas.reduce(function (a, l) { return a + l.total; }, 0), folio: '' };
    compra.concepto = U.conceptoCompra(db, compra);
    db.compras.push(compra);
    P.registrar(db, 'Compra de materiales: ' + compra.concepto + ' a ' + prov + ' por ' + clp(compra.total));
    DB.save(db);
    P.st.cper = f.slice(0, 7);
    P.toast('Compra registrada. Ya está en el historial de precios y en Compras e IVA.');
    P.pintar();
  }

  /* ==========================================================
     MATERIALES USADOS EN UN TRABAJO (dentro del modal del trabajo)
     ========================================================== */
  function seccionMateriales(db, t) {
    const r = resultado(db, t), lineas = t.materiales || [];
    const opts = (db.materiales || []).map(function (m) { const v = vigente(db, m.id); return '<option value="' + esc(m.id) + '">' + esc(m.nombre) + (v ? '' : ' (sin precio)') + '</option>'; }).join('');
    let h = '<div class="sec" id="matUso"><h3>Materiales usados</h3><p class="mute" style="margin-bottom:8px">Anota lo que se gastó en este trabajo. El costo sale del último precio registrado, sin IVA cuando la compra fue con factura. Esto descuenta el stock y calcula la ganancia.</p>';
    if (lineas.length) {
      h += '<table class="lineas mu-tabla"><thead><tr><th>Material</th><th>Marca</th><th>Usado</th><th>Costo por unidad</th><th>Costo</th><th></th></tr></thead><tbody>' + lineas.map(function (l, i) {
        const m = material(db, l.mid);
        return '<tr><td>' + esc(m ? m.nombre : 'Material quitado') + '</td><td>' + esc(l.marca || '—') + '</td><td>' + esc(U.cantTxt(l.cant)) + ' ' + esc(undTxt(m)) + '</td><td>' + (l.costoUnit ? esc(clp(l.costoUnit)) : '<span class="tag tag-aviso">Sin precio</span>') + '</td><td><b>' + esc(clp(Math.round(l.cant * l.costoUnit))) + '</b></td><td><button class="link-btn" data-mudel="' + esc(t.id) + '|' + i + '">Quitar</button></td></tr>';
      }).join('') + '</tbody></table>';
    } else h += '<p class="mute" style="margin-bottom:8px">Todavía no hay materiales anotados en este trabajo.</p>';
    h += '<div class="mu-form"><label>Material<select id="muMat"><option value="">Elegir…</option>' + opts + '</select></label><label>Marca<select id="muMarca"><option value="">Cualquiera</option></select></label>' +
      '<label><span>Cantidad usada <span id="muUnd" class="mute"></span></span><input type="text" inputmode="decimal" id="muCant" placeholder="Ej: 6,5" autocomplete="off"></label><button type="button" class="btn-sec" id="muAdd" data-id="' + esc(t.id) + '">Agregar</button></div>' +
      '<p class="mute" id="muHint" style="margin-top:6px;min-height:1.4em"></p><p class="error" id="muError" role="alert" hidden></p>';
    h += '<div class="resultado-trab"><div><span>Precio del trabajo</span><b>' + esc(clp(r.precio)) + '</b><i>+ IVA</i></div><div><span>Materiales usados</span><b>' + esc(clp(r.mat)) + '</b></div>' +
      (r.dir ? '<div><span>Otros gastos del trabajo</span><b>' + esc(clp(r.dir)) + '</b></div>' : '') +
      '<div class="' + (r.gan >= 0 ? 'ok' : 'mal') + '"><span>Ganancia estimada</span><b>' + esc(clp(r.gan)) + '</b><i>' + (r.margen === null ? '' : esc(String(Math.round(r.margen)).replace('.', ',')) + '% del precio') + '</i></div></div></div>';
    return h;
  }
  function refrescarSeccion(id) {
    const db = DB.get(), t = db.trabajos.find(function (x) { return x.id === id; }); if (!t || !$('matUso')) return;
    $('matUso').outerHTML = seccionMateriales(db, t);
  }
  function agregarUso(id) {
    const err = $('muError'), falla = function (x) { err.textContent = x; err.hidden = false; };
    err.hidden = true;
    const db = DB.get(), t = db.trabajos.find(function (x) { return x.id === id; }), mid = $('muMat').value, cant = numTxt($('muCant').value);
    if (!mid) return falla('Elige el material que se usó.');
    if (!(cant > 0)) return falla('Escribe cuánto se usó. Ejemplo: 6,5.');
    const marca = $('muMarca').value, v = vigente(db, mid, marca);
    t.materiales = t.materiales || [];
    t.materiales.push({ mid: mid, marca: marca || (v ? v.marca : ''), cant: cant, costoUnit: v ? Math.round(v.unitNeto) : 0 });
    P.registrar(db, t.folio + ': material usado ' + (material(db, mid).nombre) + ' ' + U.cantTxt(cant) + ' ' + undTxt(material(db, mid)));
    DB.save(db); refrescarSeccion(id);
    if (!v) P.toast('Anotado. Este material aún no tiene precio: registra una compra para calcular el costo.', true);
    else P.toast('Material anotado en ' + t.folio);
  }

  /* ==========================================================
     PAGOS
     ========================================================== */
  function pagosFlat(db) {
    const r = [];
    db.trabajos.forEach(function (t) { (t.pagos || []).forEach(function (p, i) { r.push({ t: t, p: p, i: i, f: new Date(p.fecha) }); }); });
    return r.sort(function (a, b) { return b.f - a.f; });
  }
  function rangoPer(per) {
    const a = new Date();
    if (per === 'mes') return [new Date(a.getFullYear(), a.getMonth(), 1), new Date(a.getFullYear(), a.getMonth() + 1, 1)];
    if (per === 'anio') return [new Date(a.getFullYear(), 0, 1), new Date(a.getFullYear() + 1, 0, 1)];
    return [new Date(2000, 0, 1), new Date(2100, 0, 1)];
  }
  function vistaPagos(db) {
    const per = P.st.pgper || 'anio', rg = rangoPer(per), todos = pagosFlat(db), enPer = todos.filter(function (x) { return x.f >= rg[0] && x.f < rg[1]; });
    const pend = db.trabajos.filter(function (t) { return t.etapa !== 'entregado' && tipoPendiente(t); });
    const sumPend = pend.reduce(function (a, t) { return a + pendiente(t); }, 0);
    const abonos = pend.filter(function (t) { return tipoPendiente(t) === 'abono'; }), saldos = pend.filter(function (t) { return tipoPendiente(t) === 'saldo'; });
    const cobMes = pagosFlat(db).filter(function (x) { const r = rangoPer('mes'); return x.f >= r[0] && x.f < r[1]; }).reduce(function (a, x) { return a + x.p.monto; }, 0);
    let h = '<header><div><h1>Pagos</h1><p>Cada abono y saldo, con el medio de pago y el comprobante. Valores netos: al cliente se le cobra + IVA 19%.</p></div><div class="acciones">' + P.btnExcel(db, 'xPagos') + '<button class="btn" id="pgNuevo">Registrar pago</button></div></header>';
    h += '<div class="kpis"><div class="kpi kpi-pagar"><span>Por cobrar</span><b>' + esc(clp(sumPend)) + '</b><span>' + pend.length + ' trabajo' + (pend.length === 1 ? '' : 's') + ' con pago pendiente</span></div>' +
      '<div class="kpi"><span>Cobrado este mes</span><b>' + esc(clp(cobMes)) + '</b><span>Neto, sin IVA</span></div>' +
      '<div class="kpi"><span>Abonos por recibir</span><b>' + abonos.length + '</b><span>' + esc(clp(abonos.reduce(function (a, t) { return a + pendiente(t); }, 0))) + '</span></div>' +
      '<div class="kpi"><span>Saldos por recibir</span><b>' + saldos.length + '</b><span>' + esc(clp(saldos.reduce(function (a, t) { return a + pendiente(t); }, 0))) + '</span></div></div>';
    // cobros pendientes
    h += '<div class="card" style="margin-bottom:16px"><h3>Cobros pendientes</h3>';
    if (!pend.length) h += '<p class="mute">No hay cobros pendientes. Todo lo trabajado está pagado.</p>';
    else {
      h += '<div class="tabla-wrap" style="border:0"><table><thead><tr><th>Trabajo</th><th>Etapa</th><th>Falta cobrar</th><th>Entrega estimada</th><th></th></tr></thead><tbody>' + pend.sort(function (a, b) { return (tipoPendiente(a) === 'saldo' ? 0 : 1) - (tipoPendiente(b) === 'saldo' ? 0 : 1); }).map(function (t) {
        const s = P.solicitud(db, t.folio), tp = tipoPendiente(t), urgente = tp === 'saldo' && (t.etapa === 'listo');
        return '<tr><td><b>' + esc(t.folio) + '</b> · ' + esc(s ? P.cliente(db, s.clienteId).nombre : '') + '<br><span class="mute">' + esc(s ? P.nombreVeh(s) : '') + '</span></td><td>' + esc(P.nombreEtapa(t.etapa)) + (urgente ? '<br><span class="tag tag-aviso">Listo: falta el saldo</span>' : '') + '</td>' +
          '<td><b>' + esc(clp(pendiente(t))) + '</b> <span class="mute">+ IVA</span><br><span class="tag ' + (tp === 'abono' ? 'tag-est' : 'tag-ext') + '">' + (tp === 'abono' ? 'Abono' : 'Saldo') + '</span></td><td>' + (t.fechaEstimada ? esc(dmy(t.fechaEstimada)) : '<span class="mute">Sin fecha</span>') + '</td>' +
          '<td style="white-space:nowrap"><button class="btn btn-chico" data-pgreg="' + esc(t.id) + '">Registrar pago</button> <button class="btn-sec btn-chico" data-cobro="' + esc(t.id) + '|' + tp + '">Recordar cobro</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    }
    h += '</div>';
    // por medio
    const porMedio = {}; enPer.forEach(function (x) { const k = x.p.medio || 'sin'; porMedio[k] = (porMedio[k] || 0) + x.p.monto; });
    const totalPer = enPer.reduce(function (a, x) { return a + x.p.monto; }, 0), mx = Math.max.apply(null, Object.keys(porMedio).map(function (k) { return porMedio[k]; }).concat([1]));
    const perChips = [['mes', 'Este mes'], ['anio', 'Este año'], ['todo', 'Todo']].map(function (x) { return '<button class="chip' + (per === x[0] ? ' act' : '') + '" data-pgper="' + x[0] + '">' + x[1] + '</button>'; }).join('');
    h += '<div class="herr"><h3 style="margin-right:auto">Pagos recibidos</h3>' + perChips + '</div>';
    h += '<div class="dos-col pagos-col"><div class="card"><h3>Cómo te pagan</h3>' + (Object.keys(porMedio).length ? Object.keys(porMedio).sort(function (a, b) { return porMedio[b] - porMedio[a]; }).map(function (k) {
      return '<div class="bf-fila"><div class="bf-txt"><span>' + esc(MEDIOS[k] || 'Sin registrar') + '</span><b>' + esc(clp(porMedio[k])) + '</b></div><div class="barra"><i style="width:' + Math.max(3, Math.round(100 * porMedio[k] / mx)) + '%"></i></div><span class="mute" style="font-size:.8rem">' + Math.round(100 * porMedio[k] / (totalPer || 1)) + '% del total</span></div>';
    }).join('') + '<p class="mute" style="font-size:.85rem;margin-top:8px">Total del período: <b>' + esc(clp(totalPer)) + '</b></p>' : '<p class="mute">No hay pagos en este período.</p>') + '</div>';
    h += '<div class="card"><h3>Detalle</h3>' + (enPer.length ? '<div class="tabla-wrap" style="border:0;max-height:420px;overflow:auto"><table><thead><tr><th>Fecha</th><th>Trabajo</th><th>Tipo</th><th>Medio</th><th>Neto</th><th></th></tr></thead><tbody>' + enPer.slice(0, 80).map(function (x) {
      const s = P.solicitud(db, x.t.folio);
      return '<tr><td>' + esc(corta(x.p.fecha)) + '</td><td><b>' + esc(x.t.folio) + '</b><br><span class="mute">' + esc(s ? P.cliente(db, s.clienteId).nombre : '') + '</span></td><td>' + esc(tipoPagoTxt(x.p.tipo)) + '</td><td>' + esc(MEDIOS[x.p.medio] || 'Sin registrar') + (x.p.ref ? '<br><span class="mute">N° ' + esc(x.p.ref) + '</span>' : '') + '</td><td><b>' + esc(clp(x.p.monto)) + '</b></td><td><button class="btn-sec btn-chico" data-pgedit="' + esc(x.t.id) + '|' + x.i + '">Editar</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="mute">No hay pagos en este período.</p>') + '</div></div>';
    return h;
  }

  function modalPago(db, tid, idx, volver) {
    const edit = idx !== null && idx !== undefined && idx !== '', t = tid ? db.trabajos.find(function (x) { return x.id === tid; }) : null;
    const p = edit && t ? t.pagos[idx] : null;
    const conPend = db.trabajos.filter(function (x) { return x.etapa !== 'entregado' && tipoPendiente(x); });
    const tipoIni = p ? p.tipo : (t ? tipoPendiente(t) || 'parcial' : 'abono');
    let h = cabModal(edit ? 'Editar pago' : 'Registrar pago', edit && t ? t.folio : 'Se suma a los ingresos de Finanzas.');
    if (!edit) {
      h += '<label>Trabajo<select id="pgTrab"><option value="">Elegir…</option>' + conPend.map(function (x) { const s = P.solicitud(db, x.folio); return '<option value="' + esc(x.id) + '"' + (t && t.id === x.id ? ' selected' : '') + '>' + esc(x.folio) + ' · ' + esc(s ? P.cliente(db, s.clienteId).nombre + ' · ' + P.nombreVeh(s) : '') + ' · falta ' + esc(clp(pendiente(x))) + '</option>'; }).join('') + '</select></label>';
    } else if (t) {
      const s = P.solicitud(db, t.folio); h += '<p>' + esc(s ? P.cliente(db, s.clienteId).nombre + ' · ' + P.nombreVeh(s) : '') + '</p>';
    }
    h += '<div class="grid2"><label>Qué se paga<select id="pgTipo">' + selectOpts(TIPOS_PAGO, tipoIni) + '</select></label>' +
      '<label>Monto neto (sin IVA)' + P.inputDinero('pgMonto', p ? p.monto : (t ? sugerido(t, tipoIni) : 0), 'placeholder="Ej: 400.000"') + '</label>' +
      '<label>Fecha del pago<input type="date" id="pgFecha" value="' + esc(p ? ymd(p.fecha) : P.hoyYMD()) + '"></label>' +
      '<label>Medio de pago<select id="pgMedio"><option value="">Elegir…</option>' + selectOpts(MEDIOS, p ? p.medio : '') + '</select></label>' +
      '<label>N° de comprobante o transferencia (opcional)<input type="text" id="pgRef" value="' + esc(p ? p.ref || '' : '') + '" autocomplete="off"></label>' +
      '<label>Nota (opcional)<input type="text" id="pgNota" value="' + esc(p ? p.nota || '' : '') + '" autocomplete="off"></label></div>';
    h += '<p class="mute" id="pgResumen"></p><p class="error" id="pgError" role="alert" hidden></p>';
    h += '<div class="acciones">' + (edit ? '<button class="btn-sec" id="pgQuitar" data-id="' + esc(tid) + '" data-idx="' + idx + '" data-volver="' + esc(volver || '') + '" style="margin-right:auto">Quitar pago</button>' : '') + '<button class="btn-sec" data-cerrar>Cancelar</button><button class="btn" id="pgGuardar" data-id="' + esc(tid || '') + '" data-idx="' + (edit ? idx : '') + '" data-volver="' + esc(volver || '') + '">' + (edit ? 'Guardar cambios' : 'Registrar pago') + '</button></div>';
    return h;
  }
  function resumenPago() {
    const el = $('pgResumen'); if (!el) return;
    const db = DB.get(), g = $('pgGuardar'), tid = ($('pgTrab') ? $('pgTrab').value : g.dataset.id), t = db.trabajos.find(function (x) { return x.id === tid; });
    if (!t) { el.textContent = ''; return; }
    const monto = U.dineroNum($('pgMonto').value), idx = g.dataset.idx, previo = idx !== '' && t.pagos[idx] ? t.pagos[idx].monto : 0;
    const resta = (t.precioFinal || 0) - (pagado(t) - previo) - monto;
    el.innerHTML = 'Precio del trabajo ' + esc(clp(t.precioFinal || 0)) + ' + IVA. ' + (resta > 0 ? 'Después de este pago quedan por cobrar <b>' + esc(clp(resta)) + '</b>.' : resta === 0 ? '<b>Con este pago el trabajo queda pagado completo.</b>' : 'Ojo: el monto supera lo que falta por cobrar en ' + esc(clp(-resta)) + '.');
  }
  function guardarPago(el) {
    const err = $('pgError'), falla = function (x) { err.textContent = x; err.hidden = false; };
    err.hidden = true;
    const db = DB.get(), idx = el.dataset.idx, edit = idx !== '', tid = $('pgTrab') ? $('pgTrab').value : el.dataset.id, t = db.trabajos.find(function (x) { return x.id === tid; });
    if (!t) return falla('Elige el trabajo al que corresponde el pago.');
    const monto = U.dineroNum($('pgMonto').value), tipo = $('pgTipo').value, fecha = $('pgFecha').value, medio = $('pgMedio').value;
    if (!monto) return falla('Escribe el monto del pago, sin IVA.');
    if (!fecha) return falla('Elige la fecha del pago.');
    if (!medio) return falla('Elige el medio de pago.');
    const previo = edit && t.pagos[idx] ? t.pagos[idx].monto : 0;
    if (monto > (t.precioFinal || 0) - (pagado(t) - previo)) return falla('El monto supera lo que falta por cobrar (' + clp((t.precioFinal || 0) - (pagado(t) - previo)) + '). Revísalo.');
    if (!edit && tipo === 'abono' && t.pagos.some(function (p) { return p.tipo === 'abono'; })) return falla('Este trabajo ya tiene el abono registrado. Elige "Saldo" o "Pago parcial".');
    if (!edit && tipo === 'saldo' && t.pagos.some(function (p) { return p.tipo === 'saldo'; })) return falla('Este trabajo ya tiene el saldo registrado. Elige "Pago parcial".');
    const reg = { fecha: new Date(fecha + 'T12:00:00').toISOString(), monto: monto, tipo: tipo, medio: medio, ref: $('pgRef').value.trim(), nota: $('pgNota').value.trim(), manual: true };
    t.pagos = t.pagos || [];
    if (edit) t.pagos[idx] = Object.assign({}, t.pagos[idx], reg); else t.pagos.push(reg);
    recalcularBanderas(t);
    P.registrar(db, t.folio + ': pago de ' + clp(monto) + ' (' + tipoPagoTxt(tipo).toLowerCase() + ', ' + (MEDIOS[medio] || '').toLowerCase() + ')' + (edit ? ' corregido' : ' registrado'));
    DB.save(db); P.toast('Pago registrado en ' + t.folio);
    if (el.dataset.volver) { P.abrirModal(P.modalTrab(db, t.id)); P.pintar(); return; }
    P.cerrarModal(); P.pintar();
  }
  // El abono y el saldo marcados como pagados quedan registrados como ingresos
  function syncPagos(t) {
    t.pagos = t.pagos || [];
    const precio = t.precioFinal || 0, abono = Math.round(precio * t.abonoPct / 100);
    function buscar(tipo) { return t.pagos.findIndex(function (p) { return p.tipo === tipo; }); }
    const sumaOtros = function (tipo) { return t.pagos.filter(function (p) { return p.tipo !== tipo; }).reduce(function (a, p) { return a + p.monto; }, 0); };
    // abono
    let i = buscar('abono');
    if (t.abonoPagado && i === -1) t.pagos.push({ fecha: new Date().toISOString(), monto: abono, tipo: 'abono', medio: '' });
    else if (t.abonoPagado && !t.pagos[i].manual) t.pagos[i].monto = abono;
    else if (!t.abonoPagado && i !== -1) t.pagos.splice(i, 1);
    // saldo
    i = buscar('saldo');
    const resta = Math.max(0, precio - sumaOtros('saldo'));
    if (t.saldoPagado && i === -1) { if (resta > 0) t.pagos.push({ fecha: new Date().toISOString(), monto: resta, tipo: 'saldo', medio: '' }); }
    else if (t.saldoPagado && !t.pagos[i].manual) t.pagos[i].monto = resta;
    else if (!t.saldoPagado && i !== -1) t.pagos.splice(i, 1);
  }
  function seccionPagos(db, t) {
    const lista = t.pagos || [], pend = pendiente(t);
    let h = '<div class="sec"><h3>Pagos registrados</h3>';
    h += lista.length ? '<table class="lineas"><thead><tr><th>Fecha</th><th>Qué</th><th>Medio</th><th>Monto</th><th></th></tr></thead><tbody>' + lista.map(function (p, i) {
      return '<tr><td>' + esc(corta(p.fecha)) + '</td><td>' + esc(tipoPagoTxt(p.tipo)) + '</td><td>' + esc(MEDIOS[p.medio] || 'Sin registrar') + (p.ref ? ' <span class="mute">N° ' + esc(p.ref) + '</span>' : '') + '</td><td>' + esc(clp(p.monto)) + ' + IVA</td><td><button class="link-btn" data-pgedit="' + esc(t.id) + '|' + i + '|trab">Editar</button></td></tr>';
    }).join('') + '</tbody></table>' : '<p class="mute">Todavía no hay pagos. Se registran al marcar abono o saldo como pagado, o con el botón de abajo para indicar el medio de pago.</p>';
    h += '<div class="acciones" style="justify-content:space-between;margin-top:8px"><span class="mute">' + (pend > 0 ? 'Falta cobrar ' + esc(clp(pend)) + ' + IVA' : 'Pagado completo') + '</span>' + (pend > 0 ? '<button class="btn-sec btn-chico" data-pgreg="' + esc(t.id) + '|trab">Registrar pago</button>' : '') + '</div></div>';
    return h;
  }

  /* ==========================================================
     CALENDARIO
     ========================================================== */
  function eventos(db) {
    const ev = [];
    db.trabajos.forEach(function (t) {
      const s = P.solicitud(db, t.folio), veh = s ? P.nombreVeh(s) : t.folio;
      if (t.etapa !== 'entregado' && t.fechaEstimada) ev.push({ f: t.fechaEstimada, tipo: 'entrega', titulo: 'Entrega · ' + t.folio + ' ' + veh, sub: s ? P.cliente(db, s.clienteId).nombre + ' · ' + P.nombreEtapa(t.etapa) : '', trab: t.id });
      else if (t.etapa === 'entregado' && t.fechaEntrega) ev.push({ f: ymd(t.fechaEntrega), tipo: 'entregado', titulo: 'Entregado · ' + t.folio + ' ' + veh, sub: s ? P.cliente(db, s.clienteId).nombre : '', trab: t.id });
    });
    P.Msg.mantenciones(db).forEach(function (m) {
      ev.push({ f: ymd(m.fecha), tipo: 'mant', pasado: m.vencida, titulo: 'Mantención ' + m.meses + ' meses · ' + P.nombreVeh(m.solicitud), sub: P.cliente(db, m.solicitud.clienteId).nombre, msg: true });
    });
    (db.agenda || []).forEach(function (a) { ev.push({ f: a.fecha, hora: a.hora, tipo: a.tipo || 'otro', titulo: a.titulo, sub: a.notas || '', id: a.id, folio: a.folio }); });
    return ev;
  }
  const NOM_TIPO = { entrega: 'Entrega prevista', entregado: 'Entregado', mant: 'Mantención de cliente', visita: 'Evaluación o visita', ingreso: 'Ingreso de vehículo', revision: 'Revisión postventa', otro: 'Otro' };
  function chipEv(e) { return '<span class="ev ev-' + e.tipo + (e.pasado ? ' pas' : '') + '" title="' + esc(e.titulo) + '">' + (e.hora ? '<i>' + esc(e.hora) + '</i> ' : '') + esc(e.titulo) + '</span>'; }
  function vistaCalendario(db) {
    const hoy = P.hoyYMD();
    if (!P.st.cmes) P.st.cmes = hoy.slice(0, 7);
    if (!P.st.cdia) P.st.cdia = hoy;
    const pp = P.st.cmes.split('-').map(Number), ini = new Date(pp[0], pp[1] - 1, 1), primero = (ini.getDay() + 6) % 7, dias = new Date(pp[0], pp[1], 0).getDate();
    const evs = eventos(db), porDia = {};
    evs.forEach(function (e) { (porDia[e.f] = porDia[e.f] || []).push(e); });
    Object.keys(porDia).forEach(function (k) { porDia[k].sort(function (a, b) { return (a.hora || '99').localeCompare(b.hora || '99'); }); });
    const lun = new Date(); lun.setHours(0, 0, 0, 0); lun.setDate(lun.getDate() - ((lun.getDay() + 6) % 7));
    const sem1 = new Date(lun); sem1.setDate(sem1.getDate() + 7);
    const enSemana = evs.filter(function (e) { return e.tipo === 'entrega' && new Date(e.f + 'T12:00:00') >= lun && new Date(e.f + 'T12:00:00') < sem1; }).length;
    const enMes = evs.filter(function (e) { return e.tipo === 'entrega' && e.f.slice(0, 7) === hoy.slice(0, 7); }).length;
    const lim30 = ymd(new Date(Date.now() + 30 * 86400000));
    const mant30 = evs.filter(function (e) { return e.tipo === 'mant' && e.f >= hoy && e.f <= lim30; }).length;
    const citas = evs.filter(function (e) { return e.id && e.f >= hoy; }).length;
    const enCurso = db.trabajos.filter(function (t) { return t.etapa !== 'entregado'; }).length;
    let h = '<header><div><h1>Calendario</h1><p>Entregas, citas y mantenciones en un solo lugar. Las entregas salen de la fecha estimada de cada trabajo.</p></div><div class="acciones"><button class="btn" id="evNuevo" data-fecha="' + esc(P.st.cdia) + '">Agendar una cita</button></div></header>';
    h += '<div class="kpis"><div class="kpi"><span>En el taller ahora</span><b>' + enCurso + '</b><span>trabajo' + (enCurso === 1 ? '' : 's') + ' en curso</span></div>' +
      '<div class="kpi"><span>Entregas esta semana</span><b>' + enSemana + '</b><span>' + enMes + ' en el mes</span></div>' +
      '<div class="kpi"><span>Mantenciones, próximos 30 días</span><b>' + mant30 + '</b><span>Avisos a clientes</span></div>' +
      '<div class="kpi"><span>Citas agendadas</span><b>' + citas + '</b><span>De hoy en adelante</span></div></div>';
    h += '<div class="cal-wrap"><div class="card cal-card"><div class="herr periodo" style="margin-bottom:10px"><button class="btn-sec" data-cal="-1" aria-label="Mes anterior">←</button><b class="mes-nombre">' + esc(P.MESES_L[pp[1] - 1] + ' ' + pp[0]) + '</b><button class="btn-sec" data-cal="1" aria-label="Mes siguiente">→</button><button class="chip" data-cal="0">Hoy</button></div>';
    h += '<div class="cal-leyenda">' + ['entrega', 'entregado', 'mant', 'visita', 'ingreso', 'revision'].map(function (k) { return '<span class="ev ev-' + k + '">' + NOM_TIPO[k] + '</span>'; }).join('') + '</div>';
    h += '<div class="cal-grid">' + ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map(function (d) { return '<div class="cal-dh">' + d + '</div>'; }).join('');
    for (let i = 0; i < primero; i++) h += '<div class="cal-d fuera"></div>';
    for (let d = 1; d <= dias; d++) {
      const f = pp[0] + '-' + String(pp[1]).padStart(2, '0') + '-' + String(d).padStart(2, '0'), l = porDia[f] || [];
      h += '<button type="button" class="cal-d' + (f === hoy ? ' hoy' : '') + (f === P.st.cdia ? ' sel' : '') + ((primero + d - 1) % 7 > 4 ? ' finde' : '') + '" data-dia="' + f + '"><span class="n">' + d + '</span>' + l.slice(0, 3).map(chipEv).join('') + (l.length > 3 ? '<span class="mas">+' + (l.length - 3) + ' más</span>' : '') + '</button>';
    }
    h += '</div></div>';
    // panel del día
    const sel = porDia[P.st.cdia] || [], dt = new Date(P.st.cdia + 'T12:00:00');
    h += '<div class="card cal-dia"><h3>' + esc(dt.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })) + '</h3>' +
      (sel.length ? sel.map(function (e) {
        return '<div class="dia-item"><div>' + chipEv(e) + '</div>' + (e.sub ? '<p class="mute">' + esc(e.sub) + '</p>' : '') + '<div class="dia-acc">' +
          (e.id ? '<button class="btn-sec btn-chico" data-evedit="' + esc(e.id) + '">Editar</button>' : '') + (e.trab ? '<button class="btn-sec btn-chico" data-trab="' + esc(e.trab) + '">Abrir trabajo</button>' : '') + (e.msg ? '<button class="btn-sec btn-chico" data-vista="mensajes">Ver mensajes</button>' : '') + (e.folio ? '<button class="btn-sec btn-chico" data-sol="' + esc(e.folio) + '">Ver ' + esc(e.folio) + '</button>' : '') + '</div></div>';
      }).join('') : '<p class="mute">No hay nada agendado este día.</p>') +
      '<div class="acciones" style="margin-top:12px;justify-content:flex-start"><button class="btn-sec" id="evNuevo2" data-fecha="' + esc(P.st.cdia) + '">+ Agendar en este día</button></div>';
    // próximos
    const prox = evs.filter(function (e) { return e.f >= hoy && e.tipo !== 'entregado'; }).sort(function (a, b) { return (a.f + (a.hora || '')).localeCompare(b.f + (b.hora || '')); }).slice(0, 6);
    h += '<div class="sec" style="margin-top:14px"><h3>Lo que viene</h3>' + (prox.length ? '<ul class="prox">' + prox.map(function (e) { return '<li><button class="link-btn" data-dia="' + e.f + '"><b>' + esc(new Date(e.f + 'T12:00:00').toLocaleDateString('es-CL', { day: '2-digit', month: 'short' }).replace('.', '')) + '</b></button> ' + chipEv(e) + '</li>'; }).join('') + '</ul>' : '<p class="mute">Nada por ahora.</p>') + '</div></div></div>';
    return h;
  }
  function modalEvento(db, id, fecha) {
    const a = id ? (db.agenda || []).find(function (x) { return x.id === id; }) : null;
    let h = cabModal(a ? 'Editar cita' : 'Agendar una cita', 'Queda en el calendario. No se avisa al cliente.');
    h += '<label>Qué es<input type="text" id="evTitulo" value="' + esc(a ? a.titulo : '') + '" placeholder="Ej: Evaluación presencial · Mazda 3" autocomplete="off"></label>' +
      '<div class="grid2"><label>Tipo<select id="evTipo">' + selectOpts(TIPOS_EV, a ? a.tipo : 'visita') + '</select></label><label>Fecha<input type="date" id="evFecha" value="' + esc(a ? a.fecha : (fecha || P.hoyYMD())) + '"></label>' +
      '<label>Hora (opcional)<input type="time" id="evHora" value="' + esc(a ? a.hora || '' : '') + '"></label>' +
      '<label>Cotización o trabajo (opcional)<select id="evFolio"><option value="">Ninguna</option>' + db.solicitudes.slice().sort(function (x, y) { return y.folio.localeCompare(x.folio); }).map(function (s) { return '<option value="' + esc(s.folio) + '"' + (a && a.folio === s.folio ? ' selected' : '') + '>' + esc(s.folio) + ' · ' + esc(P.cliente(db, s.clienteId).nombre) + '</option>'; }).join('') + '</select></label></div>' +
      '<label>Notas (opcional)<textarea id="evNotas">' + esc(a ? a.notas || '' : '') + '</textarea></label><p class="error" id="evError" role="alert" hidden></p>' +
      '<div class="acciones">' + (a ? '<button class="btn-sec" id="evQuitar" data-id="' + esc(id) + '" style="margin-right:auto">Quitar cita</button>' : '') + '<button class="btn-sec" data-cerrar>Cancelar</button><button class="btn" id="evGuardar" data-id="' + esc(id || '') + '">' + (a ? 'Guardar' : 'Agendar') + '</button></div>';
    return h;
  }

  /* ==========================================================
     AVISOS DEL PANEL Y CONTADORES DEL MENÚ
     ========================================================== */
  function atencion(db) {
    const L = [], hoy = P.hoyYMD(), man = ymd(new Date(Date.now() + 86400000));
    const bajos = stockBajo(db);
    if (bajos.length) L.push([bajos.length + (bajos.length === 1 ? ' material con poco stock' : ' materiales con poco stock'), 'materiales', null]);
    const sub = alzas(db);
    if (sub.length) L.push([sub.length + (sub.length === 1 ? ' material subió' : ' materiales subieron') + ' de precio', 'materiales', null]);
    const citas = (db.agenda || []).filter(function (a) { return a.fecha === hoy || a.fecha === man; });
    if (citas.length) L.push([citas.length + (citas.length === 1 ? ' cita agendada' : ' citas agendadas') + ' para hoy o mañana', 'calendario', null]);
    return L;
  }
  function contadores(db) {
    return { pagos: db.trabajos.filter(function (t) { return t.etapa !== 'entregado' && tipoPendiente(t); }).length, materiales: stockBajo(db).length };
  }

  /* ==========================================================
     EVENTOS
     ========================================================== */
  document.addEventListener('click', function (e) {
    if (!P) return;
    const t = e.target, q = function (s) { return t.closest(s); };
    let el;
    if ((el = q('[data-mtab]'))) { P.st.mtab = el.dataset.mtab; return P.pintar(); }
    if (q('#mcAddLinea')) { $('mcLineas').insertAdjacentHTML('beforeend', filaCompra(DB.get())); return; }
    if ((el = q('[data-mc-del]'))) { const f = el.closest('.mc-fila'); if (document.querySelectorAll('#mcLineas .mc-fila').length > 1) f.remove(); else P.toast('La compra necesita al menos una línea.', true); return; }
    if (q('#mcGuardar')) return guardarCompraMat();
    if ((el = q('[data-mat]'))) return P.abrirModal(modalMaterial(DB.get(), el.dataset.mat));
    if (q('#mmNuevo')) return P.abrirModal(modalMaterialNuevo());
    if (q('#mmGuardar')) {
      const el2 = q('#mmGuardar'), err = $('mmError'), nombre = $('mmNombre').value.trim(), db = DB.get();
      if (nombre.length < 2) { err.textContent = 'Escribe el nombre del material.'; err.hidden = false; return; }
      let m = el2.dataset.id ? material(db, el2.dataset.id) : null;
      if (!m) { m = { id: 'm' + Date.now() }; db.materiales.push(m); }
      m.nombre = nombre; m.cat = $('mmCat').value; m.unidad = $('mmUnidad').value; m.min = numTxt($('mmMin').value);
      P.registrar(db, 'Material guardado: ' + nombre); DB.save(db); P.cerrarModal(); P.toast('Material guardado'); return P.pintar();
    }
    if ((el = q('#mmQuitar'))) {
      if (confirm('¿Quitar este material? No tiene compras ni usos.')) { const db = DB.get(); db.materiales = db.materiales.filter(function (m) { return m.id !== el.dataset.id; }); DB.save(db); P.cerrarModal(); P.toast('Material quitado'); P.pintar(); }
      return;
    }
    if ((el = q('[data-prov]'))) return P.abrirModal(modalProveedor(DB.get(), el.dataset.prov));
    if (q('#pvNuevo')) return P.abrirModal(modalProveedor(DB.get(), null));
    if ((el = q('#pvGuardar'))) {
      const err = $('pvError'), nombre = $('pvNombre').value.trim(), db = DB.get();
      if (nombre.length < 2) { err.textContent = 'Escribe el nombre del proveedor.'; err.hidden = false; return; }
      let p = el.dataset.id ? proveedor(db, el.dataset.id) : null;
      if (!p) { if (db.proveedores.some(function (x) { return x.nombre.trim().toLowerCase() === nombre.toLowerCase(); })) { err.textContent = 'Ya existe un proveedor con ese nombre.'; err.hidden = false; return; } p = { id: 'pv' + Date.now() }; db.proveedores.push(p); }
      else if (p.nombre !== nombre) (db.compras || []).forEach(function (c) { if ((c.proveedor || '').trim().toLowerCase() === p.nombre.trim().toLowerCase()) c.proveedor = nombre; });
      p.nombre = nombre; p.telefono = $('pvTel').value.trim(); p.correo = $('pvMail').value.trim(); p.notas = $('pvNotas').value.trim();
      P.registrar(db, 'Proveedor guardado: ' + nombre); DB.save(db); P.cerrarModal(); P.toast('Proveedor guardado'); return P.pintar();
    }
    if ((el = q('#pvQuitar'))) {
      if (confirm('¿Quitar este proveedor? No tiene compras.')) { const db = DB.get(); db.proveedores = db.proveedores.filter(function (p) { return p.id !== el.dataset.id; }); DB.save(db); P.cerrarModal(); P.toast('Proveedor quitado'); P.pintar(); }
      return;
    }
    // materiales usados en un trabajo
    if (q('#muAdd')) return agregarUso(q('#muAdd').dataset.id);
    if ((el = q('[data-mudel]'))) {
      const p = el.dataset.mudel.split('|'), db = DB.get(), tr = db.trabajos.find(function (x) { return x.id === p[0]; });
      tr.materiales.splice(parseInt(p[1], 10), 1); DB.save(db); refrescarSeccion(p[0]); P.toast('Material quitado del trabajo'); return;
    }
    // pagos
    if ((el = q('[data-pgper]'))) { P.st.pgper = el.dataset.pgper; return P.pintar(); }
    if (q('#pgNuevo')) { P.abrirModal(modalPago(DB.get(), '', null, '')); resumenPago(); return; }
    if ((el = q('[data-pgreg]'))) { const p = el.dataset.pgreg.split('|'); P.abrirModal(modalPago(DB.get(), p[0], null, p[1] || '')); resumenPago(); return; }
    if ((el = q('[data-pgedit]'))) { const p = el.dataset.pgedit.split('|'); P.abrirModal(modalPago(DB.get(), p[0], parseInt(p[1], 10), p[2] || '')); resumenPago(); return; }
    if ((el = q('#pgGuardar'))) return guardarPago(el);
    if ((el = q('#pgQuitar'))) {
      if (confirm('¿Quitar este pago? Se descuenta de los ingresos.')) {
        const db = DB.get(), tr = db.trabajos.find(function (x) { return x.id === el.dataset.id; }), p = tr.pagos[parseInt(el.dataset.idx, 10)];
        tr.pagos.splice(parseInt(el.dataset.idx, 10), 1); recalcularBanderas(tr);
        P.registrar(db, tr.folio + ': pago de ' + clp(p.monto) + ' quitado'); DB.save(db); P.toast('Pago quitado');
        if (el.dataset.volver) { P.abrirModal(P.modalTrab(db, tr.id)); P.pintar(); return; }
        P.cerrarModal(); P.pintar();
      }
      return;
    }
    if (q('#xPagos')) {
      const db = DB.get(), rows = [['Fecha', 'Folio', 'Cliente', 'Qué', 'Medio de pago', 'Comprobante', 'Monto neto', 'IVA 19%', 'Total con IVA']];
      pagosFlat(db).reverse().forEach(function (x) { const s = P.solicitud(db, x.t.folio); rows.push([x.f.toLocaleDateString('es-CL'), x.t.folio, s ? P.cliente(db, s.clienteId).nombre : '', tipoPagoTxt(x.p.tipo), MEDIOS[x.p.medio] || '', x.p.ref || '', Math.round(x.p.monto), Math.round(x.p.monto * 0.19), Math.round(x.p.monto * IVA)]); });
      P.descargarCSV('pagos-detalle-genius.csv', rows); return;
    }
    // calendario
    if ((el = q('[data-cal]'))) {
      const d = parseInt(el.dataset.cal, 10), hoy = P.hoyYMD();
      if (d === 0) { P.st.cmes = hoy.slice(0, 7); P.st.cdia = hoy; }
      else { const pp = (P.st.cmes || hoy.slice(0, 7)).split('-').map(Number), x = new Date(pp[0], pp[1] - 1 + d, 1); P.st.cmes = x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); P.st.cdia = P.st.cmes + '-01'; }
      return P.pintar();
    }
    if ((el = q('[data-dia]'))) { P.st.cdia = el.dataset.dia; P.st.cmes = el.dataset.dia.slice(0, 7); return P.pintar(); }
    if ((el = q('#evNuevo, #evNuevo2'))) return P.abrirModal(modalEvento(DB.get(), null, el.dataset.fecha));
    if ((el = q('[data-evedit]'))) return P.abrirModal(modalEvento(DB.get(), el.dataset.evedit));
    if ((el = q('#evGuardar'))) {
      const err = $('evError'), db = DB.get(), titulo = $('evTitulo').value.trim(), fecha = $('evFecha').value;
      if (titulo.length < 3) { err.textContent = 'Escribe qué es la cita.'; err.hidden = false; return; }
      if (!fecha) { err.textContent = 'Elige la fecha.'; err.hidden = false; return; }
      let a = el.dataset.id ? db.agenda.find(function (x) { return x.id === el.dataset.id; }) : null;
      if (!a) { a = { id: 'ev' + Date.now() }; db.agenda.push(a); }
      a.titulo = titulo; a.tipo = $('evTipo').value; a.fecha = fecha; a.hora = $('evHora').value; a.folio = $('evFolio').value; a.notas = $('evNotas').value.trim();
      P.registrar(db, 'Cita agendada: ' + titulo + ' (' + dmy(fecha) + ')'); DB.save(db);
      P.st.cmes = fecha.slice(0, 7); P.st.cdia = fecha; P.cerrarModal(); P.toast('Cita guardada'); return P.pintar();
    }
    if ((el = q('#evQuitar'))) {
      if (confirm('¿Quitar esta cita del calendario?')) { const db = DB.get(); db.agenda = db.agenda.filter(function (x) { return x.id !== el.dataset.id; }); DB.save(db); P.cerrarModal(); P.toast('Cita quitada'); P.pintar(); }
      return;
    }
  });
  document.addEventListener('change', function (e) {
    if (!P) return;
    const t = e.target;
    if (t.classList && (t.classList.contains('mc-mat') || t.classList.contains('mc-und-sel'))) { actualizarFila(t.closest('.mc-fila')); return; }
    if (t.id === 'muMat') {
      const db = DB.get(), m = material(db, t.value), sel = $('muMarca');
      const marcas = Array.from(new Set(historial(db, t.value).map(function (x) { return x.marca; }).filter(Boolean)));
      sel.innerHTML = '<option value="">' + (marcas.length > 1 ? 'La más reciente' : 'Cualquiera') + '</option>' + marcas.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('');
      $('muUnd').textContent = m ? '(' + undTxt(m) + ')' : '';
      muHint(); return;
    }
    if (t.id === 'muMarca') { muHint(); return; }
    if (t.id === 'pgTipo' || t.id === 'pgTrab') {
      const db = DB.get(), g = $('pgGuardar'), tid = $('pgTrab') ? $('pgTrab').value : g.dataset.id, tr = db.trabajos.find(function (x) { return x.id === tid; });
      if (tr && g.dataset.idx === '') {
        const m = $('pgMonto');
        if (t.id === 'pgTrab') { $('pgTipo').value = tipoPendiente(tr) || 'parcial'; delete m.dataset.tocado; }
        // si la persona ya escribió un monto, no se lo cambiamos al elegir el tipo
        if (!m.dataset.tocado) m.value = U.dineroTxt(sugerido(tr, $('pgTipo').value));
      }
      resumenPago();
    }
  });
  function muHint() {
    const db = DB.get(), mid = $('muMat').value, el = $('muHint'); if (!el) return;
    if (!mid) { el.textContent = ''; return; }
    const v = vigente(db, mid, $('muMarca').value), m = material(db, mid);
    el.innerHTML = v ? 'Costo actual: <b>' + esc(clp(Math.round(v.unitNeto))) + '</b> por ' + esc(undTxt(m)) + ' sin IVA' + (v.doc === 'factura' ? '' : ' (compra sin factura)') + ' · ' + esc(v.marca || 'sin marca') + ' · ' + esc(v.prov || '') : '<span class="tag tag-aviso">Sin precio</span> Este material aún no tiene compras registradas.';
  }
  document.addEventListener('input', function (e) {
    if (!P) return;
    const t = e.target;
    if (t.classList && (t.classList.contains('mc-cant') || t.classList.contains('mc-total') || t.classList.contains('mc-marca'))) actualizarFila(t.closest('.mc-fila'));
    if (t.id === 'pgMonto') { t.dataset.tocado = '1'; resumenPago(); }
  });

  global.GeniusFase3 = {
    init: function (api) { P = api; },
    vistas: { pagos: vistaPagos, materiales: vistaMateriales, calendario: vistaCalendario },
    MEDIOS: MEDIOS, CAT_GASTO: CAT_GASTO,
    // datos puros que usa admin.js
    netoCompra: netoCompra, gastosLista: gastosLista, sumarG: sumarG, asegurarProveedor: asegurarProveedor,
    resultado: resultado, seccionMateriales: seccionMateriales, seccionPagos: seccionPagos, syncPagos: syncPagos,
    tipoPagoTxt: tipoPagoTxt, atencion: atencion, contadores: contadores, tipoPendiente: tipoPendiente, pendiente: pendiente
  };
})(window);
