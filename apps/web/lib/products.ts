/*
 * Productos de 3R para /productos (2 dic 2026, pedido de Rigoberto: mostrar todo lo que hace 3R como un solo
 * ecosistema). Precios: los de lib/services.ts, los paquetes de página y /software. Cada botón abre WhatsApp con el
 * mensaje armado: ninguno lleva a las apps (Restaurant Control y Asistencia viven aparte y no se enlazan desde aquí).
 * Solo se anuncia lo que ya funciona; lo que se está construyendo no sale hasta que esté listo.
 */
import { ATTENDANCE_PRICE, ATTENDANCE_SETUP, ATTENDANCE_SETUP_WITH_PAGE, SERVICES, type ServiceKey } from './services';

export type ProductGroup = 'presencia' | 'restaurantes' | 'clientes' | 'equipo';

export const GROUP_LABEL: Record<ProductGroup, { title: string; text: string }> = {
  presencia: { title: 'Que te encuentren y te compren', text: 'Tu negocio en internet, en Google y en el WhatsApp de tus clientes.' },
  restaurantes: { title: 'Para restaurantes y bares', text: 'Desde la carta en la mesa hasta el cierre de caja.' },
  clientes: { title: 'Que tus clientes vuelvan', text: 'Para que el que te compró una vez te vuelva a comprar.' },
  equipo: { title: 'Tu equipo y tu empresa', text: 'Horarios, documentos, clientes y tareas, sin papeles.' },
};

export type Product = {
  slug: string;
  name: string;
  group: ProductGroup;
  /** Tono del ícono y los acentos (oklch). */
  hue: number;
  icon: 'globe' | 'qr' | 'utensils' | 'clock' | 'star' | 'bag' | 'chat' | 'briefcase' | 'search';
  /** Una frase: para quién y qué resuelve. */
  tagline: string;
  /** El problema de hoy, en palabras del dueño del negocio. */
  problem: string;
  features: string[];
  /** Lo que gana el negocio. */
  wins: string[];
  price: string;
  priceNote: string;
  extra?: string;
  whatsapp: string;
  faqs: { q: string; a: string }[];
  /** Otra página de 3R con más detalle (nunca una app). */
  more?: { href: string; label: string };
};

const service = (key: ServiceKey) => {
  const found = SERVICES.find((s) => s.key === key);
  if (!found) throw new Error(`Falta el servicio ${key}`);
  return found;
};

const menu = service('menu');
const loyalty = service('loyalty');
const store = service('store');
const chatbot = service('chatbot');
const google = service('google');

export const PRODUCTS: Product[] = [
  {
    slug: 'pagina-web',
    name: 'Página web',
    group: 'presencia',
    hue: 275,
    icon: 'globe',
    tagline: 'Tu negocio abierto en internet las 24 horas, con tus productos, tus precios y un botón directo a tu WhatsApp.',
    problem: 'Te escriben a preguntar lo mismo todo el día: dónde quedan, a qué hora abren, cuánto vale. Y el que no encuentra la respuesta se va con otro.',
    features: [
      'Diseño a medida con tu logo y tus colores',
      'Se ve bien en celular, tablet y computador',
      'Botón de WhatsApp y tus datos de contacto',
      'Formulario de contacto y mapa de ubicación (desde Sitio para tu Negocio)',
      'Posicionamiento en Google (SEO)',
      'Tu propio dominio .com conectado (Presencia Completa)',
      'Entrega desde 5 días hábiles',
    ],
    wins: ['Menos mensajes preguntando lo mismo', 'Clientes que llegan listos para pedir', 'Una imagen seria para mostrar en tus redes y tarjetas'],
    price: '$550.000',
    priceNote: 'desde',
    extra:
      'Página Esencial $550.000 + $60.000 al mes · Sitio para tu Negocio $950.000 + $120.000 al mes · Presencia Completa $1.800.000 + $200.000 al mes. Lo mensual es hosting y mantenimiento.',
    whatsapp: 'Hola, quiero una página web para mi negocio',
    faqs: [
      { q: '¿Qué necesito para empezar?', a: 'Tu logo (si lo tienes), fotos de tu negocio y tus productos con precio. Si te falta algo, te ayudamos a armarlo.' },
      { q: '¿Puedo cambiar precios después?', a: 'Sí. Nos escribes por WhatsApp y lo cambiamos, o lo haces tú mismo si tienes el módulo Página web del software para empresas.' },
      { q: '¿Cómo pago?', a: 'En línea con Wompi o por transferencia. Escríbenos por WhatsApp y te explicamos cada paso.' },
    ],
    more: { href: '/#paquetes', label: 'Ver los paquetes' },
  },
  {
    slug: 'menu-qr',
    name: 'Menú digital con QR',
    group: 'restaurantes',
    hue: 30,
    icon: 'qr',
    tagline: menu.pitch,
    problem: 'Las cartas de papel se manchan, se rompen y cada vez que sube un precio hay que volver a imprimir. Y el cliente espera a que le traigan una.',
    features: menu.includes,
    wins: ['Cambias un precio y el QR impreso sigue sirviendo', 'El cliente ve fotos y pide más rápido', 'Funciona en español, inglés y más idiomas (menú completo)'],
    price: menu.price,
    priceNote: menu.priceNote,
    extra: menu.extra,
    whatsapp: menu.whatsapp,
    faqs: [
      { q: '¿El cliente tiene que bajar una aplicación?', a: 'No. Escanea el QR con la cámara del celular y la carta se abre en el navegador.' },
      { q: '¿Qué pasa si cambio un plato?', a: 'Lo actualizamos y el mismo QR impreso sigue funcionando. Con el plan de cambios ($40.000 al mes) lo hacemos las veces que quieras.' },
    ],
  },
  {
    slug: 'restaurant-control',
    name: 'Restaurant Control',
    group: 'restaurantes',
    hue: 150,
    icon: 'utensils',
    tagline: 'El sistema para manejar tu restaurante o bar: mesas, pedidos, cocina, caja e inventario, desde el celular o la tablet.',
    problem: 'Comandas en papelitos que se pierden, la caja que no cuadra al cierre y el licor que se acaba sin que nadie sepa a dónde se fue.',
    features: [
      'Plano de tus mesas, por pisos o zonas: el mesero toma el pedido desde el celular',
      'Comandas impresas o en pantalla para cocina y barra, y copia de cada pedido en caja',
      'Opciones para armar un plato (sopa, arroz, proteína, bebida)',
      'Caja, cobro en efectivo, datáfono o transferencia, y cierre de turno de cada mesero',
      'Inventario con recetas que se descuenta solo con cada venta, por barra y por cocina',
      'Facturas de compra con foto: la inteligencia artificial lee la factura y suma al inventario',
      'Tablero del dueño con ventas, propinas, gastos y resumen del día escrito con IA',
      'En español e inglés, y cada persona entra con su PIN',
    ],
    wins: ['Sabes cuánto vendiste y cuánto queda en bodega sin contar a mano', 'Ningún pedido se pierde entre la mesa y la cocina', 'Ves quién hizo cada cosa'],
    price: '$119.000',
    priceNote: 'desde, al mes por sede',
    extra: 'Esencial $119.000 y Completo $189.000 al mes por sede. Instalación $350.000, o $200.000 si también haces tu página con nosotros.',
    whatsapp: 'Hola, quiero Restaurant Control para mi restaurante',
    faqs: [
      { q: '¿Hay que instalar un programa?', a: 'No. Funciona en el navegador del celular, la tablet o el computador. Para las comandas impresas se pone un pequeño programa en el computador de caja.' },
      { q: '¿Sirve para un bar sin cocina?', a: 'Sí. Se puede trabajar solo con barra y cada mesero puede cobrar sus propias mesas.' },
      { q: '¿Lo puedo probar?', a: 'Escríbenos por WhatsApp y te mostramos cómo funciona con un restaurante de prueba.' },
    ],
    more: { href: '/software#restaurantes', label: 'Ver los planes' },
  },
  {
    slug: 'asistencia-qr',
    name: 'Control de asistencia con QR',
    group: 'equipo',
    hue: 200,
    icon: 'clock',
    tagline: 'Tus empleados marcan entrada y salida con el celular escaneando un QR en la entrada. Tú ves las horas de cada uno.',
    problem: '¿Quién llegó tarde? ¿Cuántas horas trabajó cada uno esta quincena? Con planillas de papel o mensajes, nunca se sabe con certeza.',
    features: [
      'Una tablet en la entrada muestra un QR que cambia cada 30 segundos: una foto del QR no sirve desde la casa',
      'El empleado escanea, toca su nombre y pone su PIN, que él mismo crea',
      'El turno se reconoce solo por la hora de llegada',
      'Reporte por semana: horas, llegadas tarde, salidas temprano y jornadas sin salida',
      'Descarga para Excel lista para la nómina',
      'Acceso de solo lectura para los jefes o socios',
      'En español e inglés',
    ],
    wins: ['Horas exactas de cada empleado sin sumar a mano', 'Nadie marca por otro', 'La nómina sale en minutos'],
    price: ATTENDANCE_PRICE,
    priceNote: 'al mes',
    extra: `Instalación ${ATTENDANCE_SETUP}, o ${ATTENDANCE_SETUP_WITH_PAGE} si también haces tu página con nosotros.`,
    whatsapp: 'Hola, quiero el control de asistencia con QR para mis empleados',
    faqs: [
      { q: '¿Qué necesito?', a: 'Una tablet o un celular viejo en la entrada, con internet. Cada empleado usa su propio celular.' },
      { q: '¿Y si un empleado olvida su PIN?', a: 'Desde el panel se reinicia y lo vuelve a crear en su próxima marcación.' },
    ],
  },
  {
    slug: 'tarjeta-de-sellos',
    name: 'Tarjeta de sellos con QR',
    group: 'clientes',
    hue: 88,
    icon: 'star',
    tagline: loyalty.pitch,
    problem: 'Las tarjetas de cartón se pierden y se olvidan en la casa. Y no sabes quiénes son tus clientes fieles.',
    features: loyalty.includes,
    wins: ['Clientes que vuelven por su premio', 'Sabes quiénes son tus clientes más fieles', 'Cada sello queda registrado: quién lo puso y cuándo'],
    price: loyalty.price,
    priceNote: loyalty.priceNote,
    extra: loyalty.extra,
    whatsapp: loyalty.whatsapp,
    faqs: [{ q: '¿El cliente baja una aplicación?', a: 'No. Se registra desde el navegador de su celular y ahí ve sus sellos.' }],
  },
  {
    slug: 'tienda-en-linea',
    name: 'Tienda en línea',
    group: 'presencia',
    hue: 330,
    icon: 'bag',
    tagline: store.pitch,
    problem: 'Vender por WhatsApp foto por foto y precio por precio toma horas, y las plataformas grandes cobran en dólares.',
    features: store.includes,
    wins: ['Tus clientes compran solos, a cualquier hora', 'Ves cada pedido y su estado en un solo lugar', 'Sin comisiones en dólares por cada venta'],
    price: store.price,
    priceNote: store.priceNote,
    extra: store.extra,
    whatsapp: store.whatsapp,
    faqs: [{ q: '¿Puedo cargar más productos después?', a: 'Sí. Cargamos los primeros 50 y después tú agregas los que quieras desde tu panel.' }],
  },
  {
    slug: 'chatbot-whatsapp',
    name: 'Chatbot de WhatsApp con IA',
    group: 'clientes',
    hue: 160,
    icon: 'chat',
    tagline: chatbot.pitch,
    problem: 'Te escriben de noche, en domingo o cuando estás atendiendo, y el que no recibe respuesta rápido le escribe a otro.',
    features: chatbot.includes,
    wins: ['Respuestas al momento, de día y de noche', 'Tu equipo atiende solo lo que necesita una persona', 'Cada cliente queda guardado'],
    price: chatbot.price,
    priceNote: chatbot.priceNote,
    extra: chatbot.extra,
    whatsapp: chatbot.whatsapp,
    faqs: [{ q: '¿Responde cosas que no sabe?', a: 'No. Responde con la información que tú le das y, si no sabe o piden hablar con alguien, avisa a tu equipo.' }],
  },
  {
    slug: 'google-y-resenas',
    name: 'Perfil de Google y reseñas',
    group: 'presencia',
    hue: 50,
    icon: 'search',
    tagline: google.pitch,
    problem: 'Te buscan en Google Maps y aparece una ficha sin fotos, con el horario viejo o sin teléfono. Y los clientes contentos no dejan reseña.',
    features: google.includes,
    wins: ['Apareces con buena cara cuando te buscan', 'Más reseñas de tus clientes felices', 'Más llamadas y visitas desde el mapa'],
    price: google.price,
    priceNote: google.priceNote,
    whatsapp: google.whatsapp,
    faqs: [{ q: '¿Pueden borrar una reseña mala?', a: 'No, eso solo lo decide Google. Te enseñamos a responderla bien, que es lo que más pesa para quien la lee.' }],
  },
  {
    slug: 'software-para-empresas',
    name: 'Software para empresas',
    group: 'equipo',
    hue: 240,
    icon: 'briefcase',
    tagline: 'Clientes, empleados, documentos, cotizaciones, tienda, WhatsApp e inteligencia artificial en una sola plataforma. Enciendes solo lo que usas.',
    problem: 'Una hoja de Excel para el inventario, otra para los clientes, el correo por un lado y la página por otro. Y todo pasa por ti.',
    features: [
      'Lista de clientes con su historial, cotizaciones y campañas de correo',
      'Portal del empleado: permisos, vacaciones, comunicados, documentos y cursos',
      'Generador de documentos y certificados en PDF',
      'Inventario, tickets, calendario y encuestas',
      'Tu página web y tu tienda, que tú mismo actualizas',
      'Asistente con IA que responde con la información de tu empresa',
      'Cada persona con su rol: ve solo lo que le toca',
    ],
    wins: ['Todo en un solo lugar', 'Tu equipo resuelve solo lo de siempre', 'Pagas solo los módulos que usas'],
    price: '$15.000',
    priceNote: 'desde, por módulo al mes',
    whatsapp: 'Hola, quiero conocer el software para empresas de 3R',
    faqs: [{ q: '¿Tengo que pagar lo que no uso?', a: 'No. Pagas solo los módulos que tienes encendidos y puedes cambiarlos cuando quieras.' }],
    more: { href: '/software', label: 'Ver los módulos' },
  },
];

export const productBySlug = (slug: string) => PRODUCTS.find((p) => p.slug === slug);

export const PRODUCT_GROUPS: ProductGroup[] = ['presencia', 'restaurantes', 'clientes', 'equipo'];
