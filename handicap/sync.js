/* 週末ゴルフ ハンディキャップ — スコアの送信と読み込み（児玉・古河のアプリとハンディページで共通） */
(function(){
"use strict";
// ↓ Google Apps Script の「ウェブアプリのURL」をここに貼る
const ENDPOINT='https://script.google.com/macros/s/AKfycbzl38EFADz_jKgnHqdjSAXVFwVee2I_19UGC6lKS7is6FKAa_Q2ToAXliN_G_nghs6G3Q/exec';

const CACHE_KEY='wgh-cache-v1';
const HI_KEY='wgh-hi-v1';
const sentKey=src=>'wgh-sent-v2:'+src;   // v2：ゲームの設定・結果も丸ごと送る
const histKey=src=>'wgh-hist-v1:'+src;   // 他の端末の履歴（前回読み込んだ分）
const hideKey=src=>'wgh-hhide-v1:'+src;  // この端末で削除した履歴
function readJSON(k,def){try{const v=JSON.parse(localStorage.getItem(k));return v==null?def:v}catch(e){return def}}
function writeJSON(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}

// アプリの履歴1件を、送信用の小さな形にする
function compact(app,rec){
  let front,back;
  if(app.course==='kodama'){front=rec.front||'W';back=rec.back||'S'}
  else if(app.src==='koga'){front='O';back='I'}          // 旧古河版はホール番号固定（1〜9=OUT）
  else{front=rec.front||'O';back=rec.back||(front==='O'?'I':'O')}
  const n=rec.count||(rec.players||[]).length,players=[];
  for(let i=0;i<n;i++){
    const name=((rec.players&&rec.players[i]&&rec.players[i].name)||'').trim();if(!name)continue;
    const s=[];
    for(let h=1;h<=18;h++){const H=rec.holes&&rec.holes[h];const v=H&&H.done&&H.s?H.s[i]:null;s.push(v>0?Number(v):null)}
    players.push({name,s,tee:rec.players[i].tee==='back'?'back':'reg'});
  }
  return {uid:app.src+':'+rec.id,src:app.src,date:rec.id,course:app.course,front,back,players,rec};
}
// プレーヤーごとのティー：ティーごとに別ラウンドとして送る（1人目と同じティーの組が元のID、もう一方は「:back」「:reg」付き）
function compactAll(app,rec){
  const c=compact(app,rec);if(!c.players.length)return [Object.assign(c,{tee:'reg'})];
  const t0=c.players[0].tee,out=[];
  for(const t of [t0,t0==='back'?'reg':'back']){
    const ps=c.players.filter(p=>p.tee===t).map(p=>({name:p.name,s:p.s}));if(!ps.length)continue;
    out.push(t===t0?Object.assign({},c,{tee:t,players:ps}):{uid:c.uid+':'+t,src:c.src,date:c.date,course:c.course,front:c.front,back:c.back,tee:t,players:ps});
  }
  return out;
}

let busy=false;
// まだ送っていないラウンドを送る（電波が無ければ次の機会に再送）
async function push(){
  const app=window.WGH_APP;if(!ENDPOINT||!app||busy)return {sent:0};
  const hist=readJSON(app.hkey,[]);if(!Array.isArray(hist)||!hist.length)return {sent:0};
  const sent=new Set(readJSON(sentKey(app.src),[]));
  const pending=hist.filter(r=>r&&r.id&&!sent.has(app.src+':'+r.id)).slice(0,20);
  if(!pending.length)return {sent:0};
  busy=true;
  try{
    const res=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({rounds:pending.flatMap(r=>compactAll(app,r))})});
    const j=await res.json();
    if(j&&j.ok){(j.accepted||[]).forEach(u=>sent.add(u));writeJSON(sentKey(app.src),[...sent]);return {sent:j.added||0}}
  }catch(e){}finally{busy=false}
  return {sent:0,error:true};
}

// 名前ごとのハンディキャップインデックス（電波が無くても前回の値を使う）
let HI=readJSON(HI_KEY,{});
function refreshHi(data){
  if(!data||!window.WHS)return;
  try{const P=WHS.compute(data),m={};for(const n in P)if(P[n].hi!=null)m[n]=P[n].hi;HI=m;writeJSON(HI_KEY,m)}catch(e){}
}
function hcTag(name){
  const v=HI[String(name||'').trim()];if(v==null)return '';
  return ' <span class="hcb">HC'+(v<0?'+'+(-v).toFixed(1):v.toFixed(1))+'</span>';
}

// 全員分のラウンドとコース情報を読み込む（つながらなければ前回の内容）
async function load(){
  if(!ENDPOINT)return {data:readJSON(CACHE_KEY,null),offline:true,unset:true};
  const app=window.WGH_APP;
  try{
    const res=await fetch(ENDPOINT+(ENDPOINT.includes('?')?'&':'?')+(app?'src='+encodeURIComponent(app.src)+'&':'')+'t='+Date.now(),{cache:'no-store'});
    const j=await res.json();
    if(j&&j.ok&&app&&Array.isArray(j.history))writeJSON(histKey(app.src),j.history.filter(r=>r&&r.id&&r.holes&&Array.isArray(r.players)));
    if(j&&j.ok){const data={rounds:j.rounds||[],courses:j.courses||[],at:Date.now()};writeJSON(CACHE_KEY,data);refreshHi(data);return {data,offline:false}}
  }catch(e){}
  const data=readJSON(CACHE_KEY,null);refreshHi(data);
  return {data,offline:true};
}

// 他のメンバーが記録した履歴（この端末にあるもの・この端末で削除したものは除く）
function sharedHist(){
  const app=window.WGH_APP;if(!app)return [];
  const hide=new Set(readJSON(hideKey(app.src),[]));
  return readJSON(histKey(app.src),[]).filter(r=>!hide.has(r.id));
}
function hideHist(id){
  const app=window.WGH_APP;if(!app)return;
  const hide=readJSON(hideKey(app.src),[]);if(hide.indexOf(id)<0){hide.push(id);writeJSON(hideKey(app.src),hide)}
}

// 手入力のラウンドを送る（ハンディページ用）
async function postRounds(rounds){
  if(!ENDPOINT)throw new Error('送信先が未設定です');
  const res=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({rounds})});
  const j=await res.json();if(!j||!j.ok)throw new Error((j&&j.error)||'送信に失敗しました');return j;
}

window.WGH={ENDPOINT,push,load,postRounds,hcTag,sharedHist,hideHist,configured:!!ENDPOINT};
window.wghSync=push;

// スコアアプリでは、開いた時・電波が戻った時・画面に戻った時・1分ごとに未送信分を送る
if(window.WGH_APP&&ENDPOINT){
  // ホール入力の名前の横に出す「HC9.5」の見た目
  const st=document.createElement('style');
  st.textContent='.hcb{display:inline-block;font-size:11px;font-weight:700;line-height:1.5;padding:0 6px;border-radius:6px;background:var(--sunk,#E6ECE8);color:var(--muted,#5B6E62);margin-left:4px;vertical-align:2px;white-space:nowrap}';
  document.head.appendChild(st);
  // 開いた時：未送信分を送ってから、最新のハンディを読み込んで画面に反映
  const refresh=async()=>{await push();await load();if(typeof window.WGH_APP.rerender==='function')window.WGH_APP.rerender()};
  setTimeout(refresh,1500);
  window.addEventListener('online',push);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh()});
  setInterval(push,60000);
}
})();
