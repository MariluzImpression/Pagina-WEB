// Lectura y envío a Firestore con la cuenta limitada del generador (solo crea propuestas).
const PROYECTO = process.env.CONTENIDO_PROYECTO || 'impression-web-82c33';
const API_KEY = 'AIzaSyCpgNwZmq3rgC6ED9DZwWSRv9_DUxV3K-Y'; // identificador público de la web, el mismo de admin.js; no da permisos
const FIRESTORE = process.env.CONTENIDO_FIRESTORE || 'https://firestore.googleapis.com';
const IDENTIDAD = process.env.CONTENIDO_IDENTIDAD || 'https://identitytoolkit.googleapis.com';
const DOCS = `projects/${PROYECTO}/databases/(default)/documents`;

const deValor = (v) => {
    const [t, x] = Object.entries(v)[0];
    if (t === 'integerValue' || t === 'doubleValue') return Number(x);
    if (t === 'mapValue') return deCampos(x.fields);
    if (t === 'arrayValue') return (x.values || []).map(deValor);
    return x;
};
const deCampos = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, deValor(v)]));
const textos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { stringValue: String(v) }]));

async function pedir(url, opciones = {}) {
    const r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(180000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${new URL(url).hostname} respondió ${r.status}: ${d.error?.message || ''}`.slice(0, 300));
    return d;
}

export async function leerColeccion(nombre) {
    const salida = [];
    let pagina = '';
    do {
        const d = await pedir(`${FIRESTORE}/v1/${DOCS}/${nombre}?pageSize=100${pagina && '&pageToken=' + encodeURIComponent(pagina)}`);
        for (const x of d.documents || []) salida.push({ id: `${nombre}/${x.name.split('/').pop()}`, ...deCampos(x.fields) });
        pagina = d.nextPageToken || '';
    } while (pagina);
    return salida;
}

export async function conectar(conexion) {
    if (!conexion) throw new Error('Falta el archivo de conexión con el panel. Ejecuta Instalar.cmd.');
    const s = await pedir(`${IDENTIDAD}/v1/accounts:signInWithPassword?key=${API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: conexion.correo, password: conexion.clave, returnSecureToken: true })
    });
    return { authorization: `Bearer ${s.idToken}`, 'Content-Type': 'application/json' };
}

export async function leerPropuestas(headers) {
    const d = await pedir(`${FIRESTORE}/v1/${DOCS}:runQuery`, {
        method: 'POST', headers,
        body: JSON.stringify({ structuredQuery: {
            from: [{ collectionId: 'contenido_propuestas' }],
            orderBy: [{ field: { fieldPath: 'creada_en' }, direction: 'DESCENDING' }], limit: 60
        } })
    });
    return d.filter(x => x.document).map(x => ({ ...deCampos(x.document.fields), id: x.document.name.split('/').pop() }));
}

// La propuesta, su foto y su video entran juntos o no entra ninguna
export async function enviar(headers, id, propuesta, archivos) {
    const name = `${DOCS}/contenido_propuestas/${id}`;
    const currentDocument = { exists: false };
    await pedir(`${FIRESTORE}/v1/${DOCS}:commit`, {
        method: 'POST', headers,
        body: JSON.stringify({ writes: [
            { update: { name, fields: textos(propuesta) }, updateTransforms: [{ fieldPath: 'creada_en', setToServerValue: 'REQUEST_TIME' }], currentDocument },
            ...Object.entries(archivos).map(([k, b]) => ({ update: { name: `${name}/archivos/${k}`, fields: { jpg: { bytesValue: b.toString('base64') } } }, currentDocument }))
        ] })
    });
}
