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
      activeCourse: user.activeCourse || "programacion",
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
       4. CATÁLOGO DE 4 CURSOS UNIVERSITARIOS (3 LECCIONES x 4 PREGUNTAS)
       ========================================================================= */
    const CAREERS = [
      'Ingeniería de Sistemas',
      'Ingeniería Industrial',
      'Ciencias de la Computación',
      'Medicina Humana',
      'Economía',
      'Administración de Empresas',
      'Arquitectura',
      'Derecho'
    ];

    const AVATARS = ['🎓', '🐍', '🦊', '🦉', '🚀', '🧠', '⚡', '🏆'];

    const COURSES = {
      programacion: {
        id: 'programacion',
        title: 'Programación y Algoritmos',
        shortTitle: 'Algoritmos',
        emoji: '🐍',
        bg: 'linear-gradient(135deg, #0D9488, #0F766E)',
        description: 'Python, estructuras de datos esenciales y análisis de complejidad Big-O.',
        lessons: [
          {
            id: 'prog-1',
            title: 'Fundamentos de Python',
            icon: '🐍',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué estructura en Python almacena pares clave-valor y es mutable?',
                options: ['Lista (list)', 'Tupla (tuple)', 'Diccionario (dict)', 'Conjunto (set)'],
                answer: 'Diccionario (dict)',
                explanation: 'Los diccionarios (dict) asocian claves únicas con valores y permiten modificaciones en tiempo promedio O(1).'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: En Python, las tuplas (tuples) son inmutables una vez creadas.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Las tuplas no permiten agregar, eliminar ni reemplazar sus elementos tras ser definidas.'
              },
              {
                type: 'fill',
                prompt: 'Completa el concepto: Para definir una función en Python se utiliza la palabra reservada ____.',
                options: ['def', 'func', 'lambda', 'class'],
                answer: 'def',
                explanation: 'En Python, toda función nombrada comienza con "def nombre_funcion(parametros):".'
              },
              {
                type: 'mc',
                prompt: '¿Qué imprime el código: print(len([10, 20, 30, 40]))?',
                options: ['3', '4', '40', 'Error'],
                answer: '4',
                explanation: 'La función len() devuelve la cantidad total de elementos contenidos en la lista.'
              }
            ]
          },
          {
            id: 'prog-2',
            title: 'Estructuras de Datos',
            icon: '🧱',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué estructura sigue el principio LIFO (Último en entrar, primero en salir)?',
                options: ['Cola (Queue)', 'Pila (Stack)', 'Grafo', 'Árbol AVL'],
                answer: 'Pila (Stack)',
                explanation: 'En una pila, el último elemento insertado (push) es el primero en retirarse (pop).'
              },
              {
                type: 'fill',
                prompt: 'Completa: Una ____ (Queue) procesa los elementos en orden FIFO (Primero en entrar, primero en salir).',
                options: ['cola', 'pila', 'matriz', 'tabla hash'],
                answer: 'cola',
                explanation: 'Las colas funcionan como una fila real: quien llega primero es atendido primero.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Un árbol binario de búsqueda mantiene los valores menores a la izquierda y los mayores a la derecha.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Esta propiedad de ordenamiento permite búsquedas eficientes en árboles balanceados.'
              },
              {
                type: 'mc',
                prompt: '¿Qué estructura es ideal para representar conexiones de una red social o rutas de mapas?',
                options: ['Pila', 'Grafo', 'Tupla', 'Arreglo estático'],
                answer: 'Grafo',
                explanation: 'Los grafos modelan nodos (vértices) y relaciones (aristas) de forma flexible.'
              }
            ]
          },
          {
            id: 'prog-3',
            title: 'Complejidad Big-O',
            icon: '⚡',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la complejidad temporal de la búsqueda binaria en un arreglo ordenado?',
                options: ['O(1)', 'O(log n)', 'O(n)', 'O(n²)'],
                answer: 'O(log n)',
                explanation: 'Cada comparación descarta la mitad del espacio de búsqueda, dando crecimiento logarítmico.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Acceder a un elemento de una lista por su índice arr[i] tiene complejidad O(1).',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'El acceso directo por índice se calcula en tiempo constante sin recorrer la lista.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Dos bucles "for" anidados que recorren n elementos cada uno suelen tener complejidad ____.',
                options: ['O(n²)', 'O(1)', 'O(log n)', 'O(n)'],
                answer: 'O(n²)',
                explanation: 'Ejecutar n iteraciones internas por cada una de las n externas produce n × n = n² operaciones.'
              },
              {
                type: 'mc',
                prompt: '¿Qué algoritmo de ordenamiento tiene complejidad promedio O(n log n)?',
                options: ['Bubble Sort', 'Merge Sort', 'Insertion Sort', 'Búsqueda Lineal'],
                answer: 'Merge Sort',
                explanation: 'Merge Sort usa divide y vencerás, garantizando O(n log n) en el mejor, promedio y peor caso.'
              }
            ]
          }
        ]
      },

      calculo: {
        id: 'calculo',
        title: 'Cálculo I',
        shortTitle: 'Cálculo I',
        emoji: '📐',
        bg: 'linear-gradient(135deg, #52C41A, #389E0D)',
        description: 'Domina límites, derivadas, regla de la cadena e integrales indefinidas.',
        lessons: [
          {
            id: 'calc-1',
            title: 'Límites y Continuidad',
            icon: '♾️',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es el valor de lim (x → 3) de (2x + 1)?',
                options: ['5', '6', '7', '8'],
                answer: '7',
                explanation: 'Al ser un polinomio continuo, evaluamos directamente: 2(3) + 1 = 7.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Para que exista el límite en x = a, los límites laterales izquierdo y derecho deben ser iguales.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Si los límites laterales difieren, el límite bilateral en ese punto no existe.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Para resolver una indeterminación 0/0 en funciones racionales, solemos ____ numerador y denominador.',
                options: ['factorizar', 'integrar', 'elevar al cubo', 'invertir'],
                answer: 'factorizar',
                explanation: 'Factorizar permite simplificar el factor común que anula el denominador.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es el límite notable lim (x → 0) de (sen x) / x?',
                options: ['0', '1', '∞', '-1'],
                answer: '1',
                explanation: 'Es uno de los límites trigonométricos fundamentales del cálculo diferencial.'
              }
            ]
          },
          {
            id: 'calc-2',
            title: 'Derivadas y Reglas',
            icon: '📈',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la derivada de f(x) = x³?',
                options: ['x²', '3x²', '3x³', '2x'],
                answer: '3x²',
                explanation: 'Por la regla de la potencia: d/dx(xⁿ) = n·xⁿ⁻¹, así que 3·x².'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Geométricamente, la derivada en un punto representa la pendiente de la recta tangente.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'La derivada f\'(a) mide la tasa de cambio instantánea y la pendiente de la tangente.'
              },
              {
                type: 'mc',
                prompt: '¿Cuál es la derivada de f(x) = 42?',
                options: ['42', '1', '0', 'x'],
                answer: '0',
                explanation: 'La derivada de cualquier función constante siempre es cero.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Usando la regla de la cadena, la derivada de sen(3x) es 3 · ____(3x).',
                options: ['cos', 'tan', '-sen', 'sec'],
                answer: 'cos',
                explanation: 'La derivada de sen(u) es cos(u)·u\'. Como u = 3x, u\' = 3.'
              }
            ]
          },
          {
            id: 'calc-3',
            title: 'Integrales Básicas',
            icon: '∫',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es la integral indefinida ∫ 2x dx?',
                options: ['x² + C', '2x² + C', 'x + C', '2 + C'],
                answer: 'x² + C',
                explanation: 'Al derivar x² + C obtenemos 2x. Siempre se añade la constante C.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Al calcular una integral indefinida siempre se suma la ____ de integración (+ C).',
                options: ['constante', 'pendiente', 'variable', 'secante'],
                answer: 'constante',
                explanation: 'Existen infinitas antiderivadas que difieren en una constante cuya derivada es 0.'
              },
              {
                type: 'mc',
                prompt: '¿Qué representa geométricamente ∫[a,b] f(x) dx cuando f(x) ≥ 0?',
                options: ['El área bajo la curva', 'La pendiente máxima', 'El vértice', 'El límite al infinito'],
                answer: 'El área bajo la curva',
                explanation: 'La integral definida calcula el área acumulada entre f(x) y el eje X.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El Teorema Fundamental del Cálculo conecta la derivación con la integración.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Establece que la integración y la derivación son procesos inversos.'
              }
            ]
          }
        ]
      },

      anatomia: {
        id: 'anatomia',
        title: 'Anatomía y Fisiología',
        shortTitle: 'Anatomía',
        emoji: '🩺',
        bg: 'linear-gradient(135deg, #F97316, #EA580C)',
        description: 'Explora los sistemas óseo, cardiovascular y nervioso del cuerpo humano.',
        lessons: [
          {
            id: 'anat-1',
            title: 'Sistema Óseo',
            icon: '🦴',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: '¿Cuál es el hueso más largo y resistente del cuerpo humano?',
                options: ['Húmero', 'Tibia', 'Fémur', 'Radio'],
                answer: 'Fémur',
                explanation: 'El fémur se ubica en el muslo y soporta gran parte del peso corporal.'
              },
              {
                type: 'mc',
                prompt: '¿Cuántos huesos tiene aproximadamente el esqueleto humano adulto?',
                options: ['186', '206', '250', '300'],
                answer: '206',
                explanation: 'Al nacer tenemos más huesos, pero varios se fusionan hasta quedar en 206.'
              },
              {
                type: 'fill',
                prompt: 'Completa: La médula ósea roja produce células sanguíneas mediante la ____.',
                options: ['hematopoyesis', 'sinapsis', 'ósmosis', 'fotosíntesis'],
                answer: 'hematopoyesis',
                explanation: 'La hematopoyesis origina glóbulos rojos, glóbulos blancos y plaquetas.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El cráneo protege al encéfalo y forma parte del esqueleto axial.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'El esqueleto axial incluye cráneo, columna vertebral y caja torácica.'
              }
            ]
          },
          {
            id: 'anat-2',
            title: 'Sistema Cardiovascular',
            icon: '❤️',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué cavidad del corazón bombea sangre oxigenada hacia la arteria aorta?',
                options: ['Aurícula derecha', 'Ventrículo derecho', 'Aurícula izquierda', 'Ventrículo izquierdo'],
                answer: 'Ventrículo izquierdo',
                explanation: 'El ventrículo izquierdo posee la pared más gruesa para impulsar sangre a todo el cuerpo.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Todas las arterias del cuerpo transportan sangre oxigenada.',
                options: ['Verdadero', 'Falso'],
                answer: 'Falso',
                explanation: 'La arteria pulmonar transporta sangre desoxigenada hacia los pulmones.'
              },
              {
                type: 'fill',
                prompt: 'Completa: La fase de contracción del músculo cardíaco se denomina ____.',
                options: ['sístole', 'diástole', 'apnea', 'homeostasis'],
                answer: 'sístole',
                explanation: 'En la sístole el corazón se contrae; en la diástole se relaja y se llena.'
              },
              {
                type: 'mc',
                prompt: '¿Qué células sanguíneas son las principales responsables del transporte de oxígeno?',
                options: ['Plaquetas', 'Eritrocitos', 'Linfocitos', 'Neutrófilos'],
                answer: 'Eritrocitos',
                explanation: 'Los eritrocitos (glóbulos rojos) contienen hemoglobina, que fija el oxígeno.'
              }
            ]
          },
          {
            id: 'anat-3',
            title: 'Sistema Nervioso',
            icon: '🧠',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué prolongación de la neurona conduce el impulso nervioso hacia otras células?',
                options: ['Axón', 'Dendrita', 'Núcleo', 'Ribosoma'],
                answer: 'Axón',
                explanation: 'Las dendritas reciben señales y el axón transmite el potencial de acción.'
              },
              {
                type: 'fill',
                prompt: 'Completa: La vaina de ____ recubre muchos axones para acelerar el impulso nervioso.',
                options: ['mielina', 'colágeno', 'queratina', 'elastina'],
                answer: 'mielina',
                explanation: 'La mielina permite la conducción saltatoria, aumentando notablemente la velocidad.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El cerebelo coordina el equilibrio y la precisión de los movimientos.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'El cerebelo integra información sensorial y motora para mantener la postura.'
              },
              {
                type: 'mc',
                prompt: '¿Cómo se llama el espacio de comunicación química o eléctrica entre dos neuronas?',
                options: ['Sinapsis', 'Mitosis', 'Sístole', 'Nefrona'],
                answer: 'Sinapsis',
                explanation: 'En la sinapsis se liberan neurotransmisores que transmiten la señal nerviosa.'
              }
            ]
          }
        ]
      },

      economia: {
        id: 'economia',
        title: 'Economía y Finanzas',
        shortTitle: 'Economía',
        emoji: '📊',
        bg: 'linear-gradient(135deg, #F59E0B, #D97706)',
        description: 'Microeconomía, elasticidad de la demanda e interés compuesto.',
        lessons: [
          {
            id: 'econ-1',
            title: 'Oferta y Demanda',
            icon: '⚖️',
            xp: 25,
            questions: [
              {
                type: 'mc',
                prompt: 'Según la ley de la demanda (ceteris paribus), si el precio de un bien normal sube, la cantidad demandada:',
                options: ['Aumenta', 'Disminuye', 'No cambia', 'Se duplica'],
                answer: 'Disminuye',
                explanation: 'Existe una relación inversa entre precio y cantidad demandada en bienes normales.'
              },
              {
                type: 'fill',
                prompt: 'Completa: El punto donde la cantidad ofrecida iguala a la demandada se llama ____ de mercado.',
                options: ['equilibrio', 'déficit', 'monopolio', 'inflación'],
                answer: 'equilibrio',
                explanation: 'En equilibrio de mercado no existen escasez ni excedentes.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El costo de oportunidad es el valor de la mejor alternativa sacrificada.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Toda elección económica implica renunciar a otra opción valiosa.'
              },
              {
                type: 'mc',
                prompt: 'Si el precio de un bien se fija por debajo del equilibrio, suele generarse:',
                options: ['Excedente', 'Escasez', 'Deflación', 'Superávit'],
                answer: 'Escasez',
                explanation: 'A un precio artificialmente bajo, los consumidores demandan más de lo que se ofrece.'
              }
            ]
          },
          {
            id: 'econ-2',
            title: 'Elasticidad',
            icon: '📏',
            xp: 30,
            questions: [
              {
                type: 'mc',
                prompt: 'Si un medicamento esencial sube 20% de precio y su consumo casi no baja, su demanda es:',
                options: ['Inelástica', 'Perfectamente elástica', 'Unitaria', 'Infinita'],
                answer: 'Inelástica',
                explanation: 'Los bienes necesarios con pocos sustitutos muestran baja sensibilidad al precio.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: Dos bienes son sustitutos si al subir el precio de uno aumenta la demanda del otro.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Por ejemplo, si el café encarece mucho, más personas optan por té.'
              },
              {
                type: 'fill',
                prompt: 'Completa: Cuando la elasticidad precio de la demanda es mayor a 1 (en valor absoluto), se dice que es ____.',
                options: ['elástica', 'inelástica', 'nula', 'constante'],
                answer: 'elástica',
                explanation: 'Una variación porcentual en el precio provoca una variación proporcionalmente mayor en la cantidad.'
              },
              {
                type: 'mc',
                prompt: '¿Qué par de productos son bienes complementarios clásicos?',
                options: ['Café y té', 'Impresora y cartuchos de tinta', 'Avión y tren', 'Arroz y pasta'],
                answer: 'Impresora y cartuchos de tinta',
                explanation: 'Los bienes complementarios se consumen conjuntamente.'
              }
            ]
          },
          {
            id: 'econ-3',
            title: 'Interés Compuesto y Macro',
            icon: '💰',
            xp: 35,
            questions: [
              {
                type: 'mc',
                prompt: '¿Qué caracteriza al interés compuesto frente al interés simple?',
                options: [
                  'Los intereses generados se suman al capital y producen nuevos intereses',
                  'La tasa siempre es 0%',
                  'Solo aplica a préstamos de un día',
                  'No depende del tiempo'
                ],
                answer: 'Los intereses generados se suman al capital y producen nuevos intereses',
                explanation: 'La capitalización de intereses genera un crecimiento exponencial del capital.'
              },
              {
                type: 'fill',
                prompt: 'Completa: El aumento generalizado y sostenido de los precios en una economía se llama ____.',
                options: ['inflación', 'liquidez', 'solvencia', 'deflación'],
                answer: 'inflación',
                explanation: 'La inflación reduce el poder adquisitivo del dinero a lo largo del tiempo.'
              },
              {
                type: 'tf',
                prompt: 'Verdadero o Falso: El PBI mide el valor total de bienes y servicios finales producidos en un país durante un periodo.',
                options: ['Verdadero', 'Falso'],
                answer: 'Verdadero',
                explanation: 'Es el principal indicador macroeconómico del tamaño de una economía.'
              },
              {
                type: 'mc',
                prompt: 'Si inviertes $100 al 10% anual con interés compuesto, ¿cuánto tendrás al cabo de 2 años?',
                options: ['$110', '$120', '$121', '$130'],
                answer: '$121',
                explanation: 'Año 1: $100 × 1.10 = $110. Año 2: $110 × 1.10 = $121.'
              }
            ]
          }
        ]
      }
    };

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
              '<p>Crea tu cuenta personal para guardar tu progreso en Programación, Cálculo I, Anatomía y Economía, competir en el ranking y contactar con otros estudiantes.</p>' +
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
      const course = COURSES[user.activeCourse] || COURSES.programacion;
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
            '<p>' + escapeHtml(course.description) + '</p>' +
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
            '<div style="background:var(--lime-soft);padding:12px;border-radius:14px;text-align:center;"><div style="font-weight:900;color:var(--lime-dark);font-size:1.15rem;">✅ ' + user.completedLessons.length + '/' + totalLessons + '</div><div style="font-size:0.75rem;font-weight:800;color:var(--text-muted);">Lecciones</div></div>' +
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
            activeCourse: "programacion",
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
