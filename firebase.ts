import { initializeApp } from 'firebase/app';
import { 
  getFirestore, 
  collection, 
  addDoc, 
  query, 
  orderBy, 
  limit, 
  getDocs 
} from 'firebase/firestore';

// Configuração do Firebase
// Seus dados do projeto 'restaum-89fcd'
const firebaseConfig = {
  apiKey: "AIzaSyAv3y-Yfy0qhkdwsqhWkx1nQMsojxZMH4M",
  authDomain: "restaum-89fcd.firebaseapp.com",
  projectId: "restaum-89fcd",
  storageBucket: "restaum-89fcd.firebasestorage.app",
  messagingSenderId: "1064432453656",
  appId: "1:1064432453656:web:943d0ffd2fb9f7eb7c9b6d",
  measurementId: "G-2K49QVVGEB"
};

// Variáveis de estado do Firebase
let db: any = null;
let isFirebaseInitialized = false;

// Inicialização segura usando sintaxe Modular (v9+)
try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  isFirebaseInitialized = true;
  console.log("Firebase inicializado com sucesso (Modular v9+).");
} catch (error) {
  console.error("Resta Um: Erro crítico ao inicializar Firebase (Modo Offline ativado).", error);
  isFirebaseInitialized = false;
  db = null;
}

export const isFirebaseReady = isFirebaseInitialized;

/**
 * Salva um novo recorde no Firestore
 */
export const saveScoreToFirebase = async (name: string, timeInSeconds: number) => {
  if (!isFirebaseInitialized || !db) {
    console.warn("Firebase não disponível. O recorde não será salvo remotamente (apenas local).");
    return;
  }

  try {
    const scoresCollection = collection(db, "leaderboard");
    await addDoc(scoresCollection, {
      name: name,
      timeInSeconds: timeInSeconds,
      date: new Date().toLocaleDateString('pt-BR'),
      timestamp: Date.now() // Usado para desempate ou ordenação interna
    });
    console.log("Recorde salvo com sucesso no Firebase!");
  } catch (e) {
    console.error("Erro ao salvar no Firebase:", e);
    // Não lançamos erro aqui para não quebrar a UI
  }
};

/**
 * Busca os top 10 recordes do Firestore
 */
export const getTopScoresFromFirebase = async () => {
  if (!isFirebaseInitialized || !db) {
    console.warn("Firebase não disponível. Retornando lista vazia (offline).");
    return [];
  }

  try {
    const scoresCollection = collection(db, "leaderboard");
    // Busca os 10 melhores tempos (menor tempo é melhor: ordem ascendente)
    const q = query(scoresCollection, orderBy("timeInSeconds", "asc"), limit(10));
    
    const querySnapshot = await getDocs(q);
    
    return querySnapshot.docs.map((doc: any) => ({
      id: doc.id,
      ...doc.data()
    }));
  } catch (e) {
    console.error("Erro ao buscar recordes do Firebase:", e);
    return []; // Retorna lista vazia em caso de erro para não quebrar a tela
  }
};