const state={data:[],byId:new Map(),filtered:[],compare:new Set(JSON.parse(localStorage.getItem('mfpCompare')||'[]')),tenYears:false};
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const aliases={
 'コニカミノルタ':['コニカ','ミノルタ','konica','minolta'],
 'キヤノン':['キャノン','canon'],
 'リコー':['ricoh'],
 '富士フイルムBI':['富士フイルム','富士ゼロックス','ゼロックス','fujifilm','xerox'],
 'シャープ':['sharp'], '京セラ':['kyocera'], '東芝テック':['東芝','toshiba'], 'ムラテック':['muratec']
};
function norm(s=''){return s.normalize('NFKC').toLowerCase().replace(/[\s\-‐‑–—_./・()（）]/g,'');}
function searchTokens(q){return q.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean).map(norm)}
function manufacturerText(m){return [m,...(aliases[m]||[])].join(' ')}
function searchBlob(x){return norm([x.model,x.series,x.manufacturer,manufacturerText(x.manufacturer),x.sourceNote].join(' '))}
function score(x,q){if(!q)return 0; const n=norm(q), m=norm(x.model), s=norm(x.series), manu=norm(manufacturerText(x.manufacturer)); if(m===n)return 1000;if(m.startsWith(n))return 850;if(m.includes(n))return 700;if(s.startsWith(n)||s.includes(n))return 500;if(manu.includes(n))return 300;return 100;}
function speed(x){return Number(x.speedColor)||Number(x.speedMono)||0}
function releaseKey(x){return (x.releaseDate||'0000-00').replace('-','')}
function yearsSince(d){if(!d)return null;const [y,m=1]=d.split('-').map(Number), now=new Date();let months=(now.getFullYear()-y)*12+(now.getMonth()+1-m);if(months<0)return null;return {years:Math.floor(months/12),months:months%12}}
function money(v){return v?`${Number(v).toLocaleString('ja-JP')}円（税別）`:'要確認'}
function safe(v){return v??'要確認'}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function init(){
 bind(); installPWA();
 await loadCatalog();
 loadCatalogReport().catch(()=>{});
}
async function loadCatalog(strict=false){
 const res=await fetch('./copiers.json',{cache:'no-cache'});
 if(!res.ok || (strict && res.headers.get('X-Catalog-Offline')))throw Error('最新の機種データを取得できませんでした。');
 const data=await res.json();
 if(!Array.isArray(data)||data.length<500||data.some(x=>!x.id||!x.model||!x.manufacturer))throw Error('機種データを確認できませんでした。');
 state.data=data; state.byId=new Map(state.data.map(x=>[x.id,x]));
 state.compare=new Set([...state.compare].filter(id=>state.byId.has(id)).slice(0,4)); saveCompare();
 const manufacturers=[...new Set(state.data.map(x=>x.manufacturer))].sort();
 const previousManufacturer=$('#manufacturerFilter').value;
 $('#manufacturerFilter').innerHTML='<option value="">全メーカー</option>'+manufacturers.map(x=>`<option>${esc(x)}</option>`).join('');
 if(manufacturers.includes(previousManufacturer))$('#manufacturerFilter').value=previousManufacturer;
 const comps=state.data.map(x=>Number(x.completenessPercent||0));
 const avgComp=comps.length?Math.round(comps.reduce((a,b)=>a+b,0)/comps.length):0;
 $('#dbCount').textContent=`国内8メーカー・${state.data.length}機種・平均充足率 ${avgComp}%（公式確認ベース）`;
 const q=document.createElement('details'); q.className='quality-summary';
 const bands={p90:comps.filter(v=>v>=90).length,p80:comps.filter(v=>v>=80&&v<90).length,p70:comps.filter(v=>v>=70&&v<80).length,low:comps.filter(v=>v<70).length};
 const ms=[...new Set(state.data.map(x=>x.manufacturer))].sort().map(m=>{const a=state.data.filter(x=>x.manufacturer===m).map(x=>Number(x.completenessPercent||0));return `${m} ${Math.round(a.reduce((s,v)=>s+v,0)/a.length)}%`;}).join(' / ');
 q.innerHTML=`<summary>データ品質を見る</summary><div style="font-size:.82rem;line-height:1.65;margin-top:.4rem">90%以上 ${bands.p90}機種 / 80–89% ${bands.p80}機種 / 70–79% ${bands.p70}機種 / 70%未満 ${bands.low}機種<br>${ms}<br><small>公式資料で確認できない項目は未確認のまま残しています。</small></div>`;
 $('.quality-summary')?.remove(); $('#dbCount').after(q);
 render();
}
async function loadCatalogReport(){
 const res=await fetch('./catalog-update.json',{cache:'no-cache'});
 if(!res.ok)return false;
 const report=await res.json();
 if(!report.checkedAt)return false;
 const date=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'short',timeStyle:'short'}).format(new Date(report.checkedAt));
 $('#catalogStatus').textContent=`最終確認：${date} ／ 新規 ${report.added.length} 機種・更新 ${report.updated.length} 機種`;
 const makers=new Map();
 for(const x of report.sources){
   if(!makers.has(x.manufacturer))makers.set(x.manufacturer,[]);
   makers.get(x.manufacturer).push(x);
 }
 $('#catalogSources').replaceChildren(...Array.from(makers,([maker,results])=>{
   const el=document.createElement('li');
   const failed=results.filter(x=>x.error);
   el.textContent=maker+'：'+(failed.length===results.length?'取得できず（既存データを保持）':failed.length?'一部取得できず（取得できなかったデータは保持）':'公式一覧を確認済み');
   return el;
 }));
 if(report.ambiguous.length){
   const el=document.createElement('li');el.textContent=`同一機種と断定できず保留：${report.ambiguous.length} 件`;$('#catalogSources').append(el);
 }
 return true;
}
async function reloadCatalog(){
 const button=$('#catalogReload');button.disabled=true;
 try{
   await loadCatalog(true);
   if(!await loadCatalogReport())$('#catalogStatus').textContent='機種一覧を再読込しました。公式サイトの更新履歴はまだありません。';
 }catch(e){$('#catalogStatus').textContent=e.message;}
 finally{button.disabled=false;}
}
function bind(){
 $('#catalogReload').onclick=reloadCatalog;
 ['searchInput','manufacturerFilter','typeFilter','statusFilter','paperFilter','sortFilter'].forEach(id=>$('#'+id).addEventListener(id==='searchInput'?'input':'change',()=>{if(id==='searchInput')showSuggestions();render()}));
 $('#searchInput').addEventListener('focus',showSuggestions);
 document.addEventListener('click',e=>{if(!e.target.closest('.search-panel'))$('#suggestions').classList.add('hidden')});
 $$('.quick-filters button').forEach(b=>b.onclick=()=>{if(b.dataset.quick==='current'){$('#statusFilter').value='現行';state.tenYears=false}else if(b.dataset.quick==='10years'){state.tenYears=true;$('#statusFilter').value=''}else{$('#searchInput').value='';$('#manufacturerFilter').value='';$('#typeFilter').value='';$('#statusFilter').value='';$('#paperFilter').value='';$('#sortFilter').value='relevance';state.tenYears=false}render()});
 $('#compareBtn').onclick=openCompare; $$('[data-close]').forEach(b=>b.onclick=()=>$('#'+b.dataset.close).classList.add('hidden'));
 $('#dismissInstall').onclick=()=>{localStorage.setItem('installHintDismissed','1');$('#installHint').classList.add('hidden')};
 window.addEventListener('online',updateOnline);window.addEventListener('offline',updateOnline);updateOnline();
}
function applyFilters(){
 const q=$('#searchInput').value, tokens=searchTokens(q), manu=$('#manufacturerFilter').value, type=$('#typeFilter').value,status=$('#statusFilter').value,paper=$('#paperFilter').value;
 let arr=state.data.filter(x=>{
  const blob=searchBlob(x); if(tokens.length&&!tokens.every(t=>blob.includes(t)))return false;
  if(manu&&x.manufacturer!==manu)return false;if(type&&x.colorType!==type)return false;if(status&&x.status!==status)return false;if(paper&&x.maxPaper!==paper)return false;
  if(state.tenYears){const y=parseInt((x.releaseDate||'0').slice(0,4));if(y<2016)return false} return true;
 });
 const sort=$('#sortFilter').value;
 arr.sort((a,b)=> sort==='newest'?releaseKey(b).localeCompare(releaseKey(a)):sort==='speedAsc'?speed(a)-speed(b):sort==='speedDesc'?speed(b)-speed(a):(score(b,q)-score(a,q)||releaseKey(b).localeCompare(releaseKey(a))));
 return arr;
}
function render(){state.filtered=applyFilters();$('#resultCount').textContent=`${state.filtered.length}機種`;$('#compareCount').textContent=state.compare.size;
 $('#results').innerHTML=state.filtered.length?state.filtered.map(cardHTML).join(''):'<div class="empty">該当する機種がありません</div>';
 $$('.machine-card').forEach(c=>c.querySelector('.open-detail').onclick=()=>openDetail(c.dataset.id));
 $$('.compare-input').forEach(i=>i.onchange=()=>toggleCompare(i.dataset.id,i.checked));
}
function cardHTML(x){const age=yearsSince(x.releaseDate);return `<article class="machine-card" data-id="${x.id}"><div><div class="manufacturer">${esc(x.manufacturer)}</div><div class="model">${esc(x.model)}</div><div class="chips"><span class="chip">${esc(x.colorType||'未確認')}</span><span class="chip">${esc(x.maxPaper||'未確認')}</span><span class="chip ${x.status==='販売終了'?'old':''}">${esc(x.status||'未確認')}</span>${x.releaseDate?`<span class="chip">${esc(x.releaseDate)}</span>`:''}${age?`<span class="chip">約${age.years}年${age.months}か月</span>`:''}</div></div><div class="speed">${speed(x)||'—'}<small>枚/分</small></div><div class="card-actions"><button class="text-button open-detail">詳細を見る</button><label class="compare-check"><input class="compare-input" data-id="${x.id}" type="checkbox" ${state.compare.has(x.id)?'checked':''}>比較</label></div></article>`}
function showSuggestions(){const q=$('#searchInput').value.trim();if(!q){$('#suggestions').classList.add('hidden');return}const items=state.data.filter(x=>searchTokens(q).every(t=>searchBlob(x).includes(t))).sort((a,b)=>score(b,q)-score(a,q)||releaseKey(b).localeCompare(releaseKey(a))).slice(0,5);if(!items.length){$('#suggestions').classList.add('hidden');return}$('#suggestions').innerHTML=items.map(x=>`<div class="suggestion" data-id="${x.id}"><div><strong>${esc(x.model)}</strong><br><small>${esc(x.manufacturer)}</small></div><small>${speed(x)}枚/分</small></div>`).join('');$('#suggestions').classList.remove('hidden');$$('.suggestion').forEach(s=>s.onclick=()=>{const x=state.byId.get(s.dataset.id);$('#searchInput').value=x.model;$('#suggestions').classList.add('hidden');render();openDetail(x.id)})}
function successorItems(x){return (x.successorIDs||[]).map(id=>state.byId.get(id)).filter(Boolean)}
function equivalentItems(x){const base=successorItems(x)[0]||x, sp=speed(base);if(!sp||!base.maxPaper||!base.colorType)return [];return state.data.filter(y=>speed(y)&&y.status==='現行'&&y.manufacturer!==base.manufacturer&&y.colorType===base.colorType&&y.maxPaper===base.maxPaper).map(y=>({...y,_diff:Math.abs(speed(y)-sp)})).sort((a,b)=>a._diff-b._diff||releaseKey(b).localeCompare(releaseKey(a))).slice(0,5)}
function replacementHTML(y,baseSpeed){const diff=speed(y)-baseSpeed;return `<div class="replacement" data-open-id="${y.id}"><strong>${esc(y.manufacturer)} ${esc(y.model)}</strong><small>${speed(y)}枚/分 ${diff===0?'（同速）':`（${diff>0?'+':''}${diff}枚/分）`} ・ ${esc(y.releaseDate||'発売時期要確認')}</small></div>`}
function openDetail(id){const x=state.byId.get(id);if(!x)return;const age=yearsSince(x.releaseDate), succ=successorItems(x), equivalents=equivalentItems(x), base=succ[0]||x;
 const specs=[['発売年月',x.releaseDate||'要確認'],['発売から',age?`約${age.years}年${age.months}か月`:'要確認'],['現在標準価格',money(x.currentPriceYen||x.priceYen)],['価格確認日',x.priceAsOf||'—'],['発売時価格',money(x.launchPriceYen)],['カラー速度',typeof x.speedColor==='number'?`${x.speedColor}枚/分`:x.speedColor||'—'],['モノクロ速度',x.speedMono?`${x.speedMono}枚/分`:'—'],['ファーストコピー(カラー)',safe(x.firstCopyColor)],['ファーストコピー(モノクロ)',safe(x.firstCopyMono)],['ウォームアップ',safe(x.warmupTime)],['片面スキャン',x.scanSpeedSimplex?`${x.scanSpeedSimplex}ページ/分`:'要確認'],['両面スキャン',x.scanSpeedDuplex?`${x.scanSpeedDuplex}ページ/分`:'要確認'],['読取解像度',safe(x.readResolution)],['書込解像度',safe(x.writeResolution)],['メモリ',safe(x.memory)],['ストレージ',safe(x.storage)],['標準給紙',safe(x.standardPaperCapacity)],['最大給紙',safe(x.maxPaperCapacity)],['寸法',safe(x.dimensions)],['重量',safe(x.weight)],['用紙坪量',safe(x.paperWeight)],['長尺紙',safe(x.longPaper)],['封筒',safe(x.envelope)],['FAX',safe(x.fax)],['無線LAN',safe(x.wirelessLAN)],['最大消費電力',safe(x.maxPowerConsumption)],['スペック充足率',`${x.completenessPercent||0}%`],['確認状態',safe(x.verificationStatus)],['最終確認',safe(x.lastVerified)]];
 $('#detailContent').innerHTML=`<div class="detail-title"><div class="manufacturer">${esc(x.manufacturer)}</div><h2>${esc(x.model)}</h2><p>${esc(x.series||'')}</p></div><div class="status-line"><span class="chip">${esc(x.colorType||'未確認')}</span><span class="chip">${esc(x.maxPaper||'未確認')}</span><span class="chip ${x.status==='販売終了'?'old':''}">${esc(x.status||'未確認')}</span><span class="chip">充足 ${x.completenessPercent||0}%</span></div><section class="section"><h3>基本スペック</h3><div class="spec-grid">${specs.map(([k,v])=>`<div class="spec"><label>${k}</label><strong>${esc(v)}</strong></div>`).join('')}</div></section>${succ.length?`<section class="section"><h3>現行後継機</h3><div class="replacement-list">${succ.map(y=>replacementHTML(y,speed(x))).join('')}</div></section>`:''}<section class="section"><h3>他メーカー同等クラス</h3><div class="replacement-list">${equivalents.length?equivalents.map(y=>replacementHTML(y,speed(base))).join(''):'候補なし'}</div></section><section class="section"><h3>メーカー公式情報</h3><p>${esc(x.sourceNote||'')}</p>${x.catalogUpdate?`<p>公式一覧から更新：${esc(x.catalogUpdate.at.slice(0,10))}</p>`:''}${x.sourceURL?`<a class="source-link" href="${esc(x.sourceURL)}" target="_blank" rel="noopener">公式ページを開く ↗</a>`:''}</section>`;
 $('#detailModal').classList.remove('hidden');$$('[data-open-id]').forEach(e=>e.onclick=()=>openDetail(e.dataset.openId));}
function toggleCompare(id,on){if(on&&state.compare.size>=4){alert('比較は最大4機種までです。');render();return}on?state.compare.add(id):state.compare.delete(id);saveCompare();render()}
function saveCompare(){localStorage.setItem('mfpCompare',JSON.stringify([...state.compare]));$('#compareCount')&&($('#compareCount').textContent=state.compare.size)}
function openCompare(){const items=[...state.compare].map(id=>state.byId.get(id)).filter(Boolean);if(!items.length){alert('比較したい機種にチェックを入れてください。');return}const rows=[['メーカー',x=>x.manufacturer],['発売年月',x=>x.releaseDate||'要確認'],['価格',x=>money(x.priceYen)],['カラー/モノクロ',x=>x.colorType],['最大用紙',x=>x.maxPaper],['分速',x=>`${speed(x)}枚/分`],['片面スキャン',x=>x.scanSpeedSimplex?`${x.scanSpeedSimplex}枚/分`:'要確認'],['両面スキャン',x=>x.scanSpeedDuplex?`${x.scanSpeedDuplex}枚/分`:'要確認'],['書込解像度',x=>safe(x.writeResolution)],['メモリ',x=>safe(x.memory)],['ストレージ',x=>safe(x.storage)],['FAX',x=>safe(x.fax)],['無線LAN',x=>safe(x.wirelessLAN)]];
 $('#compareContent').innerHTML=`<div class="compare-wrap"><table class="compare-table"><tr><th>項目</th>${items.map(x=>`<td><strong>${esc(x.model)}</strong><br><button class="remove-compare" data-remove="${x.id}">比較から外す</button></td>`).join('')}</tr>${rows.map(([k,f])=>`<tr><th>${k}</th>${items.map(x=>`<td>${esc(f(x))}</td>`).join('')}</tr>`).join('')}</table></div>`;$('#compareModal').classList.remove('hidden');$$('[data-remove]').forEach(b=>b.onclick=()=>{state.compare.delete(b.dataset.remove);saveCompare();render();openCompare()})}
function updateOnline(){$('#offlineBadge').classList.toggle('hidden',navigator.onLine)}
function installPWA(){if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js');const standalone=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone;if(!standalone&&!localStorage.getItem('installHintDismissed'))setTimeout(()=>$('#installHint').classList.remove('hidden'),1000)}
init().catch(e=>{$('#results').innerHTML=`<div class="empty">データを読み込めませんでした。<br>${esc(e.message)}</div>`;console.error(e)});
