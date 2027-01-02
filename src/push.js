import {getMessaging,getToken,isSupported} from 'firebase/messaging';
import {call} from './services';
import {firebaseContext} from './firebase';
import {sessionContextForPath} from './accessRoutes';
// Push web real via FCM: exige VITE_FIREBASE_VAPID_KEY (Console Firebase > Cloud Messaging).
export async function enablePush(){
  const vapidKey=import.meta.env.VITE_FIREBASE_VAPID_KEY;
  if(!vapidKey)return {ok:false,mensagem:'Push ainda não configurado pela plataforma (chave VAPID pendente).'};
  if(!('Notification'in window)||!(await isSupported().catch(()=>false)))return {ok:false,mensagem:'Este navegador não suporta notificações push.'};
  const permission=await Notification.requestPermission();
  if(permission!=='granted')return {ok:false,mensagem:'Permissão de notificação não concedida.'};
  const app=firebaseContext(sessionContextForPath(location.pathname)).app;
  const registration=await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const token=await getToken(getMessaging(app),{vapidKey,serviceWorkerRegistration:registration});
  if(!token)return {ok:false,mensagem:'Não foi possível gerar o token de notificação.'};
  await call('registrarPushToken',{token,tipo:'fcm'});
  return {ok:true,mensagem:'Notificações ativadas neste aparelho.'};
}
