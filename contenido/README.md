# Contenido diario de IMPRESSION

Cada día prepara una publicación para Instagram y Facebook y una pieza para la TV. Nada se publica sin aprobarlo en el panel.

## Uso diario

1. Desde el iPhone, abre **Box → Contenido IMPRESSION → 1-Fotos nuevas** y sube las fotos. Si un día no hay fotos nuevas, se usan las de la página web.
2. Abre el panel en el celular y entra a **Contenido por aprobar**.
3. Corrige el texto si hace falta y pulsa **Aprobar y publicar**, **Pedir un cambio** o **Descartar**.

Los cambios pedidos se atienden en la siguiente hora en punto, de 8 a. m. a 6 p. m. No subas fotos de clientes, niños o documentos sin permiso: OpenAI las procesa y pueden terminar publicadas.

## Instalar (una vez, en el computador de IMPRESSION)

Necesita Windows, una suscripción de ChatGPT de pago y Chrome o Edge. Debe estar encendido, con la sesión de Windows abierta, para preparar el contenido.

1. Instala **Box Drive** (box.com/drive) e inicia sesión con la cuenta de IMPRESSION.
2. En ese computador, entra al panel, abre **Contenido por aprobar → Conectar el computador** y descarga el archivo.
3. Abre **Instalar.cmd** y sigue lo que pida.

Para actualizar, abre de nuevo `Instalar.cmd` desde la versión nueva.

## Cómo funciona

- `generar.mjs` reúne fotos y artículos, consulta a ChatGPT y envía la propuesta. `diseno.mjs` monta las piezas y `nube.mjs` habla con Firestore. `instrucciones.md` define el tono y los límites.
- Usa Codex con la sesión de ChatGPT, nunca claves API. Consume el cupo del plan; si se agota, ese intento falla y se repite a la hora siguiente.
- ChatGPT solo elige foto y textos. El precio sale del catálogo, se rechaza cualquier precio escrito por ChatGPT y no se usan precios menores de $500.
- Las fotos no se modifican: se colocan completas dentro del diseño.
- Las imágenes quedan privadas en Firestore hasta aprobarlas. Al aprobar se suben a ImgBB y salen por Make y `tv_cartelera`. La TV conserva las últimas 5 piezas diarias.
- Si una propuesta queda en **Revisar antes de repetir**, mira primero las redes: pudo haberse publicado.

## Archivos del computador

En `%LOCALAPPDATA%\IMPRESSION-contenido`: `registro.txt` (último intento), `historial.json`, `config.json` y `conexion-contenido.json`. Este último es una clave: no se comparte ni se sube a Box. Su cuenta solo puede crear propuestas. Para anularla, descarga otra conexión desde el panel.

Prueba manual: `node generar.mjs --prueba` guarda en `2-Propuestas` sin enviar al panel. `--otra` prepara una adicional.

## Límites

- Los videos aún no se usan. TikTok no se publica desde aquí.
- Para desinstalar, borra la tarea `IMPRESSION contenido diario` del Programador de tareas y la carpeta anterior.
