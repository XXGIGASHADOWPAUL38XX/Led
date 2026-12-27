create table public.playlists (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null,
    name text not null check (char_length(btrim(name)) between 1 and 120),
    revision integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index playlists_owner on public.playlists (owner_id, name, id);

create table public.tracks (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null,
    soundcloud_id text,
    url text not null,
    title text not null,
    artist text not null default '',
    duration_ms integer not null check (duration_ms > 0),
    genres text[] not null default '{}',
    audio_object_key text,
    unique (owner_id, soundcloud_id),
    unique (owner_id, url)
);

create table public.playlist_items (
    playlist_id uuid not null references public.playlists on delete cascade,
    id text not null,
    track_id uuid not null references public.tracks,
    position integer not null check (position >= 0),
    primary key (playlist_id, id),
    unique (playlist_id, position) deferrable initially deferred
);
create index playlist_items_track on public.playlist_items (track_id);

alter table public.playlists enable row level security;
alter table public.tracks enable row level security;
alter table public.playlist_items enable row level security;
revoke all on public.playlists, public.tracks, public.playlist_items from anon, authenticated;
grant select, insert, update on public.playlists, public.tracks to authenticated;
grant select, insert, update, delete on public.playlist_items to authenticated;

create policy "Own playlists" on public.playlists for all to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy "Own tracks" on public.tracks for all to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()) and
    (audio_object_key is null or split_part(audio_object_key, '/', 1) = (select auth.uid())::text));

create policy "Own playlist items" on public.playlist_items for all to authenticated
using (exists (select 1 from public.playlists where id = playlist_id and owner_id = (select auth.uid())))
with check (
    exists (select 1 from public.playlists where id = playlist_id and owner_id = (select auth.uid()))
    and exists (select 1 from public.tracks where id = track_id and owner_id = (select auth.uid()))
);

create function public.edit_led_playlist(
    p_playlist uuid, p_action text, p_revision integer,
    p_name text, p_items jsonb, p_order text[]
) returns void language plpgsql security invoker set search_path = '' as $$
declare
    p_owner uuid := auth.uid();
    current_revision integer;
    item jsonb;
    saved_track uuid;
    next_position integer;
begin
    -- Serialize track upserts and playlist changes from this installation.
    perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 0));
    if p_action = 'create' then
        insert into public.playlists (id, owner_id, name) values (p_playlist, p_owner, p_name)
        on conflict (id) do nothing;
        if not found then
            if exists (select 1 from public.playlists where id = p_playlist and owner_id = p_owner) then
                return;
            end if;
            raise exception 'Playlist unavailable';
        end if;
    else
        select revision into current_revision from public.playlists
        where id = p_playlist and owner_id = p_owner for update;
        if not found then
            raise exception 'Playlist unavailable';
        end if;
        if current_revision is distinct from p_revision then
            raise exception 'Playlist changed. Reload it and retry.';
        end if;
    end if;

    if p_action = 'add' then
        select coalesce(max(position) + 1, 0) into next_position from public.playlist_items where playlist_id = p_playlist;
        for item in select value from jsonb_array_elements(p_items) loop
            select id into saved_track from public.tracks
            where owner_id = p_owner and (soundcloud_id = item->>'soundcloud_id' or url = item->>'url')
            order by (url = item->>'url') desc limit 1;
            if saved_track is null then
                insert into public.tracks (owner_id, soundcloud_id, url, title, artist, duration_ms, genres, audio_object_key)
                values (p_owner, item->>'soundcloud_id', item->>'url', item->>'title', item->>'artist',
                    (item->>'duration_ms')::integer, array(select jsonb_array_elements_text(item->'genres')),
                    item->>'audio_object_key') returning id into saved_track;
            else
                update public.tracks
                set soundcloud_id = coalesce(soundcloud_id, item->>'soundcloud_id'),
                    genres = array(select jsonb_array_elements_text(item->'genres')),
                    duration_ms = case when item->>'audio_object_key' is not null then (item->>'duration_ms')::integer else duration_ms end,
                    audio_object_key = coalesce(item->>'audio_object_key', audio_object_key)
                where id = saved_track;
            end if;
            insert into public.playlist_items (playlist_id, id, track_id, position)
            values (p_playlist, item->>'item_id', saved_track, next_position)
            on conflict (playlist_id, id) do nothing;
            if found then
                next_position := next_position + 1;
            end if;
        end loop;
    elsif p_action = 'attach' then
        item := p_items->0;
        update public.tracks as track
        set audio_object_key = item->>'audio_object_key', duration_ms = (item->>'duration_ms')::integer
        from public.playlist_items as entry
        where entry.playlist_id = p_playlist and entry.id = item->>'item_id'
            and track.id = entry.track_id and track.owner_id = p_owner and track.audio_object_key is null;
        if not found then
            raise exception 'Choose a playlist track without audio';
        end if;
    elsif p_action = 'order' then
        if cardinality(p_order) <> (select count(distinct value) from unnest(p_order) as ids(value))
            or exists (
                select 1 from unnest(p_order) as ids(value) where not exists (
                    select 1 from public.playlist_items where playlist_id = p_playlist and id = ids.value
                )
            ) then
            raise exception 'Invalid playlist entries';
        end if;
        delete from public.playlist_items where playlist_id = p_playlist and not (id = any(p_order));
        update public.playlist_items set position = ranked.position - 1
        from unnest(p_order) with ordinality as ranked(item_id, position)
        where playlist_id = p_playlist and id = ranked.item_id;
    elsif p_action not in ('create', 'rename') then
        raise exception 'Unknown playlist operation';
    end if;

    update public.playlists set name = coalesce(p_name, name), revision = revision + 1, updated_at = now()
    where id = p_playlist and owner_id = p_owner;
end;
$$;
revoke all on function public.edit_led_playlist(uuid, text, integer, text, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.edit_led_playlist(uuid, text, integer, text, jsonb, text[]) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('playlist-audio', 'playlist-audio', false, 50000000, array['audio/flac'])
on conflict (id) do nothing;

create policy "Read own Led audio" on storage.objects for select to authenticated
using (bucket_id = 'playlist-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Upload own Led audio" on storage.objects for insert to authenticated
with check (bucket_id = 'playlist-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Remove own Led audio" on storage.objects for delete to authenticated
using (bucket_id = 'playlist-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
