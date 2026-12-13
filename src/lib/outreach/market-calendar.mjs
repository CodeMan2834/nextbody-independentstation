import markets from './market-days.json' with {type:'json'};

const english=new Intl.DisplayNames(['en'],{type:'region'});
const chinese=new Intl.DisplayNames(['zh-CN'],{type:'region'});
const names=new Map(), clocks=new Map();
const normalize=s=>s.trim().toLowerCase().replace(/\./g,'').replace(/\s+/g,' ');
for(const code of Object.keys(markets)){
 for(const label of [code,english.of(code),chinese.of(code)])names.set(normalize(label),code);
}
for(const [code,aliases] of Object.entries({
 GB:['UK','Great Britain','England','Scotland','Wales','Northern Ireland'],
 AE:['阿联酋','UAE','阿拉伯联合酋长国'],SA:['KSA','沙特','Kingdom of Saudi Arabia'],
 TR:['Turkey'],CZ:['Czech Republic'],RU:['Russian Federation'],NL:['Holland'],
 VN:['Viet Nam'],LA:['Lao PDR'],PS:['Palestine'],MM:['Myanmar','Burma'],IR:['Iran']
})){
 for(const label of aliases)names.set(normalize(label),code);
}

function localDay(zone,time){
 if(!clocks.has(zone))clocks.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}));
 return clocks.get(zone).format(time);
}

// The CRM only knows the market, not the recipient's city. Require every
// listed market and each of its time zones to be open, including SMTP margin.
export function marketHold(country,now=Date.now()){
 const input=typeof country==='string'?normalize(country):'';
 const parts=names.has(input)?[input]:input.split(/[、,，;；/|&+]|\s+and\s+/u);
 const codes=new Set(parts.map(s=>names.get(s.trim())));
 if(codes.has(undefined))return '市场待核实';
 for(const code of codes){
   const market=markets[code],label=chinese.of(code);
   for(const zone of market.zones){
     try{
       const day=localDay(zone,now);
       const dates=market.closed[day.slice(0,4)];
       if(!dates)return label+' · 日历待更新';
       if(market.weekend.includes(new Date(day+'T00:00:00Z').getUTCDay()))return label+' · 当地周末';
       if(dates.split(' ').includes(day.slice(5).replace('-','')))return label+' · 当地节假日';
       if(day!==localDay(zone,Number(now)+120000))return label+' · 临近跨日';
     }catch{return label+' · 时区待核实'}
   }
 }
 return null;
}
