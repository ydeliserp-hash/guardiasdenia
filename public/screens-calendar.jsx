/* ============================================================
   Calendario — vista mensual + celda diagonal de 2 residentes
   ============================================================ */

/* one day cell: 0, 1 or 2 residents, with the chosen treatment */
const DOW_FULL = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

function DayCell({ day, ids, dow, isToday, treatment, onClick, movible, elegido }) {
  const we = dow >= 4; // Vie/Sáb/Dom
  const desconocido = (id) => ({ id, nombre: 'Residente', ini: '·', color: null, anio: '' });
  // históricos/sin color: la celda es gris del tema → iniciales con texto del tema
  const tinta = (u) => (GD.conColor(u) ? undefined : { color: 'var(--text-muted)' });
  const ua = ids[0] ? (GD.byId[ids[0]] || desconocido(ids[0])) : null;
  const ub = ids[1] ? (GD.byId[ids[1]] || desconocido(ids[1])) : null;
  const cls = ['cell'];
  if (we) cls.push('we');
  if (ub && treatment === 'fichas') cls.push('fichas-mode');
  if (ua && !GD.conColor(ua)) cls.push('ghost-top'); // histórico sin color bajo el número
  if (isToday) cls.push('today');
  if (!ua) cls.push('empty-day');
  if (movible) cls.push('movible');
  if (elegido) cls.push('elegido');

  return (
    <button className={cls.join(' ')} onClick={onClick} data-dia={day}>
      <span className="daynum">{day}</span>

      {/* single resident */}
      {ua && !ub && (
        <div className="fill-1" data-uid={ua.id} style={{ background: GD.pastel(ua) }}>
          <span className="ini" style={tinta(ua)}>{ua.ini}</span>
        </div>
      )}

      {/* two residents — diagonal / seam split */}
      {ua && ub && (treatment === 'diagonal' || treatment === 'seam') && (<>
        <div className="tri tri-a" data-uid={ua.id} style={{ background: GD.pastel(ua) }} />
        <div className="tri tri-b" data-uid={ub.id} style={{ background: GD.pastel(ub) }} />
        {treatment === 'seam' && <div className="seam" style={{ transform: 'rotate(45deg)' }} />}
        <span className="tri-ini a" data-uid={ua.id} style={tinta(ua)}>{ua.ini}</span>
        <span className="tri-ini b" data-uid={ub.id} style={tinta(ub)}>{ub.ini}</span>
      </>)}

      {/* two residents — cuadros (horizontal halves) */}
      {ua && ub && treatment === 'split' && (<>
        <div className="half half-top" data-uid={ua.id} style={{ background: GD.pastel(ua) }}><span style={tinta(ua)}>{ua.ini}</span></div>
        <div className="half half-bot" data-uid={ub.id} style={{ background: GD.pastel(ub) }}><span style={tinta(ub)}>{ub.ini}</span></div>
      </>)}

      {/* two residents — fichas: recuadros delimitados apilados */}
      {ua && ub && treatment === 'fichas' && (<>
        <div className="ficha ficha-top" data-uid={ua.id} style={{ background: GD.pastel(ua), ...(tinta(ua) || {}) }}>{ua.ini}</div>
        <div className="ficha ficha-bot" data-uid={ub.id} style={{ background: GD.pastel(ub), ...(tinta(ub) || {}) }}>{ub.ini}</div>
      </>)}
    </button>
  );
}

function CalendarScreen() {
  const { calTreatment, schedule, isStaff, editMode, setEditMode, published, setPublished,
          setReqSeed, go, showToast, setSchedule, current, calY, calM, loadMonth, historial } = useApp();
  const [y, setY] = useState(calY);
  const [m, setM] = useState(calM); // 0-indexed
  const [open, setOpen] = useState(null); // day number
  const [assignOpen, setAssignOpen] = useState(null);
  const [confirmVaciar, setConfirmVaciar] = useState(false);
  const [vaciando, setVaciando] = useState(false);
  const [confirmCambio, setConfirmCambio] = useState(null); // arrastre en un mes ya publicado: { de, a }
  const editando = isStaff && editMode;
  const conDedo = window.matchMedia('(pointer: coarse)').matches;
  const gridRef = useRef(null);
  const panelRef = useRef(null);

  async function vaciarMesActual() {
    setVaciando(true);
    try {
      const dias = Object.entries(schedule).filter(([, ids]) => ids.length).map(([d, ids]) => ({ d: +d, antes: ids, despues: [] }));
      const r = await historial.anotar({ y, m, texto: `vaciar ${GD.MONTHS[m]}`, dias }, () => API.vaciarMes(y, m + 1));
      await loadMonth(y, m);
      setConfirmVaciar(false);
      showToast(r.mensaje || 'Mes vaciado', 'warn');
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setVaciando(false);
    }
  }

  // al cambiar de mes, carga sus guardias desde la API
  useEffect(() => {
    if (y !== calY || m !== calM) loadMonth(y, m);
    setAssignOpen(null);
  }, [y, m]); // eslint-disable-line
  useEffect(() => { if (!editando) setAssignOpen(null); }, [editando]);

  // Al elegir un día, si el panel de residentes lo tapa, se sube el calendario.
  useEffect(() => {
    if (!assignOpen || !gridRef.current || !panelRef.current) return;
    const celda = gridRef.current.querySelector(`[data-dia="${assignOpen}"]`);
    const caja = gridRef.current.closest('.scr-body, .dk-scroll');
    if (!celda || !caja) return;
    const p = panelRef.current.getBoundingClientRect(), c = celda.getBoundingClientRect();
    const seCruzan = p.left < c.right && p.right > c.left;
    if (seCruzan && c.bottom > p.top - 8) caja.scrollBy({ top: c.bottom - p.top + 12, behavior: 'smooth' });
  }, [assignOpen]);

  const shifts = schedule;
  const hayGuardias = Object.keys(shifts).length > 0;
  const treat = ['diagonal', 'fichas', 'split'].includes(calTreatment) ? calTreatment : 'diagonal';

  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7; // Monday-based offset
  const daysIn = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= daysIn; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const prev = () => { if (m === 0) { setM(11); setY(y - 1); } else setM(m - 1); };
  const next = () => { if (m === 11) { setM(0); setY(y + 1); } else setM(m + 1); };

  // Deslizar el dedo sobre el calendario para cambiar de mes (móvil)
  const touchRef = useRef(null);
  const onTouchStart = (e) => {
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e) => {
    const inicio = touchRef.current;
    touchRef.current = null;
    if (!inicio || recienArrastrado()) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - inicio.x;
    const dy = t.clientY - inicio.y;
    // gesto claramente horizontal y suficientemente largo
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) next(); else prev();
    }
  };

  const dowFor = (d) => (new Date(y, m, d).getDay() + 6) % 7;
  const fechaLabel = (d) => `${GD.DOW[dowFor(d)]} ${d} ${GD.MONTHS[m]}`;

  // Aviso al staff en la última semana del mes: el siguiente sigue sin publicar.
  const [avisoProx, setAvisoProx] = useState(null); // {y, m} | null
  useEffect(() => {
    if (!isStaff) return;
    const hoyD = new Date();
    const diasMes = new Date(hoyD.getFullYear(), hoyD.getMonth() + 1, 0).getDate();
    if (hoyD.getDate() < diasMes - 6) return;
    const ny = hoyD.getMonth() === 11 ? hoyD.getFullYear() + 1 : hoyD.getFullYear();
    const nm = (hoyD.getMonth() + 1) % 12;
    API.plan(ny, nm + 1)
      .then(p => { if (p.estado !== 'publicado') setAvisoProx({ y: ny, m: nm }); })
      .catch(() => {});
  }, [isStaff]); // eslint-disable-line

  // residents appearing this month, for the legend
  const presentIds = useMemo(() => {
    const s = new Set();
    Object.values(shifts).forEach(arr => arr.forEach(id => s.add(id)));
    return GD.USERS.filter(u => s.has(u.id));
  }, [shifts]);

  // guardias del mes por residente
  const monthCount = (id) => Object.values(shifts).filter(arr => arr.includes(id)).length;

  // mis guardias este mes (días ordenados)
  const myDays = useMemo(() =>
    Object.entries(shifts).filter(([d, ids]) => ids.includes(current.id))
      .map(([d]) => +d).sort((a, b) => a - b), [shifts, current.id]);

  const openIds = open && shifts[open] ? shifts[open] : [];

  function assignResident(uid) {
    const cur = schedule[assignOpen] ? [...schedule[assignOpen]] : [];
    const i = cur.indexOf(uid);
    if (i < 0) {
      // REGLA DURA: nunca guardias en días consecutivos (también en planilla).
      const vecinos = [...(schedule[assignOpen - 1] || []), ...(schedule[assignOpen + 1] || [])];
      if (vecinos.includes(uid)) {
        showToast(`${GD.byId[uid].nombre.split(' ')[0]} tendría guardias en días consecutivos — no permitido`, 'err');
        return;
      }
    }
    if (i >= 0) cur.splice(i, 1);
    else if (cur.length < 2) cur.push(uid);
    else { showToast('Máximo 2 residentes por día', 'warn'); return; }
    const dia = assignOpen, antes = schedule[dia] || [];
    const nombre = ((GD.byId[uid] || {}).nombre || 'un residente').split(' ')[0];
    // actualización optimista + persistencia real en la API
    setSchedule(prev => {
      const n = { ...prev };
      if (cur.length) n[assignOpen] = cur; else delete n[assignOpen];
      return n;
    });
    historial.anotar(
      { y, m, texto: i >= 0 ? `quitar a ${nombre} del día ${dia}` : `poner a ${nombre} el día ${dia}`, dias: [{ d: dia, antes, despues: cur }] },
      () => API.asignarGuardia(API.iso(y, m, dia), cur),
    ).catch(e => { showToast(e.message, 'err'); loadMonth(y, m); });
  }

  /* ---------- Arrastrar a un residente (de y a: { dia, uid }) ----------
     Editando: sobre otro residente, se cambian el día; en un día vacío, se mueve.
     Fuera de la edición: suelto MI guardia sobre la de un compañero y se abre la
     solicitud de cambio ya rellena (no cambia nada hasta que la envíe). */
  const pila = (id) => ((GD.byId[id] || {}).nombre || 'Un residente').split(' ')[0];
  const movible = (d) => (editando
    ? (schedule[d] || []).length > 0
    : !!current.guardias && published && (shifts[d] || []).includes(current.id));

  // cómo quedaría el mes
  function trasCambio(mes, de, a) {
    const enDe = mes[de.dia] || [], enA = mes[a.dia] || [];
    const n = {
      ...mes,
      [de.dia]: a.uid ? enDe.map((id) => (id === de.uid ? a.uid : id)) : enDe.filter((id) => id !== de.uid),
      [a.dia]: a.uid ? enA.map((id) => (id === a.uid ? de.uid : id)) : [de.uid],
    };
    for (const d of [de.dia, a.dia]) if (!n[d].length) delete n[d];
    return n;
  }

  function motivoNo(de, a) {
    if (!editando) {
      if ((shifts[a.dia] || []).includes(current.id)) return 'Ese día ya tienes guardia tú';
      const companero = a.uid && GD.byId[a.uid];
      return companero && companero.activo !== false ? null : 'Suéltala sobre la guardia de un compañero';
    }
    if (a.uid === de.uid) return `${pila(de.uid)} ya tiene guardia ese día`;
    if ((schedule[a.dia] || []).includes(de.uid)) return `${pila(de.uid)} ya tiene guardia ese día`;
    if (a.uid && (schedule[de.dia] || []).includes(a.uid)) return `${pila(a.uid)} ya tiene guardia el día ${de.dia}`;
    // días seguidos (entre un mes y otro lo mira el servidor)
    const final = trasCambio(schedule, de, a);
    for (const [uid, d] of [[de.uid, a.dia], [a.uid, de.dia]]) {
      if (uid && [d - 1, d + 1].some((v) => (final[v] || []).includes(uid))) return `${pila(uid)} tendría guardia dos días seguidos — no permitido`;
    }
    return null;
  }

  async function aplicarCambio(de, a) {
    setConfirmCambio(null);
    const texto = a.uid ? `${pila(de.uid)}, al día ${a.dia}; ${pila(a.uid)}, al ${de.dia}` : `${pila(de.uid)} pasa del día ${de.dia} al ${a.dia}`;
    const final = trasCambio(schedule, de, a);
    const dias = [de.dia, a.dia].map((d) => ({ d, antes: schedule[d] || [], despues: final[d] || [] }));
    setSchedule((prev) => trasCambio(prev, de, a)); // se ve al momento; si el servidor lo rechaza, se recarga el mes
    try {
      await historial.anotar({ y, m, texto, dias }, () => API.intercambiar(API.iso(y, m, de.dia), de.uid, API.iso(y, m, a.dia), a.uid));
      showToast(texto);
    } catch (e) { showToast(e.message, 'err'); loadMonth(y, m); }
  }

  /* ---------- Deshacer / rehacer: Ctrl+Z, Ctrl+Y o los botones del panel ---------- */
  async function mover(rehacer) {
    try {
      const x = await (rehacer ? historial.rehacer() : historial.deshacer());
      if (!x) { showToast(rehacer ? 'No hay nada que rehacer' : 'No hay nada que deshacer', 'warn'); return; }
      if (x.y === y && x.m === m) {
        setSchedule((prev) => {
          const n = { ...prev };
          for (const { d, antes, despues } of x.dias) { const l = rehacer ? despues : antes; if (l.length) n[d] = l; else delete n[d]; }
          return n;
        });
      } else { setY(x.y); setM(x.m); } // el cambio era de otro mes: se enseña
      showToast(`${rehacer ? 'Rehecho' : 'Deshecho'}: ${x.texto}`);
    } catch (e) { showToast(e.message, 'err'); loadMonth(y, m); }
  }
  const teclado = useRef(null);
  teclado.current = (e) => {
    const k = (e.key || '').toLowerCase();
    if (!editando || !(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && k !== 'y')) return;
    if (e.target.closest && e.target.closest('input, textarea')) return;          // ahí, el deshacer del texto
    e.preventDefault();
    if (e.repeat || document.querySelector('.scrim, .fantasma')) return;          // tecla mantenida, ventana abierta o arrastrando
    mover(k === 'y' || e.shiftKey);
  };
  useEffect(() => {
    const f = (e) => teclado.current(e);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);
  const botonesDeshacer = (
    <div className="panel-hist">
      <button aria-label="Deshacer" title="Deshacer (Ctrl+Z)" disabled={!historial.hayAtras} onClick={() => mover(false)}><Icon name="undo" size={19} /></button>
      <button aria-label="Rehacer" title="Rehacer (Ctrl+Y)" disabled={!historial.hayAdelante} onClick={() => mover(true)}><Icon name="redo" size={19} /></button>
    </div>
  );

  const recienArrastrado = useArrastre(gridRef, {
    // fuera de la edición solo se mueve la guardia propia, se pulse donde se pulse
    coger: (dia, uid) => (!movible(dia) ? null : editando ? uid : current.id),
    motivo: motivoNo,
    aviso: (t) => showToast(t, 'err'),
    soltar: (de, a) => {
      if (editando) {
        if (published) setConfirmCambio({ de, a }); else aplicarCambio(de, a);
        return;
      }
      setReqSeed({ fromDay: de.dia, mode: 'intercambio', target: a.uid, toDay: a.dia });
      go('changes');
    },
  });

  return (
    <div className={'page-pad' + (editando ? ' cal-editar' : '')}>
      {isStaff && (
        <div className="seg cal-seg">
          <button className={editando ? '' : 'on'} onClick={() => setEditMode(false)}><Icon name="calendar" size={16} /> Ver calendario</button>
          <button className={editando ? 'on' : ''} onClick={() => setEditMode(true)}><Icon name="edit" size={16} /> Editar plan</button>
        </div>
      )}

      {avisoProx && !editMode && (
        <div className="edit-banner draft" style={{ marginBottom: 10 }}>
          <Icon name="warn" size={17} />
          <span>{GD.MONTHS[avisoProx.m].charAt(0).toUpperCase() + GD.MONTHS[avisoProx.m].slice(1)} sigue sin publicar</span>
          <div style={{ flex: 1 }} />
          <button className="btn btn-primary btn-sm"
            onClick={() => { setY(avisoProx.y); setM(avisoProx.m); setEditMode(true); setAvisoProx(null); }}>
            Preparar
          </button>
        </div>
      )}

      <div className="cal-cuerpo">
      <div>
      <div className="cal-head">
        <div className="cal-titulo">
          <div className="cal-month">{GD.MONTHS[m]} {y}</div>
          {editando && <span className={'pill ' + (published ? 'pill-green' : 'pill-amber')}>{published ? 'Publicado' : 'Borrador'}</span>}
        </div>
        <div className="cal-nav">
          <button className="cal-navbtn" onClick={prev} aria-label="Mes anterior"><Icon name="chevL" size={18} /></button>
          <button className="cal-navbtn" onClick={next} aria-label="Mes siguiente"><Icon name="chevR" size={18} /></button>
        </div>
      </div>

      <div className="dow">
        {GD.DOW.map((d, i) => <div key={d} className={i >= 4 ? 'we' : ''}>{d}</div>)}
      </div>

      <div className="grid" ref={gridRef} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {cells.map((d, i) => d === null
          ? <div key={'e' + i} />
          : <DayCell key={d} day={d} ids={shifts[d] || []} dow={dowFor(d)}
              isToday={y === GD.YEAR && m === GD.MONTH && d === GD.TODAY} treatment={treat}
              movible={movible(d)} elegido={editando && assignOpen === d}
              onClick={() => {
                if (recienArrastrado()) return;
                if (editando) setAssignOpen(assignOpen === d ? null : d); else setOpen(d);
              }} />)}
      </div>
      </div>

      {/* Residentes del día elegido: al lado (pantalla ancha) o debajo (móvil), sin tapar el calendario */}
      {editando && (
        <aside className={'card panel-asignar' + (assignOpen ? '' : ' vacio')} ref={panelRef}>
          {!assignOpen && (
            <div className="panel-ayuda">
              <div><b>Toca un día</b> para elegir residentes, o <b>arrastra a un residente</b> a otro día para cambiarlo{conDedo ? ' (mantén pulsado un momento)' : ''}.{!conDedo && <> <b>Ctrl+Z</b> deshace el último cambio.</>}</div>
              {botonesDeshacer}
            </div>
          )}
          {assignOpen && (<>
            <div className="panel-cab">
              <b>{fechaLabel(assignOpen)}</b>
              {botonesDeshacer}
              <button className="btn btn-primary btn-sm" onClick={() => setAssignOpen(null)}>Hecho</button>
            </div>
            <div className="panel-resis">
              {(() => {
                // activos que hacen guardias + los YA asignados a este día aunque
                // estén de baja (para poder quitarlos)
                const elegibles = GD.USERS.filter(u => u.guardias && u.activo !== false);
                const asignados = schedule[assignOpen] || [];
                const extra = asignados
                  .filter(id => !elegibles.some(u => u.id === id))
                  .map(id => GD.byId[id] || { id, nombre: '(baja)', ini: '·', color: null, anio: '' });
                return [...extra, ...elegibles].map(u => {
                  const on = asignados.includes(u.id);
                  const deBaja = u.activo === false || !GD.byId[u.id];
                  return (
                    <button key={u.id} className={'panel-resi' + (on ? ' on' : '')} aria-pressed={on}
                      onClick={() => assignResident(u.id)}>
                      <span className="panel-av"><Avatar user={u} size={32} />{on && <i><Icon name="check" size={11} stroke={3.5} /></i>}</span>
                      <span className="nm">{u.nombre.split(' ')[0]}{deBaja ? ' (baja)' : ''}</span>
                    </button>
                  );
                });
              })()}
            </div>
          </>)}
        </aside>
      )}
      </div>

      {!hayGuardias && !editando && (
        <div className="empty">No hay guardias publicadas para este mes.</div>
      )}

      {/* Tus guardias de este mes — solo para quien hace guardias */}
      {hayGuardias && current.guardias && !(isStaff && editMode) && (
        <div className="card mine-card">
          <div className="section-label" style={{ margin: '0 0 10px' }}>Tus guardias · {GD.MONTHS[m]} <span className="mine-count">{myDays.length}</span></div>
          {myDays.length === 0
            ? <div className="mine-empty">No tienes guardias este mes.</div>
            : <div className="mine-chips">
                {myDays.map(d => {
                  const compaId = (shifts[d] || []).find(id => id !== current.id);
                  const compa = compaId ? GD.byId[compaId] : null;
                  return (
                    <button key={d} className={'mine-chip' + (dowFor(d) >= 4 ? ' we' : '')} onClick={() => setOpen(d)}>
                      <span className="mc-dow">{GD.DOW[dowFor(d)]}</span>
                      <span className="mc-d">{d}</span>
                      {compa && <span className="mc-compa" style={{ background: GD.pastel(compa) }}>{compa.ini}</span>}
                    </button>
                  );
                })}
              </div>}
          {myDays.length > 0 && published && (
            <div className="mini-note" style={{ marginTop: 10 }}>Para pedir un cambio, {conDedo ? 'mantén pulsada tu guardia y arrástrala' : 'arrastra tu guardia'} sobre la de un compañero.</div>
          )}
        </div>
      )}

      {/* staff controls */}
      {editando && !published && (
            <button className="btn btn-primary" style={{ marginTop: 16 }}
              onClick={async () => {
                try {
                  await API.publicarPlan(y, m + 1);
                  setPublished(true);
                  showToast(`Plan de ${GD.MONTHS[m]} publicado`);
                } catch (e) { showToast(e.message, 'err'); }
              }}>
              <Icon name="check" size={17} /> Publicar plan
            </button>
      )}
      {isStaff && editMode && published && (
        <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 8 }}
          onClick={async () => {
            try {
              await API.borradorPlan(y, m + 1);
              setPublished(false);
              showToast('Plan marcado como borrador', 'warn');
            } catch (e) { showToast(e.message, 'err'); }
          }}>
          Volver a borrador
        </button>
      )}
      {isStaff && editMode && hayGuardias && (
        <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 8, color: 'var(--red-text)' }}
          onClick={() => setConfirmVaciar(true)}>
          Vaciar todas las guardias de {GD.MONTHS[m]}…
        </button>
      )}

      {/* Confirmación de vaciado del mes */}
      <Dialog open={confirmVaciar} onClose={() => setConfirmVaciar(false)}>
        <h3 className="dlg-title">¿Vaciar {GD.MONTHS[m]} {y}?</h3>
        <p className="dlg-text">Se eliminarán <b>todas las guardias del mes</b>. Útil para rehacer la planilla desde cero. Podrás deshacerlo mientras no cierres la app.</p>
        <button className="btn btn-danger" disabled={vaciando} onClick={vaciarMesActual}>
          {vaciando ? 'Vaciando…' : 'Sí, vaciar el mes'}
        </button>
        <button className="btn btn-ghost" style={{ marginTop: 6 }} onClick={() => setConfirmVaciar(false)}>Cancelar</button>
      </Dialog>

      {/* Arrastre en un mes ya publicado: los residentes lo ven al momento */}
      <Dialog open={!!confirmCambio} onClose={() => setConfirmCambio(null)}>
        {confirmCambio && (<>
          <h3 className="dlg-title">¿Hacer este cambio?</h3>
          <p className="dlg-text"><b>{pila(confirmCambio.de.uid)}</b> pasa al <b>{fechaLabel(confirmCambio.a.dia)}</b>{confirmCambio.a.uid && <> y <b>{pila(confirmCambio.a.uid)}</b>, al <b>{fechaLabel(confirmCambio.de.dia)}</b></>}.</p>
          <p className="dlg-text">El mes ya está publicado y la app no avisa de este cambio: díselo tú a los residentes.</p>
          <button className="btn btn-primary" onClick={() => aplicarCambio(confirmCambio.de, confirmCambio.a)}>Sí, cambiar</button>
          <button className="btn btn-ghost" style={{ marginTop: 6 }} onClick={() => setConfirmCambio(null)}>Cancelar</button>
        </>)}
      </Dialog>

      {/* legend */}
      {presentIds.length > 0 && (
        <div className="card legend-card">
          <div className="section-label" style={{ margin: '0 0 12px' }}>Residentes de guardia</div>
          <div className="legend">
            {presentIds.map(u => (
              <div key={u.id} className="legend-item">
                <ColorDot color={u.color} />
                <span>{u.nombre} <b className="legend-count">({monthCount(u.id)})</b></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!editando && <div className="card" style={{ padding: 4, marginTop: 14 }}><SincronizarCalendario /></div>}

      {/* ---- Day detail sheet ---- */}
      <Sheet open={open !== null} onClose={() => setOpen(null)}
        title={open ? fechaLabel(open) : ''}
        sub={openIds.length ? `${openIds.length} residente${openIds.length > 1 ? 's' : ''} de guardia` : 'Sin guardia asignada'}>
        {openIds.map(id => {
          const u = GD.byId[id] || { id, nombre: 'Residente dado de baja', ini: '·', color: null, anio: '', role: 'residente' };
          return (
            <div key={id} className="detail-res">
              <Avatar user={u} size={42} />
              <div className="row-main">
                <div className="row-title">{u.nombre}</div>
                <div className="row-meta">{u.anio} · {u.role === 'externo' ? 'Externo' : 'Residente'}</div>
              </div>
            </div>
          );
        })}
        {openIds.length === 0 && <div className="empty" style={{ padding: '20px 0' }}>Este día no tiene guardia asignada.</div>}
        {openIds.length > 0 && (
          openIds.includes(current.id) ? (
            <div className="btn-row" style={{ marginTop: 14 }}>
              <button className="btn btn-green" onClick={() => {
                setReqSeed({ fromDay: open, mode: 'intercambio' }); setOpen(null); go('changes');
              }}>
                <Icon name="swap" size={17} /> Solicitar cambio
              </button>
              <button className="btn btn-primary" onClick={() => {
                setReqSeed({ fromDay: open, mode: 'pedir' }); setOpen(null); go('changes');
              }}>
                <Icon name="minus" size={17} /> Vender guardia
              </button>
            </div>
          ) : (
            <div className="detail-note" style={{ marginTop: 14 }}>
              <Icon name="info" size={16} />
              <span>Solo puedes vender o cambiar tus propias guardias.</span>
            </div>
          )
        )}
      </Sheet>
    </div>
  );
}
window.CalendarScreen = CalendarScreen;

/* ============================================================
   Guardias externas — rotatorios en otros hospitales.
   Formato calendario; SOLO el tutor apunta/borra. Cuentan en Vi/Sa/Do.
   ============================================================ */
function ExternasScreen() {
  const { isTutor, users, calTreatment, showToast } = useApp();
  const [y, setY] = useState(GD.INI.y);
  const [m, setM] = useState(GD.INI.m); // 0-indexado
  const [items, setItems] = useState(null); // null = cargando
  const [diaAbierto, setDiaAbierto] = useState(null); // número de día
  const [alta, setAlta] = useState(false);
  const [fFecha, setFFecha] = useState(API.iso(GD.YEAR, GD.MONTH, GD.TODAY));
  const [fResi, setFResi] = useState(null);
  const [fLugar, setFLugar] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aBorrar, setABorrar] = useState(null);

  const treat = ['diagonal', 'fichas', 'split'].includes(calTreatment) ? calTreatment : 'diagonal';

  function cargar(yy = y, mm = m) {
    setItems(null);
    API.guardiasExternas(yy, mm + 1)
      .then(setItems)
      .catch((e) => { setItems([]); showToast(e.message, 'err'); });
  }
  useEffect(() => { cargar(y, m); }, [y, m]); // eslint-disable-line

  const prev = () => { if (m === 0) { setM(11); setY(y - 1); } else setM(m - 1); };
  const next = () => { if (m === 11) { setM(0); setY(y + 1); } else setM(m + 1); };

  // deslizar para cambiar de mes
  const tRef = useRef(null);
  const onTS = (e) => { const t = e.touches[0]; tRef.current = { x: t.clientX, y: t.clientY }; };
  const onTE = (e) => {
    const i = tRef.current; tRef.current = null;
    if (!i) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - i.x, dy = t.clientY - i.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (dx < 0) next(); else prev(); }
  };

  // mapa día → [user_id, ...] para pintar la cuadrícula
  const porDia = useMemo(() => {
    const mapa = {};
    for (const g of (items || [])) {
      const d = Number(g.fecha.slice(8, 10));
      (mapa[d] = mapa[d] || []).push(g.user_id);
    }
    return mapa;
  }, [items]);

  // cuadrícula del mes (mismo cálculo que el calendario principal)
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysIn = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= daysIn; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const dowFor = (d) => (new Date(y, m, d).getDay() + 6) % 7;
  const fechaLabel = (d) => `${GD.DOW[dowFor(d)]} ${d} ${GD.MONTHS[m]}`;

  // residentes presentes este mes (leyenda)
  const presentes = useMemo(() => {
    const s = new Set();
    (items || []).forEach((g) => s.add(g.user_id));
    return GD.USERS.filter((u) => s.has(u.id));
  }, [items]);
  const cuentaMes = (id) => (items || []).filter((g) => g.user_id === id).length;

  const delDia = (d) => (items || []).filter((g) => Number(g.fecha.slice(8, 10)) === d);

  // elegibles para el alta (activos que hacen guardias)
  const elegibles = users.filter((u) => u.guardias);

  function abrirAlta(dia = null) {
    setFResi(null); setFLugar('');
    setFFecha(dia ? API.iso(y, m, dia) : API.iso(y, m, GD.TODAY));
    setDiaAbierto(null);
    setAlta(true);
  }

  async function guardar() {
    if (!fResi) { showToast('Elige el residente', 'warn'); return; }
    if (!fFecha) { showToast('Elige la fecha', 'warn'); return; }
    setGuardando(true);
    try {
      await API.crearGuardiaExterna({ user_id: fResi, fecha: fFecha, lugar: fLugar.trim() || undefined });
      setAlta(false);
      showToast('Guardia externa apuntada');
      const d = new Date(fFecha + 'T00:00:00');
      if (d.getFullYear() === y && d.getMonth() === m) cargar();
      else { setY(d.getFullYear()); setM(d.getMonth()); }
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setGuardando(false);
    }
  }

  async function borrar() {
    try {
      const r = await API.borrarGuardiaExterna(aBorrar.id);
      showToast(r.mensaje || 'Eliminada', 'warn');
      setABorrar(null);
      setDiaAbierto(null);
      cargar();
    } catch (e) {
      showToast(e.message, 'err');
    }
  }

  return (
    <div className="page-pad">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <h2 className="page-title" style={{ flex: 1 }}>Guardias externas</h2>
        {isTutor && (
          <button className="btn btn-primary btn-sm" onClick={() => abrirAlta()}>
            <Icon name="plus" size={16} /> Apuntar
          </button>
        )}
      </div>
      <p className="page-sub">Guardias en rotatorios fuera del hospital. Cuentan para los límites Vi/Sá/Do.{isTutor ? '' : ' Las gestiona el tutor.'}</p>

      <div className="cal-head">
        <div className="cal-month">{GD.MONTHS[m]} {y}</div>
        <div className="cal-nav">
          <button className="cal-navbtn" onClick={prev}><Icon name="chevL" size={18} /></button>
          <button className="cal-navbtn" onClick={next}><Icon name="chevR" size={18} /></button>
        </div>
      </div>

      <div className="dow">
        {GD.DOW.map((d, i) => <div key={d} className={i >= 4 ? 'we' : ''}>{d}</div>)}
      </div>

      <div className="grid" onTouchStart={onTS} onTouchEnd={onTE}>
        {cells.map((d, i) => d === null
          ? <div key={'e' + i} />
          : <DayCell key={d} day={d} ids={porDia[d] || []} dow={dowFor(d)}
              isToday={y === GD.YEAR && m === GD.MONTH && d === GD.TODAY} treatment={treat}
              onClick={() => setDiaAbierto(d)} />)}
      </div>

      {items && items.length === 0 && (
        <div className="empty">No hay guardias externas este mes.</div>
      )}

      {presentes.length > 0 && (
        <div className="card legend-card">
          <div className="section-label" style={{ margin: '0 0 12px' }}>Residentes con externas</div>
          <div className="legend">
            {presentes.map((u) => (
              <div key={u.id} className="legend-item">
                <ColorDot color={u.color} />
                <span>{u.nombre} <b className="legend-count">({cuentaMes(u.id)})</b></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Detalle del día */}
      <Sheet open={diaAbierto !== null} onClose={() => setDiaAbierto(null)}
        title={diaAbierto ? fechaLabel(diaAbierto) : ''}
        sub={delDia(diaAbierto || 0).length ? 'Guardias externas de este día' : 'Sin guardias externas este día'}>
        {delDia(diaAbierto || 0).map((g) => {
          const u = GD.byId[g.user_id] || { id: g.user_id, nombre: 'Residente', ini: '·', color: null, anio: '' };
          return (
            <div key={g.id} className="detail-res">
              <Avatar user={u} size={42} />
              <div className="row-main">
                <div className="row-title">{u.nombre}</div>
                <div className="row-meta">{g.lugar || 'Hospital externo'}</div>
              </div>
              {isTutor && (
                <button className="iconbtn" onClick={() => setABorrar(g)} aria-label="Eliminar">
                  <Icon name="close" size={18} style={{ color: 'var(--red-text)' }} />
                </button>
              )}
            </div>
          );
        })}
        {isTutor && diaAbierto !== null && (
          <button className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => abrirAlta(diaAbierto)}>
            <Icon name="plus" size={16} /> Apuntar externa este día
          </button>
        )}
      </Sheet>

      {/* Alta (solo tutor): residente + fecha + lugar */}
      <Sheet open={alta} onClose={() => setAlta(false)}
        title="Apuntar guardia externa"
        sub="Guardia hecha fuera del hospital durante un rotatorio. Contará en estadísticas y límites del residente.">
        <div className="section-label">Residente</div>
        <div className="assign-grid">
          {elegibles.map((u) => (
            <button key={u.id} className={'assign-chip' + (fResi === u.id ? ' on' : '')}
              onClick={() => setFResi(u.id)}>
              <Avatar user={u} size={30} />
              <div style={{ minWidth: 0 }}>
                <div className="nm">{u.nombre.split(' ')[0]}</div>
                <div className="rl">{u.anio}</div>
              </div>
              {fResi === u.id && <Icon name="check" size={16} style={{ marginLeft: 'auto', color: 'var(--accent)' }} />}
            </button>
          ))}
        </div>
        <div className="field" style={{ marginTop: 12 }}>
          <label className="field-label">Fecha</label>
          <input className="input" type="date" value={fFecha} onChange={(e) => setFFecha(e.target.value)} />
        </div>
        <div className="field">
          <label className="field-label">Hospital / lugar <span style={{ color: 'var(--text-faint)', fontWeight: 500 }}>(opcional)</span></label>
          <input className="input" value={fLugar} maxLength={80}
            onChange={(e) => setFLugar(e.target.value)} placeholder="Ej.: Hospital La Fe (Valencia)" />
        </div>
        <button className="btn btn-primary" style={{ marginTop: 8 }} disabled={guardando || !fResi} onClick={guardar}>
          <Icon name="check" size={17} /> {guardando ? 'Guardando…' : 'Aceptar'}
        </button>
      </Sheet>

      {/* Confirmar borrado (tutor) */}
      <Dialog open={!!aBorrar} onClose={() => setABorrar(null)}>
        {aBorrar && (<>
          <h3 className="dlg-title">¿Eliminar esta guardia externa?</h3>
          <p className="dlg-text">{(GD.byId[aBorrar.user_id] || { nombre: 'Residente' }).nombre} · {aBorrar.fecha} · {aBorrar.lugar || 'Hospital externo'}. Dejará de contar en las estadísticas.</p>
          <button className="btn btn-danger" onClick={borrar}>Sí, eliminar</button>
          <button className="btn btn-ghost" style={{ marginTop: 6 }} onClick={() => setABorrar(null)}>Cancelar</button>
        </>)}
      </Dialog>
    </div>
  );
}
window.ExternasScreen = ExternasScreen;
