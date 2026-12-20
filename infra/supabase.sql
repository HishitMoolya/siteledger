-- Private server-only capability checked by row policies. Provision the hashed
-- capability separately. Never put the plaintext key in a migration.
create schema if not exists siteledger_private;
revoke all on schema siteledger_private from public, anon, authenticated;
create table if not exists siteledger_private.credentials (
 id boolean primary key default true check(id), digest text not null
);
revoke all on siteledger_private.credentials from public, anon, authenticated;
alter table siteledger_private.credentials enable row level security;
create or replace function siteledger_private.permitted() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from siteledger_private.credentials
  where digest = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.current_setting('request.headers',true)::jsonb ->> 'x-ledger-key','UTF8')), 'hex')
 )
$$;
revoke all on function siteledger_private.permitted() from public, anon, authenticated;
grant usage on schema siteledger_private to anon;
grant execute on function siteledger_private.permitted() to anon;
create table public.siteledger_demo (
 id integer primary key check(id=1),
 revision integer not null check(revision>=0),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object')
);
revoke all on public.siteledger_demo from public,anon,authenticated;
alter table public.siteledger_demo enable row level security;
grant select,update on public.siteledger_demo to anon;
create policy server_read on public.siteledger_demo for select to anon
 using ((select siteledger_private.permitted()));
create policy server_update on public.siteledger_demo for update to anon
 using ((select siteledger_private.permitted()))
 with check ((select siteledger_private.permitted()));
insert into public.siteledger_demo values(1,0,'{}');
notify pgrst, 'reload schema';
