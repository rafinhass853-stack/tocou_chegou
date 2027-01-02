import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,Pressable,ScrollView,StyleSheet,ActivityIndicator,AppState,Platform,SafeAreaView,Alert} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {initializeApp} from 'firebase/app';
import {initializeAuth,getReactNativePersistence,onAuthStateChanged,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {courierLoginIdentifier,normalizePhoneBR} from './credentials';
import {getFirestore,doc,onSnapshot,collection,query,where,limit,orderBy} from 'firebase/firestore';
import {getFunctions,httpsCallable} from 'firebase/functions';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
Notifications.setNotificationHandler({handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:true,shouldSetBadge:false})});

const app=initializeApp({apiKey:"AIzaSyDWUUPZNWc6yRvC6YRcPDvUacB5rQ8wu5g",authDomain:"tocouchegou.firebaseapp.com",projectId:"tocouchegou",storageBucket:"tocouchegou.firebasestorage.app",messagingSenderId:"785146905284",appId:"1:785146905284:web:0e05b6ab97eebc38be7f91"});
const auth=initializeAuth(app,{persistence:getReactNativePersistence(AsyncStorage)}),db=getFirestore(app),functions=getFunctions(app,'us-central1');
const call=async(n,d={})=>(await httpsCallable(functions,n)(d)).data;
const money=n=>'R$ '+((Number(n)||0)/100).toFixed(2).replace('.',',');
const labels={aceita:'Aceita',coletada:'Coletada',em_transporte:'Em transporte',entregue:'Entregue',cancelada:'Cancelada'};
const colors={nav:'#101D33',bg:'#F5F7FA',yellow:'#F5C400',ink:'#182339',muted:'#607089',line:'#E1E6ED',green:'#14734C'};
function Button({title,onPress,secondary=false,disabled=false}){return <Pressable disabled={disabled} onPress={onPress} style={[styles.button,secondary&&styles.secondary,disabled&&{opacity:.5}]}><Text style={styles.buttonText}>{title}</Text></Pressable>}
function Card({children}){return <View style={styles.card}>{children}</View>}
function Message({value}){return value?<Text accessibilityRole="alert" style={styles.message}>{value}</Text>:null}
function useSession(){
  const [state,set]=useState({loading:true});
  useEffect(()=>{let unsubProfile=()=>{};let gen=0;const unsub=onAuthStateChanged(auth,user=>{unsubProfile();const g=++gen;if(!user){set({loading:false,user:null});return}set({loading:true,user});unsubProfile=onSnapshot(doc(db,'acessos',user.uid),async s=>{if(g!==gen)return;const access=s.data();try{if(access?.senhaRedefinidaEmSeg!=null){const token=await user.getIdTokenResult();if(g!==gen)return;if(Date.parse(token.authTime)/1000<access.senhaRedefinidaEmSeg){set({loading:false,user,access:null});return}}if(g===gen)set({loading:false,user,access})}catch(e){if(g===gen)set({loading:false,user,error:e.message})}},e=>{if(g===gen)set({loading:false,user,error:e.message})})});return()=>{gen++;unsubProfile();unsub()}},[]);return state;
}
function useList(name,field,value,enabled=true){
  const [state,set]=useState({items:[],loading:true,error:''});
  useEffect(()=>{set({items:[],loading:true,error:''});if(!enabled)return;const rules=[];if(field)rules.push(where(field,'==',value));rules.push(orderBy('criadoEm','desc'),limit(100));return onSnapshot(query(collection(db,name),...rules),s=>set({items:s.docs.map(d=>({...d.data(),id:d.id})),loading:false,error:''}),e=>set({items:[],loading:false,error:e.message}))},[name,field,value,enabled]);return state;
}
function Login(){
  const [telefone,setTelefone]=useState(''),[password,setPassword]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  async function entrar(){
    if(busy)return;setBusy(true);setMsg('');
    try{
      const identifier=await courierLoginIdentifier(telefone);
      try{await signInWithEmailAndPassword(auth,identifier,password)}
      catch(e){
        // Conta antiga por e-mail: servidor migra p/ telefone (resposta
        // genérica, sem enumerar) e tenta de novo com a mesma senha.
        if(!normalizePhoneBR(telefone))throw e;
        await call('prepararLoginMotoboy',{telefone}).catch(()=>{});
        await signInWithEmailAndPassword(auth,identifier,password);
      }
    }catch(e){setMsg('Telefone ou senha não conferem. Confira e tente de novo, ou peça nova senha à administração/loja.')}
    finally{setBusy(false)}
  }
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.login}><View style={styles.brandmark}><Text style={styles.brandmarkText}>TC</Text></View><Text style={styles.heading}>Tocou, Chegou</Text><Text style={styles.muted}>Aplicativo do entregador. Entre com seu telefone e senha.</Text><Card><Text style={styles.label}>Telefone (com DDD)</Text><TextInput style={styles.input} autoCapitalize="none" keyboardType="phone-pad" autoComplete="tel" value={telefone} onChangeText={setTelefone} placeholder="(16) 99999-9999"/><Text style={styles.label}>Senha</Text><TextInput style={styles.input} secureTextEntry value={password} onChangeText={setPassword} placeholder="Sua senha"/><Message value={msg}/><Button title={busy?'Aguarde…':'Entrar'} disabled={busy||!telefone||!password} onPress={entrar}/></Card><Text style={styles.muted}>Primeiro acesso ou esqueceu a senha? Solicite à administração ou à sua loja.</Text></ScrollView></SafeAreaView>
}
async function registerPush(onMessage){
  try{
    if(!Device.isDevice){onMessage?.('Push só funciona em aparelho real.');return}
    if(Platform.OS==='android')await Notifications.setNotificationChannelAsync('entregas',{name:'Entregas',importance:Notifications.AndroidImportance.HIGH,vibrationPattern:[0,250,250,250]});
    let perm=await Notifications.getPermissionsAsync();
    if(perm.status!=='granted')perm=await Notifications.requestPermissionsAsync();
    if(perm.status!=='granted'){onMessage?.('Notificações não autorizadas neste aparelho.');return}
    const projectId=Constants.expoConfig?.extra?.eas?.projectId;
    if(!projectId||projectId.startsWith('SUBSTITUIR')){onMessage?.('Push do app ainda não configurado (projectId EAS pendente).');return}
    const token=(await Notifications.getExpoPushTokenAsync({projectId})).data;
    await call('registrarPushToken',{token,tipo:'expo'});
  }catch(e){onMessage?.('Não foi possível ativar notificações: '+(e.message||'erro desconhecido'))}
}
function Courier({user,access}){const proprio=access.papel==='motoboy_proprio';
  const [tab,setTab]=useState('Início'),[online,setOnline]=useState(false),[sharing,setSharing]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[rejected,setRejected]=useState([]),[proof,setProof]=useState('');
  const presenceRef=useRef({online:false,sharing:false,position:null}),watchRef=useRef(null),heartbeat=useRef(null),generation=useRef(0);
  const offers=useList('ofertas','','',online&&!proprio),deliveries=useList('entregasMotoboy','motoboyUid',user.uid),ledger=useList('lancamentos','motoboyUid',user.uid,!proprio);
  const current=deliveries.items.find(x=>['aceita','coletada','em_transporte'].includes(x.status));
  async function run(fn){if(busy)return;setBusy(true);setMessage('');try{return await fn()}catch(e){setMessage(e.message||'Não foi possível concluir.');return undefined}finally{setBusy(false)}}
  const stopLocal=()=>{generation.current++;clearInterval(heartbeat.current);heartbeat.current=null;watchRef.current?.remove();watchRef.current=null;presenceRef.current={online:false,sharing:false,position:null}};
  async function offline(){stopLocal();setOnline(false);setSharing(false);try{await call('atualizarPresenca',{online:false})}catch(e){setMessage('Disponibilidade local encerrada. O servidor expirará a presença em até 2 minutos.')}}
  async function publish(){const p=presenceRef.current;if(!p.online)return;await call('atualizarPresenca',{online:true,compartilhar:p.sharing&&!!p.position,...(p.position||{})})}
  async function goOnline(){await run(async()=>{
    if(AppState.currentState!=='active')return;
    stopLocal();presenceRef.current.online=true;
    try{await publish();if(!presenceRef.current.online)return;setOnline(true);heartbeat.current=setInterval(()=>publish().catch(()=>setMessage('Não foi possível confirmar a presença. Verifique a conexão.')),35000)}
    catch(e){stopLocal();setOnline(false);throw e}
  })}
  async function share(){
    if(!online)return;
    if(sharing){watchRef.current?.remove();watchRef.current=null;presenceRef.current.sharing=false;presenceRef.current.position=null;setSharing(false);
      // Opting out of location must keep the courier online, only removing the position.
      await run(async()=>{await call('atualizarPresenca',{online:true,compartilhar:false})});return}
    await run(async()=>{
      const gen=generation.current;const perm=await Location.requestForegroundPermissionsAsync();
      if(perm.status!=='granted'){setMessage('Permissão não concedida. Você pode permanecer online sem compartilhar posição.');return}
      if(gen!==generation.current||!presenceRef.current.online)return;
      const sub=await Location.watchPositionAsync({accuracy:Location.Accuracy.Balanced,timeInterval:30000,distanceInterval:100},p=>{
        if(gen!==generation.current||!presenceRef.current.online||!presenceRef.current.sharing)return;
        presenceRef.current.position={lat:p.coords.latitude,lng:p.coords.longitude}
      });
      if(gen!==generation.current||!presenceRef.current.online){sub.remove();return}
      watchRef.current=sub;presenceRef.current.sharing=true;setSharing(true);
    })
  }
  useEffect(()=>{registerPush(setMessage)},[]);
  useEffect(()=>{const sub=AppState.addEventListener('change',s=>{if(s!=='active'&&presenceRef.current.online)offline()});return()=>{sub.remove();stopLocal()}},[]);
  const leave=async()=>{await offline();try{await call('removerPushToken',{})}catch{}await signOut(auth)};
  const activeState=deliveries.loading?'Carregando…':deliveries.error?'Erro ao carregar entregas.':current?'Entrega em andamento':'Sem entrega em andamento';
  return <SafeAreaView style={styles.safe}><View style={styles.header}><View><Text style={styles.headerTitle}>Tocou, Chegou</Text><Text style={styles.headerSub}>{access.nome}</Text></View><Pressable onPress={leave}><Text style={styles.headerSub}>Sair</Text></Pressable></View><ScrollView contentContainerStyle={styles.content}>
    <Message value={message}/>
    {tab==='Início'&&<><Text style={styles.heading}>Sua operação</Text><Card><Text style={styles.title}>{online?'Disponível':'Indisponível'}</Text><Text style={styles.muted}>A disponibilidade é encerrada ao sair do aplicativo. Use os controles apenas quando estiver parado.</Text><Button disabled={busy} title={online?'Ficar offline':'Ficar online'} onPress={online?offline:goOnline}/>{online&&<><Text style={styles.muted}>{sharing?'Posição aproximada compartilhada com a administração.':'Compartilhamento de posição é opcional.'}</Text><Button secondary disabled={busy} title={sharing?'Parar de compartilhar':'Compartilhar posição'} onPress={share}/></>}</Card><Card><Text style={styles.title}>{activeState}</Text><Button secondary title={current?'Abrir entrega':proprio?'Ver entregas':'Ver ofertas'} onPress={()=>setTab(current||proprio?'Entrega':'Ofertas')}/></Card></>}
    {tab==='Ofertas'&&<><Text style={styles.heading}>Ofertas</Text><Text style={styles.muted}>{online?'Ofertas disponíveis para entregadores habilitados.':'Ative a disponibilidade na tela Início.'}</Text>{online&&(offers.loading?<ActivityIndicator/>:<Message value={offers.error}/>)}{online&&!offers.loading&&!offers.error&&!offers.items.filter(o=>!rejected.includes(o.id)).length&&<Card><Text style={styles.muted}>Nenhuma oferta disponível.</Text></Card>}{online&&offers.items.filter(x=>!rejected.includes(x.id)).map(o=><Card key={o.id}><Text style={styles.title}>{o.estabelecimentoNome}</Text><Text style={styles.muted}>{o.cidade} · {(o.distanciaMetros/1000).toFixed(1)} km · {o.paradas} parada(s) · {o.totalVolumes||o.paradas} volume(s)</Text><Text style={styles.muted}>Você recebe</Text><Text style={styles.amount}>{money(o.repasseCentavos)}</Text><Button disabled={busy||!!current} title="Aceitar oferta" onPress={()=>run(async()=>{await call('aceitarEntrega',{id:o.id});setTab('Entrega')})}/><Button secondary title="Recusar nesta sessão" onPress={()=>setRejected(x=>[...x,o.id])}/></Card>)}</>}
    {tab==='Entrega'&&<><Text style={styles.heading}>Entrega atual</Text>{deliveries.loading?<ActivityIndicator/>:deliveries.error?<Message value={deliveries.error}/>:!current?<Card><Text style={styles.muted}>Nenhuma entrega em andamento.</Text></Card>:<Card><Text style={styles.title}>{labels[current.status]}</Text><Text style={styles.label}>Coleta</Text><Text>{current.coleta}</Text><Text style={styles.label}>Destinos</Text>{current.destinos?.map((x,i)=><View key={i}><Text>{i+1}. {x}</Text><Text style={styles.muted}>{current.volumesPorDestino?.[i]?.quantidade||1} volume(s){current.volumesPorDestino?.[i]?.descricao?' · '+current.volumesPorDestino[i].descricao:''}</Text></View>)}<Text style={styles.muted}>{current.observacoes||'Sem observações.'}</Text>{!proprio&&<><Text style={styles.label}>Você recebe</Text><Text style={styles.amount}>{money(current.repasseCentavos)}</Text></>}{proprio&&<Text style={styles.muted}>Entrega própria da loja: valor combinado diretamente com o restaurante.</Text>}{current.status==='em_transporte'&&<><Text style={styles.label}>PIN de entrega do cliente</Text><TextInput style={styles.input} value={proof} onChangeText={setProof} placeholder="PIN do cliente (6 dígitos; antigos: 4)" keyboardType="number-pad" maxLength={6}/></>}<Button title={current.status==='aceita'?'Confirmar coleta':current.status==='coletada'?'Iniciar transporte':'Confirmar entrega'} disabled={busy||(current.status==='em_transporte'&&current.pedidoId&&!/^\d{4,6}$/.test(proof.trim()))} onPress={()=>Alert.alert('Confirmar atualização?','Confirme apenas o status que realmente ocorreu.',[{text:'Voltar',style:'cancel'},{text:'Confirmar',onPress:()=>run(async()=>{await call('avancarEntrega',{id:current.id,status:{aceita:'coletada',coletada:'em_transporte',em_transporte:'entregue'}[current.status],comprovacao:proof,codigoEntrega:/^\d{4,6}$/.test(proof.trim())?proof.trim():''});setProof('')})}])}/></Card>}</>}
    {tab==='Histórico'&&<><Text style={styles.heading}>Histórico</Text>{!proprio&&<Card><Text style={styles.title}>Repasses registrados</Text><Text style={styles.amount}>{ledger.loading||ledger.error?'—':money(ledger.items.filter(x=>x.tipo==='repasse_a_pagar').reduce((sum,x)=>sum+x.valorCentavos,0))}</Text><Text style={styles.muted}>Até 100 lançamentos. Não representa pagamento efetuado.</Text></Card>}<Message value={deliveries.error||(!proprio&&ledger.error)}/>{deliveries.items.filter(x=>['entregue','cancelada'].includes(x.status)).map(r=><Card key={r.id}><Text style={styles.title}>{r.estabelecimentoNome}</Text><Text style={styles.muted}>{labels[r.status]} · #{r.id.slice(-8)}</Text>{!proprio&&<Text>Você recebe: {money(r.repasseCentavos)}</Text>}</Card>)}</>}
    {tab==='Perfil'&&<><Text style={styles.heading}>Meu perfil</Text><Card><Text style={styles.title}>{access.nome}</Text><Text>Login por telefone</Text><Text style={styles.muted}>Acesso vinculado. Solicite à administração alterações de cadastro.</Text><Button secondary title="Sair com segurança" onPress={leave}/></Card></>}
  </ScrollView><View style={styles.tabs}>{(proprio?['Início','Entrega','Histórico','Perfil']:['Início','Ofertas','Entrega','Histórico','Perfil']).map(t=><Pressable accessibilityRole="tab" accessibilityState={{selected:t===tab}} key={t} onPress={()=>setTab(t)} style={[styles.tab,t===tab&&styles.tabActive]}><Text style={[styles.tabText,t===tab&&{color:colors.ink,fontWeight:'800'}]}>{t}</Text></Pressable>)}</View></SafeAreaView>
}
export default function App(){
  const s=useSession();if(s.loading)return <SafeAreaView style={styles.center}><ActivityIndicator/></SafeAreaView>;
  if(!s.user)return <Login/>;
  if(!['motoboy','motoboy_proprio'].includes(s.access?.papel)||s.access?.ativo!==true)return <SafeAreaView style={styles.center}><Card><Text style={styles.title}>Acesso não habilitado</Text><Text style={styles.muted}>Solicite à administração o vínculo de sua conta de motoboy.</Text><Button title="Sair" onPress={()=>signOut(auth)}/></Card></SafeAreaView>;
  return <Courier key={s.user.uid} user={s.user} access={s.access}/>;
}
const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:colors.bg},center:{flex:1,justifyContent:'center',padding:20,backgroundColor:colors.bg},login:{padding:28,paddingTop:56,gap:18},brandmark:{width:56,height:56,borderRadius:16,backgroundColor:colors.yellow,alignItems:'center',justifyContent:'center'},brandmarkText:{fontWeight:'900',fontSize:22,color:colors.nav},header:{backgroundColor:colors.nav,padding:18,paddingTop:26,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},headerTitle:{color:'#fff',fontSize:19,fontWeight:'800'},headerSub:{color:'#BAC8DB',fontSize:13,marginTop:4},heading:{fontSize:28,fontWeight:'800',color:colors.ink},title:{fontSize:18,fontWeight:'700',color:colors.ink},muted:{color:colors.muted,lineHeight:21},label:{fontWeight:'650',color:colors.ink},content:{padding:18,gap:14,paddingBottom:32},card:{backgroundColor:'#fff',borderRadius:14,borderColor:colors.line,borderWidth:1,padding:18,gap:12},input:{borderColor:colors.line,borderWidth:1,borderRadius:9,padding:12,backgroundColor:'#fff',color:colors.ink},button:{backgroundColor:colors.yellow,padding:14,borderRadius:10,alignItems:'center',minHeight:48,justifyContent:'center'},secondary:{backgroundColor:'#F1F4F8',borderWidth:1,borderColor:colors.line},buttonText:{fontWeight:'700',color:colors.nav},amount:{fontSize:25,fontWeight:'800',color:colors.green},message:{backgroundColor:'#FFF2E1',padding:12,borderRadius:9,color:'#874900',lineHeight:20},tabs:{flexDirection:'row',backgroundColor:'#fff',borderTopColor:colors.line,borderTopWidth:1,paddingBottom:8},tab:{flex:1,alignItems:'center',paddingVertical:15},tabActive:{borderTopWidth:3,borderTopColor:colors.yellow},tabText:{fontSize:11,color:colors.muted}
});
