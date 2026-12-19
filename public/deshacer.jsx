/* ============================================================
   Deshacer y rehacer en la edición del calendario
   ------------------------------------------------------------
   Cada cambio se apunta como { y, m, texto, dias: [{ d, antes, despues }] }.
   Deshacer devuelve esos días a «antes»; rehacer, a «despues».
   Vive en AppProvider: se puede ir a otra pestaña y volver. Se olvida al
   cerrar la app o la sesión.
   ============================================================ */
const MAX_DESHACER = 50;

function useDeshacer() {
  const pila = useRef({ atras: [], adelante: [] });
  const cola = useRef(Promise.resolve());
  const [, pintar] = useState(0);

  return useMemo(() => {
    const repinta = () => pintar((n) => n + 1);
    // Las escrituras van de una en una y en orden: si se pulsa Ctrl+Z antes de
    // que termine de guardarse el cambio anterior, espera su turno.
    const enCola = (fn) => {
      const p = cola.current.then(fn);
      cola.current = p.catch(() => {});
      return p;
    };
    const mover = (desde, hacia, alReves) => enCola(async () => {
      const c = pila.current[desde].pop();
      if (!c) return null;
      try {
        await API.restaurarDias(c.dias.map((x) => ({
          fecha: API.iso(c.y, c.m, x.d), antes: alReves ? x.despues : x.antes, despues: alReves ? x.antes : x.despues,
        })));
        pila.current[hacia].push(c);
        return c;
      } catch (e) {
        if (!e.status) pila.current[desde].push(c); // sin conexión: se podrá volver a intentar
        throw e;                                    // si el servidor dice que no, ese cambio ya no se puede deshacer
      } finally { repinta(); }
    });
    return {
      /** Apunta un cambio y lo guarda. Si el servidor lo rechaza, se borra del apunte. */
      anotar(cambio, guardar) {
        const p = pila.current;
        p.atras.push(cambio);
        if (p.atras.length > MAX_DESHACER) p.atras.shift();
        p.adelante = [];
        repinta();
        return enCola(guardar).catch((e) => {
          pila.current.atras = pila.current.atras.filter((c) => c !== cambio);
          repinta();
          throw e;
        });
      },
      deshacer: () => mover('atras', 'adelante', true),
      rehacer: () => mover('adelante', 'atras', false),
      limpiar() { pila.current = { atras: [], adelante: [] }; repinta(); },
      get hayAtras() { return pila.current.atras.length > 0; },
      get hayAdelante() { return pila.current.adelante.length > 0; },
    };
  }, []);
}
