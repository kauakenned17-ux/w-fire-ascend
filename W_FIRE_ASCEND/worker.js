import { DurableObject } from "cloudflare:workers";

const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization"};

const AUTH_ITERATIONS=100000, SESSION_MS=30*24*60*60*1000;
const authJson=(data,status=200)=>Response.json(data,{status,headers:CORS});
const hexOf=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
const bytesHex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const randomHex=n=>{const b=new Uint8Array(n);crypto.getRandomValues(b);return bytesHex(b);};
async function shaHex(value){return hexOf(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));}
async function derivePassword(password,saltHex){
 const salt=Uint8Array.from(saltHex.match(/.{2}/g)||[],x=>parseInt(x,16));
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
 return hexOf(await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:AUTH_ITERATIONS,hash:"SHA-256"},key,256));
}
async function safeEqual(a,b){
 const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(a))),crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(b)))]);
 return crypto.subtle.timingSafeEqual(x,y);
}
async function issueAuthSession(db,user){
 const token=randomHex(32),now=Date.now(),expires=now+SESSION_MS;
 await db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)").bind(await shaHex(token),user.id,expires,now).run();
 return {token,expiresAt:expires,user:{id:user.id,username:user.username,role:user.role},profile:JSON.parse(user.profile_json||"{}")};
}
async function authUser(request,db){
 const header=request.headers.get("Authorization")||"",token=header.startsWith("Bearer ")?header.slice(7):"";
 if(!token||token.length>200)return null;
 const hash=await shaHex(token),row=await db.prepare("SELECT s.expires_at,u.id,u.username,u.role,u.profile_json FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?").bind(hash).first();
 if(!row)return null;
 if(row.expires_at<Date.now()){await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(hash).run();return null;}
 return {id:row.id,username:row.username,role:row.role,profile:JSON.parse(row.profile_json||"{}"),tokenHash:hash};
}
async function authBody(request){
 const raw=await request.text();if(raw.length>60000)throw new Error("Dados muito grandes.");
 try{return JSON.parse(raw||"{}");}catch{return null;}
}
async function authRateLimit(request,db,route,max=8,windowMs=900000){
 const ip=request.headers.get("CF-Connecting-IP")||"unknown";
 const key="rate:"+route+":"+await shaHex(ip);
 const now=Date.now(),resetValue=now+":1";
 const row=await db.prepare("INSERT INTO auth_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN CAST(substr(auth_meta.value,1,instr(auth_meta.value,':')-1) AS INTEGER)<? THEN ? ELSE substr(auth_meta.value,1,instr(auth_meta.value,':')-1)||':'||(CAST(substr(auth_meta.value,instr(auth_meta.value,':')+1) AS INTEGER)+1) END RETURNING value")
  .bind(key,resetValue,now-windowMs,resetValue).first();
 const count=Number(String(row?.value||"0:0").split(":")[1]||0);
 return count<=max;
}
const CASE_SKINS=[
 {id:"karambit_ember",weapon:"karambit",rarity:"common"},
 {id:"pulse_icewire",weapon:"pulse",rarity:"common"},
 {id:"hex_sandstorm",weapon:"hex",rarity:"common"},
 {id:"zip_nightgrid",weapon:"zip",rarity:"common"},
 {id:"breach_rustline",weapon:"breach",rarity:"common"},
 {id:"wasp_venom",weapon:"wasp",rarity:"rare"},
 {id:"bal9_crimson",weapon:"bal9",rarity:"rare"},
 {id:"sting_blueprint",weapon:"sting",rarity:"rare"},
 {id:"ar_forestops",weapon:"ar",rarity:"rare"},
 {id:"scatter_copper",weapon:"scatter",rarity:"rare"},
 {id:"dmr_void",weapon:"dmr",rarity:"epic"},
 {id:"burst_solar",weapon:"burst",rarity:"epic"},
 {id:"bolt_frostbite",weapon:"bolt",rarity:"epic"},
 {id:"storm_dragon",weapon:"storm",rarity:"legendary"},
 {id:"hawk_aurora",weapon:"hawk",rarity:"legendary"}
];
function secureRandomInt(max){
 const range=0x100000000,limit=Math.floor(range/max)*max;
 const b=new Uint32Array(1);let n;do{crypto.getRandomValues(b);n=b[0];}while(n>=limit);
 return n%max;
}
function chooseCaseSkin(){
 const roll=secureRandomInt(10000),rarity=roll<5500?"common":roll<8300?"rare":roll<9600?"epic":"legendary";
 const pool=CASE_SKINS.filter(x=>x.rarity===rarity);
 return pool[secureRandomInt(pool.length)];
}


const SHOP_PRICES={skin:[0,200,300,400,800,500,300,600],fx:[0,250,400],title:[0,150,300,500,1000],icon:[0,100,150,250,300,400]};
async function readAccountProfile(db,userId){
 const row=await db.prepare("SELECT profile_json FROM users WHERE id=?").bind(userId).first();
 if(!row)return null;let profile={};try{profile=JSON.parse(row.profile_json||"{}");}catch(e){return null;}
 return{row,profile};
}
async function writeAccountProfile(db,userId,row,profile){
 const result=await db.prepare("UPDATE users SET profile_json=? WHERE id=? AND profile_json=?").bind(JSON.stringify(profile),userId,row.profile_json).run();
 return result.meta?.changes>0;
}

async function handleAuth(request,env,url){
 const db=env.ACCOUNTS_DB;if(!db)return authJson({error:"Banco de contas indisponível."},503);
 const route=url.pathname,method=request.method;
 if(["/auth/register","/auth/login","/auth/recover"].includes(route)&&method==="POST"){
  const allowed=await authRateLimit(request,db,route);
  if(!allowed)return authJson({error:"Muitas tentativas. Aguarde 15 minutos e tente novamente."},429);
 }
 if(route==="/auth/register"&&method==="POST"){
  const b=await authBody(request);if(!b)return authJson({error:"Dados inválidos."},400);
  const username=String(b.username||"").trim().toLowerCase(),password=String(b.password||"");
  if(!/^[a-z0-9_]{3,20}$/.test(username))return authJson({error:"Use um nome de usuário de 3 a 20 caracteres (letras, números e _)."},400);
  if(password.length<8||password.length>128)return authJson({error:"A senha precisa ter entre 8 e 128 caracteres."},400);
  const id=crypto.randomUUID(),salt=randomHex(16),recoverySalt=randomHex(16),recoveryCode=randomHex(16),now=Date.now();
  const [passwordHash,recoveryHash]=await Promise.all([derivePassword(password,salt),derivePassword(recoveryCode,recoverySalt)]);
  const defaultProfile={name:username,xp:0,coins:100,kills:0,deaths:0,assists:0,hs:0,matches:0,wins:0,rank:1000,loadout:{pri:"ar",sec:"pulse"},camo:"none",owned:{skin:[0],fx:[0],title:[0],icon:[0]},eq:{skin:0,fx:0,title:0,icon:0},daily:{day:"",k:0,w:0,h:0,done:[]},weekly:{wk:"",k:0,m:0,done:[]},tut:false};
  const profile=defaultProfile;
  const profileJson=JSON.stringify(profile);if(profileJson.length>45000)return authJson({error:"Perfil excede o limite permitido."},413);
  try{await db.prepare("INSERT INTO users(id,username,password_salt,password_hash,recovery_salt,recovery_hash,role,profile_json,created_at) VALUES(?,?,?,?,?,?,'player',?,?)").bind(id,username,salt,passwordHash,recoverySalt,recoveryHash,profileJson,now).run();}
  catch(e){return authJson({error:"Esse nome de usuário já está em uso."},409);}
  const session=await issueAuthSession(db,{id,username,role:"player",profile_json:JSON.stringify(profile)});
  return authJson({...session,recoveryCode},201);
 }
 if(route==="/auth/login"&&method==="POST"){
  const b=await authBody(request);if(!b)return authJson({error:"Dados inválidos."},400);
  const username=String(b.username||"").trim().toLowerCase(),password=String(b.password||"");
  const user=await db.prepare("SELECT * FROM users WHERE username=?").bind(username).first();
  if(!user||!(await safeEqual(await derivePassword(password,user.password_salt),user.password_hash)))return authJson({error:"Usuário ou senha incorretos."},401);
  return authJson(await issueAuthSession(db,user));
 }
 if(route==="/auth/recover"&&method==="POST"){
  const b=await authBody(request);if(!b)return authJson({error:"Dados inválidos."},400);
  const username=String(b.username||"").trim().toLowerCase(),code=String(b.recoveryCode||"").trim().toLowerCase(),password=String(b.newPassword||"");
  if(password.length<8||password.length>128)return authJson({error:"A nova senha precisa ter entre 8 e 128 caracteres."},400);
  const user=await db.prepare("SELECT * FROM users WHERE username=?").bind(username).first();
  if(!user||!(await safeEqual(await derivePassword(code,user.recovery_salt),user.recovery_hash)))return authJson({error:"Nome de usuário ou código de recuperação incorreto."},401);
  const salt=randomHex(16),hash=await derivePassword(password,salt);
  await db.prepare("UPDATE users SET password_salt=?,password_hash=? WHERE id=?").bind(salt,hash,user.id).run();
  await db.prepare("DELETE FROM sessions WHERE user_id=?").bind(user.id).run();
  const updated={...user,password_salt:salt,password_hash:hash};
  return authJson(await issueAuthSession(db,updated));
 }
 if(route==="/auth/me"&&method==="GET"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Sessão inválida ou expirada."},401);
  return authJson({user:{id:user.id,username:user.username,role:user.role},profile:user.profile});
 }
 if(route==="/auth/case/open"&&method==="POST"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Entre na sua conta para abrir caixas com inventário sincronizado."},401);
  const skin=chooseCaseSkin();
  for(let attempt=0;attempt<4;attempt++){
   const row=await db.prepare("SELECT profile_json FROM users WHERE id=?").bind(user.id).first();
   if(!row)return authJson({error:"Conta não encontrada."},404);
   let profile={};try{profile=JSON.parse(row.profile_json||"{}");}catch(e){return authJson({error:"Perfil inválido no servidor."},500);}
   const coins=Math.max(0,Math.floor(Number(profile.coins)||0));
   if(coins<100)return authJson({error:"Você precisa de 100 W-COINS para abrir a caixa."},409);
   if(!Array.isArray(profile.weaponSkins))profile.weaponSkins=[];
   if(!profile.weaponSkinEquipped||typeof profile.weaponSkinEquipped!=="object")profile.weaponSkinEquipped={};
   const duplicate=profile.weaponSkins.includes(skin.id);
   profile.coins=coins-100+(duplicate?60:0);
   if(!duplicate){profile.weaponSkins.push(skin.id);profile.weaponSkinEquipped[skin.weapon]=skin.id;}
   delete profile.pendingWeaponCaseReward;
   const updated=await db.prepare("UPDATE users SET profile_json=? WHERE id=? AND profile_json=?")
    .bind(JSON.stringify(profile),user.id,row.profile_json).run();
   if(updated.meta?.changes>0)return authJson({ok:true,skinId:skin.id,duplicate,refund:duplicate?60:0,profile});
  }
  return authJson({error:"Não foi possível concluir a abertura. Tente novamente."},409);
 }
 if(route==="/auth/case/equip"&&method==="POST"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Entre na sua conta para equipar a skin."},401);
  const b=await authBody(request),skin=CASE_SKINS.find(x=>x.id===String(b?.skinId||""));
  if(!skin)return authJson({error:"Skin inválida."},400);
  for(let attempt=0;attempt<5;attempt++){
   const saved=await readAccountProfile(db,user.id);if(!saved)return authJson({error:"Perfil não encontrado."},404);
   const {row,profile}=saved;
   if(!Array.isArray(profile.weaponSkins)||!profile.weaponSkins.includes(skin.id))return authJson({error:"Essa skin não pertence ao seu inventário."},403);
   profile.weaponSkinEquipped=profile.weaponSkinEquipped&&typeof profile.weaponSkinEquipped==="object"?profile.weaponSkinEquipped:{};
   profile.weaponSkinEquipped[skin.weapon]=skin.id;
   if(await writeAccountProfile(db,user.id,row,profile))return authJson({ok:true,profile});
  }
  return authJson({error:"Não foi possível equipar a skin. Tente novamente."},409);
 }
 if(route==="/auth/case/recover"&&method==="POST"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Sessão inválida."},401);
  const row=await db.prepare("SELECT profile_json FROM users WHERE id=?").bind(user.id).first();
  let profile={};try{profile=JSON.parse(row?.profile_json||"{}");}catch(e){}
  const pending=CASE_SKINS.find(x=>x.id===profile.pendingWeaponCaseReward);
  if(!pending)return authJson({ok:true,recovered:false,profile});
  if(!Array.isArray(profile.weaponSkins))profile.weaponSkins=[];
  if(!profile.weaponSkinEquipped||typeof profile.weaponSkinEquipped!=="object")profile.weaponSkinEquipped={};
  const duplicate=profile.weaponSkins.includes(pending.id);
  if(duplicate)profile.coins=Math.max(0,Number(profile.coins)||0)+60;
  else{profile.weaponSkins.push(pending.id);profile.weaponSkinEquipped[pending.weapon]=pending.id;}
  delete profile.pendingWeaponCaseReward;
  const saved=await db.prepare("UPDATE users SET profile_json=? WHERE id=? AND profile_json=?").bind(JSON.stringify(profile),user.id,row.profile_json).run();
  if(!(saved.meta?.changes>0))return authJson({error:"Não foi possível recuperar a recompensa."},409);
  return authJson({ok:true,recovered:true,duplicate,profile});
 }
 if(route==="/auth/shop/buy"&&method==="POST"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Entre na sua conta para comprar e sincronizar cosméticos."},401);
  const b=await authBody(request);if(!b)return authJson({error:"Compra inválida."},400);
  const category=String(b.category||""),index=Number(b.index),prices=SHOP_PRICES[category];
  if(!prices||!Number.isInteger(index)||index<0||index>=prices.length)return authJson({error:"Item cosmético inválido."},400);
  for(let attempt=0;attempt<5;attempt++){
   const saved=await readAccountProfile(db,user.id);if(!saved)return authJson({error:"Perfil não encontrado."},404);
   const {row,profile}=saved;profile.owned=profile.owned&&typeof profile.owned==="object"?profile.owned:{};
   profile.eq=profile.eq&&typeof profile.eq==="object"?profile.eq:{};
   profile.owned[category]=Array.isArray(profile.owned[category])?profile.owned[category]:[0];
   if(profile.owned[category].includes(index))return authJson({ok:true,alreadyOwned:true,profile});
   const price=prices[index],coins=Math.max(0,Math.floor(Number(profile.coins)||0));
   if(coins<price)return authJson({error:"W-COINS insuficientes."},409);
   profile.coins=coins-price;profile.owned[category]=[...profile.owned[category],index];profile.eq[category]=index;
   if(await writeAccountProfile(db,user.id,row,profile))return authJson({ok:true,alreadyOwned:false,price,profile});
  }
  return authJson({error:"Compra concorrente. Tente novamente."},409);
 }
 if(route==="/auth/shop/equip"&&method==="POST"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Entre na sua conta para equipar cosméticos."},401);
  const b=await authBody(request);if(!b)return authJson({error:"Seleção inválida."},400);
  const category=String(b.category||""),index=Number(b.index),prices=SHOP_PRICES[category];
  if(!prices||!Number.isInteger(index)||index<0||index>=prices.length)return authJson({error:"Item cosmético inválido."},400);
  for(let attempt=0;attempt<5;attempt++){
   const saved=await readAccountProfile(db,user.id);if(!saved)return authJson({error:"Perfil não encontrado."},404);
   const {row,profile}=saved;const owned=profile.owned?.[category];
   if(!Array.isArray(owned)||!owned.includes(index))return authJson({error:"Esse item ainda não foi desbloqueado."},403);
   profile.eq=profile.eq&&typeof profile.eq==="object"?profile.eq:{};profile.eq[category]=index;
   if(await writeAccountProfile(db,user.id,row,profile))return authJson({ok:true,profile});
  }
  return authJson({error:"Não foi possível equipar o item. Tente novamente."},409);
 }
 if(route==="/auth/profile"&&method==="POST"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Entre na sua conta novamente."},401);
  const b=await authBody(request);if(!b||!b.profile||typeof b.profile!=="object"||Array.isArray(b.profile))return authJson({error:"Perfil inválido."},400);
  const incoming=b.profile;
  // Campos econômicos, inventário e progressão são atualizados somente por rotas server-side.
  const protectedKeys=["coins","ascendCoins","weaponSkins","weaponSkinEquipped","pendingWeaponCaseReward","serverMatchRewards","caseRequests","owned","eq","daily","weekly","xp","rank","wins","matches","kills","deaths","assists","hs"];
  for(let attempt=0;attempt<5;attempt++){
   const current=await db.prepare("SELECT profile_json FROM users WHERE id=?").bind(user.id).first();
   if(!current)return authJson({error:"Perfil não encontrado."},404);
   let stored={};try{stored=JSON.parse(current.profile_json||"{}");}catch(e){return authJson({error:"Perfil inválido no servidor."},500);}
   for(const key of Object.keys(incoming))if(!protectedKeys.includes(key))stored[key]=incoming[key];
   const profileJson=JSON.stringify(stored);if(profileJson.length>45000)return authJson({error:"Perfil excede o limite permitido."},413);
   const updated=await db.prepare("UPDATE users SET profile_json=? WHERE id=? AND profile_json=?").bind(profileJson,user.id,current.profile_json).run();
   if(updated.meta?.changes>0)return authJson({ok:true,profile:stored});
  }
  return authJson({error:"O perfil mudou durante a sincronização. Tente novamente."},409);
 }
 if(route==="/auth/logout"&&method==="POST"){
  const user=await authUser(request,db);if(user)await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(user.tokenHash).run();
  return authJson({ok:true});
 }
 if(route==="/auth/claim-owner"&&method==="POST"){
  const user=await authUser(request,db);if(!user)return authJson({error:"Entre na sua conta primeiro."},401);
  const b=await authBody(request);if(!b)return authJson({error:"Código inválido."},400);
  const claim=await db.prepare("SELECT value FROM auth_meta WHERE key='owner_claim_code'").first();
  if(!claim||!(await safeEqual(String(b.code||"").trim().toUpperCase(),claim.value)))return authJson({error:"Código de proprietário inválido."},403);
  const results=await db.batch([
   db.prepare("INSERT OR IGNORE INTO auth_meta(key,value) VALUES('owner_user_id',?)").bind(user.id),
   db.prepare("UPDATE users SET role='owner' WHERE id=? AND EXISTS(SELECT 1 FROM auth_meta WHERE key='owner_user_id' AND value=?)").bind(user.id,user.id),
   db.prepare("DELETE FROM auth_meta WHERE key='owner_claim_code'")
  ]);
  if(!(results[1]?.meta?.changes>0))return authJson({error:"O acesso de proprietário já foi configurado."},409);
  return authJson({ok:true,role:"owner"});
 }
 return authJson({error:"Rota de autenticação não encontrada."},404);
}

const ROUNDS_TO_WIN=13, BUY_MS=12000, ROUND_MS=100000, BETWEEN_MS=3200, RESPAWN_MS=3000, MAX_HP=200;

// Gerado a partir do index.html: armas [dano,projéteis,x cabeça,alcance,tiros/min,faca], modos, mapas.
// Se mudar arma ou mapa no jogo, este bloco precisa ser gerado de novo.
const WEAPONS={"karambit":[55,1,1.5,1.9,110,1,1,9999,0],"pulse":[17,1,2,55,380,0,15,75,1.1],"hex":[36,1,2,65,170,0,7,35,1.5],"wasp":[9,1,1.8,40,760,0,24,96,1.3],"zip":[10,1,1.8,38,950,0,30,120,1.5],"bal9":[13,1,1.9,50,720,0,30,120,1.6],"sting":[15,1,2,72,620,0,25,100,1.7],"ar":[19,1,2,95,640,0,30,120,1.9],"dmr":[39,1,2.2,130,260,0,12,48,2],"burst":[21,1,2,100,460,0,30,120,1.9],"storm":[15,1,1.8,80,820,0,60,180,3.2],"breach":[9,8,1.5,28,75,0,6,30,2.2],"scatter":[6,14,1.4,24,115,0,8,32,2.5],"bolt":[88,1,2,260,48,0,5,20,2.6],"hawk":[46,1,2,230,170,0,10,40,2.4]};
const MODES={"tdm":{"t":"team","map":"arena","limit":30,"time":300,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":false},"ffa":{"t":"ffa","map":"city","limit":20,"time":300,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":false},"d1":{"t":"ffa","map":"duel","limit":10,"time":240,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":false},"d2":{"t":"team","map":"ware","limit":15,"time":240,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":false},"d3":{"t":"team","map":"base","limit":20,"time":300,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":false},"d5":{"t":"team","map":"comp","limit":30,"time":420,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":false},"br":{"t":"ffa","map":"br","limit":0,"time":1200,"rounds":false,"nores":true,"br":true,"drop":false,"ctf":false,"gg":false},"gg":{"t":"ffa","map":"desert","limit":12,"time":420,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":true},"ctf":{"t":"team","map":"base","limit":3,"time":420,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":true,"gg":false},"train":{"t":"ffa","map":"arena","limit":0,"time":1800,"rounds":false,"nores":false,"br":false,"drop":false,"ctf":false,"gg":false},"rig":{"t":"ffa","map":"rig","limit":0,"time":900,"rounds":false,"nores":true,"br":true,"drop":true,"ctf":false,"gg":false},"scrim":{"t":"team","map":"comp","limit":13,"time":1800,"rounds":true,"nores":true,"br":false,"drop":false,"ctf":false,"gg":false}};
const MAP_INFO={"arena":{"size":64,"flags":[{"x":0,"y":0,"z":-27},{"x":0,"y":0,"z":27}]},"base":{"size":72,"flags":[{"x":0,"y":0,"z":-31},{"x":0,"y":0,"z":31}]},"city":{"size":78,"flags":[{"x":0,"y":0,"z":-34},{"x":0,"y":0,"z":34}]},"ware":{"size":58,"flags":[{"x":0,"y":0,"z":-24},{"x":0,"y":0,"z":24}]},"desert":{"size":82,"flags":[{"x":0,"y":0,"z":-36},{"x":0,"y":0,"z":36}]},"future":{"size":70,"flags":[{"x":0,"y":0,"z":-30},{"x":0,"y":0,"z":30}]},"duel":{"size":36,"flags":[{"x":0,"y":0,"z":-13},{"x":0,"y":0,"z":13}]},"br":{"size":230,"flags":[null,null]},"comp":{"size":68,"flags":[{"x":0,"y":0,"z":-29},{"x":0,"y":0,"z":29}]},"rig":{"size":100,"flags":[null,null]}};
const MAPS={"arena":[[-36,0,-35,36,14,-32],[-36,0,32,36,14,35],[-35,0,-36,-32,14,36],[32,0,-36,35,14,36],[-4,3,-4,4,3.5,4],[-4,0,-4,-3.2,3,-3.2],[-4,0,3.2,-3.2,3,4],[3.2,0,-4,4,3,-3.2],[3.2,0,3.2,4,3,4],[-4,3.5,-4,4,4.4,-3.7],[-4,3.5,3.7,4,4.4,4],[4,0,-1.5,4.8,3,1.5],[4.8,0,-1.5,5.6,2.5,1.5],[5.6,0,-1.5,6.4,2,1.5],[6.4,0,-1.5,7.2,1.5,1.5],[7.2,0,-1.5,8,1,1.5],[8,0,-1.5,8.8,0.5,1.5],[-4.8,0,-1.5,-4,3,1.5],[-5.6,0,-1.5,-4.8,2.5,1.5],[-6.4,0,-1.5,-5.6,2,1.5],[-7.2,0,-1.5,-6.4,1.5,1.5],[-8,0,-1.5,-7.2,1,1.5],[-8.8,0,-1.5,-8,0.5,1.5],[-0.26,0,-11.39,2.22,2.48,-8.91],[0.24,2.48,-10.89,1.73,3.96,-9.41],[-2.22,0,8.91,0.26,2.48,11.39],[-6.09,0,7.49,-3.85,2.24,9.73],[3.85,0,-9.73,6.09,2.24,-7.49],[-25.67,0,-7.22,-24,1.67,-5.55],[24,0,5.55,25.67,1.67,7.22],[24.08,0,-17.31,26.67,2.58,-14.73],[-26.67,0,14.73,-24.08,2.58,17.31],[-20.79,0,0.06,-18.41,2.38,2.43],[-20.31,2.38,0.53,-18.89,3.8,1.96],[18.41,0,-2.43,20.79,2.38,-0.06],[13.1,0,-0.49,14.86,1.76,1.27],[-14.86,0,-1.27,-13.1,1.76,0.49],[-10.72,0,17.69,-8.93,1.79,19.48],[8.93,0,-19.48,10.72,1.79,-17.69],[0.85,0,-16.69,3.4,2.56,-14.13],[-3.4,0,14.13,-0.85,2.56,16.69],[11.7,0,-3.97,13.29,1.6,-2.37],[-13.29,0,2.37,-11.7,1.6,3.97],[19.99,0,-16.26,21.57,1.58,-14.68],[-21.57,0,14.68,-19.99,1.58,16.26],[12.75,0,11.35,14.29,1.53,12.88],[-14.29,0,-12.88,-12.75,1.53,-11.35],[-5.65,0,-11.19,-4.01,1.64,-9.56],[4.01,0,9.56,5.65,1.64,11.19],[3.65,0,18.62,6,2.35,20.96],[-6,0,-20.96,-3.65,2.35,-18.62],[-20.09,0,4.49,-17.59,2.6,10.49],[17.59,0,-10.49,20.09,2.6,-4.49],[16.29,0,16.39,18.79,2.6,22.39],[-18.79,0,-22.39,-16.29,2.6,-16.39],[-27.35,0,-14.28,-21.35,2.6,-11.78],[21.35,0,11.78,27.35,2.6,14.28],[-15.2,0,13.62,-8.25,2.16,14.32],[8.25,0,-14.32,15.2,2.16,-13.62],[-14.29,0,-7.05,-4.43,2.15,-6.35],[4.43,0,6.35,14.29,2.15,7.05],[17.08,0,-23.6,17.78,2.15,-16.29],[-17.78,0,16.29,-17.08,2.15,23.6],[7.83,0,14.19,8.53,2.76,20.24],[-8.53,0,-20.24,-7.83,2.76,-14.19],[-21.43,0,18.89,-20.43,4,19.89],[-22.43,3,17.89,-19.43,5,20.89],[-21.43,5,18.89,-20.43,6,19.89],[20.43,0,-19.89,21.43,4,-18.89],[19.43,3,-20.89,22.43,5,-17.89],[20.43,5,-19.89,21.43,6,-18.89],[-23.72,0,7.72,-22.72,4,8.72],[-24.72,3,6.72,-21.72,5,9.72],[-23.72,5,7.72,-22.72,6,8.72],[22.72,0,-8.72,23.72,4,-7.72],[21.72,3,-9.72,24.72,5,-6.72],[22.72,5,-8.72,23.72,6,-7.72],[23.93,0,19.02,24.93,4,20.02],[22.93,3,18.02,25.93,5,21.02],[23.93,5,19.02,24.93,6,20.02],[-24.93,0,-20.02,-23.93,4,-19.02],[-25.93,3,-21.02,-22.93,5,-18.02],[-24.93,5,-20.02,-23.93,6,-19.02],[24.79,0,-0.94,25.79,4,0.06],[23.79,3,-1.94,26.79,5,1.06],[24.79,5,-0.94,25.79,6,0.06],[-25.79,0,-0.06,-24.79,4,0.94],[-26.79,3,-1.06,-23.79,5,1.94],[-25.79,5,-0.06,-24.79,6,0.94],[12.74,0,-10.05,13.74,1.3,-9.05],[-13.74,0,9.05,-12.74,1.3,10.05],[-17.27,0,-4.16,-16.27,1.3,-3.16],[-16.22,0,-3.86,-15.22,1.3,-2.86],[16.27,0,3.16,17.27,1.3,4.16],[17.32,0,3.46,18.32,1.3,4.46],[17.09,0,-13.57,18.09,1.3,-12.57],[18.14,0,-13.27,19.14,1.3,-12.27],[-18.09,0,12.57,-17.09,1.3,13.57],[-15.11,0,18.69,-14.11,1.3,19.69],[-14.06,0,18.99,-13.06,1.3,19.99],[14.11,0,-19.69,15.11,1.3,-18.69],[-13.19,0,16.21,-12.89,4.4,16.51],[12.89,0,-16.51,13.19,4.4,-16.21],[20.31,0,7.83,20.61,4.4,8.13],[-20.61,0,-8.13,-20.31,4.4,-7.83],[3.63,0,16.01,3.93,4.4,16.31],[-3.93,0,-16.31,-3.63,4.4,-16.01],[-26.57,0,11.35,-25.07,1.2,12.85],[25.07,0,-12.85,26.57,1.2,-11.35],[20.53,0,4.73,22.03,1.2,6.23],[-22.03,0,-6.23,-20.53,1.2,-4.73],[-18.75,0,-13.26,-17.25,1.2,-11.76],[17.25,0,11.76,18.75,1.2,13.26]],"base":[[-40,0,-39,40,14,-36],[-40,0,36,40,14,39],[-39,0,-40,-36,14,40],[36,0,-40,39,14,40],[-4,3,-4,4,3.5,4],[-4,0,-4,-3.2,3,-3.2],[-4,0,3.2,-3.2,3,4],[3.2,0,-4,4,3,-3.2],[3.2,0,3.2,4,3,4],[-4,3.5,-4,4,4.4,-3.7],[-4,3.5,3.7,4,4.4,4],[4,0,-1.5,4.8,3,1.5],[4.8,0,-1.5,5.6,2.5,1.5],[5.6,0,-1.5,6.4,2,1.5],[6.4,0,-1.5,7.2,1.5,1.5],[7.2,0,-1.5,8,1,1.5],[8,0,-1.5,8.8,0.5,1.5],[-4.8,0,-1.5,-4,3,1.5],[-5.6,0,-1.5,-4.8,2.5,1.5],[-6.4,0,-1.5,-5.6,2,1.5],[-7.2,0,-1.5,-6.4,1.5,1.5],[-8,0,-1.5,-7.2,1,1.5],[-8.8,0,-1.5,-8,0.5,1.5],[13.29,0,-8.9,15.19,1.9,-7],[-15.19,0,7,-13.29,1.9,8.9],[25.03,0,-5.41,27.38,2.36,-3.05],[-27.38,0,3.05,-25.03,2.36,5.41],[12.42,0,-19.62,14.65,2.24,-17.38],[12.86,2.24,-19.17,14.2,3.58,-17.83],[-14.65,0,17.38,-12.42,2.24,19.62],[-7.2,0,-11.71,-5.55,1.66,-10.06],[5.55,0,10.06,7.2,1.66,11.71],[0.75,0,-9.19,2.12,1.36,-7.82],[-2.12,0,7.82,-0.75,1.36,9.19],[8.44,0,-6.85,10.35,1.91,-4.94],[-10.35,0,4.94,-8.44,1.91,6.85],[-7.87,0,-18.71,-5.9,1.96,-16.74],[-7.48,1.96,-18.31,-6.3,3.14,-17.13],[5.9,0,16.74,7.87,1.96,18.71],[15.45,0,6.41,18.01,2.56,8.97],[-18.01,0,-8.97,-15.45,2.56,-6.41],[23.93,0,8.81,25.62,1.69,10.5],[24.27,1.69,9.14,25.28,2.7,10.16],[-25.62,0,-10.5,-23.93,1.69,-8.81],[8.21,0,-23.78,10.45,2.24,-21.54],[-10.45,0,21.54,-8.21,2.24,23.78],[6.97,0,20.45,8.3,1.33,21.79],[-8.3,0,-21.79,-6.97,1.33,-20.45],[-2.59,0,12.17,-0.32,2.26,14.43],[0.32,0,-14.43,2.59,2.26,-12.17],[-3.37,0,-22.29,-0.87,2.6,-16.29],[0.87,0,16.29,3.37,2.6,22.29],[19.88,0,-16.3,25.88,2.6,-13.8],[-25.88,0,13.8,-19.88,2.6,16.3],[5.77,0,5.37,11.77,2.6,7.87],[-11.77,0,-7.87,-5.77,2.6,-5.37],[-21.98,0,-22.24,-15.98,2.6,-19.74],[15.98,0,19.74,21.98,2.6,22.24],[-28.64,0,15.06,-27.94,2.81,25.95],[27.94,0,-25.95,28.64,2.81,-15.06],[-34.23,0,-15.27,-25.45,2.23,-14.57],[25.45,0,14.57,34.23,2.23,15.27],[18.65,0,3.84,26.42,2.84,4.54],[-26.42,0,-4.54,-18.65,2.84,-3.84],[-26.39,0,11.04,-19.32,3.12,11.74],[19.32,0,-11.74,26.39,3.12,-11.04],[10.57,0,14.76,11.27,2.24,22],[-11.27,0,-22,-10.57,2.24,-14.76],[2.42,0,-16.8,8.82,2.12,-16.1],[-8.82,0,16.1,-2.42,2.12,16.8],[16.92,0,-4.8,23.26,2.13,-4.1],[-23.26,0,4.1,-16.92,2.13,4.8],[24.72,0,-8.9,34.07,3,-8.2],[-34.07,0,8.2,-24.72,3,8.9],[22.63,0,-23.4,23.63,4,-22.4],[21.63,3,-24.4,24.63,5,-21.4],[22.63,5,-23.4,23.63,6,-22.4],[-23.63,0,22.4,-22.63,4,23.4],[-24.63,3,21.4,-21.63,5,24.4],[-23.63,5,22.4,-22.63,6,23.4],[-22.5,0,-15.78,-21.5,4,-14.78],[-23.5,3,-16.78,-20.5,5,-13.78],[-22.5,5,-15.78,-21.5,6,-14.78],[21.5,0,14.78,22.5,4,15.78],[20.5,3,13.78,23.5,5,16.78],[21.5,5,14.78,22.5,6,15.78],[24.4,0,-0.04,25.4,4,0.96],[23.4,3,-1.04,26.4,5,1.96],[24.4,5,-0.04,25.4,6,0.96],[-25.4,0,-0.96,-24.4,4,0.04],[-26.4,3,-1.96,-23.4,5,1.04],[-25.4,5,-0.96,-24.4,6,0.04],[-13.41,0,11.59,-12.41,4,12.59],[-14.41,3,10.59,-11.41,5,13.59],[-13.41,5,11.59,-12.41,6,12.59],[12.41,0,-12.59,13.41,4,-11.59],[11.41,3,-13.59,14.41,5,-10.59],[12.41,5,-12.59,13.41,6,-11.59],[12.24,0,0.38,15.54,3.4,1.18],[17.94,0,0.38,21.24,3.4,1.18],[15.54,2.7,0.38,17.94,3.4,1.18],[-21.24,0,-1.18,-17.94,3.4,-0.38],[-15.54,0,-1.18,-12.24,3.4,-0.38],[-17.94,2.7,-1.18,-15.54,3.4,-0.38],[12.92,0,10.7,16.22,3.4,11.5],[18.62,0,10.7,21.92,3.4,11.5],[16.22,2.7,10.7,18.62,3.4,11.5],[-21.92,0,-11.5,-18.62,3.4,-10.7],[-16.22,0,-11.5,-12.92,3.4,-10.7],[-18.62,2.7,-11.5,-16.22,3.4,-10.7],[6.13,0,-14.16,7.13,1.3,-13.16],[7.18,0,-13.86,8.18,1.3,-12.86],[-7.13,0,13.16,-6.13,1.3,14.16],[-6.08,0,13.46,-5.08,1.3,14.46],[-29.59,0,-24.32,-28.59,1.3,-23.32],[-28.54,0,-24.02,-27.54,1.3,-23.02],[28.59,0,23.32,29.59,1.3,24.32],[29.64,0,23.62,30.64,1.3,24.62],[-30.39,0,2.88,-29.39,1.3,3.88],[-29.34,0,3.18,-28.34,1.3,4.18],[29.39,0,-3.88,30.39,1.3,-2.88],[-19.7,0,8.32,-18.7,1.3,9.32],[18.7,0,-9.32,19.7,1.3,-8.32],[19.75,0,-9.02,20.75,1.3,-8.02],[11.17,0,-2.51,12.17,1.3,-1.51],[12.22,0,-2.21,13.22,1.3,-1.21],[-12.17,0,1.51,-11.17,1.3,2.51],[3.1,0,10.86,3.4,4.4,11.16],[-3.4,0,-11.16,-3.1,4.4,-10.86],[-15.12,0,-17.73,-14.82,4.4,-17.43],[14.82,0,17.43,15.12,4.4,17.73],[4.24,0,-20.22,5.74,1.2,-18.72],[-5.74,0,18.72,-4.24,1.2,20.22],[16.46,0,-24.53,17.96,1.2,-23.03],[-17.96,0,23.03,-16.46,1.2,24.53],[17.16,0,-21.07,18.66,1.2,-19.57],[-18.66,0,19.57,-17.16,1.2,21.07],[24.29,0,19.34,25.79,1.2,20.84],[-25.79,0,-20.84,-24.29,1.2,-19.34],[-29.07,0,-9.31,-27.57,1.2,-7.81],[27.57,0,7.81,29.07,1.2,9.31],[-29.63,0,-1.56,-28.13,1.2,-0.06],[28.13,0,0.06,29.63,1.2,1.56]],"city":[[-43,0,-42,43,14,-39],[-43,0,39,43,14,42],[-42,0,-43,-39,14,43],[39,0,-43,42,14,43],[-4,0,-4,4,0.6,4],[-0.5,0.6,-0.5,0.5,3.2,0.5],[-3.9,0.6,-3.9,-2.9,1.6,-2.9],[-3.9,0.6,2.9,-2.9,1.6,3.9],[2.9,0.6,-3.9,3.9,1.6,-2.9],[2.9,0.6,2.9,3.9,1.6,3.9],[11.64,0,15.12,13.32,1.68,16.79],[-13.32,0,-16.79,-11.64,1.68,-15.12],[18.36,0,-19.14,19.69,1.34,-17.8],[18.63,1.34,-18.87,19.43,2.14,-18.07],[-19.69,0,17.8,-18.36,1.34,19.14],[-33.01,0,-8.61,-30.97,2.04,-6.57],[30.97,0,6.57,33.01,2.04,8.61],[-1.98,0,14.46,0.6,2.58,17.04],[-0.6,0,-17.04,1.98,2.58,-14.46],[28.9,0,20.91,30.68,1.78,22.69],[-30.68,0,-22.69,-28.9,1.78,-20.91],[6.15,0,-25.34,7.58,1.43,-23.91],[-7.58,0,23.91,-6.15,1.43,25.34],[8.37,0,19.59,9.74,1.37,20.96],[-9.74,0,-20.96,-8.37,1.37,-19.59],[10.87,0,-20.55,12.4,1.53,-19.02],[-12.4,0,19.02,-10.87,1.53,20.55],[6.7,0,-18.68,8.84,2.14,-16.53],[-8.84,0,16.53,-6.7,2.14,18.68],[-4.56,0,-9.37,-2.24,2.33,-7.04],[2.24,0,7.04,4.56,2.33,9.37],[23.06,0,-1.95,25.56,2.6,4.05],[-25.56,0,-4.05,-23.06,2.6,1.95],[-20.34,0,22.84,-17.84,2.6,28.84],[17.84,0,-28.84,20.34,2.6,-22.84],[-17.58,0,4.15,-16.88,2.67,12.85],[16.88,0,-12.85,17.58,2.67,-4.15],[26.99,0,-29.76,27.69,2.03,-19.04],[-27.69,0,19.04,-26.99,2.03,29.76],[27.15,0,7.4,27.85,2.87,17.59],[-27.85,0,-17.59,-27.15,2.87,-7.4],[-37.15,0,7.94,-26.66,2.55,8.64],[26.66,0,-8.64,37.15,2.55,-7.94],[-18.62,0,1.58,-8.81,2.89,2.28],[8.81,0,-2.28,18.62,2.89,-1.58],[13.51,0,8.11,24.5,2.13,8.81],[-24.5,0,-8.81,-13.51,2.13,-8.11],[-22.26,0,-27.77,-11.91,6,-18.9],[11.91,0,18.9,22.26,6,27.77],[-13.82,0,-12.63,-10.52,3.4,-11.83],[-8.12,0,-12.63,-4.82,3.4,-11.83],[-10.52,2.7,-12.63,-8.12,3.4,-11.83],[4.82,0,11.83,8.12,3.4,12.63],[10.52,0,11.83,13.82,3.4,12.63],[8.12,2.7,11.83,10.52,3.4,12.63],[-8.98,0,5.8,-8.18,3.4,9.1],[-8.98,0,11.5,-8.18,3.4,14.8],[-8.98,2.7,9.1,-8.18,3.4,11.5],[8.18,0,-14.8,8.98,3.4,-11.5],[8.18,0,-9.1,8.98,3.4,-5.8],[8.18,2.7,-11.5,8.98,3.4,-9.1],[-9.63,0,-23.8,-6.33,3.4,-23],[-3.93,0,-23.8,-0.63,3.4,-23],[-6.33,2.7,-23.8,-3.93,3.4,-23],[0.63,0,23,3.93,3.4,23.8],[6.33,0,23,9.63,3.4,23.8],[3.93,2.7,23,6.33,3.4,23.8],[-0.06,0,19.66,0.94,1.3,20.66],[0.99,0,19.96,1.99,1.3,20.96],[-0.94,0,-20.66,0.06,1.3,-19.66],[0.11,0,-20.36,1.11,1.3,-19.36],[-31.25,0,4.29,-30.25,1.3,5.29],[-30.2,0,4.59,-29.2,1.3,5.59],[30.25,0,-5.29,31.25,1.3,-4.29],[-1.2,0,11.51,-0.2,1.3,12.51],[0.2,0,-12.51,1.2,1.3,-11.51],[1.25,0,-12.21,2.25,1.3,-11.21],[-30.76,0,-0.12,-30.46,4.4,0.18],[30.46,0,-0.18,30.76,4.4,0.12],[-32.05,0,-11.02,-31.75,4.4,-10.72],[31.75,0,10.72,32.05,4.4,11.02],[-21.82,0,12.19,-21.52,4.4,12.49],[21.52,0,-12.49,21.82,4.4,-12.19],[-6.47,0,2.49,-6.17,4.4,2.79],[6.17,0,-2.79,6.47,4.4,-2.49],[22.19,0,-5.34,22.49,4.4,-5.04],[-22.49,0,5.04,-22.19,4.4,5.34],[-13.58,0,4.16,-13.28,4.4,4.46],[13.28,0,-4.46,13.58,4.4,-4.16],[23.49,0,12.25,24.99,1.2,13.75],[-24.99,0,-13.75,-23.49,1.2,-12.25],[-22.95,0,19.31,-21.45,1.2,20.81],[21.45,0,-20.81,22.95,1.2,-19.31]],"ware":[[-33,0,-32,33,14,-29],[-33,0,29,33,14,32],[-32,0,-33,-29,14,33],[29,0,-33,32,14,33],[-4,3,-4,4,3.5,4],[-4,0,-4,-3.2,3,-3.2],[-4,0,3.2,-3.2,3,4],[3.2,0,-4,4,3,-3.2],[3.2,0,3.2,4,3,4],[-4,3.5,-4,4,4.4,-3.7],[-4,3.5,3.7,4,4.4,4],[4,0,-1.5,4.8,3,1.5],[4.8,0,-1.5,5.6,2.5,1.5],[5.6,0,-1.5,6.4,2,1.5],[6.4,0,-1.5,7.2,1.5,1.5],[7.2,0,-1.5,8,1,1.5],[8,0,-1.5,8.8,0.5,1.5],[-4.8,0,-1.5,-4,3,1.5],[-5.6,0,-1.5,-4.8,2.5,1.5],[-6.4,0,-1.5,-5.6,2,1.5],[-7.2,0,-1.5,-6.4,1.5,1.5],[-8,0,-1.5,-7.2,1,1.5],[-8.8,0,-1.5,-8,0.5,1.5],[19.1,0,13.03,21.25,2.15,15.18],[19.53,2.15,13.46,20.82,3.44,14.75],[-21.25,0,-15.18,-19.1,2.15,-13.03],[17.78,0,-12.26,20.31,2.53,-9.73],[-20.31,0,9.73,-17.78,2.53,12.26],[3.9,0,9.62,5.83,1.93,11.55],[4.28,1.93,10.01,5.44,3.09,11.17],[-5.83,0,-11.55,-3.9,1.93,-9.62],[13.93,0,-8.63,15.43,1.49,-7.14],[-15.43,0,7.14,-13.93,1.49,8.63],[7.4,0,-14.09,8.88,1.48,-12.62],[-8.88,0,12.62,-7.4,1.48,14.09],[-3.2,0,-16,-1.33,1.88,-14.12],[1.33,0,14.12,3.2,1.88,16],[-14.96,0,-1.81,-12.55,2.4,0.6],[12.55,0,-0.6,14.96,2.4,1.81],[-21.22,0,-3.45,-19.21,2.01,-1.45],[19.21,0,1.45,21.22,2.01,3.45],[-19.95,0,1.48,-18.23,1.72,3.2],[-19.61,1.72,1.82,-18.57,2.75,2.86],[18.23,0,-3.2,19.95,1.72,-1.48],[-11.45,0,-13.96,-9.55,1.9,-12.06],[9.55,0,12.06,11.45,1.9,13.96],[-13.08,0,12.66,-11.16,1.92,14.58],[-12.7,1.92,13.05,-11.55,3.06,14.2],[11.16,0,-14.58,13.08,1.92,-12.66],[-20.11,0,-11.35,-14.11,2.6,-8.85],[14.11,0,8.85,20.11,2.6,11.35],[-3.91,0,10.02,2.09,2.6,12.52],[-2.09,0,-12.52,3.91,2.6,-10.02],[6.97,0,4.43,12.97,2.6,6.93],[-12.97,0,-6.93,-6.97,2.6,-4.43],[-11.56,0,5.81,-5.56,2.6,8.31],[5.56,0,-8.31,11.56,2.6,-5.81],[18.25,0,-18.2,24.25,2.6,-15.7],[-24.25,0,15.7,-18.25,2.6,18.2],[-24.3,0,-6.74,-18.15,2.53,-6.04],[18.15,0,6.04,24.3,2.53,6.74],[-16.04,0,-16.36,-7.02,2.63,-15.66],[7.02,0,15.66,16.04,2.63,16.36],[15.59,0,-16.03,16.59,1.3,-15.03],[-16.59,0,15.03,-15.59,1.3,16.03],[-15.54,0,15.33,-14.54,1.3,16.33],[-14.35,0,3.44,-13.35,1.3,4.44],[-13.3,0,3.74,-12.3,1.3,4.74],[13.35,0,-4.44,14.35,1.3,-3.44],[14.4,0,-4.14,15.4,1.3,-3.14],[3.07,0,5.78,4.07,1.3,6.78],[-4.07,0,-6.78,-3.07,1.3,-5.78],[-1.4,0,5.62,-0.4,1.3,6.62],[-0.35,0,5.92,0.65,1.3,6.92],[0.4,0,-6.62,1.4,1.3,-5.62],[1.45,0,-6.32,2.45,1.3,-5.32],[-23.3,0,-9.51,-22.3,1.3,-8.51],[-22.25,0,-9.21,-21.25,1.3,-8.21],[22.3,0,8.51,23.3,1.3,9.51],[23.35,0,8.81,24.35,1.3,9.81],[-22.95,0,12.12,-21.95,1.3,13.12],[-21.9,0,12.42,-20.9,1.3,13.42],[21.95,0,-13.12,22.95,1.3,-12.12],[3.47,0,-16.02,4.47,1.3,-15.02],[4.52,0,-15.72,5.52,1.3,-14.72],[-4.47,0,15.02,-3.47,1.3,16.02],[-3.42,0,15.32,-2.42,1.3,16.32],[7.8,0,9.71,8.1,4.4,10.01],[-8.1,0,-10.01,-7.8,4.4,-9.71],[14.82,0,-12.83,15.12,4.4,-12.53],[-15.12,0,12.53,-14.82,4.4,12.83]],"desert":[[-45,0,-44,45,14,-41],[-45,0,41,45,14,44],[-44,0,-45,-41,14,45],[41,0,-45,44,14,45],[-4.4,0,-4,-3.6,3,4],[3.6,0,-4,4.4,2,4],[-4,0,-4.4,4,2.4,-3.6],[-4.5,0,-4.5,-3.5,4,-3.5],[-4.5,0,3.5,-3.5,4,4.5],[3.5,0,-4.5,4.5,4,-3.5],[3.5,0,3.5,4.5,4,4.5],[12.07,0,-13.24,13.66,1.59,-11.65],[-13.66,0,11.65,-12.07,1.59,13.24],[24.13,0,-6.87,26.19,2.06,-4.81],[24.54,2.06,-6.46,25.77,3.29,-5.22],[-26.19,0,4.81,-24.13,2.06,6.87],[6.91,0,-23.39,8.97,2.06,-21.34],[7.32,2.06,-22.98,8.55,3.29,-21.75],[-8.97,0,21.34,-6.91,2.06,23.39],[29.75,0,20.41,31.36,1.61,22.02],[-31.36,0,-22.02,-29.75,1.61,-20.41],[21.56,0,-24.27,23.79,2.24,-22.04],[-23.79,0,22.04,-21.56,2.24,24.27],[10.78,0,4.07,12.25,1.47,5.54],[-12.25,0,-5.54,-10.78,1.47,-4.07],[-6.64,0,-15.24,-5.28,1.37,-13.87],[5.28,0,13.87,6.64,1.37,15.24],[32.82,0,24.49,35.17,2.34,26.83],[-35.17,0,-26.83,-32.82,2.34,-24.49],[30.76,0,-1.11,36.76,2.6,1.39],[-36.76,0,-1.39,-30.76,2.6,1.11],[-27.31,0,-34.5,-26.61,2.57,-23.49],[26.61,0,23.49,27.31,2.57,34.5],[11.81,0,-9.4,12.51,3.16,1.81],[-12.51,0,-1.81,-11.81,3.16,9.4],[14.83,0,-23.68,15.53,2.23,-17.5],[-15.53,0,17.5,-14.83,2.23,23.68],[1.84,0,-15.37,2.54,2.54,-6.43],[-2.54,0,6.43,-1.84,2.54,15.37],[-19.11,0,3.77,-18.41,3.17,15.45],[18.41,0,-15.45,19.11,3.17,-3.77],[21.13,0,-10.66,21.83,2.83,-0.77],[-21.83,0,0.77,-21.13,2.83,10.66],[-33.74,0,-21.07,-33.04,2.38,-11.31],[33.04,0,11.31,33.74,2.38,21.07],[16.47,0,9.95,28.76,4.5,18.13],[21.12,0,18.13,24.12,4,18.93],[21.12,0,18.93,24.12,3.5,19.73],[21.12,0,19.73,24.12,3,20.53],[21.12,0,20.53,24.12,2.5,21.33],[21.12,0,21.33,24.12,2,22.13],[21.12,0,22.13,24.12,1.5,22.93],[21.12,0,22.93,24.12,1,23.73],[21.12,0,23.73,24.12,0.5,24.53],[-28.76,0,-18.13,-16.47,4.5,-9.95],[-24.12,0,-18.93,-21.12,4,-18.13],[-24.12,0,-19.73,-21.12,3.5,-18.93],[-24.12,0,-20.53,-21.12,3,-19.73],[-24.12,0,-21.33,-21.12,2.5,-20.53],[-24.12,0,-22.13,-21.12,2,-21.33],[-24.12,0,-22.93,-21.12,1.5,-22.13],[-24.12,0,-23.73,-21.12,1,-22.93],[-24.12,0,-24.53,-21.12,0.5,-23.73],[27.47,0,-28.42,37.14,4.5,-16.19],[37.14,0,-23.81,37.94,4,-20.81],[37.94,0,-23.81,38.74,3.5,-20.81],[38.74,0,-23.81,39.54,3,-20.81],[39.54,0,-23.81,40.34,2.5,-20.81],[40.34,0,-23.81,41.14,2,-20.81],[41.14,0,-23.81,41.94,1.5,-20.81],[41.94,0,-23.81,42.74,1,-20.81],[42.74,0,-23.81,43.54,0.5,-20.81],[-37.14,0,16.19,-27.47,4.5,28.42],[-37.94,0,20.81,-37.14,4,23.81],[-38.74,0,20.81,-37.94,3.5,23.81],[-39.54,0,20.81,-38.74,3,23.81],[-40.34,0,20.81,-39.54,2.5,23.81],[-41.14,0,20.81,-40.34,2,23.81],[-41.94,0,20.81,-41.14,1.5,23.81],[-42.74,0,20.81,-41.94,1,23.81],[-43.54,0,20.81,-42.74,0.5,23.81],[2.91,0,17.32,12.85,8,26.67],[-12.85,0,-26.67,-2.91,8,-17.32],[-26.77,0,-5.23,-23.47,3.4,-4.43],[-21.07,0,-5.23,-17.77,3.4,-4.43],[-23.47,2.7,-5.23,-21.07,3.4,-4.43],[17.77,0,4.43,21.07,3.4,5.23],[23.47,0,4.43,26.77,3.4,5.23],[21.07,2.7,4.43,23.47,3.4,5.23],[5.66,0,10.45,6.66,1.3,11.45],[-6.66,0,-11.45,-5.66,1.3,-10.45],[-5.61,0,-11.15,-4.61,1.3,-10.15],[0.13,0,17.97,1.13,1.3,18.97],[1.18,0,18.27,2.18,1.3,19.27],[-1.13,0,-18.97,-0.13,1.3,-17.97],[-0.08,0,-18.67,0.92,1.3,-17.67],[-10.94,0,-15.31,-9.44,1.2,-13.81],[9.44,0,13.81,10.94,1.2,15.31],[-7.16,0,11.61,-5.66,1.2,13.11],[5.66,0,-13.11,7.16,1.2,-11.61],[-1.8,0,-13.42,-0.3,1.2,-11.92],[0.3,0,11.92,1.8,1.2,13.42]],"future":[[-39,0,-38,39,14,-35],[-39,0,35,39,14,38],[-38,0,-39,-35,14,39],[35,0,-39,38,14,39],[-3,0,-3,3,0.6,3],[-1,0.6,-1,1,14.6,1],[1.05,0,-21.56,3.47,2.42,-19.14],[1.53,2.42,-21.07,2.99,3.87,-19.62],[-3.47,0,19.14,-1.05,2.42,21.56],[10.06,0,-10.76,11.71,1.64,-9.11],[-11.71,0,9.11,-10.06,1.64,10.76],[-0.22,0,6.09,1.79,2.01,8.1],[-1.79,0,-8.1,0.22,2.01,-6.09],[-23.46,0,13.48,-20.95,2.51,15.99],[20.95,0,-15.99,23.46,2.51,-13.48],[-14.55,0,-14.57,-12.81,1.74,-12.83],[12.81,0,12.83,14.55,1.74,14.57],[4.54,0,-7.85,6.21,1.68,-6.17],[-6.21,0,6.17,-4.54,1.68,7.85],[-28.6,0,20.68,-26.94,1.65,22.33],[26.94,0,-22.33,28.6,1.65,-20.68],[-18.02,0,16.53,-15.8,2.22,18.75],[15.8,0,-18.75,18.02,2.22,-16.53],[12.38,0,18.17,14.57,2.19,20.36],[-14.57,0,-20.36,-12.38,2.19,-18.17],[24.99,0,3.84,26.99,2,5.84],[-26.99,0,-5.84,-24.99,2,-3.84],[3.11,0,21.71,9.11,2.6,24.21],[-9.11,0,-24.21,-3.11,2.6,-21.71],[16.17,0,-9.06,18.67,2.6,-3.06],[-18.67,0,3.06,-16.17,2.6,9.06],[-8.33,0,10.51,-7.63,2.14,18.33],[7.63,0,-18.33,8.33,2.14,-10.51],[-30.7,0,-23.12,-20.59,2.28,-22.42],[20.59,0,22.42,30.7,2.28,23.12],[5.79,0,-0.67,6.49,2.94,6.68],[-6.49,0,-6.68,-5.79,2.94,0.67],[-31.92,0,-18.34,-23.7,2.47,-17.64],[23.7,0,17.64,31.92,2.47,18.34],[2.06,0,-16.13,2.76,2.03,-5.16],[-2.76,0,5.16,-2.06,2.03,16.13],[-31.85,0,1.19,-23.39,2.89,1.89],[23.39,0,-1.89,31.85,2.89,-1.19],[-9.83,2.1,-19.99,-1.83,2.6,-11.99],[-9.68,0,-19.84,-9.18,2.1,-19.34],[-9.68,0,-12.64,-9.18,2.1,-12.14],[-2.48,0,-19.84,-1.98,2.1,-19.34],[-2.48,0,-12.64,-1.98,2.1,-12.14],[-10.63,0,-17.49,-9.83,2.1,-14.49],[-11.43,0,-17.49,-10.63,1.6,-14.49],[-12.23,0,-17.49,-11.43,1.1,-14.49],[-13.03,0,-17.49,-12.23,0.6,-14.49],[1.83,2.1,11.99,9.83,2.6,19.99],[1.98,0,12.14,2.48,2.1,12.64],[1.98,0,19.34,2.48,2.1,19.84],[9.18,0,12.14,9.68,2.1,12.64],[9.18,0,19.34,9.68,2.1,19.84],[9.83,0,14.49,10.63,2.1,17.49],[10.63,0,14.49,11.43,1.6,17.49],[11.43,0,14.49,12.23,1.1,17.49],[12.23,0,14.49,13.03,0.6,17.49],[13.49,2.1,-0.62,21.49,2.6,7.38],[13.64,0,-0.47,14.14,2.1,0.03],[13.64,0,6.73,14.14,2.1,7.23],[20.84,0,-0.47,21.34,2.1,0.03],[20.84,0,6.73,21.34,2.1,7.23],[21.49,0,1.88,22.29,2.1,4.88],[22.29,0,1.88,23.09,1.6,4.88],[23.09,0,1.88,23.89,1.1,4.88],[23.89,0,1.88,24.69,0.6,4.88],[-21.49,2.1,-7.38,-13.49,2.6,0.62],[-21.34,0,-7.23,-20.84,2.1,-6.73],[-21.34,0,-0.03,-20.84,2.1,0.47],[-14.14,0,-7.23,-13.64,2.1,-6.73],[-14.14,0,-0.03,-13.64,2.1,0.47],[-22.29,0,-4.88,-21.49,2.1,-1.88],[-23.09,0,-4.88,-22.29,1.6,-1.88],[-23.89,0,-4.88,-23.09,1.1,-1.88],[-24.69,0,-4.88,-23.89,0.6,-1.88],[10.25,0,-23.28,13.55,3.4,-22.48],[15.95,0,-23.28,19.25,3.4,-22.48],[13.55,2.7,-23.28,15.95,3.4,-22.48],[-19.25,0,22.48,-15.95,3.4,23.28],[-13.55,0,22.48,-10.25,3.4,23.28],[-15.95,2.7,22.48,-13.55,3.4,23.28],[-27.08,0,-14.06,-26.78,4.4,-13.76],[26.78,0,13.76,27.08,4.4,14.06],[8.65,0,-7.46,8.95,4.4,-7.16],[-8.95,0,7.16,-8.65,4.4,7.46],[20.47,0,-8.85,20.77,4.4,-8.55],[-20.77,0,8.55,-20.47,4.4,8.85],[-17.62,0,-17.58,-17.32,4.4,-17.28],[17.32,0,17.28,17.62,4.4,17.58]],"duel":[[-22,0,-21,22,14,-18],[-22,0,18,22,14,21],[-21,0,-22,-18,14,22],[18,0,-22,21,14,22],[9.48,0,4.22,11.72,2.24,6.46],[-11.72,0,-6.46,-9.48,2.24,-4.22],[-10.01,0,-0.62,-8.53,1.48,0.86],[8.53,0,-0.86,10.01,1.48,0.62],[5,0,4.27,6.61,1.61,5.88],[5.32,1.61,4.59,6.29,2.58,5.56],[-6.61,0,-5.88,-5,1.61,-4.27],[-7.84,0,2.69,-5.24,2.6,5.29],[5.24,0,-5.29,7.84,2.6,-2.69],[-6.66,0,-2.24,-5.16,1.2,-0.74],[5.16,0,0.74,6.66,1.2,2.24]],"br":[[-119,0,-118,119,14,-115],[-119,0,115,119,14,118],[-118,0,-119,-115,14,119],[115,0,-119,118,14,119],[-4,3,-4,4,3.5,4],[-4,0,-4,-3.2,3,-3.2],[-4,0,3.2,-3.2,3,4],[3.2,0,-4,4,3,-3.2],[3.2,0,3.2,4,3,4],[-4,3.5,-4,4,4.4,-3.7],[-4,3.5,3.7,4,4.4,4],[4,0,-1.5,4.8,3,1.5],[4.8,0,-1.5,5.6,2.5,1.5],[5.6,0,-1.5,6.4,2,1.5],[6.4,0,-1.5,7.2,1.5,1.5],[7.2,0,-1.5,8,1,1.5],[8,0,-1.5,8.8,0.5,1.5],[-4.8,0,-1.5,-4,3,1.5],[-5.6,0,-1.5,-4.8,2.5,1.5],[-6.4,0,-1.5,-5.6,2,1.5],[-7.2,0,-1.5,-6.4,1.5,1.5],[-8,0,-1.5,-7.2,1,1.5],[-8.8,0,-1.5,-8,0.5,1.5],[-27.36,0,23.38,-25.54,1.82,25.2],[-27,1.82,23.74,-25.91,2.9,24.83],[25.54,0,-25.2,27.36,1.82,-23.38],[12.99,0,58.01,15.51,2.52,60.53],[-15.51,0,-60.53,-12.99,2.52,-58.01],[62.3,0,-64.93,63.75,1.44,-63.48],[-63.75,0,63.48,-62.3,1.44,64.93],[59.06,0,39.99,61.21,2.16,42.15],[-61.21,0,-42.15,-59.06,2.16,-39.99],[67.71,0,61.09,69.68,1.97,63.05],[-69.68,0,-63.05,-67.71,1.97,-61.09],[-31.62,0,36.88,-30.24,1.38,38.26],[-31.35,1.38,37.16,-30.52,2.21,37.99],[30.24,0,-38.26,31.62,1.38,-36.88],[78.26,0,56.16,79.8,1.54,57.7],[-79.8,0,-57.7,-78.26,1.54,-56.16],[-16.17,0,-76.7,-14.81,1.36,-75.34],[-15.9,1.36,-76.43,-15.09,2.17,-75.61],[14.81,0,75.34,16.17,1.36,76.7],[-15.89,0,-5.78,-14.39,1.5,-4.28],[-15.59,1.5,-5.48,-14.69,2.39,-4.58],[14.39,0,4.28,15.89,1.5,5.78],[-87.85,0,44.81,-85.8,2.05,46.86],[-87.44,2.05,45.22,-86.21,3.27,46.45],[85.8,0,-46.86,87.85,2.05,-44.81],[-49.67,0,-61.62,-47.53,2.14,-59.48],[47.53,0,59.48,49.67,2.14,61.62],[50.27,0,-51.91,52.84,2.57,-49.34],[-52.84,0,49.34,-50.27,2.57,51.91],[-87.87,0,30.16,-86.46,1.41,31.57],[86.46,0,-31.57,87.87,1.41,-30.16],[24.38,0,82.4,26.73,2.35,84.76],[-26.73,0,-84.76,-24.38,2.35,-82.4],[43.29,0,-25.55,45.35,2.06,-23.49],[-45.35,0,23.49,-43.29,2.06,25.55],[104.81,0,56.93,106.85,2.05,58.98],[-106.85,0,-58.98,-104.81,2.05,-56.93],[39.53,0,-104.87,41.14,1.62,-103.25],[-41.14,0,103.25,-39.53,1.62,104.87],[-81.58,0,68.8,-79.83,1.75,70.55],[79.83,0,-70.55,81.58,1.75,-68.8],[-53.77,0,21.52,-51.59,2.19,23.7],[51.59,0,-23.7,53.77,2.19,-21.52],[-29.07,0,89.28,-26.71,2.35,91.63],[26.71,0,-91.63,29.07,2.35,-89.28],[30.89,0,81.04,32.59,1.7,82.74],[-32.59,0,-82.74,-30.89,1.7,-81.04],[55.69,0,20.98,58.09,2.4,23.38],[56.17,2.4,21.46,57.61,3.84,22.9],[-58.09,0,-23.38,-55.69,2.4,-20.98],[-98.34,0,-108.05,-95.8,2.54,-105.51],[-97.83,2.54,-107.54,-96.31,4.07,-106.01],[95.8,0,105.51,98.34,2.54,108.05],[-9.95,0,13.52,-8.24,1.71,15.23],[-9.61,1.71,13.86,-8.59,2.74,14.89],[8.24,0,-15.23,9.95,1.71,-13.52],[15.13,0,-63.55,16.97,1.84,-61.71],[-16.97,0,61.71,-15.13,1.84,63.55],[41.96,0,12.35,44.27,2.3,14.65],[-44.27,0,-14.65,-41.96,2.3,-12.35],[-31.97,0,-98.52,-29.48,2.48,-96.03],[29.48,0,96.03,31.97,2.48,98.52],[-6.96,0,28.39,-5.44,1.52,29.91],[5.44,0,-29.91,6.96,1.52,-28.39],[-86.64,0,-42.66,-85.34,1.31,-41.36],[85.34,0,41.36,86.64,1.31,42.66],[64.02,0,-37.26,66.6,2.58,-34.68],[-66.6,0,34.68,-64.02,2.58,37.26],[84.19,0,-79.96,85.95,1.76,-78.2],[-85.95,0,78.2,-84.19,1.76,79.96],[-44.67,0,-3.13,-42.8,1.87,-1.26],[42.8,0,1.26,44.67,1.87,3.13],[67.2,0,-78.5,69.72,2.52,-75.98],[67.7,2.52,-78,69.22,4.03,-76.48],[-69.72,0,75.98,-67.2,2.52,78.5],[-104.14,0,-32.94,-102.19,1.95,-30.99],[-103.75,1.95,-32.55,-102.58,3.11,-31.38],[102.19,0,30.99,104.14,1.95,32.94],[-81.35,0,-49.88,-79.09,2.26,-47.62],[79.09,0,47.62,81.35,2.26,49.88],[84.09,0,69.33,86.59,2.6,75.33],[-86.59,0,-75.33,-84.09,2.6,-69.33],[78.18,0,0.78,80.68,2.6,6.78],[-80.68,0,-6.78,-78.18,2.6,-0.78],[-58.89,0,-18.63,-56.39,2.6,-12.63],[56.39,0,12.63,58.89,2.6,18.63],[75.28,0,85.99,77.78,2.6,91.99],[-77.78,0,-91.99,-75.28,2.6,-85.99],[25.63,0,-30.37,31.63,2.6,-27.87],[-31.63,0,27.87,-25.63,2.6,30.37],[32.24,0,-74.79,34.74,2.6,-68.79],[-34.74,0,68.79,-32.24,2.6,74.79],[-89.07,0,87.45,-83.07,2.6,89.95],[83.07,0,-89.95,89.07,2.6,-87.45],[-17.49,0,29.04,-11.49,2.6,31.54],[11.49,0,-31.54,17.49,2.6,-29.04],[-24.3,0,-21.5,-18.3,2.6,-19],[18.3,0,19,24.3,2.6,21.5],[-66.74,0,-70.92,-64.24,2.6,-64.92],[64.24,0,64.92,66.74,2.6,70.92],[-94.71,0,81.07,-92.21,2.6,87.07],[92.21,0,-87.07,94.71,2.6,-81.07],[-80.03,0,74.02,-71.92,3.11,74.72],[71.92,0,-74.72,80.03,3.11,-74.02],[-45.61,0,-36.31,-34.74,2.17,-35.61],[34.74,0,35.61,45.61,2.17,36.31],[57.78,0,-4.59,58.48,2.94,3.92],[-58.48,0,-3.92,-57.78,2.94,4.59],[-29.16,0,79.54,-19.57,2.52,80.24],[19.57,0,-80.24,29.16,2.52,-79.54],[50.17,0,-79.3,57.49,3.11,-78.6],[-57.49,0,78.6,-50.17,3.11,79.3],[100.36,0,-15.75,101.06,2.58,-7.83],[-101.06,0,7.83,-100.36,2.58,15.75],[-76.68,0,24.24,-67.53,2.71,24.94],[67.53,0,-24.94,76.68,2.71,-24.24],[-100.9,0,-17.78,-94.65,2.23,-17.08],[94.65,0,17.08,100.9,2.23,17.78],[104.65,0,-56.7,112.39,2.49,-56],[-112.39,0,56,-104.65,2.49,56.7],[54.63,0,62.49,65.65,2.02,63.19],[-65.65,0,-63.19,-54.63,2.02,-62.49],[-64.82,0,4.43,-64.12,2.48,12.27],[64.12,0,-12.27,64.82,2.48,-4.43],[12.76,0,-38.13,19.5,2.69,-37.43],[-19.5,0,37.43,-12.76,2.69,38.13],[-78.13,0,-37.13,-77.43,2.81,-30.05],[77.43,0,30.05,78.13,2.81,37.13],[29.08,0,44.35,29.78,2.99,52.89],[-29.78,0,-52.89,-29.08,2.99,-44.35],[92.62,0,-36.34,93.32,2.06,-29.52],[-93.32,0,29.52,-92.62,2.06,36.34],[98.46,0,-86.7,99.16,2.76,-76.61],[-99.16,0,76.61,-98.46,2.76,86.7],[102.44,0,-36.7,103.14,2.56,-30.26],[-103.14,0,30.26,-102.44,2.56,36.7],[-60.36,0,-82.99,-48.54,2.09,-82.29],[48.54,0,82.29,60.36,2.09,82.99],[-61.6,0,-29.51,-52.35,2.67,-28.81],[52.35,0,28.81,61.6,2.67,29.51],[-71.12,0,-107.49,-70.42,2.6,-96.67],[70.42,0,96.67,71.12,2.6,107.49],[-3.72,0,59.41,7.31,6,70.29],[-7.31,0,-70.29,3.72,6,-59.41],[29.45,0,-11.3,39.43,8,0.31],[-39.43,0,-0.31,-29.45,8,11.3],[-88.51,0,51.66,-77.55,6,62.09],[77.55,0,-62.09,88.51,6,-51.66],[62.6,0,11.26,73.28,8,21.01],[-73.28,0,-21.01,-62.6,8,-11.26],[-15.77,0,93.02,-2.75,3.5,105.41],[-10.76,0,105.41,-7.76,3,106.21],[-10.76,0,106.21,-7.76,2.5,107.01],[-10.76,0,107.01,-7.76,2,107.81],[-10.76,0,107.81,-7.76,1.5,108.61],[-10.76,0,108.61,-7.76,1,109.41],[-10.76,0,109.41,-7.76,0.5,110.21],[2.75,0,-105.41,15.77,3.5,-93.02],[7.76,0,-106.21,10.76,3,-105.41],[7.76,0,-107.01,10.76,2.5,-106.21],[7.76,0,-107.81,10.76,2,-107.01],[7.76,0,-108.61,10.76,1.5,-107.81],[7.76,0,-109.41,10.76,1,-108.61],[7.76,0,-110.21,10.76,0.5,-109.41],[50.5,0,-108.74,63.19,3.5,-98.81],[55.35,0,-109.54,58.35,3,-108.74],[55.35,0,-110.34,58.35,2.5,-109.54],[55.35,0,-111.14,58.35,2,-110.34],[55.35,0,-111.94,58.35,1.5,-111.14],[55.35,0,-112.74,58.35,1,-111.94],[55.35,0,-113.54,58.35,0.5,-112.74],[-63.19,0,98.81,-50.5,3.5,108.74],[-58.35,0,108.74,-55.35,3,109.54],[-58.35,0,109.54,-55.35,2.5,110.34],[-58.35,0,110.34,-55.35,2,111.14],[-58.35,0,111.14,-55.35,1.5,111.94],[-58.35,0,111.94,-55.35,1,112.74],[-58.35,0,112.74,-55.35,0.5,113.54],[-61.35,0,31.29,-47.83,6,44.58],[47.83,0,-44.58,61.35,6,-31.29],[-35.09,0,42.32,-22.26,6,55.7],[22.26,0,-55.7,35.09,6,-42.32],[-64.27,0,-101.47,-56.16,3.5,-91.7],[-61.71,0,-91.7,-58.71,3,-90.9],[-61.71,0,-90.9,-58.71,2.5,-90.1],[-61.71,0,-90.1,-58.71,2,-89.3],[-61.71,0,-89.3,-58.71,1.5,-88.5],[-61.71,0,-88.5,-58.71,1,-87.7],[-61.71,0,-87.7,-58.71,0.5,-86.9],[56.16,0,91.7,64.27,3.5,101.47],[58.71,0,90.9,61.71,3,91.7],[58.71,0,90.1,61.71,2.5,90.9],[58.71,0,89.3,61.71,2,90.1],[58.71,0,88.5,61.71,1.5,89.3],[58.71,0,87.7,61.71,1,88.5],[58.71,0,86.9,61.71,0.5,87.7],[-31.62,0,-70.07,-23.44,8,-59.75],[23.44,0,59.75,31.62,8,70.07],[-82.86,0,92,-70.9,6,103.26],[70.9,0,-103.26,82.86,6,-92],[-50.51,0,-78.67,-41.51,8,-69.18],[41.51,0,69.18,50.51,8,78.67],[-50.91,0,53.81,-40.88,6,62.94],[40.88,0,-62.94,50.91,6,-53.81],[1.41,0,-51.42,10.39,4.5,-39.12],[10.39,0,-46.77,11.19,4,-43.77],[11.19,0,-46.77,11.99,3.5,-43.77],[11.99,0,-46.77,12.79,3,-43.77],[12.79,0,-46.77,13.59,2.5,-43.77],[13.59,0,-46.77,14.39,2,-43.77],[14.39,0,-46.77,15.19,1.5,-43.77],[15.19,0,-46.77,15.99,1,-43.77],[15.99,0,-46.77,16.79,0.5,-43.77],[-10.39,0,39.12,-1.41,4.5,51.42],[-11.19,0,43.77,-10.39,4,46.77],[-11.99,0,43.77,-11.19,3.5,46.77],[-12.79,0,43.77,-11.99,3,46.77],[-13.59,0,43.77,-12.79,2.5,46.77],[-14.39,0,43.77,-13.59,2,46.77],[-15.19,0,43.77,-14.39,1.5,46.77],[-15.99,0,43.77,-15.19,1,46.77],[-16.79,0,43.77,-15.99,0.5,46.77],[12.23,0,103.83,22.22,4.5,112.76],[11.43,0,106.8,12.23,4,109.8],[10.63,0,106.8,11.43,3.5,109.8],[9.83,0,106.8,10.63,3,109.8],[9.03,0,106.8,9.83,2.5,109.8],[8.23,0,106.8,9.03,2,109.8],[7.43,0,106.8,8.23,1.5,109.8],[6.63,0,106.8,7.43,1,109.8],[5.83,0,106.8,6.63,0.5,109.8],[-22.22,0,-112.76,-12.23,4.5,-103.83],[-12.23,0,-109.8,-11.43,4,-106.8],[-11.43,0,-109.8,-10.63,3.5,-106.8],[-10.63,0,-109.8,-9.83,3,-106.8],[-9.83,0,-109.8,-9.03,2.5,-106.8],[-9.03,0,-109.8,-8.23,2,-106.8],[-8.23,0,-109.8,-7.43,1.5,-106.8],[-7.43,0,-109.8,-6.63,1,-106.8],[-6.63,0,-109.8,-5.83,0.5,-106.8],[101.81,0,60.71,112.99,3.5,72.07],[112.99,0,64.89,113.79,3,67.89],[113.79,0,64.89,114.59,2.5,67.89],[114.59,0,64.89,115.39,2,67.89],[115.39,0,64.89,116.19,1.5,67.89],[116.19,0,64.89,116.99,1,67.89],[116.99,0,64.89,117.79,0.5,67.89],[-112.99,0,-72.07,-101.81,3.5,-60.71],[-113.79,0,-67.89,-112.99,3,-64.89],[-114.59,0,-67.89,-113.79,2.5,-64.89],[-115.39,0,-67.89,-114.59,2,-64.89],[-116.19,0,-67.89,-115.39,1.5,-64.89],[-116.99,0,-67.89,-116.19,1,-64.89],[-117.79,0,-67.89,-116.99,0.5,-64.89],[14.77,0,39.17,23.7,8,48.23],[-23.7,0,-48.23,-14.77,8,-39.17],[-93.07,0,5.34,-81.63,6,15.94],[81.63,0,-15.94,93.07,6,-5.34],[93.97,0,40.31,103.99,4.5,54.04],[97.48,0,39.51,100.48,4,40.31],[97.48,0,38.71,100.48,3.5,39.51],[97.48,0,37.91,100.48,3,38.71],[97.48,0,37.11,100.48,2.5,37.91],[97.48,0,36.31,100.48,2,37.11],[97.48,0,35.51,100.48,1.5,36.31],[97.48,0,34.71,100.48,1,35.51],[97.48,0,33.91,100.48,0.5,34.71],[-103.99,0,-54.04,-93.97,4.5,-40.31],[-100.48,0,-40.31,-97.48,4,-39.51],[-100.48,0,-39.51,-97.48,3.5,-38.71],[-100.48,0,-38.71,-97.48,3,-37.91],[-100.48,0,-37.91,-97.48,2.5,-37.11],[-100.48,0,-37.11,-97.48,2,-36.31],[-100.48,0,-36.31,-97.48,1.5,-35.51],[-100.48,0,-35.51,-97.48,1,-34.71],[-100.48,0,-34.71,-97.48,0.5,-33.91],[47.1,0,45.77,58.61,4.5,56.51],[51.35,0,44.97,54.35,4,45.77],[51.35,0,44.17,54.35,3.5,44.97],[51.35,0,43.37,54.35,3,44.17],[51.35,0,42.57,54.35,2.5,43.37],[51.35,0,41.77,54.35,2,42.57],[51.35,0,40.97,54.35,1.5,41.77],[51.35,0,40.17,54.35,1,40.97],[51.35,0,39.37,54.35,0.5,40.17],[-58.61,0,-56.51,-47.1,4.5,-45.77],[-54.35,0,-45.77,-51.35,4,-44.97],[-54.35,0,-44.97,-51.35,3.5,-44.17],[-54.35,0,-44.17,-51.35,3,-43.37],[-54.35,0,-43.37,-51.35,2.5,-42.57],[-54.35,0,-42.57,-51.35,2,-41.77],[-54.35,0,-41.77,-51.35,1.5,-40.97],[-54.35,0,-40.97,-51.35,1,-40.17],[-54.35,0,-40.17,-51.35,0.5,-39.37],[26.05,0,23.2,39.39,8,33.13],[-39.39,0,-33.13,-26.05,8,-23.2],[-36.97,0,-113.14,-23.87,3.5,-101.67],[-31.92,0,-101.67,-28.92,3,-100.87],[-31.92,0,-100.87,-28.92,2.5,-100.07],[-31.92,0,-100.07,-28.92,2,-99.27],[-31.92,0,-99.27,-28.92,1.5,-98.47],[-31.92,0,-98.47,-28.92,1,-97.67],[-31.92,0,-97.67,-28.92,0.5,-96.87],[23.87,0,101.67,36.97,3.5,113.14],[28.92,0,100.87,31.92,3,101.67],[28.92,0,100.07,31.92,2.5,100.87],[28.92,0,99.27,31.92,2,100.07],[28.92,0,98.47,31.92,1.5,99.27],[28.92,0,97.67,31.92,1,98.47],[28.92,0,96.87,31.92,0.5,97.67],[-25.17,2.1,8.73,-17.17,2.6,16.73],[-25.02,0,8.88,-24.52,2.1,9.38],[-25.02,0,16.08,-24.52,2.1,16.58],[-17.82,0,8.88,-17.32,2.1,9.38],[-17.82,0,16.08,-17.32,2.1,16.58],[-22.67,0,16.73,-19.67,2.1,17.53],[-22.67,0,17.53,-19.67,1.6,18.33],[-22.67,0,18.33,-19.67,1.1,19.13],[-22.67,0,19.13,-19.67,0.6,19.93],[17.17,2.1,-16.73,25.17,2.6,-8.73],[17.32,0,-16.58,17.82,2.1,-16.08],[17.32,0,-9.38,17.82,2.1,-8.88],[24.52,0,-16.58,25.02,2.1,-16.08],[24.52,0,-9.38,25.02,2.1,-8.88],[19.67,0,-17.53,22.67,2.1,-16.73],[19.67,0,-18.33,22.67,1.6,-17.53],[19.67,0,-19.13,22.67,1.1,-18.33],[19.67,0,-19.93,22.67,0.6,-19.13],[102.34,2.1,-5.82,110.34,2.6,2.18],[102.49,0,-5.67,102.99,2.1,-5.17],[102.49,0,1.53,102.99,2.1,2.03],[109.69,0,-5.67,110.19,2.1,-5.17],[109.69,0,1.53,110.19,2.1,2.03],[110.34,0,-3.32,111.14,2.1,-0.32],[111.14,0,-3.32,111.94,1.6,-0.32],[111.94,0,-3.32,112.74,1.1,-0.32],[112.74,0,-3.32,113.54,0.6,-0.32],[-110.34,2.1,-2.18,-102.34,2.6,5.82],[-110.19,0,-2.03,-109.69,2.1,-1.53],[-110.19,0,5.17,-109.69,2.1,5.67],[-102.99,0,-2.03,-102.49,2.1,-1.53],[-102.99,0,5.17,-102.49,2.1,5.67],[-111.14,0,0.32,-110.34,2.1,3.32],[-111.94,0,0.32,-111.14,1.6,3.32],[-112.74,0,0.32,-111.94,1.1,3.32],[-113.54,0,0.32,-112.74,0.6,3.32],[90.72,2.1,63.63,98.72,2.6,71.63],[90.87,0,63.78,91.37,2.1,64.28],[90.87,0,70.98,91.37,2.1,71.48],[98.07,0,63.78,98.57,2.1,64.28],[98.07,0,70.98,98.57,2.1,71.48],[89.92,0,66.13,90.72,2.1,69.13],[89.12,0,66.13,89.92,1.6,69.13],[88.32,0,66.13,89.12,1.1,69.13],[87.52,0,66.13,88.32,0.6,69.13],[-98.72,2.1,-71.63,-90.72,2.6,-63.63],[-98.57,0,-71.48,-98.07,2.1,-70.98],[-98.57,0,-64.28,-98.07,2.1,-63.78],[-91.37,0,-71.48,-90.87,2.1,-70.98],[-91.37,0,-64.28,-90.87,2.1,-63.78],[-90.72,0,-69.13,-89.92,2.1,-66.13],[-89.92,0,-69.13,-89.12,1.6,-66.13],[-89.12,0,-69.13,-88.32,1.1,-66.13],[-88.32,0,-69.13,-87.52,0.6,-66.13],[-108.8,0,-53.51,-107.8,4,-52.51],[-109.8,3,-54.51,-106.8,5,-51.51],[-108.8,5,-53.51,-107.8,6,-52.51],[107.8,0,52.51,108.8,4,53.51],[106.8,3,51.51,109.8,5,54.51],[107.8,5,52.51,108.8,6,53.51],[-4.7,0,-30.68,-3.7,4,-29.68],[-5.7,3,-31.68,-2.7,5,-28.68],[-4.7,5,-30.68,-3.7,6,-29.68],[3.7,0,29.68,4.7,4,30.68],[2.7,3,28.68,5.7,5,31.68],[3.7,5,29.68,4.7,6,30.68],[9.31,0,6.11,10.31,4,7.11],[8.31,3,5.11,11.31,5,8.11],[9.31,5,6.11,10.31,6,7.11],[-10.31,0,-7.11,-9.31,4,-6.11],[-11.31,3,-8.11,-8.31,5,-5.11],[-10.31,5,-7.11,-9.31,6,-6.11],[89.31,0,-0.3,90.31,4,0.7],[88.31,3,-1.3,91.31,5,1.7],[89.31,5,-0.3,90.31,6,0.7],[-90.31,0,-0.7,-89.31,4,0.3],[-91.31,3,-1.7,-88.31,5,1.3],[-90.31,5,-0.7,-89.31,6,0.3],[-109.06,0,-96.62,-108.06,4,-95.62],[-110.06,3,-97.62,-107.06,5,-94.62],[-109.06,5,-96.62,-108.06,6,-95.62],[108.06,0,95.62,109.06,4,96.62],[107.06,3,94.62,110.06,5,97.62],[108.06,5,95.62,109.06,6,96.62],[-88.18,0,93.28,-87.18,4,94.28],[-89.18,3,92.28,-86.18,5,95.28],[-88.18,5,93.28,-87.18,6,94.28],[87.18,0,-94.28,88.18,4,-93.28],[86.18,3,-95.28,89.18,5,-92.28],[87.18,5,-94.28,88.18,6,-93.28],[89.58,0,46.46,90.58,4,47.46],[88.58,3,45.46,91.58,5,48.46],[89.58,5,46.46,90.58,6,47.46],[-90.58,0,-47.46,-89.58,4,-46.46],[-91.58,3,-48.46,-88.58,5,-45.46],[-90.58,5,-47.46,-89.58,6,-46.46],[75.02,0,-87,76.02,4,-86],[74.02,3,-88,77.02,5,-85],[75.02,5,-87,76.02,6,-86],[-76.02,0,86,-75.02,4,87],[-77.02,3,85,-74.02,5,88],[-76.02,5,86,-75.02,6,87],[-53.67,0,0.93,-52.67,4,1.93],[-54.67,3,-0.07,-51.67,5,2.93],[-53.67,5,0.93,-52.67,6,1.93],[52.67,0,-1.93,53.67,4,-0.93],[51.67,3,-2.93,54.67,5,0.07],[52.67,5,-1.93,53.67,6,-0.93],[-31.69,0,61.59,-30.69,4,62.59],[-32.69,3,60.59,-29.69,5,63.59],[-31.69,5,61.59,-30.69,6,62.59],[30.69,0,-62.59,31.69,4,-61.59],[29.69,3,-63.59,32.69,5,-60.59],[30.69,5,-62.59,31.69,6,-61.59],[-102.94,0,19.8,-101.94,4,20.8],[-103.94,3,18.8,-100.94,5,21.8],[-102.94,5,19.8,-101.94,6,20.8],[101.94,0,-20.8,102.94,4,-19.8],[100.94,3,-21.8,103.94,5,-18.8],[101.94,5,-20.8,102.94,6,-19.8],[31.48,0,76.16,32.48,4,77.16],[30.48,3,75.16,33.48,5,78.16],[31.48,5,76.16,32.48,6,77.16],[-32.48,0,-77.16,-31.48,4,-76.16],[-33.48,3,-78.16,-30.48,5,-75.16],[-32.48,5,-77.16,-31.48,6,-76.16],[-56.53,0,8.66,-55.53,4,9.66],[-57.53,3,7.66,-54.53,5,10.66],[-56.53,5,8.66,-55.53,6,9.66],[55.53,0,-9.66,56.53,4,-8.66],[54.53,3,-10.66,57.53,5,-7.66],[55.53,5,-9.66,56.53,6,-8.66],[-94.8,0,-58.82,-93.8,4,-57.82],[-95.8,3,-59.82,-92.8,5,-56.82],[-94.8,5,-58.82,-93.8,6,-57.82],[93.8,0,57.82,94.8,4,58.82],[92.8,3,56.82,95.8,5,59.82],[93.8,5,57.82,94.8,6,58.82],[101.61,0,-94.12,102.61,4,-93.12],[100.61,3,-95.12,103.61,5,-92.12],[101.61,5,-94.12,102.61,6,-93.12],[-102.61,0,93.12,-101.61,4,94.12],[-103.61,3,92.12,-100.61,5,95.12],[-102.61,5,93.12,-101.61,6,94.12],[108.08,0,90.6,109.08,4,91.6],[107.08,3,89.6,110.08,5,92.6],[108.08,5,90.6,109.08,6,91.6],[-109.08,0,-91.6,-108.08,4,-90.6],[-110.08,3,-92.6,-107.08,5,-89.6],[-109.08,5,-91.6,-108.08,6,-90.6],[44.02,0,-49.54,45.02,4,-48.54],[43.02,3,-50.54,46.02,5,-47.54],[44.02,5,-49.54,45.02,6,-48.54],[-45.02,0,48.54,-44.02,4,49.54],[-46.02,3,47.54,-43.02,5,50.54],[-45.02,5,48.54,-44.02,6,49.54],[-75.69,0,44.64,-74.69,4,45.64],[-76.69,3,43.64,-73.69,5,46.64],[-75.69,5,44.64,-74.69,6,45.64],[74.69,0,-45.64,75.69,4,-44.64],[73.69,3,-46.64,76.69,5,-43.64],[74.69,5,-45.64,75.69,6,-44.64],[35.58,0,65.75,36.58,4,66.75],[34.58,3,64.75,37.58,5,67.75],[35.58,5,65.75,36.58,6,66.75],[-36.58,0,-66.75,-35.58,4,-65.75],[-37.58,3,-67.75,-34.58,5,-64.75],[-36.58,5,-66.75,-35.58,6,-65.75],[19.01,0,12.64,20.01,4,13.64],[18.01,3,11.64,21.01,5,14.64],[19.01,5,12.64,20.01,6,13.64],[-20.01,0,-13.64,-19.01,4,-12.64],[-21.01,3,-14.64,-18.01,5,-11.64],[-20.01,5,-13.64,-19.01,6,-12.64],[-102.94,0,-86.23,-102.14,3.4,-82.93],[-102.94,0,-80.53,-102.14,3.4,-77.23],[-102.94,2.7,-82.93,-102.14,3.4,-80.53],[102.14,0,77.23,102.94,3.4,80.53],[102.14,0,82.93,102.94,3.4,86.23],[102.14,2.7,80.53,102.94,3.4,82.93],[-68.67,0,-55.42,-67.87,3.4,-52.12],[-68.67,0,-49.72,-67.87,3.4,-46.42],[-68.67,2.7,-52.12,-67.87,3.4,-49.72],[67.87,0,46.42,68.67,3.4,49.72],[67.87,0,52.12,68.67,3.4,55.42],[67.87,2.7,49.72,68.67,3.4,52.12],[62.97,0,0.66,66.27,3.4,1.46],[68.67,0,0.66,71.97,3.4,1.46],[66.27,2.7,0.66,68.67,3.4,1.46],[-71.97,0,-1.46,-68.67,3.4,-0.66],[-66.27,0,-1.46,-62.97,3.4,-0.66],[-68.67,2.7,-1.46,-66.27,3.4,-0.66],[-104.68,0,44.04,-103.88,3.4,47.34],[-104.68,0,49.74,-103.88,3.4,53.04],[-104.68,2.7,47.34,-103.88,3.4,49.74],[103.88,0,-53.04,104.68,3.4,-49.74],[103.88,0,-47.34,104.68,3.4,-44.04],[103.88,2.7,-49.74,104.68,3.4,-47.34],[-14.62,0,-92.18,-11.32,3.4,-91.38],[-8.92,0,-92.18,-5.62,3.4,-91.38],[-11.32,2.7,-92.18,-8.92,3.4,-91.38],[5.62,0,91.38,8.92,3.4,92.18],[11.32,0,91.38,14.62,3.4,92.18],[8.92,2.7,91.38,11.32,3.4,92.18],[-109.18,0,-28.35,-108.18,1.3,-27.35],[-108.13,0,-28.05,-107.13,1.3,-27.05],[108.18,0,27.35,109.18,1.3,28.35],[88.26,0,12.05,89.26,1.3,13.05],[89.31,0,12.35,90.31,1.3,13.35],[-89.26,0,-13.05,-88.26,1.3,-12.05],[103.48,0,-9.36,104.48,1.3,-8.36],[104.53,0,-9.06,105.53,1.3,-8.06],[-104.48,0,8.36,-103.48,1.3,9.36],[35.79,0,90.12,36.79,1.3,91.12],[-36.79,0,-91.12,-35.79,1.3,-90.12],[-35.74,0,-90.82,-34.74,1.3,-89.82],[-76,0,1.61,-75,1.3,2.61],[75,0,-2.61,76,1.3,-1.61],[-21.13,0,66.92,-20.13,1.3,67.92],[20.13,0,-67.92,21.13,1.3,-66.92],[-37.85,0,-94.6,-36.85,1.3,-93.6],[-36.8,0,-94.3,-35.8,1.3,-93.3],[36.85,0,93.6,37.85,1.3,94.6],[37.9,0,93.9,38.9,1.3,94.9],[-15.63,0,-100,-14.63,1.3,-99],[-14.58,0,-99.7,-13.58,1.3,-98.7],[14.63,0,99,15.63,1.3,100],[-94.38,0,-94.37,-93.38,1.3,-93.37],[93.38,0,93.37,94.38,1.3,94.37],[94.43,0,93.67,95.43,1.3,94.67],[32.09,0,-88.84,33.09,1.3,-87.84],[-33.09,0,87.84,-32.09,1.3,88.84],[-34.73,0,-54.37,-34.43,4.4,-54.07],[34.43,0,54.07,34.73,4.4,54.37],[100.31,0,-3.43,100.61,4.4,-3.13],[-100.61,0,3.13,-100.31,4.4,3.43],[-105.63,0,-6.68,-105.33,4.4,-6.38],[105.33,0,6.38,105.63,4.4,6.68],[8.67,0,-5.23,8.97,4.4,-4.93],[-8.97,0,4.93,-8.67,4.4,5.23],[41.82,0,52.1,43.32,1.2,53.6],[-43.32,0,-53.6,-41.82,1.2,-52.1],[72.75,0,94.79,74.25,1.2,96.29],[-74.25,0,-96.29,-72.75,1.2,-94.79],[41.26,0,-66.24,42.76,1.2,-64.74],[-42.76,0,64.74,-41.26,1.2,66.24],[48.51,0,-27.19,50.01,1.2,-25.69],[-50.01,0,25.69,-48.51,1.2,27.19],[-87.68,0,-34.17,-86.18,1.2,-32.67],[86.18,0,32.67,87.68,1.2,34.17],[-7.69,0,-86.53,-6.19,1.2,-85.03],[6.19,0,85.03,7.69,1.2,86.53],[18.09,0,61.46,19.59,1.2,62.96],[-19.59,0,-62.96,-18.09,1.2,-61.46],[42.76,0,25.78,44.26,1.2,27.28],[-44.26,0,-27.28,-42.76,1.2,-25.78],[-13.08,0,6.79,-11.58,1.2,8.29],[11.58,0,-8.29,13.08,1.2,-6.79],[14.86,0,16.67,16.36,1.2,18.17],[-16.36,0,-18.17,-14.86,1.2,-16.67],[-83.06,0,-103.47,-81.56,1.2,-101.97],[81.56,0,101.97,83.06,1.2,103.47],[20.09,0,-106.88,21.59,1.2,-105.38],[-21.59,0,105.38,-20.09,1.2,106.88],[87.79,0,24.55,89.29,1.2,26.05],[-89.29,0,-26.05,-87.79,1.2,-24.55],[-51.43,0,-107.06,-49.93,1.2,-105.56],[49.93,0,105.56,51.43,1.2,107.06],[-22.07,0,-53.16,-20.57,1.2,-51.66],[20.57,0,51.66,22.07,1.2,53.16],[-9.69,0,59.25,-8.19,1.2,60.75],[8.19,0,-60.75,9.69,1.2,-59.25],[50.76,0,-12.1,52.26,1.2,-10.6],[-52.26,0,10.6,-50.76,1.2,12.1],[100.79,0,-65.09,102.29,1.2,-63.59],[-102.29,0,63.59,-100.79,1.2,65.09],[77.13,0,60.17,78.63,1.2,61.67],[-78.63,0,-61.67,-77.13,1.2,-60.17],[89.53,0,-105.37,91.03,1.2,-103.87],[-91.03,0,103.87,-89.53,1.2,105.37],[-75.82,0,68.71,-74.32,1.2,70.21],[74.32,0,-70.21,75.82,1.2,-68.71],[62.86,0,40.65,64.36,1.2,42.15],[-64.36,0,-42.15,-62.86,1.2,-40.65],[107.7,0,45.56,109.2,1.2,47.06],[-109.2,0,-47.06,-107.7,1.2,-45.56],[12.82,0,-70.93,14.32,1.2,-69.43],[-14.32,0,69.43,-12.82,1.2,70.93],[25.56,0,-60.12,27.06,1.2,-58.62],[-27.06,0,58.62,-25.56,1.2,60.12],[-78.88,0,-22.5,-77.38,1.2,-21],[77.38,0,21,78.88,1.2,22.5],[11.08,0,-66.96,12.58,1.2,-65.46],[-12.58,0,65.46,-11.08,1.2,66.96],[68.39,0,-87.63,69.89,1.2,-86.13],[-69.89,0,86.13,-68.39,1.2,87.63],[-96.29,0,10.11,-94.79,1.2,11.61],[94.79,0,-11.61,96.29,1.2,-10.11],[-4.09,0,73.96,-2.59,1.2,75.46],[2.59,0,-75.46,4.09,1.2,-73.96]],"comp":[[-38,0,-37,38,14,-34],[-38,0,34,38,14,37],[-37,0,-38,-34,14,38],[34,0,-38,37,14,38],[-4,3,-4,4,3.5,4],[-4,0,-4,-3.2,3,-3.2],[-4,0,3.2,-3.2,3,4],[3.2,0,-4,4,3,-3.2],[3.2,0,3.2,4,3,4],[-4,3.5,-4,4,4.4,-3.7],[-4,3.5,3.7,4,4.4,4],[4,0,-1.5,4.8,3,1.5],[4.8,0,-1.5,5.6,2.5,1.5],[5.6,0,-1.5,6.4,2,1.5],[6.4,0,-1.5,7.2,1.5,1.5],[7.2,0,-1.5,8,1,1.5],[8,0,-1.5,8.8,0.5,1.5],[-4.8,0,-1.5,-4,3,1.5],[-5.6,0,-1.5,-4.8,2.5,1.5],[-6.4,0,-1.5,-5.6,2,1.5],[-7.2,0,-1.5,-6.4,1.5,1.5],[-8,0,-1.5,-7.2,1,1.5],[-8.8,0,-1.5,-8,0.5,1.5],[1.28,0,-12.31,3.38,2.1,-10.21],[-3.38,0,10.21,-1.28,2.1,12.31],[16.25,0,-11.16,18.84,2.6,-8.56],[-18.84,0,8.56,-16.25,2.6,11.16],[19.61,0,14.13,21.95,2.34,16.47],[-21.95,0,-16.47,-19.61,2.34,-14.13],[-20.62,0,-9.62,-18.4,2.22,-7.4],[18.4,0,7.4,20.62,2.22,9.62],[5.61,0,-20.17,7.31,1.7,-18.46],[-7.31,0,18.46,-5.61,1.7,20.17],[21.82,0,-11.89,23.4,1.57,-10.32],[-23.4,0,10.32,-21.82,1.57,11.89],[15.83,0,-21.74,17.36,1.53,-20.21],[-17.36,0,20.21,-15.83,1.53,21.74],[20.62,0,-19.89,22.85,2.23,-17.66],[-22.85,0,17.66,-20.62,2.23,19.89],[-11.9,0,-16.66,-9.4,2.5,-14.16],[-11.4,2.5,-16.16,-9.9,4,-14.66],[9.4,0,14.16,11.9,2.5,16.66],[1.09,0,-18.6,2.94,1.85,-16.76],[1.46,1.85,-18.23,2.57,2.95,-17.13],[-2.94,0,16.76,-1.09,1.85,18.6],[-13.14,0,-10.32,-11.72,1.43,-8.89],[11.72,0,8.89,13.14,1.43,10.32],[7.6,0,20.55,13.6,2.6,23.05],[-13.6,0,-23.05,-7.6,2.6,-20.55],[17.52,0,18.54,23.52,2.6,21.04],[-23.52,0,-21.04,-17.52,2.6,-18.54],[17.27,0,3.24,23.27,2.6,5.74],[-23.27,0,-5.74,-17.27,2.6,-3.24],[25.29,0,-12.09,25.99,2.91,-1.36],[-25.99,0,1.36,-25.29,2.91,12.09],[-15.2,0,15.78,-8.37,2.19,16.48],[8.37,0,-16.48,15.2,2.19,-15.78],[-12.42,0,-5.75,-11.72,2.41,1.03],[11.72,0,-1.03,12.42,2.41,5.75],[-4.59,0,-21.35,3.13,2.41,-20.65],[-3.13,0,20.65,4.59,2.41,21.35],[-17.37,0,3.96,-10.96,2.6,4.66],[10.96,0,-4.66,17.37,2.6,-3.96],[-6.38,0,-16.7,-5.68,2.39,-5.03],[5.68,0,5.03,6.38,2.39,16.7],[22.83,0,-8.35,23.63,3.4,-5.05],[22.83,0,-2.65,23.63,3.4,0.65],[22.83,2.7,-5.05,23.63,3.4,-2.65],[-23.63,0,-0.65,-22.83,3.4,2.65],[-23.63,0,5.05,-22.83,3.4,8.35],[-23.63,2.7,2.65,-22.83,3.4,5.05],[0.92,0,-8.34,4.22,3.4,-7.54],[6.62,0,-8.34,9.92,3.4,-7.54],[4.22,2.7,-8.34,6.62,3.4,-7.54],[-9.92,0,7.54,-6.62,3.4,8.34],[-4.22,0,7.54,-0.92,3.4,8.34],[-6.62,2.7,7.54,-4.22,3.4,8.34],[-17.12,0,0.11,-16.12,1.3,1.11],[-16.07,0,0.41,-15.07,1.3,1.41],[16.12,0,-1.11,17.12,1.3,-0.11],[26.14,0,10.89,27.14,1.3,11.89],[-27.14,0,-11.89,-26.14,1.3,-10.89],[15.36,0,12.23,16.36,1.3,13.23],[-16.36,0,-13.23,-15.36,1.3,-12.23],[27.08,0,6.23,27.38,4.4,6.53],[-27.38,0,-6.53,-27.08,4.4,-6.23],[-1.58,0,-17.61,-1.28,4.4,-17.31],[1.28,0,17.31,1.58,4.4,17.61],[6.16,0,-13.13,6.46,4.4,-12.83],[-6.46,0,12.83,-6.16,4.4,13.13],[-19.69,0,13.16,-18.19,1.2,14.66],[18.19,0,-14.66,19.69,1.2,-13.16],[-27.43,0,-19.32,-25.93,1.2,-17.82],[25.93,0,17.82,27.43,1.2,19.32]],"rig":[[-28,5.4,-28,28,6,28],[-24.7,0,-24.7,-23.3,5.4,-23.3],[-24.7,0,-8.7,-23.3,5.4,-7.3],[-24.7,0,7.3,-23.3,5.4,8.7],[-24.7,0,23.3,-23.3,5.4,24.7],[-8.7,0,-24.7,-7.3,5.4,-23.3],[-8.7,0,-8.7,-7.3,5.4,-7.3],[-8.7,0,7.3,-7.3,5.4,8.7],[-8.7,0,23.3,-7.3,5.4,24.7],[7.3,0,-24.7,8.7,5.4,-23.3],[7.3,0,-8.7,8.7,5.4,-7.3],[7.3,0,7.3,8.7,5.4,8.7],[7.3,0,23.3,8.7,5.4,24.7],[23.3,0,-24.7,24.7,5.4,-23.3],[23.3,0,-8.7,24.7,5.4,-7.3],[23.3,0,7.3,24.7,5.4,8.7],[23.3,0,23.3,24.7,5.4,24.7],[34,5.4,-10,46,6,10],[-46,5.4,-10,-34,6,10],[-10,5.4,34,10,6,46],[-10,5.4,-46,10,6,-34],[28,5.4,-2,34,6,2],[-34,5.4,-2,-28,6,2],[-2,5.4,28,2,6,34],[-2,5.4,-34,2,6,-28],[-36.6,0,-8.6,-35.4,5.4,-7.4],[-44.6,0,-8.6,-43.4,5.4,-7.4],[-8.6,0,-36.6,-7.4,5.4,-35.4],[-8.6,0,-44.6,-7.4,5.4,-43.4],[-36.6,0,7.4,-35.4,5.4,8.6],[-44.6,0,7.4,-43.4,5.4,8.6],[7.4,0,-36.6,8.6,5.4,-35.4],[7.4,0,-44.6,8.6,5.4,-43.4],[35.4,0,-8.6,36.6,5.4,-7.4],[43.4,0,-8.6,44.6,5.4,-7.4],[-8.6,0,35.4,-7.4,5.4,36.6],[-8.6,0,43.4,-7.4,5.4,44.6],[35.4,0,7.4,36.6,5.4,8.6],[43.4,0,7.4,44.6,5.4,8.6],[7.4,0,35.4,8.6,5.4,36.6],[7.4,0,43.4,8.6,5.4,44.6],[-14,11.4,-14,14,12,14],[-10.6,6,-10.6,-9.4,11.4,-9.4],[-10.6,6,9.4,-9.4,11.4,10.6],[9.4,6,-10.6,10.6,11.4,-9.4],[9.4,6,9.4,10.6,11.4,10.6],[-8,12,-8,-7,36,-7],[-8,12,-3,-7,36,-2],[-3,12,-8,-2,36,-7],[-3,12,-3,-2,36,-2],[10.3,12,10.3,11.7,24,11.7],[-12,12,10,-10,14,12],[-11.7,12,7.9,-10.3,13.4,9.3],[10,12,-13,12,14,-11],[28,0,14.5,28.8,5.5,17.5],[28.8,0,14.5,29.6,5,17.5],[29.6,0,14.5,30.4,4.5,17.5],[30.4,0,14.5,31.2,4,17.5],[31.2,0,14.5,32,3.5,17.5],[32,0,14.5,32.8,3,17.5],[32.8,0,14.5,33.6,2.5,17.5],[33.6,0,14.5,34.4,2,17.5],[34.4,0,14.5,35.2,1.5,17.5],[35.2,0,14.5,36,1,17.5],[36,0,14.5,36.8,0.5,17.5],[-28.8,0,-17.5,-28,5.5,-14.5],[-29.6,0,-17.5,-28.8,5,-14.5],[-30.4,0,-17.5,-29.6,4.5,-14.5],[-31.2,0,-17.5,-30.4,4,-14.5],[-32,0,-17.5,-31.2,3.5,-14.5],[-32.8,0,-17.5,-32,3,-14.5],[-33.6,0,-17.5,-32.8,2.5,-14.5],[-34.4,0,-17.5,-33.6,2,-14.5],[-35.2,0,-17.5,-34.4,1.5,-14.5],[-36,0,-17.5,-35.2,1,-14.5],[-36.8,0,-17.5,-36,0.5,-14.5],[14.5,0,28,17.5,5.5,28.8],[14.5,0,28.8,17.5,5,29.6],[14.5,0,29.6,17.5,4.5,30.4],[14.5,0,30.4,17.5,4,31.2],[14.5,0,31.2,17.5,3.5,32],[14.5,0,32,17.5,3,32.8],[14.5,0,32.8,17.5,2.5,33.6],[14.5,0,33.6,17.5,2,34.4],[14.5,0,34.4,17.5,1.5,35.2],[14.5,0,35.2,17.5,1,36],[14.5,0,36,17.5,0.5,36.8],[-17.5,0,-28.8,-14.5,5.5,-28],[-17.5,0,-29.6,-14.5,5,-28.8],[-17.5,0,-30.4,-14.5,4.5,-29.6],[-17.5,0,-31.2,-14.5,4,-30.4],[-17.5,0,-32,-14.5,3.5,-31.2],[-17.5,0,-32.8,-14.5,3,-32],[-17.5,0,-33.6,-14.5,2.5,-32.8],[-17.5,0,-34.4,-14.5,2,-33.6],[-17.5,0,-35.2,-14.5,1.5,-34.4],[-17.5,0,-36,-14.5,1,-35.2],[-17.5,0,-36.8,-14.5,0.5,-36],[38.5,0,10,41.5,5.5,10.8],[38.5,0,10.8,41.5,5,11.6],[38.5,0,11.6,41.5,4.5,12.4],[38.5,0,12.4,41.5,4,13.2],[38.5,0,13.2,41.5,3.5,14],[38.5,0,14,41.5,3,14.8],[38.5,0,14.8,41.5,2.5,15.6],[38.5,0,15.6,41.5,2,16.4],[38.5,0,16.4,41.5,1.5,17.2],[38.5,0,17.2,41.5,1,18],[38.5,0,18,41.5,0.5,18.8],[-41.5,0,-10.8,-38.5,5.5,-10],[-41.5,0,-11.6,-38.5,5,-10.8],[-41.5,0,-12.4,-38.5,4.5,-11.6],[-41.5,0,-13.2,-38.5,4,-12.4],[-41.5,0,-14,-38.5,3.5,-13.2],[-41.5,0,-14.8,-38.5,3,-14],[-41.5,0,-15.6,-38.5,2.5,-14.8],[-41.5,0,-16.4,-38.5,2,-15.6],[-41.5,0,-17.2,-38.5,1.5,-16.4],[-41.5,0,-18,-38.5,1,-17.2],[-41.5,0,-18.8,-38.5,0.5,-18],[10,0,38.5,10.8,5.5,41.5],[10.8,0,38.5,11.6,5,41.5],[11.6,0,38.5,12.4,4.5,41.5],[12.4,0,38.5,13.2,4,41.5],[13.2,0,38.5,14,3.5,41.5],[14,0,38.5,14.8,3,41.5],[14.8,0,38.5,15.6,2.5,41.5],[15.6,0,38.5,16.4,2,41.5],[16.4,0,38.5,17.2,1.5,41.5],[17.2,0,38.5,18,1,41.5],[18,0,38.5,18.8,0.5,41.5],[-10.8,0,-41.5,-10,5.5,-38.5],[-11.6,0,-41.5,-10.8,5,-38.5],[-12.4,0,-41.5,-11.6,4.5,-38.5],[-13.2,0,-41.5,-12.4,4,-38.5],[-14,0,-41.5,-13.2,3.5,-38.5],[-14.8,0,-41.5,-14,3,-38.5],[-15.6,0,-41.5,-14.8,2.5,-38.5],[-16.4,0,-41.5,-15.6,2,-38.5],[-17.2,0,-41.5,-16.4,1.5,-38.5],[-18,0,-41.5,-17.2,1,-38.5],[-18.8,0,-41.5,-18,0.5,-38.5],[14,6,-7.5,14.8,11.5,-4.5],[14.8,6,-7.5,15.6,11,-4.5],[15.6,6,-7.5,16.4,10.5,-4.5],[16.4,6,-7.5,17.2,10,-4.5],[17.2,6,-7.5,18,9.5,-4.5],[18,6,-7.5,18.8,9,-4.5],[18.8,6,-7.5,19.6,8.5,-4.5],[19.6,6,-7.5,20.4,8,-4.5],[20.4,6,-7.5,21.2,7.5,-4.5],[21.2,6,-7.5,22,7,-4.5],[22,6,-7.5,22.8,6.5,-4.5],[-14.8,6,4.5,-14,11.5,7.5],[-15.6,6,4.5,-14.8,11,7.5],[-16.4,6,4.5,-15.6,10.5,7.5],[-17.2,6,4.5,-16.4,10,7.5],[-18,6,4.5,-17.2,9.5,7.5],[-18.8,6,4.5,-18,9,7.5],[-19.6,6,4.5,-18.8,8.5,7.5],[-20.4,6,4.5,-19.6,8,7.5],[-21.2,6,4.5,-20.4,7.5,7.5],[-22,6,4.5,-21.2,7,7.5],[-22.8,6,4.5,-22,6.5,7.5],[40.75,0,21,43.25,2.6,27],[-43.25,0,-27,-40.75,2.6,-21],[40.75,0,-27,43.25,2.6,-21],[-43.25,0,21,-40.75,2.6,27],[19,0,40.75,25,2.6,43.25],[-25,0,-43.25,-19,2.6,-40.75],[19,0,-43.25,25,2.6,-40.75],[-25,0,40.75,-19,2.6,43.25],[-17.25,0,-3,-14.75,2.6,3],[14.75,0,-3,17.25,2.6,3],[-23,6,-21.25,-17,8.6,-18.75],[-17,0,-17,-15,2,-15],[-47,0,-47,-45,2,-45],[-46.7,2,-46.7,-45.3,3.4,-45.3],[-23,6,18.75,-17,8.6,21.25],[-17,0,15,-15,2,17],[-47,0,45,-45,2,47],[-46.7,2,45.3,-45.3,3.4,46.7],[17,6,-21.25,23,8.6,-18.75],[15,0,-17,17,2,-15],[45,0,-47,47,2,-45],[45.3,2,-46.7,46.7,3.4,-45.3],[17,6,18.75,23,8.6,21.25],[15,0,15,17,2,17],[45,0,45,47,2,47],[45.3,2,45.3,46.7,3.4,46.7],[21,6,7,23,8,9],[-23,6,-9,-21,8,-7],[21.3,6,9.5,22.7,7.4,10.9],[-22.7,6,-10.9,-21.3,7.4,-9.5],[-3.6,0,13.4,-2.4,1.4,14.6],[2.4,0,-14.6,3.6,1.4,-13.4],[-0.6,0,13.4,0.6,1.4,14.6],[-0.6,0,-14.6,0.6,1.4,-13.4],[2.4,0,13.4,3.6,1.4,14.6],[-3.6,0,-14.6,-2.4,1.4,-13.4]]};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === "OPTIONS") return new Response(null, {headers:CORS});
      if (url.pathname.startsWith("/auth/")) return await handleAuth(request,env,url);
      if (url.pathname === "/health") return Response.json({ok:true,service:"W FIRE ASCEND multiplayer",protocol:8,maxPlayers:10},{headers:CORS});
      if (url.pathname === "/rooms" && request.method === "GET") {
        const result=await env.ACCOUNTS_DB.prepare("SELECT code,name,max_players,bots_enabled,bot_count,bot_diff,players,created_at FROM room_directory WHERE players>0 ORDER BY created_at DESC LIMIT 100").all();
        return Response.json({ok:true,rooms:result.results||[]},{headers:CORS});
      }
      if (url.pathname === "/room" && request.headers.get("Upgrade") === "websocket") {
        const room = (url.searchParams.get("code") || "").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,8);
        if (room.length < 4) return new Response("Código inválido",{status:400,headers:CORS});
        return env.GAME_ROOM.getByName(room).fetch(request);
      }
      return Response.json({service:"W FIRE ASCEND multiplayer",protocol:7,endpoints:["/health","/room?code=ABCD","/auth/register","/auth/login","/auth/me","/auth/profile","/auth/recover","/auth/claim-owner"]},{headers:CORS});
    } catch (error) {
      console.error("WFA request failure", {path:url.pathname, message:String(error?.message || error), stack:String(error?.stack || "")});
      if (url.pathname.startsWith("/auth/")) {
        return Response.json({error:"Falha interna no serviço de contas.",detail:String(error?.message || error)},{status:500,headers:CORS});
      }
      return new Response("Falha interna no serviço.",{status:500,headers:CORS});
    }
  }
};

export class GameRoom extends DurableObject {
  constructor(ctx,env) { super(ctx,env); this.env=env; this.match=null; this.roomConfig=null; this.botPlayers=[]; ctx.blockConcurrencyWhile(async()=>{this.match=await ctx.storage.get("match")||null; this.roomConfig=await ctx.storage.get("roomConfig")||null;const saved=await ctx.storage.get("bots")||[];this.botPlayers=saved.map(p=>this.makeBotEntry(p));}); }
  async fetch(request) {
    if(request.headers.get("Upgrade")!=="websocket") return new Response("WebSocket required",{status:426});
    const u=new URL(request.url), name=(u.searchParams.get("name")||"Player").replace(/[^\p{L}\p{N} _-]/gu,"").trim().slice(0,18)||"Player";
    const code=(u.searchParams.get("code")||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,8);
    const passHash=String(u.searchParams.get("pass")||"").slice(0,64);
    const sockets=this.ctx.getWebSockets(), roster=this.players();
    if(!this.roomConfig){
      if(roster.length) return new Response("Sala indisponível",{status:404});
      const roomName=String(u.searchParams.get("roomName")||"Sala").replace(/[^\p{L}\p{N} _-]/gu,"").trim().slice(0,32)||"Sala";
      if(!/^[a-f0-9]{64}$/i.test(passHash)) return new Response("Senha inválida",{status:400});
      const maxPlayers=Math.max(2,Math.min(10,Number(u.searchParams.get("maxPlayers"))||10));
      this.roomConfig={code,name:roomName,passHash,maxPlayers,botsEnabled:u.searchParams.get("bots")==="1",botCount:Math.max(0,Math.min(8,Number(u.searchParams.get("botCount"))||0)),botDiff:["easy","medium","hard","expert"].includes(u.searchParams.get("botDiff"))?u.searchParams.get("botDiff"):"medium",createdAt:Date.now()};
      await this.ctx.storage.put("roomConfig",this.roomConfig);
    }
    if(passHash!==this.roomConfig.passHash)return new Response("Senha incorreta",{status:403});
    if(sockets.length>=this.roomConfig.maxPlayers)return new Response("Sala cheia",{status:409});
    if(this.match&&sockets.length>0)return new Response("A partida desta sala já começou",{status:409});
    if(this.match)await this.clearMatch();
    const counts=[0,1].map(t=>roster.filter(p=>p.team===t).length), team=counts[0]<=counts[1]?0:1;
    const player={id:crypto.randomUUID(),name,team,host:roster.length===0,joinedAt:Date.now(),...freshState()};
    const pair=new WebSocketPair(),[client,server]=Object.values(pair); this.ctx.acceptWebSocket(server); server.serializeAttachment(player);
    await this.env.ACCOUNTS_DB.prepare("INSERT INTO room_directory(code,name,pass_hash,max_players,bots_enabled,bot_count,bot_diff,players,created_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET players=excluded.players").bind(this.roomConfig.code,this.roomConfig.name,this.roomConfig.passHash,this.roomConfig.maxPlayers,this.roomConfig.botsEnabled?1:0,this.roomConfig.botCount,this.roomConfig.botDiff,this.ctx.getWebSockets().length,this.roomConfig.createdAt).run();
    this.send(server,{type:"welcome",protocol:8,player:this.publicPlayer(player),players:this.publicPlayers(),match:null,room:this.publicRoom()});
    this.broadcast({type:"player_joined",player:this.publicPlayer(player),players:this.publicPlayers(),room:this.publicRoom()},server);
    return new Response(null,{status:101,webSocket:client});
  }
  makeBotEntry(p){
    const holder={p},ws={readyState:1,serializeAttachment(value){holder.p=value;},deserializeAttachment(){return holder.p;},send(){},close(){}};
    return{ws,get p(){return holder.p},set p(value){holder.p=value}};
  }
  entries(except=null){
    const online=this.ctx.getWebSockets().filter(w=>w!==except).map(ws=>{try{return{ws,p:ws.deserializeAttachment()}}catch{return null}}).filter(e=>e&&e.p);
    return online.concat(this.botPlayers.filter(b=>b.ws!==except));
  }
  players(){return this.entries().map(e=>e.p)}
  publicPlayer(p){return{id:p.id,name:p.name,team:p.team,host:!!p.host,isBot:!!p.isBot,hp:p.hp,dead:!!p.dead,money:p.money||0,ownedWeapons:p.ownedWeapons||["pulse"],currentWeapon:p.currentWeapon||"pulse"}}
  publicPlayers(){return this.players().map(p=>this.publicPlayer(p))}
  publicRoom(){const c=this.roomConfig||{};return{name:c.name||"Sala",maxPlayers:c.maxPlayers||10,botsEnabled:!!c.botsEnabled,botCount:c.botCount||0,botDiff:c.botDiff||"medium",players:this.ctx.getWebSockets().length}}
  send(ws,d){try{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(d))}catch{}}
  broadcast(d,except=null){for(const ws of this.ctx.getWebSockets())if(ws!==except)this.send(ws,d)}
  async save(){await this.ctx.storage.put("match",this.match)}
  async saveBots(){await this.ctx.storage.put("bots",this.botPlayers.map(b=>b.p))}
  async clearMatch(){this.match=null;this.botPlayers=[];await this.ctx.storage.delete("match");await this.ctx.storage.delete("bots");await this.ctx.storage.deleteAlarm();}
  botBlocked(mapId,x,z){
    return (MAPS[mapId]||[]).some(b=>x+.45>b[0]&&x-.45<b[3]&&z+.45>b[2]&&z-.45<b[5]&&1.7>b[1]&&0<b[4]);
  }
  botSpawn(mapId,team,index=0){
    const size=MAP_INFO[mapId]?.size||64,cx=(team===0?-.27:.27)*size;
    for(let tries=0;tries<300;tries++){
      const x=cx+(Math.random()-.5)*size*.36,z=(Math.random()-.5)*size*.72;
      if(Math.hypot(x,z)<5||this.botBlocked(mapId,x,z))continue;
      if(this.entries().some(e=>e.p.position&&Math.hypot(e.p.position.x-x,e.p.position.z-z)<3))continue;
      return{x,y:0,z};
    }
    return{x:cx,y:0,z:(index%2?1:-1)*size*.2};
  }
  async tickBots(){
    const m=this.match;if(!m||!this.botPlayers.length||m.phase!=="live")return;
    const rules=MODES[m.mode],matchId=m.id,now=Date.now(),dt=.25;
    for(const entry of this.botPlayers){
      if(!this.match||this.match.id!==matchId)return;
      const p=entry.ws.deserializeAttachment();if(!p)continue;
      if(p.dead){
        if(rules.nores||now<(p.respawnAt||0))continue;
        p.dead=false;p.hp=MAX_HP;p.heals=0;p.armor=0;p.helmet=false;p.nades=[];p.thrown=0;p.utils={frag:1,smoke:0,flash:0};resetPlayerAmmo(p);p.position=this.botSpawn(m.map,p.team);
      }
      if(!p.position)p.position=this.botSpawn(m.map,p.team);
      const targets=this.entries(entry.ws).filter(e=>!e.p.dead&&e.p.position&&(e.p.isBot||e.p.lastStateAt>0)&&(rules.t==="ffa"||e.p.team!==p.team));
      if(!targets.length)continue;
      targets.sort((a,b)=>Math.hypot(a.p.position.x-p.position.x,a.p.position.z-p.position.z)-Math.hypot(b.p.position.x-p.position.x,b.p.position.z-p.position.z));
      const target=targets[0].p,dx=target.position.x-p.position.x,dz=target.position.z-p.position.z;
      let horizontal=Math.hypot(dx,dz),dy=(target.position.y+target.h*.62)-(p.position.y+p.h-.15);
      const diff=this.roomConfig?.botDiff||"medium",speed=diff==="easy"?4:diff==="hard"?6.3:diff==="expert"?7:5.2;
      if(horizontal>9){
        const step=Math.min(horizontal-8,speed*dt),nx=p.position.x+dx/horizontal*step,nz=p.position.z+dz/horizontal*step;
        if(!this.botBlocked(m.map,nx,p.position.z))p.position.x=nx;
        else if(!this.botBlocked(m.map,p.position.x,nz))p.position.z=nz;
        else if(!this.botBlocked(m.map,p.position.x+dz/horizontal*step,p.position.z-dx/horizontal*step)){p.position.x+=dz/horizontal*step;p.position.z-=dx/horizontal*step;}
      }
      horizontal=Math.hypot(target.position.x-p.position.x,target.position.z-p.position.z);
      dy=(target.position.y+target.h*.62)-(p.position.y+p.h-.15);
      const spread=diff==="easy"?.09:diff==="hard"?.025:diff==="expert"?.008:.05;
      const yaw=Math.atan2(-(target.position.x-p.position.x),-(target.position.z-p.position.z))+(Math.random()-.5)*spread;
      const pitch=Math.atan2(dy,Math.max(.01,horizontal))+(Math.random()-.5)*spread*.6;
      p.rotation={y:yaw,p:Math.max(-1.5,Math.min(1.5,pitch))};p.lastStateAt=now;
      this.broadcast({type:"state",playerId:p.id,team:p.team,position:p.position,rotation:p.rotation,h:p.h,w:p.w,moving:horizontal>9},entry.ws);
      const weapon=WEAPONS[p.w],distance=Math.hypot(horizontal,dy);
      if(weapon&&distance<weapon[3]*.78){
        const ammo=p.ammo?.[p.w];
        if(ammo)finishReload(p,p.w,weapon,ammo,now);
        if(!weapon[5]&&ammo&&ammo.mag<=0&&ammo.res>0&&!isReloading(p,p.w,now))reloadMap(p)[p.w]=now+weapon[8]*1000;
        else if(weapon[5]||ammo?.mag>0){
          const dir={x:-Math.sin(p.rotation.y)*Math.cos(p.rotation.p),y:Math.sin(p.rotation.p),z:-Math.cos(p.rotation.y)*Math.cos(p.rotation.p)};
          await this.resolveFire(entry.ws,p,{weapon:p.w,directions:Array.from({length:weapon[1]},()=>dir)});
        }
      }
      entry.ws.serializeAttachment(p);
    }
    if(this.match&&this.match.id===matchId){await this.saveBots();await this.save();}
  }

  async webSocketMessage(ws,raw){
    let d;try{d=JSON.parse(typeof raw==="string"?raw:new TextDecoder().decode(raw))}catch{return}
    const p=ws.deserializeAttachment();if(!p||!d||typeof d.type!=="string")return;
    if(d.type==="auth"){
      if(p.userId)return this.send(ws,{type:"auth_result",ok:false,message:"Esta conexão já está associada a uma conta."});
      const token=String(d.token||"");
      if(!/^[a-f0-9]{64}$/i.test(token))return this.send(ws,{type:"auth_result",ok:false,message:"Sessão inválida."});
      const row=await this.env.ACCOUNTS_DB.prepare("SELECT s.expires_at,u.id,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?").bind(await shaHex(token)).first();
      if(!row||row.expires_at<Date.now())return this.send(ws,{type:"auth_result",ok:false,message:"Sessão expirada."});
      p.userId=row.id;p.username=row.username;ws.serializeAttachment(p);
      if(this.match){this.match.participants=this.match.participants||{};this.match.participants[p.id]={userId:p.userId,team:p.team,name:p.name};await this.save();}
      return this.send(ws,{type:"auth_result",ok:true,username:row.username});
    }
    if(d.type==="state")return this.onState(ws,p,d);
    if(d.type==="fire")return this.resolveFire(ws,p,d);
    if(d.type==="reload"){
      const id=String(d.weapon||""),weapon=WEAPONS[id],ammo=p.ammo?.[id],now=Date.now();
      if(!this.match||p.dead||!weapon||p.w!==id||!ammo||isReloading(p,id,now)||weapon[5]||ammo.mag>=weapon[6]||ammo.res<=0)return;
      reloadMap(p)[id]=now+weapon[8]*1000;ws.serializeAttachment(p);
      return;
    }
    if(d.type==="died"){ if(this.match&&!p.dead&&d.life===p.life){this.match.deaths=this.match.deaths||{};this.match.deaths[p.id]=(this.match.deaths[p.id]||0)+1;this.kill(p);ws.serializeAttachment(p);
        this.dropFlag(p);this.broadcast({type:"combat_event",shooterId:null,targetId:p.id,amount:0,head:false,killed:true,targetHp:0,targetLife:p.life},ws);await this.checkWinner();} return; }
    if(d.type==="nade")return this.onNade(ws,p,d);
    if(d.type==="boom")return this.onBoom(ws,p,d);
    if(d.type==="loot")return this.onLoot(ws,p,d);
    if(d.type==="gear")return this.buyItem(ws,p,d,"gear");
    if(d.type==="buy_weapon")return this.buyItem(ws,p,d,"weapon");
    if(d.type==="buy_gear")return this.buyItem(ws,p,d,"gear");
    if(d.type==="buy_utility")return this.buyItem(ws,p,d,"utility");
    if(d.type==="heal"){
      if(!this.match||p.dead)return;const now=Date.now();
      if(p.heals>=3)return;p.heals++;p.hp=Math.min(MAX_HP,p.hp+80);
      ws.serializeAttachment(p);return;
    }
    if(d.type==="round_live"){await this.goLive();return;}
    if(d.type==="start_match")return this.startMatch(ws,p,d);
    if(d.type==="chat"){const message=String(d.message||"").trim().slice(0,160);if(message)this.broadcast({type:"chat",playerId:p.id,name:p.name,message});}
  }

  buyItem(ws,p,d,kind){
    const m=this.match;if(!m||m.phase!=="buy")return this.send(ws,{type:"buy_result",ok:false,message:"A fase de compra terminou."});
    const prices={weapon:{pulse:0,sting:900,zip:1100,bal9:1300,breach:1500,scatter:1800,burst:2100,dmr:2500,ar:2700,hawk:3000,storm:3200,bolt:3500},gear:{vest:650,helmet:350},utility:{frag:300,smoke:300,flash:250}};
    const item=String(d.item||"");const cost=prices[kind]?.[item];if(cost===undefined)return this.send(ws,{type:"buy_result",ok:false,message:"Item inválido."});
    if(kind==="weapon"&&!WEAPONS[item])return this.send(ws,{type:"buy_result",ok:false,message:"Arma indisponível."});
    if((p.money||0)<cost)return this.send(ws,{type:"buy_result",ok:false,message:"Créditos insuficientes."});
    p.money=(p.money||0)-cost;
    if(kind==="weapon"){p.ownedWeapons=Array.isArray(p.ownedWeapons)?p.ownedWeapons:["pulse"];p.ownedWeapons=[...p.ownedWeapons.filter(id=>id!==item),item].slice(-2);p.currentWeapon=item;p.w=item;p.ammo=p.ammo&&typeof p.ammo==="object"?p.ammo:{};p.ammo[item]={mag:WEAPONS[item][6],res:WEAPONS[item][7]};delete reloadMap(p)[item];}
    if(kind==="gear"){if(item==="vest")p.armor=100;else p.helmet=true;}
    if(kind==="utility"){p.nades=Array.isArray(p.nades)?p.nades:[];p.nades.push(item);p.utils=p.utils&&typeof p.utils==="object"?p.utils:{frag:0,smoke:0,flash:0};p.utils[item]=(p.utils[item]||0)+1;}
    ws.serializeAttachment(p);this.send(ws,{type:"buy_result",ok:true,money:p.money,weapon:kind==="weapon"?item:null,kind,item,armor:p.armor,helmet:p.helmet,nades:p.nades,message:"Compra confirmada."});
  }
  async startMatch(ws,p,d){
    const fail=(code,message)=>this.send(ws,{type:"error",code,message});
    if(!p.host)return fail("HOST_ONLY","Somente o líder da sala pode iniciar.");
    const humans=this.entries().filter(e=>!e.p.isBot);
    const requestedBots=this.roomConfig?.botsEnabled?Math.max(0,Math.min(8,Number(this.roomConfig.botCount)||0)):0;
    const botCount=Math.min(requestedBots,Math.max(0,(this.roomConfig?.maxPlayers||10)-humans.length));
    if(humans.length+botCount<2)return fail("NEED_PLAYERS","São necessários pelo menos 2 participantes humanos ou bots habilitados.");
    if(this.match)return fail("ALREADY_STARTED","A partida já foi iniciada.");
    const mode=Object.hasOwn(MODES,d.mode)?d.mode:"tdm", rules=MODES[mode];
    let map=Object.hasOwn(MAPS,d.map)?d.map:rules.map; if(rules.map==="br")map="br";
    const now=Date.now();
    this.match={id:crypto.randomUUID(),mode,map,diff:safeText(d.diff,16,"medium"),startedAt:now,round:1,roundLimit:d.roundLimit===30?30:15,roundWins:[0,0],scores:[0,0],kills:{},headshots:{},assists:{},deaths:{},damageLog:{},participants:{},spawnPoints:{},dropStart:rules.drop?{x:-150,y:130,z:Math.random()*16-8}:null,taken:{},caps:[0,0],flags:rules.ctf?MAP_INFO[map].flags.map(h=>({home:h,pos:{...h},carrier:null,droppedAt:0})):null,lootPoints:makeLootPoints(map),zone:rules.br?newZone(MAP_INFO[map].size,rules.drop,now):null,
      phase:rules.rounds?"buy":"live",phaseUntil:rules.rounds?now+BUY_MS:now};
    const primary=["zip","bal9","sting","ar","dmr","burst","storm","breach","scatter","bolt","hawk"];
    const secondary=["pulse","hex","wasp"];
    const requested=Array.isArray(d.loadout)?d.loadout:[];
    const selectedPrimary=requested.find(id=>primary.includes(id))||"ar";
    const selectedSecondary=requested.find(id=>secondary.includes(id))||"pulse";
    const gunGameLadder=["pulse","wasp","zip","bal9","sting","ar","burst","storm","breach","dmr","hawk","bolt"];
    const selectedLoadout=rules.rounds?[]:rules.gg?gunGameLadder:rules.br?["pulse"]:[selectedPrimary,selectedSecondary];
    this.botPlayers=[];
    const botTeams=[0,1].map(t=>humans.filter(e=>e.p.team===t).length);
    for(let i=0;i<botCount;i++){
      const team=botTeams[0]<=botTeams[1]?0:1;botTeams[team]++;
      const ids=rules.rounds?["ar"]:selectedLoadout;
      const bot={id:crypto.randomUUID(),name:"BOT "+String(i+1).padStart(2,"0"),team,host:false,isBot:true,joinedAt:now+i,...freshState(),position:this.botSpawn(map,team,i),ownedWeapons:ids,currentWeapon:ids[0]||"karambit",money:4000,botKills:0};
      this.botPlayers.push(this.makeBotEntry(bot));
    }
    await this.saveBots();
    this.match={...this.match,endsAt:rules.rounds?0:now+rules.time*1000};
    this.match.spawnPoints=Object.fromEntries(this.entries().map(({p:q},i)=>[q.id,q.isBot?q.position:(rules.drop?this.match.dropStart:this.botSpawn(map,q.team,i))]));
    for(const {ws:s,p:q} of this.entries()){
      const botPosition=this.match.spawnPoints[q.id]||null;
      const ids=q.isBot&&rules.rounds?["ar"]:selectedLoadout;
      Object.assign(q,freshState(),{
        money:4000,
        ownedWeapons:ids,
        currentWeapon:ids[0]||"karambit",
        w:ids[0]||"karambit",
        position:botPosition,
        utils:rules.rounds?{frag:0,smoke:0,flash:0}:{frag:2,smoke:1,flash:1},
        ammo:Object.fromEntries(ids.filter(id=>WEAPONS[id]).map(id=>[id,{mag:WEAPONS[id][6],res:WEAPONS[id][7]}]))
      });
      s.serializeAttachment(q);
    }
    this.match.participants=Object.fromEntries(this.entries().filter(e=>!e.p.isBot).map(e=>[e.p.id,{userId:e.p.userId||null,team:e.p.team,name:e.p.name}]));
    await this.saveBots();
    await this.save();
    await this.ctx.storage.setAlarm(this.botPlayers.length?now+250:(rules.rounds?now+BUY_MS+ROUND_MS:now+rules.time*1000));
    this.broadcast({type:"match_started",match:this.match,players:this.publicPlayers()});
  }

  async onState(ws,p,d){
    const now=Date.now(); if(now-p.lastStateAt<35)return;
    if(!this.match||d.life!==p.life)return; // estado antigo, de antes de morrer ou de trocar de round
    const pos=cleanPosition(d.position);if(!pos)return;
    const expectedSpawn=this.match.spawnPoints?.[p.id];
    if(p.dead){
      const rules=MODES[this.match.mode];
      if(rules.nores||now<p.respawnAt-250)return;
      if(expectedSpawn&&Math.hypot(pos.x-expectedSpawn.x,pos.y-expectedSpawn.y,pos.z-expectedSpawn.z)>3)return;
      p.dead=false;p.hp=MAX_HP;p.heals=0;p.armor=0;p.helmet=false;p.nades=[];p.utils=MODES[this.match.mode].rounds?{frag:0,smoke:0,flash:0}:{frag:2,smoke:1,flash:1};p.thrown=0;resetPlayerAmmo(p);p.position=null;
      this.broadcast({type:"respawn",playerId:p.id,position:expectedSpawn||pos},ws);
    }else if(!p.position&&expectedSpawn&&Math.hypot(pos.x-expectedSpawn.x,pos.y-expectedSpawn.y,pos.z-expectedSpawn.z)>3)return;
    const mapSize=MAP_INFO[this.match.map]?.size||100,positionLimit=MODES[this.match.mode].drop?180:mapSize*.9,height=Number(d.h)<1.4?1.05:1.7;
    if(Math.abs(pos.x)>positionLimit||Math.abs(pos.z)>mapSize*.9||pos.y< -3||pos.y>160)return;
    if((MAPS[this.match.map]||[]).some(b=>pos.x+.35>b[0]&&pos.x-.35<b[3]&&pos.z+.35>b[2]&&pos.z-.35<b[5]&&pos.y+height>b[1]&&pos.y<b[4]))return;
    if(p.position){const elapsed=Math.max(.035,Math.min(2,(now-p.lastStateAt)/1000)),rules=MODES[this.match.mode],maxHorizontal=rules.drop?32:rules.br?22:16,dx=pos.x-p.position.x,dz=pos.z-p.position.z,dy=pos.y-p.position.y;if(Math.hypot(dx,dz)>maxHorizontal*elapsed+.9)return;const maxVertical=rules.drop?90:rules.br?55:24;if(Math.abs(dy)>maxVertical*elapsed+1.1)return;}
    p.lastStateAt=now;p.position=pos;p.h=height;p.w=Object.hasOwn(WEAPONS,d.w)?d.w:"karambit";
    p.rotation={y:finite(d.rotation?.y,0,-Math.PI*4,Math.PI*4),p:finite(d.rotation?.p,0,-1.6,1.6)};ws.serializeAttachment(p);
    this.broadcast({type:"state",playerId:p.id,team:p.team,position:pos,rotation:p.rotation,h:p.h,w:p.w,moving:!!d.moving},ws);
    if(this.match.flags)await this.updateFlags(ws,p);
    if(this.match?.zone)await this.zoneDamage(ws,p);
  }

  async updateFlags(ws,p){
    const m=this.match,now=Date.now(),pos=p.position,near=(a,r)=>Math.hypot(pos.x-a.x,pos.z-a.z)<r&&Math.abs(pos.y-a.y)<2;
    let text=null,changed=false;
    for(let t=0;t<2;t++){const f=m.flags[t];
      if(!f.carrier&&f.droppedAt&&now-f.droppedAt>15000){f.pos={...f.home};f.droppedAt=0;changed=true;}
      if(f.carrier===p.id){f.pos={...pos};continue;}
      if(f.carrier||!near(f.pos,1.8))continue;
      if(p.team!==t&&!m.flags.some(x=>x.carrier===p.id)){f.carrier=p.id;f.droppedAt=0;changed=true;text=t===0?"Bandeira azul roubada!":"Bandeira laranja roubada!";}
      else if(p.team===t&&Math.hypot(f.pos.x-f.home.x,f.pos.z-f.home.z)>.5){f.pos={...f.home};f.droppedAt=0;changed=true;text="Bandeira devolvida";}
    }
    const own=m.flags[p.team],other=m.flags[1-p.team];
    if(other.carrier===p.id&&!own.carrier&&Math.hypot(own.pos.x-own.home.x,own.pos.z-own.home.z)<.8&&near(own.home,2.2)){
      other.carrier=null;other.pos={...other.home};m.caps[p.team]++;changed=true;text=p.team===0?"Equipe azul capturou!":"Equipe laranja capturou!";}
    if(!changed)return;
    await this.save();this.sendFlags(text);
    if(m.caps[p.team]>=MODES[m.mode].limit)await this.finish(p.team);
  }
  sendFlags(text=null){const m=this.match;this.broadcast({type:"flags",caps:m.caps,text,flags:m.flags.map(f=>({...f.pos,carrier:f.carrier}))});}
  dropFlag(q){const f=this.match?.flags?.find(x=>x.carrier===q.id);if(!f)return;f.carrier=null;f.pos={...(q.position||f.home)};f.droppedAt=Date.now();this.sendFlags("Bandeira caiu");}

  async zoneDamage(ws,p){
    const m=this.match,now=Date.now();if(p.dead||!p.position||now-p.zoneAt<500)return;p.zoneAt=now;
    const z=zoneAt(m.zone,(now-m.zone.start)/1000);
    if(Math.hypot(p.position.x-z.x,p.position.z-z.z)>z.r){this.hurt(ws,p,null,3+z.phase*2,false,"zone");if(p.dead){await this.save();await this.checkWinner();}}
    else ws.serializeAttachment(p);
  }

  onNade(ws,p,d){
    if(!this.match||p.dead||!p.position||this.match.phase!=="live"||!["frag","smoke","flash"].includes(d.kind))return;
    const o=cleanPosition(d.p),v=cleanPosition(d.v);if(!o||!v||Math.hypot(v.x,v.y,v.z)>40)return;
    if(Math.hypot(o.x-p.position.x,o.y-p.position.y,o.z-p.position.z)>6||p.thrown>=6)return;
    p.utils=p.utils&&typeof p.utils==="object"?p.utils:{frag:0,smoke:0,flash:0};
    if((p.utils[d.kind]||0)<=0)return;
    p.utils[d.kind]--;
    p.thrown++;if(d.kind==="frag")p.nades=[...p.nades,{at:Date.now(),o,v,kind:d.kind}].slice(-3);ws.serializeAttachment(p);
    this.broadcast({type:"nade",playerId:p.id,team:p.team,kind:d.kind,p:o,v},ws);
  }

  async onBoom(ws,p,d){
    const m=this.match,c=cleanPosition(d.p);if(!m||!c||m.phase!=="live")return;
    const now=Date.now(),boxes=MAPS[m.map],i=p.nades.findIndex(n=>n.kind==="frag"&&now-n.at>1800&&now-n.at<3500);
    if(i<0)return;const nade=p.nades[i],expected=simulateGrenadeEndpoint(nade.o,nade.v,(now-nade.at)/1000,boxes);
    if(Math.hypot(c.x-expected.x,c.y-expected.y,c.z-expected.z)>4.5)return;
    p.nades.splice(i,1);ws.serializeAttachment(p);
    const rules=MODES[m.mode];let kill=false;
    for(const {ws:s,p:t} of this.entries()){
      if(t.dead||!t.position||(t.id!==p.id&&rules.t==="team"&&t.team===p.team))continue;
      const v={x:t.position.x-c.x,y:t.position.y+1-c.y,z:t.position.z-c.z},l=Math.hypot(v.x,v.y,v.z);if(l>6.5)continue;
      const dir={x:v.x/(l||1),y:v.y/(l||1),z:v.z/(l||1)};
      if(boxes.some(b=>{const h=rayBox(c,dir,b);return h>0&&h<l-.3}))continue;
      this.hurt(s,t,t.id===p.id?null:p,80*(1-l/6.5)+7,false,"frag");if(t.dead)kill=true;
      if(t.id===p.id){p.hp=t.hp;p.dead=t.dead;}
    }
    if(kill){await this.save();await this.checkWinner();}
  }

  async onLoot(ws,p,d){
    const m=this.match,i=d.i,reject=(taken=false)=>this.send(ws,{type:"loot_result",i,ok:false,taken,hp:p.hp,heals:p.heals||0});
    if(!m||p.dead||!p.position||!Number.isInteger(i)||d.heal!==true)return reject(false);
    const point=m.lootPoints?.[i];if(!point)return reject(false);
    if(Math.hypot(p.position.x-point.x,p.position.y-point.y,p.position.z-point.z)>2.2)return reject(false);
    if(m.taken[i]!==undefined)return reject(true);
    if((p.heals||0)>=3)return reject(false);
    m.taken[i]=Date.now();p.heals=(p.heals||0)+1;p.hp=Math.min(MAX_HP,p.hp+100);
    ws.serializeAttachment(p);await this.save();
    this.send(ws,{type:"loot_result",i,ok:true,taken:true,hp:p.hp,heals:p.heals});
    this.broadcast({type:"loot_taken",i},ws);
  }

  // aplica dano (tiro, faca, granada ou zona) e avisa todo mundo
  hurt(ws,target,shooter,raw,head,weapon){
    const m=this.match,mixed=head&&typeof head==="object"?head:{body:head?0:raw,head:head?raw:0};
    let bodyAmount=(mixed.body||0)*.8,headAmount=(mixed.head||0)*.8;
    if(MODES[m.mode].rounds&&weapon!=="zone"){
      if(target.helmet)headAmount*=.55;
      if(target.armor>0&&bodyAmount>0){const a=Math.min(target.armor,bodyAmount*.35);target.armor-=a;bodyAmount-=a;}
    }
    m.headshots=m.headshots||{};m.assists=m.assists||{};m.deaths=m.deaths||{};m.damageLog=m.damageLog||{};
    const isHead=headAmount>0&&bodyAmount===0;
    let amount=Math.min(MAX_HP,Math.round(bodyAmount+headAmount));
    const previousHp=target.hp;target.hp=Math.max(0,target.hp-amount);const dealt=previousHp-target.hp,killed=target.hp<=0;
    if(shooter&&mixed.head>0)m.headshots[shooter.id]=(m.headshots[shooter.id]||0)+1;
    if(shooter&&dealt>0){
      const now=Date.now(),logs=(m.damageLog[target.id]||[]).filter(x=>now-x.at<12000);
      const contribution=logs.find(x=>x.id===shooter.id);
      if(contribution){contribution.damage+=dealt;contribution.at=now;}else logs.push({id:shooter.id,damage:dealt,at:now});
      m.damageLog[target.id]=logs;
    }
    if(killed){
      m.deaths[target.id]=(m.deaths[target.id]||0)+1;
      for(const x of m.damageLog[target.id]||[])if(shooter&&x.id!==shooter.id&&x.damage>=25)m.assists[x.id]=(m.assists[x.id]||0)+1;
      delete m.damageLog[target.id];
      this.dropFlag(target);this.kill(target);
      if(shooter){m.scores[shooter.team]++;m.kills[shooter.id]=(m.kills[shooter.id]||0)+1;if(shooter.isBot&&MODES[m.mode].gg){const ladder=["pulse","wasp","zip","bal9","sting","ar","burst","storm","breach","dmr","hawk","bolt"],at=ladder.indexOf(shooter.w),next=ladder[at+1];if(next){shooter.w=next;shooter.currentWeapon=next;shooter.ammo[next]={mag:WEAPONS[next][6],res:WEAPONS[next][7]};}}}
    }
    ws.serializeAttachment(target);
    this.broadcast({type:"combat_event",shooterId:shooter?.id??null,targetId:target.id,amount,head:isHead,killed,targetHp:target.hp,targetLife:target.life,scores:m.scores,shooterKills:shooter?m.kills[shooter.id]||0:0,weapon,at:Date.now()});
  }

  kill(q){q.hp=0;q.dead=true;q.life++;q.respawnAt=Date.now()+RESPAWN_MS;}

  async goLive(){
    const m=this.match;
    if(m?.phase==="buy"&&Date.now()>=m.phaseUntil-1000){m.phase="live";await this.save();this.broadcast({type:"round_live",round:m.round});}
  }

  async resolveFire(ws,p,d){
    if(!this.match||p.dead||!p.position)return;
    await this.goLive();
    if(this.match.phase!=="live")return;
    const weapon=WEAPONS[d.weapon];if(!weapon||d.weapon!==p.w||(d.weapon!=="karambit"&&!(p.ownedWeapons||[]).includes(d.weapon)))return;const [dmg,pellets,hs,rng,rpm,melee]=weapon;
    const now=Date.now();if(now-p.lastFireAt<Math.max(55,60000/rpm*.72)||isReloading(p,d.weapon,now))return;
    let ammo=p.ammo?.[d.weapon];
    if(!melee){
      if(!ammo)return;
      finishReload(p,d.weapon,weapon,ammo,now);
      if(ammo.mag<=0)return;
    }
    const dirs=Array.isArray(d.directions)?d.directions.slice(0,pellets):[];
    if(dirs.length!==pellets)return;
    if(!melee)ammo.mag--;
    p.lastFireAt=now;ws.serializeAttachment(p);
    const aim={x:-Math.sin(p.rotation?.y||0)*Math.cos(p.rotation?.p||0),y:Math.sin(p.rotation?.p||0),z:-Math.cos(p.rotation?.y||0)*Math.cos(p.rotation?.p||0)};
    const rules=MODES[this.match.mode], boxes=MAPS[this.match.map], reach=rng*1.4;
    const origin={x:p.position.x,y:p.position.y+p.h-.15,z:p.position.z};
    const targets=this.entries(ws).filter(({p:t})=>!t.dead&&t.position&&(rules.t==="ffa"||t.team!==p.team));
    const hits=new Map();
    for(const raw of dirs){
      const dir=normalize(raw);if(!dir)continue;
      const aimDot=dir.x*aim.x+dir.y*aim.y+dir.z*aim.z;
      if(aimDot<.90)continue;
      let near=reach,hit=null,head=false;
      for(const b of boxes){const t=rayBox(origin,dir,b);if(t>=0&&t<near)near=t;}   // paredes
      for(const e of targets){
        const {x,y,z}=e.p.position,top=y+e.p.h;
        let t=rayBox(origin,dir,[x-.4,y,z-.4,x+.4,top-.4,z+.4]);if(t>=0&&t<near){near=t;hit=e;head=false;}
        t=rayBox(origin,dir,[x-.32,top-.4,z-.32,x+.32,top+.2,z+.32]);if(t>=0&&t<near){near=t;hit=e;head=true;}
      }
      if(!hit)continue;
      const falloff=melee?1:1-.45*Math.max(0,Math.min(1,(near-rng*.5)/(rng*.5)));
      const acc=hits.get(hit)||{body:0,head:0};
      if(head)acc.head+=dmg*falloff*hs;else acc.body+=dmg*falloff;
      hits.set(hit,acc);
    }
    let anyKill=false;
    for(const [{ws:s,p:target},h] of hits){this.hurt(s,target,p,h.body+h.head,{body:h.body,head:h.head},d.weapon);if(target.dead)anyKill=true;}
    if(anyKill){await this.save();await this.checkWinner();}
  }

  // fim de partida / de round depois de um abate ou de alguém sair
  async checkWinner(leaving=null){
    const m=this.match;if(!m)return;const rules=MODES[m.mode],list=this.entries(leaving).map(e=>e.p),alive=list.filter(q=>!q.dead);
    if(!list.length)return this.clearMatch();
    const teams=rules.t==="team", connected=[0,1].map(t=>list.filter(q=>q.team===t).length);
    if(teams&&(!connected[0]||!connected[1]))return this.finish(connected[0]?0:1);
    if(!teams&&list.length<2)return this.finish(list[0].team,list[0].id);
    if(rules.rounds){
      if(m.phase==="between")return;
      const a=[0,1].map(t=>alive.filter(q=>q.team===t).length);
      if(!a[0]&&!a[1])await this.endRound(-1);
      else if(!a[0]||!a[1])await this.endRound(a[0]?0:1);
      return;
    }
    if(rules.nores){if(alive.length<=1)await this.finish(alive[0]?.team??-1,alive[0]?.id);return;}
    if(rules.limit&&!rules.ctf){
      if(teams){const t=m.scores.findIndex(s=>s>=rules.limit);if(t>=0)await this.finish(t);}
      else{const q=list.find(x=>(m.kills[x.id]||0)>=rules.limit);if(q)await this.finish(q.team,q.id);}
    }
  }

  async endRound(winner){
    const m=this.match;if(winner===0||winner===1)m.roundWins[winner]++;m.phase="between";m.phaseUntil=Date.now()+BETWEEN_MS;
    for(const {ws,p} of this.entries()){const reward=winner===-1?2400:(p.team===winner?3250:1900);p.money=Math.min(16000,(p.money||0)+reward);ws.serializeAttachment(p);}
    await this.save();this.broadcast({type:"round_end",winner,round:m.round,roundWins:m.roundWins,players:this.publicPlayers()});
    if(m.round>=m.roundLimit){const result=m.roundWins[0]===m.roundWins[1]?-1:(m.roundWins[0]>m.roundWins[1]?0:1);return this.finish(result);}
    await this.ctx.storage.setAlarm(Date.now()+BETWEEN_MS);
  }

  async settleMatchRewards(winner,winnerId,m){
    const participants=m.participants||Object.fromEntries(this.entries().filter(e=>!e.p.isBot).map(e=>[e.p.id,{userId:e.p.userId||null,team:e.p.team,name:e.p.name}]));
    for(const [playerId,participant] of Object.entries(participants)){
      const userId=participant.userId;if(!userId)continue;
      for(let attempt=0;attempt<5;attempt++){
        const row=await this.env.ACCOUNTS_DB.prepare("SELECT profile_json FROM users WHERE id=?").bind(userId).first();
        if(!row)break;
        let profile={};try{profile=JSON.parse(row.profile_json||"{}");}catch(e){break;}
        const history=Array.isArray(profile.serverMatchRewards)?profile.serverMatchRewards:[];
        if(history.includes(m.id)){const online=this.entries().find(e=>e.p.id===playerId);if(online)this.send(online.ws,{type:"account_reward",profile});break;}
        const kills=Math.max(0,m.kills?.[playerId]||0),headshots=Math.max(0,m.headshots?.[playerId]||0),assists=Math.max(0,m.assists?.[playerId]||0),deaths=Math.max(0,m.deaths?.[playerId]||0);
        const rules=MODES[m.mode],won=rules.t==="ffa"?winnerId===playerId:(winner!==-1&&winner===participant.team);
        const xp=kills*10+assists*5+headshots*3+20+(won?60:0);
        const timestamp=Date.now(),date=new Date(timestamp),day=date.toISOString().slice(0,10),year=date.getUTCFullYear();
        const week=year+"w"+Math.floor((Date.UTC(year,date.getUTCMonth(),date.getUTCDate())-Date.UTC(year,0,1))/604800000);
        profile.daily=profile.daily&&typeof profile.daily==="object"?profile.daily:{};
        profile.weekly=profile.weekly&&typeof profile.weekly==="object"?profile.weekly:{};
        if(profile.daily.day!==day)profile.daily={day,k:0,w:0,h:0,done:[]};
        if(profile.weekly.wk!==week)profile.weekly={wk:week,k:0,m:0,done:[]};
        profile.daily.done=Array.isArray(profile.daily.done)?profile.daily.done:[];
        profile.weekly.done=Array.isArray(profile.weekly.done)?profile.weekly.done:[];
        profile.daily.k=Math.max(0,Number(profile.daily.k)||0)+kills;
        profile.daily.h=Math.max(0,Number(profile.daily.h)||0)+headshots;
        if(won)profile.daily.w=Math.max(0,Number(profile.daily.w)||0)+1;
        profile.weekly.k=Math.max(0,Number(profile.weekly.k)||0)+kills;
        profile.weekly.m=Math.max(0,Number(profile.weekly.m)||0)+1;
        const missionRewards=[];
        const dailyMissions=[["k",15,60,"Faça 15 abates"],["h",4,60,"Acerte 4 headshots"],["w",1,80,"Vença 1 partida"]];
        for(const [key,goal,reward,label] of dailyMissions)if((Number(profile.daily[key])||0)>=goal&&!profile.daily.done.includes(key)){profile.daily.done.push(key);missionRewards.push({label,reward});}
        const weeklyMissions=[["k",100,250,"Faça 100 abates na semana"],["m",10,200,"Jogue 10 partidas"]];
        for(const [key,goal,reward,label] of weeklyMissions)if((Number(profile.weekly[key])||0)>=goal&&!profile.weekly.done.includes(key)){profile.weekly.done.push(key);missionRewards.push({label,reward});}
        const missionCoins=missionRewards.reduce((total,item)=>total+item.reward,0);
        const coins=kills*3+10+(won?50:0)+missionCoins;
        profile.xp=Math.max(0,Math.floor(Number(profile.xp)||0))+xp;
        profile.coins=Math.max(0,Math.floor(Number(profile.coins)||0))+coins;
        profile.kills=Math.max(0,Math.floor(Number(profile.kills)||0))+kills;
        profile.deaths=Math.max(0,Math.floor(Number(profile.deaths)||0))+deaths;
        profile.hs=Math.max(0,Math.floor(Number(profile.hs)||0))+headshots;
        profile.assists=Math.max(0,Math.floor(Number(profile.assists)||0))+assists;
        profile.matches=Math.max(0,Math.floor(Number(profile.matches)||0))+1;
        if(won)profile.wins=Math.max(0,Math.floor(Number(profile.wins)||0))+1;
        profile.serverMatchRewards=[...history,m.id].slice(-50);
        const result=await this.env.ACCOUNTS_DB.prepare("UPDATE users SET profile_json=? WHERE id=? AND profile_json=?")
          .bind(JSON.stringify(profile),userId,row.profile_json).run();
        if(result.meta?.changes>0){const online=this.entries().find(e=>e.p.id===playerId);if(online)this.send(online.ws,{type:"account_reward",profile,missionRewards});break;}
      }
    }
  }
  async finish(winner,winnerId=null){
    const m=this.match;if(!m)return;
    await this.settleMatchRewards(winner,winnerId,m);
    this.broadcast({type:"match_finished",winner,winnerId,roundWins:m.roundWins});
    await this.clearMatch(); // libera a sala para uma nova partida
  }

  async alarm(){
    const m=this.match;if(!m)return;const rules=MODES[m.mode];
    if(this.botPlayers.length){
      await this.tickBots();if(!this.match||this.match.id!==m.id)return;
      const now=Date.now();
      if(rules.rounds){
        if(m.phase==="buy"&&now>=m.phaseUntil)await this.goLive();
        if(m.phase==="between"&&now<m.phaseUntil){await this.ctx.storage.setAlarm(now+250);return;}
        if(m.phase!=="between"&&now<m.phaseUntil+ROUND_MS){await this.ctx.storage.setAlarm(now+250);return;}
      }else if(now<(m.endsAt||m.startedAt+rules.time*1000)){await this.ctx.storage.setAlarm(now+250);return;}
    }
    const list=this.players();
    if(!rules.rounds){ // tempo esgotado
      if(rules.t==="team"){const sc=rules.ctf?m.caps:m.scores;return this.finish(sc[0]===sc[1]?-1:sc[0]>sc[1]?0:1);}
      const rank=[...list].sort((a,b)=>(m.kills[b.id]||0)-(m.kills[a.id]||0));
      const tie=rank.length>1&&(m.kills[rank[0].id]||0)===(m.kills[rank[1].id]||0);
      return this.finish(tie||!rank[0]?-1:rank[0].team,tie?null:rank[0]?.id);
    }
    if(m.phase!=="between"){ // tempo do round esgotado: mais vivos, depois mais vida
      const sum=t=>list.filter(q=>q.team===t&&!q.dead).reduce((a,q)=>[a[0]+1,a[1]+q.hp],[0,0]);
      const a=sum(0),b=sum(1);return this.endRound(a[0]!==b[0]?(a[0]>b[0]?0:1):(a[1]===b[1]?-1:(a[1]>b[1]?0:1)));
    }
    m.round++;m.phase="buy";m.phaseUntil=Date.now()+BUY_MS;const lives={};
    for(const {ws,p:q} of this.entries()){const life=q.life+1;Object.assign(q,freshState(),{life,money:q.money||0,ownedWeapons:q.ownedWeapons||["pulse"],currentWeapon:q.currentWeapon||"pulse",w:q.currentWeapon||"pulse",ammo:Object.fromEntries((q.ownedWeapons||["pulse"]).filter(id=>WEAPONS[id]).map(id=>[id,{mag:WEAPONS[id][6],res:WEAPONS[id][7]}]))});lives[q.id]=life;ws.serializeAttachment(q);}
    await this.save();await this.ctx.storage.setAlarm(this.botPlayers.length?Date.now()+250:m.phaseUntil+ROUND_MS);
    this.broadcast({type:"round_start",round:m.round,roundWins:m.roundWins,lives,players:this.publicPlayers()});
  }

  async webSocketClose(ws){
    const p=ws.deserializeAttachment();if(!p||p.gone)return;p.gone=true;ws.serializeAttachment(p);
    this.dropFlag(p);
    const rest=this.entries(ws).filter(e=>!e.p.gone&&!e.p.isBot).sort((a,b)=>a.p.joinedAt-b.p.joinedAt);
    if(p.host&&rest[0]){rest[0].p.host=true;rest[0].ws.serializeAttachment(rest[0].p);this.broadcast({type:"host_changed",playerId:rest[0].p.id},ws);}
    const active=this.players().filter(q=>!q.gone);
    this.broadcast({type:"player_left",playerId:p.id,players:active.map(q=>this.publicPlayer(q)),room:this.publicRoom()},ws);
    if(!rest.length){
      this.botPlayers=[];await this.ctx.storage.delete("bots");
      await this.env.ACCOUNTS_DB.prepare("DELETE FROM room_directory WHERE code=?").bind(this.roomConfig?.code||"").run();
      this.roomConfig=null;await this.ctx.storage.delete("roomConfig");
    }else await this.env.ACCOUNTS_DB.prepare("UPDATE room_directory SET players=? WHERE code=?").bind(rest.length,this.roomConfig?.code||"").run();
    await this.checkWinner(ws);
  }
  async webSocketError(ws){await this.webSocketClose(ws);}
}


function simulateGrenadeEndpoint(origin,velocity,seconds,boxes){
 const p={x:origin.x,y:origin.y,z:origin.z},v={x:velocity.x,y:velocity.y,z:velocity.z};
 let left=Math.max(0,Math.min(4,seconds));
 while(left>0){
  const dt=Math.min(.02,left);left-=dt;v.y-=24*dt;
  const np={x:p.x+v.x*dt,y:p.y+v.y*dt,z:p.z+v.z*dt};
  for(const b of boxes||[]){
   const overlap=np.x+.12>b[0]&&np.x-.12<b[3]&&np.z+.12>b[2]&&np.z-.12<b[5]&&np.y+.12>b[1]&&np.y-.12<b[4];
   if(!overlap)continue;
   const cx=(b[0]+b[3])/2,cz=(b[2]+b[5])/2,hx=(b[3]-b[0])/2,hz=(b[5]-b[2])/2;
   const px=Math.abs(p.x-cx)-hx,pz=Math.abs(p.z-cz)-hz,py=p.y-b[4];
   if(py>=0&&py>px&&py>pz){v.y=Math.abs(v.y)*.4;v.x*=.7;v.z*=.7;np.y=b[4]+.13;}
   else if(px>pz){v.x*=-.4;np.x=p.x;}
   else{v.z*=-.4;np.z=p.z;}
  }
  if(np.y<.12){np.y=.12;v.y=Math.abs(v.y)*.35;v.x*=.75;v.z*=.75;}
  p.x=np.x;p.y=np.y;p.z=np.z;
 }
 return p;
}

function makeLootPoints(mapId){
 const size=(MAP_INFO[mapId]?.size||60)*.72,obstacles=MAPS[mapId]||[],points=[];
 for(let tries=0;points.length<8&&tries<500;tries++){
  const x=(secureRandomInt(20001)-10000)/10000*size;
  const z=(secureRandomInt(20001)-10000)/10000*size;
  if(Math.hypot(x,z)<8)continue;
  const blocked=obstacles.some(b=>x+.8>b[0]&&x-.8<b[3]&&z+.8>b[2]&&z-.8<b[5]&&1.8>b[1]&&0<b[4]);
  if(blocked)continue;
  if(points.some(p=>Math.hypot(x-p.x,z-p.z)<7))continue;
  points.push({x,y:0,z});
 }
 return points;
}

function newZone(size,drop,now){return{start:now+500,wait:drop?25:55,r0:size*.75,c:{x:Math.random()*40-20,z:Math.random()*40-20},off:Array.from({length:12},()=>[Math.random()*2-1,Math.random()*2-1])}}
function zoneAt(z,t){let cx=z.c.x,cz=z.c.z,r=z.r0,phase=0,left=t-z.wait;while(left>0&&phase<z.off.length){const to=Math.max(8,r*.58),nx=cx+z.off[phase][0]*to*.3,nz=cz+z.off[phase][1]*to*.3;if(left<20){const k=left/20;return{x:cx+(nx-cx)*k,z:cz+(nz-cz)*k,r:r+(to-r)*k,phase}}left-=20;cx=nx;cz=nz;r=to;phase++;left-=Math.max(12,24-phase*3);}return{x:cx,z:cz,r,phase}}
function freshState(){return{lastStateAt:0,lastFireAt:0,reloadUntil:0,ammo:{},zoneAt:0,armor:0,helmet:false,nades:[],utils:{frag:0,smoke:0,flash:0},thrown:0,w:'karambit',position:null,rotation:{y:0,p:0},h:1.7,hp:MAX_HP,dead:false,life:0,heals:0,respawnAt:0}}
function reloadMap(p){if(!p.reloads||typeof p.reloads!=="object")p.reloads={};if(p.reloadUntil){const legacy=p.w;if(legacy&&!p.reloads[legacy])p.reloads[legacy]=p.reloadUntil;p.reloadUntil=0;}return p.reloads;}
function isReloading(p,id,now=Date.now()){const map=reloadMap(p);return Number(map[id])>now;}
function finishReload(p,id,weapon,ammo,now=Date.now()){const map=reloadMap(p),until=Number(map[id])||0;if(!until||until>now)return false;const amount=Math.min(weapon[6]-ammo.mag,ammo.res);ammo.mag+=amount;ammo.res-=amount;delete map[id];return true;}
function resetPlayerAmmo(p){p.ammo=Object.fromEntries((p.ownedWeapons||[]).filter(id=>WEAPONS[id]).map(id=>[id,{mag:WEAPONS[id][6],res:WEAPONS[id][7]}]));p.reloads={};p.reloadUntil=0;}
function rayBox(o,d,b){let t0=0,t1=Infinity;const O=[o.x,o.y,o.z],D=[d.x,d.y,d.z];for(let i=0;i<3;i++){if(Math.abs(D[i])<1e-9){if(O[i]<b[i]||O[i]>b[i+3])return -1;continue;}let a=(b[i]-O[i])/D[i],c=(b[i+3]-O[i])/D[i];if(a>c){const s=a;a=c;c=s;}if(a>t0)t0=a;if(c<t1)t1=c;if(t0>t1)return -1;}return t0}
function finite(v,f,min,max){const n=Number(v);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):f}
function cleanPosition(v){if(!v||typeof v!=="object")return null;const x=Number(v.x),y=Number(v.y),z=Number(v.z);if(![x,y,z].every(Number.isFinite))return null;return{x:Math.max(-1000,Math.min(1000,x)),y:Math.max(-100,Math.min(300,y)),z:Math.max(-1000,Math.min(1000,z))}}
function normalize(v){if(!v||typeof v!=="object")return null;const x=Number(v.x),y=Number(v.y),z=Number(v.z),l=Math.hypot(x,y,z);if(![x,y,z,l].every(Number.isFinite)||l<.8||l>1.2)return null;return{x:x/l,y:y/l,z:z/l}}
function safeText(v,max,fallback){const s=String(v||"").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,max);return s||fallback}
