import { distance } from './trips'
import { rub } from './journeys'
import { ledger, summary, trackLength } from './road'
import type { LocalRun } from './roadStore'

export function postcard(item: LocalRun) {
  const p = item.state
  const {done,regions} = summary(p)
  const canvas = document.createElement('canvas')
  canvas.width = 1200; canvas.height = 850
  const ctx = canvas.getContext('2d')!
  const sky = ctx.createLinearGradient(0,0,0,850)
  sky.addColorStop(0,'#173e38'); sky.addColorStop(1,'#48735a')
  ctx.fillStyle = sky; ctx.fillRect(0,0,1200,850)
  ctx.fillStyle = '#e6b583'; ctx.beginPath(); ctx.arc(980,207,95,0,2*Math.PI); ctx.fill()
  for (let k=0;k<3;k++) {
    ctx.fillStyle = ['#74977d','#426e5e','#153c34'][k]
    ctx.beginPath(); ctx.moveTo(0,850)
    for (let x=0;x<=1200;x+=5) ctx.lineTo(x,450+k*82+Math.sin(x/163+k)*68+Math.sin(x/97+k*3)*32+Math.cos(x/43)*9)
    ctx.lineTo(1200,850); ctx.fill()
  }
  ctx.fillStyle='#fff6de'; ctx.font='bold 24px Arial'
  ctx.fillText('БАШГИД    /    БАШКОРТОСТАН',70,80)
  ctx.font='64px Georgia'; ctx.fillText(p.name,70,192,780)
  ctx.font='30px Arial'; ctx.fillText(p.started+'  —  '+p.finished,70,258)
  ctx.font='bold 35px Arial'
  ctx.fillText('Посещено остановок · '+done.length,70,710)
  ctx.fillText('Территорий · '+regions,70,770)
  const length = trackLength(item.track)
  if (length) ctx.fillText(distance(length)+' по GPS',745,770,390)
  return canvas.toDataURL('image/png')
}

export async function downloadReport(item: LocalRun, photos: number | undefined, badges: string[]) {
  const [{default:pdf},{default:fonts}] = await Promise.all([import('pdfmake/build/pdfmake'),import('pdfmake/build/vfs_fonts')])
  const p = item.state
  const costs = ledger(p)
  pdf.createPdf({ defaultStyle:{color:'#193b32',fontSize:11,lineHeight:1.28}, content:[
    {image:postcard(item),width:510},
    {text:'Итоги путешествия',bold:true,fontSize:20,margin:[0,18,0,8]},
    'Расходы · '+rub(costs.total)+'   /   План · '+rub(costs.plan),
    ...costs.rows.map(r => r.label+' · '+rub(r.actual)+' из '+rub(r.plan)),
    ...costs.shares.map(s => s.name+' · оплачено '+rub(s.paid/100)+' · доля '+rub(s.share/100)),
    ...(photos == null ? [] : ['Фотографий в дневнике · '+photos]),
    ...badges.map(b=>'Достижение · '+b),
    {text:'Программа',bold:true,fontSize:18,margin:[0,18,0,8]},
    ...[...p.stops].sort((a,b)=>a.day-b.day).map(s=>'День '+(s.day+1)+' · '+s.name+' · '+(s.visited ?? 'Пропущено')),
  ] },undefined,undefined,fonts).download('bashgid-trip.pdf')
}
