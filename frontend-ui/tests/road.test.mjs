import test from 'node:test'
import assert from 'node:assert/strict'
import { addFix, arrived, finish, ledger, markStop, moveStop, summary, trackLength } from '../src/road.ts'

test('expense split preserves every kopeck and all balances sum to zero', () => {
  const item = { people:['Я','Дина','Илья'],expenses:[{cost:1001,category:'fuel',payer:0},{cost:100,category:'meals',payer:2}],
    amounts:{fuel:20,tickets:0,meals:2,lodging:0,other:0} }
  const result = ledger(item)
  assert.equal(result.total,11.01)
  assert.equal(result.plan,22)
  assert.equal(result.shares.reduce((total,s)=>total+s.balance,0),0)
  assert.deepEqual(ledger({...item,expenses:item.expenses.slice(0,1)}).shares.map(s=>s.share),[334,334,333])
})

test('confirmed visits and moves keep identity across repeated stops', () => {
  const rows=['a','b','c'].map((id,i)=>({id,day:i===2?1:0,status:'planned',place:12,region:4}))
  const stops = moveStop(rows,'b','a')
  assert.deepEqual(stops.map(s=>s.id),['b','a','c'])
  assert.deepEqual(moveStop(stops,'a','c'),stops)
  const p = {stops:markStop({stops},'b','visited','2026-01-02',true)}
  assert.equal(p.stops[0].diary,true)
  assert.equal(rows[1].status,'planned')
  const ended=finish(p,'2026-01-02')
  assert.equal(summary(ended).skipped,2)
  assert.equal(summary(ended).places,1)
  assert.equal(markStop(p,'b','planned','2026-01-03')[0].visited,null)
})

test('GPS ignores jitter, separates signal gaps, and gates arrival by accuracy', () => {
  const a = {latitude:54,longitude:56,accuracy:7,time:1000}
  const b = {...a,latitude:54.001,time:11000}
  const initial=addFix([],a,true)
  assert.equal(addFix(initial,{...a,accuracy:99},false),initial)
  assert.equal(addFix(initial,{...a,latitude:54.00001,time:2000},false),initial)
  const good=addFix(initial,b,false)
  assert.ok(trackLength(good)>110 && trackLength(good)<112)
  assert.equal(trackLength(addFix(good,{...b,latitude:55,time:300000},false)),trackLength(good))
  assert.equal(trackLength(addFix(good,a,true)),trackLength(good))
  assert.equal(arrived(a,a),true)
  assert.equal(arrived({...a,accuracy:120},a),false)
  assert.equal(arrived(a,b),false)
})
