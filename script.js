import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  collection,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

/* =========================================================================
   1. CONEXIÓN FIREBASE (Autenticación real + perfiles)
   ========================================================================= */
const appId = "zepython";
let db = null;
let auth = null;
let fbUser = null;
let stopAccountsListener = null;
let stopMessagesListener = null;

function emailToDocId(email) {
  return String(email || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
}

function firebaseErrorMessage(error) {
  const code = error && error.code ? error.code : "";
  const messages = {
    "auth/email-already-in-use": "Ese correo ya tiene una cuenta. Inicia sesión.",
    "auth/invalid-email": "El correo electrónico no tiene un formato válido.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/user-not-found": "No existe una cuenta con ese correo.",
    "auth/wrong-password": "Correo o contraseña incorrectos.",
    "auth/too-many-requests": "Demasiados intentos. Espera un momento e inténtalo otra vez.",
    "auth/network-request-failed": "No hay conexión. Revisa tu internet e inténtalo de nuevo.",
    "permission-denied": "Firebase rechazó el acceso. Revisa las reglas de Firestore.",
    "unavailable": "Firebase no está disponible en este momento. Inténtalo nuevamente."
  };
  return messages[code] || ("No se pudo completar la operación. " + (error && error.message ? error.message : ""));
}

async function saveUserToCloud(user) {
  if (!db || !fbUser || !user || !user.email) return;
  try {
    const ref = doc(db, "accounts", fbUser.uid);
    await setDoc(ref, {
      uid: fbUser.uid,
      email: user.email,
      name: user.name,
      career: user.career,
      avatar: user.avatar,
      xp: user.xp || 0,
      dailyXp: user.dailyXp || 0,
      dailyGoal: user.dailyGoal || 60,
      streak: user.streak || 1,
      hearts: user.hearts == null ? 5 : user.hearts,
      activeCourse: user.activeCourse || "caldif",
      completedLessons: user.completedLessons || [],
      createdAt: user.createdAt || Date.now()
    }, { merge: true });
  } catch (err) {
    console.error("Error guardando perfil:", err);
    showToast(firebaseErrorMessage(err), "error");
  }
}

async function initCloudSystem() {
  if (!firebaseConfig || !firebaseConfig.apiKey || String(firebaseConfig.apiKey).includes("PEGA_AQUI")) {
    State.dbReady = true;
    render();
    showToast("Falta configurar firebase-config.js con los datos de tu proyecto Firebase.", "error");
    return;
  }

  try {
    const fbApp = initializeApp(firebaseConfig);
    auth = getAuth(fbApp);
    db = getFirestore(fbApp);

    onAuthStateChanged(auth, async function (user) {
      fbUser = user || null;

      if (stopAccountsListener) stopAccountsListener();
      if (stopMessagesListener) stopMessagesListener();

      if (!user) {
        State.currentUserEmail = null;
        State.dbReady = true;
        State.accounts = {};
        State.messages = [];
        render();
        return;
      }

      // Perfiles públicos básicos para mostrar compañeros y ranking.
      const accountsCol = collection(db, "accounts");
      stopAccountsListener = onSnapshot(accountsCol, function (snapshot) {
        const loaded = {};
        snapshot.forEach(function (docSnap) {
          const data = docSnap.data();
          if (data && data.email) loaded[data.email] = data;
        });
        State.accounts = loaded;
        State.dbReady = true;

        const ownProfile = loaded[user.email];
        if (ownProfile) {
          State.currentUserEmail = user.email;
        }
        render();
      }, function (err) {
        console.error("Error leyendo perfiles:", err);
        State.dbReady = true;
        showToast(firebaseErrorMessage(err), "error");
        render();
      });

      // Mensajería existente del proyecto.
      const messagesCol = collection(db, "artifacts", appId, "public", "data", "messages");
      stopMessagesListener = onSnapshot(messagesCol, function (snapshot) {
        const msgs = [];
        snapshot.forEach(function (docSnap) {
          const data = docSnap.data();
          if (data) msgs.push(data);
        });
        msgs.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
        State.messages = msgs;
        if (State.activeTab === "messages") {
          render();
          scrollChatToBottom();
        }
      }, function (err) {
        console.error("Error leyendo mensajes:", err);
        showToast("No se pudieron cargar los mensajes. Revisa las reglas de Firestore.", "error");
      });

      // Recupera el perfil del usuario al volver a abrir la página.
      try {
        const profileSnap = await getDoc(doc(db, "accounts", user.uid));
        if (profileSnap.exists()) {
          const profile = profileSnap.data();
          State.accounts[profile.email] = profile;
          State.currentUserEmail = profile.email;
        } else {
          State.currentUserEmail = null;
        }
      } catch (err) {
        console.error("No se pudo recuperar el perfil:", err);
      }
      State.dbReady = true;
      render();
    });
  } catch (err) {
    console.error("Error inicializando Firebase:", err);
    State.dbReady = true;
    render();
    showToast(firebaseErrorMessage(err), "error");
  }
}

    /* =========================================================================
       2. MOTOR DE SONIDO (Web Audio API envuelto en try/catch)
       ========================================================================= */
    const SoundFX = {
      ctx: null,
      muted: false,
      init() {
        try {
          if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) this.ctx = new AudioCtx();
          }
          if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
          }
        } catch (e) {
          // Silenciar si el navegador bloquea audio
        }
      },
      tone(freq, type, duration, delay, volume) {
        if (this.muted) return;
        try {
          this.init();
          if (!this.ctx) return;
          const now = this.ctx.currentTime + (delay || 0);
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = type || 'sine';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(volume || 0.12, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + duration);
        } catch (e) {
          // Silenciar error de audio
        }
      },
      correct() {
        this.tone(523.25, 'sine', 0.13, 0, 0.14);
        this.tone(659.25, 'sine', 0.22, 0.09, 0.16);
      },
      wrong() {
        this.tone(220, 'triangle', 0.16, 0, 0.15);
        this.tone(170, 'triangle', 0.24, 0.11, 0.15);
      },
      victory() {
        this.tone(523.25, 'sine', 0.14, 0, 0.14);
        this.tone(659.25, 'sine', 0.14, 0.1, 0.14);
        this.tone(783.99, 'sine', 0.14, 0.2, 0.15);
        this.tone(1046.5, 'sine', 0.38, 0.3, 0.17);
      },
      click() {
        this.tone(440, 'sine', 0.04, 0, 0.05);
      }
    };

    /* =========================================================================
       4. CATÁLOGO DE 13 CURSOS UNIVERSITARIOS (3 LECCIONES x 4 PREGUNTAS)
       Incluye los cursos del I Ciclo de FIIS-UNI (Sistemas, Industrial, Software e IA)
       ========================================================================= */
    const CAREERS = [
      'Ingeniería de Sistemas',
      'Ingeniería de Software',
      'Ingeniería Industrial',
      'Ingeniería en Inteligencia Artificial'
    ];

    const AVATARS = ['🎓', '🐍', '🦊', '🦉', '🚀', '🧠', '⚡', '🏆'];

    const COURSES = {
    /* ----- PRIMER CICLO FIIS-UNI (Ing. de Sistemas e Ing. Industrial) ----- */
      caldif: {
        id: 'caldif',
        title: 'Cálculo Diferencial (BMA01)',
        shortTitle: 'Cálculo Dif.',
        emoji: '📈',
        bg: 'linear-gradient(135deg, #3B82F6, #1D4ED8)',
        description: 'I Ciclo FIIS-UNI (Sistemas e Industrial): funciones, límites, derivadas y sus aplicaciones.',
        lessons: [
          {
            id: 'cald-1',
            title: 'Funciones y Límites',
            icon: '♾️',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es el dominio de f(x) = √(x − 4)?',
                options: ['x ≤ 4', 'Todos los reales', 'x ≥ 4', 'x > 4'],
                answer: 'x ≥ 4',
                explanation: 'El radicando debe ser mayor o igual que cero: x − 4 ≥ 0, es decir, x ≥ 4.'
              },
              {
                type: 'mc',
                prompt: '¿Cuánto vale lim (x → 2) de (x² − 4)/(x − 2)?',
                options: ['0', '2', '4', 'No existe'],
                answer: '4',
                explanation: 'Se factoriza: (x − 2)(x + 2)/(x − 2) = x + 2, y al evaluar en x = 2 se obtiene 4.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Si los límites laterales en x = a son distintos, entonces el límite de f(x) cuando x → a no existe.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Para que el límite exista, los límites por la izquierda y por la derecha deben coincidir.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Una función f es continua en x = a si lim (x → a) f(x) = ____.',
                options: ['0', 'f(a)', '∞', 'f(0)'],
                answer: 'f(a)',
                explanation: 'La continuidad exige que f(a) exista, que el límite exista y que ambos valores sean iguales.'
              }
            ]
          },
          {
            id: 'cald-2',
            title: 'La Derivada',
            icon: '📉',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la derivada de f(x) = x³?',
                options: ['x²', '3x', '3x²', 'x³/3'],
                answer: '3x²',
                explanation: 'Por la regla de la potencia: d/dx (xⁿ) = n·xⁿ⁻¹, entonces d/dx (x³) = 3x².'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es la derivada de f(x) = sen(x)?',
                options: ['cos(x)', '−cos(x)', '−sen(x)', 'tan(x)'],
                answer: 'cos(x)',
                explanation: 'Es una derivada básica: d/dx sen(x) = cos(x).'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Geométricamente, la derivada de una función en un punto es la pendiente de la recta tangente a la curva en ese punto.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Ese es precisamente el significado geométrico de f′(a).'
              },
              {
                type: 'mc',
                prompt: 'Usando la regla de la cadena, ¿cuál es la derivada de f(x) = (3x + 1)²?',
                options: ['2(3x + 1)', '3(3x + 1)²', '6(3x + 1)', '6x'],
                answer: '6(3x + 1)',
                explanation: 'Derivada de la función externa: 2(3x + 1), multiplicada por la derivada de la interna (3): 6(3x + 1).'
              }
            ]
          },
          {
            id: 'cald-3',
            title: 'Aplicaciones de la Derivada',
            icon: '🎯',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: 'Los puntos críticos de f se obtienen resolviendo:',
                options: ['f(x) = 0', 'f(x) = f′(x)', 'f″(x) = 0 únicamente', 'f′(x) = 0 o f′(x) no existe'],
                answer: 'f′(x) = 0 o f′(x) no existe',
                explanation: 'Los candidatos a máximos y mínimos locales están donde la derivada se anula o no está definida.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es el valor máximo de f(x) = −x² + 4x?',
                options: ['2', '4', '8', '0'],
                answer: '4',
                explanation: 'f′(x) = −2x + 4 = 0 → x = 2, y f(2) = −4 + 8 = 4.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Si f′(c) = 0 y f″(c) > 0, entonces f tiene un mínimo local en x = c.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Una segunda derivada positiva indica concavidad hacia arriba: es un mínimo local.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Si s(t) es la posición de un móvil, su velocidad instantánea es ____.',
                options: ['s″(t)', 's′(t)', '∫ s(t) dt', 's(t)/t'],
                answer: 's′(t)',
                explanation: 'La velocidad es la derivada de la posición respecto al tiempo.'
              }
            ]
          }
        ]
      },
      geoan: {
        id: 'geoan',
        title: 'Geometría Analítica (FB101)',
        shortTitle: 'Geom. Analítica',
        emoji: '📏',
        bg: 'linear-gradient(135deg, #8B5CF6, #6D28D9)',
        description: 'I Ciclo FIIS-UNI (Sistemas e Industrial): recta, cónicas y vectores en el plano.',
        lessons: [
          {
            id: 'geo-1',
            title: 'Plano Cartesiano y Recta',
            icon: '📍',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la distancia entre los puntos A(1, 2) y B(4, 6)?',
                options: ['3', '5', '7', '25'],
                answer: '5',
                explanation: 'd = √[(4 − 1)² + (6 − 2)²] = √(9 + 16) = √25 = 5.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es el punto medio del segmento con extremos (2, 4) y (6, 10)?',
                options: ['(4, 7)', '(8, 14)', '(3, 5)', '(4, 6)'],
                answer: '(4, 7)',
                explanation: 'Se promedian las coordenadas: ((2 + 6)/2, (4 + 10)/2) = (4, 7).'
              },
              {
                type: 'fill',
                prompt: 'Completa: En la ecuación y = mx + b, el parámetro m representa la ____ de la recta.',
                options: ['longitud', 'pendiente', 'intersección con el eje X', 'distancia al origen'],
                answer: 'pendiente',
                explanation: 'm mide la inclinación de la recta y b es la ordenada en el origen.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Dos rectas no verticales con pendientes m₁ y m₂ son perpendiculares si m₁ · m₂ = −1.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es la condición de perpendicularidad entre rectas con pendiente definida.'
              }
            ]
          },
          {
            id: 'geo-2',
            title: 'Circunferencia y Parábola',
            icon: '⭕',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la ecuación de la circunferencia con centro en el origen y radio 5?',
                options: ['x + y = 25', 'x² − y² = 25', 'x² + y² = 25', 'x² + y² = 5'],
                answer: 'x² + y² = 25',
                explanation: 'La ecuación canónica es x² + y² = r², con r = 5.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es el centro de la circunferencia (x − 3)² + (y + 2)² = 16?',
                options: ['(−3, 2)', '(3, 2)', '(3, −2)', '(−3, −2)'],
                answer: '(3, −2)',
                explanation: 'La forma (x − h)² + (y − k)² = r² tiene centro (h, k); aquí h = 3 y k = −2.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La parábola es el conjunto de puntos del plano que equidistan de un punto fijo (foco) y de una recta fija (directriz).',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Esa es la definición geométrica de la parábola.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es el foco de la parábola y² = 8x?',
                options: ['(4, 0)', '(8, 0)', '(2, 0)', '(0, 2)'],
                answer: '(2, 0)',
                explanation: 'Se compara con y² = 4px: 4p = 8, entonces p = 2 y el foco es (p, 0) = (2, 0).'
              }
            ]
          },
          {
            id: 'geo-3',
            title: 'Elipse, Hipérbola y Vectores',
            icon: '🧭',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué curva representa x²/25 + y²/9 = 1?',
                options: ['Hipérbola', 'Parábola', 'Circunferencia', 'Elipse'],
                answer: 'Elipse',
                explanation: 'Es la forma canónica de la elipse: x²/a² + y²/b² = 1 con a ≠ b.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: En una hipérbola, la diferencia de las distancias de cualquier punto a los dos focos es constante.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'En la elipse se mantiene constante la suma; en la hipérbola, la diferencia (en valor absoluto).'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es el producto escalar de a = (2, 3) y b = (4, −1)?',
                options: ['11', '5', '8', '−5'],
                answer: '5',
                explanation: 'a · b = 2·4 + 3·(−1) = 8 − 3 = 5.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Si el producto escalar de dos vectores no nulos es cero, los vectores son ____.',
                options: ['unitarios', 'iguales', 'paralelos', 'ortogonales'],
                answer: 'ortogonales',
                explanation: 'a · b = |a||b|cos θ = 0 implica θ = 90°, es decir, vectores perpendiculares u ortogonales.'
              }
            ]
          }
        ]
      },
      quim1: {
        id: 'quim1',
        title: 'Química I (BQU01)',
        shortTitle: 'Química I',
        emoji: '🧪',
        bg: 'linear-gradient(135deg, #EC4899, #BE185D)',
        description: 'I Ciclo FIIS-UNI (Sistemas e Industrial): estructura atómica, tabla periódica, enlaces y estequiometría.',
        lessons: [
          {
            id: 'quim-1',
            title: 'Materia y Estructura Atómica',
            icon: '⚛️',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué partícula subatómica tiene carga eléctrica positiva?',
                options: ['Electrón', 'Fotón', 'Neutrón', 'Protón'],
                answer: 'Protón',
                explanation: 'Los protones (en el núcleo) tienen carga positiva, los electrones negativa y los neutrones no tienen carga.'
              },
              {
                type: 'fill',
                prompt: 'Completa: El número atómico (Z) de un elemento indica la cantidad de ____ en su núcleo.',
                options: ['protones', 'neutrones', 'electrones de valencia', 'nucleones'],
                answer: 'protones',
                explanation: 'Z identifica al elemento y es igual al número de protones.'
              },
              {
                type: 'mc',
                prompt: 'Un átomo tiene Z = 11 y número de masa A = 23. ¿Cuántos neutrones posee?',
                options: ['11', '12', '23', '34'],
                answer: '12',
                explanation: 'Neutrones = A − Z = 23 − 11 = 12.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Los isótopos son átomos del mismo elemento que tienen distinto número de neutrones.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Tienen el mismo Z pero diferente A, por ejemplo C-12 y C-14.'
              }
            ]
          },
          {
            id: 'quim-2',
            title: 'Tabla Periódica y Enlaces',
            icon: '🧬',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'Los elementos del grupo 1 de la tabla periódica (excepto el hidrógeno) se llaman:',
                options: ['Metales alcalinos', 'Gases nobles', 'Halógenos', 'Alcalinotérreos'],
                answer: 'Metales alcalinos',
                explanation: 'Litio, sodio, potasio, etc., son muy reactivos y forman iones +1.'
              },
              {
                type: 'mc',
                prompt: '¿Qué tipo de enlace predomina en el cloruro de sodio (NaCl)?',
                options: ['Puente de hidrógeno', 'Covalente apolar', 'Iónico', 'Metálico'],
                answer: 'Iónico',
                explanation: 'El sodio transfiere un electrón al cloro, formando iones Na⁺ y Cl⁻ que se atraen electrostáticamente.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: En un periodo de la tabla periódica, la electronegatividad tiende a aumentar de izquierda a derecha.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Al avanzar en el periodo aumenta la carga nuclear efectiva y los átomos atraen con más fuerza los electrones.'
              },
              {
                type: 'fill',
                prompt: 'Completa: En un enlace covalente, los átomos ____ electrones.',
                options: ['pierden', 'ganan', 'ceden', 'comparten'],
                answer: 'comparten',
                explanation: 'El enlace covalente se forma por compartición de pares de electrones entre átomos.'
              }
            ]
          },
          {
            id: 'quim-3',
            title: 'Estequiometría',
            icon: '⚖️',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la masa molar del agua (H₂O)? (H = 1; O = 16)',
                options: ['16 g/mol', '17 g/mol', '18 g/mol', '34 g/mol'],
                answer: '18 g/mol',
                explanation: '2(1) + 16 = 18 g/mol.'
              },
              {
                type: 'mc',
                prompt: 'El número de Avogadro es aproximadamente:',
                options: ['6,022 × 10²³', '6,022 × 10²⁰', '3,0 × 10⁸', '1,6 × 10⁻¹⁹'],
                answer: '6,022 × 10²³',
                explanation: 'Es la cantidad de entidades elementales (átomos, moléculas) que hay en un mol.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La ley de conservación de la masa establece que, en una reacción química, la masa total de los reactivos es igual a la masa total de los productos.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es la ley de Lavoisier: la materia no se crea ni se destruye, solo se transforma.'
              },
              {
                type: 'mc',
                prompt: 'En la reacción 2 H₂ + O₂ → 2 H₂O, ¿cuántos moles de H₂O se producen a partir de 4 mol de H₂ (con O₂ en exceso)?',
                options: ['2', '4', '6', '8'],
                answer: '4',
                explanation: 'La relación molar H₂ : H₂O es 2 : 2 (1 a 1), por lo que 4 mol de H₂ producen 4 mol de H₂O.'
              }
            ]
          }
        ]
      },
      redac: {
        id: 'redac',
        title: 'Redacción y Comunicación (BRC01)',
        shortTitle: 'Redacción',
        emoji: '✍️',
        bg: 'linear-gradient(135deg, #F59E0B, #B45309)',
        description: 'I Ciclo FIIS-UNI (Sistemas e Industrial): comunicación, ortografía y redacción académica.',
        lessons: [
          {
            id: 'red-1',
            title: 'El Proceso Comunicativo',
            icon: '🗣️',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: 'En el proceso comunicativo, ¿cómo se llama quien envía el mensaje?',
                options: ['Receptor', 'Código', 'Canal', 'Emisor'],
                answer: 'Emisor',
                explanation: 'El emisor codifica y envía el mensaje; el receptor lo decodifica.'
              },
              {
                type: 'fill',
                prompt: 'Completa: El medio físico por el que viaja el mensaje (aire, papel, internet) se denomina ____.',
                options: ['referente', 'contexto', 'canal', 'código'],
                answer: 'canal',
                explanation: 'El canal es el soporte o vía de transmisión del mensaje.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El ruido en la comunicación es cualquier interferencia que dificulta la comprensión del mensaje.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'El ruido puede ser físico (sonidos), semántico (palabras ambiguas) o psicológico (prejuicios).'
              },
              {
                type: 'mc',
                prompt: 'Cuando un mensaje busca influir en la conducta del receptor (por ejemplo: «¡Cierra la puerta!»), predomina la función:',
                options: ['Apelativa', 'Poética', 'Emotiva', 'Referencial'],
                answer: 'Apelativa',
                explanation: 'La función apelativa o conativa se centra en el receptor, con órdenes, ruegos o preguntas.'
              }
            ]
          },
          {
            id: 'red-2',
            title: 'Ortografía y Gramática',
            icon: '🔤',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál de estas palabras está correctamente escrita?',
                options: ['Camion', 'Camión', 'Cámion', 'Camíon'],
                answer: 'Camión',
                explanation: 'Es aguda terminada en -n, por lo que lleva tilde en la última sílaba.'
              },
              {
                type: 'mc',
                prompt: 'Completa correctamente: «¿____ llegaste tarde a clases?»',
                options: ['Porque', 'Porqué', 'Por qué', 'Por que'],
                answer: 'Por qué',
                explanation: 'En preguntas directas se escribe «por qué»: separado y con tilde.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Las palabras esdrújulas siempre llevan tilde.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Las esdrújulas (acento en la antepenúltima sílaba) se tildan sin excepción: «teléfono», «matemática».'
              },
              {
                type: 'fill',
                prompt: 'Completa: «____ si llegas temprano mañana» (expresión que indica que se verá o comprobará algo).',
                options: ['A ver', 'Aver', 'Ha ver', 'Haber'],
                answer: 'A ver',
                explanation: '«A ver» (preposición + verbo ver) se usa para comprobar algo; «haber» es el verbo auxiliar o de existencia.'
              }
            ]
          },
          {
            id: 'red-3',
            title: 'Párrafo y Texto Académico',
            icon: '📝',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: 'La oración que expresa la idea central de un párrafo se llama:',
                options: ['Epígrafe', 'Cita textual', 'Conector', 'Oración temática'],
                answer: 'Oración temática',
                explanation: 'La oración temática o tópica resume la idea principal; las demás oraciones la desarrollan.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál de estos conectores indica adición?',
                options: ['Además', 'Sin embargo', 'Por lo tanto', 'Aunque'],
                answer: 'Además',
                explanation: '«Además» suma información; «sin embargo» contrasta y «por lo tanto» concluye.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Parafrasear consiste en copiar literalmente un texto y colocarlo entre comillas.',
                options: ['Verdadero', 'Falso'],
                answer: 'Falso',
                explanation: 'Parafrasear es expresar con tus propias palabras las ideas de otro autor, manteniendo su sentido (y citando la fuente).'
              },
              {
                type: 'fill',
                prompt: 'Completa: En un trabajo académico se citan las fuentes para evitar el ____.',
                options: ['resumen', 'plagio', 'sesgo', 'énfasis'],
                answer: 'plagio',
                explanation: 'Citar da el crédito al autor original y evita presentar ideas ajenas como propias.'
              }
            ]
          }
        ]
      },
      icomp: {
        id: 'icomp',
        title: 'Introducción a la Computación (BIC01)',
        shortTitle: 'Intro Computación',
        emoji: '💻',
        bg: 'linear-gradient(135deg, #0EA5E9, #0369A1)',
        description: 'I Ciclo FIIS-UNI (Ing. de Sistemas): hardware, software, sistemas de numeración y lógica algorítmica.',
        lessons: [
          {
            id: 'icomp-1',
            title: 'Hardware y Software',
            icon: '🖥️',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué componente ejecuta las instrucciones de los programas?',
                options: ['Memoria RAM', 'Disco duro', 'CPU (procesador)', 'Fuente de poder'],
                answer: 'CPU (procesador)',
                explanation: 'La unidad central de procesamiento (CPU) interpreta y ejecuta las instrucciones.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La memoria RAM es volátil: pierde su contenido cuando se apaga el equipo.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'La RAM almacena datos temporales mientras la computadora está encendida; el disco guarda información de forma permanente.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es un ejemplo de software de sistema?',
                options: ['Hoja de cálculo', 'Editor de fotos', 'Reproductor de música', 'Sistema operativo'],
                answer: 'Sistema operativo',
                explanation: 'El sistema operativo (Windows, Linux, macOS) administra los recursos del equipo y permite ejecutar otras aplicaciones.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Un conjunto de instrucciones que una computadora puede ejecutar se denomina ____.',
                options: ['periférico', 'programa', 'byte', 'protocolo'],
                answer: 'programa',
                explanation: 'Un programa es una secuencia de instrucciones escritas en algún lenguaje.'
              }
            ]
          },
          {
            id: 'icomp-2',
            title: 'Sistemas de Numeración',
            icon: '🔢',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es el equivalente decimal del número binario 1010?',
                options: ['8', '10', '12', '5'],
                answer: '10',
                explanation: '1·8 + 0·4 + 1·2 + 0·1 = 10.'
              },
              {
                type: 'mc',
                prompt: '¿Cómo se escribe el decimal 13 en binario?',
                options: ['1011', '1110', '1101', '1001'],
                answer: '1101',
                explanation: '13 = 8 + 4 + 1 → 1·2³ + 1·2² + 0·2¹ + 1·2⁰ = 1101.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Un byte equivale a 8 bits.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Un bit es la unidad mínima de información (0 o 1) y 8 bits forman un byte.'
              },
              {
                type: 'fill',
                prompt: 'Completa: El sistema de numeración hexadecimal utiliza base ____.',
                options: ['2', '8', '10', '16'],
                answer: '16',
                explanation: 'Usa los dígitos 0–9 y las letras A–F, para un total de 16 símbolos.'
              }
            ]
          },
          {
            id: 'icomp-3',
            title: 'Algoritmos y Lógica',
            icon: '🧩',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cómo se llama la representación gráfica de un algoritmo mediante símbolos y flechas?',
                options: ['Compilador', 'Hoja de cálculo', 'Diagrama de flujo', 'Base de datos'],
                answer: 'Diagrama de flujo',
                explanation: 'Los diagramas de flujo muestran los pasos y decisiones de un algoritmo con figuras normalizadas.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Un algoritmo debe ser finito y no ambiguo.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Debe terminar tras un número finito de pasos y cada paso debe estar claramente definido.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es el resultado de (VERDADERO Y FALSO) O VERDADERO?',
                options: ['Verdadero', 'Falso', 'Indefinido', 'Error'],
                answer: 'Verdadero',
                explanation: '(V Y F) = F, y F O V = V.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Una estructura que repite instrucciones mientras se cumple una condición se llama ____.',
                options: ['bucle (ciclo)', 'constante', 'comentario', 'variable'],
                answer: 'bucle (ciclo)',
                explanation: 'Los bucles, como while o for, permiten repetir bloques de instrucciones.'
              }
            ]
          }
        ]
      },
      pensis: {
        id: 'pensis',
        title: 'Intro al Pensamiento y a la Ing. de Sistemas (SI101)',
        shortTitle: 'Intro a Sistemas',
        emoji: '🕸️',
        bg: 'linear-gradient(135deg, #14B8A6, #115E59)',
        description: 'I Ciclo FIIS-UNI (Ing. de Sistemas): sistemas, pensamiento sistémico y fundamentos de la Ingeniería de Sistemas.',
        lessons: [
          {
            id: 'pens-1',
            title: '¿Qué es un Sistema?',
            icon: '🌐',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: 'Un sistema se define como:',
                options: ['Únicamente una máquina o equipo', 'Un conjunto de elementos aislados sin relación entre sí', 'Un conjunto de elementos interrelacionados que trabajan para lograr un objetivo', 'Un programa de computadora'],
                answer: 'Un conjunto de elementos interrelacionados que trabajan para lograr un objetivo',
                explanation: 'Lo esencial de un sistema son sus elementos, las relaciones entre ellos y su propósito.'
              },
              {
                type: 'mc',
                prompt: 'Todo aquello que rodea a un sistema y con lo cual interactúa se llama:',
                options: ['Subsistema', 'Entorno (ambiente)', 'Entropía', 'Retroalimentación'],
                answer: 'Entorno (ambiente)',
                explanation: 'El entorno está fuera de la frontera del sistema, pero influye en él y es influido por él.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Un sistema abierto intercambia materia, energía o información con su entorno.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'A diferencia de un sistema cerrado, el abierto mantiene relaciones constantes con su entorno.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Una universidad que recibe estudiantes y entrega profesionales es un sistema ____.',
                options: ['cerrado', 'aislado', 'abierto', 'estático'],
                answer: 'abierto',
                explanation: 'Interactúa continuamente con la sociedad: recibe entradas y genera salidas.'
              }
            ]
          },
          {
            id: 'pens-2',
            title: 'Pensamiento Sistémico',
            icon: '🔄',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'La propiedad por la cual el todo tiene características que no poseen sus partes por separado se llama:',
                options: ['Emergencia (sinergia)', 'Entropía', 'Homeostasis', 'Frontera'],
                answer: 'Emergencia (sinergia)',
                explanation: 'El todo es más que la suma de sus partes: surgen propiedades nuevas de la interacción.'
              },
              {
                type: 'mc',
                prompt: '¿Quién formuló la Teoría General de Sistemas?',
                options: ['Isaac Newton', 'Ludwig von Bertalanffy', 'Alan Turing', 'Henri Fayol'],
                answer: 'Ludwig von Bertalanffy',
                explanation: 'Bertalanffy, biólogo austriaco, propuso la Teoría General de Sistemas a mediados del siglo XX.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El pensamiento sistémico estudia los problemas dividiéndolos en partes sin considerar las relaciones entre ellas.',
                options: ['Verdadero', 'Falso'],
                answer: 'Falso',
                explanation: 'Al contrario: el enfoque sistémico analiza las interrelaciones, la totalidad y el contexto del problema.'
              },
              {
                type: 'fill',
                prompt: 'Completa: El mecanismo por el cual la salida de un sistema vuelve como entrada para regularlo se llama ____.',
                options: ['frontera', 'jerarquía', 'retroalimentación', 'entropía'],
                answer: 'retroalimentación',
                explanation: 'La retroalimentación (feedback) permite controlar y ajustar el comportamiento del sistema.'
              }
            ]
          },
          {
            id: 'pens-3',
            title: 'La Ingeniería de Sistemas',
            icon: '🛠️',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es el enfoque principal de la Ingeniería de Sistemas?',
                options: ['Programar únicamente en un lenguaje', 'Diseñar, integrar y gestionar sistemas complejos de manera integral', 'Reparar equipos de cómputo', 'Fabricar componentes electrónicos'],
                answer: 'Diseñar, integrar y gestionar sistemas complejos de manera integral',
                explanation: 'Aborda sistemas de personas, procesos, información y tecnología desde una visión global.'
              },
              {
                type: 'mc',
                prompt: 'La retroalimentación negativa tiende a:',
                options: ['Destruir el sistema', 'Estabilizar el sistema', 'Amplificar el cambio', 'No tener ningún efecto'],
                answer: 'Estabilizar el sistema',
                explanation: 'Corrige las desviaciones y mantiene al sistema cerca de su objetivo (por ejemplo, un termostato).'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La entropía es la tendencia de un sistema al desorden cuando no recibe energía o información de su entorno.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Los sistemas abiertos pueden contrarrestar la entropía importando energía e información.'
              },
              {
                type: 'mc',
                prompt: 'En el modelo básico de un sistema, los elementos fundamentales son:',
                options: ['Hardware y software', 'Mouse, teclado y pantalla', 'Entrada, proceso y salida', 'Datos y gráficos'],
                answer: 'Entrada, proceso y salida',
                explanation: 'El sistema recibe entradas, las transforma mediante procesos y genera salidas.'
              }
            ]
          }
        ]
      },
      etica: {
        id: 'etica',
        title: 'Ética y Filosofía Política (BEF01)',
        shortTitle: 'Ética y Fil. Política',
        emoji: '⚖️',
        bg: 'linear-gradient(135deg, #EF4444, #B91C1C)',
        description: 'I Ciclo FIIS-UNI (Ing. Industrial): ética, corrientes morales, filosofía política y ética profesional.',
        lessons: [
          {
            id: 'etic-1',
            title: 'Ética y Moral',
            icon: '🧭',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: 'La ética es:',
                options: ['Un conjunto de leyes penales', 'Una ciencia exacta', 'Una religión', 'Una rama de la filosofía que reflexiona sobre la moral'],
                answer: 'Una rama de la filosofía que reflexiona sobre la moral',
                explanation: 'La ética estudia y fundamenta racionalmente lo que está bien o mal, lo justo y lo injusto.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La moral se refiere a las costumbres y normas de conducta de una sociedad, mientras que la ética reflexiona filosóficamente sobre ellas.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'La moral es la práctica y la ética es la reflexión teórica sobre esa práctica.'
              },
              {
                type: 'mc',
                prompt: '¿Qué filósofo griego, maestro de Platón, empleó el método de la mayéutica?',
                options: ['Heráclito', 'Aristóteles', 'Sócrates', 'Epicuro'],
                answer: 'Sócrates',
                explanation: 'Sócrates ayudaba a "dar a luz" las ideas de sus interlocutores mediante preguntas.'
              },
              {
                type: 'fill',
                prompt: 'Completa: «Ética a Nicómaco», una obra clave de la ética de las virtudes, fue escrita por ____.',
                options: ['Platón', 'Aristóteles', 'Hobbes', 'Kant'],
                answer: 'Aristóteles',
                explanation: 'Aristóteles sostiene que la felicidad (eudaimonía) se alcanza viviendo conforme a la virtud.'
              }
            ]
          },
          {
            id: 'etic-2',
            title: 'Corrientes Éticas',
            icon: '📚',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'El imperativo categórico de Immanuel Kant pertenece a la ética:',
                options: ['Hedonista', 'Emotivista', 'Deontológica (del deber)', 'Utilitarista'],
                answer: 'Deontológica (del deber)',
                explanation: 'Para Kant, debemos actuar según máximas que podamos querer como leyes universales.'
              },
              {
                type: 'mc',
                prompt: 'El utilitarismo de Bentham y Mill evalúa una acción por:',
                options: ['Su legalidad', 'Su antigüedad', 'Su intención pura', 'Sus consecuencias: la mayor felicidad para el mayor número'],
                answer: 'Sus consecuencias: la mayor felicidad para el mayor número',
                explanation: 'Es una ética consecuencialista: lo correcto es lo que maximiza el bienestar general.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Para Aristóteles, la virtud es un término medio entre dos extremos: el exceso y el defecto.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Por ejemplo, la valentía está entre la cobardía (defecto) y la temeridad (exceso).'
              },
              {
                type: 'fill',
                prompt: 'Completa: Para Kant, una acción tiene verdadero valor moral cuando se realiza por ____.',
                options: ['interés', 'deber', 'costumbre', 'placer'],
                answer: 'deber',
                explanation: 'Lo que importa es la buena voluntad: actuar por respeto a la ley moral y no por conveniencia.'
              }
            ]
          },
          {
            id: 'etic-3',
            title: 'Filosofía Política y Ética Profesional',
            icon: '🏛️',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Quién escribió «El contrato social» (1762)?',
                options: ['Maquiavelo', 'Montesquieu', 'Rousseau', 'Hobbes'],
                answer: 'Rousseau',
                explanation: 'Jean-Jacques Rousseau planteó que la autoridad legítima nace del pacto entre los ciudadanos y la voluntad general.'
              },
              {
                type: 'mc',
                prompt: 'Montesquieu es recordado por proponer:',
                options: ['La separación de poderes', 'La monarquía absoluta', 'El derecho divino de los reyes', 'La propiedad colectiva'],
                answer: 'La separación de poderes',
                explanation: 'En «El espíritu de las leyes» defendió dividir el poder en legislativo, ejecutivo y judicial.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Un código de ética profesional establece principios de conducta que deben seguir quienes ejercen una profesión.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'En el caso de la ingeniería, orienta la responsabilidad, la honestidad y el respeto a la sociedad.'
              },
              {
                type: 'mc',
                prompt: 'Un principio central en la ética de la ingeniería es:',
                options: ['Priorizar la seguridad y el bienestar de la sociedad', 'Maximizar solo la ganancia de la empresa', 'Obedecer sin cuestionar', 'Ocultar fallas para evitar costos'],
                answer: 'Priorizar la seguridad y el bienestar de la sociedad',
                explanation: 'Los códigos de ética de ingeniería colocan la seguridad, la salud y el bienestar públicos por encima de otros intereses.'
              }
            ]
          }
        ]
      },
      dibujo: {
        id: 'dibujo',
        title: 'Dibujo de Ingeniería (TE101)',
        shortTitle: 'Dibujo de Ing.',
        emoji: '✏️',
        bg: 'linear-gradient(135deg, #64748B, #334155)',
        description: 'I Ciclo FIIS-UNI (Ing. Industrial): normas, escalas, líneas, acotado y proyecciones.',
        lessons: [
          {
            id: 'dib-1',
            title: 'Normas y Útiles de Dibujo',
            icon: '📏',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuáles son las dimensiones del formato A4 en milímetros?',
                options: ['148 × 210', '210 × 297', '297 × 420', '420 × 594'],
                answer: '210 × 297',
                explanation: 'El A4 mide 210 mm × 297 mm; el A3 es el doble (297 × 420).'
              },
              {
                type: 'mc',
                prompt: '¿Qué instrumento se usa para trazar circunferencias y arcos?',
                options: ['Regla T', 'Escalímetro', 'Escuadra', 'Compás'],
                answer: 'Compás',
                explanation: 'El compás permite trazar arcos y circunferencias con un radio determinado.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Una escala 1:2 significa que el dibujo es la mitad del tamaño real del objeto.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es una escala de reducción: 1 unidad en el dibujo representa 2 unidades en la realidad.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Para tomar medidas directamente en el dibujo según la escala se utiliza el ____.',
                options: ['transportador', 'portaminas', 'compás', 'escalímetro'],
                answer: 'escalímetro',
                explanation: 'El escalímetro tiene varias escalas graduadas (1:20, 1:25, 1:50, etc.).'
              }
            ]
          },
          {
            id: 'dib-2',
            title: 'Líneas y Acotado',
            icon: '〰️',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'La línea continua gruesa se usa para representar:',
                options: ['Aristas ocultas', 'Ejes de simetría', 'Contornos y aristas visibles', 'Líneas de cota'],
                answer: 'Contornos y aristas visibles',
                explanation: 'El contorno visible del objeto se dibuja con el trazo más grueso para destacarlo.'
              },
              {
                type: 'mc',
                prompt: 'Las aristas ocultas se representan con línea:',
                options: ['Zigzag', 'Continua gruesa', 'De trazo y punto', 'De trazos (discontinua)'],
                answer: 'De trazos (discontinua)',
                explanation: 'Las líneas discontinuas indican detalles que no se ven desde el punto de observación.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Las cotas indican las dimensiones reales del objeto, sin importar la escala a la que esté dibujado.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Por eso un plano a escala reducida sigue mostrando las medidas reales en sus cotas.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Los ejes de simetría se dibujan con línea de trazo y ____.',
                options: ['punto', 'flecha', 'sombra', 'cruz'],
                answer: 'punto',
                explanation: 'La línea de trazo y punto (fina) se usa para ejes y centros.'
              }
            ]
          },
          {
            id: 'dib-3',
            title: 'Proyecciones y Vistas',
            icon: '🧊',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: 'En la proyección ortogonal, las vistas principales de un objeto son:',
                options: ['Interior y exterior', 'Isométrica, caballera y cónica', 'Frontal, superior y lateral', 'Solo la vista frontal'],
                answer: 'Frontal, superior y lateral',
                explanation: 'Se proyecta el objeto sobre planos perpendiculares entre sí para obtener sus vistas.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: En la perspectiva isométrica, los tres ejes forman ángulos de 120° entre sí en el dibujo.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Los ejes isométricos se dibujan a 120° entre ellos, con dos ejes inclinados 30° respecto a la horizontal.'
              },
              {
                type: 'mc',
                prompt: '¿Qué ángulo forman con la horizontal los ejes inclinados de una isometría?',
                options: ['45°', '60°', '30°', '90°'],
                answer: '30°',
                explanation: 'En la isometría, los ejes inclinados se trazan a 30° respecto a la horizontal.'
              },
              {
                type: 'mc',
                prompt: 'La vista frontal de un objeto también se denomina:',
                options: ['Corte', 'Perfil', 'Alzado', 'Planta'],
                answer: 'Alzado',
                explanation: 'Alzado = vista frontal, planta = vista superior y perfil = vista lateral.'
              }
            ]
          }
        ]
      },
      introind: {
        id: 'introind',
        title: 'Introducción a la Ingeniería Industrial (GE101)',
        shortTitle: 'Intro Ing. Industrial',
        emoji: '🏭',
        bg: 'linear-gradient(135deg, #F97316, #9A3412)',
        description: 'I Ciclo FIIS-UNI (Ing. Industrial): historia, productividad, procesos y mejora continua.',
        lessons: [
          {
            id: 'iind-1',
            title: 'La Ingeniería Industrial',
            icon: '🏭',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: 'La Ingeniería Industrial se ocupa de:',
                options: ['Diseñar únicamente circuitos eléctricos', 'Diseñar, mejorar e instalar sistemas integrados de personas, materiales, información, equipos y energía', 'Desarrollar solo software', 'Dirigir hospitales'],
                answer: 'Diseñar, mejorar e instalar sistemas integrados de personas, materiales, información, equipos y energía',
                explanation: 'Es una definición clásica de la profesión: optimizar sistemas productivos y de servicios.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La Primera Revolución Industrial se inició en Gran Bretaña a fines del siglo XVIII, impulsada por la máquina de vapor.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'La mecanización de la producción textil y el uso del vapor marcaron el inicio de la industrialización.'
              },
              {
                type: 'mc',
                prompt: '¿Quién es considerado el padre de la Administración Científica?',
                options: ['W. Edwards Deming', 'Henri Fayol', 'Frederick W. Taylor', 'Henry Ford'],
                answer: 'Frederick W. Taylor',
                explanation: 'Taylor propuso estudiar científicamente tiempos y métodos de trabajo para aumentar la productividad.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Henry Ford popularizó la línea de ____ para fabricar automóviles en serie.',
                options: ['ensamblaje', 'distribución', 'empaque', 'embarque'],
                answer: 'ensamblaje',
                explanation: 'La línea de ensamblaje móvil redujo tiempos y costos de fabricación.'
              }
            ]
          },
          {
            id: 'iind-2',
            title: 'Productividad y Procesos',
            icon: '⚙️',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'La productividad se calcula como:',
                options: ['Ganancia − Impuestos', 'Entradas × Salidas', 'Ingresos + Costos', 'Producción obtenida / Recursos utilizados'],
                answer: 'Producción obtenida / Recursos utilizados',
                explanation: 'Relaciona lo que se produce con los recursos empleados (horas-hombre, materiales, energía, etc.).'
              },
              {
                type: 'mc',
                prompt: 'Una planta produce 500 unidades usando 100 horas-hombre. ¿Cuál es su productividad?',
                options: ['0,2 unid/h-h', '5 unid/h-h', '50 unid/h-h', '400 unid/h-h'],
                answer: '5 unid/h-h',
                explanation: '500 unidades / 100 horas-hombre = 5 unidades por hora-hombre.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Un proceso es un conjunto de actividades que transforma entradas en salidas con valor agregado.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Cada actividad debería aportar valor al producto o servicio final.'
              },
              {
                type: 'fill',
                prompt: 'Completa: La ____ consiste en lograr los resultados esperados utilizando la menor cantidad de recursos posible.',
                options: ['inflación', 'entropía', 'calidad', 'eficiencia'],
                answer: 'eficiencia',
                explanation: 'Eficacia es lograr el objetivo; eficiencia es lograrlo optimizando los recursos.'
              }
            ]
          },
          {
            id: 'iind-3',
            title: 'Calidad y Mejora Continua',
            icon: '✅',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: 'El ciclo PHVA (o PDCA) significa:',
                options: ['Producir, Distribuir, Comprar, Almacenar', 'Planificar, Hacer, Verificar, Actuar', 'Programar, Diseñar, Controlar, Ajustar', 'Planear, Ordenar, Vender, Auditar'],
                answer: 'Planificar, Hacer, Verificar, Actuar',
                explanation: 'Es un ciclo de mejora continua que se repite una y otra vez.'
              },
              {
                type: 'mc',
                prompt: '¿Qué especialista popularizó el ciclo PHVA y los principios de calidad en Japón?',
                options: ['Henri Fayol', 'W. Edwards Deming', 'Henry Gantt', 'Frederick Taylor'],
                answer: 'W. Edwards Deming',
                explanation: 'Deming impulsó la gestión de calidad en la industria japonesa después de la Segunda Guerra Mundial.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Kaizen es una filosofía japonesa de mejora continua basada en pequeños cambios constantes.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Kaizen significa «cambio para mejorar» y busca involucrar a todos en la mejora diaria.'
              },
              {
                type: 'mc',
                prompt: 'El diagrama de Ishikawa (espina de pescado) sirve para:',
                options: ['Identificar las causas de un problema', 'Calcular costos de producción', 'Dibujar planos de planta', 'Programar actividades en el tiempo'],
                answer: 'Identificar las causas de un problema',
                explanation: 'Organiza las posibles causas de un efecto en categorías (por ejemplo, mano de obra, métodos, máquinas, materiales).'
              }
            ]
          }
        ]
      },
      introsw: {
        id: 'introsw',
        title: 'Introducción a la Ingeniería de Software (SW101)',
        shortTitle: 'Intro a Software',
        emoji: '🧑‍💻',
        bg: 'linear-gradient(135deg, #6366F1, #4338CA)',
        description: 'I Ciclo FIIS-UNI (Ing. de Software): software, ciclo de vida, metodologías ágiles, requisitos y pruebas.',
        lessons: [
          {
            id: 'isw-1',
            title: '¿Qué es el Software?',
            icon: '💾',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál de estas definiciones describe mejor al software?',
                options: ['El conjunto de programas, datos y documentación asociados que forman un sistema computacional', 'Un tipo de memoria del procesador', 'Solo los programas que se instalan en una PC', 'Las partes físicas de la computadora'],
                answer: 'El conjunto de programas, datos y documentación asociados que forman un sistema computacional',
                explanation: 'El software no es solo código: incluye también los datos y la documentación necesarios para usarlo y mantenerlo.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El software se desgasta físicamente con el uso, igual que el hardware.',
                options: ['Verdadero', 'Falso'],
                answer: 'Falso',
                explanation: 'El software no se desgasta físicamente; se deteriora por los cambios acumulados y la falta de mantenimiento.'
              },
              {
                type: 'mc',
                prompt: 'El término «ingeniería de software» se popularizó en una conferencia de la OTAN en 1968 para enfrentar la llamada:',
                options: ['Crisis del software', 'Revolución digital', 'Burbuja tecnológica', 'Era de la nube'],
                answer: 'Crisis del software',
                explanation: 'Los proyectos de la época se retrasaban, superaban su presupuesto y fallaban con frecuencia, lo que motivó un enfoque más ingenieril.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Un procesador de texto o una app de mensajería es un ejemplo de software de ____.',
                options: ['aplicación', 'sistema', 'firmware', 'red'],
                answer: 'aplicación',
                explanation: 'El software de aplicación ayuda al usuario final a realizar tareas específicas.'
              }
            ]
          },
          {
            id: 'isw-2',
            title: 'Ciclo de Vida y Metodologías',
            icon: '🔁',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es el orden típico de las fases en el modelo en cascada?',
                options: ['Mantenimiento → Pruebas → Diseño → Requisitos', 'Pruebas → Diseño → Requisitos → Mantenimiento', 'Implementación → Requisitos → Mantenimiento → Diseño', 'Requisitos → Diseño → Implementación → Pruebas → Mantenimiento'],
                answer: 'Requisitos → Diseño → Implementación → Pruebas → Mantenimiento',
                explanation: 'En cascada cada fase se completa antes de pasar a la siguiente.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es una característica del desarrollo ágil?',
                options: ['Ausencia total de planificación', 'Entregas incrementales y colaboración continua con el cliente', 'Una sola entrega al final del proyecto', 'Documentación exhaustiva antes de escribir código'],
                answer: 'Entregas incrementales y colaboración continua con el cliente',
                explanation: 'El Manifiesto Ágil prioriza responder al cambio y entregar software funcionando con frecuencia.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Scrum es un marco de trabajo ágil que organiza el trabajo en iteraciones cortas llamadas sprints.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Cada sprint produce un incremento de producto potencialmente entregable.'
              },
              {
                type: 'fill',
                prompt: 'Completa: El proceso de corregir errores y adaptar el software después de entregarlo se llama ____.',
                options: ['requisitos', 'compilación', 'mantenimiento', 'diseño'],
                answer: 'mantenimiento',
                explanation: 'El mantenimiento puede ser correctivo, adaptativo, perfectivo o preventivo.'
              }
            ]
          },
          {
            id: 'isw-3',
            title: 'Requisitos, Calidad y Pruebas',
            icon: '🧪',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: 'Los requisitos funcionales de un sistema describen:',
                options: ['Qué debe hacer el sistema', 'Cuánto costará el proyecto', 'Qué tan rápido, seguro o usable debe ser', 'Con qué lenguaje se programará'],
                answer: 'Qué debe hacer el sistema',
                explanation: 'Por ejemplo: «el sistema permite registrar una venta». Lo que describe cómo debe comportarse (velocidad, seguridad) son los no funcionales.'
              },
              {
                type: 'mc',
                prompt: '«El sistema debe responder en menos de 2 segundos» es un requisito:',
                options: ['De negocio exclusivamente', 'No funcional', 'Funcional', 'De hardware únicamente'],
                answer: 'No funcional',
                explanation: 'Es un atributo de calidad (rendimiento), no una funcionalidad concreta.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Las pruebas de software pueden demostrar que un programa no tiene ningún error.',
                options: ['Verdadero', 'Falso'],
                answer: 'Falso',
                explanation: 'Las pruebas pueden mostrar la presencia de defectos, pero no garantizan su ausencia total.'
              },
              {
                type: 'mc',
                prompt: '¿Para qué se usa un sistema de control de versiones como Git?',
                options: ['Para diseñar interfaces gráficas', 'Para medir la velocidad de internet', 'Para comprimir imágenes', 'Para registrar y gestionar los cambios del código a lo largo del tiempo'],
                answer: 'Para registrar y gestionar los cambios del código a lo largo del tiempo',
                explanation: 'Permite volver a versiones anteriores, trabajar en ramas y colaborar sin pisar el trabajo de otros.'
              }
            ]
          }
        ]
      },
      introia: {
        id: 'introia',
        title: 'Introducción a la Inteligencia Artificial (IA001)',
        shortTitle: 'Intro a la IA',
        emoji: '🤖',
        bg: 'linear-gradient(135deg, #A855F7, #7E22CE)',
        description: 'FIIS-UNI (Ing. en Inteligencia Artificial): historia, aprendizaje automático, redes neuronales y ética de la IA.',
        lessons: [
          {
            id: 'iia-1',
            title: 'Fundamentos de la IA',
            icon: '🧠',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: 'El término «inteligencia artificial» se asocia a la conferencia de Dartmouth, realizada en:',
                options: ['1930', '1956', '1984', '2012'],
                answer: '1956',
                explanation: 'John McCarthy y otros investigadores organizaron en 1956 el taller de Dartmouth, considerado el nacimiento de la IA como disciplina.'
              },
              {
                type: 'mc',
                prompt: '¿Qué prueba propuso Alan Turing para evaluar si una máquina exhibe comportamiento inteligente?',
                options: ['Prueba de Dartmouth', 'Prueba de Boole', 'Prueba de Turing (juego de la imitación)', 'Prueba de Von Neumann'],
                answer: 'Prueba de Turing (juego de la imitación)',
                explanation: 'Si un evaluador no distingue en una conversación a la máquina de un humano, se dice que la máquina supera la prueba.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La IA «débil» o estrecha está diseñada para tareas específicas, como recomendar películas o reconocer voz.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Todos los sistemas de IA actuales son de tipo estrecho; la IA general aún es un objetivo de investigación.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Un programa que solo juega ajedrez es un ejemplo de IA ____, pues resuelve una tarea concreta.',
                options: ['consciente', 'estrecha', 'general', 'biológica'],
                answer: 'estrecha',
                explanation: 'Aunque supere a campeones humanos, no puede realizar tareas fuera de su dominio.'
              }
            ]
          },
          {
            id: 'iia-2',
            title: 'Aprendizaje Automático',
            icon: '📊',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'En el aprendizaje supervisado, el modelo se entrena con:',
                options: ['Solo recompensas del entorno', 'Datos sin ninguna etiqueta', 'Datos etiquetados: entradas con su respuesta correcta', 'Reglas escritas a mano únicamente'],
                answer: 'Datos etiquetados: entradas con su respuesta correcta',
                explanation: 'El modelo aprende la relación entre entradas y salidas conocidas para luego predecir casos nuevos.'
              },
              {
                type: 'mc',
                prompt: 'Agrupar clientes según su comportamiento de compra, sin etiquetas previas, es un problema de:',
                options: ['Aprendizaje no supervisado (clustering)', 'Aprendizaje por refuerzo', 'Clasificación supervisada', 'Regresión lineal'],
                answer: 'Aprendizaje no supervisado (clustering)',
                explanation: 'El algoritmo descubre grupos por similitud en los datos sin conocer categorías de antemano.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: En el aprendizaje por refuerzo, un agente aprende mediante recompensas y penalizaciones al interactuar con un entorno.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es la base de sistemas que aprenden a jugar videojuegos o a controlar robots.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Predecir un valor numérico continuo, como el precio de una vivienda, es un problema de ____.',
                options: ['compresión', 'regresión', 'clasificación', 'clustering'],
                answer: 'regresión',
                explanation: 'En clasificación se predice una categoría; en regresión, un número.'
              }
            ]
          },
          {
            id: 'iia-3',
            title: 'Redes Neuronales, Aplicaciones y Ética',
            icon: '⚖️',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: 'Las redes neuronales artificiales se inspiran en:',
                options: ['Los circuitos de una calculadora', 'El funcionamiento de las neuronas del cerebro', 'La red eléctrica de una ciudad', 'Los motores de combustión'],
                answer: 'El funcionamiento de las neuronas del cerebro',
                explanation: 'Están formadas por capas de unidades (neuronas artificiales) conectadas, con pesos que se ajustan durante el entrenamiento.'
              },
              {
                type: 'mc',
                prompt: 'Los chatbots y los traductores automáticos pertenecen al campo del:',
                options: ['Control de potencia eléctrica', 'Procesamiento de lenguaje natural (PLN)', 'Dibujo técnico', 'Cálculo de costos'],
                answer: 'Procesamiento de lenguaje natural (PLN)',
                explanation: 'El PLN busca que las máquinas entiendan, interpreten y generen lenguaje humano.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Un modelo entrenado con datos sesgados puede reproducir o amplificar esos sesgos en sus decisiones.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Por eso es clave revisar la calidad y representatividad de los datos de entrenamiento.'
              },
              {
                type: 'mc',
                prompt: 'Al usar IA con datos personales, una buena práctica es:',
                options: ['Proteger la privacidad y contar con el consentimiento correspondiente', 'Ignorar la normativa vigente', 'Publicar los datos para que todos puedan verlos', 'Usar cualquier dato sin avisar a las personas'],
                answer: 'Proteger la privacidad y contar con el consentimiento correspondiente',
                explanation: 'En Perú rige la Ley N.° 29733 de Protección de Datos Personales, que exige tratar los datos con consentimiento y seguridad.'
              }
            ]
          }
        ]
      },
      despers: {
        id: 'despers',
        title: 'Desarrollo Personal (HU102)',
        shortTitle: 'Desarrollo Personal',
        emoji: '🌱',
        bg: 'linear-gradient(135deg, #22C55E, #15803D)',
        description: 'FIIS-UNI (HU102): autoconocimiento, inteligencia emocional, comunicación asertiva, metas y hábitos.',
        lessons: [
          {
            id: 'dpe-1',
            title: 'Autoconocimiento y Autoestima',
            icon: '🪞',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: 'El autoconocimiento consiste en:',
                options: ['Conocer las propias fortalezas, debilidades, valores y emociones', 'Memorizar datos sobre otras personas', 'Evitar reflexionar sobre uno mismo', 'Compararse siempre con los demás'],
                answer: 'Conocer las propias fortalezas, debilidades, valores y emociones',
                explanation: 'Es el punto de partida del desarrollo personal: saber quién eres para decidir hacia dónde quieres ir.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La autoestima es la valoración que una persona tiene de sí misma.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Una autoestima sana influye en la motivación, las relaciones y la toma de decisiones.'
              },
              {
                type: 'mc',
                prompt: '¿Qué herramienta permite analizar Fortalezas, Oportunidades, Debilidades y Amenazas a nivel personal?',
                options: ['Ciclo PHVA', 'Matriz de Eisenhower', 'Análisis FODA personal', 'Diagrama de Gantt'],
                answer: 'Análisis FODA personal',
                explanation: 'El FODA (o SWOT) combina factores internos (fortalezas y debilidades) y externos (oportunidades y amenazas).'
              },
              {
                type: 'fill',
                prompt: 'Completa: Una idea que limita el potencial de una persona, como «no soy capaz», se llama creencia ____.',
                options: ['potenciadora', 'científica', 'objetiva', 'limitante'],
                answer: 'limitante',
                explanation: 'Las creencias limitantes se pueden identificar y reemplazar por otras más realistas y potenciadoras.'
              }
            ]
          },
          {
            id: 'dpe-2',
            title: 'Inteligencia Emocional y Comunicación',
            icon: '💬',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Quién popularizó el concepto de «inteligencia emocional»?',
                options: ['Henri Fayol', 'Daniel Goleman', 'Frederick Taylor', 'Ludwig von Bertalanffy'],
                answer: 'Daniel Goleman',
                explanation: 'Su libro «La inteligencia emocional» (1995) difundió la idea a nivel mundial.'
              },
              {
                type: 'mc',
                prompt: 'El estilo de comunicación que expresa ideas y derechos respetando a los demás es el:',
                options: ['Asertivo', 'Evasivo', 'Agresivo', 'Pasivo'],
                answer: 'Asertivo',
                explanation: 'La asertividad equilibra firmeza y respeto, sin someterse ni imponerse.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: La empatía es la capacidad de comprender y compartir lo que siente otra persona.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es un componente central de la inteligencia emocional y del trabajo en equipo.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Escuchar con atención plena, sin interrumpir y mostrando interés genuino se llama escucha ____.',
                options: ['selectiva', 'activa', 'pasiva', 'distraída'],
                answer: 'activa',
                explanation: 'La escucha activa incluye mirar, parafrasear y hacer preguntas para confirmar lo entendido.'
              }
            ]
          },
          {
            id: 'dpe-3',
            title: 'Metas, Tiempo y Hábitos',
            icon: '🎯',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: 'Las metas SMART deben ser:',
                options: ['Seguras, Mejoradas, Aprobadas, Revisadas y Terminadas', 'Siempre de largo plazo y muy generales', 'Específicas, Medibles, Alcanzables, Relevantes y con plazo definido', 'Simples, Mínimas, Automáticas, Rápidas y Totales'],
                answer: 'Específicas, Medibles, Alcanzables, Relevantes y con plazo definido',
                explanation: 'Una meta clara y medible es más fácil de planificar y de evaluar.'
              },
              {
                type: 'mc',
                prompt: 'La matriz de Eisenhower clasifica las tareas según su:',
                options: ['Urgencia e importancia', 'Dificultad y antigüedad', 'Tamaño y color', 'Costo y beneficio'],
                answer: 'Urgencia e importancia',
                explanation: 'Ayuda a decidir qué hacer ya, qué planificar, qué delegar y qué eliminar.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Procrastinar es postergar innecesariamente tareas que deberían realizarse.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Dividir la tarea en pasos pequeños y fijar plazos ayuda a combatirla.'
              },
              {
                type: 'mc',
                prompt: 'Un hábito se consolida principalmente mediante:',
                options: ['La repetición constante', 'Un único esfuerzo muy intenso', 'Evitar toda disciplina', 'La suerte'],
                answer: 'La repetición constante',
                explanation: 'Las acciones repetidas en un mismo contexto se vuelven automáticas con el tiempo.'
              }
            ]
          }
        ]
      },
      fisica1: {
        id: 'fisica1',
        title: 'Física I (BFI01)',
        shortTitle: 'Física I',
        emoji: '🔭',
        bg: 'linear-gradient(135deg, #06B6D4, #0E7490)',
        description: 'FIIS-UNI (Ing. Industrial): magnitudes y vectores, cinemática, leyes de Newton y energía.',
        lessons: [
          {
            id: 'fis-1',
            title: 'Magnitudes y Vectores',
            icon: '🧮',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la unidad de fuerza en el Sistema Internacional?',
                options: ['Pascal', 'Joule', 'Newton', 'Watt'],
                answer: 'Newton',
                explanation: 'Un newton (N) equivale a 1 kg·m/s².'
              },
              {
                type: 'mc',
                prompt: '¿Cuál de estas magnitudes es vectorial?',
                options: ['Velocidad', 'Masa', 'Tiempo', 'Temperatura'],
                answer: 'Velocidad',
                explanation: 'Un vector tiene magnitud, dirección y sentido; la velocidad los tiene, mientras que masa, tiempo y temperatura son escalares.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Dos vectores perpendiculares de magnitudes 3 y 4 tienen una resultante de magnitud 5.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Por el teorema de Pitágoras: √(3² + 4²) = 5.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Una magnitud que queda definida solo con un número y su unidad, como la masa, es ____.',
                options: ['tensorial', 'derivada', 'escalar', 'vectorial'],
                answer: 'escalar',
                explanation: 'Las magnitudes escalares no necesitan dirección ni sentido.'
              }
            ]
          },
          {
            id: 'fis-2',
            title: 'Cinemática',
            icon: '🚗',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'Un móvil con MRU avanza a 20 m/s. ¿Qué distancia recorre en 5 s?',
                options: ['4 m', '25 m', '100 m', '200 m'],
                answer: '100 m',
                explanation: 'En el movimiento rectilíneo uniforme, d = v · t = 20 × 5 = 100 m.'
              },
              {
                type: 'mc',
                prompt: 'Un auto pasa del reposo a 30 m/s en 6 s con aceleración constante. ¿Cuál es su aceleración?',
                options: ['0,2 m/s²', '5 m/s²', '36 m/s²', '180 m/s²'],
                answer: '5 m/s²',
                explanation: 'a = Δv / Δt = 30 / 6 = 5 m/s².'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: En caída libre, sin resistencia del aire, todos los cuerpos caen con la misma aceleración (g ≈ 9,8 m/s²), sin importar su masa.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es el resultado clásico de Galileo: la aceleración de la gravedad no depende de la masa.'
              },
              {
                type: 'mc',
                prompt: 'Un cuerpo lanzado verticalmente hacia arriba, en el punto más alto de su trayectoria tiene velocidad:',
                options: ['Igual a la inicial', 'Igual a 9,8 m/s', 'Máxima', 'Cero'],
                answer: 'Cero',
                explanation: 'En el punto más alto se invierte el sentido del movimiento: la velocidad es instantáneamente cero, aunque la aceleración sigue siendo g hacia abajo.'
              }
            ]
          },
          {
            id: 'fis-3',
            title: 'Dinámica y Energía',
            icon: '⚡',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la expresión de la segunda ley de Newton?',
                options: ['F = m·a', 'V = I·R', 'P = F/A', 'E = m·c²'],
                answer: 'F = m·a',
                explanation: 'La fuerza neta sobre un cuerpo es igual a su masa por su aceleración.'
              },
              {
                type: 'mc',
                prompt: '¿Qué fuerza neta se necesita para acelerar una masa de 10 kg a 3 m/s²?',
                options: ['3,3 N', '13 N', '30 N', '300 N'],
                answer: '30 N',
                explanation: 'F = m · a = 10 × 3 = 30 N.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Según la primera ley de Newton, un cuerpo sobre el que no actúa una fuerza neta permanece en reposo o con velocidad constante.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es la ley de la inercia.'
              },
              {
                type: 'fill',
                prompt: 'Completa: La energía que posee un cuerpo por estar en movimiento se llama energía ____.',
                options: ['cinética', 'química', 'potencial', 'térmica'],
                answer: 'cinética',
                explanation: 'Se calcula como Ec = ½·m·v².'
              }
            ]
          }
        ]
      }
    };


    /* ---- Niveles 1 a 20 organizados por secuencia temática del sílabo FIIS-UNI ---- */
    (function () {
      const R = function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); };
      const pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
      const sg = function (c, v) { return c === 0 ? '' : (c > 0 ? ' + ' : ' − ') + Math.abs(c) + v; };
      const r1 = function (x) { return Math.round(x * 10) / 10; };
      const sh = function (a) { return a.map(function (x) { return [Math.random(), x]; }).sort(function (p, q) { return p[0] - q[0]; }).map(function (p) { return p[1]; }); };

      function Q(p, ans, bad, ex) {
        ans = String(ans);
        const o = [ans];
        bad.forEach(function (b) { b = String(b); if (o.indexOf(b) < 0) o.push(b); });
        for (let k = 1; o.length < 4; k++) {
          const b = String(Number.isFinite(Number(ans)) ? Number(ans) + k : 'Opción ' + k);
          if (o.indexOf(b) < 0) o.push(b);
        }
        return { type: 'mc', prompt: p, options: sh(o.slice(0, 4)), answer: ans, explanation: ex };
      }

      // Cada curso tiene exactamente 20 temas distintos del sílabo FIIS-UNI (niveles 1 a 20)
      const SYLLABUS = {
        caldif: {
          icon: '📈',
          topics: [
            // Nivel 1: Lógica proposicional — Tablas de verdad y conectivos
            'Lógica Proposicional y Conectivos',
            // Nivel 2: Lógica proposicional — Equivalencias y leyes lógicas
            'Equivalencias Lógicas y Tautologías',
            // Nivel 3: Lógica cuantificacional — Cuantificadores y negación
            'Cuantificadores (∀, ∃) y Negación',
            // Nivel 4: Teoría de conjuntos — Pertenencia, inclusión y cardinalidad
            'Conjuntos, Inclusión y Cardinalidad',
            // Nivel 5: Teoría de conjuntos — Álgebra de conjuntos y leyes de De Morgan
            'Operaciones y Leyes de De Morgan',
            // Nivel 6: Sistema de los números reales — Axiomas, desigualdades e inecuaciones
            'Axiomas de los Reales e Inecuaciones',
            // Nivel 7: Valor absoluto y ecuaciones/inecuaciones con radicales
            'Valor Absoluto y Radicales',
            // Nivel 8: Relaciones binarias y funciones reales de variable real
            'Relaciones, Dominio y Rango de Funciones',
            // Nivel 9: Álgebra de funciones, composición e inyectividad
            'Composición de Funciones e Inversa',
            // Nivel 10: Funciones trascendentes (exponenciales, logarítmicas y trigonométricas)
            'Funciones Trascendentes',
            // Nivel 11: Límite de una función — Definición y límites laterales
            'Límites Laterales y Existencia',
            // Nivel 12: Límites algebraicos, indeterminaciones y límites trigonométricos
            'Indeterminaciones y Límites Trigonométricos',
            // Nivel 13: Límites al infinito, asíntotas y continuidad
            'Asíntotas y Continuidad de Funciones',
            // Nivel 14: La derivada — Definición como límite e interpretación geométrica
            'Definición de Derivada y Recta Tangente',
            // Nivel 15: Reglas básicas de derivación, producto y cociente
            'Derivadas: Producto y Cociente',
            // Nivel 16: Regla de la cadena y derivación implícita
            'Regla de la Cadena y Derivación Implícita',
            // Nivel 17: Derivadas de orden superior y razón de cambio
            'Derivadas de Orden Superior y Razón de Cambio',
            // Nivel 18: Teoremas de Rolle, Valor Medio y regla de L’Hôpital
            'Teorema del Valor Medio y L’Hôpital',
            // Nivel 19: Monotonía, concavidad y puntos críticos
            'Criterios de Monotonía y Concavidad',
            // Nivel 20: Optimización y trazado completo de gráficas
            'Problemas de Optimización FIIS'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              const pV = qIdx % 2 === 0, qV = qIdx < 2;
              const cond = (!pV) || qV;
              return Q(
                '[Lógica Proposicional] Si p es ' + (pV ? 'Verdadera (V)' : 'Falsa (F)') + ' y q es ' + (qV ? 'Verdadera (V)' : 'Falsa (F)') + ', ¿cuál es el valor de verdad de (p → q)?',
                cond ? 'Verdadero (V)' : 'Falso (F)',
                [cond ? 'Falso (F)' : 'Verdadero (V)', 'Contingencia', 'Indeterminado'],
                'La implicación p → q solo es falsa cuando p es V y q es F; en cualquier otro caso es V.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Equivalencias Lógicas] Según las equivalencias lógicas fundamentales, ¿a qué expresión equivale lógicamente ¬(p ∧ q)?',
                '¬p ∨ ¬q',
                ['¬p ∧ ¬q', 'p ∨ ¬q', 'p → q'],
                'Por ley de De Morgan para la conjunción, la negación de (p ∧ q) equivale a (¬p ∨ ¬q).'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Lógica Cuantificacional] ¿Cuál es la negación lógica correcta de «∀x ∈ ℝ, ∃y ∈ ℝ : x + y = 0»?',
                '∃x ∈ ℝ, ∀y ∈ ℝ : x + y ≠ 0',
                ['∀x ∈ ℝ, ∀y ∈ ℝ : x + y ≠ 0', '∃x ∈ ℝ, ∃y ∈ ℝ : x + y ≠ 0', '∀x ∈ ℝ, ∃y ∈ ℝ : x + y ≠ 0'],
                'Al negar un cuantificador se intercambia ∀ por ∃ (y viceversa) y se niega el predicado.'
              );
            }
            if (lvl === 4) {
              const a = R(12, 24), b = R(10, 20), inter = R(4, 9), uni = a + b - inter;
              return Q(
                '[Teoría de Conjuntos] En un grupo de la FIIS, n(A) = ' + a + ', n(B) = ' + b + ' y n(A ∩ B) = ' + inter + '. ¿Cuál es n(A ∪ B)?',
                uni,
                [a + b, a + b + inter, Math.abs(a - b)],
                'Principio de inclusión-exclusión: n(A ∪ B) = n(A) + n(B) − n(A ∩ B) = ' + a + ' + ' + b + ' − ' + inter + ' = ' + uni + '.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Álgebra de Conjuntos] En el universo U, ¿a qué equivale el complemento de (A ∪ B), es decir (A ∪ B)ᶜ?',
                'Aᶜ ∩ Bᶜ',
                ['Aᶜ ∪ Bᶜ', 'A ∩ Bᶜ', 'U − (A ∩ B)'],
                'Por ley de De Morgan en conjuntos, el complemento de una unión es la intersección de sus complementos.'
              );
            }
            if (lvl === 6) {
              const a = R(2, 6), b = a + R(4, 10);
              return Q(
                '[Números Reales] Resuelve en ℝ la inecuación lineal: ' + a + 'x − ' + (a * 2) + ' < ' + a + 'x + ' + b + ' − ' + (a * 2) + ', o determina el conjunto solución de 2x + 3 > 11.',
                'x > 4',
                ['x < 4', 'x ≥ 4', 'x < −4'],
                'De 2x + 3 > 11 se resta 3: 2x > 8, y dividiendo entre 2 > 0 resulta x > 4.'
              );
            }
            if (lvl === 7) {
              const c = R(3, 9), m = R(2, 6);
              return Q(
                '[Valor Absoluto] Si |x − ' + c + '| = ' + m + ', ¿cuál es la suma de todas las soluciones reales para x?',
                2 * c,
                [c + m, Math.abs(c - m), 2 * m],
                'Las soluciones son x = ' + c + ' + ' + m + ' y x = ' + c + ' − ' + m + '; su suma siempre es 2(' + c + ') = ' + (2 * c) + '.'
              );
            }
            if (lvl === 8) {
              const a = R(2, 7);
              return Q(
                '[Funciones Reales] ¿Cuál es el dominio maximal en ℝ de f(x) = 1 / √(x − ' + a + ')?',
                '(' + a + ', +∞)',
                ['[' + a + ', +∞)', '(−∞, ' + a + ')', 'ℝ − {' + a + '}'],
                'Se requiere x − ' + a + ' > 0 (estrictamente mayor porque está en el denominador), es decir x > ' + a + '.'
              );
            }
            if (lvl === 9) {
              const a = R(2, 5), b = R(1, 6), x0 = R(1, 4);
              const fog = a * (x0 * x0) + b;
              return Q(
                '[Composición de Funciones] Sean f(u) = ' + a + 'u + ' + b + ' y g(x) = x². Calcula (f ∘ g)(' + x0 + ').',
                fog,
                [a * x0 + b, Math.pow(a * x0 + b, 2), (a + b) * x0 * x0],
                '(f ∘ g)(' + x0 + ') = f(g(' + x0 + ')) = f(' + (x0 * x0) + ') = ' + a + '(' + (x0 * x0) + ') + ' + b + ' = ' + fog + '.'
              );
            }
            if (lvl === 10) {
              const base = pick([2, 3, 5]), expVal = R(2, 4), arg = Math.pow(base, expVal);
              return Q(
                '[Funciones Trascendentes] Calcula el valor de log_' + base + '(' + arg + ').',
                expVal,
                [arg, expVal + 1, 1 / expVal],
                'Como ' + base + '^' + expVal + ' = ' + arg + ', por definición de logaritmo se obtiene ' + expVal + '.'
              );
            }
            if (lvl === 11) {
              const a = R(2, 6), L = R(3, 9);
              return Q(
                '[Límites Laterales] Si lim_{x→' + a + '⁻} f(x) = ' + L + ' y lim_{x→' + a + '⁺} f(x) = ' + L + ', ¿qué se concluye sobre lim_{x→' + a + '} f(x)?',
                'Existe y es igual a ' + L,
                ['No existe por salto', 'Es igual a ' + a, 'Tiende a infinito'],
                'La igualdad de ambos límites laterales en x = ' + a + ' garantiza la existencia del límite bilateral igual a ' + L + '.'
              );
            }
            if (lvl === 12) {
              const a = R(2, 7), val = 2 * a;
              return Q(
                '[Indeterminaciones] Calcula lim_{x→' + a + '} (x² − ' + (a * a) + ') / (x − ' + a + ').',
                val,
                [0, a * a, 1],
                'Factorizando el numerador: (x − ' + a + ')(x + ' + a + ')/(x − ' + a + ') → ' + a + ' + ' + a + ' = ' + val + '.'
              );
            }
            if (lvl === 13) {
              const numC = R(2, 7), denC = R(2, 5), g = function (x) { return Math.gcd ? Math.gcd(x, 1) : x; };
              return Q(
                '[Asíntotas y Continuidad] ¿Cuál es la ecuación de la asíntota horizontal de f(x) = (' + numC + 'x² + 3x − 1) / (' + denC + 'x² + 5)?',
                'y = ' + numC + '/' + denC,
                ['y = 0', 'x = ' + numC + '/' + denC, 'No tiene asíntota horizontal'],
                'Al tener igual grado (2) en numerador y denominador, lim_{x→±∞} f(x) es el cociente de coeficientes principales: ' + numC + '/' + denC + '.'
              );
            }
            if (lvl === 14) {
              const m = R(2, 6), x0 = R(1, 5), slope = 2 * m * x0;
              return Q(
                '[Definición de Derivada] Para f(x) = ' + m + 'x², ¿cuál es la pendiente de la recta tangente en x₀ = ' + x0 + '?',
                slope,
                [m * x0, 2 * m, m * x0 * x0],
                'f′(x) = ' + (2 * m) + 'x; evaluada en x₀ = ' + x0 + ' da pendiente m_tan = ' + slope + '.'
              );
            }
            if (lvl === 15) {
              const a = R(2, 5), b = R(1, 6), x0 = R(1, 3), ans = (2 * x0) * (x0 + b) + (x0 * x0 + a);
              return Q(
                '[Producto y Cociente] Sea h(x) = (x² + ' + a + ')(x + ' + b + '). Calcula h′(' + x0 + ').',
                ans,
                [2 * x0, (x0 * x0 + a) * (x0 + b), ans - a],
                'h′(x) = 2x(x + ' + b + ') + (x² + ' + a + ')·1; en x = ' + x0 + ' resulta ' + ans + '.'
              );
            }
            if (lvl === 16) {
              const a = R(2, 5), b = R(1, 4), x0 = 1, ans = 3 * a * Math.pow(a * x0 + b, 2);
              return Q(
                '[Regla de la Cadena] Si y = (' + a + 'x + ' + b + ')³, calcula dy/dx en x = ' + x0 + '.',
                ans,
                [3 * Math.pow(a * x0 + b, 2), a * Math.pow(a * x0 + b, 2), 3 * (a * x0 + b)],
                'dy/dx = 3(' + a + 'x + ' + b + ')² · ' + a + '; para x = ' + x0 + ' vale ' + ans + '.'
              );
            }
            if (lvl === 17) {
              const c = R(2, 6), ans = 24 * c;
              return Q(
                '[Orden Superior] Si f(x) = ' + c + 'x⁴, ¿cuál es la tercera derivada f‴(x)?',
                ans + 'x',
                [24 * c + 'x²', 12 * c + 'x', 6 * c],
                'f′(x) = ' + (4 * c) + 'x³ → f″(x) = ' + (12 * c) + 'x² → f‴(x) = ' + ans + 'x.'
              );
            }
            if (lvl === 18) {
              const k = R(2, 7);
              return Q(
                '[Regla de L’Hôpital] Calcula lim_{x→0} (e^(' + k + 'x) − 1) / x aplicando L’Hôpital.',
                k,
                [0, 1, k + 1],
                'Forma indeterminada 0/0: derivando numerador y denominador respecto a x queda ' + k + 'e^(' + k + 'x)/1 → ' + k + ' cuando x → 0.'
              );
            }
            if (lvl === 19) {
              const r = R(2, 6), ans = 2 * r;
              return Q(
                '[Monotonía y Concavidad] Halla la abscisa del punto de inflexión de f(x) = x³ − ' + (3 * r) + 'x² + 5x.',
                r,
                [0, 2 * r, -r],
                'f′(x) = 3x² − ' + (6 * r) + 'x + 5; f″(x) = 6x − ' + (6 * r) + ' = 0 → x = ' + r + '.'
              );
            }
            // Nivel 20: Optimización FIIS
            const per = R(20, 60) * 2, side = per / 4, maxArea = side * side;
            return Q(
              '[Optimización] Un cerco rectangular en planta de ' + per + ' m de perímetro encierra área máxima (en m²). ¿Cuál es dicha área?',
              maxArea,
              [per * 2, side, maxArea / 2],
              'Para perímetro fijo 2(x + y) = ' + per + ', el área xy = x(' + (per / 2) + ' − x) es máxima en el cuadrado de lado ' + side + ' m: área = ' + maxArea + ' m².'
            );
          }
        },
        geoan: {
          icon: '📏',
          topics: [
            // Niveles 1 a 8: Álgebra vectorial (prioridad explícita del sílabo FB101)
            'Álgebra Vectorial: Suma y Escalar',
            'Vectores Unitarios y Norma Euclidiana',
            'Producto Escalar y Ángulo entre Vectores',
            'Proyección Ortogonal y Componente Escalar',
            'Producto Vectorial (Cruz) y Área',
            'Producto Mixto y Volumen de Paralelepípedo',
            'Independencia Lineal y Bases en ℝ² / ℝ³',
            'Combinación Lineal y Rectas Vectoriales',
            // Niveles 9 a 12: Rectas y planos en el espacio
            'Ecuación Vectorial y Paramétrica de la Recta',
            'Posiciones Relativas de Rectas en ℝ³',
            'Ecuación del Plano y Vector Normal',
            'Distancia de Punto a Plano y a Recta',
            // Niveles 13 a 16: Coordenadas polares y transformaciones
            'Coordenadas Polares y Conversión',
            'Gráficas en Coordenadas Polares',
            'Traslación y Rotación de Ejes',
            'Ecuación General de Segundo Grado',
            // Niveles 17 a 20: Secciones cónicas y superficies cuadráticas
            'La Circunferencia en Geometría Analítica',
            'La Parábola y Propiedad Focal',
            'La Elipse y Excentricidad',
            'La Hipérbola y Asíntotas'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              const ax = R(-4, 5), ay = R(-4, 5), bx = R(-4, 5), by = R(-4, 5), k = R(2, 4);
              return Q(
                '[Álgebra Vectorial] Sean u = (' + ax + ', ' + ay + ') y v = (' + bx + ', ' + by + '). ¿Cuál es la primera componente de u + ' + k + 'v?',
                ax + k * bx,
                [ax + bx, k * (ax + bx), ax - k * bx],
                'u + ' + k + 'v = (' + ax + ' + ' + k + '·' + bx + ', ' + ay + ' + ' + k + '·' + by + '); su primera componente es ' + (ax + k * bx) + '.'
              );
            }
            if (lvl === 2) {
              const triples = [[3, 4, 5], [5, 12, 13], [8, 15, 17], [6, 8, 10]];
              const tr = pick(triples), mult = R(1, 3);
              return Q(
                '[Norma de Vector] Calcula la norma euclidiana ||v|| del vector v = (' + (tr[0] * mult) + ', ' + (tr[1] * mult) + ').',
                tr[2] * mult,
                [tr[0] * mult + tr[1] * mult, tr[2], tr[2] * mult * mult],
                '||v|| = √[(' + (tr[0] * mult) + ')² + (' + (tr[1] * mult) + ')²] = ' + (tr[2] * mult) + '.'
              );
            }
            if (lvl === 3) {
              const ax = R(-3, 5), ay = R(-3, 5), bx = R(-3, 5), by = R(-3, 5), dot = ax * bx + ay * by;
              return Q(
                '[Producto Escalar] Halla el producto punto u · v para u = (' + ax + ', ' + ay + ') y v = (' + bx + ', ' + by + ').',
                dot,
                [ax * bx - ay * by, ax + ay + bx + by, Math.abs(dot) + 2],
                'u · v = u₁v₁ + u₂v₂ = (' + ax + ')(' + bx + ') + (' + ay + ')(' + by + ') = ' + dot + '.'
              );
            }
            if (lvl === 4) {
              const m = R(2, 5), comp = R(2, 6), dot = m * comp;
              return Q(
                '[Componente Escalar] Si u · v = ' + dot + ' y ||v|| = ' + m + ', ¿cuál es la componente escalar Comp_v(u) = (u · v)/||v||?',
                comp,
                [dot * m, m / comp, dot],
                'Comp_v(u) = (u · v) / ||v|| = ' + dot + ' / ' + m + ' = ' + comp + '.'
              );
            }
            if (lvl === 5) {
              const k = R(2, 5);
              return Q(
                '[Producto Vectorial] En ℝ³, el módulo ||u × v|| de u y v con ángulo θ entre ellos es:',
                '||u|| · ||v|| · sen(θ)',
                ['||u|| · ||v|| · cos(θ)', 'u · v', '||u|| + ||v||'],
                'El producto vectorial tiene magnitud ||u||·||v||·sen(θ) y coincide con el área del paralelogramo generado.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Producto Mixto] El valor absoluto del producto mixto [u v w] = u · (v × w) representa geométricamente:',
                'El volumen del paralelepípedo definido por u, v y w',
                ['El perímetro del triángulo base', 'La proyección ortogonal de u sobre w', 'La distancia entre dos rectas paralelas'],
                'El triple producto escalar |u · (v × w)| mide el volumen con signo del paralelepípedo en ℝ³.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Independencia Lineal] En ℝ², dos vectores u y v no nulos son linealmente dependientes si y solo si:',
                'Son paralelos (uno es múltiplo escalar del otro)',
                ['Forman un ángulo de 90°', 'Sus normas son iguales a 1', 'Su producto escalar es siempre cero'],
                'Dos vectores no nulos en ℝ² son L.D. cuando tienen la misma dirección (v = λu).'
              );
            }
            if (lvl === 8) {
              const a = R(2, 5), b = R(1, 5);
              return Q(
                '[Combinación Lineal] Expresa (2a, 2b) como combinación lineal de e₁ = (1, 0) y e₂ = (0, 1) para a = ' + a + ', b = ' + b + ': ¿cuánto vale α + β en αe₁ + βe₂?',
                2 * (a + b),
                [a + b, 2 * a * b, Math.abs(2 * a - 2 * b)],
                'α = ' + (2 * a) + ' y β = ' + (2 * b) + ', por lo que α + β = ' + (2 * (a + b)) + '.'
              );
            }
            if (lvl === 9) {
              const p0 = R(1, 5), d0 = R(1, 4), t0 = R(2, 4), val = p0 + t0 * d0;
              return Q(
                '[Recta en el Espacio] Una recta tiene ecuación paramétrica x(t) = ' + p0 + ' + ' + d0 + 't. ¿Cuál es la coordenada x en t = ' + t0 + '?',
                val,
                [p0 + d0, t0 * d0, val + d0],
                'Sustituyendo t = ' + t0 + ': x(' + t0 + ') = ' + p0 + ' + ' + d0 + '(' + t0 + ') = ' + val + '.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Posiciones Relativas] Dos rectas en ℝ³ que no son paralelas ni se intersectan se denominan:',
                'Rectas alabeadas (o que se cruzan)',
                ['Rectas coincidentes', 'Rectas ortogonales concurrentes', 'Rectas secantes'],
                'En el espacio tridimensional, dos rectas sin puntos en común y con direcciones no paralelas son alabeadas.'
              );
            }
            if (lvl === 11) {
              const nx = R(1, 5), ny = R(-4, 5), nz = R(1, 5), x0 = R(1, 4), y0 = R(1, 4), z0 = R(1, 4);
              const dVal = nx * x0 + ny * y0 + nz * z0;
              return Q(
                '[Ecuación del Plano] Un plano con normal n = (' + nx + ', ' + ny + ', ' + nz + ') pasa por P₀(' + x0 + ', ' + y0 + ', ' + z0 + '). ¿Cuál es el valor de d en ' + nx + 'x' + sg(ny, 'y') + sg(nz, 'z') + ' = d?',
                dVal,
                [nx + ny + nz, dVal + nx, 0],
                'Evaluando P₀ en n · (P − P₀) = 0 se obtiene d = n · P₀ = ' + dVal + '.'
              );
            }
            if (lvl === 12) {
              const dist = R(2, 9);
              return Q(
                '[Distancia a un Plano] La distancia de un punto P₁(x₁, y₁, z₁) al plano Ax + By + Cz + D = 0 viene dada por:',
                '|Ax₁ + By₁ + Cz₁ + D| / √(A² + B² + C²)',
                ['(Ax₁ + By₁ + Cz₁ + D) / (A + B + C)', '√[(x₁ − A)² + (y₁ − B)² + (z₁ − C)²]', '|A + B + C + D| / (A² + B² + C²)'],
                'Es la fórmula estándar de distancia perpendicular de un punto a un plano en ℝ³.'
              );
            }
            if (lvl === 13) {
              const r = R(2, 8);
              return Q(
                '[Coordenadas Polares] En coordenadas polares (r, θ), ¿a qué equivale x² + y² en coordenadas cartesianas?',
                'r²',
                ['r cos(θ)', 'r sen(θ)', 'tan(θ)'],
                'Como x = r cos θ e y = r sen θ, se cumple x² + y² = r²(cos²θ + sen²θ) = r².'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Gráficas Polares] La ecuación polar r = 2a cos(θ) (con a > 0) representa en el plano:',
                'Una circunferencia con centro en (a, 0) y radio a',
                ['Una recta vertical', 'Una parábola con foco en el polo', 'Una rosa de 4 pétalos'],
                'Multiplicando por r: r² = 2ar cos θ → x² + y² = 2ax → (x − a)² + y² = a².'
              );
            }
            if (lvl === 15) {
              const h = R(-4, 5), k = R(-4, 5), xp = R(1, 5), yp = R(1, 5);
              return Q(
                '[Traslación de Ejes] Si se traslada el origen al punto O′(' + h + ', ' + k + '), ¿cuál es la coordenada x original de un punto con abscisa trasladada x′ = ' + xp + '?',
                xp + h,
                [xp - h, h - xp, xp * h],
                'Por relación de traslación de ejes: x = x′ + h = ' + xp + ' + (' + h + ') = ' + (xp + h) + '.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Segundo Grado] En la ecuación general Ax² + Bxy + Cy² + Dx + Ey + F = 0, el discriminante I = B² − 4AC indica una cónica no degenerada de tipo elipse cuando:',
                'B² − 4AC < 0',
                ['B² − 4AC > 0', 'B² − 4AC = 0', 'A + C = 0'],
                'B² − 4AC < 0 corresponde a elipse (o circunferencia si A = C y B = 0); = 0 a parábola; > 0 a hipérbola.'
              );
            }
            if (lvl === 17) {
              const r = R(2, 8), h = R(-3, 4), k = R(-3, 4);
              return Q(
                '[Circunferencia] ¿Cuál es el área del círculo delimitado por (x − ' + h + ')² + (y − ' + k + ')² = ' + (r * r) + '?',
                (r * r) + 'π',
                [(2 * r) + 'π', r + 'π', (r * r * r) + 'π'],
                'El radio es r = ' + r + ', por lo que el área del círculo es πr² = ' + (r * r) + 'π.'
              );
            }
            if (lvl === 18) {
              const p = R(2, 6);
              return Q(
                '[Parábola] Para la parábola x² = ' + (4 * p) + 'y con vértice en (0, 0), ¿cuál es la longitud de su lado recto?',
                4 * p,
                [p, 2 * p, p * p],
                'La longitud del lado recto de una parábola es siempre |4p| = ' + (4 * p) + '.'
              );
            }
            if (lvl === 19) {
              const a = 5, b = 3, c = 4;
              return Q(
                '[Elipse] En la elipse x²/25 + y²/9 = 1, ¿cuál es su excentricidad e = c/a?',
                '4/5',
                ['3/5', '5/4', '3/4'],
                'a = 5, b = 3 → c = √(25 − 9) = 4; excentricidad e = c/a = 4/5 = 0,8.'
              );
            }
            // Nivel 20: Hipérbola y asíntotas
            const a = R(2, 6), b = R(2, 6);
            return Q(
              '[Hipérbola] ¿Cuáles son las pendientes de las asíntotas de la hipérbola x²/' + (a * a) + ' − y²/' + (b * b) + ' = 1?',
              '±' + b + '/' + a,
              ['±' + a + '/' + b, '±' + (a * b), '±1'],
              'Para x²/a² − y²/b² = 1, las rectas asíntotas son y = ±(b/a)x, con pendientes ±' + b + '/' + a + '.'
            );
          }
        },
        quim1: {
          icon: '🧪',
          topics: [
            'Materia, Propiedades y Clasificación',
            'Medición, Cifras Significativas y Densidad',
            'Teoría Atómica y Modelos Cuánticos',
            'Números Cuánticos y Orbitales',
            'Configuración Electrónica y Valencia',
            'Tabla Periódica y Periodicidad',
            'Enlace Iónico y Ciclo de Born-Haber',
            'Enlace Covalente, Polaridad y Geometría',
            'Fuerzas Intermoleculares',
            'Nomenclatura Química Inorgánica',
            'Reacciones Químicas y Balanceo',
            'Estequiometría de Masa y Mol',
            'Reactivo Limitante y Rendimiento',
            'Gases Ideales: Boyle, Charles y Gay-Lussac',
            'Ecuación de Estado y Mezclas Gaseosas',
            'Termoquímica: Entalpía y Ley de Hess',
            'Soluciones: Molaridad y Dilución',
            'Cinética y Equilibrio Químico',
            'Ácidos, Bases y Escala de pH',
            'Electroquímica y Celdas Galvánicas'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Materia] La sublimación del hielo seco (CO₂ sólido a gas sin pasar por líquido) es un cambio:',
                'Físico (cambio de estado de agregación)',
                ['Químico (formación de nuevas sustancias)', 'Nuclear', 'De composición elemental'],
                'Sigue siendo dióxido de carbono (CO₂); solo cambia su estado físico.'
              );
            }
            if (lvl === 2) {
              const m = R(20, 80), v = R(2, 8), rho = r1(m / v);
              return Q(
                '[Densidad] Una muestra de ' + m + ' g ocupa un volumen de ' + v + ' cm³. ¿Cuál es su densidad (en g/cm³)?',
                rho,
                [m * v, r1(v / m), m + v],
                'ρ = m / V = ' + m + ' g / ' + v + ' cm³ = ' + rho + ' g/cm³.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Modelos Atómicos] ¿Qué experimento permitió a Ernest Rutherford concluir que el átomo posee un núcleo denso y positivo?',
                'Bombardeo de láminas delgadas de oro con partículas alfa',
                ['Tubos de rayos catódicos de Thomson', 'Difracción de rayos X en cristales', 'Efecto fotoeléctrico de Einstein'],
                'La dispersión en grandes ángulos de algunas partículas alfa evidenció un núcleo pequeño, masivo y cargado positivamente.'
              );
            }
            if (lvl === 4) {
              const n = R(2, 4), lMax = n - 1;
              return Q(
                '[Números Cuánticos] Para el nivel principal n = ' + n + ', ¿cuál es el máximo valor permitido para el número cuántico azimutal (l)?',
                lMax,
                [n, n + 1, 2 * n],
                'El número cuántico secundario l toma valores enteros desde 0 hasta (n − 1), es decir hasta ' + lMax + '.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Configuración Electrónica] ¿Cuál es la configuración electrónica basal del átomo de carbono (Z = 6)?',
                '1s² 2s² 2p²',
                ['1s² 2s⁴', '1s² 2s² 2p⁴', '1s² 2s¹ 2p³'],
                'Con 6 electrones y principio de Aufbau + regla de Hund: 1s² 2s² 2p² (2 electrones desapareados en 2p).'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Periodicidad] En un mismo grupo de la tabla periódica (de arriba hacia abajo), el radio atómico:',
                'Aumenta al agregarse capas electrónicas principales',
                ['Disminuye siempre por mayor carga nuclear efectiva', 'Permanece constante', 'Se vuelve cero en los gases nobles'],
                'Al bajar en un grupo aumenta el nivel principal n, alejando los electrones de valencia del núcleo.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Enlace Iónico] El enlace iónico se forma típicamente entre:',
                'Un elemento de baja electronegatividad (metal) y otro de alta electronegatividad (no metal)',
                ['Dos átomos idénticos de cloro', 'Dos átomos de gas neón', 'Dos metales formando aleación'],
                'La transferencia electrónica genera cationes y aniones unidos por fuerzas electrostáticas.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Enlace Covalente] Según la teoría RPECV (VSEPR), una molécula con 4 pares enlazantes y 0 pares libres alrededor del átomo central (como CH₄) tiene geometría:',
                'Tetraédrica',
                ['Lineal', 'Trigonal plana', 'Angular'],
                'Cuatro dominios electrónicos se repelen simétricamente en 3D formando un tetraedro (~109,5°).'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Fuerzas Intermoleculares] ¿Qué fuerza intermolecular explica el punto de ebullición anormalmente alto del agua (H₂O) frente a H₂S?',
                'Enlace por puente de hidrógeno',
                ['Fuerza ión-ión', 'Enlace covalente triple', 'Interacción gravitatoria'],
                'El enlace de hidrógeno entre átomos de H unidos a O altamente electronegativo requiere mayor energía térmica para separarse.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Nomenclatura Inorgánica] ¿Cuál es la fórmula química del trióxido de azufre (anhídrido sulfúrico)?',
                'SO₃',
                ['SO₂', 'H₂SO₄', 'S₂O₃'],
                'El prefijo «tri-» indica tres átomos de oxígeno y «óxido de azufre» un átomo de azufre: SO₃.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Balanceo] En la combustión completa del propano: C₃H₈ + 5O₂ → x CO₂ + y H₂O, ¿cuánto vale x + y?',
                7,
                [5, 8, 12],
                'Balanceando C (x = 3) e H (y = 4), se obtiene x + y = 3 + 4 = 7.'
              );
            }
            if (lvl === 12) {
              const moles = R(2, 6), mm = 44;
              return Q(
                '[Estequiometría] ¿Cuántos gramos hay en ' + moles + ' moles de CO₂? (Masa molar CO₂ = 44 g/mol)',
                moles * mm,
                [mm, moles, moles * 28],
                'm = n · MM = ' + moles + ' mol × 44 g/mol = ' + (moles * mm) + ' g.'
              );
            }
            if (lvl === 13) {
              const teor = R(20, 50), rend = 80, real = teor * 0.8;
              return Q(
                '[Rendimiento] Si el rendimiento teórico de una reacción es ' + teor + ' g y el porcentaje de rendimiento es 80 %, ¿qué masa real se obtiene (en g)?',
                real,
                [teor, real / 2, teor + 20],
                'Masa real = ' + teor + ' g × 0,80 = ' + real + ' g.'
              );
            }
            if (lvl === 14) {
              const p1 = R(1, 3), r = R(2, 4);
              return Q(
                '[Ley de Boyle] A temperatura constante, si el volumen de un gas ideal se reduce a la ' + r + '-ésima parte, su presión:',
                'Se multiplica por ' + r,
                ['Se divide entre ' + r, 'Permanece igual', 'Se reduce a cero'],
                'P₁V₁ = P₂V₂: si V₂ = V₁/' + r + ', entonces P₂ = ' + r + 'P₁.'
              );
            }
            if (lvl === 15) {
              const n = R(1, 4), T = 300;
              return Q(
                '[Gas Ideal] Usando PV = nRT con R ≈ 0,082 atm·L/(mol·K), ¿cuál es el producto PV (en atm·L) para ' + n + ' mol a T = 300 K?',
                r1(n * 0.082 * 300),
                [r1(0.082 * 300), n * 300, r1(n * 8.314 * 300)],
                'PV = nRT = ' + n + ' × 0,082 × 300 = ' + r1(n * 0.082 * 300) + ' atm·L.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Termoquímica] Una reacción química con ΔH < 0 se clasifica como:',
                'Exotérmica (libera calor al entorno)',
                ['Endotérmica (absorbe calor)', 'Adiabática sin cambio de estado', 'Isobárica a temperatura cero'],
                'Un cambio de entalpía negativo indica que la energía potencial química disminuye y libera calor.'
              );
            }
            if (lvl === 17) {
              const M = R(1, 4), V = R(2, 5);
              return Q(
                '[Soluciones] ¿Cuántos moles de soluto hay en ' + V + ' L de una disolución ' + M + ' M?',
                M * V,
                [r1(M / V), M + V, r1(V / M)],
                'Molaridad M = moles / V(L) → moles = M × V = ' + M + ' × ' + V + ' = ' + (M * V) + ' mol.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Equilibrio Químico] Si en una reacción endotérmica en equilibrio se aumenta la temperatura, según Le Chatelier el equilibrio se desplaza hacia:',
                'Los productos (absorbiendo el exceso de calor)',
                ['Los reactivos exclusivamente', 'No se altera nunca', 'La eliminación de catalizadores'],
                'En un proceso endotérmico el calor actúa como reactivo; elevar T favorece el sentido directo.'
              );
            }
            if (lvl === 19) {
              const pH = R(2, 6);
              return Q(
                '[Ácidos y Bases] A 25 °C, una disolución acuosa con pH = ' + pH + ' tiene un pOH igual a:',
                14 - pH,
                [pH, 7, 14 + pH],
                'A 25 °C se cumple pH + pOH = 14 → pOH = 14 − ' + pH + ' = ' + (14 - pH) + '.'
              );
            }
            // Nivel 20: Electroquímica
            return Q(
              '[Electroquímica] En una celda galvánica (voltaica), la oxidación ocurre siempre en el:',
              'Ánodo (polo negativo en celda galvánica)',
              ['Cátodo', 'Puente salino únicamente', 'Electrodo inerte sin flujo de electrones'],
              'Por convención universal en electroquímica: en el ánodo ocurre la oxidación y en el cátodo la reducción.'
            );
          }
        },
        fisica1: {
          icon: '🔭',
          topics: [
            'Sistema Internacional y Análisis Dimensional',
            'Vectores: Descomposición y Suma',
            'Producto Punto y Producto Cruz en Física',
            'Cinemática en 1D: MRU y MRUV',
            'Caída Libre y Lanzamiento Vertical',
            'Movimiento Parabólico de Proyectiles',
            'Movimiento Circular Uniforme y Acelerado',
            'Movimiento Relativo en 1D y 2D',
            'Primera Ley de Newton y Equilibrio Estático',
            'Diagrama de Cuerpo Libre y Rozamiento',
            'Segunda Ley de Newton y Dinámica Lineal',
            'Dinámica Circular y Fuerza Centrípeta',
            'Trabajo Mecánico y Teorema Trabajo-Energía',
            'Energía Potencial y Conservación Mecánica',
            'Potencia Mecánica y Eficiencia',
            'Cantidad de Movimiento Lineal e Impulso',
            'Colisiones Elásticas e Inelásticas',
            'Centro de Masa y Sistemas de Partículas',
            'Torque, Momento de Inercia y Rotación',
            'Momentum Angular y Equilibrio Rotacional'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Análisis Dimensional] En el SI, ¿cuál es la fórmula dimensional de la fuerza [F]?',
                'M·L·T⁻²',
                ['M·L²·T⁻²', 'M·L·T⁻¹', 'M·L⁻¹·T⁻²'],
                'Por F = m·a: [m] = M y [a] = L·T⁻², por lo tanto [F] = M·L·T⁻².'
              );
            }
            if (lvl === 2) {
              const mag = R(10, 40);
              return Q(
                '[Vectores] Un vector de magnitud ' + mag + ' N forma 60° con el eje +x. ¿Cuál es su componente en x? (cos 60° = 0,5)',
                mag * 0.5,
                [r1(mag * 0.866), mag, 0],
                'F_x = F cos(60°) = ' + mag + ' × 0,5 = ' + (mag * 0.5) + ' N.'
              );
            }
            if (lvl === 3) {
              const f = R(10, 30), d = R(2, 8);
              return Q(
                '[Producto Escalar en Física] Una fuerza constante de ' + f + ' N actúa a 0° respecto a un desplazamiento de ' + d + ' m. ¿Cuál es F · d?',
                f * d,
                [0, r1(f * d * 0.5), f + d],
                'Como cos(0°) = 1, F · d = ' + f + ' × ' + d + ' = ' + (f * d) + ' N·m.'
              );
            }
            if (lvl === 4) {
              const v0 = R(2, 10), a = R(2, 5), t = R(2, 5), vf = v0 + a * t;
              return Q(
                '[MRUV] Un móvil parte con v₀ = ' + v0 + ' m/s y acelera a ' + a + ' m/s² durante ' + t + ' s. ¿Cuál es su rapidez final?',
                vf,
                [a * t, v0 + a, v0 * t],
                'v_f = v₀ + at = ' + v0 + ' + ' + a + '×' + t + ' = ' + vf + ' m/s.'
              );
            }
            if (lvl === 5) {
              const v0 = R(10, 40), tSub = v0 / 10;
              return Q(
                '[Caída Libre] Se lanza verticalmente hacia arriba una partícula con v₀ = ' + v0 + ' m/s (g = 10 m/s²). ¿Cuánto tarda en alcanzar su altura máxima (en s)?',
                tSub,
                [2 * tSub, v0, tSub / 2],
                'En la altura máxima v = 0: 0 = v₀ − gt → t = ' + v0 + '/10 = ' + tSub + ' s.'
              );
            }
            if (lvl === 6) {
              const vx = R(4, 12), tV = R(2, 6);
              return Q(
                '[Parabólico] Un proyectil tiene componente horizontal constante v_x = ' + vx + ' m/s y está en el aire ' + tV + ' s. ¿Cuál es su alcance horizontal?',
                vx * tV,
                [vx, tV, vx + tV],
                'En el eje x no hay aceleración: x = v_x · t = ' + vx + ' × ' + tV + ' = ' + (vx * tV) + ' m.'
              );
            }
            if (lvl === 7) {
              const r = R(2, 6), w = R(2, 6), ac = r * w * w;
              return Q(
                '[MCU] Una partícula describe un círculo de radio ' + r + ' m con rapidez angular ω = ' + w + ' rad/s. ¿Cuál es su aceleración centrípeta (en m/s²)?',
                ac,
                [r * w, r * r * w, w * w],
                'a_c = ω²r = ' + (w * w) + ' × ' + r + ' = ' + ac + ' m/s².'
              );
            }
            if (lvl === 8) {
              const vA = R(12, 25), vB = R(4, 10);
              return Q(
                '[Movimiento Relativo] Dos autos viajan en el mismo sentido por una vía recta con v_A = ' + vA + ' m/s y v_B = ' + vB + ' m/s. ¿Cuál es la rapidez relativa de A respecto a B?',
                vA - vB,
                [vA + vB, vB - vA, vA],
                'En igual dirección: v_{AB} = |v_A − v_B| = ' + vA + ' − ' + vB + ' = ' + (vA - vB) + ' m/s.'
              );
            }
            if (lvl === 9) {
              const m = R(2, 12);
              return Q(
                '[Equilibrio Estático] Un bloque de masa ' + m + ' kg cuelga en equilibrio estático de una cuerda vertical (g = 10 m/s²). ¿Cuál es la tensión de la cuerda (en N)?',
                m * 10,
                [m, m * 5, 0],
                'Por primera condición de equilibrio (ΣF_y = 0): T − mg = 0 → T = ' + m + ' × 10 = ' + (m * 10) + ' N.'
              );
            }
            if (lvl === 10) {
              const mu = 0.2, N = R(20, 80);
              return Q(
                '[Rozamiento] Sobre un bloque que desliza con normal N = ' + N + ' N y μ_k = 0,2, ¿cuál es la fuerza de rozamiento cinético (en N)?',
                r1(0.2 * N),
                [N, r1(0.8 * N), r1(2 * N)],
                'f_k = μ_k · N = 0,2 × ' + N + ' = ' + r1(0.2 * N) + ' N.'
              );
            }
            if (lvl === 11) {
              const m = R(3, 10), a = R(2, 7);
              return Q(
                '[Segunda Ley de Newton] Calcula la fuerza neta (en N) necesaria para acelerar un cuerpo de ' + m + ' kg a ' + a + ' m/s².',
                m * a,
                [m + a, r1(m / a), m * a * 2],
                'F_neta = m · a = ' + m + ' × ' + a + ' = ' + (m * a) + ' N.'
              );
            }
            if (lvl === 12) {
              const m = R(2, 6), v = R(4, 10), r = 2, fc = m * v * v / r;
              return Q(
                '[Dinámica Circular] Un cuerpo de ' + m + ' kg gira a ' + v + ' m/s en un círculo de radio 2 m. ¿Cuál es la fuerza centrípeta (en N)?',
                fc,
                [m * v, m * v * v, fc / 2],
                'F_c = mv²/r = ' + m + ' × ' + (v * v) + ' / 2 = ' + fc + ' N.'
              );
            }
            if (lvl === 13) {
              const f = R(15, 45), d = R(2, 6);
              return Q(
                '[Trabajo Mecánico] Una fuerza horizontal constante de ' + f + ' N desplaza un bloque ' + d + ' m en su misma dirección. ¿Qué trabajo realiza (en J)?',
                f * d,
                [f + d, 0, f * d * 2],
                'W = F · d · cos(0°) = ' + f + ' × ' + d + ' = ' + (f * d) + ' J.'
              );
            }
            if (lvl === 14) {
              const m = R(2, 8), h = R(3, 10), ep = m * 10 * h;
              return Q(
                '[Energía Potencial] ¿Cuál es la energía potencial gravitatoria (en J) de una masa de ' + m + ' kg a ' + h + ' m de altura? (g = 10 m/s²)',
                ep,
                [m * h, ep / 2, 10 * h],
                'U_g = mgh = ' + m + ' × 10 × ' + h + ' = ' + ep + ' J.'
              );
            }
            if (lvl === 15) {
              const w = R(60, 240), t = R(2, 6), p = r1(w / t);
              return Q(
                '[Potencia] Si una máquina realiza ' + w + ' J de trabajo en ' + t + ' s, ¿cuál es su potencia media (en W)?',
                p,
                [w * t, w + t, r1(t / w)],
                'P_med = W / Δt = ' + w + ' / ' + t + ' = ' + p + ' W.'
              );
            }
            if (lvl === 16) {
              const m = R(2, 8), v = R(3, 10);
              return Q(
                '[Cantidad de Movimiento] Calcula la magnitud del momentum lineal p = mv (en kg·m/s) de una masa de ' + m + ' kg a ' + v + ' m/s.',
                m * v,
                [r1(0.5 * m * v * v), m + v, m * v * v],
                'p = m · v = ' + m + ' × ' + v + ' = ' + (m * v) + ' kg·m/s.'
              );
            }
            if (lvl === 17) {
              return Q(
                '[Colisiones] En un choque elástico unidimensional entre dos cuerpos aislados, se conservan:',
                'Tanto la cantidad de movimiento lineal como la energía cinética',
                ['Solo la energía cinética', 'Solo la rapidez de cada cuerpo por separado', 'Ninguna magnitud física'],
                'En ausencia de fuerzas externas netas se conserva el momentum, y por elasticidad también la energía cinética.'
              );
            }
            if (lvl === 18) {
              const m1 = 2, x1 = R(1, 5), m2 = 2, x2 = R(5, 11), xcm = (x1 + x2) / 2;
              return Q(
                '[Centro de Masa] Dos masas iguales de 2 kg están ubicadas en x₁ = ' + x1 + ' m y x₂ = ' + x2 + ' m. ¿Cuál es x_cm (en m)?',
                xcm,
                [x1 + x2, x2 - x1, x1],
                'Con masas iguales, x_cm = (x₁ + x₂)/2 = (' + x1 + ' + ' + x2 + ')/2 = ' + xcm + ' m.'
              );
            }
            if (lvl === 19) {
              const f = R(10, 40), r = R(1, 4);
              return Q(
                '[Torque] Una fuerza perpendicular de ' + f + ' N se aplica a ' + r + ' m del eje de giro. ¿Cuál es la magnitud del torque (en N·m)?',
                f * r,
                [f + r, r1(f / r), 0],
                'τ = r · F · sen(90°) = ' + r + ' × ' + f + ' = ' + (f * r) + ' N·m.'
              );
            }
            // Nivel 20: Equilibrio Rotacional
            return Q(
              '[Equilibrio Rotacional] Para que un cuerpo rígido esté en equilibrio mecánico completo, deben cumplirse:',
              'ΣF = 0 y Στ = 0 (respecto a cualquier punto)',
              ['Solo ΣF = 0', 'Solo velocidad angular constante distinta de cero', 'Masa nula y torque máximo'],
              'La ausencia de aceleración lineal exige ΣF = 0 y la ausencia de aceleración angular exige Στ = 0.'
            );
          }
        },
        icomp: {
          icon: '💻',
          topics: [
            'Evolución de la Computación y Arquitectura Von Neumann',
            'Unidades de Información: Bit, Byte y Múltiplos',
            'Sistema Binario y Conversiones',
            'Sistema Octal y Hexadecimal',
            'Representación de Números con Signo y Complemento a Dos',
            'Aritmética Binaria y Desbordamiento',
            'Álgebra de Boole y Compuertas Lógicas',
            'Simplificación Booleana y Tablas de Verdad',
            'CPU: Unidad de Control, ALU y Registros',
            'Jerarquía de Memoria: Caché, RAM y Almacenamiento',
            'Sistemas Operativos: Procesos y Planificación',
            'Sistemas de Archivos y Gestión de Recursos',
            'Redes de Computadoras y Modelo TCP/IP',
            'Algoritmos: Definición, Propiedades y Trazado',
            'Estructuras de Control: Secuencial, Condicional y Repetitiva',
            'Arreglos, Matrices y Cadenas de Caracteres',
            'Subprogramas, Parámetros y Recursividad',
            'Análisis de Complejidad Temporal (Notación Big-O)',
            'Algoritmos Fundamentales de Búsqueda y Ordenamiento',
            'Seguridad Informática y Representación de Datos'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Arquitectura Von Neumann] ¿Cuáles son los bloques clásicos de la arquitectura de Von Neumann?',
                'CPU (ALU + Control), Memoria, Entrada/Salida y Bus',
                ['GPU, disco SSD y tarjeta de red', 'Compilador, intérprete y depurador', 'Teclado, mouse y monitor'],
                'Von Neumann estructuró la computadora en unidad de procesamiento, unidad de control, memoria y E/S conectadas por buses.'
              );
            }
            if (lvl === 2) {
              const bytes = R(2, 8);
              return Q(
                '[Unidades de Información] ¿Cuántos bits equivalen exactamente a ' + bytes + ' bytes?',
                bytes * 8,
                [bytes * 10, bytes * 1024, bytes + 8],
                '1 byte = 8 bits → ' + bytes + ' × 8 = ' + (bytes * 8) + ' bits.'
              );
            }
            if (lvl === 3) {
              const n = R(9, 31);
              return Q(
                '[Binario a Decimal] Convierte el número binario ' + n.toString(2) + '₂ a base 10.',
                n,
                [n + 1, n - 1, n * 2],
                'Sumando las potencias de 2 de los bits en 1 de ' + n.toString(2) + '₂ se obtiene ' + n + '₁₀.'
              );
            }
            if (lvl === 4) {
              const val = R(10, 15);
              return Q(
                '[Hexadecimal] En el sistema hexadecimal (base 16), ¿qué valor decimal representa el dígito ' + val.toString(16).toUpperCase() + '?',
                val,
                [val + 6, 16 - val, val * 10],
                'En hexadecimal A=10, B=11, C=12, D=13, E=14 y F=15; por tanto ' + val.toString(16).toUpperCase() + '₁₆ = ' + val + '₁₀.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Complemento a Dos] ¿Cuál es la ventaja principal de usar complemento a dos para enteros con signo en hardware?',
                'Permite sumar y restar usando el mismo circuito sumador sin doble representación del cero',
                ['Elimina por completo el desbordamiento en cualquier tamaño de palabra', 'Permite almacenar decimales infinitos sin redondeo', 'Duplica el número de bits físicos del bus'],
                'El complemento a dos unifica la aritmética con y sin signo y tiene una única representación del cero.'
              );
            }
            if (lvl === 6) {
              const a = R(3, 10), b = R(2, 9), s = a + b;
              return Q(
                '[Aritmética Binaria] Suma en binario ' + a.toString(2) + '₂ + ' + b.toString(2) + '₂.',
                s.toString(2),
                [(s + 1).toString(2), (Math.abs(a - b)).toString(2), (a & b).toString(2)],
                'En decimal es ' + a + ' + ' + b + ' = ' + s + ', que en binario es ' + s.toString(2) + '₂.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Compuertas Lógicas] ¿Cuándo la salida de una compuerta AND de dos entradas es 1?',
                'Únicamente cuando ambas entradas son 1',
                ['Cuando al menos una entrada es 1', 'Cuando ambas entradas son 0', 'Siempre que las entradas sean distintas'],
                'La conjunción lógica AND exige A = 1 y B = 1 para producir 1.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Álgebra de Boole] Según los teoremas del álgebra booleana, ¿a qué se simplifica A + A\' (donde A\' es el complemento de A)?',
                '1',
                ['0', 'A', 'A\''],
                'Por ley del complemento (o identidad booleana), la disyunción de una variable con su negación siempre es 1.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[CPU] ¿Qué componente de la CPU coordina la secuencia de búsqueda, decodificación y ejecución de instrucciones?',
                'Unidad de Control (CU)',
                ['Memoria caché L2', 'Disco de estado sólido', 'Puente norte'],
                'La Unidad de Control dirige el flujo de señales de control hacia la ALU, registros y memoria.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Jerarquía de Memoria] En la jerarquía de memoria típica, ¿qué característica distingue a la memoria caché frente al disco duro?',
                'Menor capacidad y latencia mucho más baja (acceso más rápido)',
                ['Mayor capacidad de almacenamiento y no volatilidad', 'Mayor costo por bit y menor velocidad que los registros', 'Uso exclusivo para archivos de video'],
                'A medida que se sube hacia la CPU, la memoria es más rápida y costosa pero de menor capacidad.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Sistemas Operativos] ¿Qué es un proceso en un sistema operativo?',
                'Un programa en ejecución junto con su contexto, registros y espacio de direcciones',
                ['Un archivo de texto estático en disco', 'Un componente físico de la placa madre', 'Un lenguaje de programación'],
                'Un programa es pasivo en almacenamiento; al cargarse y ejecutarse constituye un proceso.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[Gestión de Recursos] ¿Qué situación ocurre cuando dos o más procesos esperan indefinidamente recursos retenidos por el otro?',
                'Interbloqueo (deadlock)',
                ['Paginación por demanda', 'Compilación cruzada', 'Caché hit'],
                'Un deadlock se produce cuando existe espera circular sobre recursos no expropiables.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Redes] En el modelo TCP/IP, ¿qué protocolo garantiza entrega ordenada, confiable y orientada a conexión de los datos?',
                'TCP (Transmission Control Protocol)',
                ['UDP sin control de flujo', 'ARP', 'HDMI'],
                'TCP establece conexión, reenvía paquetes perdidos y reordena segmentos para asegurar integridad.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Algoritmos] ¿Qué significa que un algoritmo sea «finito»?',
                'Que debe terminar tras un número finito de pasos para cualquier entrada válida',
                ['Que no puede usar bucles', 'Que ocupa menos de 1 KB de memoria', 'Que solo funciona con números enteros'],
                'Todo algoritmo válido debe detenerse en una cantidad finita de operaciones.'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Estructuras de Control] Si un bucle «for i desde 1 hasta 5» ejecuta su cuerpo 1 vez por iteración, ¿cuántas veces se ejecuta el cuerpo?',
                5,
                [4, 6, 1],
                'El rango 1, 2, 3, 4, 5 contiene exactamente 5 valores enteros.'
              );
            }
            if (lvl === 16) {
              const n = R(4, 12);
              return Q(
                '[Arreglos] En un arreglo indexado desde 0 de tamaño ' + n + ', ¿cuál es el índice del último elemento?',
                n - 1,
                [n, 0, n + 1],
                'Con indexación base 0, los índices válidos van de 0 a (N − 1), es decir hasta ' + (n - 1) + '.'
              );
            }
            if (lvl === 17) {
              const k = R(3, 6), fact = [1, 1, 2, 6, 24, 120, 720][k];
              return Q(
                '[Recursividad] Dada fact(n) = 1 si n ≤ 1, y n·fact(n − 1) en otro caso, ¿cuánto devuelve fact(' + k + ')?',
                fact,
                [k, fact + k, fact / 2],
                'fact(' + k + ') = ' + k + '! = ' + fact + '.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Complejidad Big-O] ¿Cuál es la complejidad temporal asintótica en el peor caso de la búsqueda binaria en un arreglo ordenado de n elementos?',
                'O(log n)',
                ['O(1)', 'O(n)', 'O(n²)'],
                'En cada paso la búsqueda binaria descarta la mitad del espacio restante: log₂(n) pasos.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Ordenamiento] ¿Qué algoritmo de ordenamiento divide recursivamente el arreglo a la mitad y combina sublistas ordenadas en O(n log n)?',
                'Merge Sort (ordenamiento por mezcla)',
                ['Búsqueda secuencial', 'Recorrido en preorden', 'Cifrado César'],
                'Merge Sort aplica divide y vencerás garantizando complejidad O(n log n) en todos los casos.'
              );
            }
            // Nivel 20: Seguridad de la Información
            return Q(
              '[Seguridad] ¿Qué propiedad de seguridad garantiza que la información no ha sido alterada de forma no autorizada?',
              'Integridad',
              ['Confidencialidad', 'No repudio únicamente', 'Latencia'],
              'La tríada CIA comprende Confidencialidad (acceso autorizado), Integridad (exactitud/no alteración) y Disponibilidad.'
            );
          }
        },
        introia: {
          icon: '🤖',
          topics: [
            'Historia, Paradigmas y Alcance de la IA (IA001)',
            'Agentes Inteligentes y Entornos de Tareas (PEAS)',
            'Resolución de Problemas mediante Búsqueda No Informada',
            'Búsqueda Informada: Heurísticas, Voraz y A*',
            'Búsqueda Local y Problemas de Optimización',
            'Juegos y Búsqueda Adversarial (Minimax y Alfa-Beta)',
            'Representación del Conocimiento y Lógica Proposicional',
            'Lógica de Primer Orden e Inferencia',
            'Razonamiento bajo Incertidumbre y Probabilidad',
            'Redes Bayesianas e Inferencia Probabilística',
            'Fundamentos de Machine Learning: Supervisado vs No Supervisado',
            'Regresión Lineal y Regresión Logística',
            'Árboles de Decisión y Bosques Aleatorios',
            'Vectores de Soporte (SVM) y k-Vecinos (k-NN)',
            'Evaluación de Modelos: Matriz de Confusión y Métricas',
            'Sobreajuste (Overfitting), Regularización y Validación Cruzada',
            'Perceptrón y Redes Neuronales Multicapa (MLP)',
            'Funciones de Activación, Retropropagación y Descenso del Gradiente',
            'Aprendizaje por Refuerzo: Agente, Estado, Acción y Recompensa',
            'Ética en IA, Sesgos Algorítmicos y Gobernanza'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Historia de la IA] ¿En qué evento y año se consolidó formalmente el campo de la Inteligencia Artificial?',
                'Conferencia de Dartmouth (1956)',
                ['Conferencia de Bletchley Park (1943)', 'Primer torneo de Deep Blue (1997)', 'Lanzamiento de AlexNet (2012)'],
                'En el verano de 1956 en Dartmouth College se acuñó y formalizó el término «Inteligencia Artificial».'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Agentes y PEAS] En la especificación PEAS de un agente inteligente, ¿qué significan las siglas P-E-A-S?',
                'Performance (Desempeño), Environment (Entorno), Actuators (Actuadores), Sensors (Sensores)',
                ['Perception, Execution, Algorithm, System', 'Prediction, Evaluation, Accuracy, Speed', 'Planning, Environment, Agent, State'],
                'PEAS define la medida de desempeño, el entorno de tarea, los actuadores y los sensores del agente.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Búsqueda No Informada] ¿Qué estrategia de búsqueda no informada explora primero todos los nodos a profundidad d antes de pasar a d + 1?',
                'Búsqueda en anchura (BFS)',
                ['Búsqueda en profundidad (DFS)', 'Ascenso de colinas (Hill Climbing)', 'Búsqueda voraz'],
                'BFS expande por niveles de profundidad usando una cola FIFO, siendo completa y óptima con costos uniformes.'
              );
            }
            if (lvl === 4) {
              const g = R(5, 14), h = R(3, 10);
              return Q(
                '[A*] Un nodo en A* tiene costo acumulado g(n) = ' + g + ' y estimación heurística h(n) = ' + h + '. ¿Cuál es el valor de f(n)?',
                g + h,
                [g - h, g * h, h],
                'En A*, f(n) = g(n) + h(n) = ' + g + ' + ' + h + ' = ' + (g + h) + '.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Búsqueda Local] ¿Cuál es una limitación clásica del algoritmo de ascenso de colinas (Hill Climbing) simple?',
                'Quedarse atrapado en óptimos locales, mesetas o crestas',
                ['Requiere almacenar todo el árbol de búsqueda en memoria', 'Solo funciona en espacios discretos finitos', 'No utiliza función objetivo'],
                'Al moverse solo hacia vecinos inmediatos mejores, puede detenerse en un máximo local no global.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Juegos Adversariales] En búsqueda adversarial (Minimax), la poda alfa-beta:',
                'Produce exactamente el mismo valor Minimax que explorar sin poda, evaluando menos ramas',
                ['Cambia la decisión óptima para jugar más rápido', 'Solo aplica a juegos de azar sin turnos', 'Elimina la necesidad de profundidad límite'],
                'La poda alfa-beta descarta subárboles que no pueden mejorar el resultado garantizado y preserva el valor exacto.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Lógica Proposicional en IA] En deducción lógica, la regla Modus Ponens establece que de α y (α → β) se infiere:',
                'β',
                ['¬β', 'α ∧ ¬β', 'No se puede inferir nada'],
                'Si α es verdadero y «si α entonces β» es verdadero, entonces β debe ser verdadero.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Lógica de Primer Orden] A diferencia de la lógica proposicional, la lógica de primer orden (FOL) representa explícitamente:',
                'Objetos, propiedades (predicados), relaciones, funciones y cuantificadores',
                ['Únicamente valores binarios sin variables', 'Probabilidades condicionales continuas', 'Pesos sinápticos de redes neuronales'],
                'FOL permite expresar afirmaciones generales sobre entidades y sus relaciones.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Probabilidad e Incertidumbre] Según el teorema de Bayes, P(H | E) es proporcional a:',
                'P(E | H) · P(H)',
                ['P(H) / P(E)', '1 − P(E | H)', 'P(H) + P(E)'],
                'P(H | E) = [P(E | H) · P(H)] / P(E); actualiza la creencia posterior dada la evidencia E.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Redes Bayesianas] En un grafo acíclico dirigido (DAG) de una red bayesiana, una arista de A hacia B indica:',
                'Dependencia probabilística directa donde B depende de su padre A',
                ['Que A y B son mutuamente excluyentes con probabilidad 0', 'Un bucle de retroalimentación temporal', 'Igualdad determinística A = B'],
                'La distribución conjunta factoriza según los nodos padres de cada variable en el DAG.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Paradigmas de ML] Detectar anomalías o agrupar documentos sin etiquetas previas corresponde a:',
                'Aprendizaje no supervisado',
                ['Aprendizaje supervisado por regresión', 'Programación imperativa clásica', 'Búsqueda en anchura'],
                'El aprendizaje no supervisado infiere patrones estructurales a partir de datos sin variable objetivo etiquetada.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[Regresión] ¿Qué función suele emplearse en clasificación binaria para mapear una combinación lineal z = wᵀx + b al rango (0, 1)?',
                'Función sigmoide (logística)',
                ['Función escalón sin derivada en todo punto', 'Identidad lineal f(z) = z', 'Función seno'],
                'La sigmoide σ(z) = 1 / (1 + e⁻ᶻ) produce valores en (0, 1) interpretables como probabilidad.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Árboles y Ensembles] ¿Cuál es el objetivo principal de Random Forest frente a un único árbol de decisión profundo?',
                'Reducir la varianza y el sobreajuste promediando múltiples árboles entrenados con bootstrap y submuestreo de atributos',
                ['Eliminar toda aleatoriedad del entrenamiento', 'Convertir el modelo en una regresión lineal pura', 'Reducir el número de muestras a 1'],
                'Agregar árboles descorrelacionados disminuye la varianza del predictor.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[SVM y k-NN] En una Máquina de Vectores de Soporte (SVM) de margen máximo, los «vectores de soporte» son:',
                'Los puntos de entrenamiento más cercanos al hiperplano de separación que determinan el margen',
                ['Todos los datos mal clasificados del conjunto de prueba', 'Los centroides de cada clase', 'Los hiperparámetros de tasa de aprendizaje'],
                'Solo los puntos en el margen o que violan el margen influyen directamente en la solución óptima.'
              );
            }
            if (lvl === 15) {
              const tp = R(30, 70), fp = R(10, 30), prec = Math.round(tp * 100 / (tp + fp));
              return Q(
                '[Métricas de Clasificación] Si un clasificador obtiene TP = ' + tp + ' y FP = ' + fp + ', ¿cuál es su Precision redondeada en %?',
                prec + '%',
                [(100 - prec) + '%', Math.round(fp * 100 / (tp + fp)) + '%', '50%'],
                'Precision = TP / (TP + FP) = ' + tp + ' / ' + (tp + fp) + ' ≈ ' + prec + '%.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Sobreajuste y Regularización] Cuando un modelo memoriza el ruido del conjunto de entrenamiento y rinde mal en datos nuevos, presenta:',
                'Sobreajuste (overfitting)',
                ['Subajuste severo (underfitting)', 'Convergencia global óptima', 'Fuga de datos nula'],
                'El sobreajuste ocurre cuando la complejidad del modelo supera la capacidad de generalizar patrones reales.'
              );
            }
            if (lvl === 17) {
              const inp = R(4, 8), hid = R(3, 6), params = inp * hid + hid;
              return Q(
                '[Redes Neuronales] Una capa oculta densa con ' + hid + ' neuronas recibe ' + inp + ' entradas y tiene bias por neurona. ¿Cuántos parámetros (pesos + bias) tiene esta capa?',
                params,
                [inp * hid, inp + hid, params + hid],
                'Pesos = ' + inp + ' × ' + hid + ' = ' + (inp * hid) + ', más ' + hid + ' sesgos (bias) → total ' + params + '.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Entrenamiento Neuronal] ¿Qué algoritmo calcula eficientemente los gradientes de la función de pérdida respecto a los pesos en una red multicapa?',
                'Retropropagación (Backpropagation)',
                ['Búsqueda en profundidad', 'Algoritmo de Dijkstra', 'Eliminación gaussiana'],
                'Backpropagation aplica la regla de la cadena desde la salida hacia las capas anteriores para obtener los gradientes.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Aprendizaje por Refuerzo] En un Proceso de Decisión de Markov (MDP), la política π define:',
                'Qué acción seleccionar (o su distribución de probabilidad) dado un estado',
                ['La función de pérdida supervisada sobre etiquetas', 'El tamaño del lote de validación', 'El número de capas convolucionales'],
                'La política π(a | s) guía el comportamiento del agente según el estado s observado.'
              );
            }
            // Nivel 20: Ética y Gobernanza en IA
            return Q(
              '[Ética en IA] ¿Por qué se auditan los modelos de IA antes de desplegarlos en ámbitos sensibles como salud, crédito o selección?',
              'Para detectar sesgos discriminatorios, riesgos de privacidad, falta de robustez y opacidad de decisiones',
              ['Porque los modelos pierden sus pesos al cambiar de servidor', 'Para garantizar un 100 % de exactitud en cualquier entrada', 'Porque está prohibido usar métricas cuantitativas'],
              'La gobernanza responsable de IA evalúa equidad, seguridad, explicabilidad y cumplimiento normativo.'
            );
          }
        },
        introsw: {
          icon: '🧑‍💻',
          topics: [
            'Naturaleza del Software y la Ingeniería de Software (SW101)',
            'Ética Profesional y Responsabilidad del Ingeniero de Software',
            'Procesos y Modelos del Ciclo de Vida del Software',
            'Desarrollo Ágil, Manifiesto Ágil y Scrum',
            'Ingeniería de Requisitos: Funcionales y No Funcionales',
            'Historias de Usuario, Criterios de Aceptación y Trazabilidad',
            'Modelado del Sistema y Casos de Uso',
            'Arquitectura de Software: Capas, Modularidad y Acoplamiento',
            'Cohesión, Acoplamiento y Diseño Orientado a Objetos',
            'Principios SOLID y Patrones de Diseño',
            'Gestión de Configuración y Control de Versiones (Git)',
            'Flujos de Trabajo Colaborativos, Ramas y Code Review',
            'Verificación y Validación: Niveles de Prueba',
            'Pruebas Unitarias, Integración, Sistema y Regresión',
            'Calidad del Software y Normas (ISO/IEC 25010)',
            'Métricas de Software y Complejidad Ciclomática',
            'Mantenimiento, Refactorización y Deuda Técnica',
            'Integración Continua y Entrega Continua (CI/CD)',
            'Gestión de Riesgos, Estimación y Planificación',
            'Documentación Técnica y Evolución del Producto'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Naturaleza del Software] Según la ingeniería de software, un producto de software abarca:',
                'Código fuente, estructuras de datos, configuraciones y documentación asociada',
                ['Únicamente el archivo ejecutable binario', 'Solo el hardware donde se instala', 'Únicamente los manuales de usuario'],
                'La ingeniería de software trata el software como un producto integral que requiere documentación, pruebas y evolución.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Ética en SW] Ante un fallo de seguridad detectado en un sistema en producción, el deber profesional exige:',
                'Reportar y mitigar el riesgo con transparencia y diligencia sin ocultar información crítica',
                ['Ignorarlo si no afecta la facturación inmediata', 'Culpar públicamente a un compañero sin evidencia', 'Deshabilitar registros de auditoría'],
                'Los códigos éticos de ingeniería de software (como ACM/IEEE) priorizan el interés público y la integridad del sistema.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Ciclo de Vida] ¿Cuál es una limitación del modelo en cascada estricto frente a proyectos con requisitos cambiantes?',
                'Asume que todos los requisitos quedan fijos al inicio y dificulta incorporar cambios tardíos',
                ['No permite documentar ninguna fase', 'Exige desplegar cada hora sin pruebas', 'Elimina la fase de diseño'],
                'En cascada secuencial, volver a etapas anteriores tras avanzar resulta costoso cuando los requisitos evolucionan.'
              );
            }
            if (lvl === 4) {
              return Q(
                '[Scrum] En Scrum, el artefacto que contiene la lista ordenada y priorizada de todo lo que se necesita en el producto es:',
                'Product Backlog',
                ['Burndown de arquitectura', 'Diagrama de secuencia', 'Matriz RACI'],
                'El Product Backlog es la fuente única y priorizada de trabajo para el producto.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Requisitos] «El sistema debe autenticar usuarios en menos de 500 ms bajo 1 000 peticiones concurrentes» es un requisito:',
                'No funcional (de rendimiento/eficiencia)',
                ['Funcional de negocio', 'De interfaz tipográfica', 'Excluyente de seguridad'],
                'Describe un atributo de calidad (tiempo de respuesta y escalabilidad), no una acción funcional.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Historias de Usuario] El formato clásico de una historia de usuario es:',
                'Como [rol], quiero [funcionalidad], para [beneficio/valor]',
                ['Si [evento], entonces [sql], sino [rollback]', 'Dado [código], compilar en [lenguaje]', 'El sistema debe tener [N] tablas'],
                'Este formato explicita quién necesita qué y para qué aporta valor.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Casos de Uso] En el modelado de requisitos, un caso de uso describe:',
                'La interacción entre un actor externo y el sistema para lograr un objetivo con valor observable',
                ['El esquema físico de discos y particiones', 'El algoritmo de ordenamiento interno de un arreglo', 'El contrato legal con el proveedor de nube'],
                'Los casos de uso capturan escenarios de uso del sistema desde la perspectiva de sus actores.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Arquitectura] Una buena arquitectura modular busca:',
                'Alta cohesión interna en cada módulo y bajo acoplamiento entre módulos',
                ['Alto acoplamiento global y baja cohesión', 'Concentrar toda la lógica en una sola clase gigante', 'Evitar interfaces entre componentes'],
                'Alta cohesión + bajo acoplamiento facilita comprender, probar y modificar partes sin efectos colaterales.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Cohesión y Acoplamiento] ¿Qué significa que una clase o módulo tenga «alta cohesión»?',
                'Que sus elementos y responsabilidades están estrechamente relacionados y enfocados en un propósito claro',
                ['Que depende de decenas de variables globales externas', 'Que tiene más de 5 000 líneas de código', 'Que no tiene métodos públicos'],
                'La cohesión mide qué tan enfocados y unidos están los miembros de un módulo.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Principios SOLID] La «S» en SOLID corresponde a:',
                'Single Responsibility Principle (Principio de Responsabilidad Única)',
                ['Simple Logic Order Design', 'Serverless On-Demand', 'Static Object Linking'],
                'SRP indica que un módulo debe tener una única razón principal para cambiar.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Control de Versiones] En Git, ¿qué comando crea una nueva rama o cambia a una rama existente?',
                'git checkout / git switch (o git branch)',
                ['git ping', 'git chmod', 'git format-disk'],
                'Las ramas permiten aislar el desarrollo de nuevas funcionalidades o correcciones.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[Flujo Colaborativo] ¿Cuál es el propósito principal de una Pull Request / Merge Request con revisión de código?',
                'Inspeccionar cambios, detectar defectos, compartir conocimiento y validar criterios antes de integrar',
                ['Borrar el historial de commits del repositorio', 'Saltarse las pruebas automatizadas', 'Desplegar sin aprobación'],
                'El code review eleva la calidad, mantenibilidad y alineación del equipo.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Verificación vs Validación] En ingeniería de software, «validación» responde principalmente a:',
                '¿Estamos construyendo el producto correcto que satisface las necesidades reales del usuario?',
                ['¿El código compila sin advertencias del compilador?', '¿Cuántos bytes ocupa el archivo fuente?', '¿Qué color tiene el botón?'],
                'Verificación revisa si se cumple lo especificado («bien construido»); validación revisa si cumple lo que el usuario necesita («producto correcto»).'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Pruebas] ¿Qué nivel de prueba verifica el funcionamiento conjunto de módulos ya probados por separado?',
                'Prueba de integración',
                ['Prueba unitaria aislada', 'Análisis léxico', 'Minificación de recursos'],
                'Las pruebas de integración comprueban las interfaces e interacciones entre componentes.'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Calidad] Según modelos de calidad como ISO/IEC 25010, la «mantenibilidad» incluye subcaracterísticas como:',
                'Modularidad, reusabilidad, analizabilidad, modificabilidad y testeabilidad',
                ['Consumo eléctrico del monitor', 'Peso físico del servidor', 'Antigüedad del dominio'],
                'La mantenibilidad refleja qué tan fácil y seguro es modificar y probar el software.'
              );
            }
            if (lvl === 16) {
              const e = R(8, 16), n = R(6, 12), vg = e - n + 2;
              return Q(
                '[Métricas] Para un grafo de flujo de control conexo con E = ' + e + ' aristas y N = ' + n + ' nodos (P = 1), ¿cuál es V(G) = E − N + 2P?',
                vg,
                [e - n, e + n, vg + 2],
                'Complejidad ciclomática de McCabe: V(G) = ' + e + ' − ' + n + ' + 2(1) = ' + vg + '.'
              );
            }
            if (lvl === 17) {
              return Q(
                '[Deuda Técnica] La «deuda técnica» se refiere a:',
                'El costo futuro de retrabajo generado por optar por soluciones rápidas o atajos en lugar de un diseño limpio',
                ['Un préstamo bancario de la empresa', 'La factura mensual del proveedor de internet', 'La cantidad de usuarios activos'],
                'Acumular deuda técnica sin pagarla mediante refactorización ralentiza futuras entregas.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[CI/CD] La Integración Continua (CI) consiste en:',
                'Integrar cambios de código frecuentemente al repositorio principal y ejecutar compilación y pruebas automáticas',
                ['Esperar 6 meses para fusionar todas las ramas', 'Subir código manualmente por FTP sin pruebas', 'Apagar el servidor cada noche'],
                'CI detecta conflictos y fallos temprano al automatizar builds y tests en cada integración.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Gestión de Riesgos] En gestión de proyectos de software, la exposición al riesgo suele estimarse considerando:',
                'La probabilidad de ocurrencia del riesgo y su impacto potencial sobre el proyecto',
                ['Solo el número de líneas comentadas', 'El color del tema del editor', 'La fecha de nacimiento del equipo'],
                'Priorizar riesgos combina probabilidad e impacto para planificar mitigación y contingencia.'
              );
            }
            // Nivel 20: Evolución del Software
            return Q(
              '[Evolución] Las leyes de evolución del software de Lehman señalan que un sistema usado en el mundo real:',
              'Debe adaptarse continuamente a cambios del entorno y del negocio o volverse progresivamente menos útil',
              ['Permanece inmutable sin necesidad de cambios', 'Se vuelve automáticamente más simple sin mantenimiento', 'Deja de necesitar pruebas tras la versión 1.0'],
              'El entorno cambia constantemente, por lo que el software útil requiere evolución continua.'
            );
          }
        },
        introind: {
          icon: '🏭',
          topics: [
            'Concepto y Alcance de la Ingeniería Industrial (GE101)',
            'Evolución Histórica: Revoluciones Industriales y Taylorismo',
            'Sistemas Productivos: Entradas, Procesos, Salidas y Retroalimentación',
            'Productividad: Parcial, Multivariable y Total',
            'Eficiencia, Eficacia y Efectividad Organizacional',
            'Ingeniería de Métodos y Diagramas de Proceso',
            'Estudio de Tiempos, Tiempo Estándar y Suplementos',
            'Takt Time, Tiempo de Ciclo y Capacidad de Planta',
            'Distribución de Planta y Disposición de Equipos',
            'Ergonomía y Seguridad y Salud en el Trabajo (SST)',
            'Gestión de Inventarios y Modelo EOQ',
            'Cadena de Suministro y Logística Industrial',
            'Control Estadístico de Procesos (CEP) y Cartas de Control',
            'Herramientas de Calidad: Pareto, Ishikawa y 5 Porqués',
            'Filosofía Lean Manufacturing y Eliminación de Mudas (7/8 Desperdicios)',
            '5S, Poka-Yoke, SMED y Kanban',
            'Mantenimiento Productivo Total (TPM) y OEE',
            'Gestión de Proyectos: Gantt, PERT y Ruta Crítica (CPM)',
            'Ingeniería Económica y Evaluación de Inversiones',
            'Sostenibilidad Industrial y Economía Circular'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Ingeniería Industrial] La Ingeniería Industrial se distingue por su enfoque integrador sobre:',
                'Sistemas de personas, materiales, información, equipos y energía para optimizar procesos y recursos',
                ['Diseño exclusivo de puentes colgantes', 'Programación de controladores gráficos de videojuegos', 'Diagnóstico clínico de pacientes'],
                'Integra factores humanos, técnicos y económicos en sistemas productivos y de servicios.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Administración Científica] Frederick W. Taylor aportó principalmente a la ingeniería industrial:',
                'El estudio sistemático de métodos de trabajo y medición de tiempos estándar',
                ['La teoría de la relatividad general', 'El modelo relacional de bases de datos', 'La máquina de vapor de Watt'],
                'Taylor sentó bases de estandarización de tareas, métodos y tiempos.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Sistemas Productivos] En un sistema de transformación industrial, las «salidas» incluyen:',
                'Productos terminados, servicios entregados, residuos/subproductos e información de desempeño',
                ['Únicamente materia prima sin procesar', 'Solo la energía eléctrica consumida', 'Exclusivamente los planos iniciales'],
                'Todo sistema productivo transforma entradas en salidas útiles y subproductos/residuos.'
              );
            }
            if (lvl === 4) {
              const outU = R(600, 1800), hrs = R(20, 60), prod = r1(outU / hrs);
              return Q(
                '[Productividad] Una línea ensambla ' + outU + ' unidades en ' + hrs + ' horas-hombre. ¿Cuál es la productividad laboral (unid/h-h)?',
                prod,
                [outU * hrs, r1(hrs / outU), outU],
                'Productividad = Salidas / Insumos = ' + outU + ' / ' + hrs + ' = ' + prod + ' unid/h-h.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Eficiencia vs Eficacia] «Eficacia» mide principalmente:',
                'El grado en que se alcanzan los objetivos o resultados planificados',
                ['La reducción del costo unitario de energía', 'El número de operarios por turno', 'La velocidad de giro de un motor'],
                'Eficacia es lograr la meta; eficiencia es lograrla con el menor uso de recursos.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Ingeniería de Métodos] Antes de cronometrar una operación en estudio del trabajo, es fundamental:',
                'Estandarizar y mejorar el método de trabajo eliminando movimientos innecesarios',
                ['Acelerar el cronómetro sin observar el método', 'Eliminar todas las inspecciones de calidad', 'Duplicar el inventario en proceso'],
                'No conviene estandarizar un método ineficiente; primero se mejora el método y luego se mide el tiempo.'
              );
            }
            if (lvl === 7) {
              const tn = R(10, 30), sup = 0.1, te = r1(tn * (1 + sup));
              return Q(
                '[Tiempo Estándar] Si el tiempo normal de una tarea es TN = ' + tn + ' min y se aplica un suplemento total del 10 %, ¿cuál es el tiempo estándar TE (en min)?',
                te,
                [tn, r1(tn * 0.9), r1(tn * 1.2)],
                'TE = TN × (1 + s) = ' + tn + ' × 1,10 = ' + te + ' min.'
              );
            }
            if (lvl === 8) {
              const tDisp = 480, dem = [120, 160, 240, 480][R(0, 3)], takt = r1(tDisp / dem);
              return Q(
                '[Takt Time] Un turno dispone de ' + tDisp + ' min efectivos para atender una demanda de ' + dem + ' unidades. ¿Cuál es el Takt Time (min/unid)?',
                takt,
                [r1(dem / tDisp), tDisp - dem, 1],
                'Takt Time = Tiempo disponible / Demanda del cliente = ' + tDisp + ' / ' + dem + ' = ' + takt + ' min/unid.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Distribución de Planta] Una distribución por proceso (funcional) agrupa:',
                'Máquinas o recursos de función similar (por ejemplo, todos los tornos juntos) para variedad de productos',
                ['Una línea dedicada a un único producto de altísimo volumen', 'Un solo puesto fijo alrededor del cual se mueve todo', 'Únicamente almacenes sin producción'],
                'La distribución por proceso favorece la flexibilidad ante variedad de lotes y rutas variadas.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Ergonomía y SST] Según la jerarquía de controles en Seguridad y Salud en el Trabajo (SST), la medida más alta y preferente es:',
                'Eliminación del peligro',
                ['Uso exclusivo de equipo de protección personal (EPP)', 'Colocar un cartel de advertencia', 'Rotar al trabajador tras lesionarse'],
                'Eliminar el peligro de raíz es más eficaz que depender únicamente de barreras o EPP.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Inventarios EOQ] En el modelo clásico EOQ (Cantidad Económica de Pedido), el lote óptimo Q* ocurre cuando:',
                'El costo anual de ordenar iguala al costo anual de mantener inventario',
                ['El inventario de seguridad es igual a cero en todos los casos', 'El precio unitario es infinito', 'La demanda anual es negativa'],
                'Derivar el costo total respecto a Q e igualar a cero muestra que costo de ordenar = costo de mantener en Q*.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[Cadena de Suministro] El «efecto látigo» (bullwhip effect) en una cadena de suministro se refiere a:',
                'La amplificación progresiva de la variabilidad de los pedidos hacia aguas arriba',
                ['La reducción automática de costos de transporte marítimo', 'La eliminación de tiempos de entrega', 'La igualdad exacta de inventarios en todos los eslabones'],
                'Pequeñas variaciones en la demanda final generan oscilaciones cada vez mayores en proveedores y fabricantes.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Control Estadístico] En una carta de control estadístico (SPC), un proceso fuera de control estadístico se evidencia cuando:',
                'Aparecen puntos fuera de los límites de control o patrones no aleatorios sistemáticos',
                ['Todos los puntos caen dentro de los límites de control sin rachas anómalas', 'El tamaño de muestra es constante', 'Se registra la hora del turno'],
                'Causas asignables producen puntos fuera de límites o tendencias/rachas no aleatorias.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Herramientas de Calidad] Un diagrama de Ishikawa (espina de pescado) se utiliza principalmente para:',
                'Explorar y categorizar causas potenciales de un problema o efecto de calidad',
                ['Calcular el valor actual neto (VAN)', 'Programar la ruta crítica de un proyecto', 'Medir la resistencia eléctrica'],
                'Agrupa causas probables (por ejemplo 6M: Mano de obra, Método, Máquina, Material, Medición, Medio ambiente).'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Lean Manufacturing] En Lean, «muda» significa:',
                'Toda actividad que consume recursos pero no agrega valor desde la perspectiva del cliente',
                ['Una máquina automatizada de alta velocidad', 'El margen bruto de utilidad', 'Un plano isométrico'],
                'Ejemplos clásicos de muda son esperas, transporte innecesario, sobreproducción, reprocesos y exceso de inventario.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Poka-Yoke y 5S] Un dispositivo «Poka-Yoke» está diseñado para:',
                'Prevenir errores humanos o hacerlos evidentes de inmediato antes de que se propaguen',
                ['Aumentar el inventario en almacén', 'Reemplazar toda capacitación', 'Medir la inflación anual'],
                'Son mecanismos a prueba de errores (por ejemplo conectores asimétricos que impiden conectar al revés).'
              );
            }
            if (lvl === 17) {
              return Q(
                '[TPM y OEE] El OEE (Overall Equipment Effectiveness) se calcula como el producto de:',
                'Disponibilidad × Rendimiento × Calidad',
                ['Costo + Precio + Impuesto', 'Ventas × Inventario × Demora', 'Horas × Operarios × Turnos'],
                'OEE mide qué tan efectivamente se utiliza la capacidad de un equipo considerando paradas, velocidad y piezas buenas.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Gestión de Proyectos] En el método de la Ruta Crítica (CPM), la «holgura» de una actividad en la ruta crítica es:',
                'Cero (retrasarla retrasa la fecha de finalización del proyecto)',
                ['Igual a la duración total del proyecto', 'Siempre negativa', 'El doble de su duración'],
                'Las actividades críticas no admiten demora sin extender la duración mínima del proyecto.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Ingeniería Económica] Si el Valor Actual Neto (VAN) de un proyecto de inversión a una tasa de descuento i es mayor que cero (VAN > 0):',
                'El proyecto genera valor económico por encima del costo de oportunidad del capital i',
                ['El proyecto siempre pierde dinero en efectivo', 'La tasa de retorno es exactamente cero', 'No requiere inversión inicial'],
                'VAN > 0 indica que los flujos descontados superan la inversión inicial.'
              );
            }
            // Nivel 20: Sostenibilidad Industrial
            return Q(
              '[Economía Circular] La economía circular busca:',
              'Mantener productos, componentes y materiales en uso el mayor tiempo posible, regenerando sistemas naturales',
              ['Extraer recursos sin límite y desechar todo tras un único uso', 'Priorizar la obsolescencia programada corta', 'Evitar el reciclaje o reaprovechamiento'],
              'Sustituye el esquema lineal «tomar-hacer-desechar» por diseño circular, reutilización, reparación y reciclaje.'
            );
          }
        },
        pensis: {
          icon: '🕸️',
          topics: [
            'Enfoque Reduccionista vs Enfoque Sistémico (SI101)',
            'Definición de Sistema: Elementos, Atributos, Relaciones y Propósito',
            'Frontera, Entorno, Entradas, Procesos y Salidas',
            'Sistemas Abiertos, Cerrados y Aislados',
            'Propiedades Sistémicas: Sinergia, Emergencia y Recursividad',
            'Entropía, Neguentropía y Homeostasis',
            'Retroalimentación Positiva y Retroalimentación Negativa',
            'Ley de la Variedad Requerida de W. Ross Ashby',
            'Cibernética y Modelo de Sistema Viable (VSM de Stafford Beer)',
            'Sistemas Duros vs Sistemas Blandos',
            'Metodología de Sistemas Blandos (SSM de Peter Checkland)',
            'Definición Raíz y Análisis CATWOE',
            'Modelos Conceptuales y Comparación con la Realidad',
            'Pensamiento Sistémico y Arquetipos Sistémicos',
            'Dinámica de Sistemas: Bucles de Refuerzo y Balance',
            'Retardos Temporales y Comportamiento No Lineal',
            'La Organización como Sistema Sociotécnico',
            'Sistemas de Información en el Contexto Organizacional',
            'Rol del Ingeniero de Sistemas en la Solución de Problemas Complejos',
            'Visión Integral del Ingeniero de Sistemas FIIS-UNI'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Enfoque Sistémico] Frente al análisis analítico tradicional que aísla partes, el enfoque sistémico enfatiza:',
                'Las interacciones entre componentes, la totalidad y cómo el contexto influye en el comportamiento',
                ['Estudiar cada pieza ignorando cualquier conexión', 'Suponer que todos los problemas son puramente mecánicos', 'Eliminar el análisis de objetivos'],
                'El enfoque sistémico observa las relaciones y dinámicas del conjunto.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Componentes de un Sistema] En un sistema, los «atributos» son:',
                'Las propiedades o características que describen a los elementos o al sistema',
                ['Las flechas que unen dos sistemas distintos', 'Solo los programas informáticos', 'El presupuesto anual'],
                'Un sistema se describe por sus elementos, atributos (propiedades), relaciones y el objetivo/propósito.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Frontera y Entorno] La frontera de un sistema delimita:',
                'Qué se considera parte interna del sistema y qué pertenece a su entorno',
                ['La capacidad máxima del disco duro', 'El número de empleados de la competencia', 'La velocidad de la luz'],
                'Definir la frontera es clave porque determina qué variables se controlan y cuáles son externas.'
              );
            }
            if (lvl === 4) {
              return Q(
                '[Tipos de Sistemas] Un sistema cerrado se caracteriza principalmente porque:',
                'No intercambia materia con su entorno (aunque sí puede intercambiar energía/calor)',
                ['Intercambia libremente materia, energía e información', 'No tiene ninguna ley física', 'Es siempre un sistema biológico'],
                'En termodinámica y teoría de sistemas, el sistema abierto intercambia materia y energía; el cerrado no intercambia materia.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Emergencia y Recursividad] La «recursividad» en un sistema implica que:',
                'Un sistema contiene subsistemas viables y a su vez forma parte de un suprasistema mayor',
                ['El sistema se reinicia cada segundo', 'No existen niveles jerárquicos', 'Solo hay un único elemento'],
                'Los sistemas complejos presentan jerarquías anidadas de sistemas dentro de sistemas.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Entropía y Neguentropía] La «neguentropía» (entropía negativa) representa:',
                'La importación de energía, orden o información que contrarresta el desorden y la degradación del sistema',
                ['El aumento inevitable del caos sin intervención', 'La ausencia total de comunicación', 'Una falla de red'],
                'Los sistemas abiertos importan neguentropía para mantener su estructura y organización.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Retroalimentación] La retroalimentación positiva en un bucle causal tiende a:',
                'Amplificar o reforzar el cambio inicial (crecimiento o colapso acelerado)',
                ['Mantener el sistema en equilibrio estable sin variación', 'Anular cualquier efecto', 'Detener toda entrada'],
                'Los bucles reforzadores amplifican cambios (por ejemplo interés compuesto o propagación viral).'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Ley de Ashby] La Ley de la Variedad Requerida establece que:',
                'Solo la variedad puede absorber variedad: el regulador necesita al menos tanta variedad como las perturbaciones para controlarlas',
                ['Un sistema simple siempre controla sin límites a uno complejo', 'La variedad debe ser cero para lograr estabilidad', 'Las perturbaciones no afectan al control'],
                'Un controlador con repertorio limitado no puede regular eficazmente perturbaciones muy variadas sin ampliar su variedad.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Modelo de Sistema Viable] En el VSM de Stafford Beer, la viabilidad de una organización depende de:',
                'Funciones de operación, coordinación, control/auditoría, inteligencia/planificación y política/identidad',
                ['Contar únicamente con un servidor central', 'Tener un solo departamento sin comunicación', 'Eliminar la función de auditoría'],
                'El VSM modela cómo un sistema mantiene su identidad y adaptación en entornos cambiantes.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Sistemas Duros vs Blandos] Un «sistema blando» se caracteriza típicamente por:',
                'Involucrar actores humanos con percepciones, valores y objetivos en conflicto o mal definidos',
                ['Tener ecuaciones exactas y metas numéricas inequívocas desde el inicio', 'Ser exclusivamente un circuito electrónico', 'No tener personas involucradas'],
                'Los problemas blandos son sociales y organizacionales, donde el «qué» hacer es parte del problema.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[SSM de Checkland] En la Metodología de Sistemas Blandos (SSM), ¿qué se construye a partir de las definiciones raíz?',
                'Modelos conceptuales (sistemas de actividad humana) para debatir cambios deseables y factibles',
                ['El presupuesto contable auditado', 'El plano eléctrico de alta tensión', 'El código máquina compilado'],
                'Los modelos conceptuales representan las actividades necesarias para cumplir la transformación de la definición raíz.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[CATWOE] En el análisis CATWOE de SSM, la letra «T» representa:',
                'Transformation (Transformación de entradas en salidas)',
                ['Tiempo de ejecución', 'Topología de red', 'Tasa impositiva'],
                'CATWOE: Customers (Clientes), Actors (Actores), Transformation (Transformación), Weltanschauung (cosmovisión), Owners (Dueños), Environment (Entorno).'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Comparación en SSM] En el paso de comparación de SSM, los modelos conceptuales se contrastan con la situación real para:',
                'Estructurar un debate participativo sobre diferencias, mejoras viables y cambios culturales/estructurales',
                ['Declarar culpable a un usuario', 'Reemplazar a todas las personas por un algoritmo', 'Omitir el punto de vista de los actores'],
                'Sirve como instrumento de diálogo y aprendizaje organizacional.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Arquetipos Sistémicos] El arquetipo «Límites al crecimiento» muestra que un proceso reforzador de expansión:',
                'Eventualmente encuentra una limitación o freno que desacelera o estabiliza el crecimiento',
                ['Crece hasta el infinito sin ningún límite', 'Disminuye desde el primer instante', 'No depende de recursos ni capacidad'],
                'Impulsar más el motor sin atender el factor limitante suele generar frustración o estancamiento.'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Dinámica de Sistemas] Un bucle de balance (compensador) busca:',
                'Llevar una variable hacia una meta o estado de equilibrio',
                ['Generar explosión exponencial ilimitada', 'Ignorar la brecha entre estado actual y meta', 'Duplicar el error en cada paso'],
                'Los bucles balanceadores actúan como reguladores frente a discrepancias.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Retardos Temporales] Los retardos (delays) en sistemas dinámicos suelen provocar:',
                'Oscilaciones, sobrecorrecciones o demoras en percibir el efecto de una acción',
                ['Respuesta instantánea con error cero', 'Eliminación de toda dinámica temporal', 'Igualdad entre causa y efecto simultáneos'],
                'Cuando la retroalimentación tarda en llegar, es común corregir en exceso antes de ver el resultado.'
              );
            }
            if (lvl === 17) {
              return Q(
                '[Sistema Sociotécnico] El enfoque sociotécnico sostiene que el desempeño óptimo de una organización requiere:',
                'Optimizar conjuntamente el subsistema social (personas, roles, cultura) y el subsistema técnico (procesos, herramientas)',
                ['Implementar tecnología ignorando cómo trabajan y se organizan las personas', 'Priorizar solo la estructura formal sin tecnología', 'Separar completamente técnica y organización'],
                'Imponer herramientas técnicas sin considerar prácticas y relaciones humanas suele fracasar.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Sistemas de Información] Un sistema de información organizacional tiene como fin último:',
                'Capturar, procesar, almacenar y distribuir información para apoyar operaciones, coordinación y toma de decisiones',
                ['Almacenar datos sin que nadie los consulte ni decida con ellos', 'Sustituir la estrategia del negocio', 'Funcionar sin usuarios'],
                'La información es valiosa cuando apoya procesos y decisiones alineadas con los objetivos.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Rol del Ingeniero de Sistemas] Al abordar un problema organizacional complejo, el ingeniero de sistemas debe primero:',
                'Comprender el contexto, los actores, las interrelaciones y el propósito antes de imponer una solución técnica',
                ['Codificar la primera solución que se le ocurra sin analizar el problema', 'Asumir que todo se resuelve comprando más hardware', 'Ignorar restricciones del entorno'],
                'Definir bien el problema sistémico evita resolver el problema equivocado.'
              );
            }
            // Nivel 20: Visión FIIS-UNI
            return Q(
              '[Visión Integral] La integración del pensamiento sistémico con la ingeniería permite al egresado de la FIIS-UNI:',
                'Diseñar soluciones técnicas, organizacionales y de información coherentes, sostenibles y centradas en el valor humano',
                ['Limitarse a tareas aisladas sin visión de conjunto', 'Desconocer el impacto social de los sistemas', 'Separar análisis de implementación'],
                'Combina rigor analítico y modelado con visión sistémica de la organización y la sociedad.'
              );
          }
        },
        dibujo: {
          icon: '✏️',
          topics: [
            'Importancia del Dibujo Técnico y Normalización en Ingeniería (TE101)',
            'Formatos de Papel (ISO A0–A4), Cajetín y Márgenes',
            'Instrumentos de Dibujo y Técnicas de Trazado',
            'Tipos de Líneas Normalizadas y Jerarquía de Trazos',
            'Caligrafía Técnica Normalizada',
            'Escalas: Natural, de Ampliación y de Reducción',
            'Construcciones Geométricas Básicas: Perpendiculares, Paralelas y Bisectrices',
            'Empalmes, Tangencias y Curvas Geométricas',
            'Proyección Ortogonal y Fundamentos del Diedro',
            'Sistema Europeo (ISO-E / Primer Diedro) vs Americano (ISO-A)',
            'Vistas Principales: Frontal (Alzado), Superior (Planta) y Lateral',
            'Correspondencia y Relación entre Vistas Ortogonales',
            'Principios Generales de Acotado y Líneas de Cota',
            'Acotado de Diámetros, Radios, Arcos y Chaflanes',
            'Secciones y Cortes: Planos de Corte y Rayado (Achurado)',
            'Cortes Totales, Semicortes y Cortes Parciales',
            'Vistas Auxiliares Simples y Proyecciones Inclinadas',
            'Perspectiva Isométrica: Ejes, Escala Isométrica y Círculos',
            'Perspectiva Caballera y Perspectiva Cónica',
            'Lectura e Interpretación Integral de Planos de Ingeniería'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Normalización] ¿Por qué son indispensables las normas en el dibujo de ingeniería?',
                'Para que cualquier técnico o ingeniero interprete un plano de forma inequívoca y universal',
                ['Para que cada dibujante invente sus propios símbolos', 'Para evitar escribir medidas en los planos', 'Solo para planos artísticos'],
                'La normalización (ISO, NTP, ASME) estandariza líneas, vistas, escalas y cotas para evitar ambigüedades.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Formatos ISO] En la serie ISO A, cada formato sucesivo (por ejemplo de A3 a A4) tiene:',
                'La mitad del área del formato anterior',
                ['El doble del área del formato anterior', 'El mismo ancho pero el triple de largo', 'Dimensiones circulares'],
                'A3 (297 × 420 mm) dividido a la mitad a lo largo de su lado mayor da A4 (210 × 297 mm).'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Instrumentos] Combinando una regla T o borde horizontal con una escuadra de 30°–60°, ¿qué ángulos adicionales a 30° y 60° se pueden trazar directamente?',
                '15° y 75° (además de 90°)',
                ['13° y 77°', '5° y 175°', 'Solo 45°'],
                'Sumando o restando 30° y 45° (o 60° y 15°) se obtienen ángulos múltiplos de 15°.'
              );
            }
            if (lvl === 4) {
              return Q(
                '[Tipos de Líneas] ¿Qué tipo de línea se emplea para indicar el plano de corte en una sección?',
                'Línea de trazo y punto fina, con trazos gruesos en los extremos y cambios de dirección',
                ['Línea continua fina sin extremos', 'Línea a mano alzada continua', 'Línea punteada sin norma'],
                'El plano de corte se indica con línea de trazo y punto fina reforzada en extremos y vértices.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Caligrafía Técnica] En rotulación/caligrafía técnica normalizada, se busca principalmente:',
                'Legibilidad, uniformidad en altura, inclinación y espaciado de letras y números',
                ['Estilo cursivo ornamental con trazos variables', 'Escribir lo más pequeño posible sin importar lectura', 'Mezclar mayúsculas y minúsculas sin criterio'],
                'La claridad de textos y cotas previene errores de fabricación o montaje.'
              );
            }
            if (lvl === 6) {
              const esc = pick([2, 5, 10, 20]), dPlan = R(15, 50), dReal = dPlan * esc;
              return Q(
                '[Escalas] En un plano a escala 1:' + esc + ', un elemento dibujado mide ' + dPlan + ' mm. ¿Cuál es su medida real (en mm)?',
                dReal,
                [dPlan, r1(dPlan / esc), dPlan + esc],
                'Escala 1:' + esc + ' significa 1 unidad en plano = ' + esc + ' unidades reales → ' + dPlan + ' × ' + esc + ' = ' + dReal + ' mm.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Construcciones Geométricas] La bisectriz de un ángulo es el lugar geométrico de los puntos que:',
                'Equidistan de los dos lados del ángulo',
                ['Equidistan de los extremos de un segmento', 'Forman un círculo completo', 'Son paralelos a la base'],
                'Todo punto de la bisectriz está a igual distancia perpendicular de ambos lados del ángulo.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Tangencias y Empalmes] Si una recta es tangente a una circunferencia en el punto T, el radio trazado a T forma con la recta un ángulo de:',
                '90° (es perpendicular a la tangente en el punto de tangencia)',
                ['45°', '30°', '0°'],
                'El radio al punto de tangencia es siempre perpendicular a la recta tangente.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Proyección Ortogonal] En proyección ortogonal, las líneas proyectantes son:',
                'Perpendiculares al plano de proyección',
                ['Convergentes a un punto de fuga cercano', 'Paralelas al objeto y perpendiculares entre sí', 'Curvas'],
                'En proyección ortogonal cilíndrica los rayos proyectantes inciden perpendicularmente sobre el plano.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[ISO-E vs ISO-A] En el sistema americano (ISO-A / tercer diedro), la vista lateral derecha se coloca:',
                'A la derecha de la vista frontal',
                ['A la izquierda de la vista frontal', 'Debajo de la vista inferior', 'Encima de la vista superior'],
                'En el tercer diedro (ISO-A) las vistas se abaten hacia el lado en que se ubican respecto al alzado (derecha a la derecha, superior arriba).'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Vistas Principales] Las seis vistas principales de un cubo/pieza en proyección diédrica se obtienen proyectando sobre:',
                'Las seis caras de un paralelepípedo/cubo imaginario que rodea al objeto',
                ['Seis planos inclinados a 15°', 'Un solo plano rotado seis veces', 'Dos planos paralelos'],
                'Cada cara del cubo envolvente define una vista principal (frontal, superior, inferior, lateral izquierda, lateral derecha, posterior).'
              );
            }
            if (lvl === 12) {
              return Q(
                '[Correspondencia de Vistas] Entre la vista frontal y la vista superior alineadas ortogonalmente, ¿qué dimensión coincide en ancho?',
                'La longitud (ancho horizontal de izquierda a derecha)',
                ['La altura vertical', 'El espesor diagonal', 'Ninguna dimensión coincide'],
                'Vista frontal y superior comparten el ancho; vista frontal y lateral comparten la altura; superior y lateral comparten la profundidad.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Acotado] Las líneas de cota deben evitar, en lo posible:',
                'Cruzar otras líneas de cota o cortarse con líneas de contorno innecesariamente',
                ['Tener puntas de flecha', 'Indicar el valor numérico', 'Ser paralelas a la arista acotada'],
                'Un acotado limpio evita cruces confusos y mantiene separación ordenada respecto al contorno.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Diámetros y Radios] Para acotar una circunferencia completa suele anteponerse el símbolo Ø, mientras que para un arco se emplea:',
                'La letra R (de radio)',
                ['La letra D', 'El símbolo %', 'Un asterisco *'],
                'Ø indica diámetro (circunferencia completa) y R indica radio (arco de circunferencia).'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Secciones y Cortes] En un corte de una pieza, el rayado (achurado) se aplica sobre:',
                'Las superficies por donde pasa efectivamente el plano de corte (material cortado)',
                ['Los espacios vacíos o agujeros pasantes', 'Todas las caras visibles posteriores', 'El cajetín del plano'],
                'El rayado resalta el material seccionado por el plano de corte.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Tipos de Cortes] Un «semicorte» (corte a 90° / un cuarto de pieza) es especialmente útil en piezas:',
                'Simétricas, mostrando la mitad en corte y la otra mitad en vista exterior',
                ['Completamente asimétricas sin eje de simetría', 'Que no tienen huecos internos', 'Planas de 0,1 mm'],
                'Aprovecha la simetría para visualizar interior y exterior en una misma vista.'
              );
            }
            if (lvl === 17) {
              return Q(
                '[Vistas Auxiliares] Una vista auxiliar simple se utiliza principalmente para:',
                'Mostrar una superficie inclinada en su verdadera magnitud y forma sin deformación',
                ['Reemplazar el cajetín', 'Aumentar el grosor de las líneas', 'Cambiar el sistema de unidades'],
                'Al proyectar perpendicularmente a una cara inclinada, se aprecia su magnitud real.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Perspectiva Isométrica] En dibujo isométrico, una circunferencia situada en un plano paralelo a dos ejes isométricos se proyecta como:',
                'Una elipse',
                ['Un cuadrado perfecto', 'Un triángulo equilátero', 'Una línea recta'],
                'El acortamiento angular en isometría transforma círculos en elipses.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Perspectiva Caballera] En perspectiva caballera, un eje se dibuja perpendicular al plano del cuadro (o inclinado) y los otros dos forman:',
                'Ángulo recto (90°) entre sí, paralelos al plano frontal',
                ['Ángulos de 15° únicamente', '60° y 120° obligatorios', '0°'],
                'La cara frontal paralela al plano del dibujo mantiene su forma y ángulos reales de 90°.'
              );
            }
            // Nivel 20: Lectura Integral de Planos
            return Q(
              '[Lectura de Planos] Antes de fabricar o ensamblar a partir de un plano técnico, es imprescindible verificar:',
              'Escala, unidades de acotado, sistema de proyección, tolerancias y revisiones en el cajetín',
              ['Solo el color del papel', 'Únicamente el número de página', 'Que no tenga cotas'],
              'Revisar cajetín, unidades, escala y notas técnicas evita errores costosos de manufactura.'
            );
          }
        },
        redac: {
          icon: '✍️',
          topics: [
            'Comunicación Humana, Registro Formal y Lenguaje Académico (BRC01)',
            'Acentuación General, Diacrítica y Robúrica',
            'Puntuación: Coma, Punto y Coma, Dos Puntos y Punto',
            'Concordancia Gramatical: Nominal y Verbal',
            'Vicios del Lenguaje: Barbarismo, Solecismo, Redundancia y Ambigüedad',
            'Cohesión Textual: Referentes, Anáfora, Catáfora y Elipsis',
            'Coherencia Global, Progresión Temática y Párrafos',
            'Conectores Lógicos y Marcadores Discursivos',
            'Tipología Textual: Exposición y Argumentación',
            'La Tesis, Argumentos y Contraargumentación',
            'Resumen, Síntesis y Paráfrasis Académica',
            'Citación y Referencias Bibliográficas (Integridad Académica)',
            'El Informe Técnico y Académico de Ingeniería',
            'Estructura IMRyD y Redacción Científica',
            'Cartas, Oficios, Memorandos y Correo Formal Universitario',
            'Actas, Solicitudes y Documentos Administrativos',
            'Claridad, Precisión Léxica y Concisión',
            'Revisión, Edición y Corrección de Estilo',
            'Exposición Oral Académica y Defensa de Ideas',
            'Comunicación Ética y Argumentación Responsable'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Registro Académico] En un informe universitario de ingeniería, el registro lingüístico adecuado es:',
                'Formal, objetivo, preciso y claro',
                ['Coloquial con jerga informal y abreviaturas de chat', 'Excesivamente ambiguo y metafórico', 'Cargado de emoticonos'],
                'La redacción académica prioriza claridad, precisión conceptual y tono objetivo.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Tilde Diacrítica] ¿Cuál es la diferencia gramatical entre «sí» y «si»?',
                '«Sí» (con tilde) es adverbio de afirmación o pronombre; «si» (sin tilde) es conjunción condicional o nota musical',
                ['«Si» siempre lleva tilde y «sí» nunca', 'Significan exactamente lo mismo sin distinción', '«Sí» es un artículo determinado'],
                'La tilde diacrítica distingue palabras de igual forma pero distinta función gramatical.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Puntuación] ¿Qué signo de puntuación suele introducir una enumeración explicativa, una cita textual o una conclusión/consecuencia inmediata?',
                'Los dos puntos (:)',
                ['El signo de interrogación de cierre (?)', 'La diéresis (¨)', 'El guion bajo (_)'],
                'Los dos puntos anuncian o detallan lo que sigue (enumeración, aclaración o cita).'
              );
            }
            if (lvl === 4) {
              return Q(
                '[Concordancia] En «El equipo de analistas y diseñadores ____ los prototipos ayer», la forma verbal concordante es:',
                'presentó / presentaron (ambas aceptadas según sentido colectivo o plural)',
                ['presentaré mañana', 'presentando siempre', 'presenta el año próximo'],
                'Con sujeto compuesto pospuesto o coordinado se atiende a concordancia gramatical y temporal.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Vicios del Lenguaje] Decir «subir para arriba» o «salir afuera» constituye:',
                'Redundancia / pleonasmo vicioso',
                ['Hipérbaton poético', 'Metáfora técnica', 'Sinécdoque'],
                'Subir ya implica movimiento hacia arriba; repetirlo es redundante.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Cohesión] En «Los sensores registraron variaciones térmicas; estas se analizaron luego», la palabra «estas» funciona como:',
                'Anáfora (remite a un elemento mencionado previamente)',
                ['Catáfora', 'Conector adversativo', 'Preposición'],
                '«Estas» retoma «variaciones térmicas» ya introducidas en la oración.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Coherencia y Párrafos] Un párrafo bien construido se caracteriza por:',
                'Desarrollar una idea central (tema/tesis) con oraciones articuladas y sin digresiones incoherentes',
                ['Mezclar temas inconexos en cada oración', 'Carecer de relación lógica entre ideas', 'Ser siempre una sola palabra'],
                'La unidad temática y la progresión de ideas dan coherencia al párrafo.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Conectores Lógicos] ¿Qué conector expresa consecuencia o conclusión lógica?',
                'Por consiguiente (o «en consecuencia»)',
                ['A pesar de ello', 'Por otro lado', 'En primer lugar'],
                '«Por consiguiente» enlaza una premisa o causa con su consecuencia.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Exposición vs Argumentación] Mientras un texto expositivo busca principalmente __________, un texto argumentativo busca __________:',
                'informar y explicar / defender una postura con razones y evidencias',
                ['narrar ficción / rimar versos', 'ocultar datos / insultar', 'enumerar precios / dibujar'],
                'Exponer aclara o informa; argumentar sustenta una tesis frente a posibles objeciones.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Argumentación] Un «contraargumento» en un texto argumentativo es:',
                'Una objeción o postura opuesta a la tesis que se analiza o refuta con razones',
                ['La repetición literal del título', 'La lista de referencias', 'El saludo inicial'],
                'Anticipar y responder contraargumentos fortalece la solidez de la argumentación.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Paráfrasis] Para que una paráfrasis sea válida académicamente, debe:',
                'Reelaborar el contenido con estructura y palabras propias manteniendo fielmente el sentido y citando la fuente',
                ['Cambiar solo dos palabras de la cita original sin citar', 'Inventar datos falsos', 'Omitir al autor original'],
                'Parafrasear no es plagiar ni distorsionar; exige comprensión fiel y atribución de fuente.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[Integridad Académica] Incluir ideas, gráficos o textos ajenos sin dar el crédito correspondiente constituye:',
                'Plagio',
                ['Síntesis original', 'Revisión de pares', 'Validación empírica'],
                'Presentar trabajo ajeno como propio vulnera la integridad académica y los derechos de autor.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Informe Técnico] Un informe técnico dirigido a toma de decisiones suele incluir:',
                'Resumen ejecutivo, objetivo/alcance, metodología o análisis, resultados/hallazgos, conclusiones y recomendaciones',
                ['Solo chistes y anécdotas personales', 'Únicamente una lista de comandos sin contexto', 'Ausencia de conclusiones'],
                'Organiza la información para que el lector comprenda el problema, el análisis y las acciones recomendadas.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Estructura IMRyD] En IMRyD, las siglas corresponden a:',
                'Introducción, Métodos, Resultados y Discusión',
                ['Índice, Mapas, Resumen y Datos', 'Idea, Modelo, Regla y Diseño', 'Inicio, Marco, Referencia y Documento'],
                'Es la estructura estándar de artículos científicos y reportes experimentales.'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Correo y Comunicación Formal] En un correo formal a un docente o autoridad universitaria, es recomendable:',
                'Usar un asunto claro y específico, saludo cordial, mensaje conciso y despedida respetuosa',
                ['Dejar el asunto en blanco y escribir todo en mayúsculas sostenidas', 'Usar tono agresivo o exigente', 'No identificarse al final'],
                'Un asunto claro y un tono respetuoso facilitan una respuesta oportuna y profesional.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Documentos Administrativos] Un «acta» tiene como función principal:',
                'Dejar constancia formal de los acuerdos, decisiones y participantes de una reunión o sesión',
                ['Solicitar un permiso personal por única vez', 'Publicar un artículo científico', 'Reemplazar el sílabo'],
                'El acta registra de forma ordenada lo tratado y acordado en una reunión.'
              );
            }
            if (lvl === 17) {
              return Q(
                '[Precisión Léxica] En redacción técnica, preferir términos precisos en lugar de «cosa» o «algo» mejora:',
                'La exactitud conceptual y claridad del texto',
                ['La ambigüedad del enunciado', 'La extensión innecesaria', 'El tono coloquial'],
                'Nombrar con exactitud el fenómeno, variable o componente evita interpretaciones erróneas.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Corrección de Estilo] Leer un borrador en voz alta tras reposarlo ayuda especialmente a detectar:',
                'Oraciones demasiado largas, repeticiones, falta de puntuación o cacofonías',
                ['Errores de sintaxis en un compilador de C++', 'Fallas físicas del teclado', 'La temperatura del aula'],
                'Escuchar el texto evidencia dónde falta aire sintáctico, ritmo o claridad.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Exposición Oral] En una presentación académica oral, las diapositivas deben:',
                'Servir de apoyo visual claro y sintético (ideas clave, gráficos, esquemas), no como muro de texto leído',
                ['Contener párrafos enteros de 200 palabras por lámina', 'Tener fuentes ilegibles de 6 pt', 'Reemplazar la explicación del expositor'],
                'El expositor comunica el argumento y las láminas apoyan visualmente los puntos centrales.'
              );
            }
            // Nivel 20: Comunicación Ética
            return Q(
              '[Comunicación Responsable] Comunicar datos o resultados de ingeniería con honestidad implica:',
              'Presentar limitaciones, márgenes de error y condiciones de validez sin manipular gráficos ni omitir supuestos',
              ['Truncar ejes o alterar datos para aparentar un resultado favorable', 'Exagerar alcances no demostrados', 'Ocultar metodologías defectuosas'],
              'La credibilidad técnica depende de reportar resultados y limitaciones con veracidad.'
            );
          }
        },
        etica: {
          icon: '⚖️',
          topics: [
            '¿Qué es la Ética y en qué se Distingue de la Moral y el Derecho? (BEF01)',
            'Libertad, Responsabilidad Moral y Autonomía',
            'Ética de las Virtudes: Sócrates, Platón y Aristóteles',
            'El Término Medio, la Prudencia (Phrónesis) y la Felicidad (Eudaimonía)',
            'Hedonismo, Epicureísmo y Estoicismo',
            'Ética Deontológica de Immanuel Kant y el Imperativo Categórico',
            'Utilitarismo: Jeremy Bentham y John Stuart Mill',
            'Ética del Cuidado, Justicia y Reconocimiento',
            'Filosofía Política: El Estado, la Legitimidad y el Poder',
            'Contractualismo: Hobbes, Locke y Rousseau',
            'Liberalismo, Republicanismo y Democracia Deliberativa',
            'Justicia Distributiva y John Rawls (Velo de la Ignorancia)',
            'Derechos Humanos, Dignidad y Bien Común',
            'Ética Aplicada y Ética de la Ingeniería',
            'Seguridad Pública, Medio Ambiente y Responsabilidad Social',
            'Conflictos de Interés, Soborno y Corrupción',
            'Ética en la Tecnología, Datos y Automatización',
            'El Ingeniero como Ciudadano y Agente de Cambio Social',
            'Dilemas Éticos: Análisis y Toma de Decisiones',
            'Código de Ética Profesional y Compromiso Público'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Ética, Moral y Derecho] Una acción puede ser legal (no infringir una norma jurídica vigente) y aun así ser cuestionada éticamente cuando:',
                'Vulnera principios morales o daña la dignidad o bienestar de otros pese a un vacío o permisividad legal',
                ['Cumple la ley y además respeta principios morales', 'No tiene ninguna consecuencia', 'Es obligatoria por decreto'],
                'El derecho regula normas coercitivas de convivencia; la ética reflexiona sobre el bien, la justicia y la responsabilidad moral.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Libertad y Responsabilidad] La responsabilidad moral presupone habitualmente:',
                'Capacidad de discernimiento (conocimiento) y margen de decisión libre (voluntariedad)',
                ['Ausencia total de conciencia', 'Coacción absoluta sin alternativa', 'Azar puro sin agente'],
                'Respondemos moralmente por actos que comprendemos y elegimos con cierto grado de libertad.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Ética de las Virtudes] En la filosofía socrática-platónica, el conocimiento del bien se vincula estrechamente con:',
                'La formación del carácter y la búsqueda de una vida justa y virtuosa',
                ['La indiferencia ante la justicia', 'El relativismo sin reflexión', 'La acumulación de riqueza sin límite'],
                'Sócrates y Platón relacionan la sabiduría práctica con el obrar recto y la justicia.'
              );
            }
            if (lvl === 4) {
              return Q(
                '[Phrónesis y Eudaimonía] En Aristóteles, la «phrónesis» (prudencia) es:',
                'La sabiduría práctica para deliberar y elegir el medio correcto en circunstancias concretas',
                ['El cálculo de probabilidades en dados', 'La obediencia sin pensar', 'Un rasgo físico hereditario'],
                'La prudencia guía la elección de la acción virtuosa en cada situación particular.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Estoicismo] La ética estoica enfatiza:',
                'Vivir en armonía con la naturaleza/razón, cultivar el autocontrol y distinguir lo que depende de nosotros de lo que no',
                ['Dejarse arrastrar por toda pasión sin freno', 'Buscar el placer inmediato a cualquier costo', 'Rechazar toda virtud'],
                'El estoicismo propone serenidad (ataraxia/fortaleza) mediante la virtud y la aceptación lúcida.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Kant] Según la formulación de humanidad del imperativo categórico de Kant, debemos tratar a las personas:',
                'Siempre al mismo tiempo como un fin en sí mismas y nunca simplemente como un medio',
                ['Como instrumentos útiles si el fin es importante', 'Según convenga a nuestro ánimo', 'Solo si pertenecen a nuestro grupo'],
                'La dignidad humana impide reducir a las personas a meros medios.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Utilitarismo] El principio de utilidad de Bentham y Mill propone juzgar las acciones según:',
                'Su tendencia a promover la mayor felicidad/bienestar para el mayor número de personas afectadas',
                ['El origen noble del autor', 'La tradición antigua sin evaluar efectos', 'El beneficio de un solo individuo'],
                'El utilitarismo clásico evalúa la corrección moral por las consecuencias en el bienestar colectivo.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Justicia y Reconocimiento] Una concepción amplia de justicia considera no solo la distribución de recursos, sino también:',
                'El reconocimiento igualitario, la participación y la no dominación/exclusión',
                ['La desigualdad arbitraria permanente', 'El silencio de los grupos vulnerables', 'La impunidad'],
                'La justicia abarca distribución equitativa, oportunidades y reconocimiento de la dignidad.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Filosofía Política] La «legitimidad» política se refiere a:',
                'El reconocimiento y justificación de la autoridad y el ejercicio del poder conforme a principios o consentimiento',
                ['El uso de la fuerza física sin regla', 'La duración de un mandato', 'El tamaño del territorio'],
                'Un poder legítimo cuenta con justificación normativa y aceptación más allá de la mera coerción.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Contractualismo] En la tradición contractualista (Hobbes, Locke, Rousseau), el Estado y las leyes surgen de:',
                'Un pacto o acuerdo (real o hipotético) para organizar la convivencia y proteger derechos/seguridad',
                ['Una ley biológica espontánea sin voluntad humana', 'Un mandato divino incuestionable', 'El azar'],
                'El contractualismo explica la sociedad política a partir del consentimiento y el pacto.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Democracia] Una democracia deliberativa valora especialmente:',
                'El debate público informado, el intercambio de razones entre ciudadanos y la igualdad política',
                ['La censura de opiniones disidentes', 'La decisión secreta sin justificación', 'La exclusión del voto'],
                'Las decisiones colectivas ganan legitimidad cuando se justifican públicamente ante iguales.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[John Rawls] En «Teoría de la Justicia», el «velo de la ignorancia» busca que quienes eligen principios de justicia:',
                'No conozcan sus propios talentos, fortuna, clase social ni posición futura en la sociedad',
                ['Conozcan exactamente cuánto dinero tendrán', 'Elijan solo para beneficiar a su familia', 'Ignoren las consecuencias de toda regla'],
                'Al desconocer su posición particular, eligen principios imparciales y equitativos.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Derechos Humanos y Bien Común] Los derechos humanos se fundamentan en:',
                'La dignidad inherente a toda persona, exigiendo respeto y garantía universal',
                ['Privilegios otorgados revocablemente por un cargo', 'Méritos económicos únicamente', 'La nacionalidad de un solo país'],
                'Son derechos inherentes a la condición humana, universales, indivisibles e interdependientes.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Ética de la Ingeniería] En la ética profesional de la ingeniería, el deber fundamental hacia el público exige:',
                'Salvaguardar la vida, salud, seguridad y bienestar de las personas y el entorno',
                ['Priorizar el secreto comercial aun ante un riesgo grave de seguridad', 'Firmar planos sin revisar', 'Ignorar normas técnicas'],
                'La seguridad y el bienestar público ocupan el primer lugar en la deontología de la ingeniería.'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Responsabilidad Social] La responsabilidad social del ingeniero frente al medio ambiente implica:',
                'Evaluar impactos ecológicos, prevenir contaminación y promover uso sostenible de recursos',
                ['Considerar el ambiente como un vertedero gratuito', 'Postergar estudios ambientales sin justificación', 'Desentenderse de residuos'],
                'El diseño y gestión responsables consideran el impacto ambiental a corto y largo plazo.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Integridad y Corrupción] Existe un «conflicto de interés» cuando:',
                'Un interés personal, financiero o familiar podría comprometer la objetividad o imparcialidad de una decisión profesional',
                ['Dos colegas discuten sobre un algoritmo', 'Un estudiante aprueba un examen', 'Se publica un artículo científico'],
                'Identificar, declarar y gestionar conflictos de interés protege la integridad de la decisión.'
              );
            }
            if (lvl === 17) {
              return Q(
                '[Ética Tecnológica] Al desarrollar o desplegar sistemas automatizados o de datos, es clave evaluar:',
                'Privacidad, sesgos, impacto laboral/social, transparencia y rendición de cuentas',
                ['Solo la velocidad de cómputo sin considerar daños a terceros', 'Cómo evadir auditorías', 'Cómo ocultar errores'],
                'La tecnología no es neutral en sus efectos sociales; requiere diseño ético y supervisión.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Ciudadanía] El ejercicio ético de la ciudadanía en una sociedad plural implica:',
                'Respeto mutuo, tolerancia razonable, participación cívica y disposición al diálogo',
                ['Imponer ideas por la fuerza', 'Despreciar la ley y el bien común', 'Desentenderse de los asuntos públicos'],
                'La convivencia democrática se sostiene en prácticas cívicas responsables.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Análisis de Dilemas] Un «dilema ético» se presenta típicamente cuando:',
                'Existen dos o más cursos de acción con razones o valores relevantes en tensión, sin una salida trivial',
                ['Solo existe una opción evidentemente buena y otra malvada', 'No hay valores involucrados', 'La decisión ya está tomada por azar'],
                'Analizar dilemas exige identificar valores en conflicto, partes afectadas, consecuencias y deberes.'
              );
            }
            // Nivel 20: Compromiso Profesional
            return Q(
              '[Compromiso Ético] La ética profesional no se reduce a cumplir un código escrito, sino que exige:',
              'Juicio moral autónomo, honestidad intelectual, coherencia entre principios y actos, y servicio al bien común',
              ['Actuar éticamente solo cuando alguien observa', 'Buscar pretextos para eludir responsabilidades', 'Confundir astucia con rectitud'],
              'La integridad profesional se demuestra en las decisiones cotidianas, especialmente bajo presión.'
            );
          }
        },
        despers: {
          icon: '🌱',
          topics: [
            'Sentido del Desarrollo Personal en la Vida Universitaria (HU102)',
            'Autoconocimiento: Fortalezas, Valores, Emociones y Propósito',
            'Autoestima, Autoconfianza y Autoeficacia',
            'Creencias Limitantes y Mentalidad de Crecimiento (Growth Mindset)',
            'Gestión Emocional y Regulación del Estrés Académico',
            'Empatía, Perspectiva del Otro y Convivencia',
            'Asertividad y Comunicación Interpersonal Efectiva',
            'Escucha Activa y Resolución Constructiva de Conflictos',
            'Trabajo en Equipo, Roles y Liderazgo Colaborativo',
            'Toma de Decisiones Responsable y Pensamiento Crítico',
            'Gestión del Tiempo y Priorización (Matriz de Eisenhower)',
            'Planificación Académica y Prevención de la Procrastinación',
            'Hábitos, Disciplina y Constancia en el Estudio',
            'Estrategias de Aprendizaje Universitario y Metacognición',
            'Bienestar Integral: Sueño, Descanso, Salud y Equilibrio',
            'Resiliencia y Afrontamiento de la Frustración o el Fracaso',
            'Proyecto de Vida y Metas SMART',
            'Adaptabilidad al Cambio y Aprendizaje Continuo',
            'Relaciones Saludables, Redes de Apoyo y Ética Personal',
            'Síntesis del Proyecto de Desarrollo Personal FIIS-UNI'
          ],
          gen: function (lvl, qIdx) {
            if (lvl === 1) {
              return Q(
                '[Vida Universitaria] El paso a la universidad supone:',
                'Mayor autonomía, autorregulación y responsabilidad personal en el aprendizaje y la organización',
                ['Que todo el horario y las tareas sean controlados como en primaria', 'Que ya no exista necesidad de planificar', 'Aislarse de compañeros y docentes'],
                'La vida universitaria exige gestionar el propio tiempo, metas y hábitos de estudio.'
              );
            }
            if (lvl === 2) {
              return Q(
                '[Autoconocimiento] Identificar los propios «valores personales» ayuda principalmente a:',
                'Tomar decisiones coherentes con lo que consideras importante y dar dirección a tus metas',
                ['Imponer tus gustos a todos los demás', 'Evitar fijar cualquier objetivo', 'Cambiar de opinión cada hora'],
                'Los valores actúan como brújula para priorizar y decidir con coherencia.'
              );
            }
            if (lvl === 3) {
              return Q(
                '[Autoeficacia] En psicología (Bandura), la «autoeficacia» se refiere a:',
                'La creencia en la propia capacidad para organizar y ejecutar las acciones necesarias para lograr una meta',
                ['La arrogancia de creerse superior a todos', 'La suerte en un sorteo', 'La memorización mecánica'],
                'La autoeficacia influye en el esfuerzo invertido, la persistencia ante dificultades y la elección de metas.'
              );
            }
            if (lvl === 4) {
              return Q(
                '[Mentalidad de Crecimiento] Una persona con mentalidad de crecimiento (Carol Dweck) ante un error o nota baja tiende a:',
                'Verlo como información para ajustar estrategias, aprender y mejorar con esfuerzo',
                ['Considerarlo prueba de incapacidad fija e inmutable', 'Rendirse de inmediato', 'Culpar a todo sin revisar su método'],
                'Las habilidades se desarrollan mediante práctica deliberada, retroalimentación y estrategias efectivas.'
              );
            }
            if (lvl === 5) {
              return Q(
                '[Regulación Emocional] Ante el estrés previo a una evaluación, una estrategia de regulación emocional saludable es:',
                'Identificar la emoción, respirar/pausar, reevaluar pensamientos catastróficos y actuar según un plan concreto',
                ['Reprimir todo sin reconocerlo o caer en pánico paralizante', 'Desquitarse con compañeros', 'Ignorar por completo el descanso'],
                'La reevaluación cognitiva y el plan de acción ayudan a manejar la ansiedad de forma adaptativa.'
              );
            }
            if (lvl === 6) {
              return Q(
                '[Empatía] Practicar la empatía en un equipo universitario implica:',
                'Intentar comprender la perspectiva y sentimientos del otro sin descalificar ni asumir intenciones negativas de entrada',
                ['Estar de acuerdo en todo incluso cuando algo está mal', 'Hacer el trabajo de todos sin hablar', 'Ignorar lo que sienten los demás'],
                'Comprender al otro no exige ceder en criterios técnicos, pero mejora la colaboración y el clima.'
              );
            }
            if (lvl === 7) {
              return Q(
                '[Asertividad] Una respuesta asertiva frente a un compañero que no cumple a tiempo un avance grupal es:',
                'Expresar con claridad el impacto en el avance y acordar plazos y responsabilidades concretas con respeto',
                ['Callar acumulado resentimiento hasta explotar al final', 'Insultar o humillar en el grupo', 'Abandonar el equipo sin avisar'],
                'La asertividad combina claridad, firmeza en los acuerdos y respeto interpersonal.'
              );
            }
            if (lvl === 8) {
              return Q(
                '[Resolución de Conflictos] Para resolver constructivamente un desacuerdo en equipo conviene:',
                'Centrarse en los hechos, intereses y criterios objetivos del problema antes que en ataques personales',
                ['Buscar un culpable a toda costa', 'Evitar hablar del tema hasta el día de entrega', 'Imponer por volumen de voz'],
                'Separar personas del problema facilita acuerdos sostenibles.'
              );
            }
            if (lvl === 9) {
              return Q(
                '[Trabajo en Equipo] Un equipo de alto desempeño se apoya en:',
                'Objetivos compartidos, confianza, roles claros, comunicación abierta y corresponsabilidad',
                ['Que una sola persona haga todo y los demás desconozcan el proyecto', 'Competencia destructiva interna', 'Falta de seguimiento'],
                'La corresponsabilidad y la comunicación clara previenen vacíos y duplicidades.'
              );
            }
            if (lvl === 10) {
              return Q(
                '[Toma de Decisiones] Tomar decisiones responsables requiere:',
                'Definir el problema, considerar alternativas, evaluar consecuencias y asumir la responsabilidad de lo elegido',
                ['Decidir siempre por impulso sin mirar consecuencias', 'Postergar indefinidamente por miedo', 'Ignorar información relevante'],
                'Un proceso deliberado reduce errores evitables y fortalece la autonomía.'
              );
            }
            if (lvl === 11) {
              return Q(
                '[Matriz de Eisenhower] Una actividad «Importante pero No Urgente» (Cuadrante II) requiere:',
                'Agendarla y dedicarle tiempo protegido antes de que se vuelva una crisis urgente',
                ['Hacerla antes que un incendio urgente de hoy', 'Eliminarla por no ser urgente', 'Delegarla sin seguimiento'],
                'Estudiar con anticipación o planificar el ciclo evita urgencias evitables.'
              );
            }
            if (lvl === 12) {
              return Q(
                '[Procrastinación] Una táctica práctica para vencer la procrastinación en tareas grandes es:',
                'Dividir la tarea en un primer paso pequeño, concreto y de baja fricción, con un bloque de tiempo definido',
                ['Esperar a tener "ganas mágicas" o inspiración perfecta', 'Dejar todo para la víspera', 'Abrir decenas de distracciones'],
                'Iniciar con un micro-paso reduce la resistencia inicial para arrancar.'
              );
            }
            if (lvl === 13) {
              return Q(
                '[Hábitos] Para instalar un hábito de estudio diario, resulta clave:',
                'Asociarlo a una señal/horario estable, hacerlo accesible y mantener constancia gradual',
                ['Depender solo de la motivación momentánea', 'Exigirse 8 horas seguidas el primer día', 'Cambiar de horario cada día sin criterio'],
                'La regularidad en un contexto estable facilita que la conducta se automatice.'
              );
            }
            if (lvl === 14) {
              return Q(
                '[Metacognición] La metacognición en el estudio consiste en:',
                'Monitorear y regular cómo comprendes, planificas y evalúas tu propio aprendizaje',
                ['Leer de corrido sin comprobar si entiendes', 'Copiar ejercicios resueltos sin intentar resolverlos', 'Estudiar sin objetivos'],
                'Comprobar qué sabes y qué aún no dominas permite enfocar el esfuerzo donde más rinde.'
              );
            }
            if (lvl === 15) {
              return Q(
                '[Bienestar Integral] Dormir de manera insuficiente de forma sostenida suele afectar:',
                'La atención, la memoria de trabajo, la consolidación del aprendizaje y la regulación emocional',
                ['Únicamente el color de los ojos', 'Solo la velocidad del procesador de la laptop', 'Nada en el rendimiento cognitivo'],
                'El sueño adecuado es esencial para la atención sostenida y la memoria.'
              );
            }
            if (lvl === 16) {
              return Q(
                '[Resiliencia] La resiliencia frente a una dificultad o frustración académica se fortalece al:',
                'Aceptar la realidad del momento, aprender de la experiencia, pedir apoyo y retomar acciones constructivas',
                ['Negar el problema o castigarse destructivamente', 'Aislarse de toda ayuda', 'Abandonar cualquier meta ante el primer tropiezo'],
                'La resiliencia implica adaptación constructiva y recuperación ante adversidades.'
              );
            }
            if (lvl === 17) {
              return Q(
                '[Metas SMART] ¿Cuál de estos enunciados expresa mejor una meta específica y medible?',
                'Resolver 15 ejercicios propuestos de cálculo cada semana durante el ciclo',
                ['Ser mejor estudiante algún día', 'Saberlo todo', 'Estudiar mucho cuando pueda'],
                'Precisa qué hacer, cuánto hacer y con qué frecuencia.'
              );
            }
            if (lvl === 18) {
              return Q(
                '[Adaptabilidad] La adaptabilidad ante cambios inesperados de planes o entornos requiere:',
                'Flexibilidad cognitiva, apertura a aprender nuevas herramientas y calma para reajustar prioridades',
                ['Rigidez absoluta frente a cualquier imprevisto', 'Rechazar cualquier novedad', 'Entrar en pánico ante un cambio de plan'],
                'Ajustar el plan sin perder el rumbo es clave en entornos cambiantes.'
              );
            }
            if (lvl === 19) {
              return Q(
                '[Relaciones y Límites] Las relaciones interpersonales saludables se sostienen en:',
                'Respeto mutuo, honestidad, confianza y límites claros y saludables',
                ['Dependencia emocional asfixiante o falta de respeto', 'Manipulación constante', 'Ausencia total de honestidad'],
                'Los límites sanos protegen la autonomía y el respeto mutuo.'
              );
            }
            // Nivel 20: Proyecto de Desarrollo Personal
            return Q(
              '[Proyecto de Vida] Un proyecto de desarrollo personal integral articula:',
              'Autoconocimiento, valores, metas académicas/profesionales y hábitos sostenibles en el tiempo',
              ['Una lista de deseos sin conexión con tus acciones diarias', 'Solo metas de corto plazo sin sentido', 'Copiar el proyecto de otra persona'],
              'Conecta quién eres, qué valoras y qué pasos concretos das cada día para crecer.'
            );
          }
        }
      };

      Object.keys(SYLLABUS).forEach(function (key) {
        const entry = SYLLABUS[key];
        COURSES[key].lessons = [];
        for (let i = 1; i <= 20; i++) {
          const topicName = entry.topics[i - 1];
          const qs = [0, 1, 2, 3].map(function (j) {
            const baseQ = entry.gen(i, j);
            if (j === 0) return baseQ;
            // En las preguntas 1, 2 y 3 de cada nivel, generamos variantes reales distintas dentro del mismo tema del sílabo
            if (key === 'caldif' || key === 'geoan' || key === 'quim1' || key === 'fisica1' || key === 'icomp' || key === 'introia' || key === 'introsw' || key === 'introind') {
              const altLvl = ((i + j * 3 - 1) % 20) + 1;
              return entry.gen(altLvl, j);
            }
            // Para cursos conceptuales/humanísticos/dibujo/redacción, construimos preguntas específicas de esa misma unidad/tema
            const variations = [
              Q(
                '[' + topicName + ' — Aplicación] En el contexto de «' + topicName + '» del sílabo FIIS-UNI, ¿qué criterio guía un análisis riguroso?',
                baseQ.answer,
                baseQ.options.filter(function (x) { return x !== baseQ.answer; }),
                baseQ.explanation
              ),
              Q(
                '[' + topicName + ' — Criterio Técnico] Respecto a «' + topicName + '», identifica la afirmación correcta:',
                baseQ.answer,
                baseQ.options.filter(function (x) { return x !== baseQ.answer; }),
                baseQ.explanation
              ),
              Q(
                '[' + topicName + ' — Práctica FIIS] Al aplicar «' + topicName + '» en ingeniería, ¿qué opción es válida?',
                baseQ.answer,
                baseQ.options.filter(function (x) { return x !== baseQ.answer; }),
                baseQ.explanation
              )
            ];
            return variations[j - 1];
          });

          COURSES[key].lessons.push({
            id: key + '-g' + i,
            title: 'Nivel ' + i + ' · ' + topicName,
            icon: entry.icon,
            xp: 25 + i * 2,
            questions: qs
          });
        }
      });
    })();

    const VALID_LESSONS = {};
    Object.keys(COURSES).forEach(function (k) { COURSES[k].lessons.forEach(function (l) { VALID_LESSONS[l.id] = true; }); });

    /* =========================================================================
       5. ESTADO GLOBAL EN MEMORIA (SIN CUENTAS MODELO)
       ========================================================================= */
    const State = {
      dbReady: false,
      accounts: {},
      messages: [],
      currentUserEmail: null,
      authMode: 'login',
      activeTab: 'learn',
      selectedContactEmail: null,
      contactSearch: '',
      showCourseMenu: false,
      modal: null, // 'hearts' | 'reset' | null
      quiz: null
    };

    function getUser() {
      if (!State.currentUserEmail) return null;
      return State.accounts[State.currentUserEmail] || null;
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    /* =========================================================================
       3. LOGO PERMANENTE DE ZEPYTHON (SERPIENTE CON CASCO DE INGENIERO)
       ========================================================================= */
    function getDefaultLogoSvg(uid) {
      const id = uid || 'zpsnake';
      return (
        '<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="ZePython Logo - Serpiente Ingeniera" style="display:block;width:100%;height:100%;">' +
          '<defs>' +
            '<linearGradient id="' + id + 'Bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#14B8A6"/>' +
              '<stop offset="100%" stop-color="#0F766E"/>' +
            '</linearGradient>' +
            '<linearGradient id="' + id + 'Hat" x1="16" y1="8" x2="48" y2="26" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#FEF08A"/>' +
              '<stop offset="45%" stop-color="#FACC15"/>' +
              '<stop offset="100%" stop-color="#F59E0B"/>' +
            '</linearGradient>' +
            '<linearGradient id="' + id + 'Snake" x1="18" y1="24" x2="48" y2="58" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#84CC16"/>' +
              '<stop offset="55%" stop-color="#52C41A"/>' +
              '<stop offset="100%" stop-color="#389E0D"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<!-- Fondo teal estilo app -->' +
          '<rect width="64" height="64" fill="url(#' + id + 'Bg)"/>' +
          '<circle cx="52" cy="12" r="14" fill="#FFFFFF" opacity="0.08"/>' +
          '<circle cx="10" cy="54" r="12" fill="#FFFFFF" opacity="0.07"/>' +
          '<!-- Cuerpo enroscado de la serpiente -->' +
          '<path d="M16 57C16 48 24 45 32 45C40 45 48 48 48 57C48 60 44 62 32 62C20 62 16 60 16 57Z" fill="url(#' + id + 'Snake)" stroke="#236B08" stroke-width="2.4" stroke-linejoin="round"/>' +
          '<path d="M22 57C22 52 26.5 50 32 50C37.5 50 42 52 42 57" stroke="#D9F99D" stroke-width="3.2" stroke-linecap="round"/>' +
          '<!-- Cola asomando al costado -->' +
          '<path d="M47 54C52 53 55 49 54 44" stroke="#52C41A" stroke-width="5" stroke-linecap="round"/>' +
          '<path d="M47 54C52 53 55 49 54 44" stroke="#236B08" stroke-width="2" stroke-linecap="round" opacity="0.35"/>' +
          '<!-- Cabeza de la serpiente -->' +
          '<ellipse cx="32" cy="35" rx="15" ry="12.5" fill="url(#' + id + 'Snake)" stroke="#236B08" stroke-width="2.4"/>' +
          '<!-- Zona clara inferior del rostro -->' +
          '<path d="M21 38C23.5 43.5 27.5 46 32 46C36.5 46 40.5 43.5 43 38C39.5 40.5 36 41.5 32 41.5C28 41.5 24.5 40.5 21 38Z" fill="#D9F99D"/>' +
          '<!-- Ojos expresivos estilo Duolingo -->' +
          '<circle cx="24.5" cy="33.5" r="4.6" fill="#FFFFFF" stroke="#236B08" stroke-width="1.6"/>' +
          '<circle cx="39.5" cy="33.5" r="4.6" fill="#FFFFFF" stroke="#236B08" stroke-width="1.6"/>' +
          '<circle cx="25.5" cy="33.5" r="2.3" fill="#1E293B"/>' +
          '<circle cx="38.5" cy="33.5" r="2.3" fill="#1E293B"/>' +
          '<circle cx="26.3" cy="32.4" r="0.9" fill="#FFFFFF"/>' +
          '<circle cx="39.3" cy="32.4" r="0.9" fill="#FFFFFF"/>' +
          '<!-- Orificios nasales y sonrisa -->' +
          '<circle cx="29.8" cy="37.5" r="0.9" fill="#236B08"/>' +
          '<circle cx="34.2" cy="37.5" r="0.9" fill="#236B08"/>' +
          '<path d="M26.5 40.5C28.5 42.8 35.5 42.8 37.5 40.5" stroke="#236B08" stroke-width="2" stroke-linecap="round"/>' +
          '<!-- Lengüita bífida -->' +
          '<path d="M32 42.3V47.5M32 47.5L29.6 50M32 47.5L34.4 50" stroke="#EF4444" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<!-- Casco de ingeniero (cúpula) -->' +
          '<path d="M15 24.5C15 13 21.8 9 32 9C42.2 9 49 13 49 24.5H15Z" fill="url(#' + id + 'Hat)" stroke="#B45309" stroke-width="2.2" stroke-linejoin="round"/>' +
          '<!-- Cresta central protectora del casco -->' +
          '<path d="M28 9.2C28 6.8 36 6.8 36 9.2L37.2 23H26.8L28 9.2Z" fill="#FDE047" stroke="#B45309" stroke-width="1.8" stroke-linejoin="round"/>' +
          '<!-- Brillo sobre el casco -->' +
          '<path d="M20.5 18.5C21.5 14.5 23.8 12.5 26 11.8" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" opacity="0.8"/>' +
          '<!-- Visera del casco de ingeniero -->' +
          '<path d="M11.5 24.2C11.5 22 52.5 22 52.5 24.2C52.5 27.2 43 28.4 32 28.4C21 28.4 11.5 27.2 11.5 24.2Z" fill="#F59E0B" stroke="#B45309" stroke-width="2.2"/>' +
        '</svg>'
      );
    }

    function renderLogo(size) {
      const s = size || 40;
      const uid = 'zp' + s + '_' + Math.floor(Math.random() * 10000);
      return (
        '<div class="zp-logo-badge" aria-label="Logo de ZePython" ' +
        'style="width:' + s + 'px;height:' + s + 'px;">' +
          getDefaultLogoSvg(uid) +
        '</div>'
      );
    }

    function updateFavicon() {
      try {
        let link = document.getElementById('dynamic-favicon');
        if (!link) {
          link = document.createElement('link');
          link.id = 'dynamic-favicon';
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.type = 'image/svg+xml';
        link.href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(getDefaultLogoSvg('fav'));
      } catch (e) {
        // Ignorar si el entorno restringe favicon
      }
    }

    /* =========================================================================
       6. NOTIFICACIONES TOAST Y ANIMACIÓN DE CONFETI
       ========================================================================= */
    function showToast(message, type) {
      const container = document.getElementById('toast-container');
      if (!container) return;
      const toast = document.createElement('div');
      toast.className = 'toast ' + (type || 'info');
      toast.textContent = message;
      container.appendChild(toast);
      setTimeout(function () {
        toast.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(18px)';
        setTimeout(function () {
          if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 260);
      }, 2800);
    }

    function launchConfetti() {
      const canvas = document.getElementById('confetti-canvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.style.display = 'block';
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;

      const colors = ['#52C41A', '#0D9488', '#F97316', '#F59E0B', '#A3E635', '#EF4444'];
      const pieces = [];
      for (let i = 0; i < 90; i++) {
        pieces.push({
          x: Math.random() * canvas.width,
          y: Math.random() * -canvas.height * 0.5,
          w: 6 + Math.random() * 6,
          h: 8 + Math.random() * 8,
          color: colors[Math.floor(Math.random() * colors.length)],
          vx: (Math.random() - 0.5) * 4,
          vy: 3 + Math.random() * 4,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.2
        });
      }

      let frames = 0;
      function draw() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < pieces.length; i++) {
          const p = pieces[i];
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vrot;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
        frames++;
        if (frames < 110) {
          requestAnimationFrame(draw);
        } else {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.style.display = 'none';
        }
      }
      requestAnimationFrame(draw);
    }

    /* =========================================================================
       7. RENDERIZADO DE VISTAS
       ========================================================================= */
    function render() {
      const app = document.getElementById('app');
      if (!app) return;

      if (!State.dbReady) {
        app.innerHTML =
          '<div class="auth-wrapper" style="justify-content:center;align-items:center;padding:24px;">' +
            '<div class="card" style="text-align:center;max-width:340px;width:100%;padding:32px 24px;">' +
              '<div style="display:flex;justify-content:center;margin-bottom:14px;">' + renderLogo(56) + '</div>' +
              '<h2 style="color:var(--teal-dark);margin-bottom:6px;">Conectando con ZePython...</h2>' +
              '<p style="font-size:0.88rem;color:var(--text-muted);font-weight:700;">Sincronizando cuentas y progreso universitario.</p>' +
            '</div>' +
          '</div>';
        return;
      }

      const user = getUser();

      if (!user) {
        app.innerHTML = renderAuthView();
        return;
      }

      if (State.quiz) {
        app.innerHTML = renderQuizView(user);
        return;
      }

      app.innerHTML = renderDashboardView(user);
    }

    /* --- 7.1 PANTALLA DE LOGIN / REGISTRO --- */
    function renderAuthView() {
      const isLogin = State.authMode === 'login';
      const registeredCount = Object.keys(State.accounts).length;
      const careerOptions = CAREERS.map(function (c) {
        return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>';
      }).join('');

      return (
        '<div class="auth-wrapper">' +
          '<div class="auth-container">' +
            '<div class="auth-hero">' +
              '<div class="brand-pill">' +
                renderLogo(42) +
                '<span class="brand-name">ZePython</span>' +
              '</div>' +
              '<h1>Aprende tu carrera universitaria <span>jugando cada día</span></h1>' +
              '<p>Crea tu cuenta personal para dominar los 13 cursos de la FIIS-UNI siguiendo la secuencia temática de sus sílabos (20 niveles por materia), competir en el ranking y contactar con otros estudiantes.</p>' +
              '<div class="hero-badges">' +
                '<div class="hero-badge"><span class="icon">🔐</span><span>Cuenta propia</span></div>' +
                '<div class="hero-badge"><span class="icon">💬</span><span>Chat entre pares</span></div>' +
                '<div class="hero-badge"><span class="icon">👥</span><span>' + registeredCount + ' registrados</span></div>' +
              '</div>' +
            '</div>' +

            '<div class="auth-card">' +
              '<div class="auth-tabs">' +
                '<button class="auth-tab ' + (isLogin ? 'active' : '') + '" onclick="setAuthMode(\'login\')">Iniciar Sesión</button>' +
                '<button class="auth-tab ' + (!isLogin ? 'active' : '') + '" onclick="setAuthMode(\'register\')">Registrarse</button>' +
              '</div>' +

              '<form onsubmit="handleAuthSubmit(event)">' +
                (!isLogin ? (
                  '<div class="form-group">' +
                    '<label class="form-label" for="auth-name">Tu Nombre Completo</label>' +
                    '<input id="auth-name" class="form-input" type="text" required placeholder="Ej. Sofía Torres" />' +
                  '</div>' +
                  '<div class="form-group">' +
                    '<label class="form-label" for="auth-career">Carrera Universitaria</label>' +
                    '<select id="auth-career" class="form-input">' + careerOptions + '</select>' +
                  '</div>'
                ) : '') +

                '<div class="form-group">' +
                  '<label class="form-label" for="auth-email">Correo Universitario</label>' +
                  '<input id="auth-email" class="form-input" type="email" required placeholder="estudiante@universidad.edu" />' +
                '</div>' +

                '<div class="form-group">' +
                  '<label class="form-label" for="auth-password">Contraseña</label>' +
                  '<input id="auth-password" class="form-input" type="password" required minlength="4" placeholder="Mínimo 4 caracteres" />' +
                '</div>' +

                '<button type="submit" class="btn btn-lime btn-full" style="margin-top:6px;">' +
                  (isLogin ? 'Entrar a mi cuenta' : 'Crear mi Cuenta') +
                '</button>' +
              '</form>' +

              '<p style="margin-top:16px;text-align:center;font-size:0.82rem;color:var(--text-muted);font-weight:700;">' +
                (isLogin
                  ? '¿Aún no tienes cuenta? <button type="button" onclick="setAuthMode(\'register\')" style="color:var(--teal-dark);font-weight:900;text-decoration:underline;">Regístrate aquí</button>'
                  : '¿Ya tienes cuenta? <button type="button" onclick="setAuthMode(\'login\')" style="color:var(--teal-dark);font-weight:900;text-decoration:underline;">Inicia sesión</button>') +
              '</p>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    /* --- 7.2 DASHBOARD PRINCIPAL --- */
    function renderDashboardView(user) {
      const course = COURSES[user.activeCourse] || COURSES.caldif;
      const courseOptions = Object.keys(COURSES).map(function (key) {
        const c = COURSES[key];
        const isAct = c.id === user.activeCourse;
        return (
          '<button class="course-option ' + (isAct ? 'active' : '') + '" onclick="selectCourse(\'' + c.id + '\')">' +
            '<span style="font-size:1.3rem;">' + c.emoji + '</span>' +
            '<span style="flex:1;">' + escapeHtml(c.title) + '</span>' +
            (isAct ? '<span>✓</span>' : '') +
          '</button>'
        );
      }).join('');

      let mainContent = '';
      if (State.activeTab === 'learn') mainContent = renderLearnTab(user, course);
      else if (State.activeTab === 'blitz') mainContent = renderBlitzTab();
      else if (State.activeTab === 'messages') mainContent = renderMessagesTab(user);
      else if (State.activeTab === 'ranking') mainContent = renderRankingTab(user);
      else if (State.activeTab === 'profile') mainContent = renderProfileTab(user);

      return (
        '<div class="app-shell">' +
          /* SIDEBAR ESCRITORIO */
          '<aside class="sidebar">' +
            '<div class="sidebar-brand">' +
              renderLogo(40) +
              '<span class="brand-name">ZePython</span>' +
            '</div>' +
            '<nav class="nav-list">' +
              renderNavBtn('learn', 'Aprender', '🏠') +
              renderNavBtn('blitz', 'Relámpago', '⚡') +
              renderNavBtn('messages', 'Mensajes', '💬') +
              renderNavBtn('ranking', 'Ranking', '🏆') +
              renderNavBtn('profile', 'Mi Perfil', '🎓') +
            '</nav>' +
            '<div class="sidebar-footer">' +
              '<button class="nav-item" onclick="toggleMute()">' +
                '<span class="nav-icon">' + (SoundFX.muted ? '🔇' : '🔊') + '</span>' +
                '<span>' + (SoundFX.muted ? 'Sonido Off' : 'Sonido On') + '</span>' +
              '</button>' +
              '<button class="nav-item" style="color:var(--red-dark);" onclick="logout()">' +
                '<span class="nav-icon">🚪</span>' +
                '<span>Salir</span>' +
              '</button>' +
            '</div>' +
          '</aside>' +

          /* ÁREA PRINCIPAL */
          '<div class="main-area">' +
            '<header class="topbar">' +
              '<div class="topbar-inner">' +
                '<div style="display:flex;align-items:center;gap:10px;">' +
                  '<div class="mobile-brand-badge">' +
                    renderLogo(34) +
                  '</div>' +
                  '<div class="course-picker-wrap">' +
                    '<button class="course-picker-btn" onclick="toggleCourseMenu()">' +
                      '<span style="font-size:1.2rem;">' + course.emoji + '</span>' +
                      '<span>' + escapeHtml(course.shortTitle) + '</span>' +
                      '<span style="font-size:0.75rem;color:var(--text-muted);">▼</span>' +
                    '</button>' +
                    (State.showCourseMenu ? '<div class="course-dropdown">' + courseOptions + '</div>' : '') +
                  '</div>' +
                '</div>' +

                '<div class="stats-bar">' +
                  '<div class="stat-pill stat-streak" title="Racha diaria">🔥 ' + user.streak + '</div>' +
                  '<div class="stat-pill stat-xp" title="Puntos XP">⚡ ' + user.xp + '</div>' +
                  '<button class="stat-pill stat-hearts" onclick="openModal(\'hearts\')" title="Vidas disponibles">❤️ ' + user.hearts + '</button>' +
                  '<button class="stat-pill stat-sound" onclick="toggleMute()" title="Activar o silenciar sonido">' + (SoundFX.muted ? '🔇' : '🔊') + '</button>' +
                '</div>' +
              '</div>' +
            '</header>' +

            '<main class="content-grid">' +
              '<div>' + mainContent + '</div>' +
              '<aside class="right-panel">' + renderRightPanel(user) + '</aside>' +
            '</main>' +
          '</div>' +

          /* BARRA INFERIOR MÓVIL */
          '<nav class="mobile-nav">' +
            renderMobileBtn('learn', 'Aprender', '🏠') +
            renderMobileBtn('blitz', 'Reto', '⚡') +
            renderMobileBtn('messages', 'Mensajes', '💬') +
            renderMobileBtn('ranking', 'Ranking', '🏆') +
            renderMobileBtn('profile', 'Perfil', '🎓') +
          '</nav>' +

          renderActiveModal(user) +
        '</div>'
      );
    }

    function renderNavBtn(id, label, icon) {
      const active = State.activeTab === id ? ' active' : '';
      return '<button class="nav-item' + active + '" onclick="setTab(\'' + id + '\')"><span class="nav-icon">' + icon + '</span><span>' + label + '</span></button>';
    }

    function renderMobileBtn(id, label, icon) {
      const active = State.activeTab === id ? ' active' : '';
      return '<button class="mobile-nav-btn' + active + '" onclick="setTab(\'' + id + '\')"><span style="font-size:1.25rem;">' + icon + '</span><span>' + label + '</span></button>';
    }

    /* --- 7.3 PESTAÑA APRENDER (CAMINO EN ZIGZAG) --- */
    function renderLearnTab(user, course) {
      const lessons = course.lessons;
      let firstPending = -1;
      for (let i = 0; i < lessons.length; i++) {
        if (user.completedLessons.indexOf(lessons[i].id) === -1) {
          firstPending = i;
          break;
        }
      }
      if (firstPending === -1) firstPending = lessons.length;

      const offsets = ['', 'offset-right', 'offset-left'];
      const doneN = lessons.filter(function (l) { return user.completedLessons.indexOf(l.id) !== -1; }).length;
      const progressHtml = '<div class="course-progress"><div style="width:' + Math.round(doneN * 100 / lessons.length) + '%"></div></div><div class="course-progress-label">' + doneN + ' de ' + lessons.length + ' niveles completados</div>';
      const nodesHtml = lessons.map(function (lesson, idx) {
        const isCompleted = user.completedLessons.indexOf(lesson.id) !== -1;
        const isActive = idx === firstPending;
        const isLocked = idx > firstPending;
        const stateClass = isCompleted ? 'completed' : (isActive ? 'active' : 'locked');
        const offsetClass = offsets[idx % offsets.length];
        const iconText = isCompleted ? '✓' : (isLocked ? '🔒' : lesson.icon);

        return (
          '<div class="path-step ' + offsetClass + '">' +
            (isActive ? '<div class="start-bubble">¡Empieza aquí!</div>' : '') +
            '<button class="node-btn ' + stateClass + '" ' + (isLocked ? 'disabled' : 'onclick="startLesson(\'' + course.id + '\',\'' + lesson.id + '\')"') + '>' +
              iconText +
            '</button>' +
            '<div class="node-label">' +
              '<div class="node-title">' + escapeHtml(lesson.title) + '</div>' +
              '<div class="node-meta">' + (isCompleted ? '⭐ Completada' : (isLocked ? 'Bloqueada' : '+' + lesson.xp + ' XP')) + '</div>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      return (
        '<div class="course-banner" style="background:' + course.bg + ';">' +
          '<div>' +
            '<div style="font-size:0.75rem;font-weight:900;text-transform:uppercase;letter-spacing:0.06em;opacity:0.9;">Curso Activo</div>' +
            '<h2>' + course.emoji + ' ' + escapeHtml(course.title) + '</h2>' +
            '<p>' + escapeHtml(course.description) + '</p>' + progressHtml +
          '</div>' +
        '</div>' +
        '<div class="path-container">' + nodesHtml + '</div>'
      );
    }

    /* --- 7.4 PESTAÑA PRÁCTICA RELÁMPAGO --- */
    function renderBlitzTab() {
      const courseCards = Object.keys(COURSES).map(function (key) {
        const c = COURSES[key];
        return (
          '<div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">' +
            '<div>' +
              '<div style="font-size:1.8rem;margin-bottom:6px;">' + c.emoji + '</div>' +
              '<h4 style="font-size:1.05rem;margin-bottom:4px;">' + escapeHtml(c.title) + '</h4>' +
              '<p style="font-size:0.84rem;color:var(--text-muted);font-weight:700;">' + escapeHtml(c.description) + '</p>' +
            '</div>' +
            '<button class="btn btn-teal btn-full" onclick="startBlitz(\'' + c.id + '\')">Practicar 60s</button>' +
          '</div>'
        );
      }).join('');

      return (
        '<div class="course-banner" style="background:linear-gradient(135deg,#F97316,#C2410C);flex-direction:column;align-items:flex-start;">' +
          '<div>' +
            '<div style="font-size:0.78rem;font-weight:900;text-transform:uppercase;letter-spacing:0.06em;opacity:0.92;">Modo Desafío • 60 Segundos</div>' +
            '<h2>⚡ Práctica Relámpago</h2>' +
            '<p>Responde preguntas rápidas mezcladas de todos los cursos universitarios antes de que termine el tiempo y gana XP extra.</p>' +
          '</div>' +
          '<button class="btn btn-outline" style="color:var(--orange-dark);border-color:#FDBA74;" onclick="startBlitz(\'all\')">🚀 Iniciar Reto Global (60s)</button>' +
        '</div>' +
        '<h3 style="margin-top:8px;font-size:1.15rem;">O elige un curso específico</h3>' +
        '<div class="blitz-grid">' + courseCards + '</div>'
      );
    }

    /* --- 7.4B PESTAÑA MENSAJES (CONTACTAR CON OTRAS CUENTAS) --- */
    function renderMessagesTab(user) {
      const others = Object.keys(State.accounts)
        .map(function (k) { return State.accounts[k]; })
        .filter(function (acc) { return acc.email !== user.email; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });

      const query = State.contactSearch.trim().toLowerCase();
      const filtered = others.filter(function (acc) {
        if (!query) return true;
        return (
          acc.name.toLowerCase().indexOf(query) !== -1 ||
          acc.career.toLowerCase().indexOf(query) !== -1 ||
          acc.email.toLowerCase().indexOf(query) !== -1
        );
      });

      const selectedContact = State.selectedContactEmail ? State.accounts[State.selectedContactEmail] : null;

      const contactsHtml = filtered.length === 0
        ? '<div style="text-align:center;padding:24px 10px;color:var(--text-muted);font-size:0.84rem;font-weight:700;">' +
            (others.length === 0
              ? 'Todavía no hay otras cuentas registradas. Cuando se registren otros estudiantes, aparecerán aquí.'
              : 'No se encontraron cuentas con ese criterio.') +
          '</div>'
        : filtered.map(function (acc) {
            const isSel = selectedContact && selectedContact.email === acc.email;
            return (
              '<button class="contact-item ' + (isSel ? 'active' : '') + '" onclick="openChatWith(\'' + escapeHtml(acc.email) + '\')">' +
                '<span style="font-size:1.5rem;flex-shrink:0;">' + acc.avatar + '</span>' +
                '<div style="min-width:0;flex:1;">' +
                  '<div style="font-weight:900;font-size:0.88rem;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(acc.name) + '</div>' +
                  '<div style="font-size:0.74rem;color:var(--text-muted);font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(acc.career) + '</div>' +
                '</div>' +
              '</button>'
            );
          }).join('');

      let chatPanelHtml = '';
      if (!selectedContact) {
        chatPanelHtml =
          '<div class="chat-panel" style="justify-content:center;align-items:center;padding:28px;text-align:center;">' +
            '<div style="font-size:3rem;margin-bottom:10px;">💬</div>' +
            '<h3 style="margin-bottom:6px;">Contacta con otros estudiantes</h3>' +
            '<p style="font-size:0.88rem;color:var(--text-muted);font-weight:700;max-width:300px;">Selecciona una cuenta registrada de la lista para iniciar una conversación directa en tiempo real.</p>' +
          '</div>';
      } else {
        const convo = State.messages.filter(function (m) {
          return (
            (m.fromEmail === user.email && m.toEmail === selectedContact.email) ||
            (m.fromEmail === selectedContact.email && m.toEmail === user.email)
          );
        });

        const msgsHtml = convo.length === 0
          ? '<div style="margin:auto;text-align:center;color:var(--text-muted);font-size:0.86rem;font-weight:700;">Aún no hay mensajes con ' + escapeHtml(selectedContact.name) + '. ¡Envía el primer saludo! 👋</div>'
          : convo.map(function (m) {
              const isMe = m.fromEmail === user.email;
              const d = new Date(m.createdAt || Date.now());
              const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              return (
                '<div class="msg-bubble ' + (isMe ? 'msg-me' : 'msg-them') + '">' +
                  '<div>' + escapeHtml(m.text) + '</div>' +
                  '<span class="msg-time">' + timeStr + '</span>' +
                '</div>'
              );
            }).join('');

        chatPanelHtml =
          '<div class="chat-panel">' +
            '<div class="chat-header">' +
              '<span style="font-size:1.75rem;">' + selectedContact.avatar + '</span>' +
              '<div style="min-width:0;flex:1;">' +
                '<div style="font-weight:900;font-size:0.98rem;">' + escapeHtml(selectedContact.name) + '</div>' +
                '<div style="font-size:0.78rem;color:var(--teal-dark);font-weight:800;">' + escapeHtml(selectedContact.career) + ' • ⚡ ' + selectedContact.xp + ' XP</div>' +
              '</div>' +
            '</div>' +
            '<div class="chat-messages" id="chat-messages-box">' + msgsHtml + '</div>' +
            '<form class="chat-form" onsubmit="handleSendMessage(event)">' +
              '<input id="chat-input" class="form-input" type="text" required autocomplete="off" placeholder="Escribe un mensaje a ' + escapeHtml(selectedContact.name) + '..." />' +
              '<button type="submit" class="btn btn-teal" style="padding:10px 18px;">Enviar</button>' +
            '</form>' +
          '</div>';
      }

      return (
        '<div class="course-banner" style="background:linear-gradient(135deg,#0D9488,#0F766E);">' +
          '<div>' +
            '<div style="font-size:0.75rem;font-weight:900;text-transform:uppercase;opacity:0.9;">Red Universitaria</div>' +
            '<h2>💬 Mensajes y Contactos</h2>' +
            '<p>Comunícate directamente con otras cuentas registradas en ZePython.</p>' +
          '</div>' +
        '</div>' +
        '<div class="chat-layout">' +
          '<div class="contact-list-panel">' +
            '<input id="contact-search-input" class="form-input" style="padding:9px 12px;font-size:0.86rem;" type="text" placeholder="🔍 Buscar estudiante..." value="' + escapeHtml(State.contactSearch) + '" oninput="handleContactSearch(this.value)" />' +
            '<div class="contact-items">' + contactsHtml + '</div>' +
          '</div>' +
          chatPanelHtml +
        '</div>'
      );
    }

    /* --- 7.5 PESTAÑA RANKING (SOLO CUENTAS REALES REGISTRADAS) --- */
    function renderRankingTab(user) {
      const list = Object.keys(State.accounts)
        .map(function (k) {
          const acc = State.accounts[k];
          const isMe = acc.email === user.email;
          return {
            email: acc.email,
            name: isMe ? acc.name + ' (Tú)' : acc.name,
            career: acc.career,
            xp: acc.xp || 0,
            avatar: acc.avatar || '🎓',
            isMe: isMe
          };
        })
        .sort(function (a, b) { return b.xp - a.xp; });

      const rows = list.map(function (p, i) {
        const medal = i === 0 ? '🥇' : (i === 1 ? '🥈' : (i === 2 ? '🥉' : '#' + (i + 1)));
        return (
          '<div class="rank-row ' + (p.isMe ? 'is-me' : '') + '" style="border-bottom:1px solid var(--border);padding:13px 14px;gap:8px;">' +
            '<div class="rank-left" style="flex:1;">' +
              '<span style="width:28px;text-align:center;font-weight:900;">' + medal + '</span>' +
              '<span style="font-size:1.35rem;">' + p.avatar + '</span>' +
              '<div style="min-width:0;">' +
                '<div class="rank-name">' + escapeHtml(p.name) + '</div>' +
                '<div style="font-size:0.76rem;color:var(--text-muted);font-weight:700;">' + escapeHtml(p.career) + '</div>' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:10px;">' +
              '<span style="color:var(--gold-dark);font-weight:900;">' + p.xp + ' XP</span>' +
              (!p.isMe
                ? '<button class="btn btn-outline" style="padding:6px 10px;font-size:0.78rem;box-shadow:none;" onclick="openChatWith(\'' + escapeHtml(p.email) + '\')" title="Enviar mensaje">💬</button>'
                : '') +
            '</div>' +
          '</div>'
        );
      }).join('');

      return (
        '<div class="course-banner" style="background:linear-gradient(135deg,#0D9488,#0F766E);">' +
          '<div>' +
            '<div style="font-size:0.75rem;font-weight:900;text-transform:uppercase;opacity:0.9;">Liga Universitaria Real</div>' +
            '<h2>🏆 Ranking de Facultad</h2>' +
            '<p>Clasificación en vivo con las cuentas registradas en ZePython.</p>' +
          '</div>' +
        '</div>' +
        '<div class="card" style="padding:8px 10px;">' + rows + '</div>'
      );
    }

    /* --- 7.6 PESTAÑA MI PERFIL --- */
    function renderProfileTab(user) {
      const totalLessons = Object.keys(COURSES).reduce(function (sum, k) { return sum + COURSES[k].lessons.length; }, 0);
      const avatarBtns = AVATARS.map(function (av) {
        return '<button type="button" class="avatar-btn ' + (user.avatar === av ? 'selected' : '') + '" onclick="selectAvatar(\'' + av + '\')">' + av + '</button>';
      }).join('');

      const careerOpts = CAREERS.map(function (c) {
        return '<option value="' + escapeHtml(c) + '" ' + (user.career === c ? 'selected' : '') + '>' + escapeHtml(c) + '</option>';
      }).join('');

      return (
        '<div class="card" style="margin-bottom:18px;">' +
          '<div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">' +
            '<div style="width:76px;height:76px;border-radius:20px;background:var(--lime-soft);border:3px solid var(--lime);display:flex;align-items:center;justify-content:center;font-size:2.4rem;">' + user.avatar + '</div>' +
            '<div>' +
              '<h2 style="font-size:1.45rem;">' + escapeHtml(user.name) + '</h2>' +
              '<div style="color:var(--teal-dark);font-weight:800;font-size:0.92rem;">' + escapeHtml(user.career) + '</div>' +
              '<div style="color:var(--text-muted);font-size:0.82rem;font-weight:700;">' + escapeHtml(user.email) + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:18px;">' +
            '<div style="background:var(--orange-soft);padding:12px;border-radius:14px;text-align:center;"><div style="font-weight:900;color:var(--orange-dark);font-size:1.15rem;">🔥 ' + user.streak + '</div><div style="font-size:0.75rem;font-weight:800;color:var(--text-muted);">Racha</div></div>' +
            '<div style="background:var(--gold-soft);padding:12px;border-radius:14px;text-align:center;"><div style="font-weight:900;color:var(--gold-dark);font-size:1.15rem;">⚡ ' + user.xp + '</div><div style="font-size:0.75rem;font-weight:800;color:var(--text-muted);">XP Total</div></div>' +
            '<div style="background:var(--lime-soft);padding:12px;border-radius:14px;text-align:center;"><div style="font-weight:900;color:var(--lime-dark);font-size:1.15rem;">✅ ' + user.completedLessons.filter(function (id) { return VALID_LESSONS[id]; }).length + '/' + totalLessons + '</div><div style="font-size:0.75rem;font-weight:800;color:var(--text-muted);">Lecciones</div></div>' +
          '</div>' +
        '</div>' +

        '<div class="card" style="margin-bottom:18px;">' +
          '<h3 style="margin-bottom:14px;">Editar Perfil</h3>' +
          '<form onsubmit="handleProfileSave(event)">' +
            '<div class="form-group">' +
              '<label class="form-label">Avatar académico</label>' +
              '<div class="avatar-grid">' + avatarBtns + '</div>' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="prof-name">Nombre</label>' +
              '<input id="prof-name" class="form-input" type="text" required value="' + escapeHtml(user.name) + '" />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="prof-career">Carrera Universitaria</label>' +
              '<select id="prof-career" class="form-input">' + careerOpts + '</select>' +
            '</div>' +
            '<button type="submit" class="btn btn-lime">Guardar Cambios</button>' +
          '</form>' +
        '</div>' +

        '<div class="card" style="display:flex;gap:10px;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-outline" onclick="openModal(\'reset\')">🔄 Reiniciar Progreso</button>' +
          '<button type="button" class="btn btn-red" onclick="logout()">🚪 Cerrar Sesión</button>' +
        '</div>'
      );
    }

    /* --- 7.7 PANEL DERECHO --- */
    function renderRightPanel(user) {
      const pct = Math.min(100, Math.round((user.dailyXp / user.dailyGoal) * 100));
      const top3 = Object.keys(State.accounts)
        .map(function (k) {
          const acc = State.accounts[k];
          const isMe = acc.email === user.email;
          return {
            name: isMe ? acc.name + ' (Tú)' : acc.name,
            xp: acc.xp || 0,
            avatar: acc.avatar || '🎓',
            isMe: isMe
          };
        })
        .sort(function (a, b) { return b.xp - a.xp; })
        .slice(0, 3);

      const topRows = top3.map(function (p, i) {
        const m = i === 0 ? '🥇' : (i === 1 ? '🥈' : '🥉');
        return (
          '<div class="rank-row ' + (p.isMe ? 'is-me' : '') + '">' +
            '<div class="rank-left"><span>' + m + '</span><span>' + p.avatar + '</span><span class="rank-name">' + escapeHtml(p.name) + '</span></div>' +
            '<span style="color:var(--gold-dark);font-weight:900;">' + p.xp + '</span>' +
          '</div>'
        );
      }).join('');

      return (
        '<div class="card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
            '<h3 style="font-size:1rem;">Meta Diaria</h3>' +
            '<span style="font-size:0.82rem;font-weight:900;color:var(--orange-dark);">' + user.dailyXp + ' / ' + user.dailyGoal + ' XP</span>' +
          '</div>' +
          '<div class="progress-track" style="margin-bottom:8px;">' +
            '<div class="progress-fill orange" style="width:' + pct + '%;"></div>' +
          '</div>' +
          '<p style="font-size:0.8rem;color:var(--text-muted);font-weight:700;">' +
            (pct >= 100 ? '¡Meta diaria alcanzada! Sigue sumando XP 🎉' : 'Te faltan ' + (user.dailyGoal - user.dailyXp) + ' XP para tu meta de hoy.') +
          '</p>' +
        '</div>' +

        '<div class="card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
            '<h3 style="font-size:1rem;">Top Facultad 🏆</h3>' +
            '<button onclick="setTab(\'ranking\')" style="color:var(--teal);font-weight:800;font-size:0.8rem;">Ver todo</button>' +
          '</div>' +
          topRows +
        '</div>' +

        '<div class="card" style="background:linear-gradient(135deg,#FFF7ED,#FFEDD5);border-color:#FDBA74;">' +
          '<h3 style="font-size:1rem;color:var(--orange-dark);margin-bottom:6px;">⚡ Práctica Relámpago</h3>' +
          '<p style="font-size:0.82rem;color:#9A3412;font-weight:700;margin-bottom:12px;">60 segundos de preguntas universitarias variadas para ganar XP rápido.</p>' +
          '<button class="btn btn-orange btn-full" onclick="startBlitz(\'all\')">Jugar Ahora</button>' +
        '</div>'
      );
    }

    /* --- 7.8 MODALES PERSONALIZADOS (Sin alert/confirm) --- */
    function renderActiveModal(user) {
      if (State.modal === 'hearts') {
        return (
          '<div class="modal-backdrop">' +
            '<div class="modal-box">' +
              '<div style="font-size:3rem;margin-bottom:8px;">❤️</div>' +
              '<h3 style="margin-bottom:8px;">Tienes ' + user.hearts + ' / 5 vidas</h3>' +
              '<p style="font-size:0.88rem;color:var(--text-muted);font-weight:700;margin-bottom:20px;">Pierdes 1 vida al fallar una pregunta en una lección. ¡Puedes recargarlas gratis practicando!</p>' +
              '<div style="display:flex;flex-direction:column;gap:10px;">' +
                (user.hearts < 5 ? '<button class="btn btn-lime btn-full" onclick="refillHearts()">Recargar 5 Vidas Gratis</button>' : '') +
                '<button class="btn btn-outline btn-full" onclick="closeModal()">Cerrar</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }
      if (State.modal === 'reset') {
        return (
          '<div class="modal-backdrop">' +
            '<div class="modal-box">' +
              '<div style="font-size:2.8rem;margin-bottom:8px;">🔄</div>' +
              '<h3 style="margin-bottom:8px;">¿Reiniciar tu progreso?</h3>' +
              '<p style="font-size:0.88rem;color:var(--text-muted);font-weight:700;margin-bottom:20px;">Se restablecerán tu XP, racha y lecciones completadas a cero.</p>' +
              '<div style="display:flex;flex-direction:column;gap:10px;">' +
                '<button class="btn btn-red btn-full" onclick="confirmResetProgress()">Sí, reiniciar todo</button>' +
                '<button class="btn btn-outline btn-full" onclick="closeModal()">Cancelar</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }
      return '';
    }

    /* --- 7.9 PANTALLA DE QUIZ Y PRÁCTICA RELÁMPAGO --- */
    function renderQuizView(user) {
      const qz = State.quiz;

      if (qz.finished) {
        const acc = qz.answeredCount > 0 ? Math.round((qz.correctCount / qz.answeredCount) * 100) : 0;
        return (
          '<div class="quiz-screen" style="justify-content:center;align-items:center;padding:20px;background:var(--bg);">' +
            '<div class="card" style="max-width:440px;width:100%;text-align:center;padding:32px 24px;">' +
              '<div style="font-size:3.6rem;margin-bottom:10px;">' + (qz.failedByHearts ? '💔' : '🎉') + '</div>' +
              '<h2 style="font-size:1.65rem;color:' + (qz.failedByHearts ? 'var(--red-dark)' : 'var(--lime-dark)') + ';margin-bottom:8px;">' +
                (qz.failedByHearts ? '¡Te quedaste sin vidas!' : (qz.isBlitz ? '¡Reto Relámpago Completado!' : '¡Lección Completada!')) +
              '</h2>' +
              '<p style="font-size:0.9rem;color:var(--text-muted);font-weight:700;margin-bottom:22px;">' +
                (qz.failedByHearts ? 'Recarga tus vidas desde la barra superior y vuelve a intentarlo.' : 'Gran trabajo en ZePython. Tus puntos XP y progreso han sido guardados.') +
              '</p>' +
              '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:24px;">' +
                '<div style="background:var(--gold-soft);padding:14px;border-radius:16px;"><div style="font-size:0.75rem;font-weight:900;color:var(--gold-dark);text-transform:uppercase;">XP Ganado</div><div style="font-size:1.5rem;font-weight:900;color:var(--gold-dark);">+' + qz.earnedXp + ' XP</div></div>' +
                '<div style="background:var(--lime-soft);padding:14px;border-radius:16px;"><div style="font-size:0.75rem;font-weight:900;color:var(--lime-dark);text-transform:uppercase;">Precisión</div><div style="font-size:1.5rem;font-weight:900;color:var(--lime-dark);">' + acc + '%</div></div>' +
              '</div>' +
              '<button class="btn btn-lime btn-full" onclick="exitQuiz()">Continuar</button>' +
            '</div>' +
          '</div>'
        );
      }

      const q = qz.questions[qz.index];
      const pct = Math.round((qz.index / qz.questions.length) * 100);
      const typeText = q.type === 'tf' ? 'Verdadero o Falso' : (q.type === 'fill' ? 'Completa el concepto' : 'Opción múltiple');

      const optsHtml = q.options.map(function (opt, idx) {
        let cls = '';
        if (qz.checked) {
          if (opt === q.answer) cls = ' correct';
          else if (opt === qz.selectedOption) cls = ' wrong';
        } else if (opt === qz.selectedOption) {
          cls = ' selected';
        }
        return (
          '<button class="option-card' + cls + '" ' + (qz.checked ? 'disabled' : 'onclick="selectOption(' + idx + ')"') + '>' +
            '<span class="option-num">' + (idx + 1) + '</span>' +
            '<span>' + escapeHtml(opt) + '</span>' +
          '</button>'
        );
      }).join('');

      const footerCls = !qz.checked ? '' : (qz.isCorrect ? ' correct' : ' wrong');

      return (
        '<div class="quiz-screen">' +
          '<header class="quiz-header">' +
            '<button class="quiz-close" onclick="exitQuiz()" title="Salir">✕</button>' +
            '<div class="progress-track" style="flex:1;"><div class="progress-fill" style="width:' + pct + '%;"></div></div>' +
            (qz.isBlitz
              ? '<div class="stat-pill stat-streak" id="blitz-timer">⏱️ <span id="blitz-sec">' + qz.timeLeft + '</span>s</div>'
              : '<div class="stat-pill stat-hearts">❤️ ' + user.hearts + '</div>'
            ) +
          '</header>' +

          '<main class="quiz-body">' +
            '<div class="q-badge">' + typeText + (qz.isBlitz && q.courseTitle ? ' • ' + escapeHtml(q.courseTitle) : '') + '</div>' +
            '<h2 class="q-prompt">' + escapeHtml(q.prompt) + '</h2>' +
            '<div class="options-list">' + optsHtml + '</div>' +
          '</main>' +

          '<footer class="quiz-footer' + footerCls + '">' +
            '<div class="quiz-footer-inner">' +
              (!qz.checked
                ? '<div style="font-size:0.84rem;color:var(--text-muted);font-weight:700;">Elige una respuesta para comprobar</div>' +
                  '<button class="btn btn-lime" ' + (!qz.selectedOption ? 'disabled' : 'onclick="checkAnswer()"') + '>Comprobar</button>'
                : '<div>' +
                    '<div style="font-weight:900;font-size:1.05rem;color:' + (qz.isCorrect ? 'var(--lime-dark)' : 'var(--red-dark)') + ';">' +
                      (qz.isCorrect ? '✅ ¡Correcto!' : '❌ Respuesta correcta: ' + escapeHtml(q.answer)) +
                    '</div>' +
                    '<p style="font-size:0.85rem;font-weight:700;color:var(--text);margin-top:4px;">' + escapeHtml(q.explanation) + '</p>' +
                  '</div>' +
                  '<button class="btn ' + (qz.isCorrect ? 'btn-lime' : 'btn-red') + '" onclick="nextQuestion()">Continuar</button>'
              ) +
            '</div>' +
          '</footer>' +
        '</div>'
      );
    }

    /* =========================================================================
       8. ACCIONES Y CONTROLADORES
       ========================================================================= */
    let blitzTimerId = null;

    function clearBlitzTimer() {
      if (blitzTimerId) {
        clearInterval(blitzTimerId);
        blitzTimerId = null;
      }
    }

    function setAuthMode(mode) {
      SoundFX.click();
      State.authMode = mode;
      render();
    }

    async function handleAuthSubmit(e) {
      e.preventDefault();

      if (!auth || !db) {
        showToast("Firebase todavía no está configurado. Revisa firebase-config.js.", "error");
        return;
      }

      const email = document.getElementById("auth-email").value.trim().toLowerCase();
      const password = document.getElementById("auth-password").value;

      if (!email || !password) {
        showToast("Completa tu correo y contraseña.", "error");
        return;
      }

      const submitButton = e.submitter || document.querySelector(".auth-card form button[type='submit']");
      if (submitButton) submitButton.disabled = true;

      try {
        if (State.authMode === "login") {
          const credential = await signInWithEmailAndPassword(auth, email, password);
          fbUser = credential.user;

          const profileSnap = await getDoc(doc(db, "accounts", fbUser.uid));
          if (!profileSnap.exists()) {
            await signOut(auth);
            throw new Error("La cuenta existe, pero no tiene perfil de ZePython. Contacta al administrador.");
          }

          const profile = profileSnap.data();
          State.accounts[email] = profile;
          State.currentUserEmail = email;
          SoundFX.correct();
          showToast("¡Bienvenido de vuelta, " + profile.name + "!", "success");
          render();
        } else {
          const name = document.getElementById("auth-name").value.trim();
          const career = document.getElementById("auth-career").value;

          if (password.length < 6) {
            showToast("La contraseña debe tener al menos 6 caracteres.", "error");
            return;
          }

          const credential = await createUserWithEmailAndPassword(auth, email, password);
          fbUser = credential.user;

          const newAccount = {
            uid: fbUser.uid,
            email: email,
            name: name || "Estudiante",
            career: career,
            avatar: "🎓",
            xp: 0,
            dailyXp: 0,
            dailyGoal: 60,
            streak: 1,
            hearts: 5,
            activeCourse: "caldif",
            completedLessons: [],
            createdAt: Date.now()
          };

          await setDoc(doc(db, "accounts", fbUser.uid), newAccount);
          State.accounts[email] = newAccount;
          State.currentUserEmail = email;
          SoundFX.victory();
          showToast("¡Cuenta creada correctamente en ZePython!", "success");
          render();
        }
      } catch (err) {
        console.error("Error de autenticación:", err);
        SoundFX.wrong();
        showToast(firebaseErrorMessage(err), "error");
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    }

    async function logout() {
      clearBlitzTimer();
      State.quiz = null;
      State.selectedContactEmail = null;
      State.contactSearch = "";
      State.showCourseMenu = false;
      State.activeTab = "learn";
      try {
        if (auth) await signOut(auth);
        State.currentUserEmail = null;
        showToast("Sesión cerrada correctamente.", "info");
      } catch (err) {
        showToast(firebaseErrorMessage(err), "error");
      }
      render();
    }

    function setTab(tab) {
      SoundFX.click();
      State.activeTab = tab;
      State.showCourseMenu = false;
      render();
      if (tab === 'messages') scrollChatToBottom();
    }

    function openChatWith(email) {
      SoundFX.click();
      State.selectedContactEmail = email;
      State.activeTab = 'messages';
      State.showCourseMenu = false;
      render();
      scrollChatToBottom();
    }

    function handleContactSearch(val) {
      State.contactSearch = val;
      render();
      const input = document.getElementById('contact-search-input');
      if (input) {
        input.focus();
        input.setSelectionRange(val.length, val.length);
      }
    }

    async function handleSendMessage(e) {
      e.preventDefault();
      const user = getUser();
      if (!user || !State.selectedContactEmail || !db || !fbUser) return;
      const input = document.getElementById('chat-input');
      if (!input) return;
      const text = input.value.trim();
      if (!text) return;

      input.value = '';
      try {
        const messagesCol = collection(db, 'artifacts', appId, 'public', 'data', 'messages');
        await addDoc(messagesCol, {
          fromUid: fbUser.uid,
          fromEmail: user.email,
          toEmail: State.selectedContactEmail,
          fromName: user.name,
          fromAvatar: user.avatar,
          text: text,
          createdAt: Date.now()
        });
        SoundFX.click();
      } catch (err) {
        showToast('No se pudo enviar el mensaje.', 'error');
      }
    }

    function scrollChatToBottom() {
      setTimeout(function () {
        const box = document.getElementById('chat-messages-box');
        if (box) box.scrollTop = box.scrollHeight;
      }, 30);
    }

    function toggleCourseMenu() {
      SoundFX.click();
      State.showCourseMenu = !State.showCourseMenu;
      render();
    }

    function selectCourse(courseId) {
      const user = getUser();
      if (!user) return;
      user.activeCourse = courseId;
      State.showCourseMenu = false;
      State.activeTab = 'learn';
      saveUserToCloud(user);
      SoundFX.click();
      showToast('Curso activo: ' + COURSES[courseId].title, 'info');
      render();
    }

    function toggleMute() {
      SoundFX.muted = !SoundFX.muted;
      showToast(SoundFX.muted ? 'Sonido silenciado' : 'Sonido activado', 'info');
      render();
    }

    function openModal(name) {
      State.modal = name;
      render();
    }

    function closeModal() {
      State.modal = null;
      render();
    }

    function refillHearts() {
      const user = getUser();
      if (!user) return;
      user.hearts = 5;
      State.modal = null;
      saveUserToCloud(user);
      SoundFX.correct();
      showToast('¡Vidas recargadas al máximo! ❤️', 'success');
      render();
    }

    function confirmResetProgress() {
      const user = getUser();
      if (!user) return;
      user.xp = 0;
      user.dailyXp = 0;
      user.streak = 1;
      user.hearts = 5;
      user.completedLessons = [];
      State.modal = null;
      saveUserToCloud(user);
      showToast('Progreso reiniciado correctamente.', 'info');
      render();
    }

    function selectAvatar(av) {
      const user = getUser();
      if (!user) return;
      user.avatar = av;
      saveUserToCloud(user);
      SoundFX.click();
      render();
    }

    function handleProfileSave(e) {
      e.preventDefault();
      const user = getUser();
      if (!user) return;
      const nameVal = document.getElementById('prof-name').value.trim();
      const careerVal = document.getElementById('prof-career').value;
      if (nameVal) user.name = nameVal;
      user.career = careerVal;
      saveUserToCloud(user);
      SoundFX.correct();
      showToast('Perfil actualizado ✨', 'success');
      render();
    }

    /* =========================================================================
       9. MOTOR DE LECCIONES Y PRÁCTICA RELÁMPAGO
       ========================================================================= */
    function startLesson(courseId, lessonId) {
      const user = getUser();
      if (!user) return;
      if (user.hearts <= 0) {
        State.modal = 'hearts';
        showToast('Necesitas al menos 1 vida para iniciar.', 'error');
        render();
        return;
      }
      const course = COURSES[courseId];
      if (!course) return;
      let lesson = null;
      for (let i = 0; i < course.lessons.length; i++) {
        if (course.lessons[i].id === lessonId) {
          lesson = course.lessons[i];
          break;
        }
      }
      if (!lesson) return;

      SoundFX.click();
      State.quiz = {
        isBlitz: false,
        courseId: courseId,
        lessonId: lessonId,
        rewardXp: lesson.xp,
        questions: lesson.questions,
        index: 0,
        selectedOption: null,
        checked: false,
        isCorrect: false,
        correctCount: 0,
        answeredCount: 0,
        earnedXp: 0,
        finished: false,
        failedByHearts: false
      };
      render();
    }

    function startBlitz(courseId) {
      const pool = [];
      Object.keys(COURSES).forEach(function (key) {
        const c = COURSES[key];
        if (courseId !== 'all' && c.id !== courseId) return;
        c.lessons.forEach(function (l) {
          l.questions.forEach(function (q) {
            pool.push({
              type: q.type,
              prompt: q.prompt,
              options: q.options,
              answer: q.answer,
              explanation: q.explanation,
              courseTitle: c.shortTitle
            });
          });
        });
      });

      // Mezclar preguntas
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = pool[i];
        pool[i] = pool[j];
        pool[j] = tmp;
      }

      const selected = pool.slice(0, 8);
      if (selected.length === 0) return;

      SoundFX.click();
      clearBlitzTimer();

      State.quiz = {
        isBlitz: true,
        timeLeft: 60,
        courseId: courseId,
        lessonId: null,
        rewardXp: 40,
        questions: selected,
        index: 0,
        selectedOption: null,
        checked: false,
        isCorrect: false,
        correctCount: 0,
        answeredCount: 0,
        earnedXp: 0,
        finished: false,
        failedByHearts: false
      };

      blitzTimerId = setInterval(function () {
        if (!State.quiz || State.quiz.finished) {
          clearBlitzTimer();
          return;
        }
        State.quiz.timeLeft--;
        const secEl = document.getElementById('blitz-sec');
        if (secEl) secEl.textContent = String(State.quiz.timeLeft);
        if (State.quiz.timeLeft <= 0) {
          clearBlitzTimer();
          finishQuiz(false);
        }
      }, 1000);

      render();
    }

    function selectOption(idx) {
      if (!State.quiz || State.quiz.checked) return;
      State.quiz.selectedOption = State.quiz.questions[State.quiz.index].options[idx];
      SoundFX.click();
      render();
    }

    function checkAnswer() {
      const qz = State.quiz;
      const user = getUser();
      if (!qz || !user || !qz.selectedOption || qz.checked) return;

      const q = qz.questions[qz.index];
      qz.checked = true;
      qz.answeredCount++;
      qz.isCorrect = qz.selectedOption === q.answer;

      if (qz.isCorrect) {
        qz.correctCount++;
        SoundFX.correct();
      } else {
        SoundFX.wrong();
        if (!qz.isBlitz) {
          user.hearts = Math.max(0, user.hearts - 1);
          saveUserToCloud(user);
        }
      }
      render();
    }

    function nextQuestion() {
      const qz = State.quiz;
      const user = getUser();
      if (!qz || !user) return;

      if (!qz.isBlitz && user.hearts <= 0) {
        finishQuiz(true);
        return;
      }

      if (qz.index + 1 >= qz.questions.length) {
        finishQuiz(false);
      } else {
        qz.index++;
        qz.selectedOption = null;
        qz.checked = false;
        qz.isCorrect = false;
        render();
      }
    }

    function finishQuiz(failedByHearts) {
      clearBlitzTimer();
      const qz = State.quiz;
      const user = getUser();
      if (!qz || !user) return;

      qz.finished = true;
      qz.failedByHearts = failedByHearts;

      if (!failedByHearts) {
        const ratio = qz.answeredCount > 0 ? (qz.correctCount / qz.answeredCount) : 0;
        const earned = Math.max(10, Math.round(qz.rewardXp * Math.max(0.4, ratio)));
        qz.earnedXp = earned;
        user.xp += earned;
        user.dailyXp += earned;

        if (!qz.isBlitz && qz.lessonId && user.completedLessons.indexOf(qz.lessonId) === -1) {
          user.completedLessons.push(qz.lessonId);
        }

        saveUserToCloud(user);
        SoundFX.victory();
        launchConfetti();
      }

      render();
    }

    function exitQuiz() {
      clearBlitzTimer();
      State.quiz = null;
      render();
    }

    // Exponer manejadores globales para los eventos inline del HTML
    window.setAuthMode = setAuthMode;
    window.handleAuthSubmit = handleAuthSubmit;
    window.logout = logout;
    window.setTab = setTab;
    window.openChatWith = openChatWith;
    window.handleContactSearch = handleContactSearch;
    window.handleSendMessage = handleSendMessage;
    window.toggleCourseMenu = toggleCourseMenu;
    window.selectCourse = selectCourse;
    window.toggleMute = toggleMute;
    window.openModal = openModal;
    window.closeModal = closeModal;
    window.refillHearts = refillHearts;
    window.confirmResetProgress = confirmResetProgress;
    window.selectAvatar = selectAvatar;
    window.handleProfileSave = handleProfileSave;
    window.startLesson = startLesson;
    window.startBlitz = startBlitz;
    window.selectOption = selectOption;
    window.checkAnswer = checkAnswer;
    window.nextQuestion = nextQuestion;
    window.exitQuiz = exitQuiz;

    updateFavicon();
    render();
    initCloudSystem();
