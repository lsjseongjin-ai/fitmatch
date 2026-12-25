// Disposable PostgreSQL-compatible check; not a replacement for Supabase/pgTAP.
// Usage: node scripts/verify-db-pilot.mjs /absolute/path/to/pglite/dist/index.js
import fs from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (!process.argv[2]) {
  throw new Error('Specify the separately installed PGlite module entry point.');
}
const { PGlite } = await import(pathToFileURL(resolve(process.argv[2])).href);
const root = fileURLToPath(new URL('..', import.meta.url));

const db = new PGlite();
try {
console.log('Synthetic auth and assertion shim; no live Supabase connection.');
console.log('DB VERSION', (await db.query('select version()')).rows[0]);
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema extensions;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth,extensions to public;
create function extensions.plan(n int) returns text language sql as $$select 'plan '||n$$;
create function extensions.finish() returns text language sql as $$select 'finish'$$;
create function extensions.is(a anyelement,b anyelement,label text) returns text language plpgsql as $$
begin if a is distinct from b then raise exception 'ASSERTION FAILED: % (actual %, expected %)',label,a,b; end if; return 'ok '||label; end;$$;
create function extensions.throws_ok(stmt text, state text, message text, label text) returns text language plpgsql as $$
declare actual_state text; actual_message text;
begin
  begin execute stmt; exception when others then get stacked diagnostics actual_state = returned_sqlstate, actual_message = message_text; end;
  if actual_state is distinct from state or (message is not null and message is distinct from actual_message) then
    raise exception 'ASSERTION FAILED: % (actual % %, expected % %)', label,actual_state,actual_message,state,message;
  end if; return 'ok '||label;
end; $$;
create function extensions.lives_ok(stmt text, label text) returns text language plpgsql as $$
begin execute stmt; return 'ok '||label; exception when others then raise exception 'ASSERTION FAILED: %: %',label,sqlerrm; end;$$;
`);
for(const f of (await fs.readdir(root+'/supabase/migrations')).filter(f => f.endsWith('.sql')).sort()){
 console.log('MIGRATION',f); await db.exec(await fs.readFile(root+'/supabase/migrations/'+f,'utf8')); console.log('PASSED',f);
}
for(const f of (await fs.readdir(root+'/supabase/tests')).filter(f => f.endsWith('.sql')).sort()){
 const s=(await fs.readFile(root+'/supabase/tests/'+f,'utf8')).replace(/create extension if not exists pgtap with schema extensions;/ig,'');
 console.log('TEST',f);
 try {
 let res=await db.exec(s);
 let rows=res.flatMap(r=>r.rows??[]).flatMap(r=>Object.values(r)).filter(v=>typeof v==='string'&&v.startsWith('ok '));
 for(const row of rows)console.log(row);
 const planned=Number(s.match(/select plan\((\d+)\)/)?.[1]);
 if(rows.length!==planned)throw Error('assertion count mismatch '+rows.length+' vs '+planned);
 console.log('PASSED',f,rows.length);
 }catch(e){console.error('FAILED',f,e.message,e.code,e.detail,e.where);await db.exec('rollback; reset role;');process.exitCode=1;}
}
} catch(e){console.error('DB ERROR',e.message,e.code,e.detail,e.where,e.query?.slice(0,1000));process.exitCode=1;}
finally{await db.close();}
