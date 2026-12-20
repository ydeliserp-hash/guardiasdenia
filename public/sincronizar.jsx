/* ============================================================
   Las guardias en el calendario del móvil (iPhone, Google…)
   Se añaden una vez, por suscripción, y después se actualizan solas.
   El color lo elige cada uno en su calendario: la app no puede ponerlo
   y por eso se explica. El 🔴 del título sí va siempre (src/services/ics.js).
   ============================================================ */
function SincronizarCalendario() {
  const { current, showToast } = useApp();
  const apple = /iPhone|iPad|Mac/.test(BIO.aparato);
  const [abierto, setAbierto] = useState(false);
  const [enlaces, setEnlaces] = useState(null);
  const [cuales, setCuales] = useState(current.guardias ? 'mias' : 'todas');
  const [donde, setDonde] = useState(apple ? 'apple' : 'google');

  const enlace = enlaces && (enlaces[cuales] || enlaces.todas);
  const nombre = cuales === 'mias' ? '«Guardias Dénia»' : '«Guardias Dénia (todas)»';
  // Dirección que abre Google Calendar preguntando si se añade. Solo funciona en un ordenador.
  const google = enlace && 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(enlace.webcal);

  function abrir() {
    setAbierto(true);
    if (!enlaces) API.icalEnlace().then(setEnlaces).catch((e) => { setAbierto(false); showToast(e.message, 'err'); });
  }
  async function copiar(url, hecho) {
    try { await navigator.clipboard.writeText(url); showToast(hecho); } catch (e) { showToast('No se ha podido copiar el enlace', 'err'); }
  }
  async function enviar() {
    if (!navigator.share) { copiar(google, 'Enlace copiado: envíatelo y ábrelo en un ordenador'); return; }
    try {
      await navigator.share({ title: 'Guardias Dénia', text: 'Abre este enlace en un ordenador para añadir las guardias a tu Google Calendar:', url: google });
    } catch (e) { /* ha cerrado el menú de compartir */ }
  }

  const rojoEnGoogle = <>A la izquierda, en <b>Otros calendarios</b>, pulsa los tres puntos (⋮) de {nombre} y elige el <b>rojo</b>.</>;
  const pasos = donde === 'apple'
    ? (apple ? [
      <>Pulsa <b>Añadir al calendario</b> y acepta la suscripción.</>,
      <>En <b>Color</b>, elige el <b>rojo</b>. En <b>Cuenta</b>, deja <b>iCloud</b>.</>,
      <>Pulsa <b>Añadir</b> (u <b>OK</b>). Ya están en tu app Calendario.</>,
    ] : [
      <>Abre esta app <b>en tu iPhone</b>.</>,
      <>Entra en <b>Ajustes</b> y pulsa <b>Sincronizar con mi calendario</b>.</>,
      <>Pulsa <b>Añadir al calendario</b> y, en <b>Color</b>, elige el <b>rojo</b>.</>,
    ])
    : (BIO.movil ? [
      <>Pulsa <b>Enviarme el enlace</b> y mándatelo por correo o por WhatsApp.</>,
      <>Ábrelo en un <b>ordenador</b>, con la misma cuenta de Google que usas en el móvil, y acepta añadirlas.</>,
      rojoEnGoogle,
      <>En el móvil, abre <b>Google Calendar</b>. Si no las ves, pulsa el menú (☰) y marca {nombre}.</>,
    ] : [
      <>Pulsa <b>Añadir a Google Calendar</b>, con la misma cuenta de Google que usas en el móvil, y acepta.</>,
      rojoEnGoogle,
      <>En el móvil, abre <b>Google Calendar</b>. Si no las ves, pulsa el menú (☰) y marca {nombre}.</>,
    ]);

  return (<>
    <button className="set-row" onClick={abrir}>
      <Icon name="calendar" size={20} />
      <span>Sincronizar con mi calendario<small>iPhone, Android y Google Calendar</small></span>
      <Icon name="chevR" size={18} style={{ marginLeft: 'auto', color: 'var(--text-faint)' }} />
    </button>

    <Sheet open={abierto} onClose={() => setAbierto(false)} title="Guardias en tu calendario" sub="Se añaden una vez y después se actualizan solas.">
      {current.guardias && (
        <div className="seg">
          <button className={cuales === 'mias' ? 'on' : ''} onClick={() => setCuales('mias')}>Mis guardias</button>
          <button className={cuales === 'todas' ? 'on' : ''} onClick={() => setCuales('todas')}>Todas</button>
        </div>
      )}
      <div className="sinc-ejemplo"><span>🔴 {cuales === 'mias' ? 'Guardia con Laura' : 'Laura Gil'}</span><small>ejemplo</small></div>
      {cuales === 'todas' && current.guardias && <div className="sinc-nota">Verás a todos los residentes. Solo tus guardias llevan 🔴.</div>}

      <div className="section-label">¿Dónde las quieres?</div>
      <div className="seg">
        <button className={donde === 'apple' ? 'on' : ''} onClick={() => setDonde('apple')}>iPhone</button>
        <button className={donde === 'google' ? 'on' : ''} onClick={() => setDonde('google')}>Android o Google</button>
      </div>
      {donde === 'google' && BIO.movil && <div className="sinc-nota">Google solo deja añadirlas <b>desde un ordenador</b>. Es una única vez: después las verás también en el móvil.</div>}
      <ol className="sinc-pasos">{pasos.map((p, i) => <li key={i}><span>{p}</span></li>)}</ol>

      {donde === 'apple' && apple && (
        <a className="btn btn-primary" aria-disabled={!enlace} href={enlace ? enlace.webcal : undefined}><Icon name="calendar" size={17} /> Añadir al calendario</a>
      )}
      {donde === 'google' && (BIO.movil
        ? <button className="btn btn-primary" disabled={!enlace} onClick={enviar}>Enviarme el enlace</button>
        : <a className="btn btn-primary" aria-disabled={!enlace} href={google || undefined} target="_blank" rel="noopener noreferrer"><Icon name="calendar" size={17} /> Añadir a Google Calendar</a>)}

      <details className="sinc-mas">
        <summary>Si algo no sale bien</summary>
        {donde === 'apple'
          ? <p><b>¿Ha salido en otro color?</b> En la app Calendario, pulsa <b>Calendarios</b>, la <b>ⓘ</b> de {nombre} y <b>Color</b>.</p>
          : <p><b>¿No se abre?</b> Copia el enlace. En Google Calendar, en un ordenador, pulsa el <b>+</b> de <b>Otros calendarios</b>, elige <b>Desde URL</b>, pégalo y pulsa <b>Añadir calendario</b>.</p>}
        {donde === 'apple' && <p><b>¿No se abre?</b> Copia el enlace. En Calendario, pulsa <b>Calendarios</b>, <b>Añadir calendario</b> y <b>Añadir suscripción a calendario</b>, y pégalo.</p>}
        <p><b>¿Usas Outlook u otro?</b> Copia el enlace y busca allí «suscribirse a un calendario». Si no lo tiene, {enlace && <a href={enlace.url + '?descargar=1'} download>descarga el archivo</a>} e impórtalo: esa copia no se actualiza.</p>
        <button className="btn btn-secondary btn-sm" disabled={!enlace} onClick={() => copiar(enlace.url, 'Enlace copiado')}>Copiar enlace</button>
      </details>
      <div className="sinc-nota">Los cambios tardan unas horas en llegar a tu calendario; en Google, hasta un día. Para lo último, mira siempre la app. El enlace es personal: no lo compartas.</div>
    </Sheet>
  </>);
}
