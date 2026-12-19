/* ============================================================
   Registro de cambios y ventas (solo tutor)
   Todas las solicitudes del año, con quién las pidió, quién las
   resolvió y cuándo. Se ve en Cambios → Registro.
   ============================================================ */
const REG_TIPOS = [['', 'Todo'], ['intercambio', 'Cambios'], ['cesion', 'Ventas']];
const REG_ESTADOS = [
  ['', 'Todos', () => true],
  ['si', 'Aprobados', (s) => s === 'aprobada'],
  ['pend', 'Pendientes', (s) => s === 'pend_companero' || s === 'pend_tutor'],
  ['no', 'No hechos', (s) => s === 'rechazada' || s === 'cancelada'],
];
const REG_RESUELTA = { aprobada: 'Aprobado', rechazada: 'Rechazado', cancelada: 'Cancelado' };

function RegistroFila({ r }) {
  const persona = (id) => GD.byId[id] || { id, nombre: 'Residente de baja', color: null };
  const de = persona(r.de), a = persona(r.a);
  const venta = r.tipo === 'cesion';
  const dia = (ts) => new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return (
    <div className="card reg-fila">
      <div className="req-top">
        <span className="pill pill-muted"><Icon name={venta ? 'chevR' : 'swap'} size={13} />{venta ? 'Venta' : 'Cambio'}</span>
        <StatusPill status={r.status} />
      </div>
      <div className="reg-linea"><ColorDot color={de.color} /><div><b>{de.nombre}</b> {venta ? 'vende' : 'da'} el {r.guardiaDe.label}</div></div>
      <div className="reg-linea"><ColorDot color={a.color} /><div><b>{a.nombre}</b> {venta ? 'se queda esa guardia' : `da el ${r.guardiaA.label}`}</div></div>
      {r.flag && <div className="reg-nota">Supera el límite: {persona(r.flag.user_id || r.a).nombre.split(' ')[0]}, {r.flag.nuevo}/8 {r.flag.tipo}</div>}
      {r.motivo && r.status === 'rechazada' && <div className="reg-nota">Motivo: {r.motivo}</div>}
      <div className="req-time">
        Pedido el {dia(r.creada_en)}
        {r.resuelta_en && ` · ${REG_RESUELTA[r.status]} por ${persona(r.resuelta_por).nombre} el ${dia(r.resuelta_en)}`}
      </div>
    </div>
  );
}

function RegistroCambios() {
  const { requests } = useApp();
  const [anio, setAnio] = useState(GD.INI.y);
  const [tipo, setTipo] = useState('');
  const [estado, setEstado] = useState('');
  const [items, setItems] = useState(null); // null = cargando
  const [error, setError] = useState(null);

  // `requests` cambia al aprobar, rechazar o llegar algo nuevo: se vuelve a pedir
  useEffect(() => {
    let vivo = true;
    API.registroCambios(anio)
      .then((l) => { if (vivo) { setItems(l); setError(null); } })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [anio, requests]);

  const anios = [];
  for (let y = GD.INI.y; y >= 2027; y -= 1) anios.push(y); // la app empieza en 2027
  const delTipo = (items || []).filter((r) => !tipo || r.tipo === tipo);
  const lista = delTipo.filter((r) => REG_ESTADOS.find(([id]) => id === estado)[2](r.status));
  const hechos = (t) => (items || []).filter((r) => r.status === 'aprobada' && r.tipo === t).length;
  const num = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  return (<>
    {anios.length > 1 && (
      <div className="seg" style={{ marginBottom: 10 }}>
        {anios.map((y) => <button key={y} className={anio === y ? 'on' : ''} onClick={() => { setItems(null); setAnio(y); }}>{y}</button>)}
      </div>
    )}
    <div className="seg reg-seg" style={{ marginBottom: 10 }}>
      {REG_TIPOS.map(([id, t]) => <button key={id} className={tipo === id ? 'on' : ''} onClick={() => setTipo(id)}>{t}</button>)}
    </div>
    <div className="reg-chips">
      {REG_ESTADOS.map(([id, t, vale]) => (
        <button key={id} className={estado === id ? 'on' : ''} aria-pressed={estado === id} onClick={() => setEstado(id)}>
          {t} <span>{delTipo.filter((r) => vale(r.status)).length}</span>
        </button>
      ))}
    </div>

    {error && <div className="empty">{error}</div>}
    {!error && items === null && <div className="empty">Cargando…</div>}
    {!error && items && (<>
      <p className="reg-total">Aprobados en {anio}: <b>{num(hechos('intercambio'), 'cambio', 'cambios')}</b> y <b>{num(hechos('cesion'), 'venta', 'ventas')}</b>.</p>
      {lista.length === 0
        ? <div className="empty">{items.length ? 'Nada con estos filtros.' : `Todavía no hay cambios ni ventas en ${anio}.`}</div>
        : <div className="req-list">{lista.map((r) => <RegistroFila key={r.id} r={r} />)}</div>}
    </>)}
  </>);
}
