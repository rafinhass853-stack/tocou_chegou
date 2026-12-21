import {initializeApp} from "firebase/app";import {getAuth} from "firebase/auth";import {getFirestore} from "firebase/firestore";import {getStorage} from "firebase/storage";
const app=initializeApp({apiKey:"AIzaSyDWUUPZNWc6yRvC6YRcPDvUacB5rQ8wu5g",authDomain:"tocouchegou.firebaseapp.com",projectId:"tocouchegou",storageBucket:"tocouchegou.firebasestorage.app",messagingSenderId:"785146905284",appId:"1:785146905284:web:0e05b6ab97eebc38be7f91"});
export const auth=getAuth(app);export const db=getFirestore(app);export const storage=getStorage(app);
