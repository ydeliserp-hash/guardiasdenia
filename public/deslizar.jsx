/* ============================================================
   Pasar de una pestaña a otra deslizando el dedo (móvil)
   ------------------------------------------------------------
   La pantalla sigue al dedo y la vecina entra a su lado, en el orden de la barra
   de abajo. Al deslizar solo se monta la vecina, con su «key»: al llegar se queda
   como está, sin volver a cargarse. No actúa donde el dedo ya hace otra cosa:
   sobre los días del calendario cambia de mes (o arrastra una guardia), y en un
   formulario a medias se perdería lo escrito (data-sin-deslizar).
   ============================================================ */
const SIN_DESLIZAR = '.grid, .dow, input, textarea, select';

function Paginas() {
  const { screen, setScreen, isStaff } = useApp();
  const pista = useRef(null);
  const gesto = useRef(null); // { x0, x, y, t, fijada, dx, total, lado, id, yendo, pasa, reloj }
  const [vecina, setVecina] = useState(null); // { de, id, lado } — lado: 1 derecha, -1 izquierda
  const ahora = useRef(null);
  ahora.current = { screen, setScreen, orden: pestanas(isStaff).map((p) => p.id) };

  const reposo = useCallback(() => {
    if (gesto.current) clearTimeout(gesto.current.reloj);
    gesto.current = null;
    Object.assign(pista.current.style, { transition: '', transform: '' });
    setVecina(null);
  }, []);
  // al cambiar de pantalla (deslizando o con la barra), la pista vuelve a su sitio antes de pintarse
  React.useLayoutEffect(reposo, [screen]); // eslint-disable-line

  useEffect(() => {
    // escucha también la cabecera y la barra de abajo; las ventanas emergentes quedan fuera
    const caja = pista.current, zona = caja.closest('.scr');
    const llegar = () => {
      const g = gesto.current;
      if (!g || !g.yendo) return;
      if (g.pasa) ReactDOM.flushSync(() => ahora.current.setScreen(g.id)); else reposo();
    };
    const irse = (pasa) => {
      const g = gesto.current;
      Object.assign(g, { yendo: true, pasa });
      caja.style.transition = 'transform .2s cubic-bezier(.22,.61,.36,1)';
      caja.style.transform = `translateX(${pasa ? -g.lado * 100 : 0}%)`;
      g.reloj = setTimeout(llegar, 210);
    };
    const cancela = () => {
      const g = gesto.current;
      if (!g || g.yendo) return;
      if (g.fijada) irse(false); else gesto.current = null;
    };
    const baja = (e) => {
      llegar(); // si aún se estaba moviendo, termina ya
      // ¿se tocó justo la pantalla que salía? Ya no está en la página y hay que escucharla a ella
      if (!zona.contains(e.target)) seguir(e.target);
      if (e.touches.length > 1) { cancela(); return; }
      gesto.current = null;
      if (!ahora.current.orden.includes(ahora.current.screen)) return; // Notificaciones e Histórico tienen su «Volver»
      if (e.target.closest(SIN_DESLIZAR) || caja.querySelector('[data-sin-deslizar]')) return;
      const t = e.touches[0];
      gesto.current = { x0: t.clientX, x: t.clientX, y: t.clientY, t: e.timeStamp };
    };
    const mueve = (e) => {
      const g = gesto.current, t = e.touches[0];
      if (!g || g.yendo) return;
      if (!g.fijada) {
        const ax = Math.abs(t.clientX - g.x), ay = Math.abs(t.clientY - g.y);
        if (Math.max(ax, ay) < 8) return;
        if (ax < ay * 1.2) { gesto.current = null; return; } // quiere subir o bajar por la página
        g.fijada = true;
        g.x = t.clientX; // sigue al dedo desde aquí, sin dar un salto
        caja.style.transition = 'none';
      }
      if (e.cancelable) e.preventDefault();
      const { screen: de, orden } = ahora.current;
      const dx = t.clientX - g.x, lado = dx < 0 ? 1 : -1, id = orden[orden.indexOf(de) + lado];
      if (id !== g.id) setVecina(id ? { de, id, lado } : null);
      Object.assign(g, { dx, lado, id, total: (g.x0 - t.clientX) * lado }); // total: desde que se apoyó el dedo
      caja.style.transform = `translateX(${id ? dx : dx * 0.2}px)`; // sin más pestañas, cede solo un poco
    };
    const sube = (e) => {
      const g = gesto.current;
      if (!g || !g.fijada || g.yendo) { if (g && !g.yendo) gesto.current = null; return; }
      if (e.cancelable) e.preventDefault(); // que no cuente como toque
      const rapido = e.timeStamp - g.t < 300 && g.total > 35;
      irse(!!g.id && (rapido || Math.abs(g.dx) > caja.clientWidth * 0.3));
    };
    const seguir = (el) => {
      el.addEventListener('touchmove', mueve, { passive: false });
      el.addEventListener('touchend', sube);
      el.addEventListener('touchcancel', cancela);
    };
    zona.addEventListener('touchstart', baja, { passive: true });
    seguir(zona);
    return () => {
      if (gesto.current) clearTimeout(gesto.current.reloj);
      zona.removeEventListener('touchstart', baja);
      zona.removeEventListener('touchmove', mueve);
      zona.removeEventListener('touchend', sube);
      zona.removeEventListener('touchcancel', cancela);
    };
  }, [reposo]);

  const paginas = [{ id: screen }];
  if (vecina && vecina.de === screen) paginas.push(vecina);
  return (
    <div className="paginas" ref={pista}>
      {paginas.map(({ id, lado }) => (
        <div key={id} className="scr-body" aria-hidden={lado ? true : undefined} style={lado ? { left: lado * 100 + '%' } : undefined}>
          <Guardian onReset={() => setScreen('calendar')}>
            <ScreenBody screen={id} />
          </Guardian>
        </div>
      ))}
    </div>
  );
}
