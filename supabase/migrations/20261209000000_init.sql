-- Slipstream: Phase 1 schema. The bracket itself is DERIVED (engine replays match_results), so no matches table.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null,
  avatar_url text,
  created_at timestamptz not null default now()
);
-- Invite-only launch: only users listed here can create tournaments. Open it later by dropping the policy check.
create table public.allowed_creators (user_id uuid primary key references public.profiles on delete cascade);

create table public.games (id serial primary key, slug text unique not null, name text not null);
insert into public.games (slug, name) values ('rocket-league','Rocket League'),('ea-fc','EA FC'),('tekken','Tekken');

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles,
  game_id int references public.games,
  name text not null,
  slug text unique not null check (slug ~ '^[a-z0-9-]+$'),
  visibility text not null default 'public' check (visibility in ('public','unlisted','private')),
  status text not null default 'draft' check (status in ('draft','registration','live','complete')),
  format text not null default 'single' check (format in ('single','double')),
  best_of int not null default 3 check (best_of % 2 = 1),
  finals_best_of int not null default 5 check (finals_best_of % 2 = 1),
  third_place boolean not null default false,
  grand_final_reset boolean not null default true,
  starts_at timestamptz,
  created_at timestamptz not null default now()
);

-- "participant" is generic: a player now, a team in Phase 2. user_id is optional so organizers can add names by hand.
create table public.participants (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  user_id uuid references public.profiles,
  display_name text not null,
  seed int,
  status text not null default 'active' check (status in ('active','withdrawn')),
  unique (tournament_id, user_id),
  unique (tournament_id, seed) deferrable initially deferred
);

-- Source of truth for the bracket. Written ONLY by the report-result Edge Function (no client write policies).
create table public.match_results (
  seq bigint generated always as identity,
  tournament_id uuid not null references public.tournaments on delete cascade,
  match_id text not null,
  winner_id uuid not null references public.participants,
  score_a int, score_b int,
  reported_by uuid references public.profiles,
  created_at timestamptz not null default now(),
  primary key (tournament_id, match_id)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  tournament_id uuid not null references public.tournaments on delete cascade,
  actor_id uuid, action text not null, detail jsonb,
  created_at timestamptz not null default now()
);

-- Helpers (security definer so policies can look across tables)
create function public.is_owner(tid uuid) returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from tournaments where id = tid and owner_id = auth.uid()) $$;
create function public.can_view(tid uuid) returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from tournaments where id = tid and (visibility <> 'private' or owner_id = auth.uid())) $$;
create function public.status_is(tid uuid, s text[]) returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from tournaments where id = tid and status = any (s)) $$;

-- Create a profile automatically on first Discord login
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public
as $$ begin
  insert into public.profiles (id, display_name, avatar_url) values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1), 'Player'),
    new.raw_user_meta_data->>'avatar_url');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Row level security
alter table public.profiles enable row level security;
alter table public.allowed_creators enable row level security;
alter table public.games enable row level security;
alter table public.tournaments enable row level security;
alter table public.participants enable row level security;
alter table public.match_results enable row level security;
alter table public.audit_log enable row level security;

create policy "profiles readable" on public.profiles for select using (true);
create policy "own profile update" on public.profiles for update using (id = auth.uid());
create policy "games readable" on public.games for select using (true);
create policy "own allow-list row" on public.allowed_creators for select using (user_id = auth.uid());

create policy "view tournaments" on public.tournaments for select using (visibility <> 'private' or owner_id = auth.uid());
create policy "invited users create" on public.tournaments for insert
  with check (owner_id = auth.uid() and exists (select 1 from public.allowed_creators a where a.user_id = auth.uid()));
create policy "owner updates" on public.tournaments for update using (owner_id = auth.uid());
create policy "owner deletes" on public.tournaments for delete using (owner_id = auth.uid());

create policy "view participants" on public.participants for select using (public.can_view(tournament_id));
create policy "add participants" on public.participants for insert with check (
  (public.is_owner(tournament_id) and public.status_is(tournament_id, array['draft','registration']))
  or (user_id = auth.uid() and public.status_is(tournament_id, array['registration'])));
create policy "owner edits participants" on public.participants for update
  using (public.is_owner(tournament_id) and public.status_is(tournament_id, array['draft','registration']));
create policy "owner removes participants" on public.participants for delete
  using (public.is_owner(tournament_id) and public.status_is(tournament_id, array['draft','registration']));

create policy "view results" on public.match_results for select using (public.can_view(tournament_id));
create policy "owner reads audit" on public.audit_log for select using (public.is_owner(tournament_id));

-- Live updates for the public bracket
alter publication supabase_realtime add table public.match_results, public.participants, public.tournaments;
