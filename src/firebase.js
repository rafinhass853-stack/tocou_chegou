import {initializeApp} from "firebase/app";import {getAuth,connectAuthEmulator} from "firebase/auth";import {getFirestore,connectFirestoreEmulator} from "firebase/firestore";import {getStorage} from "firebase/storage";
const emulator=import.meta.env.DEV&&import.meta.env.VITE_USE_EMULATORS==='true';
const options={apiKey:"AIzaSyDWUUPZNWc6yRvC6YRcPDvUacB5rQ8wu5g",authDomain:"tocouchegou.firebaseapp.com",projectId:"tocouchegou",storageBucket:"tocouchegou.firebasestorage.app",messagingSenderId:"785146905284",appId:"1:785146905284:web:0e05b6ab97eebc38be7f91"};
const app=initializeApp(emulator?{...options,projectId:"demo-tocou-chegou",authDomain:"demo-tocou-chegou.firebaseapp.com"}:options);
export const auth=getAuth(app);export const db=getFirestore(app);export const storage=getStorage(app);
import {getFunctions,connectFunctionsEmulator} from "firebase/functions";
export const functions=getFunctions(app,"us-central1");

if(emulator){connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8080);connectFunctionsEmulator(functions,'127.0.0.1',5001);}
