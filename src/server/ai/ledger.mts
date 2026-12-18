import 'server-only';
import {DatabaseSync} from 'node:sqlite';

// Isolated SQLite ledger for repeatable accounting tests. Live uses ai_reserve / ai_finish.
export function makeInMemoryBudget(limitUsd:number,db=new DatabaseSync(':memory:')){
  const limit=Math.floor(limitUsd*1e9);
  if(!Number.isSafeInteger(limit)||limit<0)throw Error('invalid limit');
  db.exec(`pragma busy_timeout=5000;
    create table if not exists test_budget(id integer primary key,cap integer,reserved integer,settled integer,check(reserved+settled<=cap));
    create table if not exists test_usage(rid text primary key,upper_bound integer,actual integer);`);
  db.prepare('insert or ignore into test_budget values(1,?,0,0)').run(limit);
  const read=()=>db.prepare('select * from test_budget where id=1').get()!;
  function write<T>(fn:()=>T){
    db.exec('begin immediate');
    try{const value=fn();db.exec('commit');return value}
    catch(e){db.exec('rollback');throw e}
  }
  return {
    reserve(request_id:string,cap:number){
      return write(()=>{
        const old=db.prepare('select upper_bound from test_usage where rid=?').get(request_id);
        if(old)return {status:'existing',request_id,reserved_usd:Number(old.upper_bound)/1e9};
        const n=Math.ceil(cap*1e9);
        if(!Number.isSafeInteger(n)||n<=0||!db.prepare('update test_budget set reserved=reserved+? where id=1 and reserved+settled+?<=min(cap,?)').run(n,n,limit).changes)
          return {status:'blocked',request_id,reserved_usd:0};
        db.prepare('insert into test_usage values(?,?,null)').run(request_id,n);
        return {status:'new',request_id,reserved_usd:n/1e9};
      });
    },
    settle(id:string,cost:number|null){
      return write(()=>{
        const row=db.prepare('select * from test_usage where rid=?').get(id);
        if(row?.actual!=null)return 'existing';
        if(!row||cost==null||!Number.isFinite(cost)||cost<0||Math.ceil(cost*1e9)>Number(row.upper_bound))return 'reserved';
        const actual=Math.ceil(cost*1e9);
        db.prepare('update test_budget set reserved=reserved-?,settled=settled+? where id=1').run(row.upper_bound,actual);
        db.prepare('update test_usage set actual=? where rid=?').run(actual,id);
        return 'settled';
      });
    },
    snapshot(){
      const row=read();
      return {budget:{limit_usd:Number(row.cap)/1e9,reserved_usd:Number(row.reserved)/1e9,settled_usd:Number(row.settled)/1e9},
        requests:db.prepare('select count(*) n from test_usage').get()!.n};
    },
    close(){db.close()},
  };
}
