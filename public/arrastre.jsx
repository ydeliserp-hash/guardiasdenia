/* ============================================================
   Arrastrar un día del calendario sobre otro
   ------------------------------------------------------------
   Con ratón, basta con mover; con el dedo hay que mantener pulsado un momento
   (si no, no se podría deslizar para cambiar de mes ni hacer scroll).
     puede(d)        → ¿se puede coger ese día?
     motivo(de, a)   → null si se puede soltar ahí, o el texto que lo explica
     aviso(texto)    → se ha soltado en un sitio no válido
     soltar(de, a)   → se ha soltado en un sitio válido
   Devuelve una función que dice si se acaba de arrastrar (para ignorar el
   clic o el deslizamiento que llegan justo después).
   ============================================================ */
function useArrastre(gridRef, opciones) {
  const op = useRef(opciones);
  op.current = opciones;
  const reciente = useRef(false);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    let g = null; // gesto en curso: { celda, de, x, y, a, espera, fantasma }

    const limpiar = () => grid.querySelectorAll('.suelta-ok,.suelta-no')
      .forEach((c) => c.classList.remove('suelta-ok', 'suelta-no'));

    const preparar = (e, x, y) => {
      const celda = e.target.closest && e.target.closest('.cell[data-dia]');
      if (!celda || !op.current.puede(+celda.dataset.dia)) return false;
      g = { celda, de: +celda.dataset.dia, x, y, a: null };
      return true;
    };
    const empezar = () => {
      const r = g.celda.getBoundingClientRect();
      const f = g.celda.cloneNode(true);
      f.classList.add('fantasma');
      Object.assign(f.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      (grid.closest('[data-theme]') || document.body).appendChild(f); // dentro del tema, por las variables CSS
      g.fantasma = f;
      g.celda.classList.add('origen');
      if (navigator.vibrate) navigator.vibrate(12);
    };
    const mover = (x, y) => {
      g.fantasma.style.transform = `translate(${x - g.x}px, ${y - g.y}px) scale(1.08)`;
      const el = document.elementFromPoint(x, y);
      const c = el && el.closest('.cell[data-dia]');
      const a = c && grid.contains(c) && c !== g.celda ? +c.dataset.dia : null;
      if (a === g.a) return;
      limpiar();
      g.a = a;
      // la marca va también en lo que se arrastra: el dedo y la propia celda tapan el destino
      const no = a && op.current.motivo(g.de, a);
      if (a) c.classList.add(no ? 'suelta-no' : 'suelta-ok');
      g.fantasma.classList.toggle('va-ok', !!a && !no);
      g.fantasma.classList.toggle('va-no', !!a && !!no);
    };
    const acabar = (soltar) => {
      const x = g;
      g = null;
      if (!x) return;
      clearTimeout(x.espera);
      if (!x.fantasma) return;
      x.fantasma.remove();
      x.celda.classList.remove('origen');
      limpiar();
      reciente.current = true;
      setTimeout(() => { reciente.current = false; }, 50); // el clic sobrante llega en el acto
      if (!soltar || !x.a) return;
      const no = op.current.motivo(x.de, x.a);
      if (no) op.current.aviso(no); else op.current.soltar(x.de, x.a);
    };

    // ---- ratón ----
    const ratonMueve = (e) => {
      if (!g) return;
      if (!g.fantasma) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
        empezar();
      }
      e.preventDefault();
      mover(e.clientX, e.clientY);
    };
    const ratonSuelta = () => {
      window.removeEventListener('mousemove', ratonMueve);
      window.removeEventListener('mouseup', ratonSuelta);
      acabar(true);
    };
    const ratonBaja = (e) => {
      if (e.button !== 0 || g || !preparar(e, e.clientX, e.clientY)) return;
      window.addEventListener('mousemove', ratonMueve);
      window.addEventListener('mouseup', ratonSuelta);
    };

    // ---- dedo ----
    const dedoBaja = (e) => {
      if (e.touches.length !== 1) { acabar(false); return; }
      const t = e.touches[0];
      if (!preparar(e, t.clientX, t.clientY)) return;
      g.espera = setTimeout(() => { if (g && !g.fantasma) { empezar(); mover(g.x, g.y); } }, 260);
    };
    const dedoMueve = (e) => {
      if (!g) return;
      const t = e.touches[0];
      if (!g.fantasma) {
        if (Math.hypot(t.clientX - g.x, t.clientY - g.y) > 10) acabar(false); // quería deslizar
        return;
      }
      e.preventDefault(); // sin esto, la página haría scroll
      mover(t.clientX, t.clientY);
    };
    const dedoSube = (e) => {
      if (g && g.fantasma) e.preventDefault();
      acabar(true);
    };

    const cancela = () => acabar(false);
    const menu = (e) => { if (g) e.preventDefault(); }; // menú de pulsación larga de Android
    const tecla = (e) => { if (e.key === 'Escape') acabar(false); };

    grid.addEventListener('mousedown', ratonBaja);
    grid.addEventListener('touchstart', dedoBaja, { passive: true });
    grid.addEventListener('touchmove', dedoMueve, { passive: false });
    grid.addEventListener('touchend', dedoSube);
    grid.addEventListener('touchcancel', cancela);
    grid.addEventListener('contextmenu', menu);
    window.addEventListener('keydown', tecla);
    return () => {
      acabar(false);
      grid.removeEventListener('mousedown', ratonBaja);
      grid.removeEventListener('touchstart', dedoBaja);
      grid.removeEventListener('touchmove', dedoMueve);
      grid.removeEventListener('touchend', dedoSube);
      grid.removeEventListener('touchcancel', cancela);
      grid.removeEventListener('contextmenu', menu);
      window.removeEventListener('keydown', tecla);
      window.removeEventListener('mousemove', ratonMueve);
      window.removeEventListener('mouseup', ratonSuelta);
    };
  }, []); // eslint-disable-line

  return useCallback(() => reciente.current, []);
}
