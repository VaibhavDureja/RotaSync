(function(root){
'use strict';
function csv(text){
  const rows=[]; let row=[], field='', state='start';
  text=text.replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(state==='quoted'){
      if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else state='closed';}
      else field+=c;
      continue;
    }
    if(c===',' || c==='\n' || c==='\r'){
      row.push(field);field='';state='start';
      if(c!==','){if(c==='\r'&&text[i+1]==='\n')i++;rows.push(row);row=[];}
    }else if(c==='"'&&state==='start'){state='quoted';}
    else if(state==='closed'||c==='"'){throw Error('Malformed CSV quoting');}
    else{field+=c;state='plain';}
  }
  if(state==='quoted')throw Error('Unclosed CSV quote');
  if(row.length||field||state==='closed'){row.push(field);rows.push(row);}
  return rows.filter(r=>r.some(x=>x.trim()));
}
function dateValue(s){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('Use YYYY-MM-DD');
  const d=new Date(s+'T00:00:00Z');
  if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==s||s.slice(0,4)==='0000')throw Error('Invalid date');
  return d;
}
function minutes(s){
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s))throw Error('Use 24-hour HH:MM');
  return Number(s.slice(0,2))*60+Number(s.slice(3));
}
function parse(text){
  if(text.length>1000000)throw Error('CSV is too large (1 million characters max)');
  const rows=csv(text);
  if(!rows.length)throw Error('CSV is empty');
  const headers=rows.shift().map(x=>x.trim().toLowerCase());
  if(new Set(headers).size!==headers.length)throw Error('Duplicate column names');
  for(const k of ['date','start','end'])if(!headers.includes(k))throw Error('Missing column: '+k);
  if(rows.length>5000)throw Error('Limit: 5,000 shifts');
  if(!rows.length)throw Error('Add at least one shift');
  return rows.map((r,i)=>{
    try{
      if(r.length!==headers.length)throw Error('Wrong number of columns');
      const get=k=>(r[headers.indexOf(k)]||'').trim();
      const date=get('date'),start=get('start'),end=get('end'),d=dateValue(date);
      const a=minutes(start),b=minutes(end);
      if(a===b)throw Error('Start and end cannot be identical');
      const overnight=b<a, duration=b-a+(overnight?1440:0);
      const rawBreak=get('break_minutes'),rawRate=get('hourly_rate');
      if(rawBreak&&!/^\d+$/.test(rawBreak))throw Error('Break must be whole minutes');
      if(rawRate&&!/^\d+(?:\.\d{1,2})?$/.test(rawRate))throw Error('Invalid hourly rate');
      const breakMinutes=Number(rawBreak||0),rate=rawRate?Number(rawRate):null;
      if(breakMinutes>=duration||!Number.isSafeInteger(breakMinutes))throw Error('Break must be shorter than shift');
      if(rate!==null&&(!Number.isFinite(rate)||rate>1000000))throw Error('Hourly rate out of range');
      if(overnight)d.setUTCDate(d.getUTCDate()+1);
      const endDate=d.toISOString().slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(endDate))throw Error('End date out of range');
      return {date,start,end,endDate,workplace:get('workplace')||'Work shift',breakMinutes,paidMinutes:duration-breakMinutes,rate};
    }catch(e){throw Error('Data row '+(i+1)+': '+e.message);}
  });
}
function summary(shifts){
  return shifts.reduce((a,s)=>({minutes:a.minutes+s.paidMinutes,earnings:a.earnings+(s.rate===null?0:s.paidMinutes*s.rate/60),unpriced:a.unpriced+(s.rate===null?1:0)}),{minutes:0,earnings:0,unpriced:0});
}
function esc(s){return s.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');}
function fold(line){
  const enc=new TextEncoder();let current='',n=0,out=[];
  for(const c of line){const k=enc.encode(c).length;if(n+k>75){out.push(current);current=' ';n=1;}current+=c;n+=k;}
  out.push(current);return out.join('\r\n');
}
function ics(shifts,{now=new Date(),uid=()=>globalThis.crypto.randomUUID()}={}){
  const stamp=now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const time=(d,t)=>d.replace(/-/g,'')+'T'+t.replace(':','')+'00';
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//RotaSync//Shift Calendar//EN','CALSCALE:GREGORIAN'];
  for(const s of shifts)lines.push('BEGIN:VEVENT','UID:'+uid()+'@rotasync.local','DTSTAMP:'+stamp,'DTSTART:'+time(s.date,s.start),'DTEND:'+time(s.endDate,s.end),'SUMMARY:'+esc(s.workplace),'DESCRIPTION:'+esc('Unpaid break: '+s.breakMinutes+' minutes'),'END:VEVENT');
  lines.push('END:VCALENDAR');return lines.map(fold).join('\r\n')+'\r\n';
}
const api={csv,parse,summary,ics,fold};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RotaSync=api;
})(globalThis);
