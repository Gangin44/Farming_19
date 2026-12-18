import {expect,it,vi,afterEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {config} from '../../src/server/config';
vi.mock('server-only',()=>({}));
afterEach(()=>{vi.unstubAllEnvs()});

it('설정만 검사: 실연동에서 가상 계정 경로 및 미확인 시험 환경 차단',()=>{
  vi.stubEnv('APP_MODE','live');
  vi.stubEnv('APP_URL','https://example.invalid');
  vi.stubEnv('IDENTITY_POLICY','test_only');
  expect(()=>config(new Request('https://example.invalid/api/demo/session'))).toThrow('찾을 수 없습니다');
  expect(()=>config(new Request('https://example.invalid/api/me'))).toThrow('서비스 상태');
});
it('SQL 정적 대조: 적용 순서와 RLS 대상 (DB 실행 아님)',()=>{
  const read=(path:string)=>readFileSync(`supabase/${path}`,'utf8');
  const order=[...read('review.sql').matchAll(/\\ir (\S+)/g)].map(x=>x[1]);
  expect(order).toHaveLength(5);
  const sql=order.map(read).join('\n');
  const tables=[...sql.matchAll(/^create table (\w+)\(/gm)].map(x=>x[1]);
  const manifest=sql.split('insert into eeon_internal.manifest')[1].split('::regclass[]')[0];
  expect([...manifest.matchAll(/'(\w+)'/g)].map(x=>x[1]).sort()).toEqual(tables.sort());
  expect(tables.length).toBeGreaterThan(50);
  for(const table of tables)expect(sql.split(`create table ${table}(`)[1].split(';')[0]).toContain('created_at');
  expect(sql).toContain('alter table %s enable row level security');
  expect(sql.match(/exclude using gist/g)).toHaveLength(2);
  expect(read('tests/access.sql').trim().endsWith('rollback;')).toBe(true);
});