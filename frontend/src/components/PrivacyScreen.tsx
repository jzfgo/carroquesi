import { usePageTitle } from '../hooks/usePageTitle'
import { getAnalyticsProvider } from '../lib/analytics'
import type { PrivacyContact } from '../lib/privacyContact'
import './PrivacyScreen.css'

interface Props {
  contact: PrivacyContact
}

export function PrivacyScreen({ contact }: Props) {
  usePageTitle('Privacidad')
  const analytics = getAnalyticsProvider()
  const email = <a href={`mailto:${contact.email}`}>{contact.email}</a>

  return (
    <main className="privacy">
      <a href="/">CarroQueSí</a>
      <h1>Política de privacidad</h1>
      <p>Última actualización: 31 de diciembre de 2026.</p>

      <h2>Quién responde de tus datos</h2>
      <p>
        {contact.controller}. Para cualquier duda o petición, escribe a {email}.
      </p>

      <h2>Qué datos guardamos y para qué</h2>
      <ul>
        <li>
          <strong>Tu cuenta.</strong> Nombre, correo y foto de tu cuenta de
          Google, y tu zona horaria. Sirven para que entres y para que los demás
          miembros de tus listas sepan quién eres.
        </li>
        <li>
          <strong>Tus listas y compras.</strong> Productos, precios, tiendas,
          fechas y quién añade o compra cada cosa. Las ven todos los miembros de
          la lista.
        </li>
        <li>
          <strong>Tus tickets</strong>, solo si activas el escaneo. Guardamos la
          foto o el PDF y lo que se lee en él. También los ven los miembros de
          la lista.
        </li>
        <li>
          <strong>Nombres de productos aprendidos.</strong> Cuando confirmas a
          qué producto corresponde una línea de un ticket, lo recordamos. Puede
          ayudar a leer los tickets de otras personas, que no ven quién lo
          confirmó.
        </li>
        <li>
          <strong>Notificaciones.</strong> Si las activas, un identificador de
          tu dispositivo para enviártelas.
        </li>
        <li>
          <strong>Informe mensual.</strong> Si eres propietario de una lista,
          podemos enviarte por correo un resumen del gasto. Cada correo trae un
          enlace para dejar de recibirlo.
        </li>
        <li>
          <strong>Acceso anticipado.</strong> El correo que nos dejas, solo para
          avisarte cuando haya un hueco.
        </li>
        <li>
          <strong>Comentarios.</strong> Lo que nos escribes desde la app, el
          correo si lo indicas y el navegador que usas.
        </li>
      </ul>
      <p>
        Tratamos los datos de tu cuenta, tus listas y tus compras para darte el
        servicio que pides. El escaneo de tickets, la clasificación de
        productos, las notificaciones
        {analytics?.needsConsent
          ? ', el acceso anticipado y la medición de visitas'
          : ' y el acceso anticipado'}{' '}
        dependen de tu permiso, que puedes retirar cuando quieras. El resto se
        basa en nuestro interés en mantener y mejorar la app. No vendemos tus
        datos ni los usamos para publicidad.
      </p>

      <h2>Inteligencia artificial</h2>
      <p>
        Si activas el escaneo, enviamos el ticket a la IA de Google (Gemini)
        para leerlo. Si activas la clasificación de productos, le enviamos los
        nombres y marcas de las listas de las que eres propietario. Las dos
        cosas se desactivan en Ajustes.
      </p>

      <h2>Cookies y datos en tu dispositivo</h2>
      <p>
        La app guarda en tu navegador lo que necesita para funcionar: tu sesión,
        tus preferencias y una copia de tus listas para verlas sin conexión, con
        las miniaturas de los tickets que ya has visto. Esa copia se borra al
        cerrar sesión.
      </p>
      {analytics && (
        <p>
          En la página de acceso anticipado usamos {analytics.name} para saber
          cuánta gente llega y desde dónde.{' '}
          {analytics.needsConsent && (
            <>
              Solo se activa y crea cookies si lo aceptas. Puedes cambiar de
              opinión en esa misma página, en «Cambiar cookies».{' '}
            </>
          )}
          <a href={analytics.privacyUrl} target="_blank" rel="noreferrer">
            Cómo usa los datos {analytics.name}
          </a>
          .
        </p>
      )}

      <h2>Quién más recibe datos</h2>
      <ul>
        <li>
          <strong>Google</strong>: inicio de sesión, alojamiento de la app y de
          los tickets, notificaciones
          {analytics?.id === 'google' ? ', IA y medición de visitas' : ' e IA'}.
        </li>
        <li>
          <strong>Neon</strong>: base de datos.
        </li>
        <li>
          <strong>Resend</strong>: envío de correos.
        </li>
        <li>
          <strong>jsDelivr</strong>: sirve el lector de códigos de barras y
          recibe tu dirección IP al cargarlo.
        </li>
        <li>
          <strong>Open Food Facts</strong> y sus proyectos hermanos: reciben el
          código de barras de un producto, sin datos tuyos.
        </li>
      </ul>
      <p>Algunos pueden tratar datos fuera de la Unión Europea.</p>

      <h2>Cuánto tiempo los guardamos</h2>
      <p>
        Tus listas, compras y tickets, mientras exista la lista. Los datos de tu
        cuenta, el correo del acceso anticipado y tus comentarios, hasta que nos
        pidas borrarlos. Las copias de seguridad de la base de datos se eliminan
        a los 30 días.
      </p>

      <h2>Tus derechos</h2>
      <p>
        Puedes pedirnos ver, corregir, borrar o llevarte tus datos, limitar su
        uso u oponerte a él. Escribe a {email}. Si crees que no lo hemos hecho
        bien, puedes reclamar ante la{' '}
        <a href="https://www.aepd.es" target="_blank" rel="noreferrer">
          Agencia Española de Protección de Datos
        </a>
        .
      </p>
    </main>
  )
}
