const sdk = 'https://www.gstatic.com/firebasejs/12.6.0/';

export async function connectFirebase(config) {
  const [app, auth, db] = await Promise.all([
    import(sdk + 'firebase-app.js'),
    import(sdk + 'firebase-auth.js'),
    import(sdk + 'firebase-firestore.js'),
  ]);
  const firebase = app.initializeApp(config);
  // A persisted Auth session identifies the local account cache after an offline reload.
  // Firestore uses memory; durable unsent operations are owned by our account outbox.
  const identity = auth.getAuth(firebase);
  const firestore = db.getFirestore(firebase);
  const events = uid => db.collection(firestore, 'users', uid, 'studyEvents');
  return {
    observeAuth: (change, error) => auth.onAuthStateChanged(identity, change, error),
    login: () => auth.signInWithPopup(identity, new auth.GoogleAuthProvider()),
    logout: () => auth.signOut(identity),
    network: online => online ? db.enableNetwork(firestore) : db.disableNetwork(firestore),
    listen(uid, change, error) {
      return db.onSnapshot(events(uid), { includeMetadataChanges: true }, snapshot => {
        const confirmed = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
        change(snapshot.docs.filter(doc => !doc.metadata.hasPendingWrites)
          .map(doc => ({ key: doc.id, value: doc.data() })), confirmed);
      }, error);
    },
    async write(uid, entries) {
      const batch = db.writeBatch(firestore);
      for (const { key, value } of entries) batch.set(db.doc(events(uid), key), value);
      await batch.commit();
    },
  };
}
