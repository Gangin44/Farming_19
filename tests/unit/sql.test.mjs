import {expect,it} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';

const sql=path=>readFileSync('supabase/'+path,'utf8').replaceAll('\r\n','\n');
it('Preview PostgREST 매개변수와 마이그레이션 선언의 정적 대조',()=>{
  const all=readdirSync('supabase/migrations').filter(x=>x.endsWith('.sql')).sort().map(x=>sql('migrations/'+x)).join('\n');
  const declarations=new Map([...all.matchAll(/create (?:or replace )?function public\.(\w+)\(([^)]*)\)/gi)].map(([,name,params])=>
    [name,params?params.split(',').map(p=>p.trim().split(/\s/)[0]).sort():[]]));
  const checks=[...sql('preview-check.sql').matchAll(/\('(\w+)','([\w,]*)','(?:authenticated|service_role)'\)/g)];
  expect(checks.length).toBeGreaterThanOrEqual(30);
  for(const [,fn,args] of checks)expect(declarations.get(fn),fn).toEqual(args?args.split(',').sort():[]);
  expect(all).toContain('::date AS "day"');
});
it('01~04 psql 묶음은 01 전용 순서와 증분을 중복 없이 포함한다 (정적)',()=>{
  const paths=readdirSync('supabase/migrations').filter(name=>/^000[1-9]_.*\.sql$/.test(name)).sort();
  expect(paths).toHaveLength(9);
  for(const [path,n] of [['review.sql',5],['review-04.sql',9]]){
    const script=sql(path);
    expect(script).toContain('\\set ON_ERROR_STOP on');
    expect(script.toLowerCase()).toMatch(/begin;[\s\S]*commit;/);
    expect([...script.matchAll(/^\\ir migrations\/(\S+)$/gm)].map(m=>m[1])).toEqual(paths.slice(0,n));
  }
  const search=sql('migrations/0008_search.sql'),budget=sql('migrations/0009_ai_budget.sql');
  expect(search).toContain('alter table eeon_internal.chunk_links enable row level security');
  expect(search).toContain('revoke select on public.cases from authenticated');
  expect(search).toContain('f.embedding <=> query_vector::vector');
  expect(budget).toMatch(/revoke all on function public.ai_reserve.*public.ai_finish.*from public,anon,authenticated;/);
  expect(budget).toMatch(/grant execute on function public.ai_reserve.*public.ai_finish.*to service_role;/);
  expect(budget).toContain('revoke select on public.ai_prompt_logs from authenticated');
  for(const test of ['access','members','ai'])expect(sql('tests/'+test+'.sql').trim()).toMatch(/rollback;$/i);
});
it('10 전체 묶음은 단계별 이력을 보존하고 입퇴장 내부 표에 직접 권한을 주지 않는다 (정적)',()=>{
 const paths=readdirSync('supabase/migrations').filter(x=>/^\d{4}_.*\.sql$/.test(x)).sort();
 expect(paths).toHaveLength(16);
 for(const [name,count] of [['review-09.sql',14],['review-10.sql',16]]){
  const file=sql(name);
  expect([...file.matchAll(/^\\ir migrations\/(\S+)$/gm)].map(m=>m[1])).toEqual(paths.slice(0,count));
  expect(file.trim()).toMatch(/^\\set ON_ERROR_STOP on\nbegin;[\s\S]*commit;$/);
 }
 const presence=sql('migrations/0015_room_members.sql');
 expect(presence).toContain('alter table eeon_internal.room_members enable row level security');
 expect(presence).toContain('revoke all on eeon_internal.room_members from public,anon,authenticated');
 expect(sql('tests/workflow.sql').trim()).toMatch(/rollback;$/i);
});
