# tiqlit

Haz una foto a la cuenta del restaurante, pasa el enlace y que cada uno marque lo que ha pedido. tiqlit calcula quién debe cuánto por Bizum.

## Qué hace

- **Lee el ticket en el navegador** con [Tesseract.js](https://github.com/naptha/tesseract.js). La foto no se sube a ningún sitio.
- **Permite repasar** platos, cantidades e importes, y avisa si la suma no cuadra con el total del ticket.
- **Se comparte con un enlace**, sin registro obligatorio. Los cambios de cada persona aparecen en directo.
- **Cuentas de usuario opcionales**, con amigos y grupos a los que añadir con un toque y la lista de tus cuentas. Quien entró como invitado puede guardar la suya después.
- **Se instala como app** en Android e iOS desde el navegador, y lee tickets también sin conexión.
- **Reparte platos al centro**, unidades sueltas (2 de 4 cañas) y partes desiguales.
- **Se puede corregir después**: platos, importes y personas, aunque ya esté compartida. Si dos personas editan a la vez, solo se guarda lo que ha cambiado cada una.
- **Lleva la cuenta de los pagos**: quién ha devuelto su parte y cuánto falta. Si la cuenta cambia después, muestra la diferencia.
- **Cuadra al céntimo**: lo de todos más lo que falta por marcar suma siempre el total.

## Ponerlo en marcha

Necesitas Node 24 o posterior.

```bash
npm install
npm run dev      # http://localhost:5173
```

Para producción:

```bash
npm run build
npm start        # http://localhost:3000
```

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `PORT` | `3000` | Puerto del servidor |
| `DATA_DIR` | `data` | Carpeta de la base de datos SQLite |
| `TRUST_PROXY` | sin definir | Ponla a `1` solo si hay un proxy propio delante, para limitar intentos por la IP real |

Pruebas: `npm test` y `npm run typecheck`.

## Cómo está hecho

| Carpeta | Contenido |
| --- | --- |
| `shared/` | Dinero, reparto e interpretación del ticket. Funciones puras, sin dependencias |
| `server/` | API con Hono, SQLite y avisos en directo (SSE) |
| `src/` | Interfaz en React y preparación de la foto para el OCR |

**Dinero.** Los importes son céntimos enteros. El reparto usa fracciones exactas (`BigInt`) y redondea una sola vez, al final; los céntimos sueltos van a los restos más altos. Así, tres platos de 10 € entre tres personas son 10 € por cabeza, no 10,01 €.

**OCR.** Antes de leer, la foto se pasa a gris y se iguala la iluminación para compensar sombras.

**Usuarios.** Sin correo ni teléfono: usuario, contraseña (scrypt) y un código de recuperación que se muestra una vez. En la base de datos solo se guardan resúmenes de contraseñas, códigos y sesiones. Solo se puede añadir a una cuenta a quien ya es tu amigo.

**App instalable.** Es una PWA: necesita HTTPS (o `localhost`). El service worker guarda la interfaz y el OCR, nunca los datos de las cuentas.

## Límites conocidos

- La lectura falla más con tickets arrugados, muy borrosos o con mucho ruido. Por eso siempre hay un paso de repaso.
- Los pagos se marcan a mano: tiqlit no puede comprobar los Bizum.
- Quien tenga el enlace puede ver y cambiar la cuenta. Las cuentas se borran a los 30 días.
- En iPhone, los enlaces recibidos se abren en Safari y no en la app instalada. Con usuario, la cuenta aparece también en la app.
- No hay avisos: las solicitudes y cuentas nuevas se ven al abrir la app.
- Sin la contraseña ni el código de recuperación, un usuario no se puede recuperar.
- Bizum no se abre desde la web: tiqlit prepara el resumen para enviarlo.
