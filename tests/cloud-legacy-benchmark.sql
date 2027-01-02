-- Disposable, isolated PostgreSQL 15+ cluster only. Load once per connection.
-- Run `select pg_temp.legacy_setup('flat',436,0);` outside the measurement.
-- Each following `select * from pg_temp.legacy_sample();` reports WAL bytes.
-- Enable log_statement_stats only around samples for backend user+system CPU.
-- Use a fresh transaction for each scenario, then roll it back.
create temporary table legacy_fixture(
  actor uuid, token uuid, rev uuid, scenario text, payload jsonb, tick integer
);
create function pg_temp.legacy_setup(scenario text, wh integer, pending integer, padding integer default 0)
returns void language plpgsql as $$
declare
  actor uuid:=gen_random_uuid();
  token uuid;
  rev uuid;
  base jsonb:='{"format":"ro-survivors-save","version":1,"exportedAt":"2027-01-01T00:00:00Z",
    "data":{"ro-survivors.characters.v1":[{"id":"hero","slot":0,"equipped":{}}],
    "ro-survivors.account.v1":{"inventory":[],"kafra":500},
    "ro-survivors.run.v1.hero":{"time":0,"runLoot":[],"runCards":[]}}}';
  bag constant text[]:='{data,ro-survivors.account.v1,inventory}';
  vault constant text[]:='{data,ro-survivors.warehouse.v1}';
  reserve constant text[]:='{data,ro-survivors.reserve.v1}';
  size integer:=case when scenario='small' then 40 else 1000 end;
  gear jsonb;
  v jsonb;
  r jsonb;
  doc jsonb;
  payload jsonb;
  saved jsonb;
  sold_count int;
  sockets jsonb;
begin
  insert into auth.users(id) values(actor);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',gen_random_uuid())::text,true);
  perform set_config('request.method','POST',true);
  token:=(public.ro_cloud_claim(gen_random_uuid())->>'lease_id')::uuid;
  with pieces as (
    select i,jsonb_build_object('uid',md5(i::text),'itemId',1105,'tier',1,'quality',2,'refine',0,
      'cards',jsonb_build_array((ro_guard.registry(false))[1+i%8],null),'jewels','[]'::jsonb,
      'affixes',jsonb_build_array(jsonb_build_object('stat','atk','value',1+i%9))) piece
      from generate_series(1,size+wh+pending) i
  )
  select jsonb_agg(piece order by i) filter(where i<=size),
    jsonb_agg(piece order by i) filter(where i>size and i<=size+wh),
    jsonb_agg(piece order by i) filter(where i>size+wh)
    into gear,v,r from pieces;
  if padding>0 then base:=jsonb_set(base,'{data,ro-survivors.run.v1.hero,padding}',to_jsonb(
    (select string_agg(md5(i::text),'') from generate_series(1,padding/32)i))); end if;
  doc:=jsonb_set(base,bag,gear);
  if scenario not in ('archive','sale_archive') then doc:=doc#-'{data,ro-survivors.run.v1.hero,padding}'; end if;
  if wh>0 then doc:=jsonb_set(doc,vault,jsonb_build_object('digest',repeat('a',64),'count',wh,'items',v)); end if;
  if pending>0 then doc:=jsonb_set(doc,reserve,jsonb_build_object('digest',repeat('b',64),'count',pending,'items',r)); end if;
  rev:=(public.ro_cloud_commit(token,null,doc)->>'revision')::uuid;
  assert rev is not null;
  select save into strict saved from public.ro_cloud_saves where owner_id=actor;
  -- Exclude the periodic archive unless explicitly testing its rotation.
  if scenario not in ('rotate','archive','sale_archive') then
    insert into public.ro_cloud_history(owner_id,revision,updated_at,save)
      select owner_id,revision,updated_at,save from public.ro_cloud_saves where owner_id=actor;
  end if;
  if scenario in ('small','modern','append') then
    payload:=jsonb_set(saved,bag,jsonb_build_object('count',size,'base',rev));
  elsif scenario='run' then
    payload:=jsonb_build_object('format','ro-survivors-run-v1','body',
      (base#-'{data,ro-survivors.account.v1}')||jsonb_build_object('uploadId',gen_random_uuid()));
  elsif scenario in ('sale','batch','clear','sale_archive','bad_sale') then
    -- Legacy merchant sells the first N warehouse pieces. Each piece has
    -- two slots, one affix, quality 2 and is worth 20*4 + 15 + 20 = 115.
    sold_count:=case scenario when 'batch' then 1201 when 'clear' then wh else 1 end;
    select jsonb_object_agg(card,qty) into sockets from (
      select v->i->'cards'->>0 card,count(*) qty
        from generate_series(0,sold_count-1)i group by 1
    ) totals;
    payload:=jsonb_set(base,bag,gear||coalesce((select jsonb_agg(v->i order by i)
      from generate_series(sold_count,wh-1)i),'[]')||coalesce(r,'[]'));
    payload:=jsonb_set(payload,'{data,ro-survivors.account.v1,kafra}',
      to_jsonb(500+115*sold_count+case when scenario='bad_sale' then 1 else 0 end));
    payload:=jsonb_set(payload,'{data,ro-survivors.account.v1,cards}',sockets);
  else
    payload:=jsonb_set(base,bag,gear||coalesce(v,'[]'::jsonb)||coalesce(r,'[]'::jsonb));
    if scenario='unsafe' then payload:=jsonb_set(payload,bag||array['1000','refine'],'3'); end if;
  end if;
  insert into legacy_fixture values(actor,token,rev,scenario,payload,0);
end;
$$;

create function pg_temp.legacy_sample() returns table(result text, wal bigint, rpc_ms numeric)
language plpgsql as $$
declare
  f legacy_fixture;
  p jsonb;
  reply jsonb;
  start_lsn pg_lsn;
  started timestamptz;
  bag constant text[]:='{data,ro-survivors.account.v1,inventory}';
begin
  select * into strict f from legacy_fixture;
  f.tick:=f.tick+1;
  if f.scenario='run' then
    p:=jsonb_set(f.payload,'{body,data,ro-survivors.run.v1.hero,time}',to_jsonb(f.tick));
  else
    p:=jsonb_set(f.payload,'{data,ro-survivors.characters.v1,0,jobExp}',to_jsonb(f.tick));
    if f.scenario in ('small','modern','append') then p:=jsonb_set(p,bag||'{"base"}',to_jsonb(f.rev)); end if;
    if f.scenario='append' then
      -- Same shape as the observed-prefix fast path. Use deterministic
      -- synthetic digests, verified against browser hashes in the RPC test.
      p:=jsonb_set(p,'{data,ro-survivors.warehouse.v1}',jsonb_build_object(
        'base',case when f.tick=1 then repeat('a',64) else repeat(md5((f.tick-1)::text),2) end,
        'digest',repeat(md5(f.tick::text),2),
        'count',(p#>>'{data,ro-survivors.warehouse.v1,count}')::int+f.tick,
        'append',jsonb_build_array(jsonb_build_object('uid','loot'||f.tick,'itemId',1105,'cards','[]'::jsonb))));
    end if;
    if f.scenario in ('drop','overfull') then
      p:=jsonb_set(p,bag,(p#>bag)||(select jsonb_agg(jsonb_build_object(
        'uid','loot'||i,'itemId',1105,'cards','[]'::jsonb) order by i) from generate_series(1,f.tick)i));
    end if;
  end if;
  perform set_config('response.status','',true);
  start_lsn:=pg_current_wal_insert_lsn();
  started:=clock_timestamp();
  begin
    reply:=public.ro_cloud_commit(f.token,f.rev,p);
  exception when sqlstate 'PT429' then
    reply:='{"code":"PT429"}';
  end;
  rpc_ms:=round(extract(epoch from clock_timestamp()-started)*1000,3);
  wal:=pg_wal_lsn_diff(pg_current_wal_insert_lsn(),start_lsn);
  result:=case when reply ? 'revision' then 'saved' else reply->>'code' end;
  assert result is not null and result in ('saved','PT422','PT429'),reply;
  update legacy_fixture set tick=f.tick,rev=coalesce((reply->>'revision')::uuid,f.rev);
  return next;
end;
$$;
