// Firebase: вход Google, общий учёт, распознавание чека. Тесты подставляют свой window.__backend.
const V='13.5.1';
const base=m=>`https://www.gstatic.com/firebasejs/${V}/firebase-${m}.js`;
async function firebaseBackend(cfg){
  const [{initializeApp},A,F]=await Promise.all([import(base('app')),import(base('auth')),import(base('firestore'))]);
  const app=initializeApp(cfg);const auth=A.getAuth(app);
  let db;try{db=F.initializeFirestore(app,{localCache:F.persistentLocalCache({tabManager:F.persistentMultipleTabManager()})})}catch(e){db=F.getFirestore(app)}
  const book=id=>F.doc(db,'finBooks',id), txc=id=>F.collection(db,'finBooks',id,'tx');
  return{
    onUser:cb=>A.onAuthStateChanged(auth,u=>cb(u?{email:u.email.toLowerCase(),name:u.displayName||u.email}:null)),
    signIn:()=>A.signInWithPopup(auth,new A.GoogleAuthProvider()),
    signOut:()=>A.signOut(auth),
    findBooks:async email=>(await F.getDocs(F.query(F.collection(db,'finBooks'),F.where('members','array-contains',email)))).docs.map(d=>({id:d.id,...d.data()})),
    createBook:(id,data)=>F.setDoc(book(id),data),
    updateBook:(id,patch)=>F.updateDoc(book(id),patch),
    watchBook:(id,cb,err)=>F.onSnapshot(book(id),s=>s.exists()&&cb(s.data()),err),
    watchTx:(id,cb,err)=>F.onSnapshot(txc(id),{includeMetadataChanges:true},s=>{if(s.metadata.fromCache&&s.empty)return;cb(s.docs.map(d=>d.data()))},err),
    setTx:(id,t)=>F.setDoc(F.doc(txc(id),t.id),t),
    delTx:(id,tid)=>F.deleteDoc(F.doc(txc(id),tid)),
    ai:async(parts,schema)=>{const AI=await import(base('ai'));const ai=AI.getAI(app,{backend:new AI.GoogleAIBackend()});let last;
      for(const model of ['gemini-4-hydrogen','gemini-3.8-flash','gemini-3.5-flash-lite']){try{const m=AI.getGenerativeModel(ai,{model,generationConfig:{responseMimeType:'application/json',responseSchema:schema}});
        const r=await m.generateContent(parts);return JSON.parse(r.response.text())}catch(e){last=e}}
      throw last}
  };
}
window.backendReady=window.__backend?Promise.resolve(window.__backend):window.FIREBASE_CONFIG?firebaseBackend(window.FIREBASE_CONFIG):Promise.resolve(null);
window.backendReady.then(b=>window.startSync&&window.startSync(b)).catch(e=>{console.error(e);window.toast&&window.toast('Облако недоступно, работаю на устройстве')});
