/* ==========================================================
   GENIUS · panel de socios (prototipo)
   Lee y escribe en la misma "base de datos" local que el
   cotizador (GeniusDB / localStorage).
   ========================================================== */
(function () {
  'use strict';

  const D = window.GENIUS_DATOS, U = window.GeniusUtil, DB = window.GeniusDB, C = window.GeniusComun;
  const esc = U.esc, clp = U.clp;
  const F3 = window.GeniusFase3;
  const CLAVE = 'genius';

  const ESTADOS = [
    ['nueva', 'Nueva'], ['en_revision', 'En revisión'], ['enviada', 'Cotización enviada'],
    ['aceptada', 'Aceptada'], ['rechazada', 'Rechazada']
  ];
  const ETAPAS = [
    ['abono', 'Abono pendiente'], ['materiales', 'Materiales'], ['ejecucion', 'En ejecución'],
    ['calidad', 'Revisión de calidad'], ['listo', 'Listo para entrega'], ['entregado', 'Entregado']
  ];
  const AVISO_ETAPA = {
    abono: 'Tu trabajo volvió a la etapa de reserva.',
    materiales: 'Recibimos tu abono. Ahora estamos preparando los materiales.',
    ejecucion: 'Empezamos a trabajar en tu vehículo.',
    calidad: 'Terminamos el trabajo y estamos haciendo la revisión de calidad.',
    listo: 'Tu vehículo está listo. Coordina con nosotros el retiro.',
    entregado: 'Entregamos tu vehículo. Gracias por confiar en Genius.'
  };
  const CHECK = ['Pulido o aplicación revisada con luz', 'Sin burbujas ni residuos', 'Interior y vidrios limpios', 'Fotos de entrega tomadas'];
  const ORIGENES = ['Voz a voz', 'Instagram', 'Google', 'Sitio web', 'Otro'];

  const st = { vista: 'panel', filtro: 'todas', busqueda: '', modal: null, hq: '', hanio: 'todos', fper: 'mes', iva: false, orden: 'rec', cper: '' };
  const $ = function (id) { return document.getElementById(id); };

  function nombreEstado(e) { return (ESTADOS.find(function (x) { return x[0] === e; }) || [0, e])[1]; }
  function nombreEtapa(e) { return (ETAPAS.find(function (x) { return x[0] === e; }) || [0, e])[1]; }
  function fecha(iso) {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function cliente(db, id) { return db.clientes.find(function (c) { return c.id === id; }) || { nombre: 'Cliente eliminado', telefono: '', email: '' }; }
  function solicitud(db, folio) { return db.solicitudes.find(function (s) { return s.folio === folio; }); }
  function rangoTxt(s) {
    if (s.precioFinal) return clp(s.precioFinal);
    if (!s.totalMax) return 'A evaluar';
    return clp(s.totalMin) + ' a ' + clp(s.totalMax);
  }
  function badge(e) { return '<span class="badge b-' + esc(e) + '">' + esc(nombreEstado(e)) + '</span>'; }

  function toast(msg, mal) {
    const t = document.createElement('div');
    t.className = 'toast' + (mal ? ' mal' : '');
    t.textContent = msg;
    $('toasts').appendChild(t);
    setTimeout(function () { t.classList.add('sale'); setTimeout(function () { t.remove(); }, 300); }, 3200);
  }

  /* ---------- mensajes y utilidades nuevas ---------- */
  const Msg = C.Msg;
  function nombreVeh(sol) { return sol ? (sol.vehiculo.marca + ' ' + sol.vehiculo.modelo).trim() : 'vehículo'; }
  function notificar(db, trabajo, tipo, asunto, texto) {
    const sol = solicitud(db, trabajo.folio); if (!sol) return null;
    return Msg.crear(db, { clienteId: sol.clienteId, tipo: tipo, asunto: asunto, texto: texto + Msg.firma, ref: { folio: trabajo.folio } });
  }
  function pendienteDeCobro(t) {
    if (!t.precioFinal) return null;
    if (t.etapa === 'abono' && !t.abonoPagado) return 'abono';
    if ((t.etapa === 'listo' || t.etapa === 'entregado') && !t.saldoPagado) return 'saldo';
    return null;
  }
  function montoCobro(t, tipo) {
    const abono = Math.round((t.precioFinal || 0) * t.abonoPct / 100);
    return tipo === 'abono' ? abono : (t.precioFinal || 0) - abono;
  }
  function descargarCSV(nombre, filas) {
    const csv = '\ufeff' + filas.map(function (f) {
      return f.map(function (c) { c = String(c == null ? '' : c); return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';');
    }).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = nombre; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function btnExcel(db, id) { return db.ajustes && db.ajustes.excel ? '<button class="btn-sec" id="' + id + '">Descargar para Excel</button>' : ''; }
  const TIPO_MSG = { cotizacion: 'Cotización', etapa: 'Etapa', avance: 'Avance', mantencion: 'Mantención', cobro: 'Cobro', documento: 'Documento', fecha: 'Fecha de entrega', general: 'Mensaje' };

  /* ---------- registro de cambios, dinero y fotos ---------- */
  function registrar(db, texto) {
    db.auditoria = db.auditoria || [];
    db.auditoria.push({ fecha: new Date().toISOString(), texto: texto });
    if (db.auditoria.length > 200) db.auditoria.splice(0, db.auditoria.length - 200);
  }
  function inputDinero(id, valor, extra) {
    return '<input type="text" inputmode="numeric" autocomplete="off" data-dinero' + (id ? ' id="' + id + '"' : '') + ' value="' + esc(U.dineroTxt(valor)) + '" ' + (extra || '') + '>';
  }
  // los campos de dinero se escriben con puntos de miles mientras se tipea
  document.addEventListener('input', function (e) {
    const t = e.target;
    if (!t.hasAttribute || !t.hasAttribute('data-dinero')) return;
    const pos = t.selectionStart, digitos = t.value.slice(0, pos).replace(/\D/g, '').length;
    t.value = U.dineroTxt(U.dineroNum(t.value));
    let c = 0, i = 0;
    for (; i < t.value.length && c < digitos; i++) if (/\d/.test(t.value.charAt(i))) c++;
    try { t.setSelectionRange(i, i); } catch (x) { /* ignorar */ }
  });
  const RESP_RAPIDAS = [
    ['Cotización lista', 'Hola {cliente}, tu cotización {folio} ya está lista. Entra a Mi cuenta para revisarla, o respóndenos por acá si tienes dudas.'],
    ['Faltan fotos', 'Hola {cliente}, para cotizar tu {vehiculo} nos faltan fotos del daño o de la zona a tratar. ¿Nos las puedes enviar por acá?'],
    ['Agendar visita', 'Hola {cliente}, para revisar tu {vehiculo} en persona, ¿qué día y horario te acomoda?'],
    ['Pedir abono', 'Hola {cliente}, para reservar tu fecha de ingreso necesitamos el abono de ' + '{abono}' + '. Cuando lo hagas, envíanos el comprobante por acá.']
  ];
  function ahoraSolo() { return new Date().toISOString(); }

  const VISTAS = ['panel', 'cotizaciones', 'clientes', 'trabajos', 'calendario', 'mensajes', 'historial', 'pagos', 'finanzas', 'compras', 'materiales', 'documentos', 'catalogo'];
  function trabajo(db, id) { return db.trabajos.find(function (x) { return x.id === id; }); }
  function hoyYMD() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function msEstimada(t) { return t.fechaEstimada ? new Date(t.fechaEstimada + 'T12:00:00').getTime() : null; }

  // Avisos de urgencia de un trabajo en curso
  function alertasTrabajo(t) {
    const out = [];
    if (t.etapa === 'entregado') return out;
    const ini = new Date(); ini.setHours(0, 0, 0, 0);
    const fe = msEstimada(t);
    if (fe !== null && fe < ini.getTime()) out.push(['mal', 'Entrega atrasada']);
    if (t.etapa === 'materiales' || t.etapa === 'ejecucion' || t.etapa === 'calidad') {
      const fechas = (t.actualizaciones || []).map(function (u) { return new Date(u.fecha).getTime(); }).concat([new Date(t.fechaInicio || 0).getTime()]);
      const dias = Math.floor((Date.now() - Math.max.apply(null, fechas)) / 86400000);
      if (dias >= 7) out.push(['aviso', 'Sin avance hace ' + dias + ' días']);
    }
    return out;
  }
  function tagsTrabajo(t) {
    const ext = t.lugar === 'externo';
    return '<span class="tag ' + (ext ? 'tag-ext' : 'tag-est') + '">' + (ext ? 'Externo' : 'Estudio') + '</span>' +
      alertasTrabajo(t).map(function (a) { return '<span class="tag tag-' + a[0] + '">' + esc(a[1]) + '</span>'; }).join('');
  }
  function fotosQuitables(fotos, attr) {
    if (!fotos || !fotos.length) return '';
    return '<div class="fotos-q">' + fotos.map(function (u, i) {
      return '<figure class="foto-q"><img src="' + u + '" alt="Foto" data-zoom><button type="button" class="x-q" ' + attr + '="' + i + '" aria-label="Quitar foto">×</button></figure>';
    }).join('') + '</div>';
  }
  // pref 'll' = cómo llegó (cotización), 'sl' = cómo quedó (trabajo)
  function bloqueFotos(pref, obj, owner) {
    return '<div id="' + pref + 'Grid">' + fotosQuitables(obj.fotos, 'data-' + pref + 'quitar') + '</div>' +
      '<label>Agregar fotos<input type="file" id="' + pref + 'Fotos" accept="image/*" multiple data-owner="' + esc(owner) + '"></label>' +
      '<label>Observaciones<textarea id="' + pref + 'Notas" rows="2" placeholder="' + (pref === 'll' ? 'Ej: rayón en parachoques delantero, golpe pequeño en puerta trasera' : 'Ej: se entrega sin observaciones, cliente conforme') + '">' + esc(obj.notas || '') + '</textarea></label>' +
      (obj.fecha ? '<p class="mute" style="font-size:.85rem">Última actualización: ' + fecha(obj.fecha) + '</p>' : '');
  }

  /* ---------- recorrido guiado ---------- */
  const TOUR = [
    ['Bienvenido al panel de socios', 'Aquí llegan las cotizaciones, se sigue cada trabajo y se lleva el control de cobros, compras e IVA. Este recorrido dura un minuto y puedes volver a verlo cuando quieras.'],
    ['Cotizaciones', 'Cada solicitud llega como "Nueva". Ábrela, escribe el valor definitivo de cada línea y pásala a "Cotización enviada". El aviso para el cliente queda listo en Mensajes.'],
    ['Cliente en el taller', 'Para cotizar a alguien que está en el taller usa "Nueva cotización" (o la tecla N). Busca al cliente en la base o créalo, y arma la cotización con el mismo cotizador de la web.'],
    ['Trabajos', 'Arrastra las tarjetas entre etapas. Antes de pasar a ejecución se pide registrar cómo llegó el vehículo, y antes de dejarlo listo, cómo quedó. Las etiquetas de colores avisan lo atrasado o sin avance.'],
    ['Compras e IVA', 'Anota cada compra con su documento. Las facturas dan crédito de IVA. El sistema calcula el IVA de venta, el IVA de compra y el IVA a pagar de cada mes. Es una guía: el cierre oficial lo hace tu contador.'],
    ['Materiales y proveedores', 'Registra lo que compras con su proveedor y marca. El sistema guarda el historial de precios, avisa cuando un material sube y lleva el stock. Esa misma compra queda en Compras e IVA y en los gastos de Finanzas, sin escribirla dos veces.'],
    ['Gastos y ganancia por trabajo', 'En cada trabajo anotas los materiales que se usaron. Con eso Genius calcula cuánto costó y cuánto ganaron. En Finanzas ves ingresos, gastos y utilidad del período, y la ganancia de cada trabajo entregado.'],
    ['Pagos y calendario', 'En Pagos registras cada abono y saldo con su medio de pago y ves lo que falta por cobrar. En Calendario aparecen las entregas, las mantenciones de clientes y las citas que agendes.'],
    ['Atajos del teclado', [['N', 'Nueva cotización'], ['Ctrl + K', 'Buscar cliente, folio o patente'], ['1 a 9 y 0', 'Cambiar de sección'], ['?', 'Ver esta ayuda']]]
  ];
  function tourVisto() { try { return localStorage.getItem('genius_tour') === '1'; } catch (e) { return true; } }
  function abrirTour(i) {
    try { localStorage.setItem('genius_tour', '1'); } catch (e) { /* ignorar */ }
    const k = Math.max(0, Math.min(TOUR.length - 1, i)), p = TOUR[k], ultimo = k === TOUR.length - 1;
    let h = '<div class="modal-cab"><div><h2>' + esc(p[0]) + '</h2><p class="mute">Recorrido, paso ' + (k + 1) + ' de ' + TOUR.length + '</p></div><button class="cerrar" data-cerrar aria-label="Cerrar">×</button></div>' +
      '<div class="tour-barra"><i style="width:' + (100 * (k + 1) / TOUR.length) + '%"></i></div>';
    h += Array.isArray(p[1]) ? '<dl class="atajos">' + p[1].map(function (a) { return '<div><dt><kbd>' + esc(a[0]) + '</kbd></dt><dd>' + esc(a[1]) + '</dd></div>'; }).join('') + '</dl>' : '<p class="tour-txt">' + esc(p[1]) + '</p>';
    h += '<div class="acciones"><button class="btn-sec" data-tour="' + (k - 1) + '"' + (k === 0 ? ' disabled' : '') + '>Anterior</button>' +
      (ultimo ? '<button class="btn" data-cerrar>Entendido</button>' : '<button class="btn" data-tour="' + (k + 1) + '">Siguiente</button>') + '</div>';
    abrirModal(h);
  }

  /* ---------- acceso de prueba ---------- */
  function logueado() { try { return sessionStorage.getItem('genius_admin') === '1'; } catch (e) { return false; } }
  function iniciar() {
    if (logueado()) { $('login').hidden = true; $('app').hidden = false; const db = DB.get(); if (Msg.generarMantenciones(db)) DB.save(db); pintar(); if (!tourVisto()) abrirTour(0); }
    else { $('login').hidden = false; $('app').hidden = true; }
  }

  /* ---------- lateral ---------- */
  const NAV = [
    ['Taller', [['panel', 'Panel'], ['cotizaciones', 'Cotizaciones'], ['clientes', 'Clientes'], ['trabajos', 'Trabajos'], ['calendario', 'Calendario'], ['mensajes', 'Mensajes'], ['historial', 'Historial']]],
    ['Dinero', [['pagos', 'Pagos'], ['finanzas', 'Finanzas'], ['compras', 'Compras e IVA'], ['materiales', 'Materiales y proveedores']]],
    ['Gestión', [['documentos', 'Documentos'], ['catalogo', 'Catálogo y precios']]]
  ];
  function lateral(db) {
    const nuevas = db.solicitudes.filter(function (s) { return s.estado === 'nueva'; }).length;
    const pendMsg = (db.notificaciones || []).filter(function (n) { return !n.enviada.correo && !n.enviada.wa; }).length;
    const f3 = F3.contadores(db), cuenta = { cotizaciones: nuevas, mensajes: pendMsg, pagos: f3.pagos, materiales: f3.materiales };
    let h = '<img class="marca-logo" src="img/logo-genius.png" alt="Genius"><nav>';
    NAV.forEach(function (g, gi) {
      h += '<div class="nav-grupo' + (gi ? ' con-sep' : '') + '"><div class="nav-tit">' + g[0] + '</div>';
      g[1].forEach(function (i) {
        h += '<button class="nav-btn' + (st.vista === i[0] ? ' act' : '') + '" data-vista="' + i[0] + '"><span>' + i[1] + '</span>' +
          (cuenta[i[0]] ? '<span class="cnt">' + cuenta[i[0]] + '</span>' : '') + '</button>';
      });
      h += '</div>';
    });
    h += '</nav><div class="nav-sep">Próximas fases</div>';
    [['Versión real', 'Fase 4'], ['Reportes', 'Fase 5']].forEach(function (x) {
      h += '<div class="nav-off"><span>' + x[0] + '</span><i>' + x[1] + '</i></div>';
    });
    h += '<div class="pie"><button type="button" id="btnNueva" class="btn-nav">+ Nueva cotización (N)</button><a href="index.html" target="_blank" rel="noopener">Ver cotizador de clientes</a><button type="button" id="btnTour">Recorrido y atajos</button><button type="button" id="btnSalir">Cerrar sesión</button></div>';
    $('lateral').innerHTML = h;
  }

  /* ---------- panel ---------- */
  function vistaPanel(db) {
    const sol = db.solicitudes;
    const nuevas = sol.filter(function (s) { return s.estado === 'nueva'; }).length;
    const pend = sol.filter(function (s) { return s.estado === 'enviada'; }).length;
    const enCurso = db.trabajos.filter(function (t) { return t.etapa !== 'entregado'; });
    const externo = enCurso.filter(function (t) { return t.lugar === 'externo'; }).length, estudio = enCurso.length - externo;
    const resueltas = sol.filter(function (s) { return s.estado === 'aceptada' || s.estado === 'rechazada'; });
    const conv = resueltas.length ? Math.round(100 * resueltas.filter(function (s) { return s.estado === 'aceptada'; }).length / resueltas.length) + '%' : 'sin datos';
    const max = Math.max.apply(null, ESTADOS.map(function (e) { return sol.filter(function (s) { return s.estado === e[0]; }).length; }).concat([1]));

    let h = '<header><div><h1>Panel</h1><p>Resumen de la operación</p></div></header><div class="kpis">' +
      kpi(nuevas, 'Solicitudes nuevas') + kpi(pend, 'Esperando respuesta del cliente') + kpi(estudio + ' de ' + D.capacidadMensual, 'En curso en Estudio Genius') +
      kpi(externo, 'En curso externo') + kpi(conv, 'Cotizaciones aceptadas') + '</div>';
    h += atencion(db) + '<div class="dos-col"><div class="card"><h3>Cotizaciones por estado</h3>';
    ESTADOS.forEach(function (e) {
      const n = sol.filter(function (s) { return s.estado === e[0]; }).length;
      h += '<div class="barra-fila"><span>' + e[1] + '</span><div class="barra"><i style="width:' + (100 * n / max) + '%"></i></div><b>' + n + '</b></div>';
    });
    h += '</div><div class="card"><h3>Últimas solicitudes</h3>';
    const ult = sol.slice().sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); }).slice(0, 5);
    h += ult.length ? '<table>' : '<p class="vacio">Aún no hay solicitudes.</p>';
    ult.forEach(function (s) {
      h += '<tr class="click" data-sol="' + esc(s.folio) + '"><td><b>' + esc(s.folio) + '</b><br><span class="mute">' + esc(cliente(db, s.clienteId).nombre) + '</span></td><td>' +
        esc(s.vehiculo.marca + ' ' + s.vehiculo.modelo) + '</td><td>' + badge(s.estado) + '</td></tr>';
    });
    if (ult.length) h += '</table>';
    h += '</div></div>';
    const cobrar = db.trabajos.map(function (t) { return { t: t, tipo: pendienteDeCobro(t) }; }).filter(function (x) { return x.tipo; });
    h += '<div class="card" id="porCobrar" style="margin-top:16px"><h3>Por cobrar</h3>' + (cobrar.length ? '<table>' + cobrar.map(function (x) {
      const sol = solicitud(db, x.t.folio), ult = (x.t.cobros || [])[(x.t.cobros || []).length - 1];
      return '<tr><td><b>' + esc(x.t.folio) + '</b><br><span class="mute">' + esc(sol ? cliente(db, sol.clienteId).nombre : '') + '</span></td><td>' + esc(nombreVeh(sol)) + '</td><td>' + (x.tipo === 'abono' ? 'Abono' : 'Saldo') + ': <b>' + esc(clp(montoCobro(x.t, x.tipo))) + '</b> + IVA</td>' +
        '<td>' + (ult ? '<span class="mute">Recordado ' + fecha(ult.fecha) + '</span>' : '') + '</td><td><button class="btn-sec btn-chico" data-cobro="' + esc(x.t.id) + '|' + x.tipo + '">Recordar cobro</button></td></tr>';
    }).join('') + '</table>' : '<p class="mute">No hay abonos ni saldos pendientes de cobro.</p>') + '</div>';
    return h;
  }
  // Lo que conviene mirar hoy, con un clic para ir directo
  function atencion(db) {
    const hoy = Date.now(), L = [];
    function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }
    const sinResp = db.solicitudes.filter(esAtrasada).length;
    if (sinResp) L.push([plural(sinResp, 'cotización', 'cotizaciones') + ' sin responder hace más de 2 días', 'cotizaciones', 'atrasadas']);
    const nuevas = db.solicitudes.filter(function (x) { return x.estado === 'nueva'; }).length;
    if (nuevas) L.push([plural(nuevas, 'solicitud nueva', 'solicitudes nuevas') + ' por revisar', 'cotizaciones', 'nueva']);
    const cobrar = db.trabajos.filter(function (t) { return pendienteDeCobro(t); }).length;
    if (cobrar) L.push([plural(cobrar, 'cobro pendiente', 'cobros pendientes') + ' (abono o saldo)', 'panel', '#porCobrar']);
    const atras = db.trabajos.filter(function (t) { return alertasTrabajo(t).some(function (a) { return a[0] === 'mal'; }); }).length;
    if (atras) L.push([plural(atras, 'trabajo con entrega atrasada', 'trabajos con entrega atrasada'), 'trabajos', null]);
    const ini0 = new Date().setHours(0, 0, 0, 0);
    const semana = db.trabajos.filter(function (t) { const f = msEstimada(t); return t.etapa !== 'entregado' && f !== null && f >= ini0 && f - ini0 < 7 * 86400000; }).length;
    if (semana) L.push([plural(semana, 'entrega', 'entregas') + ' prevista' + (semana === 1 ? '' : 's') + ' esta semana', 'trabajos', null]);
    const pm = (db.notificaciones || []).filter(function (n) { return !n.enviada.correo && !n.enviada.wa; }).length;
    if (pm) L.push([plural(pm, 'mensaje', 'mensajes') + ' para enviar a clientes', 'mensajes', null]);
    const mant = Msg.mantenciones(db).filter(function (m) { return !m.vencida && m.fecha.getTime() - hoy < 7 * 86400000; }).length;
    if (mant) L.push([plural(mant, 'mantención', 'mantenciones') + ' de clientes en los próximos 7 días', 'mensajes', null]);
    F3.atencion(db).forEach(function (x) { L.push(x); });
    return '<div class="card atencion"><h3>Lo que necesita tu atención hoy</h3>' + (L.length ? '<ul>' + L.map(function (x) {
      return '<li><button class="link-btn" data-ir="' + x[1] + '|' + (x[2] || '') + '">' + esc(x[0]) + '</button></li>';
    }).join('') + '</ul>' : '<p class="mute">Todo al día. No hay nada urgente por ahora.</p>') + '</div>';
  }
  function kpi(v, t) { return '<div class="kpi"><b>' + esc(v) + '</b><span>' + esc(t) + '</span></div>'; }

  /* ---------- cotizaciones ---------- */
  function esAtrasada(s) { return (s.estado === 'nueva' || s.estado === 'en_revision') && Date.now() - new Date(s.fecha) > 2 * 86400000; }
  function dentroRango(i, v) { return !i.evaluacion && v >= i.min && v <= i.max; }
  function filasCot(db) {
    const q = st.busqueda.trim().toLowerCase();
    const lista = db.solicitudes.filter(function (s) {
      if (st.filtro === 'atrasadas') { if (!esAtrasada(s)) return false; }
      else if (st.filtro !== 'todas' && s.estado !== st.filtro) return false;
      if (!q) return true;
      const c = cliente(db, s.clienteId);
      return (s.folio + ' ' + c.nombre + ' ' + c.telefono + ' ' + s.vehiculo.marca + ' ' + s.vehiculo.modelo).toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) { return st.orden === 'ant' ? new Date(a.fecha) - new Date(b.fecha) : new Date(b.fecha) - new Date(a.fecha); });
    if (!lista.length) return '<div class="vacio">' + (st.filtro === 'atrasadas' ? 'Nada pendiente hace más de 2 días. Buen trabajo.' : 'No hay cotizaciones con ese filtro. Prueba con otro estado o borra la búsqueda.') + '</div>';
    let h = '<table><thead><tr><th>Folio</th><th>Fecha</th><th>Cliente</th><th>Vehículo</th><th>Servicios</th><th>Valor</th><th>Estado</th></tr></thead><tbody>';
    lista.forEach(function (s) {
      h += '<tr class="click" data-sol="' + esc(s.folio) + '"><td><b>' + esc(s.folio) + '</b></td><td>' + fecha(s.fecha) + '</td><td>' + esc(cliente(db, s.clienteId).nombre) +
        '</td><td>' + esc(s.vehiculo.marca + ' ' + s.vehiculo.modelo) + '</td><td>' + esc(s.items.map(function (i) { return i.nombre; }).join(', ')) +
        '</td><td>' + esc(rangoTxt(s)) + '</td><td>' + badge(s.estado) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function vistaCot(db) {
    let h = '<header><div><h1>Cotizaciones</h1><p>Solicitudes que llegan desde el cotizador y las que creas en el taller</p></div><button class="btn" data-abrir-nueva>Nueva cotización</button></header><div class="herr">';
    [['todas', 'Todas']].concat(ESTADOS).concat([['atrasadas', 'Sin responder +2 días']]).forEach(function (e) {
      const n = e[0] === 'todas' ? db.solicitudes.length : e[0] === 'atrasadas' ? db.solicitudes.filter(esAtrasada).length : db.solicitudes.filter(function (s) { return s.estado === e[0]; }).length;
      h += '<button class="chip' + (st.filtro === e[0] ? ' act' : '') + '" data-filtro="' + e[0] + '">' + e[1] + ' (' + n + ')</button>';
    });
    h += '<select id="ordenCot" class="orden" aria-label="Orden"><option value="rec"' + (st.orden === 'rec' ? ' selected' : '') + '>Más recientes primero</option><option value="ant"' + (st.orden === 'ant' ? ' selected' : '') + '>Más antiguas primero</option></select>' +
      '<input type="search" class="buscar" id="buscar" placeholder="Buscar por folio, cliente o vehículo" value="' + esc(st.busqueda) + '"></div>' +
      '<div class="tabla-wrap" id="tabla">' + filasCot(db) + '</div>';
    return h;
  }

  function fechaCorta(iso) { return String(iso || '').split('-').reverse().join('-'); }
  function totalSol(s) {
    const vals = s.items.map(function (i) { return i.final || 0; });
    return { total: vals.reduce(function (a, b) { return a + b; }, 0), faltan: vals.filter(function (v) { return !v; }).length };
  }
  function modalSol(db, folio) {
    const s = solicitud(db, folio);
    if (!s) return '';
    const c = cliente(db, s.clienteId);
    const wa = U.telefonoWA(c.telefono);
    const car = U.carroceria(s.vehiculo.carroceria);
    const ll = s.llegada || { fotos: [], notas: '', fecha: null };
    const dp = s.diaPreferido ? '<br><span class="mute">Quiere ir el ' + esc(fechaCorta(s.diaPreferido.dia)) + (s.diaPreferido.hora ? ' (' + esc(s.diaPreferido.hora) + ')' : '') + '</span>' : '';
    let h = '<div class="modal-cab"><div><h2>' + esc(s.folio) + '</h2><p class="mute">' + fecha(s.fecha) + ' · ' + badge(s.estado) + (s.creadaPor === 'socio' ? ' · creada en el taller' : '') + '</p></div><button class="cerrar" data-cerrar aria-label="Cerrar">×</button></div>';
    h += '<div class="grid2"><div><b>' + esc(c.nombre) + '</b><br>' + esc(c.telefono) + (c.email ? '<br>' + esc(c.email) : '') + '</div>' +
      '<div><b>' + esc(s.vehiculo.marca + ' ' + s.vehiculo.modelo) + '</b>' + (s.vehiculo.patente ? ' · ' + esc(s.vehiculo.patente) : '') + '<br>' + esc(car ? car.nombre : s.vehiculo.carroceria) + ' · atención ' + esc(s.modalidad) + dp + '</div></div>';
    h += '<div class="sec"><h3>Servicios y valores definitivos</h3><div class="tabla-wrap"><table class="lineas"><thead><tr><th>Servicio</th><th>Detalle</th><th>Rango</th><th>Valor definitivo</th></tr></thead><tbody>';
    s.items.forEach(function (i, idx) {
      h += '<tr><td>' + esc(i.nombre) + '</td><td>' + esc(i.detalle) + '</td><td>' + (i.evaluacion ? 'A evaluar' : esc(clp(i.min) + ' a ' + clp(i.max))) + '</td><td>' +
        inputDinero('', i.final, 'data-fin="' + idx + '" class="in-fin" placeholder="' + (i.evaluacion ? 'Escribe el valor' : 'Valor') + '" aria-label="Valor definitivo de ' + esc(i.nombre) + '"') + '</td></tr>';
    });
    const t = totalSol(s);
    h += '</tbody></table></div><div class="total-fin"><span>Rango estimado: <b>' + esc(s.totalMax ? clp(s.totalMin) + ' a ' + clp(s.totalMax) : 'A evaluar') + '</b> + IVA</span>' +
      '<span>Total definitivo: <b id="mTotal">' + esc(t.total ? clp(t.total) : '—') + '</b> + IVA <span class="mute" id="mFalta">' + (t.faltan && t.total ? '(faltan ' + t.faltan + ' línea' + (t.faltan > 1 ? 's' : '') + ')' : '') + '</span></span>' +
      '<button class="btn-sec btn-chico" data-medio="' + esc(s.folio) + '">Usar punto medio del rango</button></div></div>';
    if (s.comentario || (s.fotos && s.fotos.length)) {
      h += '<div class="sec"><h3>Comentario y fotos del cliente</h3>' + (s.comentario ? '<p>' + esc(s.comentario) + '</p>' : '') +
        (s.fotos && s.fotos.length ? C.miniaturas(s.fotos) + '<p class="mute">Toca una foto para verla en grande.</p>' : '') + '</div>';
    }
    h += '<div class="sec"><h3>Cómo llegó el vehículo</h3><p class="mute">Registra el estado de llegada con fotos. Es el respaldo si después hay dudas sobre daños previos: así llegó y así se entrega.</p>' + bloqueFotos('ll', ll, s.folio) + '</div>';
    h += '<div class="sec"><h3>Respuesta de Genius</h3>' +
      '<label>Estado<select id="mEstado">' + ESTADOS.map(function (e) { return '<option value="' + e[0] + '"' + (s.estado === e[0] ? ' selected' : '') + '>' + e[1] + '</option>'; }).join('') + '</select></label>' +
      '<label>Motivo del ajuste (obligatorio si algún valor queda fuera del rango estimado)<input type="text" id="mMotivo" value="' + esc(s.motivoAjuste) + '" placeholder="Ej: daño adicional, descuento por cliente recurrente"></label>' +
      '<p class="error" id="mError" hidden></p>' +
      '<p class="mute" style="font-size:.88rem">Al pasar a "Cotización enviada" queda listo el aviso para que el cliente revise y apruebe el valor. Lo envías desde Mensajes.</p></div>';
    h += '<div class="sec"><h3>Respuesta rápida por WhatsApp</h3><div class="grid2"><label>Mensaje<select id="rrSel">' + RESP_RAPIDAS.map(function (r, i) { return '<option value="' + i + '">' + esc(r[0]) + '</option>'; }).join('') + '</select></label>' +
      '<div style="align-self:end">' + (wa ? '<button class="btn-sec" data-rr="' + esc(s.folio) + '">Abrir en WhatsApp</button>' : '<span class="mute">El cliente no tiene teléfono</span>') + '</div></div></div>';
    h += '<div class="sec"><h3>Historial</h3><ul class="hist">' + s.historial.map(function (x) { return '<li>' + fecha(x.fecha) + ': ' + esc(x.texto) + '</li>'; }).join('') + '</ul></div>';
    h += '<div class="acciones"><a class="btn-sec" href="documento.html?tipo=cotizacion&folio=' + encodeURIComponent(s.folio) + '">Crear cotización en PDF</a><button class="btn-sec" data-dup="' + esc(s.folio) + '">Duplicar</button><button class="btn-sec" data-cerrar>Cerrar</button><button class="btn" id="mGuardar" data-folio="' + esc(s.folio) + '">Guardar cambios</button></div>';
    return h;
  }
  function leerValoresSol(s) {
    return s.items.map(function (i, idx) { const el = document.querySelector('[data-fin="' + idx + '"]'); return el ? U.dineroNum(el.value) : (i.final || 0); });
  }
  function totalVivo() {
    const vals = Array.prototype.map.call(document.querySelectorAll('[data-fin]'), function (el) { return U.dineroNum(el.value); });
    const total = vals.reduce(function (a, b) { return a + b; }, 0), faltan = vals.filter(function (v) { return !v; }).length;
    if ($('mTotal')) $('mTotal').textContent = total ? clp(total) : '—';
    if ($('mFalta')) $('mFalta').textContent = total && faltan ? '(faltan ' + faltan + ' línea' + (faltan > 1 ? 's' : '') + ')' : '';
  }

  function guardarSol(folio) {
    const db = DB.get();
    const s = solicitud(db, folio);
    const vals = leerValoresSol(s);
    const motivo = $('mMotivo').value.trim();
    const estado = $('mEstado').value;
    const err = $('mError');
    function falla(t) { err.textContent = t; err.hidden = false; }
    const todos = vals.every(function (v) { return v > 0; }), faltan = vals.filter(function (v) { return !v; }).length;
    if ((estado === 'enviada' || estado === 'aceptada') && !todos) return falla('Para marcar como "' + nombreEstado(estado) + '", define el valor definitivo de cada línea (faltan ' + faltan + ').');
    const total = todos ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
    const fuera = s.items.some(function (i, idx) { return vals[idx] && !i.evaluacion && !dentroRango(i, vals[idx]); });
    if (total && fuera && !motivo) return falla('Escribe el motivo del ajuste: hay valores fuera del rango estimado.');
    const ahora = ahoraSolo();
    const totalAntes = s.precioFinal;
    s.items.forEach(function (i, idx) { i.final = vals[idx] || null; });
    s.llegada = s.llegada || { fotos: [], notas: '', fecha: null };
    if ($('llNotas')) s.llegada.notas = $('llNotas').value.trim();
    if (estado !== s.estado) {
      s.historial.push({ fecha: ahora, texto: 'Estado: ' + nombreEstado(s.estado) + ' a ' + nombreEstado(estado) });
      registrar(db, s.folio + ': estado ' + nombreEstado(s.estado) + ' a ' + nombreEstado(estado));
      if (estado === 'aceptada' && !db.trabajos.some(function (t) { return t.folio === s.folio; })) {
        db.trabajos.push({
          id: 't' + Date.now(), folio: s.folio, etapa: 'abono', precioFinal: total, abonoPct: 50, abonoPagado: false,
          materialesPedidos: false, apoyoExterno: false, apoyoDetalle: '', checklist: [false, false, false, false],
          saldoPagado: false, notas: '', fechaInicio: ahora, fechaEntrega: null, pagos: [], lugar: 'estudio', lugarDetalle: '', salida: { fotos: [], notas: '', fecha: null },
          actualizaciones: [{ id: 'a' + Date.now(), fecha: ahora, texto: 'Aceptamos tu cotización. Estamos esperando el abono para reservar tu cupo.', fotos: [], etapa: 'abono' }]
        });
        s.historial.push({ fecha: ahora, texto: 'Se creó el trabajo en etapa Abono pendiente' });
      }
      if (estado === 'enviada') {
        const nombre = c1(cliente(db, s.clienteId).nombre);
        Msg.crear(db, { clienteId: s.clienteId, tipo: 'cotizacion', asunto: 'Tu cotización ' + s.folio + ' está lista',
          texto: 'Hola ' + nombre + ', tu cotización ' + s.folio + ' para tu ' + nombreVeh(s) + ' ya está lista. Valor: ' + clp(total) + ' + IVA. Entra a Mi cuenta para revisarla, o respóndenos por acá si tienes dudas.' + Msg.firma, ref: { folio: s.folio } });
        st.mfiltro = 'pend';
      }
      s.estado = estado;
    }
    if (total !== (totalAntes || null)) {
      s.historial.push({ fecha: ahora, texto: total ? 'Valores definitivos guardados. Total: ' + clp(total) : 'Valores definitivos eliminados' });
      registrar(db, s.folio + ': total definitivo ' + (total ? clp(total) : 'eliminado'));
    }
    s.precioFinal = total;
    s.motivoAjuste = fuera ? motivo : '';
    db.trabajos.forEach(function (t) { if (t.folio === s.folio && total) t.precioFinal = total; });
    DB.save(db);
    cerrarModal();
    toast(estado === 'enviada' ? 'Cotización ' + s.folio + ' guardada. El aviso para el cliente quedó en Mensajes' : 'Cotización ' + s.folio + ' guardada');
    pintar();
  }
  function c1(n) { return String(n || '').split(' ')[0]; }

  /* ---------- clientes ---------- */
  function vehiculosDe(db, c) {
    const m = {};
    (c.vehiculos || []).forEach(function (v) { m[((v.patente || '') || (v.marca + v.modelo)).toLowerCase()] = { marca: v.marca, modelo: v.modelo, patente: v.patente || '' }; });
    db.solicitudes.filter(function (s) { return s.clienteId === c.id; }).forEach(function (s) {
      const k = ((s.vehiculo.patente || '') || (s.vehiculo.marca + s.vehiculo.modelo)).toLowerCase();
      if (!m[k]) m[k] = { marca: s.vehiculo.marca, modelo: s.vehiculo.modelo, patente: s.vehiculo.patente || '' };
    });
    return Object.keys(m).map(function (k) { return m[k]; });
  }
  function datosCli(db, c) {
    const sols = db.solicitudes.filter(function (s) { return s.clienteId === c.id; });
    const trs = db.trabajos.filter(function (t) { return sols.some(function (s) { return s.folio === t.folio; }); });
    const pagado = trs.reduce(function (a, t) { return a + (t.pagos || []).reduce(function (b, p) { return b + p.monto; }, 0); }, 0);
    const ult = sols.reduce(function (a, s) { return Math.max(a, new Date(s.fecha).getTime()); }, 0);
    return { sols: sols, trs: trs, pagado: pagado, vehs: vehiculosDe(db, c), ult: ult };
  }
  function coincideCli(db, c, q) {
    q = String(q || '').trim().toLowerCase(); if (!q) return true;
    const dig = q.replace(/\D/g, ''), rutq = q.replace(/[^0-9k]/g, '');
    const veh = vehiculosDe(db, c).map(function (v) { return v.marca + ' ' + v.modelo + ' ' + v.patente; }).join(' ').toLowerCase();
    return (c.nombre + ' ' + (c.email || '')).toLowerCase().indexOf(q) >= 0 || veh.indexOf(q) >= 0 ||
      (rutq.length >= 3 && (c.rut || '').toLowerCase().replace(/[^0-9k]/g, '').indexOf(rutq) >= 0) ||
      (dig.length >= 4 && (c.telefono || '').replace(/\D/g, '').indexOf(dig) >= 0);
  }
  function filasCli(db) {
    const lista = db.clientes.filter(function (c) { return coincideCli(db, c, st.cq); });
    if (!lista.length) return '<div class="vacio">' + (st.cq ? 'No encontramos a nadie con eso. Prueba con el nombre, el RUT, el teléfono o la patente, o crea al cliente nuevo.' : 'Aún no hay clientes. Crea el primero con "Nuevo cliente"; también se crean solos cuando alguien envía una cotización.') + '</div>';
    let h = '<table><thead><tr><th>Nombre</th><th>RUT</th><th>Contacto</th><th>Vehículos</th><th>Origen</th><th>Cotizaciones</th><th>Trabajos</th><th>Facturado (neto)</th></tr></thead><tbody>';
    lista.forEach(function (c) {
      const d = datosCli(db, c);
      h += '<tr class="click" data-cli="' + esc(c.id) + '"><td><b>' + esc(c.nombre) + '</b></td><td>' + esc(c.rut ? U.rutFormato(c.rut) : '') + '</td><td>' + esc(c.telefono) + (c.email ? '<br><span class="mute">' + esc(c.email) + '</span>' : '') +
        '</td><td>' + (d.vehs.length ? d.vehs.map(function (v) { return esc((v.marca + ' ' + v.modelo).trim()) + (v.patente ? ' <span class="mute">' + esc(v.patente) + '</span>' : ''); }).join('<br>') : '<span class="mute">Sin datos</span>') +
        '</td><td>' + esc(c.origen || '') + '</td><td>' + d.sols.length + '</td><td>' + d.trs.length + '</td><td>' + esc(clp(d.pagado)) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function vistaClientes(db) {
    return '<header><div><h1>Clientes</h1><p>' + db.clientes.length + ' registrados. Toca uno para ver su ficha y cotizarle otro trabajo.</p></div><div class="acciones">' + btnExcel(db, 'xClientes') +
      '<button class="btn-sec" data-nuevocli="cli">Nuevo cliente</button><button class="btn" data-abrir-nueva>Nueva cotización</button></div></header>' +
      '<div class="herr"><input type="search" class="buscar" id="buscarCli" placeholder="Buscar por nombre, RUT, teléfono o patente" value="' + esc(st.cq || '') + '" style="margin-left:0"></div>' +
      '<div class="tabla-wrap" id="tablaCli">' + filasCli(db) + '</div>';
  }
  function modalCli(db, id) {
    const c = db.clientes.find(function (x) { return x.id === id; });
    if (!c) return '';
    const d = datosCli(db, c), wa = U.telefonoWA(c.telefono);
    let h = '<div class="modal-cab"><div><h2>' + esc(c.nombre) + '</h2><p class="mute">' + (c.rut ? esc(U.rutFormato(c.rut)) + ' · ' : '') + esc(c.telefono) + (c.email ? ' · ' + esc(c.email) : '') + '</p></div><button class="cerrar" data-cerrar aria-label="Cerrar">×</button></div>';
    h += '<div class="kpis kpis-mini"><div class="kpi"><b>' + d.sols.length + '</b><span>Cotizaciones</span></div><div class="kpi"><b>' + d.trs.length + '</b><span>Trabajos</span></div>' +
      '<div class="kpi"><b>' + esc(corto(d.pagado)) + '</b><span>Facturado (neto)</span></div><div class="kpi"><b>' + (d.ult ? esc(fecha(new Date(d.ult).toISOString())) : '—') + '</b><span>Última cotización</span></div></div>';
    h += '<div class="acciones" style="justify-content:flex-start"><button class="btn" data-nuevacot="' + esc(id) + '">Cotizar otro trabajo</button>' + (wa ? '<a class="btn-sec" target="_blank" rel="noopener" href="https://wa.me/' + wa + '">Escribir por WhatsApp</a>' : '') + '</div>';
    h += '<div class="sec"><h3>Vehículos</h3>' + (d.vehs.length ? '<ul class="hist" style="color:var(--ink)">' + d.vehs.map(function (v) { return '<li>' + esc((v.marca + ' ' + v.modelo).trim()) + (v.patente ? ' · ' + esc(v.patente) : '') + '</li>'; }).join('') + '</ul>' : '<p class="mute">Todavía no hay vehículos. Se agregan al cotizar.</p>') + '</div>';
    h += '<div class="sec"><h3>Datos de contacto</h3><div class="grid2"><label>Nombre<input type="text" id="cNombre" value="' + esc(c.nombre) + '"></label><label>Teléfono<input type="text" id="cTel" inputmode="tel" value="' + esc(c.telefono) + '"></label>' +
      '<label>Correo<input type="text" id="cMail" inputmode="email" value="' + esc(c.email || '') + '"></label><label>¿Cómo nos conoció?<select id="cOrigen">' + ORIGENES.concat(ORIGENES.indexOf(c.origen) < 0 && c.origen ? [c.origen] : []).map(function (o) {
        return '<option' + (o === c.origen ? ' selected' : '') + '>' + esc(o) + '</option>';
      }).join('') + '</select></label></div><label style="margin-top:10px">Notas internas<textarea id="cNotas">' + esc(c.notas || '') + '</textarea></label><p class="error" id="cError" hidden></p></div>';
    h += '<div class="sec"><h3>Historial</h3>' + (d.sols.length ? '<div class="tabla-wrap"><table class="lineas">' + d.sols.slice().sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); }).map(function (s) {
      return '<tr class="click" data-sol="' + esc(s.folio) + '"><td><b>' + esc(s.folio) + '</b></td><td>' + fecha(s.fecha) + '</td><td>' + esc(s.vehiculo.marca + ' ' + s.vehiculo.modelo) + '</td><td>' + esc(rangoTxt(s)) + '</td><td>' + badge(s.estado) + '</td></tr>';
    }).join('') + '</table></div>' : '<p class="mute">Todavía no tiene cotizaciones. Usa "Cotizar otro trabajo" para empezar la primera.</p>') + '</div>';
    h += '<div class="acciones"><button class="btn-sec" data-cerrar>Cerrar</button><button class="btn" id="cGuardar" data-id="' + esc(id) + '">Guardar</button></div>';
    return h;
  }
  function listaBuscarCli(db, q) {
    let lista = db.clientes.filter(function (c) { return coincideCli(db, c, q); });
    if (!String(q || '').trim()) lista = lista.slice().sort(function (a, b) { return datosCli(db, b).ult - datosCli(db, a).ult; }).slice(0, 6);
    else lista = lista.slice(0, 8);
    if (!lista.length) return '<div class="gb-vacio">No encontramos a nadie con eso. Crea al cliente nuevo para empezar su cotización.</div>';
    return (String(q || '').trim() ? '' : '<p class="mute" style="font-size:.85rem;margin-bottom:4px">Clientes recientes</p>') + lista.map(function (c) {
      const v = vehiculosDe(db, c).map(function (x) { return (x.marca + ' ' + x.modelo + (x.patente ? ' ' + x.patente : '')).trim(); }).join(', ');
      return '<button type="button" class="gb-item" data-nuevacot="' + esc(c.id) + '"><b>' + esc(c.nombre) + '</b><span>' + esc([c.rut ? U.rutFormato(c.rut) : '', c.telefono, v].filter(Boolean).join(' · ')) + '</span></button>';
    }).join('');
  }
  function modalBuscarCli(db) {
    return '<div class="modal-cab"><div><h2>Nueva cotización</h2><p class="mute">Busca al cliente en la base por nombre, RUT, teléfono o patente. Si es nuevo, créalo.</p></div><button class="cerrar" data-cerrar aria-label="Cerrar">×</button></div>' +
      '<label>Buscar cliente<input type="search" id="bcQ" placeholder="Ej: Matías, 11.111.111-1, ABCD12" autocomplete="off"></label>' +
      '<div class="bc-res" id="bcRes">' + listaBuscarCli(db, '') + '</div>' +
      '<div class="acciones" style="justify-content:space-between"><button class="btn-sec" data-cerrar>Cancelar</button><button class="btn-sec" data-nuevocli="cot">Es un cliente nuevo</button></div>';
  }
  function modalNuevoCli(modo) {
    return '<div class="modal-cab"><div><h2>Nuevo cliente</h2><p class="mute">Se guarda en la base de clientes. Puedes cotizarle de inmediato o más tarde.</p></div><button class="cerrar" data-cerrar aria-label="Cerrar">×</button></div>' +
      '<div class="grid2"><label>Nombre completo<input type="text" id="ncNombre" autocomplete="off"></label><label>Teléfono<input type="text" id="ncTel" inputmode="tel" placeholder="+56 9 1234 5678" autocomplete="off"></label>' +
      '<label>RUT (opcional)<input type="text" id="ncRut" placeholder="12.345.678-9" autocomplete="off"></label><label>Correo (opcional)<input type="text" id="ncMail" inputmode="email" autocomplete="off"></label>' +
      '<label>¿Cómo nos conoció?<select id="ncOrigen">' + ORIGENES.map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select></label></div>' +
      '<label>Notas internas (opcional)<textarea id="ncNotas"></textarea></label><p class="error" id="ncError" role="alert" hidden></p>' +
      '<div class="acciones"><button class="btn-sec" data-cerrar>Cancelar</button><button class="btn-sec" id="ncGuardar">Guardar cliente</button><button class="btn" id="ncGuardarCot">Guardar y cotizar</button></div>';
  }
  function crearCliente(cotizar) {
    const err = $('ncError');
    function falla(t, id) { err.textContent = t; err.hidden = false; if (id && $(id)) $(id).focus(); }
    const nombre = $('ncNombre').value.trim(), rutTxt = $('ncRut').value.trim(), tel = $('ncTel').value.trim(), mail = $('ncMail').value.trim();
    if (nombre.length < 3) return falla('Escribe el nombre del cliente.', 'ncNombre');
    if (tel.replace(/\D/g, '').length < 8) return falla('Escribe un teléfono con al menos 8 dígitos.', 'ncTel');
    if (rutTxt && !U.rutValido(rutTxt)) return falla('El RUT no es válido. Revisa el número y el dígito verificador, o déjalo en blanco.', 'ncRut');
    if (mail && !/^\S+@\S+\.\S+$/.test(mail)) return falla('El correo no parece válido. Revísalo o déjalo en blanco.', 'ncMail');
    const db = DB.get(), rut = rutTxt ? U.rutFormato(rutTxt).replace(/\./g, '') : '';
    const igual = db.clientes.find(function (c) { return (rut && c.rut === rut) || U.telefonoWA(c.telefono) === U.telefonoWA(tel); });
    if (igual) return falla('Ya existe un cliente con ese ' + (rut && igual.rut === rut ? 'RUT' : 'teléfono') + ': ' + igual.nombre + '. Búscalo en "Nueva cotización" para cotizarle.');
    const cli = { id: 'c' + Date.now(), rut: rut, nombre: nombre, telefono: tel, email: mail, origen: $('ncOrigen').value, notas: $('ncNotas').value.trim(), vehiculos: [], canal: 'ambos' };
    db.clientes.push(cli);
    registrar(db, 'Cliente nuevo: ' + nombre);
    DB.save(db);
    if (cotizar) { location.href = 'index.html?socio=' + encodeURIComponent(cli.id); return; }
    cerrarModal(); toast('Cliente ' + nombre + ' guardado'); st.vista = 'clientes'; st.cq = ''; pintar();
  }

  /* ---------- trabajos ---------- */
  const VACIO_COL = {
    abono: 'Los trabajos aceptados esperan aquí el abono.',
    materiales: 'No hay materiales por pedir.',
    ejecucion: 'Nada en el taller ahora. Arrastra una tarjeta aquí para empezar.',
    calidad: 'No hay revisiones pendientes.',
    listo: 'Ningún vehículo espera retiro.',
    entregado: 'Aún no hay entregas en los últimos 30 días.'
  };
  function vistaTrabajos(db) {
    const curso = db.trabajos.filter(function (t) { return t.etapa !== 'entregado'; });
    const ext = curso.filter(function (t) { return t.lugar === 'externo'; }).length, est = curso.length - ext;
    let h = '<header><div><h1>Trabajos</h1><p>Arrastra una tarjeta para cambiarla de etapa, o usa las flechas. En curso en Estudio Genius: <b>' + est + ' de ' + D.capacidadMensual + '</b> · Externo: <b>' + ext + '</b></p></div></header><div class="kanban">';
    ETAPAS.forEach(function (e, idx) {
      const lista = db.trabajos.filter(function (t) {
        if (t.etapa !== e[0]) return false;
        return e[0] !== 'entregado' || (Date.now() - new Date(t.fechaEntrega || 0)) < 30 * 86400000;
      });
      h += '<section class="col" data-etapa="' + e[0] + '"><h3><span>' + e[1] + '</span><span>' + lista.length + '</span></h3>';
      lista.forEach(function (t) {
        const s = solicitud(db, t.folio), urg = alertasTrabajo(t).some(function (a) { return a[0] === 'mal'; });
        h += '<div class="tarjeta' + (urg ? ' urgente' : '') + '" draggable="true" data-trab="' + esc(t.id) + '"><b>' + esc(t.folio) + '</b><span>' + esc(s ? cliente(db, s.clienteId).nombre : '') + '</span><div class="mini">' +
          esc(s ? s.vehiculo.marca + ' ' + s.vehiculo.modelo : '') + '<br>' + esc(clp(t.precioFinal || 0)) + (t.apoyoExterno ? ' · con apoyo externo' : '') + '</div><div class="tags">' + tagsTrabajo(t) + '</div>' +
          '<div class="mover"><button class="btn-sec btn-chico" data-mover="' + esc(t.id) + '" data-dir="-1"' + (idx === 0 ? ' disabled' : '') + ' aria-label="Etapa anterior">←</button>' +
          '<button class="btn-sec btn-chico" data-mover="' + esc(t.id) + '" data-dir="1"' + (idx === ETAPAS.length - 1 ? ' disabled' : '') + ' aria-label="Etapa siguiente">→</button></div></div>';
      });
      if (!lista.length) h += '<p class="vacio-col">' + esc(VACIO_COL[e[0]]) + '</p>';
      if (e[0] === 'entregado' && lista.length) h += '<p class="mute" style="padding:6px;font-size:.82rem">Aquí van los últimos 30 días. Todos están en Historial.</p>';
      h += '</section>';
    });
    return h + '</div>';
  }
  function requisito(db, t, destino) {
    const s = solicitud(db, t.folio);
    if (destino === 'materiales' && !t.abonoPagado) return 'Registra el abono pagado antes de pasar a Materiales.';
    if (destino === 'ejecucion') {
      if (!t.materialesPedidos) return 'Marca los materiales como pedidos antes de pasar a ejecución.';
      if (s && !(s.llegada && s.llegada.fotos && s.llegada.fotos.length)) return 'Registra con fotos cómo llegó el vehículo antes de pasar a ejecución. Se hace dentro del trabajo, en "Fotos de llegada y de entrega".';
    }
    if (destino === 'listo') {
      if (!t.checklist.every(Boolean)) return 'Completa el checklist de calidad antes de dejarlo listo para entrega.';
      if (!(t.salida && t.salida.fotos && t.salida.fotos.length)) return 'Sube las fotos de cómo quedó el vehículo antes de dejarlo listo para entrega.';
    }
    if (destino === 'entregado' && !t.saldoPagado) return 'Registra el saldo pagado antes de marcar como entregado.';
    return '';
  }
  // Mueve un trabajo a cualquier etapa (flechas o arrastrando). Hacia adelante exige cada requisito del camino.
  function moverA(id, destino) {
    const db = DB.get(), t = trabajo(db, id); if (!t) return;
    const i = ETAPAS.findIndex(function (e) { return e[0] === t.etapa; }), j = ETAPAS.findIndex(function (e) { return e[0] === destino; });
    if (j < 0 || j === i) return;
    if (j > i) for (let k = i + 1; k <= j; k++) { const r = requisito(db, t, ETAPAS[k][0]); if (r) return toast(r, true); }
    const n = ETAPAS[j], antes = t.etapa;
    t.etapa = n[0];
    t.fechaEntrega = n[0] === 'entregado' ? new Date().toISOString() : null;
    flipAntes = capturarTarjetas();
    t.actualizaciones = t.actualizaciones || [];
    t.actualizaciones.push({ id: 'a' + Date.now(), fecha: new Date().toISOString(), texto: AVISO_ETAPA[n[0]], fotos: [], etapa: n[0] });
    notificar(db, t, 'etapa', 'Tu ' + nombreVeh(solicitud(db, t.folio)) + ' avanzó de etapa', AVISO_ETAPA[n[0]]);
    registrar(db, t.folio + ': etapa ' + nombreEtapa(antes) + ' a ' + n[1]);
    DB.save(db);
    toast(t.folio + ' pasó a ' + n[1]);
    pintar();
  }
  function mover(id, dir) {
    const t = trabajo(DB.get(), id); if (!t) return;
    const i = ETAPAS.findIndex(function (e) { return e[0] === t.etapa; }), n = ETAPAS[i + dir];
    if (n) moverA(id, n[0]);
  }
  function modalTrab(db, id) {
    const t = db.trabajos.find(function (x) { return x.id === id; });
    if (!t) return '';
    const s = solicitud(db, t.folio);
    const abono = Math.round((t.precioFinal || 0) * t.abonoPct / 100);
    let h = '<div class="modal-cab"><div><h2>' + esc(t.folio) + '</h2><p class="mute">' + esc(s ? cliente(db, s.clienteId).nombre + ' · ' + s.vehiculo.marca + ' ' + s.vehiculo.modelo : '') + ' · ' + esc(nombreEtapa(t.etapa)) + '</p></div><button class="cerrar" data-cerrar aria-label="Cerrar">×</button></div>';
    h += '<div class="grid2"><div><b>Precio final: ' + esc(clp(t.precioFinal || 0)) + '</b></div><label>Porcentaje de abono<select id="tPct">' +
      [50, 60, 70].map(function (p) { return '<option value="' + p + '"' + (t.abonoPct === p ? ' selected' : '') + '>' + p + '% (' + esc(clp((t.precioFinal || 0) * p / 100)) + ')</option>'; }).join('') + '</select></label></div>';
    h += '<p class="mute">Abono de ' + esc(clp(abono)) + ' · saldo de ' + esc(clp((t.precioFinal || 0) - abono)) + '</p>';
    const pc = pendienteDeCobro(t);
    h += '<div class="grid2"><label>Fecha estimada de entrega (la ve el cliente)<input type="date" id="tFest" value="' + esc(t.fechaEstimada || '') + '"></label>' +
      (pc ? '<div class="cobro-caja"><b>' + (pc === 'abono' ? 'Abono' : 'Saldo') + ' pendiente: ' + esc(clp(montoCobro(t, pc))) + ' + IVA</b><button class="btn-sec btn-chico" data-cobro="' + esc(t.id) + '|' + pc + '">Recordar cobro al cliente</button>' +
        ((t.cobros || []).length ? '<span class="mute">Último recordatorio: ' + fecha(t.cobros[t.cobros.length - 1].fecha) + '</span>' : '') + '</div>' : '<div></div>') + '</div>';
    h += '<div class="sec"><h3>Dónde se hace <span class="mute" style="font-weight:400;font-size:.85rem">(solo uso interno, el cliente no lo ve)</span></h3><div class="grid2"><label>Lugar<select id="tLugar"><option value="estudio"' + (t.lugar !== 'externo' ? ' selected' : '') + '>Estudio Genius</option><option value="externo"' + (t.lugar === 'externo' ? ' selected' : '') + '>Externo</option></select></label>' +
      '<label>Detalle (taller o persona)<input type="text" id="tLugarDet" value="' + esc(t.lugarDetalle || '') + '" placeholder="Ej: desabolladura en taller aliado"></label></div></div>';
    h += '<div class="sec"><h3>Control</h3><div style="display:grid;gap:8px">' +
      chk('tAbono', t.abonoPagado, 'Abono pagado') + chk('tMat', t.materialesPedidos, 'Materiales pedidos') + chk('tApoyo', t.apoyoExterno, 'Requiere apoyo externo (por ejemplo, desarmar piezas grandes)') +
      '<label>Detalle del apoyo externo<input type="text" id="tApoyoDet" value="' + esc(t.apoyoDetalle) + '"></label>' + chk('tSaldo', t.saldoPagado, 'Saldo pagado') + '</div></div>';
    h += F3.seccionPagos(db, t);
    h += '<div class="sec"><h3>Revisión de calidad</h3><div style="display:grid;gap:8px">' + CHECK.map(function (x, i) { return chk('tCk' + i, t.checklist[i], x); }).join('') + '</div></div>';
    h += F3.seccionMateriales(db, t);
    h += '<div class="sec"><h3>Fotos de llegada y de entrega</h3><p class="mute">Así llegó y así se entrega: queda como respaldo ante cualquier duda. Para pasar a ejecución se piden las de llegada, y para dejarlo listo, las de cómo quedó.</p><div class="grid2"><div><b>Cómo llegó</b>' +
      (s ? bloqueFotos('ll', s.llegada, s.folio) : '<p class="mute">Este trabajo no tiene cotización asociada.</p>') + '</div><div><b>Cómo quedó</b>' + bloqueFotos('sl', t.salida, t.id) + '</div></div></div>';
    h += '<label>Notas internas (el cliente no las ve)<textarea id="tNotas">' + esc(t.notas) + '</textarea></label>';
    h += '<div class="sec"><h3>Avances para el cliente</h3><p class="mute">Lo que publiques aquí lo ve el cliente en su cuenta, con las fotos.</p>' +
      '<label>Mensaje rápido<select id="avPlantilla"><option value="">Elegir una plantilla…</option>' + (db.plantillasMsg || []).map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.titulo) + '</option>'; }).join('') + '</select></label>' +
      '<label>Mensaje<textarea id="avTexto" placeholder="Ej: Ya instalamos el film en el capó y los parachoques"></textarea></label>' +
      '<label>Fotos (hasta 6)<input type="file" id="avFotos" accept="image/*" multiple></label><div id="avPrev"></div>' +
      '<button class="btn-sec" id="avPublicar" data-id="' + esc(id) + '">Publicar avance</button>' +
      '<div style="margin-top:12px">' + (t.actualizaciones || []).slice().sort(function (x, y) { return new Date(y.fecha) - new Date(x.fecha); }).map(function (u) {
        return '<div style="border-top:1px solid var(--line);padding:8px 0"><div class="mute">' + fecha(u.fecha) + ' <button class="link-btn" data-delav="' + esc(id) + '|' + esc(u.id) + '">Quitar</button></div>' + esc(u.texto) + C.miniaturas(u.fotos) + '</div>';
      }).join('') + '</div></div>';
    h += '<div class="acciones"><a class="btn-sec" href="documento.html?tipo=certificado&trabajo=' + encodeURIComponent(id) + '">Crear certificado</a><button class="btn-sec" data-cerrar>Cerrar</button><button class="btn" id="tGuardar" data-id="' + esc(id) + '">Guardar</button></div>';
    return h;
  }
  // El abono y el saldo marcados como pagados quedan registrados como ingresos
  function syncPagos(t) { F3.syncPagos(t); }
  function chk(id, v, txt) { return '<label class="fila-check"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '>' + esc(txt) + '</label>'; }



  /* ---------- historial de entregados ---------- */
  function entregados(db) {
    return db.trabajos.filter(function (t) { return t.etapa === 'entregado'; }).map(function (t) { return { t: t, s: solicitud(db, t.folio) }; })
      .filter(function (x) { return x.s; }).sort(function (a, b) { return new Date(b.t.fechaEntrega) - new Date(a.t.fechaEntrega); });
  }
  function filasHist(db) {
    const q = st.hq.trim().toLowerCase();
    const lista = entregados(db).filter(function (x) {
      if (st.hanio !== 'todos' && String(new Date(x.t.fechaEntrega).getFullYear()) !== st.hanio) return false;
      if (!q) return true;
      const c = cliente(db, x.s.clienteId);
      return (x.s.folio + ' ' + c.nombre + ' ' + (c.rut || '') + ' ' + x.s.vehiculo.marca + ' ' + x.s.vehiculo.modelo + ' ' + (x.s.vehiculo.patente || '') + ' ' + x.s.items.map(function (i) { return i.nombre; }).join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    if (!lista.length) return '<div class="vacio">No hay vehículos entregados con ese filtro.</div>';
    let h = '<table><thead><tr><th>Entrega</th><th>Folio</th><th>Cliente</th><th>Vehículo</th><th>Servicios</th><th>Valor</th><th>Días</th></tr></thead><tbody>';
    lista.forEach(function (x) {
      const dias = Math.max(1, Math.round((new Date(x.t.fechaEntrega) - new Date(x.t.fechaInicio)) / 86400000));
      h += '<tr class="click" data-trab="' + esc(x.t.id) + '"><td>' + fecha(x.t.fechaEntrega) + '</td><td><b>' + esc(x.s.folio) + '</b></td><td>' + esc(cliente(db, x.s.clienteId).nombre) + '</td><td>' +
        esc(x.s.vehiculo.marca + ' ' + x.s.vehiculo.modelo) + (x.s.vehiculo.patente ? '<br><span class="mute">' + esc(x.s.vehiculo.patente) + '</span>' : '') + '</td><td>' +
        esc(x.s.items.map(function (i) { return i.nombre; }).join(', ')) + '</td><td>' + esc(clp(x.t.precioFinal || 0)) + '</td><td>' + dias + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function vistaHistorial(db) {
    const todos = entregados(db);
    const anios = Array.from(new Set(todos.map(function (x) { return String(new Date(x.t.fechaEntrega).getFullYear()); }))).sort().reverse();
    let h = '<header><div><h1>Historial</h1><p>' + todos.length + ' vehículos entregados. Toca uno para ver sus avances y fotos.</p></div></header><div class="herr">';
    ['todos'].concat(anios).forEach(function (a) { h += '<button class="chip' + (st.hanio === a ? ' act' : '') + '" data-hanio="' + a + '">' + (a === 'todos' ? 'Todos' : a) + '</button>'; });
    h += '<input type="search" class="buscar" id="buscarH" placeholder="Buscar por cliente, RUT, vehículo o servicio" value="' + esc(st.hq) + '"></div><div class="tabla-wrap" id="tablaH">' + filasHist(db) + '</div>';
    return h;
  }

  /* ---------- finanzas ---------- */
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function lunes(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  function inicioPeriodo(per, d, desplaza) {
    if (per === 'semana') { const x = lunes(d); x.setDate(x.getDate() + 7 * desplaza); return x; }
    if (per === 'mes') return new Date(d.getFullYear(), d.getMonth() + desplaza, 1);
    return new Date(d.getFullYear() + desplaza, 0, 1);
  }
  function finPeriodo(per, ini) {
    if (per === 'semana') { const x = new Date(ini); x.setDate(x.getDate() + 7); return x; }
    if (per === 'mes') return new Date(ini.getFullYear(), ini.getMonth() + 1, 1);
    return new Date(ini.getFullYear() + 1, 0, 1);
  }
  function corto(n) {
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1).replace('.', ',') + ' M';
    if (n >= 1000) return '$' + Math.round(n / 1000) + ' mil';
    return '$' + Math.round(n);
  }
  function pagosLista(db) {
    const r = [];
    db.trabajos.forEach(function (t) { (t.pagos || []).forEach(function (p) { r.push({ f: new Date(p.fecha), monto: p.monto, tipo: p.tipo, medio: p.medio || '', folio: t.folio }); }); });
    return r;
  }
  function sumar(pagos, a, b) { return pagos.reduce(function (s, p) { return p.f >= a && p.f < b ? s + p.monto : s; }, 0); }
  function vistaFinanzas(db) {
    const k = st.iva ? 1.19 : 1, ahora = new Date(), pagos = pagosLista(db);
    function m(n) { return clp(n * k); }
    const per = st.fper;
    const nombres = { semana: ['Esta semana', 'Semana pasada'], mes: ['Este mes', 'Mes pasado'], anio: ['Este año', 'Año pasado'] };
    let h = '<header><div><h1>Finanzas</h1><p>Ingresos recibidos (abonos y saldos pagados). ' + (st.iva ? 'Valores con IVA 19%.' : 'Valores netos, sin IVA.') + '</p></div>' +
      '<div class="acciones">' + btnExcel(db, 'xFinanzas') + '<label class="fila-check"><input type="checkbox" id="chkIva"' + (st.iva ? ' checked' : '') + '> Mostrar con IVA</label></div></header><div class="kpis">';
    ['semana', 'mes', 'anio'].forEach(function (p) {
      const ini = inicioPeriodo(p, ahora, 0), ant = inicioPeriodo(p, ahora, -1);
      const act = sumar(pagos, ini, finPeriodo(p, ini)), prev = sumar(pagos, ant, finPeriodo(p, ant));
      h += '<div class="kpi"><span>' + nombres[p][0] + '</span><b>' + esc(m(act)) + '</b><span>' + nombres[p][1] + ': ' + esc(m(prev)) + '</span></div>';
    });
    const porCobrar = db.trabajos.filter(function (t) { return t.etapa !== 'entregado'; }).reduce(function (s, t) { return s + Math.max(0, (t.precioFinal || 0) - (t.pagos || []).reduce(function (a, p) { return a + p.monto; }, 0)); }, 0);
    const anioIni = inicioPeriodo('anio', ahora, 0);
    const entAnio = db.trabajos.filter(function (t) { return t.etapa === 'entregado' && new Date(t.fechaEntrega) >= anioIni; });
    h += '<div class="kpi"><span>Por cobrar (trabajos en curso)</span><b>' + esc(m(porCobrar)) + '</b><span>Saldos y abonos pendientes</span></div>' +
      '<div class="kpi"><span>Ticket promedio del año</span><b>' + esc(entAnio.length ? m(entAnio.reduce(function (s, t) { return s + (t.precioFinal || 0); }, 0) / entAnio.length) : '$0') + '</b><span>' + entAnio.length + ' trabajos entregados</span></div></div>';

    // ingresos y gastos por período
    const G = F3.gastosLista(db);
    function gasto(x, y) { return F3.sumarG(G, x, y, st.iva); }
    const cols = [];
    if (per === 'semana') for (let i = -11; i <= 0; i++) { const ini = inicioPeriodo('semana', ahora, i); cols.push({ ini: ini, et: ini.getDate() + '/' + (ini.getMonth() + 1) }); }
    else if (per === 'mes') for (let i = -11; i <= 0; i++) { const ini = inicioPeriodo('mes', ahora, i); cols.push({ ini: ini, et: MESES[ini.getMonth()] + (ini.getMonth() === 0 || i === -11 ? ' ' + String(ini.getFullYear()).slice(2) : '') }); }
    else { const y0 = Math.min.apply(null, pagos.map(function (p) { return p.f.getFullYear(); }).concat([ahora.getFullYear() - 1])); for (let y = y0; y <= ahora.getFullYear(); y++) cols.push({ ini: new Date(y, 0, 1), et: String(y) }); }
    cols.forEach(function (c) { const f = finPeriodo(per, c.ini); c.v = sumar(pagos, c.ini, f) * k; c.g = gasto(c.ini, f); });
    const max = Math.max.apply(null, cols.map(function (c) { return Math.max(c.v, c.g); }).concat([1]));
    const paso = Math.pow(10, Math.floor(Math.log10(max))), tope = Math.ceil(max / paso) * paso;
    const W = 640, H = 250, ml = 56, mb = 28, mt = 12, aw = W - ml - 8, ah = H - mb - mt, bw = aw / cols.length;
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Ingresos y gastos por ' + (per === 'anio' ? 'año' : per) + '" style="width:100%;min-width:480px;height:auto">';
    for (let i = 0; i <= 4; i++) {
      const y = mt + ah - ah * i / 4;
      svg += '<line x1="' + ml + '" x2="' + (W - 8) + '" y1="' + y + '" y2="' + y + '" stroke="#D8DBEC" stroke-width="1"/><text x="' + (ml - 6) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="#5C6285">' + esc(corto(tope * i / 4)) + '</text>';
    }
    cols.forEach(function (c, i) {
      const w = bw * 0.36, x0 = ml + i * bw + bw * 0.12, hi = ah * c.v / tope, hg = ah * c.g / tope, actual = i === cols.length - 1;
      svg += '<g><title>' + esc(c.et + ' · ingresos ' + clp(c.v) + ' · gastos ' + clp(c.g)) + '</title>' +
        '<rect x="' + x0 + '" y="' + (mt + ah - hi) + '" width="' + w + '" height="' + Math.max(hi, c.v ? 1 : 0) + '" rx="2" fill="' + (actual ? '#4B45FF' : '#0E1030') + '"/>' +
        '<rect x="' + (x0 + w + 2) + '" y="' + (mt + ah - hg) + '" width="' + w + '" height="' + Math.max(hg, c.g ? 1 : 0) + '" rx="2" fill="#E8883A"/>' +
        '<text x="' + (ml + i * bw + bw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11" fill="#5C6285">' + esc(c.et) + '</text></g>';
    });
    svg += '</svg>';
    const ini = inicioPeriodo(per, ahora, 0), fin = finPeriodo(per, ini), ant0 = inicioPeriodo(per, ahora, -1);
    const ing = sumar(pagos, ini, fin) * k, gas = gasto(ini, fin), util = ing - gas, margen = ing ? Math.round(100 * util / ing) : null;
    const utilAnt = sumar(pagos, ant0, finPeriodo(per, ant0)) * k - gasto(ant0, finPeriodo(per, ant0));
    h += '<div class="card" style="margin-bottom:16px"><div class="herr" style="margin-bottom:10px"><h3 style="margin-right:auto">Ingresos, gastos y utilidad</h3>' +
      [['semana', 'Semanal'], ['mes', 'Mensual'], ['anio', 'Anual']].map(function (x) { return '<button class="chip' + (per === x[0] ? ' act' : '') + '" data-fper="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div class="kpis kpis-res"><div class="kpi"><span>Ingresos · ' + nombres[per][0].toLowerCase() + '</span><b>' + esc(clp(ing)) + '</b><span>Lo cobrado en el período</span></div>' +
      '<div class="kpi kpi-gasto"><span>Gastos · ' + nombres[per][0].toLowerCase() + '</span><b>' + esc(clp(gas)) + '</b><span>' + (ing ? Math.round(100 * gas / ing) + '% de los ingresos' : 'Materiales, equipos y cuentas') + '</span></div>' +
      '<div class="kpi kpi-' + (util >= 0 ? 'ok' : 'pagar') + '"><span>Utilidad · ' + nombres[per][0].toLowerCase() + '</span><b>' + esc(clp(util)) + '</b><span>' + (margen === null ? 'Sin ingresos todavía' : margen + '% de los ingresos') + ' · ' + nombres[per][1].toLowerCase() + ': ' + esc(clp(utilAnt)) + '</span></div></div>' +
      '<div class="leyenda"><span><i style="background:#0E1030"></i>Ingresos</span><span><i style="background:#E8883A"></i>Gastos</span><span><i style="background:#4B45FF"></i>Ingresos del período actual, que aún no termina</span></div>' +
      '<div style="overflow-x:auto">' + svg + '</div>' +
      '<p class="mute" style="font-size:.85rem;margin-top:6px">' + (st.iva ? 'Con IVA: lo cobrado menos lo pagado en compras.' : 'Los gastos con factura se cuentan sin IVA, porque ese IVA se recupera. Boletas y otros documentos se cuentan completos.') + '</p></div>';

    // en qué se gasta
    const gp = G.filter(function (x) { return x.f >= ini && x.f < fin; }).sort(function (a, b) { return b.f - a.f; });
    const porCat = {}; gp.forEach(function (x) { porCat[x.cat] = (porCat[x.cat] || 0) + (st.iva ? x.total : x.neto); });
    const catMax = Math.max.apply(null, Object.keys(porCat).map(function (c) { return porCat[c]; }).concat([1]));
    h += '<div class="dos-col pagos-col" style="margin-bottom:16px"><div class="card"><h3>En qué se gastó · ' + esc(nombres[per][0].toLowerCase()) + '</h3>' +
      (Object.keys(porCat).length ? Object.keys(porCat).sort(function (a, b) { return porCat[b] - porCat[a]; }).map(function (c) {
        return '<div class="bf-fila"><div class="bf-txt"><span>' + esc(F3.CAT_GASTO[c] || 'Otros') + '</span><b>' + esc(clp(porCat[c])) + '</b></div><div class="barra gasto"><i style="width:' + Math.max(3, Math.round(100 * porCat[c] / catMax)) + '%"></i></div></div>';
      }).join('') : '<p class="mute">No hay gastos registrados en este período.</p>') +
      '<p class="mute" style="font-size:.85rem;margin-top:8px">Los gastos se anotan en <button class="link-btn" data-vista="materiales">Materiales y proveedores</button> y en <button class="link-btn" data-vista="compras">Compras e IVA</button>.</p></div>' +
      '<div class="card"><h3>Detalle de gastos</h3>' + (gp.length ? '<div class="tabla-wrap" style="border:0;max-height:300px;overflow:auto"><table><thead><tr><th>Fecha</th><th>Proveedor y detalle</th><th>Monto</th></tr></thead><tbody>' +
        gp.slice(0, 40).map(function (x) {
          return '<tr><td>' + fecha(x.c.fecha) + '</td><td><b>' + esc(x.c.proveedor || '—') + '</b><br><span class="mute">' + esc(x.c.concepto || '') + '</span></td><td><b>' + esc(clp(st.iva ? x.total : x.neto)) + '</b>' + (x.c.doc === 'factura' && !st.iva ? '<br><span class="mute">Factura, sin IVA</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="mute">No hay gastos registrados en este período.</p>') + '</div></div>';

    // ganancia por trabajo
    const ult = entregados(db).slice(0, 8);
    h += '<div class="card" style="margin-bottom:16px"><h3>Ganancia por trabajo</h3><p class="mute" style="margin-bottom:8px">Últimos trabajos entregados. Precio menos los materiales anotados en cada trabajo. Valores netos, sin IVA.</p>' +
      (ult.length ? '<div class="tabla-wrap" style="border:0"><table><thead><tr><th>Trabajo</th><th>Precio</th><th>Materiales</th><th>Ganancia</th><th>Margen</th></tr></thead><tbody>' + ult.map(function (x) {
        const r = F3.resultado(db, x.t), sin = !(x.t.materiales || []).length && !r.dir;
        return '<tr class="click" data-trab="' + esc(x.t.id) + '"><td><b>' + esc(x.s.folio) + '</b><br><span class="mute">' + esc(cliente(db, x.s.clienteId).nombre + ' · ' + nombreVeh(x.s)) + '</span></td><td>' + esc(clp(r.precio)) + '</td>' +
          (sin ? '<td colspan="3"><span class="tag tag-aviso">Sin materiales anotados</span> <span class="mute">Anótalos en el trabajo para ver la ganancia</span></td>' :
            '<td>' + esc(clp(r.mat + r.dir)) + '</td><td><b class="' + (r.gan >= 0 ? 'txt-ok' : 'txt-mal') + '">' + esc(clp(r.gan)) + '</b></td><td>' + (r.margen === null ? '—' : Math.round(r.margen) + '%') + '</td>') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<p class="mute">Todavía no hay trabajos entregados.</p>') + '</div>';

    // detalle de ingresos
    const det = pagos.filter(function (p) { return p.f >= ini && p.f < fin; }).sort(function (a, b) { return b.f - a.f; });
    h += '<div class="card"><h3>Pagos de ' + nombres[per][0].toLowerCase() + '</h3>' + (det.length ? '<div class="tabla-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Fecha</th><th>Folio</th><th>Cliente</th><th>Tipo</th><th>Medio</th><th>Monto</th></tr></thead><tbody>' +
      det.map(function (p) {
        const s = solicitud(db, p.folio);
        return '<tr><td>' + fecha(p.f.toISOString()) + '</td><td>' + esc(p.folio) + '</td><td>' + esc(s ? cliente(db, s.clienteId).nombre : '') + '</td><td>' + esc(F3.tipoPagoTxt(p.tipo)) + '</td><td>' + esc(F3.MEDIOS[p.medio] || '—') + '</td><td>' + esc(m(p.monto)) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="mute">No hay pagos registrados en este período.</p>') + '</div>';
    return h;
  }


  /* ---------- compras e IVA ---------- */
  const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DOCS = { factura: 'Factura', boleta: 'Boleta', otro: 'Otro' };
  function ivaIncluido(total) { return total - Math.round(total / 1.19); }
  function mesDeCompras(db) {
    if (!st.cper) st.cper = hoyYMD().slice(0, 7);
    const p = st.cper.split('-').map(Number), ini = new Date(p[0], p[1] - 1, 1), fin = new Date(p[0], p[1], 1);
    const pagos = pagosLista(db).filter(function (x) { return x.f >= ini && x.f < fin; });
    const ventaNeta = pagos.reduce(function (a, x) { return a + x.monto; }, 0);
    const compras = (db.compras || []).filter(function (c) { const f = new Date(c.fecha); return f >= ini && f < fin; }).sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
    const ivaVenta = Math.round(ventaNeta * 0.19);
    const ivaCompra = compras.filter(function (c) { return c.doc === 'factura'; }).reduce(function (a, c) { return a + ivaIncluido(c.total); }, 0);
    return { nombre: MESES_L[p[1] - 1] + ' ' + p[0], pagos: pagos, ventaNeta: ventaNeta, compras: compras, ivaVenta: ivaVenta, ivaCompra: ivaCompra, aPagar: ivaVenta - ivaCompra, totalCompras: compras.reduce(function (a, c) { return a + c.total; }, 0) };
  }
  function vistaCompras(db) {
    const m = mesDeCompras(db), favor = m.aPagar < 0;
    let h = '<header><div><h1>Compras e IVA</h1><p>Anota cada compra con su documento y mira el IVA del mes. Es una guía de control: el cierre oficial lo hace tu contador.</p></div>' + btnExcel(db, 'xCompras') + '</header>';
    h += '<div class="herr periodo"><button class="btn-sec" data-cper="-1" aria-label="Mes anterior">←</button><b class="mes-nombre">' + esc(m.nombre) + '</b><button class="btn-sec" data-cper="1" aria-label="Mes siguiente">→</button><button class="chip" data-cper="0">Este mes</button></div>';
    h += '<div class="kpis">' +
      '<div class="kpi"><span>IVA de venta (débito)</span><b>' + esc(clp(m.ivaVenta)) + '</b><span>19% de ' + esc(clp(m.ventaNeta)) + ' cobrados (neto)</span></div>' +
      '<div class="kpi"><span>IVA de compra (crédito)</span><b>' + esc(clp(m.ivaCompra)) + '</b><span>Solo las facturas dan crédito</span></div>' +
      '<div class="kpi kpi-' + (favor ? 'ok' : 'pagar') + '"><span>' + (favor ? 'Remanente a favor' : 'IVA a pagar') + '</span><b>' + esc(clp(Math.abs(m.aPagar))) + '</b><span>' + (favor ? 'Queda como crédito para el mes siguiente' : 'Venta menos compra') + '</span></div>' +
      '<div class="kpi"><span>Compras del mes</span><b>' + esc(clp(m.totalCompras)) + '</b><span>' + m.compras.length + ' documento' + (m.compras.length === 1 ? '' : 's') + ', con IVA incluido</span></div></div>';
    h += '<div class="card" style="margin-bottom:16px"><h3>Agregar una compra</h3><p class="mute" style="margin-bottom:8px">Para materiales con marca y cantidad, usa <button class="link-btn" data-vista="materiales">Materiales y proveedores</button>: así queda el historial de precios y el stock. Aquí van las demás compras, como herramientas, arriendo o cuentas.</p><div class="form-compra">' +
      '<label>Fecha<input type="date" id="cpFecha" value="' + esc(hoyYMD()) + '"></label>' +
      '<label>Proveedor<input type="text" id="cpProv" placeholder="Ej: Distribuidora de films" autocomplete="off"></label>' +
      '<label>Documento<select id="cpDoc"><option value="factura">Factura</option><option value="boleta">Boleta</option><option value="otro">Otro</option></select></label>' +
      '<label>N° (opcional)<input type="text" id="cpNum" autocomplete="off"></label>' +
      '<label class="ancho2">Qué se compró<input type="text" id="cpConc" placeholder="Ej: Rollo de PPF 1,52 m" autocomplete="off"></label>' +
      '<label>Monto total, con IVA' + inputDinero('cpMonto', 0, 'placeholder="Ej: 119.000"') + '</label>' +
      '<label>Tipo de gasto<select id="cpCat">' + Object.keys(F3.CAT_GASTO).map(function (k) { return '<option value="' + k + '">' + esc(F3.CAT_GASTO[k]) + '</option>'; }).join('') + '</select></label>' +
      '<label>Trabajo asociado (opcional)<select id="cpFolio"><option value="">Ninguno</option>' + db.trabajos.filter(function (t) { return t.etapa !== 'entregado'; }).map(function (t) { return '<option value="' + esc(t.folio) + '">' + esc(t.folio) + '</option>'; }).join('') + '</select></label>' +
      '</div><p class="error" id="cpError" role="alert" hidden></p><div class="acciones"><button class="btn" id="cpAgregar">Registrar compra</button></div></div>';
    h += '<div class="card"><h3>Compras de ' + esc(m.nombre) + '</h3>';
    if (!m.compras.length) h += '<p class="mute">No hay compras registradas en este mes. Agrega la primera con el formulario de arriba.</p>';
    else {
      h += '<div class="tabla-wrap"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th>Documento</th><th>Detalle</th><th>Neto</th><th>IVA</th><th>Total</th><th></th></tr></thead><tbody>';
      m.compras.forEach(function (c) {
        const f = c.doc === 'factura';
        h += '<tr><td>' + fecha(c.fecha) + '</td><td>' + esc(c.proveedor || '—') + '</td><td>' + esc(DOCS[c.doc] || 'Otro') + (c.numero ? ' <span class="mute">N° ' + esc(c.numero) + '</span>' : '') +
          '</td><td>' + esc(c.concepto || '') + ' <span class="tag ' + ((c.cat || 'materiales') === 'materiales' ? 'tag-est' : 'tag-ext') + '">' + esc(F3.CAT_GASTO[c.cat || 'materiales'] || 'Otros') + '</span>' + (c.folio ? ' <span class="tag tag-aviso">' + esc(c.folio) + '</span>' : '') + '</td><td>' + (f ? esc(clp(c.total - ivaIncluido(c.total))) : '—') + '</td><td>' + (f ? esc(clp(ivaIncluido(c.total))) : '<span class="mute">Sin crédito</span>') +
          '</td><td><b>' + esc(clp(c.total)) + '</b></td><td><button class="btn-sec btn-chico" data-delcompra="' + esc(c.id) + '">Quitar</button></td></tr>';
      });
      h += '</tbody></table></div>';
    }
    h += '</div>';
    return h;
  }
  function agregarCompra() {
    const err = $('cpError');
    function falla(t, id) { err.textContent = t; err.hidden = false; if (id && $(id)) $(id).focus(); }
    const f = $('cpFecha').value, prov = $('cpProv').value.trim(), conc = $('cpConc').value.trim(), monto = U.dineroNum($('cpMonto').value);
    if (!f) return falla('Elige la fecha de la compra.', 'cpFecha');
    if (!prov && !conc) return falla('Escribe el proveedor o qué compraste.', 'cpProv');
    if (!monto) return falla('Escribe el monto total del documento, con el IVA incluido.', 'cpMonto');
    const db = DB.get();
    db.compras = db.compras || [];
    db.compras.push({ id: 'k' + Date.now(), fecha: new Date(f + 'T12:00:00').toISOString(), proveedor: prov, doc: $('cpDoc').value, numero: $('cpNum').value.trim(), concepto: conc, total: monto, folio: $('cpFolio').value || '', cat: $('cpCat').value || 'otro' });
    F3.asegurarProveedor(db, prov);
    registrar(db, 'Compra registrada: ' + (prov || conc) + ' por ' + clp(monto));
    DB.save(db);
    st.cper = f.slice(0, 7);
    toast('Compra registrada'); pintar();
  }


  /* ---------- mensajes a clientes ---------- */
  function vistaMensajes(db) {
    const f = st.mfiltro || 'pend';
    const todos = (db.notificaciones || []).slice().sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
    const pend = todos.filter(function (n) { return !n.enviada.correo && !n.enviada.wa; });
    const lista = f === 'pend' ? pend : f === 'env' ? todos.filter(function (n) { return n.enviada.correo || n.enviada.wa; }) : todos;
    let h = '<header><div><h1>Mensajes a clientes</h1><p>Cada aviso ya lo ve el cliente en Mi cuenta. Aquí lo envías también por WhatsApp o correo con un clic.</p></div></header>' +
      '<div class="nota">En el prototipo el envío es manual: se abre WhatsApp o tu correo con el mensaje escrito. Con el hosting real, estos avisos saldrían solos según el canal que elige cada cliente.</div><div class="herr">';
    [['pend', 'Por enviar (' + pend.length + ')'], ['env', 'Enviados'], ['todos', 'Todos (' + todos.length + ')']].forEach(function (x) {
      h += '<button class="chip' + (f === x[0] ? ' act' : '') + '" data-mfiltro="' + x[0] + '">' + x[1] + '</button>';
    });
    h += '</div>';
    if (!lista.length) h += '<div class="card vacio">' + (f === 'pend' ? 'No hay mensajes por enviar.' : 'No hay mensajes en esta lista.') + '</div>';
    else {
      h += '<div class="tabla-wrap"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Mensaje</th><th>Canal que prefiere</th><th></th></tr></thead><tbody>';
      lista.slice(0, 60).forEach(function (n) {
        const c = cliente(db, n.clienteId);
        const canal = c.canal === 'correo' ? 'Correo' : c.canal === 'wa' ? 'WhatsApp' : 'Correo y WhatsApp';
        const okWA = !!U.telefonoWA(c.telefono), okMail = !!c.email;
        h += '<tr><td>' + fecha(n.fecha) + '<br><span class="badge b-nueva">' + esc(TIPO_MSG[n.tipo] || 'Mensaje') + '</span></td><td><b>' + esc(c.nombre) + '</b></td>' +
          '<td style="max-width:360px"><b>' + esc(n.asunto) + '</b><br><span class="mute">' + esc(n.texto.replace(/\n\nEquipo Genius.*$/, '')) + '</span></td><td>' + esc(canal) + '</td>' +
          '<td class="acc-msg"><button class="btn-sec btn-chico' + (n.enviada.wa ? ' hecho' : '') + '" data-msg-wa="' + esc(n.id) + '"' + (okWA ? '' : ' disabled title="El cliente no tiene teléfono"') + '>' + (n.enviada.wa ? '✓ ' : '') + 'WhatsApp</button> ' +
          '<button class="btn-sec btn-chico' + (n.enviada.correo ? ' hecho' : '') + '" data-msg-mail="' + esc(n.id) + '"' + (okMail ? '' : ' disabled title="El cliente no tiene correo"') + '>' + (n.enviada.correo ? '✓ ' : '') + 'Correo</button></td></tr>';
      });
      h += '</tbody></table></div>';
      if (lista.length > 60) h += '<p class="mute" style="margin-top:8px">Se muestran los 60 más recientes.</p>';
    }
    // próximas mantenciones
    const prox = Msg.mantenciones(db).filter(function (m) { return !m.vencida && m.fecha.getTime() - Date.now() < 60 * 86400000; }).slice(0, 10);
    h += '<div class="card" style="margin-top:18px"><h3>Mantenciones que se vienen (próximos 60 días)</h3>' + (prox.length ? '<table>' + prox.map(function (m) {
      return '<tr><td><b>' + esc(cliente(db, m.solicitud.clienteId).nombre) + '</b></td><td>' + esc(nombreVeh(m.solicitud)) + '</td><td>' + m.meses + ' meses</td><td>' + fecha(m.fecha.toISOString()) + '</td></tr>';
    }).join('') + '</table><p class="mute" style="margin-top:8px;font-size:.88rem">El aviso se crea solo cuando llega la fecha, para los trabajos con sellado cerámico o PPF.</p>' : '<p class="mute">No hay mantenciones en los próximos 60 días.</p>') + '</div>';
    return h;
  }

  /* ---------- documentos ---------- */
  function vistaDocs(db) {
    const docs = (db.documentos || []).filter(Boolean).sort(function (a, b) { return new Date(b.guardado) - new Date(a.guardado); });
    let h = '<header><div><h1>Documentos</h1><p>Cotizaciones y certificados en PDF con el formato de Genius</p></div><div class="acciones">' +
      '<a class="btn-sec" href="documento.html?tipo=certificado">Nuevo certificado</a><a class="btn" href="documento.html?tipo=cotizacion">Nueva cotización</a></div></header>';
    if (!docs.length) return h + '<div class="card vacio">Aún no hay documentos. Crea una cotización desde aquí, o desde el detalle de una solicitud.</div>';
    h += '<div class="tabla-wrap"><table><thead><tr><th>Número</th><th>Tipo</th><th>Cliente</th><th>Fecha</th><th></th></tr></thead><tbody>';
    docs.forEach(function (d) {
      h += '<tr><td><b>' + esc(d.numero) + '</b></td><td>' + (d.tipo === 'cotizacion' ? 'Cotización' : 'Certificado') + '</td><td>' + esc(d.datos.cliente) + '</td><td>' + fecha(d.guardado) +
        '</td><td><a class="btn-sec btn-chico" href="documento.html?id=' + encodeURIComponent(d.id) + '">Abrir</a> <button class="btn-sec btn-chico" data-deldoc="' + esc(d.id) + '">Eliminar</button></td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  /* ---------- catálogo y precios ---------- */
  function usoAlmacen() {
    let n = 0;
    try { n = JSON.stringify(DB.get()).length; } catch (e) { /* ignorar */ }
    return { n: n, pct: Math.min(100, Math.round(100 * n / 5000000)) };
  }
  function vistaCatalogo() {
    let h = '<header><div><h1>Catálogo y precios</h1><p>Los precios base son los de un hatchback. Las demás carrocerías aplican su factor.</p></div></header>' +
      '<div class="nota">Los cambios se aplican solo a cotizaciones nuevas. Las ya enviadas conservan su rango. Los valores marcados "por confirmar" son de ejemplo hasta que los socios los validen.</div>';
    const db0 = DB.get(), uso = usoAlmacen();
    h += '<details class="card" open><summary>Opciones del sistema</summary><label class="fila-check"><input type="checkbox" id="ajExcel"' + (db0.ajustes.excel ? ' checked' : '') + '> Permitir descargar clientes, finanzas y compras para Excel</label><p class="mute" style="margin-top:6px;font-size:.88rem">Si lo activan, aparece el botón "Descargar para Excel" en Clientes, Finanzas y Compras. Si no lo quieren, déjenlo apagado.</p>' +
      '<div class="acciones" style="justify-content:flex-start;margin-top:10px"><button class="btn-sec" id="btnTour2" data-tour="0">Ver el recorrido guiado</button></div></details>';
    h += '<details class="card"><summary>Respaldo de los datos</summary><p class="mute" style="margin-bottom:10px;font-size:.9rem">Todo lo que ves aquí vive en este navegador. Descarga un respaldo antes de limpiar los datos del navegador o de cambiar de computador, y restáuralo cuando lo necesites.</p>' +
      '<div class="medidor"><div class="barra"><i class="' + (uso.pct >= 70 ? 'alto' : '') + '" style="width:' + Math.max(uso.pct, 2) + '%"></i></div><span>Espacio usado: ' + (uso.n / 1e6).toFixed(1).replace('.', ',') + ' MB de unos 5 MB (' + uso.pct + '%)</span></div>' +
      (uso.pct >= 70 ? '<p class="error" style="margin:8px 0">Queda poco espacio. Descarga un respaldo y quita fotos antiguas para no perder cambios.</p>' : '') +
      '<div class="acciones" style="justify-content:flex-start;margin-top:10px"><button class="btn-sec" id="bkDescargar">Descargar respaldo</button><label class="btn-sec archivo">Restaurar un respaldo<input type="file" id="bkRestaurar" accept="application/json,.json" hidden></label></div></details>';
    const reg = (db0.auditoria || []).slice(-40).reverse();
    h += '<details class="card"><summary>Registro de cambios (' + (db0.auditoria || []).length + ')</summary>' + (reg.length ? '<ul class="reg-cambios">' + reg.map(function (x) {
      return '<li><span class="mute">' + esc(new Date(x.fecha).toLocaleString('es-CL', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })) + '</span> ' + esc(x.texto) + '</li>';
    }).join('') + '</ul><p class="mute" style="font-size:.85rem;margin-top:8px">Se muestran los últimos 40 cambios.</p>' : '<p class="mute">Todavía no hay cambios registrados. Aquí quedará quién cambió precios, estados y etapas, y cuándo.</p>') + '</details>';
    h += '<details class="card"><summary>Mensajes rápidos para avances</summary><p class="mute" style="margin-bottom:10px;font-size:.9rem">Se eligen al publicar un avance. Usa {cliente} y {vehiculo} para que se llenen solos.</p>' +
      db0.plantillasMsg.map(function (x) {
        return '<div class="pm-fila"><label>Título<input type="text" data-pm-t="' + esc(x.id) + '" value="' + esc(x.titulo) + '"></label><label>Mensaje<textarea data-pm-x="' + esc(x.id) + '" rows="2">' + esc(x.texto) + '</textarea></label><button class="btn-sec btn-chico" data-pm-del="' + esc(x.id) + '">Quitar</button></div>';
      }).join('') + '<div class="acciones"><button class="btn-sec" id="pmAdd">Agregar mensaje</button><button class="btn" id="pmGuardar">Guardar mensajes</button></div></details>';
    h += '<details class="card" open><summary>Rango mostrado al cliente y factores por carrocería</summary><div class="grid2" style="margin-bottom:12px">' +
      '<label>Rango mínimo (% del total)<input type="number" id="kMin" step="1" min="50" max="100" value="' + Math.round(D.rango.min * 100) + '"></label>' +
      '<label>Rango máximo (% del total)<input type="number" id="kMax" step="1" min="100" max="200" value="' + Math.round(D.rango.max * 100) + '"></label></div><div class="cat-grid">';
    D.carrocerias.forEach(function (c) {
      h += '<label>' + esc(c.nombre) + '<input type="number" step="0.01" min="0.5" max="3" data-fac="' + c.id + '" value="' + c.factor + '"></label>';
    });
    h += '</div></details>';
    const por = '<span class="tag tag-aviso">por confirmar</span>';
    D.servicios.forEach(function (s) {
      if (s.tipo === 'evaluacion') return;
      const pend = (s.pendientes || []);
      h += '<details class="card"><summary>' + esc(s.nombre) + '</summary><div class="cat-grid">';
      if (s.precios) {
        D.piezas.filter(function (p) { return s.precios[p.id] != null; }).forEach(function (p) {
          h += '<label>' + esc(p.nombre) + (pend.indexOf(p.id) >= 0 ? ' ' + por : '') + inputDinero('', s.precios[p.id], 'data-sp="' + s.id + '|' + p.id + '" placeholder="$"') + '</label>';
        });
      } else {
        s.niveles.forEach(function (n) {
          h += '<label>' + esc(n.nombre) + (n.pend ? ' ' + por : '') + inputDinero('', n.base, 'data-nv="' + s.id + '|' + n.id + '" placeholder="$"') + '</label>';
        });
      }
      h += '</div>';
      if (s.zonas && s.zonas.length) {
        h += '<div class="sec" style="margin-top:12px"><b>Multiplicador por zona</b><p class="mute" style="font-size:.85rem;margin:2px 0 8px">Multiplica el precio base. 1 deja el valor igual.</p><div class="cat-grid">' + s.zonas.map(function (z) {
          return '<label>' + esc(z.nombre) + '<input type="number" step="0.05" min="0.1" max="5" data-zm="' + s.id + '|' + z.id + '" value="' + z.mult + '"></label>';
        }).join('') + '</div></div>';
      }
      h += '</details>';
    });
    h += '<div class="acciones"><button class="btn-sec" id="pReset">Volver a los precios del archivo</button><button class="btn" id="pGuardar">Guardar precios</button></div>';
    return h;
  }
  function guardarPrecios() {
    const db = DB.get();
    const min = parseFloat($('kMin').value) / 100, max = parseFloat($('kMax').value) / 100;
    if (!(min > 0 && min <= 1 && max >= 1)) return toast('El rango mínimo debe ser menor o igual a 100% y el máximo mayor o igual a 100%.', true);
    const p = { rango: { min: min, max: max }, factores: {}, servicios: {} };
    let cambios = 0;
    if (Math.abs(min - D.rango.min) > 1e-9 || Math.abs(max - D.rango.max) > 1e-9) cambios++;
    function sv(id) { p.servicios[id] = p.servicios[id] || {}; return p.servicios[id]; }
    document.querySelectorAll('[data-fac]').forEach(function (i) {
      const v = parseFloat(i.value), c = D.carrocerias.find(function (x) { return x.id === i.dataset.fac; });
      if (v > 0) { p.factores[i.dataset.fac] = v; if (c && c.factor !== v) cambios++; }
    });
    document.querySelectorAll('[data-sp]').forEach(function (i) {
      const k = i.dataset.sp.split('|'), v = U.dineroNum(i.value); if (!i.value.trim()) return;
      const s = D.servicios.find(function (x) { return x.id === k[0]; });
      const o = sv(k[0]); o.precios = o.precios || {}; o.precios[k[1]] = v;
      if (s && s.precios[k[1]] !== v) cambios++;
    });
    document.querySelectorAll('[data-nv]').forEach(function (i) {
      const k = i.dataset.nv.split('|'), v = U.dineroNum(i.value); if (!i.value.trim()) return;
      const s = D.servicios.find(function (x) { return x.id === k[0]; }), n = s && s.niveles.find(function (x) { return x.id === k[1]; });
      const o = sv(k[0]); o.niveles = o.niveles || {}; o.niveles[k[1]] = v;
      if (n && n.base !== v) cambios++;
    });
    document.querySelectorAll('[data-zm]').forEach(function (i) {
      const k = i.dataset.zm.split('|'), v = parseFloat(i.value); if (!(v > 0)) return;
      const s = D.servicios.find(function (x) { return x.id === k[0]; }), z = s && s.zonas.find(function (x) { return x.id === k[1]; });
      const o = sv(k[0]); o.zonas = o.zonas || {}; o.zonas[k[1]] = v;
      if (z && z.mult !== v) cambios++;
    });
    db.precios = p;
    if (cambios) registrar(db, 'Precios actualizados (' + cambios + ' cambio' + (cambios === 1 ? '' : 's') + ')');
    DB.save(db);
    DB.aplicarPrecios();
    toast(cambios ? 'Precios guardados (' + cambios + ' cambio' + (cambios === 1 ? '' : 's') + ')' : 'Precios guardados. No hubo cambios.');
  }
  function descargarRespaldo() {
    const json = JSON.stringify(DB.get());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = 'genius-respaldo-' + hoyYMD() + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Respaldo descargado');
  }
  function restaurarRespaldo(archivo) {
    const r = new FileReader();
    r.onload = function () {
      let d = null;
      try { d = JSON.parse(r.result); } catch (e) { /* se valida abajo */ }
      if (!d || !Array.isArray(d.clientes) || !Array.isArray(d.solicitudes) || !Array.isArray(d.trabajos)) return toast('Ese archivo no es un respaldo de Genius. Elige uno descargado desde aquí.', true);
      if (!confirm('Se reemplazarán todos los datos de este navegador por los del respaldo (' + d.clientes.length + ' clientes, ' + d.solicitudes.length + ' cotizaciones). ¿Continuar?')) return;
      registrar(d, 'Respaldo restaurado desde un archivo');
      if (!DB.save(d)) return toast('No hay espacio en el navegador para restaurar ese respaldo.', true);
      location.reload();
    };
    r.readAsText(archivo);
  }

  /* ---------- pintar ---------- */
  let vistaPrev = null, flipAntes = null, tokenModal = 0;
  const reducir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function capturarTarjetas() {
    const m = {};
    document.querySelectorAll('.tarjeta[data-trab]').forEach(function (el) { m[el.dataset.trab] = el.getBoundingClientRect(); });
    return m;
  }
  function aplicarFlip(antes) {
    if (!antes || reducir) return;
    document.querySelectorAll('.tarjeta[data-trab]').forEach(function (el) {
      const a = antes[el.dataset.trab]; if (!a || !el.animate) return;
      const b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) return;
      el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' });
    });
  }
  function pintar() {
    const db = DB.get();
    lateral(db);
    const v = st.vista;
    const vistaEl = $('vista');
    if (vistaPrev !== v) {
      vistaEl.classList.remove('entra'); void vistaEl.offsetWidth;
      if (!reducir && vistaPrev !== null) vistaEl.classList.add('entra');
      else if (!reducir) vistaEl.classList.add('entra');
      vistaPrev = v;
    } else vistaEl.classList.remove('entra');
    vistaEl.innerHTML = v === 'panel' ? vistaPanel(db) : v === 'cotizaciones' ? vistaCot(db) : v === 'clientes' ? vistaClientes(db) : v === 'trabajos' ? vistaTrabajos(db) : v === 'documentos' ? vistaDocs(db) : v === 'historial' ? vistaHistorial(db) : v === 'finanzas' ? vistaFinanzas(db) : v === 'mensajes' ? vistaMensajes(db) : v === 'compras' ? vistaCompras(db) : F3.vistas[v] ? F3.vistas[v](db) : vistaCatalogo();
    const f = flipAntes; flipAntes = null; aplicarFlip(f);
  }
  function abrirModal(html) {
    tokenModal++;
    $('modalCaja').innerHTML = html;
    const m = $('modal'); m.classList.remove('saliendo');
    if (m.hidden) { m.hidden = false; m.classList.remove('abre'); void m.offsetWidth; if (!reducir) m.classList.add('abre'); }
    const f = $('modalCaja').querySelector('input, select, textarea, button');
    if (f) f.focus();
  }
  function cerrarModal() {
    const m = $('modal'); if (m.hidden) return;
    const mi = ++tokenModal;
    const fin = function () { if (mi !== tokenModal) return; m.hidden = true; m.classList.remove('saliendo', 'abre'); $('modalCaja').innerHTML = ''; };
    if (reducir) return fin();
    m.classList.add('saliendo'); setTimeout(fin, 190);
  }

  /* ---------- eventos ---------- */
  document.addEventListener('click', function (e) {
    const t = e.target;
    const q = function (sel) { return t.closest(sel); };
    if (q('[data-cerrar]')) return cerrarModal();
    if (t === $('modal')) return cerrarModal();
    let el;
    if ((el = q('[data-vista]'))) { st.vista = el.dataset.vista; return pintar(); }
    if (q('#btnSalir')) { try { sessionStorage.removeItem('genius_admin'); } catch (x) { /* ignorar */ } return iniciar(); }
    if (q('#btnNueva') || q('[data-abrir-nueva]')) return abrirModal(modalBuscarCli(DB.get()));
    if (q('#btnTour')) return abrirTour(0);
    if ((el = q('[data-tour]'))) return abrirTour(parseInt(el.dataset.tour, 10));
    if ((el = q('[data-ir]'))) {
      const p = el.dataset.ir.split('|'), ancla = p[1] && p[1].charAt(0) === '#';
      st.vista = p[0]; if (p[1] && !ancla) st.filtro = p[1];
      pintar();
      if (ancla) { const n = document.querySelector(p[1]); if (n) n.scrollIntoView({ behavior: reducir ? 'auto' : 'smooth', block: 'center' }); }
      return;
    }
    if ((el = q('[data-cper]'))) {
      const d = parseInt(el.dataset.cper, 10), hoy = hoyYMD().slice(0, 7);
      if (d === 0) st.cper = hoy;
      else { const pp = (st.cper || hoy).split('-').map(Number), x = new Date(pp[0], pp[1] - 1 + d, 1); st.cper = x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); }
      return pintar();
    }
    if (q('#cpAgregar')) return agregarCompra();
    if ((el = q('[data-delcompra]'))) {
      if (confirm('¿Quitar esta compra del registro?')) {
        const db = DB.get(), c = db.compras.find(function (x) { return x.id === el.dataset.delcompra; });
        db.compras = db.compras.filter(function (x) { return x.id !== el.dataset.delcompra; });
        registrar(db, 'Compra quitada: ' + (c ? (c.proveedor || c.concepto) + ' por ' + clp(c.total) : ''));
        DB.save(db); toast('Compra quitada'); pintar();
      }
      return;
    }
    if (q('#xCompras')) {
      const m = mesDeCompras(DB.get()), rows = [['Fecha', 'Proveedor', 'Documento', 'N°', 'Detalle', 'Neto', 'IVA crédito', 'Total']];
      m.compras.forEach(function (c) {
        const f = c.doc === 'factura';
        rows.push([new Date(c.fecha).toLocaleDateString('es-CL'), c.proveedor, DOCS[c.doc] || 'Otro', c.numero, c.concepto, f ? c.total - ivaIncluido(c.total) : c.total, f ? ivaIncluido(c.total) : 0, c.total]);
      });
      rows.push([], ['IVA de venta', m.ivaVenta], ['IVA de compra', m.ivaCompra], [m.aPagar < 0 ? 'Remanente a favor' : 'IVA a pagar', Math.abs(m.aPagar)]);
      descargarCSV('compras-iva-' + st.cper + '.csv', rows); return;
    }
    if (q('#bkDescargar')) return descargarRespaldo();
    if ((el = q('[data-nuevacot]'))) { location.href = 'index.html?socio=' + encodeURIComponent(el.dataset.nuevacot); return; }
    if ((el = q('[data-nuevocli]'))) return abrirModal(modalNuevoCli(el.dataset.nuevocli));
    if (q('#ncGuardarCot')) return crearCliente(true);
    if (q('#ncGuardar')) return crearCliente(false);
    if ((el = q('[data-medio]'))) {
      const s = solicitud(DB.get(), el.dataset.medio); let n = 0;
      s.items.forEach(function (i, idx) {
        const inp = document.querySelector('[data-fin="' + idx + '"]');
        if (inp && !i.evaluacion && !U.dineroNum(inp.value)) { inp.value = U.dineroTxt(Math.round((i.min + i.max) / 2 / 1000) * 1000); n++; }
      });
      totalVivo();
      toast(n ? 'Se completaron ' + n + ' línea' + (n > 1 ? 's' : '') + ' con el punto medio. Revisa y ajusta.' : 'No quedan líneas vacías con rango para completar.', !n);
      return;
    }
    if ((el = q('[data-rr]'))) {
      const db = DB.get(), s = solicitud(db, el.dataset.rr), c = cliente(db, s.clienteId), r = RESP_RAPIDAS[parseInt($('rrSel').value, 10)];
      const txt = Msg.rellenar(r[1], c, nombreVeh(s)).replace(/\{folio\}/g, s.folio).replace(/\{abono\}/g, clp(D.abonoReserva));
      window.open(Msg.linkWA(c, txt + Msg.firma), '_blank', 'noopener');
      s.historial.push({ fecha: ahoraSolo(), texto: 'Mensaje rápido por WhatsApp: ' + r[0] });
      DB.save(db); toast('Se abrió WhatsApp con el mensaje listo'); return;
    }
    if ((el = q('[data-dup]'))) {
      const db = DB.get(), s = solicitud(db, el.dataset.dup), folio = DB.siguienteFolio(db), ahora = ahoraSolo();
      const copia = JSON.parse(JSON.stringify(s));
      Object.assign(copia, { folio: folio, fecha: ahora, estado: 'en_revision', precioFinal: null, motivoAjuste: '', creadaPor: 'socio', aceptoTerminos: null,
        llegada: { fotos: [], notas: '', fecha: null }, historial: [{ fecha: ahora, texto: 'Copia de ' + s.folio }] });
      copia.items.forEach(function (i) { i.final = null; });
      db.solicitudes.push(copia);
      registrar(db, folio + ': copia de ' + s.folio);
      DB.save(db); st.vista = 'cotizaciones'; st.filtro = 'todas';
      toast('Copia creada: ' + folio + '. Ajusta los valores y el cliente si hace falta.');
      abrirModal(modalSol(db, folio)); pintar(); return;
    }
    if ((el = q('[data-llquitar]')) || (el = q('[data-slquitar]'))) {
      const pref = el.hasAttribute('data-llquitar') ? 'll' : 'sl', idx = parseInt(pref === 'll' ? el.dataset.llquitar : el.dataset.slquitar, 10);
      const inp = $(pref + 'Fotos'), db = DB.get(), obj = inp && objFotos(db, pref, inp.dataset.owner);
      if (!obj) return;
      obj.fotos.splice(idx, 1); DB.save(db); pintarFotos(pref, obj); return;
    }
    if (q('#btnReset')) { if (confirm('Se borrarán los cambios y volverán los datos de ejemplo. ¿Continuar?')) { DB.reset(); location.reload(); } return; }
    if ((el = q('[data-deldoc]'))) {
      if (confirm('¿Eliminar este documento guardado?')) {
        const db = DB.get(); db.documentos = (db.documentos || []).filter(function (d) { return d && d.id !== el.dataset.deldoc; }); DB.save(db); pintar();
      }
      return;
    }
    if ((el = q('[data-hanio]'))) { st.hanio = el.dataset.hanio; return pintar(); }
    if ((el = q('[data-fper]'))) { st.fper = el.dataset.fper; return pintar(); }
    if ((el = q('[data-delav]'))) {
      const p = el.dataset.delav.split('|'), db = DB.get(), tr = db.trabajos.find(function (x) { return x.id === p[0]; });
      tr.actualizaciones = tr.actualizaciones.filter(function (u) { return u.id !== p[1]; });
      DB.save(db); return abrirModal(modalTrab(db, p[0]));
    }
    if ((el = q('#avPublicar'))) {
      const id = el.dataset.id, texto = $('avTexto').value.trim(), files = $('avFotos').files;
      if (!texto && !files.length) return toast('Escribe un mensaje o elige al menos una foto.', true);
      el.disabled = true; el.textContent = 'Publicando…';
      C.comprimirVarias(files, 6).then(function (fotos) {
        const db = DB.get(), tr = db.trabajos.find(function (x) { return x.id === id; });
        tr.actualizaciones = tr.actualizaciones || [];
        tr.actualizaciones.push({ id: 'a' + Date.now(), fecha: new Date().toISOString(), texto: texto || 'Nuevas fotos de tu vehículo.', fotos: fotos, etapa: tr.etapa });
        if (!DB.save(db)) {
          tr.actualizaciones.pop();
          el.disabled = false; el.textContent = 'Publicar avance';
          return toast('No hay espacio para guardar esas fotos en el prototipo. Prueba con menos.', true);
        }
        notificar(db, tr, 'avance', 'Nuevo avance de tu ' + nombreVeh(solicitud(db, tr.folio)), (texto || 'Subimos nuevas fotos de tu vehículo.') + (fotos.length ? ' (' + fotos.length + ' foto' + (fotos.length > 1 ? 's' : '') + ' en Mi cuenta)' : ''));
        DB.save(db);
        toast('Avance publicado: el cliente ya lo puede ver');
        abrirModal(modalTrab(db, id));
      });
      return;
    }
    if ((el = q('[data-mfiltro]'))) { st.mfiltro = el.dataset.mfiltro; return pintar(); }
    if ((el = q('[data-msg-wa]')) || (el = q('[data-msg-mail]'))) {
      const wa = el.hasAttribute('data-msg-wa'), id = wa ? el.dataset.msgWa : el.dataset.msgMail;
      const db = DB.get(), n = db.notificaciones.find(function (x) { return x.id === id; }); if (!n) return;
      const c = cliente(db, n.clienteId);
      window.open(wa ? Msg.linkWA(c, n.texto) : Msg.linkCorreo(c, n.asunto, n.texto), wa ? '_blank' : '_self', 'noopener');
      n.enviada[wa ? 'wa' : 'correo'] = true; DB.save(db);
      toast('Mensaje marcado como enviado por ' + (wa ? 'WhatsApp' : 'correo'));
      return pintar();
    }
    if ((el = q('[data-cobro]'))) {
      const p = el.dataset.cobro.split('|'), db = DB.get(), tr = db.trabajos.find(function (x) { return x.id === p[0]; }); if (!tr) return;
      const sol = solicitud(db, tr.folio), c = cliente(db, sol.clienteId), tipo = p[1] === 'abono' ? 'abono' : 'saldo';
      notificar(db, tr, 'cobro', (tipo === 'abono' ? 'Abono' : 'Saldo') + ' pendiente de tu ' + nombreVeh(sol),
        'Hola ' + c.nombre.split(' ')[0] + ', te recordamos que está pendiente el ' + tipo + ' de ' + clp(montoCobro(tr, tipo)) + ' + IVA por el trabajo de tu ' + nombreVeh(sol) + ' (' + tr.folio + '). Si ya lo pagaste, avísanos y lo registramos. Gracias.');
      tr.cobros = tr.cobros || []; tr.cobros.push({ fecha: new Date().toISOString(), tipo: tipo });
      DB.save(db); toast('Recordatorio creado. Envíalo desde Mensajes.'); st.mfiltro = 'pend';
      if (!$('modal').hidden) abrirModal(modalTrab(db, tr.id));
      return pintar();
    }
    if (q('#xClientes')) {
      const db = DB.get();
      descargarCSV('clientes-genius.csv', [['Nombre', 'RUT', 'Teléfono', 'Correo', 'Origen', 'Cotizaciones', 'Trabajos']].concat(db.clientes.map(function (c) {
        const sols = db.solicitudes.filter(function (x) { return x.clienteId === c.id; });
        return [c.nombre, c.rut ? U.rutFormato(c.rut) : '', c.telefono, c.email, c.origen, sols.length, db.trabajos.filter(function (t) { return sols.some(function (x) { return x.folio === t.folio; }); }).length];
      })));
      return;
    }
    if (q('#xFinanzas')) {
      const db = DB.get(), rows = [['Fecha', 'Folio', 'Cliente', 'Tipo', 'Medio de pago', 'Monto neto', 'IVA 19%', 'Total con IVA']];
      pagosLista(db).sort(function (a, b) { return a.f - b.f; }).forEach(function (p) {
        const sol = solicitud(db, p.folio);
        rows.push([p.f.toLocaleDateString('es-CL'), p.folio, sol ? cliente(db, sol.clienteId).nombre : '', F3.tipoPagoTxt(p.tipo), F3.MEDIOS[p.medio] || '', Math.round(p.monto), Math.round(p.monto * 0.19), Math.round(p.monto * 1.19)]);
      });
      rows.push([], ['Gastos'], ['Fecha', 'Proveedor', 'Detalle', 'Tipo de gasto', 'Documento', 'Monto neto (sin IVA si hay factura)', 'Total pagado']);
      F3.gastosLista(db).sort(function (a, b) { return a.f - b.f; }).forEach(function (g) { rows.push([g.f.toLocaleDateString('es-CL'), g.c.proveedor, g.c.concepto, F3.CAT_GASTO[g.cat] || 'Otros', DOCS[g.c.doc] || 'Otro', Math.round(g.neto), Math.round(g.total)]); });
      descargarCSV('finanzas-genius.csv', rows); return;
    }
    if (q('#pmAdd')) { const db = DB.get(); db.plantillasMsg.push({ id: 'pm' + Date.now(), titulo: 'Nuevo mensaje', texto: 'Hola {cliente}, ' }); DB.save(db); return pintar(); }
    if ((el = q('[data-pm-del]'))) { const db = DB.get(); db.plantillasMsg = db.plantillasMsg.filter(function (x) { return x.id !== el.dataset.pmDel; }); DB.save(db); return pintar(); }
    if (q('#pmGuardar')) {
      const db = DB.get();
      db.plantillasMsg.forEach(function (x) {
        const t = document.querySelector('[data-pm-t="' + x.id + '"]'), tx = document.querySelector('[data-pm-x="' + x.id + '"]');
        if (t) x.titulo = t.value.trim() || 'Mensaje'; if (tx) x.texto = tx.value.trim();
      });
      DB.save(db); toast('Mensajes guardados'); return;
    }
    if ((el = q('[data-filtro]'))) { st.filtro = el.dataset.filtro; return pintar(); }
    if ((el = q('[data-mover]'))) { e.stopPropagation(); return mover(el.dataset.mover, parseInt(el.dataset.dir, 10)); }
    if ((el = q('[data-sol]'))) return abrirModal(modalSol(DB.get(), el.dataset.sol));
    if ((el = q('[data-cli]'))) return abrirModal(modalCli(DB.get(), el.dataset.cli));
    if ((el = q('[data-trab]'))) return abrirModal(modalTrab(DB.get(), el.dataset.trab));
    if ((el = q('#mGuardar'))) return guardarSol(el.dataset.folio);
    if (q('#pGuardar')) return guardarPrecios();
    if (q('#pReset')) {
      if (confirm('Se quitarán los precios guardados y se usarán los del archivo datos.js. ¿Continuar?')) {
        const db = DB.get(); db.precios = null; DB.save(db); location.reload();
      }
      return;
    }
    if ((el = q('#cGuardar'))) {
      const db = DB.get(), c = db.clientes.find(function (x) { return x.id === el.dataset.id; }), err = $('cError');
      const nombre = $('cNombre').value.trim(), tel = $('cTel').value.trim(), mail = $('cMail').value.trim();
      const falla = function (t) { err.textContent = t; err.hidden = false; };
      if (nombre.length < 3) return falla('El nombre no puede quedar vacío.');
      if (tel.replace(/\D/g, '').length < 8) return falla('Escribe un teléfono con al menos 8 dígitos.');
      if (mail && !/^\S+@\S+\.\S+$/.test(mail)) return falla('El correo no parece válido. Revísalo o déjalo en blanco.');
      c.nombre = nombre; c.telefono = tel; c.email = mail; c.origen = $('cOrigen').value; c.notas = $('cNotas').value.trim();
      registrar(db, 'Cliente actualizado: ' + nombre);
      DB.save(db); cerrarModal(); toast('Cliente guardado'); return pintar();
    }
    if ((el = q('#tGuardar'))) {
      const db = DB.get(), tr = db.trabajos.find(function (x) { return x.id === el.dataset.id; });
      const prev = { lugar: tr.lugar, ab: tr.abonoPagado, sa: tr.saldoPagado };
      tr.abonoPct = parseInt($('tPct').value, 10);
      tr.abonoPagado = $('tAbono').checked; tr.materialesPedidos = $('tMat').checked;
      tr.apoyoExterno = $('tApoyo').checked; tr.apoyoDetalle = $('tApoyoDet').value.trim();
      tr.saldoPagado = $('tSaldo').checked; tr.notas = $('tNotas').value.trim();
      tr.checklist = CHECK.map(function (x, i) { return $('tCk' + i).checked; });
      syncPagos(tr);
      tr.lugar = $('tLugar').value; tr.lugarDetalle = $('tLugarDet').value.trim();
      tr.salida = tr.salida || { fotos: [], notas: '', fecha: null }; tr.salida.notas = $('slNotas').value.trim();
      const solT = solicitud(db, tr.folio);
      if (solT && $('llNotas')) { solT.llegada = solT.llegada || { fotos: [], notas: '', fecha: null }; solT.llegada.notas = $('llNotas').value.trim(); }
      if (prev.lugar !== tr.lugar) registrar(db, tr.folio + ': ahora se hace en ' + (tr.lugar === 'externo' ? 'externo' : 'Estudio Genius'));
      if (prev.ab !== tr.abonoPagado) registrar(db, tr.folio + ': abono ' + (tr.abonoPagado ? 'pagado' : 'sin pagar'));
      if (prev.sa !== tr.saldoPagado) registrar(db, tr.folio + ': saldo ' + (tr.saldoPagado ? 'pagado' : 'sin pagar'));
      const nuevaFest = $('tFest').value || null;
      if (nuevaFest !== (tr.fechaEstimada || null)) {
        tr.fechaEstimada = nuevaFest;
        if (nuevaFest) {
          const d = nuevaFest.split('-');
          notificar(db, tr, 'fecha', 'Fecha estimada de entrega de tu ' + nombreVeh(solicitud(db, tr.folio)), 'La fecha estimada de entrega de tu vehículo es el ' + d[2] + '-' + d[1] + '-' + d[0] + '. Si algo cambia, te avisamos.');
        }
      }
      DB.save(db); cerrarModal(); toast('Trabajo ' + tr.folio + ' guardado'); return pintar();
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'chkIva') { st.iva = e.target.checked; pintar(); }
    if (e.target.id === 'ajExcel') { const db = DB.get(); db.ajustes.excel = e.target.checked; DB.save(db); toast(e.target.checked ? 'Descarga para Excel activada' : 'Descarga para Excel desactivada'); }
    if (e.target.id === 'avPlantilla' && e.target.value) {
      const db = DB.get(), pl = db.plantillasMsg.find(function (x) { return x.id === e.target.value; });
      const idT = (document.querySelector('#avPublicar') || {}).dataset;
      const tr = idT && db.trabajos.find(function (x) { return x.id === idT.id; });
      const sol = tr && solicitud(db, tr.folio);
      if (pl) $('avTexto').value = Msg.rellenar(pl.texto, sol ? cliente(db, sol.clienteId) : null, nombreVeh(sol));
      e.target.value = '';
    }
    if (e.target.id === 'avFotos') {
      C.comprimirVarias(e.target.files, 6).then(function (u) { $('avPrev').innerHTML = C.miniaturas(u); });
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'buscarH') { st.hq = e.target.value; $('tablaH').innerHTML = filasHist(DB.get()); }
    if (e.target.id === 'buscar') {
      st.busqueda = e.target.value;
      $('tabla').innerHTML = filasCot(DB.get());   // solo la tabla, para no perder el foco
    }
  });

  /* ---------- buscador global ---------- */
  function resultadosBusqueda(db, q) {
    q = q.trim().toLowerCase(); if (q.length < 2) return [];
    const dig = q.replace(/[^0-9k]/g, '');
    const out = [];
    db.clientes.forEach(function (c) {
      const txt = (c.nombre + ' ' + (c.email || '')).toLowerCase();
      const rutOk = dig.length >= 3 && (c.rut || '').toLowerCase().replace(/[^0-9k]/g, '').indexOf(dig) >= 0;
      const telOk = dig.length >= 4 && (c.telefono || '').replace(/\D/g, '').indexOf(dig) >= 0;
      const patOk = (c.vehiculos || []).some(function (v) { return (v.patente || '').toLowerCase().indexOf(q) >= 0; });
      if (txt.indexOf(q) >= 0 || rutOk || telOk || patOk) out.push({ k: 'cli', id: c.id, t: c.nombre, d: 'Cliente' + (c.rut ? ' · ' + U.rutFormato(c.rut) : '') });
    });
    db.solicitudes.forEach(function (sol) {
      const c = cliente(db, sol.clienteId);
      const txt = (sol.folio + ' ' + sol.vehiculo.marca + ' ' + sol.vehiculo.modelo + ' ' + (sol.vehiculo.patente || '') + ' ' + c.nombre).toLowerCase();
      if (txt.indexOf(q) >= 0) out.push({ k: 'sol', id: sol.folio, t: sol.folio + ' · ' + nombreVeh(sol) + (sol.vehiculo.patente ? ' · ' + sol.vehiculo.patente : ''), d: 'Cotización · ' + c.nombre + ' · ' + nombreEstado(sol.estado) });
    });
    return out.slice(0, 8);
  }
  function pintarBusqueda() {
    const box = $('gbRes'), inp = $('gb'); if (!box || !inp) return;
    const r = resultadosBusqueda(DB.get(), inp.value);
    if (inp.value.trim().length < 2) { box.hidden = true; return; }
    box.innerHTML = r.length ? r.map(function (x) {
      return '<button type="button" class="gb-item" ' + (x.k === 'cli' ? 'data-cli' : 'data-sol') + '="' + esc(x.id) + '"><b>' + esc(x.t) + '</b><span>' + esc(x.d) + '</span></button>';
    }).join('') : '<div class="gb-vacio">No encontramos nada. Prueba con el nombre, el RUT, el folio o la patente.</div>';
    box.hidden = false;
  }
  document.addEventListener('input', function (e) { if (e.target.id === 'gb') pintarBusqueda(); });
  document.addEventListener('click', function (e) {
    const box = $('gbRes'); if (!box) return;
    if (e.target.closest('.gb-item')) { box.hidden = true; $('gb').value = ''; return; }
    if (!e.target.closest('.gbusca')) box.hidden = true;
  });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !$('app').hidden) { e.preventDefault(); $('gb').focus(); $('gb').select(); }
    else if (e.key === 'Escape' && document.activeElement === $('gb')) { $('gb').value = ''; $('gbRes').hidden = true; $('gb').blur(); }
    else if (e.key === 'Enter' && document.activeElement === $('gb')) { const b = document.querySelector('#gbRes .gb-item'); if (b) b.click(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('modal').hidden && document.activeElement !== $('gb')) cerrarModal(); });
  /* ---------- fotos de llegada y de entrega ---------- */
  function objFotos(db, pref, owner) {
    if (pref === 'll') { const s = solicitud(db, owner); return s ? (s.llegada = s.llegada || { fotos: [], notas: '', fecha: null }) : null; }
    const t = trabajo(db, owner); return t ? (t.salida = t.salida || { fotos: [], notas: '', fecha: null }) : null;
  }
  function pintarFotos(pref, obj) { const g = $(pref + 'Grid'); if (g) g.innerHTML = fotosQuitables(obj.fotos, 'data-' + pref + 'quitar'); }
  function subirFotos(inp) {
    const pref = inp.id.slice(0, 2), owner = inp.dataset.owner;
    if (!inp.files.length) return;
    C.comprimirVarias(inp.files, 6).then(function (fotos) {
      const db = DB.get(), obj = objFotos(db, pref, owner);
      if (!obj || !fotos.length) return toast('No se pudo leer esa imagen. Prueba con otra foto.', true);
      const antes = obj.fotos.slice(), fAntes = obj.fecha;
      obj.fotos = obj.fotos.concat(fotos).slice(0, 12); obj.fecha = ahoraSolo();
      if (!DB.save(db)) {
        obj.fotos = antes; obj.fecha = fAntes; DB.save(db);
        return toast('No hay espacio para guardar esas fotos en el prototipo. Descarga un respaldo y quita fotos antiguas.', true);
      }
      registrar(db, (pref === 'sl' ? (trabajo(db, owner) || {}).folio : owner) + ': ' + fotos.length + ' foto' + (fotos.length > 1 ? 's' : '') + (pref === 'll' ? ' de llegada' : ' de entrega'));
      DB.save(db); pintarFotos(pref, obj); inp.value = '';
      toast(fotos.length + ' foto' + (fotos.length > 1 ? 's guardadas' : ' guardada'));
    });
  }

  /* ---------- eventos nuevos ---------- */
  document.addEventListener('change', function (e) {
    const t = e.target;
    if (t.id === 'ordenCot') { st.orden = t.value; return pintar(); }
    if (t.id === 'llFotos' || t.id === 'slFotos') return subirFotos(t);
    if (t.id === 'bkRestaurar' && t.files[0]) { restaurarRespaldo(t.files[0]); t.value = ''; }
  });
  document.addEventListener('input', function (e) {
    const t = e.target;
    if (t.id === 'buscarCli') { st.cq = t.value; $('tablaCli').innerHTML = filasCli(DB.get()); }
    if (t.id === 'bcQ') $('bcRes').innerHTML = listaBuscarCli(DB.get(), t.value);
    if (t.hasAttribute && t.hasAttribute('data-fin')) totalVivo();
  });

  // arrastrar tarjetas entre etapas
  let arrastrando = null;
  document.addEventListener('dragstart', function (e) {
    const c = e.target.closest && e.target.closest('.tarjeta[data-trab]'); if (!c) return;
    arrastrando = c.dataset.trab;
    try { e.dataTransfer.setData('text/plain', arrastrando); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* ignorar */ }
    setTimeout(function () { c.classList.add('arrastrando'); }, 0);
  });
  document.addEventListener('dragend', function () {
    arrastrando = null;
    document.querySelectorAll('.arrastrando, .col.sobre').forEach(function (n) { n.classList.remove('arrastrando', 'sobre'); });
  });
  document.addEventListener('dragover', function (e) {
    const col = arrastrando && e.target.closest && e.target.closest('.col[data-etapa]'); if (!col) return;
    e.preventDefault(); col.classList.add('sobre');
  });
  document.addEventListener('dragleave', function (e) {
    const col = e.target.closest && e.target.closest('.col[data-etapa]');
    if (col && !col.contains(e.relatedTarget)) col.classList.remove('sobre');
  });
  document.addEventListener('drop', function (e) {
    const col = arrastrando && e.target.closest && e.target.closest('.col[data-etapa]'); if (!col) return;
    e.preventDefault(); const id = arrastrando; arrastrando = null;
    document.querySelectorAll('.col.sobre').forEach(function (n) { n.classList.remove('sobre'); });
    moverA(id, col.dataset.etapa);
  });

  // atajos del teclado (no se activan mientras se escribe)
  document.addEventListener('keydown', function (e) {
    if ($('app').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if (!$('modal').hidden) return;
    const k = e.key;
    if (k === 'n' || k === 'N') { e.preventDefault(); abrirModal(modalBuscarCli(DB.get())); }
    else if (k === '?') { e.preventDefault(); abrirTour(TOUR.length - 1); }
    else if (/^[0-9]$/.test(k)) { const v = VISTAS[k === '0' ? 9 : parseInt(k, 10) - 1]; if (v) { st.vista = v; pintar(); } }
  });

  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('loginPass').value.trim().toLowerCase() === CLAVE) {
      try { sessionStorage.setItem('genius_admin', '1'); } catch (x) { /* ignorar */ }
      iniciar();
    } else { $('loginError').hidden = false; }
  });

  F3.init({
    st: st, pintar: pintar, toast: toast, abrirModal: abrirModal, cerrarModal: cerrarModal, modalTrab: modalTrab, solicitud: solicitud, cliente: cliente,
    nombreVeh: nombreVeh, nombreEtapa: nombreEtapa, registrar: registrar, inputDinero: inputDinero, btnExcel: btnExcel, descargarCSV: descargarCSV,
    hoyYMD: hoyYMD, MESES_L: MESES_L, DOCS: DOCS, Msg: Msg
  });
  DB.aplicarPrecios();
  iniciar();
})();
