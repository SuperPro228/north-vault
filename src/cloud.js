import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { getFirestore, doc, getDoc, runTransaction, onSnapshot } from 'firebase/firestore';

export function connectCloud(config, onUser, onChange, onError) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  let unsubscribe = null;
  const ref = () => {
    if (!auth.currentUser) throw new Error('Сначала войдите в Firebase');
    return doc(db, 'wallets', auth.currentUser.uid);
  };
  onAuthStateChanged(auth, user => {
    if (unsubscribe) unsubscribe();
    onUser(user);
    if (user) unsubscribe = onSnapshot(ref(), { includeMetadataChanges: true }, snap => {
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) onChange();
    }, onError);
  }, onError);
  return {
    login: (email, password) => signInWithEmailAndPassword(auth, email, password),
    register: (email, password) => createUserWithEmailAndPassword(auth, email, password),
    logout: () => signOut(auth),
    read: async () => { const s = await getDoc(ref()); return s.exists() ? s.data() : null; },
    transact: async fn => {
      const target = ref();
      return runTransaction(db, async tx => {
        const snap = await tx.get(target);
        const result = fn(snap.exists() ? snap.data() : null);
        if (result.write) tx.set(target, result.write);
        return result;
      });
    }
  };
}
