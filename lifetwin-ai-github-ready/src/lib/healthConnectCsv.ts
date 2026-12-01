export interface HealthConnectDay {
  dateKey: string;
  steps: number | null;
  distanceMeters: number | null;
  floors: number | null;
  calories: number | null;
  activeCalories: number | null;
  exerciseMinutes: number | null;
  exerciseNames: string[];
  heartRateMin: number | null;
  heartRateMax: number | null;
  heartRateAvg: number | null;
  hrvAvg: number | null;
  spo2Avg: number | null;
  respiratoryRateAvg: number | null;
  restingHrAvg: number | null;
  bpSystolic: number | null;
  bpDiastolic: number | null;
  glucoseMmol: number | null;
  temperatureC: number | null;
  sources: string[];
}
export interface HealthConnectSnapshot { days: HealthConnectDay[]; updatedAt: string; files: string[]; }
export const HEALTH_CONNECT_STORAGE_PREFIX = 'lifetwin-health-connect-csv-v1:';
const storageKey = (userId: string) => HEALTH_CONNECT_STORAGE_PREFIX + (userId || 'guest');

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let value = ''; let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i=0;i<source.length;i+=1) {
    const c=source[i];
    if(c==='"'&&quoted&&source[i+1]==='"'){value+='"';i+=1;}
    else if(c==='"') quoted=!quoted;
    else if(c===','&&!quoted){row.push(value.trim());value='';}
    else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&source[i+1]==='\n')i+=1;row.push(value.trim());if(row.some(Boolean))rows.push(row);row=[];value='';}
    else value+=c;
  }
  row.push(value.trim()); if(row.some(Boolean))rows.push(row); return rows;
}
const num=(raw?:string|null):number|null=>{const text=String(raw??'').replace(/,/g,'').trim();if(!text)return null;const value=Number(text);return Number.isFinite(value)?value:null;};
const dayOf=(row:Record<string,string>)=>row.Date||row.date||row['Start Date']||'';
function emptyDay(dateKey:string):HealthConnectDay{return{dateKey,steps:null,distanceMeters:null,floors:null,calories:null,activeCalories:null,exerciseMinutes:null,exerciseNames:[],heartRateMin:null,heartRateMax:null,heartRateAvg:null,hrvAvg:null,spo2Avg:null,respiratoryRateAvg:null,restingHrAvg:null,bpSystolic:null,bpDiastolic:null,glucoseMmol:null,temperatureC:null,sources:[]};}
function mergeValue<T extends keyof HealthConnectDay>(target:HealthConnectDay,source:HealthConnectDay,key:T){const v=source[key];if(v!==null&&v!==undefined&&(!(Array.isArray(v))||v.length)) (target as any)[key]=v;}

export async function parseHealthConnectCsvFiles(files: File[]): Promise<HealthConnectDay[]> {
  const grouped=new Map<string,HealthConnectDay>();
  const sessions=new Set<string>();
  for(const file of files){
    if(!/\.(csv|tsv)$/i.test(file.name))continue;
    const rows=parseCsv(await file.text()); if(rows.length<2)continue;
    const headers=rows[0].map(v=>v.trim());
    for(const values of rows.slice(1)){
      const row=Object.fromEntries(headers.map((header,index)=>[header,values[index]||''])) as Record<string,string>;
      const date=dayOf(row).trim().slice(0,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
      const day=grouped.get(date)||emptyDay(date); const source=row['Source(s)']||'CSV import';
      if(!day.sources.includes(source))day.sources.push(source);
      const activity=Object.keys(row).some(key=>/^(Steps|Distance \(m\)|Active Calories \(kcal\)|Exercise Name)$/i.test(key));
      if(activity){
        const s=num(row.Steps); if(s!==null)day.steps=Math.max(day.steps??0,s);
        const d=num(row['Distance (m)']); if(d!==null)day.distanceMeters=Math.max(day.distanceMeters??0,d);
        const fl=num(row['Floors climbed']); if(fl!==null)day.floors=Math.max(day.floors??0,fl);
        const cal=num(row['Total Calories (kcal)']); if(cal!==null)day.calories=Math.max(day.calories??0,cal);
        const active=num(row['Active Calories (kcal)']); if(active!==null)day.activeCalories=Math.max(day.activeCalories??0,active);
        const exercise=row['Exercise Name']?.trim(); const duration=num(row['Duration (min)']);
        if(exercise&&duration!==null){const start=row['Start Date/Time']||'';const signature=[date,start,exercise,duration].join('|');if(!sessions.has(signature)){sessions.add(signature);day.exerciseMinutes=(day.exerciseMinutes??0)+duration;if(!day.exerciseNames.includes(exercise))day.exerciseNames.push(exercise);}}
      }
      const hrMin=num(row['Heart rate min (bpm)']); if(hrMin!==null)day.heartRateMin=hrMin;
      const hrMax=num(row['Heart rate max (bpm)']); if(hrMax!==null)day.heartRateMax=hrMax;
      const hrAvg=num(row['Heart rate avg (bpm)']); if(hrAvg!==null)day.heartRateAvg=hrAvg;
      const hrv=num(row['Heart rate variability avg (ms)']); if(hrv!==null)day.hrvAvg=hrv;
      const oxygen=num(row['Oxygen saturation avg (%)']); if(oxygen!==null)day.spo2Avg=oxygen;
      const resp=num(row['Respiratory rate avg (breaths/min)']); if(resp!==null)day.respiratoryRateAvg=resp;
      const resting=num(row['Resting heart rate avg (bpm)']); if(resting!==null)day.restingHrAvg=resting;
      const pressures=(row['Blood pressure (mmHg)']||'').match(/\d{2,3}\s*\/\s*\d{2,3}/g)||[];
      if(pressures.length){const values=pressures.map(item=>item.split('/').map(Number));day.bpSystolic=Number((values.reduce((sum,p)=>sum+p[0],0)/values.length).toFixed(1));day.bpDiastolic=Number((values.reduce((sum,p)=>sum+p[1],0)/values.length).toFixed(1));}
      const glucose=num(row['Blood glucose (mmol/L)']);if(glucose!==null)day.glucoseMmol=glucose;
      const temp=num(row['Body temperature (°C)']);if(temp!==null)day.temperatureC=temp;
      grouped.set(date,day);
    }
  }
  return Array.from(grouped.values()).sort((a,b)=>a.dateKey.localeCompare(b.dateKey));
}
function mergeDay(oldDay:HealthConnectDay|undefined,newDay:HealthConnectDay):HealthConnectDay{
  if(!oldDay)return newDay;
  const merged={...oldDay,exerciseNames:[...new Set([...oldDay.exerciseNames,...newDay.exerciseNames])],sources:[...new Set([...oldDay.sources,...newDay.sources])]};
  (Object.keys(newDay) as Array<keyof HealthConnectDay>).forEach(key=>mergeValue(merged,newDay,key));
  merged.exerciseNames=[...new Set([...oldDay.exerciseNames,...newDay.exerciseNames])];
  merged.sources=[...new Set([...oldDay.sources,...newDay.sources])];
  if(newDay.exerciseMinutes!==null)merged.exerciseMinutes=newDay.exerciseMinutes;
  return merged;
}
export function loadHealthConnectSnapshot(userId:string):HealthConnectSnapshot{
  try{const value=localStorage.getItem(storageKey(userId));if(value){const parsed=JSON.parse(value) as HealthConnectSnapshot;if(Array.isArray(parsed.days))return parsed;}}catch{/* ignore inaccessible local storage */}
  return{days:[],updatedAt:'',files:[]};
}
export function saveHealthConnectCsvData(userId:string,days:HealthConnectDay[],files:string[]):HealthConnectSnapshot{
  const prior=loadHealthConnectSnapshot(userId);const byDate=new Map(prior.days.map(day=>[day.dateKey,day]));
  days.forEach(day=>byDate.set(day.dateKey,mergeDay(byDate.get(day.dateKey),day)));
  const snapshot={days:Array.from(byDate.values()).sort((a,b)=>a.dateKey.localeCompare(b.dateKey)),updatedAt:new Date().toISOString(),files:[...new Set([...prior.files,...files])]};
  localStorage.setItem(storageKey(userId),JSON.stringify(snapshot));
  window.dispatchEvent(new CustomEvent('lifetwin-health-connect-csv-updated',{detail:{userId}}));
  return snapshot;
}
function bytesToBase64(bytes:Uint8Array):string{let binary='';bytes.forEach(byte=>{binary+=String.fromCharCode(byte);});return btoa(binary);}
function base64ToBytes(value:string):Uint8Array{return Uint8Array.from(atob(value),char=>char.charCodeAt(0));}
async function getSnapshotKey(userId:string):Promise<CryptoKey>{
  const keyName=storageKey(userId)+':encryption-key';
  let raw=localStorage.getItem(keyName);
  if(!raw){const bytes=crypto.getRandomValues(new Uint8Array(32));raw=bytesToBase64(bytes);localStorage.setItem(keyName,raw);}
  return crypto.subtle.importKey('raw',base64ToBytes(raw),{name:'AES-GCM'},false,['encrypt','decrypt']);
}
async function encryptSnapshot(userId:string,snapshot:HealthConnectSnapshot){
  const key=await getSnapshotKey(userId);const iv=crypto.getRandomValues(new Uint8Array(12));
  const plaintext=new TextEncoder().encode(JSON.stringify(snapshot));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plaintext);
  return{version:1,iv:bytesToBase64(iv),ciphertext:bytesToBase64(new Uint8Array(ciphertext))};
}
async function decryptSnapshot(userId:string,value:any):Promise<HealthConnectSnapshot>{
  if(value?.version!==1||typeof value.iv!=='string'||typeof value.ciphertext!=='string')throw new Error('Saved health data has an unsupported encrypted format.');
  const key=await getSnapshotKey(userId);const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(value.iv)},key,base64ToBytes(value.ciphertext));
  const snapshot=JSON.parse(new TextDecoder().decode(plaintext)) as HealthConnectSnapshot;
  if(!Array.isArray(snapshot.days))throw new Error('Saved health data could not be read on this browser.');
  return snapshot;
}
export function cacheHealthConnectSnapshot(userId:string,snapshot:HealthConnectSnapshot):void{
  try{localStorage.setItem(storageKey(userId),JSON.stringify(snapshot));window.dispatchEvent(new CustomEvent('lifetwin-health-connect-csv-updated',{detail:{userId}}));}catch{/* keep the in-memory dashboard usable if storage is full */}
}
/** Persist this browser's imported health snapshot to the private server-side store. */
export async function syncHealthConnectSnapshot(userId:string,snapshot:HealthConnectSnapshot):Promise<HealthConnectSnapshot>{
  const encrypted=await encryptSnapshot(userId,snapshot);
  const response=await fetch('/api/health-data',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId,encrypted})});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(payload.error||'Cloud health-data sync is unavailable.');
  return snapshot;
}
/** Restore the last server snapshot after a reload or when local browser data was cleared. */
export async function restoreHealthConnectSnapshot(userId:string):Promise<HealthConnectSnapshot|null>{
  const response=await fetch('/api/health-data?userId='+encodeURIComponent(userId),{credentials:'same-origin'});
  if(response.status===404||response.status===503)return null;
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(payload.error||'Could not load saved health data.');
  return payload.encrypted?decryptSnapshot(userId,payload.encrypted):null;
}
export async function clearRemoteHealthConnectSnapshot(userId:string):Promise<void>{
  const response=await fetch('/api/health-data?userId='+encodeURIComponent(userId),{method:'DELETE',credentials:'same-origin'});
  if(!response.ok&&response.status!==404){const payload=await response.json().catch(()=>({}));throw new Error(payload.error||'Could not clear saved health data.');}
}
export function subscribeHealthConnectUpdates(handler:()=>void):()=>void{
  const changed=(event:Event)=>handler();
  window.addEventListener('storage',changed);window.addEventListener('lifetwin-health-connect-csv-updated',changed);
  return()=>{window.removeEventListener('storage',changed);window.removeEventListener('lifetwin-health-connect-csv-updated',changed);};
}

