importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging-compat.js');
firebase.initializeApp({apiKey:'AIzaSyDWUUPZNWc6yRvC6YRcPDvUacB5rQ8wu5g',authDomain:'tocouchegou.firebaseapp.com',projectId:'tocouchegou',storageBucket:'tocouchegou.firebasestorage.app',messagingSenderId:'785146905284',appId:'1:785146905284:web:0e05b6ab97eebc38be7f91'});
const messaging=firebase.messaging();
messaging.onBackgroundMessage(payload=>{
  const title=payload.notification?.title||'Tocou, Chegou';
  self.registration.showNotification(title,{body:payload.notification?.body||'',icon:'/icons/icon.svg',data:{url:payload.fcmOptions?.link||'/'}});
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow(e.notification.data?.url||'/'))});
