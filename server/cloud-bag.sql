-- PostgreSQL 15+. Apply after the updated game-security, save-rejections and
-- cloud-warehouse migrations. No bulk rewrite of old saves or history.
begin;
set local lock_timeout='3s';

do $$
begin
  if to_regprocedure('ro_guard.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean)') is null
     or to_regprocedure('ro_guard.checked_backup_bytes(jsonb)') is null
     or strpos(pg_get_functiondef('ro_guard.validate_save()'::regprocedure),'old.run_account->0')=0
     or strpos(pg_get_functiondef('ro_guard.split_warehouse()'::regprocedure),'old.run_account->0')=0
     or strpos(pg_get_functiondef('ro_guard.trim_warehouses()'::regprocedure),'new.run_account->0')=0 then
    raise exception 'Update game-security, save-rejections and cloud-warehouse first';
  end if;
  if to_regclass('ro_guard.cloud_save_heads') is null then
    if to_regclass('ro_guard.ro_cloud_saves') is null then
      alter table public.ro_cloud_saves set schema ro_guard;
    else
      -- Preserve every split account, RLS policy, foreign key and revision.
      -- Replacing the view in place also preserves its dependencies.
      lock table ro_guard.ro_cloud_saves in access exclusive mode;
      drop trigger if exists ro_save_full on public.ro_cloud_saves;
      drop function if exists ro_guard.write_full_save();
    end if;
    alter table ro_guard.ro_cloud_saves rename to cloud_save_heads;
    alter table ro_guard.cloud_save_heads add column bag_slots smallint[], add column bag_bytes integer;
  end if;
  if not exists(select from pg_attribute where attrelid='ro_guard.cloud_save_heads'::regclass
      and attname='run_account' and not attisdropped) then
    alter table ro_guard.cloud_save_heads add column run_account jsonb, add column run_account_bytes integer;
    alter table ro_guard.cloud_save_heads add constraint ro_checkpoint_pair check ((
      (run_account is null and run_account_bytes is null) or
      (run_account is not null and run_account_bytes>0 and not (save->'data' ? 'ro-survivors.account.v1')
       and octet_length(save::text)+run_account_bytes<=16777216)
    ) is true) not valid;
  end if;
end;
$$;

-- A fresh cache avoids trusting pre-upgrade bag_unworn values, which
-- included loose starters. NULL means unknown, -1 means the list fits
-- even before exemptions. No need to rewrite any existing saves.
alter table ro_guard.cloud_save_heads add column if not exists bag_used integer;

alter table ro_guard.cloud_save_heads add column if not exists gear_pending boolean;
-- Old rows have no classification yet. A metadata UPDATE on a save would
-- change its revision. Cache a first read separately until the next write.
create table if not exists ro_guard.legacy_gear_hints (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null,
  pending boolean not null
);
-- Ignore pre-upgrade hints without touching existing saves or their revisions.
alter table ro_guard.legacy_gear_hints add column if not exists excludes_starters boolean;
revoke all on ro_guard.legacy_gear_hints from public,anon,authenticated;

-- The compact account can contain a slot placeholder just like an inline one.
alter table ro_guard.cloud_save_heads drop constraint if exists ro_bag_metadata;
alter table ro_guard.cloud_save_heads add constraint ro_bag_metadata check ((
  (bag_slots is null and bag_bytes is null) or
  (cardinality(bag_slots) between 1 and 512 and array_position(bag_slots,null) is null
   and bag_bytes>0 and coalesce(run_account,save#>'{data,ro-survivors.account.v1}')->'inventory'='[]'::jsonb)
) is true) not valid;

-- Respect an existing emergency switch. Fresh installs can negotiate the
-- compact protocol immediately, including on saves not yet migrated.
create table if not exists ro_guard.run_sync (
  singleton boolean primary key default true check (singleton), enabled boolean not null default true
);
-- Switching this off only affects the next separation of account data.
-- Existing checkpoints remain readable without rewriting every player.
alter table ro_guard.run_sync add column if not exists bundle_full_bag boolean not null default true;
insert into ro_guard.run_sync(enabled) values(true) on conflict do nothing;
revoke all on ro_guard.run_sync from public,anon,authenticated;

-- Independent global gates for cloud clients and the physical row conversion.
-- No accumulated credit after idle time, and no waiting on another player.
create table if not exists ro_guard.gear_rollout (
  stage text primary key check (stage in ('admit','pack')),
  interval_ms integer not null default 1000 check(interval_ms between 1 and 86400000),
  enabled boolean not null default true,
  next_at timestamptz not null default '-infinity'
);
-- Keep legacy admission pacing independent of physical storage. Reapplying
-- this release also pauses sites where the earlier rollout enabled packing.
alter table ro_guard.gear_rollout add column if not exists active_owner uuid;
alter table ro_guard.gear_rollout add column if not exists active_until timestamptz;
insert into ro_guard.gear_rollout(stage,enabled,interval_ms) values('admit',true,5000)
  on conflict(stage) do update set interval_ms=5000 where gear_rollout.interval_ms<5000;
insert into ro_guard.gear_rollout(stage,enabled) values('pack',false)
  on conflict(stage) do update set enabled=false where gear_rollout.enabled;
revoke all on ro_guard.gear_rollout from public,anon,authenticated;

create or replace function ro_guard.take_gear_slot(kind text) returns boolean
language plpgsql set search_path='' as $$
begin
  perform 1 from ro_guard.gear_rollout where stage=kind and enabled and next_at<=clock_timestamp()
    for update skip locked;
  if not found then return false; end if;
  update ro_guard.gear_rollout set next_at=clock_timestamp()+interval_ms*interval '1 millisecond'
    where stage=kind;
  return true;
end;
$$;

create or replace function ro_guard.starter_item_ids()
returns jsonb[] language sql immutable set search_path='' as $$
  select '{1101,1201,1301,1501,1601,1701,1801,2101,2301,13101}'::jsonb[]
$$;
revoke all on function ro_guard.starter_item_ids() from public,anon,authenticated;

-- Match bagCount() even for older saves without an owner on starter gear.
create or replace function ro_guard.unequipped_count(inventory jsonb, heroes jsonb)
returns integer language plpgsql immutable set search_path='' as $$
declare
  starter_ids constant jsonb[] := ro_guard.starter_item_ids();
begin
  -- Stream one item at a time. A worn starter is exempt only once.
  return (select count(*) from (
      select inventory->generate_series(0,jsonb_array_length(inventory)-1) as item
    ) entries where coalesce(item->'itemId','null'::jsonb) <> all(starter_ids)
    and item->'uid' not in (
      select slot.value from jsonb_array_elements(heroes) hero
      cross join lateral jsonb_each(case when jsonb_typeof(hero->'equipped')='object'
        then hero->'equipped' else '{}'::jsonb end) slot where jsonb_typeof(slot.value)='string'
    ));
end;
$$;
revoke all on function ro_guard.unequipped_count(jsonb,jsonb) from public,anon,authenticated;

-- Official login checks only this player's bag, without taking a play
-- lease, consuming a migration slot, or transmitting any inventory data.
create or replace function public.ro_cloud_bag_over_limit() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((
    select case
      when h.bag_slots is not null then false -- legacy split bags fit in 512
      when h.bag_used is not null then h.bag_used > 1000
      -- A bundled checkpoint was created only for exactly 1,000 unworn items.
      when jsonb_typeof(h.run_account)='array' then false
      -- Unclassified legacy saves and bags with existing storage can lack
      -- the cached count. Never count warehouse, reserve or worn items.
      when jsonb_array_length(coalesce(h.run_account,h.save#>'{data,ro-survivors.account.v1}')->'inventory') <= 1000 then false
      else ro_guard.unequipped_count(
        coalesce(h.run_account,h.save#>'{data,ro-survivors.account.v1}')->'inventory',
        h.save#>'{data,ro-survivors.characters.v1}') > 1000
    end from ro_guard.cloud_save_heads h where h.owner_id=public.ro_cloud_actor()
  ),false);
$$;
revoke all on function public.ro_cloud_bag_over_limit() from public,anon,authenticated;
grant execute on function public.ro_cloud_bag_over_limit() to authenticated;

-- The normal writer classifies every size, including oversized accounts
-- and already migrated heads. A renewal can read just the flag and version.
create or replace function ro_guard.gear_claim(claim jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  actor uuid := public.ro_cloud_actor();
  rev uuid;
  pending boolean;
  gate ro_guard.gear_rollout%rowtype;
begin
  if claim ? 'run_sync' then claim := claim || '{"run_storage":1}'; end if;
  -- An old negative decision is still valid. Old positive decisions may
  -- have counted loose starters, so check them once under the new rule.
  select h.revision, case when h.bag_used is null and h.gear_pending then null else h.gear_pending end
    into rev,pending
    from ro_guard.cloud_save_heads h where h.owner_id=actor;
  if not found then return claim; end if;
  if pending is null then
    select c.pending into pending from ro_guard.legacy_gear_hints c
      where c.owner_id=actor and c.revision=rev and c.excludes_starters;
    if not found then
      select case
        when h.bag_slots is not null or h.bag_used<=1000 then false
        when jsonb_typeof(h.run_account)='array' or
          h.save->'data' ?| array['ro-survivors.warehouse.v1','ro-survivors.reserve.v1'] then false
        when h.bag_used is not null then true
        when jsonb_array_length(coalesce(h.run_account,h.save#>'{data,ro-survivors.account.v1}')->'inventory') <= 1000
          then false
        else coalesce(ro_guard.unequipped_count(
          coalesce(h.run_account,h.save#>'{data,ro-survivors.account.v1}')->'inventory',
          h.save#>'{data,ro-survivors.characters.v1}') > 1000,false)
      end into pending from ro_guard.cloud_save_heads h where h.owner_id=actor and h.revision=rev;
      if not found then return claim || '{"defer_gear":true}'; end if;
      insert into ro_guard.legacy_gear_hints(owner_id,revision,pending,excludes_starters)
        values(actor,rev,pending,true)
        on conflict (owner_id) do update set revision=excluded.revision,pending=excluded.pending,excludes_starters=true;
    end if;
  end if;
  if not pending then return claim; end if;
  -- One outstanding invitation. A tab that never commits (including a
  -- legacy client) cannot hold the queue forever by renewing its lease.
  select * into gate from ro_guard.gear_rollout where stage='admit' and enabled
    and (active_owner=actor and active_until>clock_timestamp() or
         next_at<=clock_timestamp() and (active_owner is null or active_until<=clock_timestamp()))
    for update skip locked;
  if not found then return claim || '{"defer_gear":true}'; end if;
  if gate.active_owner=actor and gate.active_until>clock_timestamp() then return claim; end if;
  update ro_guard.gear_rollout set active_owner=actor,active_until=clock_timestamp()+interval '60 seconds',
    next_at=clock_timestamp()+interval_ms*interval '1 millisecond' where stage='admit';
  return claim;
end;
$$;
revoke all on function ro_guard.take_gear_slot(text),ro_guard.gear_claim(jsonb) from public,anon,authenticated;

-- Slot IDs are local to a save. They are independent of display order and
-- player-provided UIDs (which can be duplicated in legitimate old backups).
create table if not exists ro_guard.cloud_bag_items (
  owner_id uuid not null references ro_guard.cloud_save_heads(owner_id) on delete cascade
    deferrable initially deferred,
  slot smallint not null check (slot between 1 and 512),
  item jsonb not null check (jsonb_typeof(item)='object'),
  primary key(owner_id,slot)
);
alter table ro_guard.cloud_bag_items enable row level security;
drop policy if exists ro_read_own_bag on ro_guard.cloud_bag_items;
create policy ro_read_own_bag on ro_guard.cloud_bag_items for select to authenticated
  using (owner_id=(select auth.uid()) and (select auth.jwt())->>'is_anonymous' is distinct from 'true');
revoke all on ro_guard.cloud_bag_items,ro_guard.cloud_save_heads from public,anon,authenticated;
grant select on ro_guard.cloud_bag_items,ro_guard.cloud_save_heads to authenticated;

-- Preserve the REST read contract, including the shape of old saves and
-- handoff snapshots. A missing row must never look like an empty bag.
create or replace view public.ro_cloud_saves with (security_invoker=true) as
  select h.owner_id,h.revision,h.updated_at,
    case when h.bag_slots is null and h.run_account is null then h.save
      when jsonb_typeof(h.run_account)='array' then
        jsonb_set(h.save,'{data}',(h.save->'data') || (h.run_account->0))
      when h.bag_slots is null then jsonb_set(h.save,'{data,ro-survivors.account.v1}',h.run_account)
      else jsonb_set(h.save,'{data,ro-survivors.account.v1}',jsonb_set(
        coalesce(h.run_account,h.save#>'{data,ro-survivors.account.v1}'),'{inventory}',(
        select to_jsonb(array_agg(i.item order by p.n))
        from unnest(h.bag_slots) with ordinality p(slot,n)
        join ro_guard.cloud_bag_items i on i.owner_id=h.owner_id and i.slot=p.slot
        having count(*)=cardinality(h.bag_slots)
      )))
    end as save
  from ro_guard.cloud_save_heads h;
revoke all on public.ro_cloud_saves from public,anon,authenticated;
grant select on public.ro_cloud_saves to authenticated;
do $$
begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on ro_guard.cloud_save_heads,ro_guard.cloud_bag_items,public.ro_cloud_saves to service_role;
  end if;
end;
$$;

-- Existing guild installations may already have a newer XP curve. Preserve
-- their rules and compare against the reconstructed save for replay checks.
do $$
declare
  expedition regprocedure := to_regprocedure('ro_guard.guild_expedition_xp()');
  body text;
  before_clause text := $old$save->'data'=new.save->'data'$old$;
  after_clause text := $new$save->'data'=(select s.save->'data' from public.ro_cloud_saves s where s.owner_id=new.owner_id)$new$;
begin
  if expedition is not null then
    body := pg_get_functiondef(expedition);
    if strpos(body,before_clause)>0 then
      execute replace(body,before_clause,after_clause);
    elsif strpos(body,'from public.ro_cloud_saves s where s.owner_id=new.owner_id')=0 then
      raise exception 'Unknown guild expedition rules. Check the history comparison before migrating.';
    end if;
  end if;
end;
$$;

-- Expand a patch against the slot numbers first. The same validator checks
-- the base, bounds and single use of every original position. An object in
-- the resulting plan is a literal item. An integer is an unchanged slot.
create or replace function ro_guard.prepare_bag() returns trigger
language plpgsql set search_path='' as $$
declare
  path constant text[] := '{data,ro-survivors.account.v1,inventory}';
  patch jsonb := new.save#>path;
  plan jsonb;
  bag jsonb;
begin
  new.bag_bytes := null;
  new.bag_slots := null;
  -- Inline predecessors are already handled by split_warehouse.
  if old.bag_slots is null or jsonb_typeof(patch) is distinct from 'object' then return new; end if;
  if current_setting('ro_guard.save_operation',true) in ('manual','restore') or old.owner_id<>new.owner_id then
    raise sqlstate 'PT422' using message='Invalid inventory';
  end if;
  plan := ro_guard.apply_bag_delta(to_jsonb(old.bag_slots),old.revision,patch);
  if not patch ? 'parts' then
    new.bag_bytes := old.bag_bytes;
    new.bag_slots := old.bag_slots;
    new.save := jsonb_set(new.save,path,'[]');
    return new;
  end if;
  select array_agg(i.slot order by p.n), to_jsonb(array_agg(coalesce(i.item,p.entry) order by p.n))
    into new.bag_slots,bag
    from jsonb_array_elements(plan) with ordinality p(entry,n)
    left join ro_guard.cloud_bag_items i on i.owner_id=old.owner_id
      and i.slot=case when jsonb_typeof(p.entry)='number' then p.entry::smallint end;
  new.save := jsonb_set(new.save,path,bag);
  return new;
end;
$$;
revoke all on function ro_guard.prepare_bag() from public,anon,authenticated;
create or replace trigger ro_000_bag before update of save on ro_guard.cloud_save_heads
  for each row when (new.run_account is null) execute function ro_guard.prepare_bag();

-- Run after ro_asset_check. At this point every incoming item has passed
-- structural validation. Reuse equal items once each, including duplicates.
create or replace function ro_guard.pack_bag() returns trigger
language plpgsql set search_path='' as $$
declare
  path constant text[] := '{data,ro-survivors.account.v1,inventory}';
  roster constant text[] := '{data,ro-survivors.characters.v1}';
  bag jsonb := new.save#>path;
  n integer := coalesce(jsonb_array_length(bag),0);
  slots smallint[];
  used boolean[] := array_fill(false,array[512]);
  available integer := 1;
  freed smallint[] := '{}';
  allocation integer := 0;
  changed integer[] := '{}';
  pos integer;
begin
  -- A verified reference to the unchanged bag keeps both metadata columns.
  if new.bag_bytes is not null then return new; end if;
  -- The validator and both delta expanders have already run. Only an
  -- ordinary save can change inventory or worn UIDs. A run-only update
  -- skips this trigger and inherits the count on the same locked row.
  new.bag_used := null;
  if n<=1000 and new.save#>'{data,ro-survivors.warehouse.v1}' is null then
    -- Avoid fetching a toasted account just to rule out a migration.
    -- A warehouse reference would require the exact count for bundling.
    new.bag_used := -1;
  elsif n>1000 then
    if tg_op='UPDATE' and old.bag_used>=0
       and jsonb_path_query_array(old.save#>roster,'$[*].equipped') =
           jsonb_path_query_array(new.save#>roster,'$[*].equipped')
       and bag = (case
         when old.run_account is null then old.save#>path
         when jsonb_typeof(old.run_account)='array' then old.run_account#>'{0,ro-survivors.account.v1,inventory}'
         else old.run_account->'inventory' end) then
      new.bag_used := old.bag_used;
    else
      new.bag_used := ro_guard.unequipped_count(bag,new.save#>roster);
    end if;
  end if;
  new.gear_pending := coalesce(new.bag_used>1000,false)
    and not (new.save->'data' ?| array['ro-survivors.warehouse.v1','ro-survivors.reserve.v1']);
  if tg_op='UPDATE' and (old.gear_pending is null or (old.gear_pending and old.bag_used is null)) then
    delete from ro_guard.legacy_gear_hints where owner_id=new.owner_id;
  end if;
  if not new.gear_pending and tg_op='UPDATE' and old.gear_pending is distinct from false then
    update ro_guard.gear_rollout set active_owner=null,active_until=null,
      next_at=clock_timestamp()+interval_ms*interval '1 millisecond'
      where stage='admit' and active_owner=new.owner_id;
  end if;
  -- The old 512-slot table remains readable. Never expand it just because
  -- the wire format can carry 1,200 items. Rejoin an existing split bag
  -- on its next material edit, after validation and any history snapshot.
  if n not between 1 and 512 or
      (old.bag_slots is not null and not exists(
        select from ro_guard.gear_rollout where stage='pack' and enabled)) then
    new.bag_slots := null;
    if old.bag_slots is not null then
      delete from ro_guard.cloud_bag_items where owner_id=new.owner_id;
    end if;
    return new;
  end if;
  -- An existing inline bag stays completely readable and patchable when
  -- another player is being converted. Retry on its next ordinary write.
  if old.bag_slots is null then
    -- Do not create hundreds of rows in the same write that first moves
    -- an oversized legacy account into the vault. Keep the small remainder
    -- inline for one revision. Its next delta still uses the same base.
    if tg_op='UPDATE' and not (old.save->'data' ?| array['ro-survivors.warehouse.v1','ro-survivors.reserve.v1'])
        and (new.save->'data' ?| array['ro-survivors.warehouse.v1','ro-survivors.reserve.v1'])
        and jsonb_array_length(coalesce(old.run_account,old.save#>'{data,ro-survivors.account.v1}')->'inventory')>1000 then
      return new;
    end if;
    if not ro_guard.take_gear_slot('pack') then return new; end if;
    -- No slot exists for this locked head. Insert the first batch without
    -- speculative upserts, and let a broken invariant abort the transaction.
    insert into ro_guard.cloud_bag_items(owner_id,slot,item)
      select new.owner_id,idx,bag->(idx-1) from generate_series(1,n) idx;
    new.bag_slots := array(select idx::smallint from generate_series(1,n) idx);
    new.bag_bytes := octet_length(bag::text)-2;
    new.save := jsonb_set(new.save,path,'[]');
    return new;
  end if;
  if new.bag_slots is not null then
    slots := new.bag_slots;
  else
    select array_agg(b.slot order by a.n) into slots
      from (select g.n,g.item,row_number() over(partition by g.item order by g.n) as occurrence
            from jsonb_array_elements(bag) with ordinality g(item,n)) a
      left join (select i.slot,i.item,row_number() over(partition by i.item order by i.slot) as occurrence
                 from ro_guard.cloud_bag_items i where i.owner_id=new.owner_id) b using(item,occurrence);
  end if;
  for pos in 1..n loop
    if slots[pos] is null then changed := array_append(changed,pos);
    else used[slots[pos]] := true;
    end if;
  end loop;
  -- Reuse vacated rows before allocating new ones. Even in a sparse bag,
  -- a single refinement then needs one UPDATE and no INSERT or DELETE.
  if old.bag_slots is not null and (cardinality(old.bag_slots)>n or cardinality(changed)>0) then
    foreach pos in array old.bag_slots loop
      if not used[pos] then freed := array_append(freed,pos); end if;
      used[pos] := true;
    end loop;
  end if;
  if cardinality(changed)>0 then
    foreach pos in array changed loop
      allocation := allocation+1;
      if allocation<=cardinality(freed) then
        slots[pos] := freed[allocation];
      else
        while used[available] loop available:=available+1; end loop;
        slots[pos] := available;
        available := available+1;
      end if;
    end loop;
    insert into ro_guard.cloud_bag_items(owner_id,slot,item)
      select new.owner_id,slots[idx],bag->(idx-1) from unnest(changed) idx
      on conflict(owner_id,slot) do update set item=excluded.item
      where cloud_bag_items.item is distinct from excluded.item;
  end if;
  if cardinality(freed)>allocation then
    delete from ro_guard.cloud_bag_items where owner_id=new.owner_id
      and slot=any(freed[allocation+1:cardinality(freed)]);
  end if;
  new.bag_slots := slots;
  new.bag_bytes := octet_length(bag::text)-2;
  new.save := jsonb_set(new.save,path,'[]');
  return new;
end;
$$;
revoke all on function ro_guard.pack_bag() from public,anon,authenticated;
create or replace trigger ro_bag_pack before insert or update of save on ro_guard.cloud_save_heads
  for each row when (new.run_account is null) execute function ro_guard.pack_bag();

-- Run updates are validated by commit_progress under the same lease lock.
create or replace trigger ro_00_warehouse before insert or update of save on ro_guard.cloud_save_heads
  for each row when (new.run_account is null) execute function ro_guard.split_warehouse();
create or replace trigger ro_asset_check before insert or update of save on ro_guard.cloud_save_heads
  for each row when (new.run_account is null) execute function ro_guard.validate_save();

-- Keep privileged SQL maintenance and fixture imports working. No player
-- role can write through this view or access the private schema.
create or replace function ro_guard.write_cloud_save() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into ro_guard.cloud_save_heads(owner_id,revision,updated_at,save)
      values(new.owner_id,coalesce(new.revision,gen_random_uuid()),coalesce(new.updated_at,statement_timestamp()),new.save)
      returning revision,updated_at into new.revision,new.updated_at;
  elsif tg_op='DELETE' then
    delete from ro_guard.cloud_save_heads where owner_id=old.owner_id and revision=old.revision;
    if not found then raise serialization_failure; end if;
    return old;
  else
    update ro_guard.cloud_save_heads set save=new.save,run_account=null,run_account_bytes=null
      where owner_id=old.owner_id and revision=old.revision and owner_id=new.owner_id
      returning revision,updated_at into new.revision,new.updated_at;
    if not found then raise serialization_failure; end if;
  end if;
  return new;
end;
$$;
revoke all on function ro_guard.write_cloud_save() from public,anon,authenticated;
create or replace trigger ro_write_cloud_save instead of insert or update or delete on public.ro_cloud_saves
  for each row execute function ro_guard.write_cloud_save();

-- Only automatic, flat v1 updates visit this gate. Same account
-- across tabs, fresh leases and revisions. One timestamp per owner, no queue.
create table if not exists ro_guard.legacy_save_pacing (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  next_at timestamptz not null
);
alter table ro_guard.legacy_save_pacing enable row level security;
revoke all on ro_guard.legacy_save_pacing from public,anon,authenticated;

-- Estimate work without serializing a potentially 16 MiB document as text.
-- Compact objects can still carry thousands of UIDs. The stricter tier wins.
create or replace function ro_guard.legacy_delay(bytes integer, pieces integer)
returns integer language sql immutable strict set search_path='' as $$
  select case when bytes>=8388608 then 60
              when bytes>=4194304 or pieces>=10000 then 30
              when bytes>=1048576 or pieces>=4096 then 10
              else 0 end
$$;

-- The lease and save row are already locked for this owner. A nonblocking
-- transaction lock bounds work across owners, including history and rescue.
-- Use a different key from first-time warehouse migration (534).
create or replace function ro_guard.admit_legacy_save(actor uuid, seconds integer)
returns boolean language plpgsql set search_path='' as $$
begin
  if seconds=0 then return true; end if;
  if exists(select from ro_guard.legacy_save_pacing
      where owner_id=actor and next_at>clock_timestamp()) then return false; end if;
  if not pg_try_advisory_xact_lock(1347568467,535) then return false; end if;
  insert into ro_guard.legacy_save_pacing(owner_id,next_at)
    values(actor,clock_timestamp()+make_interval(secs=>seconds))
    on conflict(owner_id) do update set next_at=excluded.next_at;
  return true;
end;
$$;
revoke all on function ro_guard.legacy_delay(integer,integer),ro_guard.admit_legacy_save(uuid,integer)
  from public,anon,authenticated;

-- A single private recovery copy, never a playable head or history entry.
-- Only the lease/revision-locked HTTP writer below can reach this table.
create table if not exists ro_guard.legacy_save_rescue (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  base_revision uuid not null,
  captured_at timestamptz not null default clock_timestamp(),
  next_at timestamptz not null,
  candidate jsonb not null
);
alter table ro_guard.legacy_save_rescue enable row level security;
revoke all on ro_guard.legacy_save_rescue from public,anon,authenticated;

-- New warehouse versions must pass expandWarehouse() in existing browsers.
-- Match canonicalJSON for the portable gear subset, including nested affixes.
-- Refuse keys with ambiguous JS enumeration order and numbers that could
-- be rounded or written in exponent notation. Never guess a list digest.
create or replace function ro_guard.gear_json(v jsonb, depth int default 0)
returns text language plpgsql immutable strict set search_path='' as $$
declare
  result text;
  n numeric;
begin
  if depth>12 then return null; end if;
  case jsonb_typeof(v)
    when 'object' then
      select case when count(piece)=count(*) then '{'||coalesce(
        string_agg(piece,',' order by key collate "C"),'')||'}' end into result
      from (select key,case when key collate "C" ~ '^[a-zA-Z_][a-zA-Z0-9_-]*$'
        then to_jsonb(key)::text||':'||ro_guard.gear_json(value,depth+1) end piece
        from jsonb_each(v) offset 0) parts;
    when 'array' then
      select case when count(piece)=count(*) then '['||coalesce(
        string_agg(piece,',' order by i),'')||']' end into result
      from (select i,ro_guard.gear_json(value,depth+1) piece
        from jsonb_array_elements(v) with ordinality a(value,i) offset 0) parts;
    when 'number' then
      n:=trim_scale(v::numeric);
      if abs(n)>9007199254740991 or (scale(n)>0 and
         (abs(n)<0.000001 or length(replace(abs(n)::text,'.',''))>15)) then return null; end if;
      result:=n::text;
    else result:=v::text;
  end case;
  return result;
end;
$$;

-- The pre-warehouse merchant emits balances and the surviving items, no
-- separate receipt. Reconcile against the *locked previous* items. A positive
-- currency delta alone never authorizes a deletion. This is a consistency
-- check, not evidence of a player click. Keep the normal asset audit too.
create or replace function ro_guard.legacy_sale_matches(prior jsonb, proposed jsonb, sold jsonb, worn jsonb)
returns boolean language plpgsql immutable strict set search_path='' as $$
declare
  -- Each gear entry is [base price, ore refund per level above +7].
  -- Starters have no sale price. Cross-checked against the bundled catalogs.
  gear_prices constant jsonb := '{"1104":[20,175],"1105":[20,175],"1107":[20,175],"1108":[20,175],"1110":[20,175],"1117":[20,175],"1118":[20,175],"1124":[120,175],"1125":[20,175],"1126":[20,175],"1127":[20,175],"1128":[20,175],"1131":[120,175],"1133":[60,175],"1135":[20,175],"1138":[120,175],"1152":[20,175],"1158":[20,175],"1163":[20,175],"1166":[20,175],"1189":[20,175],"1202":[20,175],"1207":[20,175],"1208":[20,175],"1209":[20,175],"1210":[20,175],"1213":[20,175],"1214":[20,175],"1216":[20,175],"1217":[20,175],"1218":[20,175],"1219":[20,175],"1220":[20,175],"1221":[20,175],"1222":[120,175],"1228":[20,175],"1234":[20,175],"1250":[40,175],"1252":[40,175],"1253":[40,175],"1254":[40,175],"1256":[40,175],"1258":[20,175],"1261":[120,175],"1262":[120,175],"1265":[120,175],"1277":[20,175],"1302":[20,175],"1304":[60,175],"1309":[20,175],"1351":[20,175],"1352":[20,175],"1355":[20,175],"1370":[120,175],"1377":[20,175],"1402":[20,175],"1405":[20,175],"1407":[20,175],"1408":[20,175],"1409":[20,175],"1413":[60,175],"1416":[20,175],"1452":[20,175],"1460":[20,175],"1461":[20,175],"1466":[60,175],"1477":[20,175],"1479":[20,175],"1502":[20,175],"1504":[40,175],"1505":[20,175],"1506":[20,175],"1508":[20,175],"1511":[20,175],"1513":[20,175],"1517":[20,175],"1518":[20,175],"1519":[40,175],"1524":[20,175],"1525":[20,175],"1528":[120,175],"1530":[60,175],"1550":[40,175],"1553":[40,175],"1555":[40,175],"1557":[120,175],"1558":[120,175],"1602":[20,175],"1604":[20,175],"1607":[20,175],"1610":[20,175],"1612":[20,175],"1613":[60,175],"1648":[20,175],"1663":[20,175],"1702":[20,175],"1704":[20,175],"1707":[20,175],"1708":[20,175],"1710":[20,175],"1711":[20,175],"1718":[20,175],"1722":[120,175],"1724":[20,175],"1734":[120,175],"1803":[40,175],"1805":[40,175],"1806":[20,175],"1809":[40,175],"1812":[120,175],"1813":[120,175],"1901":[40,175],"1905":[40,175],"1909":[40,175],"1913":[120,175],"1950":[40,175],"1954":[40,175],"1958":[40,175],"1964":[120,175],"2102":[20,125],"2103":[20,125],"2104":[20,125],"2107":[60,125],"2108":[60,125],"2110":[20,125],"2114":[20,125],"2115":[60,125],"2116":[20,125],"2124":[20,125],"2201":[20,175],"2205":[20,175],"2207":[20,125],"2209":[20,125],"2211":[20,125],"2212":[20,175],"2213":[20,125],"2214":[20,125],"2220":[20,125],"2221":[20,125],"2226":[20,125],"2227":[20,125],"2234":[40,125],"2235":[20,125],"2244":[20,125],"2245":[20,125],"2246":[20,125],"2247":[20,125],"2248":[20,125],"2250":[20,125],"2251":[20,125],"2252":[20,125],"2253":[20,125],"2254":[60,125],"2255":[60,125],"2256":[60,125],"2257":[20,125],"2260":[20,175],"2262":[20,175],"2263":[20,175],"2264":[20,125],"2265":[20,175],"2268":[20,175],"2272":[20,125],"2274":[20,125],"2275":[20,125],"2276":[20,175],"2277":[20,125],"2280":[20,125],"2282":[60,125],"2285":[20,125],"2286":[20,175],"2287":[20,125],"2288":[20,175],"2289":[20,125],"2291":[20,175],"2292":[20,175],"2296":[20,175],"2297":[20,175],"2298":[20,125],"2299":[20,125],"2302":[20,125],"2303":[20,125],"2304":[20,125],"2305":[20,125],"2306":[20,125],"2307":[20,125],"2308":[20,125],"2311":[120,125],"2314":[20,125],"2316":[20,125],"2320":[20,125],"2321":[20,125],"2322":[20,125],"2323":[20,125],"2324":[20,125],"2328":[20,125],"2329":[20,125],"2330":[20,125],"2333":[20,125],"2335":[20,125],"2336":[20,125],"2337":[20,125],"2353":[150,125],"2355":[20,125],"2357":[60,125],"2359":[20,125],"2367":[120,125],"2399":[20,125],"2402":[20,125],"2403":[20,125],"2404":[20,125],"2405":[20,125],"2406":[20,125],"2410":[60,125],"2411":[20,125],"2418":[120,125],"2419":[120,125],"2420":[20,125],"2424":[20,125],"2502":[20,125],"2503":[20,125],"2504":[20,125],"2505":[20,125],"2506":[20,125],"2507":[120,125],"2509":[20,125],"2511":[20,125],"2515":[120,125],"2526":[20,125],"2527":[20,125],"2553":[20,125],"2603":[20,175],"2604":[20,175],"2605":[20,175],"2607":[20,175],"2608":[20,175],"2609":[20,175],"2610":[20,175],"2614":[60,175],"2615":[20,175],"2616":[20,175],"2617":[20,175],"2619":[20,175],"2620":[20,175],"2623":[30,175],"2625":[20,175],"2626":[20,175],"2627":[20,175],"2629":[60,175],"2630":[60,175],"2666":[20,175],"2678":[120,175],"2679":[120,175],"2700":[20,175],"2708":[20,175],"2715":[20,175],"2986":[20,175],"5008":[20,125],"5010":[20,125],"5012":[20,125],"5013":[120,125],"5017":[20,125],"5019":[20,125],"5035":[20,125],"5038":[120,125],"5046":[20,125],"5087":[20,175],"5088":[20,175],"5089":[20,175],"5090":[20,175],"5113":[20,175],"5167":[20,125],"13001":[120,175],"13006":[20,175],"13007":[20,175],"13011":[20,175],"13030":[20,175],"13046":[20,175],"13104":[20,175],"13150":[20,175],"13151":[20,175],"13152":[20,175],"13156":[120,175],"13160":[120,175],"13301":[40,175],"13303":[120,175],"13420":[20,175],"13435":[60,175],"18677":[20,175],"18713":[20,125],"18725":[20,125],"18753":[20,125],"18893":[20,125],"20813":[40,125],"22847":[60,175],"28560":[20,175]}';
  card_prices constant jsonb := '{"4001":150,"4002":150,"4003":150,"4004":150,"4006":150,"4007":150,"4008":150,"4009":150,"4010":203,"4012":150,"4014":150,"4015":150,"4016":150,"4017":150,"4019":150,"4020":150,"4021":150,"4022":203,"4023":150,"4024":150,"4025":203,"4026":150,"4027":150,"4028":150,"4029":203,"4030":150,"4033":203,"4034":203,"4035":150,"4037":203,"4038":203,"4040":150,"4041":273,"4044":203,"4047":3400,"4048":203,"4049":203,"4052":203,"4054":4590,"4055":150,"4060":273,"4061":203,"4064":369,"4066":203,"4069":150,"4073":150,"4074":203,"4075":273,"4077":203,"4079":273,"4080":273,"4084":203,"4085":273,"4086":203,"4089":150,"4090":203,"4091":273,"4093":203,"4094":203,"4095":203,"4098":203,"4099":369,"4100":203,"4102":150,"4103":203,"4104":369,"4109":8365,"4110":273,"4111":4590,"4112":369,"4113":369,"4114":273,"4115":273,"4117":273,"4118":273,"4120":273,"4121":22143,"4122":369,"4123":12150,"4125":4590,"4126":8365,"4127":369,"4128":9000,"4129":273,"4131":12150,"4133":369,"4136":273,"4137":9000,"4138":8365,"4140":6197,"4142":22143,"4143":16403,"4144":16403,"4145":22143,"4146":22143,"4147":9000,"4148":22143,"4155":6197,"4156":273,"4157":273,"4159":203,"4160":369,"4166":8365,"4168":16403,"4169":22143,"4172":203,"4174":4590,"4175":369,"4178":203,"4179":3400,"4183":4590,"4185":369,"4187":369,"4190":273,"4194":369,"4195":203,"4196":369,"4197":9000,"4199":203,"4204":8365,"4206":369,"4208":8365,"4210":4590,"4211":3400,"4212":203,"4215":369,"4216":369,"4217":4590,"4220":369,"4221":4590,"4222":369,"4224":273,"4225":203,"4227":4590,"4229":8365,"4230":8365,"4231":369,"4235":369,"4239":203,"4243":8365,"4244":369,"4246":8365,"4251":369,"4253":369,"4255":273,"4256":273,"4259":4590,"4263":22143,"4266":3400,"4268":369,"4275":369,"4277":22143,"4282":8365,"4283":203,"4286":369,"4287":203,"4290":4590,"4291":16403,"4292":273,"4293":369,"4296":150,"4297":369,"4299":369,"4301":273,"4303":8365,"4305":22143,"4306":3400,"4311":369,"4313":369,"4314":3400,"4315":369,"4318":22143,"4319":8365,"4322":6197,"4323":369,"4324":22143,"4328":4590,"4329":369,"4330":9000,"4331":369,"4372":12150,"4375":273,"4378":8365,"4379":369,"4380":369,"4381":369,"4382":369,"4383":369,"4384":8365,"4385":369,"4386":22143,"4415":8365,"4416":369,"4417":8365,"4418":8365,"4419":22143,"4431":22143,"4435":369,"4436":369,"4437":369,"4438":369,"4439":369,"4440":8365,"4441":8365,"4524":4590,"4525":12150,"4625":22143,"4626":8365,"94147":9000,"94148":9000,"95061":273,"95062":273,"95063":273,"95064":273,"95065":273,"95092":273,"95093":273,"95101":8365,"95102":8365,"95103":8365,"300297":16403}';
  factors constant integer[] := '{1,2,4,8,16,24}';
  old_cards jsonb := coalesce(prior->'cards','{}');
  new_cards jsonb := coalesce(proposed->'cards','{}');
  expected bigint := 0;
  gain bigint;
  item jsonb;
  price jsonb;
  card record;
  refine int;
  bonus double precision;
  gross double precision;
  refund int;
begin
  if jsonb_typeof(prior->'kafra') is distinct from 'number'
      or jsonb_typeof(proposed->'kafra') is distinct from 'number'
      or prior->>'kafra' !~ '^[0-9]{1,16}$' or proposed->>'kafra' !~ '^[0-9]{1,16}$'
      or (proposed->>'kafra')::bigint>9007199254740991 then return false; end if;
  gain:=(proposed->>'kafra')::bigint-(prior->>'kafra')::bigint;
  if gain<=0 then return false; end if;
  for item in select sold->generate_series(0,jsonb_array_length(sold)-1) loop
    price:=gear_prices->(item->>'itemId');
    if price is null or worn ? (item->>'uid') or coalesce(item->'safe','false')<>'false'
        or jsonb_array_length(item->'cards')>4 or jsonb_array_length(item->'affixes')>8
      then return false; end if;
    refine:=ro_guard.amount(item->'refine',10);
    -- Match the order of operations and positive Math.round in the old game.
    gross:=((price->>0)::int*factors[1+ro_guard.amount(item->'quality',5)]
      +15*coalesce(jsonb_array_length(item->'affixes'),0)+10*jsonb_array_length(item->'cards'))
      *power(1.35::double precision,greatest(0,ro_guard.amount(item->'tier',99)-1));
    bonus:=0;
    for level in 5..refine loop
      bonus:=bonus+case when level<=7 then 0.08::double precision else 0.2::double precision end;
    end loop;
    refund:=7*least(refine,4)+20*greatest(0,least(refine,7)-4)
      +(price->>1)::int*greatest(0,refine-7);
    expected:=expected+floor(gross*(1+bonus)+0.5)::bigint+refund;
    if expected>gain then return false; end if;
  end loop;
  -- The merchant returns sockets and can sell loose cards in the same
  -- operation. Reconcile every card ID separately, including duplicates.
  for card in
    select id,sum(delta) as qty from (
      select key id,ro_guard.amount(value,2147483647) delta from jsonb_each(old_cards)
      union all select key,-ro_guard.amount(value,2147483647) from jsonb_each(new_cards)
      union all select slot,1 from generate_series(0,jsonb_array_length(sold)-1)i,
        jsonb_array_elements_text(sold->i->'cards') slot where slot is not null
    ) balances group by id having sum(delta)<>0
  loop
    if card.qty<0 or not card_prices ? card.id then return false; end if;
    expected:=expected+card.qty*(card_prices->>card.id)::int;
  end loop;
  return expected=gain;
exception when sqlstate 'PT422' or data_exception then return false;
end;
$$;
revoke all on function ro_guard.legacy_sale_matches(jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;

-- Only complete flat v1 updates to an already split account get here.
-- Match by UID and exact JSON, never by item type or by array position alone.
-- NULL means ambiguous. No writes, history rotation or quota charges here.
create or replace function ro_guard.legacy_split(actor uuid, previous jsonb, candidate jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  bag_path constant text[]:='{data,ro-survivors.account.v1,inventory}';
  vault constant text:='ro-survivors.warehouse.v1';
  reserve constant text:='ro-survivors.reserve.v1';
  incoming jsonb:=candidate#>bag_path;
  prior_bag jsonb:=previous#>bag_path;
  heroes jsonb:=candidate#>'{data,ro-survivors.characters.v1}';
  refs jsonb:='{}';
  stored jsonb:='[]';
  warehouse jsonb:='[]';
  k text;
  ref jsonb;
  items jsonb;
  n integer:=jsonb_array_length(incoming);
  starter_ids constant jsonb[]:=ro_guard.starter_item_ids();
  pending_count integer:=coalesce((previous->'data'->reserve->>'count')::int,0);
  positions jsonb;
  protected_ids jsonb;
  cuts integer[]:='{}';
  sold jsonb;
  old_worn jsonb;
  worn jsonb;
  bag jsonb;
  overflow jsonb;
  encoded text;
  token text;
  amount integer;
begin
  if jsonb_typeof(prior_bag) is distinct from 'array' or
      exists(select from jsonb_array_elements(heroes) c where c ? 'inventory') then return null; end if;
  -- Reject impossible sizes before reading a large reserve. Count only
  -- actually equipped pieces again when splitting the remaining bag.
  select coalesce(jsonb_object_agg(slot.value#>>'{}',true),'{}') into worn
    from jsonb_array_elements(heroes) c cross join lateral jsonb_each(c->'equipped') slot
    where jsonb_typeof(slot.value)='string';
  if n<pending_count or
     (n>6000+pending_count and ro_guard.unequipped_count(incoming,heroes)>6000+pending_count)
    then return null; end if;
  foreach k in array array[vault,reserve] loop
    ref:=previous->'data'->k;
    if ref is null then continue; end if;
    if jsonb_typeof(ref)<>'object' then return null; end if;
    select w.items into items from public.ro_cloud_warehouses w
      where w.owner_id=actor and w.digest=ref->>'digest' and w.item_count=(ref->>'count')::int;
    if items is null or jsonb_array_length(items)<>(ref->>'count')::int then return null; end if;
    if k=vault then warehouse:=items; end if;
    stored:=stored||items;
    refs:=refs||jsonb_build_object(k,ref);
  end loop;

  select coalesce(jsonb_object_agg(incoming->i->>'uid',i),'{}') into positions
    from generate_series(0,n-1) i;
  select coalesce(jsonb_object_agg(stored->i->>'uid',true),'{}') into protected_ids
    from generate_series(0,jsonb_array_length(stored)-1) i;
  if (select count(*) from jsonb_object_keys(positions))<>n
     or (select count(distinct prior_bag->i->>'uid') from generate_series(0,jsonb_array_length(prior_bag)-1) i)
          <>jsonb_array_length(prior_bag)
     or (select count(*) from jsonb_object_keys(protected_ids))<>jsonb_array_length(stored)
     or exists(select from generate_series(0,jsonb_array_length(stored)-1) i
       where worn ? (stored->i->>'uid') or
         case when positions ? (stored->i->>'uid') then
           incoming->((positions->>(stored->i->>'uid'))::int) is distinct from stored->i
         else i>=jsonb_array_length(warehouse) end)
     or exists(select from generate_series(0,jsonb_array_length(prior_bag)-1) i
       where protected_ids ? (prior_bag->i->>'uid') or
        incoming->((positions->>(prior_bag->i->>'uid'))::int)->'itemId' <> prior_bag->i->'itemId')
    then return null; end if;

  -- Only warehouse positions may be sold. Reserve items are still required
  -- exactly once. Use the same original indices for pricing and the delta.
  select coalesce(array_agg(i order by i),'{}') into cuts
    from generate_series(0,jsonb_array_length(warehouse)-1) i
    where not positions ? (warehouse->i->>'uid');
  if cardinality(cuts)>0 then
    select coalesce(jsonb_object_agg(slot.value#>>'{}',true),'{}') into old_worn
      from jsonb_array_elements(previous#>'{data,ro-survivors.characters.v1}') c
      cross join lateral jsonb_each(c->'equipped') slot where jsonb_typeof(slot.value)='string';
    select jsonb_agg(piece) into sold from (
      select warehouse->idx piece from unnest(cuts) idx
      union all select prior_bag->i from generate_series(0,jsonb_array_length(prior_bag)-1) i
        where not positions ? (prior_bag->i->>'uid')
    ) removed;
    if ro_guard.legacy_sale_matches(previous#>'{data,ro-survivors.account.v1}',
        candidate#>'{data,ro-survivors.account.v1}',sold,old_worn||worn) is not true
      then return null; end if;
    warehouse:=ro_guard.warehouse_without(warehouse,cuts);
  end if;

  -- Keep starters, worn gear and the first 1,000 other items (protected first).
  -- Store newly overflowing pieces in order. Never sell or grow the reserve.
  with active as (
    select i, (worn ? (incoming->i->>'uid') or incoming->i->'itemId'=any(starter_ids)) exempt,
      coalesce(incoming->i->'safe'='true'::jsonb,false) safe
    from generate_series(0,n-1) i where not protected_ids ? (incoming->i->>'uid')
  ), ranked as (
    select i, exempt or row_number() over(partition by exempt order by safe desc,i)<=1000 keep
      from active
  )
  select coalesce(jsonb_agg(incoming->i order by i) filter(where keep),'[]'),
         coalesce(jsonb_agg(incoming->i order by i) filter(where not keep),'[]')
    into bag,overflow from ranked;
  if overflow<>'[]'::jsonb or cardinality(cuts)>0 then
    amount:=jsonb_array_length(warehouse)+jsonb_array_length(overflow);
    if amount>5000 or not refs ? vault then return null; end if;
    -- The ordinary audit sees the active bag. Validate gear moved straight
    -- into storage as well, including its card, jewel and equipment registry.
    begin
      perform ro_guard.inventory(jsonb_build_object('ro-survivors.account.v1',jsonb_build_object('inventory',overflow)));
    exception when sqlstate 'PT422' or data_exception then return null;
    end;
    encoded:=ro_guard.gear_json(warehouse||overflow);
    if encoded is null then return null; end if;
    token:=encode(sha256(convert_to(encoded,'UTF8')),'hex');
    ref:=jsonb_build_object('digest',token,'count',amount);
    if (refs->vault->>'count')::int=0 or cardinality(cuts)>1200 then
      ref:=ref||jsonb_build_object('items',warehouse||overflow);
    else
      ref:=ref||jsonb_build_object('base',refs->vault->>'digest');
      if cardinality(cuts)>0 then ref:=ref||jsonb_build_object('remove',cuts); end if;
      if overflow<>'[]'::jsonb then ref:=ref||jsonb_build_object('append',overflow); end if;
    end if;
    refs:=jsonb_set(refs,array[vault],ref);
  end if;
  return jsonb_set(candidate,'{data}',
    jsonb_set(candidate->'data','{ro-survivors.account.v1,inventory}',bag)||refs);
end;
$$;
revoke all on function ro_guard.gear_json(jsonb,integer),ro_guard.legacy_split(uuid,jsonb,jsonb)
  from public,anon,authenticated;

-- Preserve the lock order, ownership and retention policy of the original
-- writer. Lock only the compact row. Read a full snapshot for history or
-- for equality comparison with a complete upload, never for a patch alone.
create or replace function ro_guard.ro_cloud_commit(
  p_lease uuid, p_revision uuid, p_save jsonb default null,
  p_restore uuid default null, p_manual boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.ro_cloud_actor();
  previous ro_guard.cloud_save_heads%rowtype;
  next_save jsonb := p_save;
  head jsonb;
  snapshot jsonb;
  legacy_bytes integer;
  flat_count integer;
  delay_seconds integer;
  prior_count integer;
begin
  perform 1 from public.ro_cloud_leases where owner_id = actor
    and session_id = (auth.jwt()->>'session_id')::uuid
    and lease_id = p_lease and expires_at > clock_timestamp() for update;
  if not found then return '{"locked":true}'::jsonb; end if;

  select * into previous from ro_guard.cloud_save_heads where owner_id = actor for update;
  if previous.revision is distinct from p_revision then return '{"conflict":true}'::jsonb; end if;
  if p_restore is not null then
    select save into next_save from public.ro_cloud_history
      where owner_id = actor and revision = p_restore;
    if not found then return '{"conflict":true}'::jsonb; end if;
  end if;
  if previous.revision is null then
    insert into ro_guard.cloud_save_heads (owner_id, save) values (actor, next_save)
      returning jsonb_build_object('revision',revision,'updated_at',updated_at) into head;
    return head;
  end if;

  -- Check an automatic flat v1 upload before reconstructing a possibly
  -- large predecessor. A pending, not-yet-split bag uses the same wire
  -- format and needs the same write limit. A patch or partial storage
  -- reference must never enter the compatibility converter.
  if p_restore is null and p_manual is false
     and next_save#>'{data,ro-survivors.warehouse.v1}' is null
     and next_save#>'{data,ro-survivors.reserve.v1}' is null
     and jsonb_typeof(next_save#>'{data,ro-survivors.account.v1,inventory}')='array' then
    flat_count:=jsonb_array_length(next_save#>'{data,ro-survivors.account.v1,inventory}');
    delay_seconds:=ro_guard.legacy_delay(pg_column_size(next_save),flat_count);
    -- A bulk sale can shrink a 6,000-item projection to a tiny payload.
    -- Count the locked source too, without expanding either storage list.
    if delay_seconds<30 then
      if jsonb_typeof(previous.run_account)='array' then
        snapshot:=previous.run_account->0;
      else
        snapshot:=previous.save->'data';
      end if;
      if snapshot ? 'ro-survivors.warehouse.v1' then
        prior_count:=coalesce((snapshot#>>'{ro-survivors.warehouse.v1,count}')::int,0)
          +coalesce((snapshot#>>'{ro-survivors.reserve.v1,count}')::int,0)
          +coalesce(cardinality(previous.bag_slots),jsonb_array_length(coalesce(
            snapshot#>'{ro-survivors.account.v1,inventory}',previous.run_account->'inventory')),0);
        delay_seconds:=greatest(delay_seconds,ro_guard.legacy_delay(0,prior_count));
      end if;
      snapshot:=null;
    end if;
    if not ro_guard.admit_legacy_save(actor,delay_seconds) then
      raise sqlstate 'PT429' using message='Retry legacy save later';
    end if;
  end if;

  -- Ignore timestamps in an otherwise identical upload.
  if previous.bag_slots is null and previous.run_account is null then
    snapshot := previous.save;
  elsif flat_count is not null or jsonb_typeof(next_save#>'{data,ro-survivors.account.v1,inventory}')='array' then
    select save into snapshot from public.ro_cloud_saves where owner_id=actor;
  end if;
  if flat_count is not null and (snapshot#>'{data,ro-survivors.warehouse.v1}' is not null
       or snapshot#>'{data,ro-survivors.reserve.v1}' is not null) then
    legacy_bytes:=ro_guard.checked_backup_bytes(next_save);
    -- Leave room for both extra key names and empty arrays. The normal
    -- writer still checks the exact expanded size after splitting.
    if legacy_bytes>16777216-80 then next_save:=null;
    else next_save:=ro_guard.legacy_split(actor,snapshot,next_save); end if;
    if next_save is null then
      if current_setting('request.method',true) is distinct from 'POST' then
        raise sqlstate 'PT422' using message='Invalid inventory';
      end if;
      -- Returning the rejection keeps the rescue copy in this transaction.
      -- Raising here would roll back both. Compare content only after the
      -- cooldown and ignore timestamp/upload ID churn on repeated failures.
      if not exists(select from ro_guard.legacy_save_rescue where owner_id=actor
          and next_at>clock_timestamp()) then
        insert into ro_guard.legacy_save_rescue(owner_id,base_revision,candidate,next_at)
          values(actor,p_revision,p_save,clock_timestamp()+
            case when legacy_bytes>=1048576 then interval '1 hour' else interval '5 minutes' end)
          on conflict(owner_id) do update set base_revision=excluded.base_revision,
            candidate=excluded.candidate,captured_at=excluded.captured_at,next_at=excluded.next_at
          where legacy_save_rescue.base_revision<>excluded.base_revision
            or legacy_save_rescue.candidate->'data' is distinct from excluded.candidate->'data';
      end if;
      return ro_guard.reject_save(actor,'sync','Invalid inventory',p_save);
    end if;
  end if;
  if snapshot->'data' = next_save->'data' then
    return jsonb_build_object('revision',previous.revision,'updated_at',previous.updated_at);
  end if;
  if p_restore is not null or p_manual or not exists (
    select 1 from public.ro_cloud_history where owner_id = actor
      and archived_at > clock_timestamp() - interval '5 minutes'
  ) then
    if snapshot is null then
      select save into snapshot from public.ro_cloud_saves where owner_id=actor;
    end if;
    insert into public.ro_cloud_history (owner_id, revision, updated_at, save)
      values (actor, previous.revision, previous.updated_at, snapshot)
      on conflict (owner_id, revision) do nothing;
    delete from public.ro_cloud_history where owner_id = actor and revision in (
      select revision from public.ro_cloud_history where owner_id = actor
      order by archived_at desc, revision desc offset 10
    );
  end if;
  update ro_guard.cloud_save_heads set save = next_save,run_account=null,run_account_bytes=null where owner_id = actor
    returning jsonb_build_object('revision',revision,'updated_at',updated_at) into head;
  return head;
end;
$$;

revoke all on function ro_guard.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean) from public,anon,authenticated;

-- Store the complete predecessor in both storage modes, on the same
-- cadence and with the same retention as the original automatic writer.
create or replace function ro_guard.archive_progress(actor uuid) returns void
language plpgsql set search_path='' as $$
begin
  if not exists(select from public.ro_cloud_history where owner_id=actor
      and archived_at>clock_timestamp()-interval '5 minutes') then
    insert into public.ro_cloud_history(owner_id,revision,updated_at,save)
      select owner_id,revision,updated_at,save from public.ro_cloud_saves where owner_id=actor
      on conflict (owner_id,revision) do nothing;
    delete from public.ro_cloud_history where owner_id=actor and revision in (
      select revision from public.ro_cloud_history where owner_id=actor
      order by archived_at desc,revision desc offset 10);
  end if;
end;
$$;

-- A checkpoint may omit the account and unchanged storage references.
-- Only run keys may change. A settlement, legacy stash, server adjustment or
-- warning goes through the ordinary full path, never a partial acceptance.
create or replace function ro_guard.commit_progress(token uuid, base_revision uuid, payload jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  actor uuid := public.ro_cloud_actor();
  prev ro_guard.cloud_save_heads%rowtype;
  prior jsonb;
  account jsonb;
  account_bytes integer;
  bundle boolean;
  refs jsonb := '{}';
  storage_keys constant text[] := array['ro-survivors.warehouse.v1','ro-survivors.reserve.v1'];
  prior_doc jsonb;
  run_keys text[];
  storage_key text;
  storage_ref jsonb;
  storage_bytes integer;
  body jsonb;
  doc jsonb;
  head jsonb;
begin
  perform 1 from public.ro_cloud_leases where owner_id=actor
    and session_id=(auth.jwt()->>'session_id')::uuid and lease_id=token
    and expires_at>clock_timestamp() for update;
  if not found then return '{"locked":true}'; end if;
  select * into prev from ro_guard.cloud_save_heads where owner_id=actor for update;
  if not found or prev.revision is distinct from base_revision then return '{"conflict":true}'; end if;
  if payload->>'format' is distinct from 'ro-survivors-run-v1' then
    raise sqlstate 'PT422' using message='Invalid save format';
  end if;
  body := payload->'body';
  doc := body->'data';
  select bundle_full_bag into bundle from ro_guard.run_sync where enabled;
  if not found then return '{"full":true}'; end if;

  if jsonb_typeof(doc) is distinct from 'object' or doc ? 'ro-survivors.account.v1'
      or jsonb_typeof(body->'uploadId') is distinct from 'string'
      or jsonb_typeof(body->'exportedAt') is distinct from 'string' then
    return '{"full":true}';
  end if;
  run_keys := array(select k from jsonb_object_keys(doc) k where k like 'ro-survivors.run.v1.%');
  if cardinality(run_keys)=0 then return '{"full":true}'; end if;
  if prev.run_account is null then
    -- First checkpoint after a full write. Verify the original and its
    -- lossless round trip before separating anything, including unknown keys.
    account := prev.save#>'{data,ro-survivors.account.v1}';
    if jsonb_typeof(account) is distinct from 'object' then return '{"full":true}'; end if;
    begin
      account_bytes := ro_guard.checked_backup_bytes(prev.save);
    exception when sqlstate 'PT422' or data_exception then return '{"full":true}';
    end;
    prior := prev.save#-'{data,ro-survivors.account.v1}';
    if jsonb_set(prior,'{data,ro-survivors.account.v1}',account) is distinct from prev.save then
      return '{"full":true}';
    end if;
    account_bytes := account_bytes-octet_length(prior::text);
  else
    prior := prev.save;
    account_bytes := prev.run_account_bytes;
  end if;
  prior_doc := prior->'data';
  -- Most checkpoints have no inline storage keys on either side. In that
  -- case the body is already complete. Check both sides so an omitted or
  -- newly supplied reference still goes through the normal comparison.
  if prior_doc ?| storage_keys or doc ?| storage_keys then
    -- Only immutable, already-validated references may be retained here.
    -- A changed storage list goes through the ordinary writer instead.
    foreach storage_key in array storage_keys loop
      storage_ref := prior_doc->storage_key;
      if storage_ref is null then
        -- The normal request omits both keys. Only fetch a previously bundled
        -- reference if an older client explicitly supplied one.
        if doc ? storage_key then
          if doc->storage_key is distinct from prev.run_account->0->storage_key then
            return '{"full":true}';
          end if;
          doc := doc-storage_key;
        end if;
        continue;
      end if;
      if jsonb_typeof(storage_ref)<>'object' then return '{"full":true}'; end if;
      if not doc ? storage_key then
        doc := jsonb_set(doc,array[storage_key],storage_ref);
      end if;
      if prev.run_account is null then
        select encoded_size into storage_bytes from public.ro_cloud_warehouse_segments
          where owner_id=actor and digest=storage_ref->>'digest';
        if not found then return '{"full":true}'; end if;
        account_bytes := account_bytes + greatest(0,storage_bytes-octet_length(storage_ref::text));
        refs := refs || jsonb_build_object(storage_key,storage_ref);
      end if;
    end loop;
    body := jsonb_set(body,'{data}',doc);
  end if;
  if prev.run_account is null then account_bytes := account_bytes + coalesce(prev.bag_bytes,0); end if;
  if ro_guard.checked_backup_bytes(body)+account_bytes>16777216 then
    raise sqlstate 'PT422' using message='Invalid save format';
  end if;
  -- Remove just the incoming run keys from BOTH documents. Any previous
  -- run missing from the request remains on the right and forces a full
  -- save, as does any other change to the roster, stash or unknown fields.
  if (body-array['data','uploadId','exportedAt']) is distinct from
       (prior-array['data','uploadId','exportedAt'])
      or (doc-run_keys) is distinct from (prior_doc-run_keys)
      or exists(select from jsonb_array_elements(doc->'ro-survivors.characters.v1') c
          where c ?| array['inventory','kafra','dust','cards','materials','jewels','unlocks']
            or (c->>'level')::numeric>99) then
    return '{"full":true}';
  end if;
  if doc=prior_doc then
    return jsonb_build_object('revision',prev.revision,'updated_at',prev.updated_at);
  end if;
  begin
    perform ro_guard.audit_assets(actor,doc,prior_doc,false);
  exception when sqlstate 'PT422' or data_exception then
    return '{"full":true}';
  end;
  perform ro_guard.archive_progress(actor);
  -- Only the first checkpoint after an ordinary write needs a capacity
  -- check. A subsequent checkpoint cannot change equipment or storage.
  -- A one-element array distinguishes the retained data fields from every
  -- legacy account object, including ones with unknown properties.
  if bundle and prev.run_account is null and prev.bag_slots is null
      and refs ? 'ro-survivors.warehouse.v1'
      and coalesce(refs#>>'{ro-survivors.reserve.v1,count}','0')='0'
      and jsonb_array_length(account->'inventory') between 1000 and 1200
      and coalesce(nullif(prev.bag_used,-1),ro_guard.unequipped_count(
        account->'inventory',doc->'ro-survivors.characters.v1'))=1000 then
    account := jsonb_build_array(jsonb_build_object('ro-survivors.account.v1',account) || refs);
    -- Two nonempty JSONB objects join with ", " replacing the braces of
    -- the second one. Count the omitted fields in the portable 16 MiB limit.
    account_bytes := account_bytes + octet_length(refs::text);
    body := body#-'{data,ro-survivors.warehouse.v1}'#-'{data,ro-survivors.reserve.v1}';
  end if;
  if prev.gear_pending is null then
    delete from ro_guard.legacy_gear_hints where owner_id=actor and revision=prev.revision
      returning pending into prev.gear_pending;
  end if;
  -- The original revision trigger advances the one authoritative version.
  -- Leave the large toasted account column untouched on subsequent saves.
  if prev.run_account is null then
    update ro_guard.cloud_save_heads set save=body,gear_pending=prev.gear_pending,run_account=account,run_account_bytes=account_bytes
      where owner_id=actor returning jsonb_build_object('revision',revision,'updated_at',updated_at) into head;
  else
    update ro_guard.cloud_save_heads set save=body,gear_pending=prev.gear_pending where owner_id=actor
      returning jsonb_build_object('revision',revision,'updated_at',updated_at) into head;
  end if;
  return head;
end;
$$;
revoke all on function ro_guard.archive_progress(uuid),
  ro_guard.commit_progress(uuid,uuid,jsonb)
  from public, anon, authenticated;
-- After changing this file, run: node scripts/database-schema.mjs update
insert into ro_guard.schema_versions(file,version)
  values ('cloud-bag.sql',6) -- fingerprint 522e0397168d
  on conflict (file) do update set version=excluded.version;

notify pgrst, 'reload schema';
commit;
