/* ============================================================
   Entrar con Face ID, Touch ID, huella o Windows Hello
   La cara o la huella las comprueba el propio dispositivo: nunca
   salen de él. La contraseña sigue funcionando igual.
   ============================================================ */
const BIO = (() => {
  const ua = navigator.userAgent;
  const es = (r) => r.test(ua);
  const [aparato, nombre] = es(/iPhone/) ? ['iPhone', 'Face ID']
    : es(/iPad/) ? ['iPad', 'Face ID o Touch ID']
      : es(/Android/) ? ['Android', 'la huella o la cara']
        : es(/Macintosh/) ? ['Mac', 'Touch ID']
          : es(/Windows/) ? ['Windows', 'Windows Hello'] : ['Otro dispositivo', 'tu dispositivo'];

  const aBuf = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const aB64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const cred = (l) => (l || []).map((c) => ({ ...c, id: aBuf(c.id) }));
  const error = (e, otro) => (e && e.name === 'NotAllowedError' ? new Error(otro) : e);

  return {
    aparato,
    nombre,
    movil: es(/iPhone|iPad|Android/),
    soportado: async () => {
      try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
    },
    // id de la credencial activada en ESTE dispositivo (para saber si ofrecer el botón)
    get aqui() { return localStorage.getItem('gd_faceid'); },
    olvidar: () => localStorage.removeItem('gd_faceid'),

    async activar() {
      const { opciones: o, reto } = await API.passkeyAltaOpciones();
      let c;
      try {
        c = await navigator.credentials.create({ publicKey: { ...o, challenge: aBuf(o.challenge), user: { ...o.user, id: aBuf(o.user.id) }, excludeCredentials: cred(o.excludeCredentials) } });
      } catch (e) {
        if (e.name === 'InvalidStateError') { localStorage.setItem('gd_faceid', 'ya'); return; } // ya estaba activado aquí
        throw error(e, 'No se ha activado. Puedes hacerlo cuando quieras en Ajustes.');
      }
      const r = c.response;
      const { id } = await API.passkeyAlta({
        reto,
        dispositivo: aparato,
        respuesta: {
          id: c.id, rawId: aB64(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults(),
          response: { clientDataJSON: aB64(r.clientDataJSON), attestationObject: aB64(r.attestationObject), transports: r.getTransports ? r.getTransports() : [] },
        },
      });
      localStorage.setItem('gd_faceid', id);
    },

    async entrar() { // → { token, user }
      const { opciones: o, reto } = await API.passkeyEntrarOpciones();
      let c;
      try {
        c = await navigator.credentials.get({ publicKey: { ...o, challenge: aBuf(o.challenge), allowCredentials: cred(o.allowCredentials) } });
      } catch (e) { throw error(e, 'No se ha podido entrar así. Prueba otra vez o usa tu contraseña.'); }
      const r = c.response;
      return API.passkeyEntrar({
        reto,
        respuesta: {
          id: c.id, rawId: aB64(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults(),
          response: { clientDataJSON: aB64(r.clientDataJSON), authenticatorData: aB64(r.authenticatorData), signature: aB64(r.signature), userHandle: r.userHandle ? aB64(r.userHandle) : undefined },
        },
      });
    },
  };
})();

/* Pantalla de entrada: solo si se activó en este dispositivo */
function EntrarConBio({ alEntrar, ocupado }) {
  const [hay, setHay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { let vivo = true; if (BIO.aqui) BIO.soportado().then((s) => { if (vivo) setHay(s); }); return () => { vivo = false; }; }, []);
  if (!hay) return null;
  async function entrar() {
    setBusy(true); setErr(null);
    try { await alEntrar(await BIO.entrar()); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <div className="bio-entrar">
      <button className="btn btn-primary" disabled={busy || ocupado} onClick={entrar}>
        <Icon name="face" size={20} /> {busy ? 'Entrando…' : `Entrar con ${BIO.nombre}`}
      </button>
      {err && <div className="field-err" style={{ textAlign: 'center' }}>{err}</div>}
      <div className="bio-o"><span>o con tu contraseña</span></div>
    </div>
  );
}

/* Ajustes → Acceso */
function AccesoBio() {
  const { showToast } = useApp();
  const [hay, setHay] = useState(false);
  const [lista, setLista] = useState(null);
  const [busy, setBusy] = useState(false);
  const cargar = () => API.passkeys().then((l) => {
    // si se quitó desde otro dispositivo, aquí ya no vale
    if (BIO.aqui && BIO.aqui !== 'ya' && !l.some((d) => d.id === BIO.aqui)) BIO.olvidar();
    setLista(l);
  });
  useEffect(() => { BIO.soportado().then(setHay); cargar().catch(() => {}); }, []); // eslint-disable-line

  const aqui = BIO.aqui;
  const otros = (lista || []).filter((d) => d.id !== aqui);
  if (!hay && !otros.length) return null;

  async function hacer(fn, ok) {
    setBusy(true);
    try { await fn(); await cargar(); showToast(ok); } catch (e) { showToast(e.message, 'err'); }
    setBusy(false);
  }
  const quitar = async (id) => { if (id !== 'ya') await API.passkeyQuitar(id); if (id === aqui) BIO.olvidar(); };
  const dia = (ts) => new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

  return (<>
    <div className="section-label">Acceso</div>
    <div className="card" style={{ padding: 4 }}>
      {hay && (<>
        <button className="set-row" disabled={busy} aria-pressed={!!aqui}
          onClick={() => (aqui ? hacer(() => quitar(aqui), 'Desactivado en este dispositivo') : hacer(BIO.activar, `Listo: la próxima vez, entra con ${BIO.nombre}`))}>
          <Icon name="face" size={20} />
          <span>Entrar con {BIO.nombre}</span>
          <div className="set-toggle" data-on={!!aqui}><span /></div>
        </button>
        <div className="mini-note" style={{ padding: '0 12px 10px' }}>
          {BIO.movil ? 'Tu cara o tu huella no salen del móvil. ' : 'Actívalo solo en un ordenador tuyo, no en uno compartido. '}Tu contraseña sigue funcionando.
        </div>
      </>)}
      {otros.map((d) => (
        <div key={d.id} className="set-row" style={{ cursor: 'default' }}>
          <Icon name="lock" size={18} />
          <span>{d.dispositivo} <span className="mini-note">desde el {dia(d.creada_en)}</span></span>
          <button className="btn btn-ghost btn-sm" style={{ width: 'auto', marginLeft: 'auto', color: 'var(--red-text)' }} disabled={busy}
            onClick={() => hacer(() => quitar(d.id), 'Ese dispositivo ya no puede entrar sin contraseña')}>Quitar</button>
        </div>
      ))}
    </div>
  </>);
}

/* Se ofrece una sola vez, en el móvil, justo después de entrar con la contraseña */
function OfertaBio() {
  const { ofertaBio, setOfertaBio, showToast } = useApp();
  const [hay, setHay] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (ofertaBio && BIO.movil && !BIO.aqui && !localStorage.getItem('gd_faceid_no')) BIO.soportado().then(setHay);
  }, [ofertaBio]);
  const cerrar = () => { localStorage.setItem('gd_faceid_no', '1'); setHay(false); setOfertaBio(false); };
  async function activar() {
    setBusy(true);
    try { await BIO.activar(); showToast(`Listo: la próxima vez, entra con ${BIO.nombre}`); } catch (e) { showToast(e.message, 'err'); }
    setBusy(false);
    cerrar();
  }
  return (
    <Dialog open={hay} onClose={cerrar}>
      <div className="dlg-icon bio"><Icon name="face" size={28} /></div>
      <h3 className="dlg-title">¿Entrar con {BIO.nombre} la próxima vez?</h3>
      <p className="dlg-text">Así no tendrás que escribir tu DNI ni tu contraseña. Tu cara o tu huella no salen del móvil.</p>
      <button className="btn btn-primary" disabled={busy} onClick={activar}>{busy ? 'Activando…' : 'Activar'}</button>
      <button className="btn btn-ghost" style={{ marginTop: 6 }} disabled={busy} onClick={cerrar}>Ahora no</button>
    </Dialog>
  );
}
