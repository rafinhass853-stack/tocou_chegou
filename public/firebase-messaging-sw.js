importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging-compat.js');
firebase.initializeApp({apiKey:'AIzaSyDWUUPZNWc6yRvC6YRcPDvUacB5rQ8wu5g',authDomain:'tocouchegou.firebaseapp.com',projectId:'tocouchegou',storageBucket:'tocouchegou.firebasestorage.app',messagingSenderId:'785146905284',appId:'1:785146905284:web:0e05b6ab97eebc38be7f91'});
const messaging=firebase.messaging();
messaging.onBackgroundMessage(payload=>{
  const title=payload.notification?.title||'Tocou, Chegou';
  self.registration.showNotification(title,{body:payload.notification?.body||'',icon:'/icons/icon.svg',data:{url:payload.fcmOptions?.link||'/'}});
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow(e.notification.data?.url||'/'))});

// PWA motoboy no mesmo SW do push (escopo unico).
const CACHE='tocou-v2';
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['/motoboy','/manifest.webmanifest','/icons/icon.svg'])).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;e.respondWith(fetch(e.request).then(r=>{const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));return r}).catch(()=>caches.match(e.request)))});
