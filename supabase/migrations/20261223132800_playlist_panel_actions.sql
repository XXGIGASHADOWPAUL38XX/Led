grant delete on public.playlists to authenticated;

create function public.insert_led_playlist_items(
    p_playlist uuid, p_revision integer, p_items jsonb, p_before text
) returns void language plpgsql security invoker set search_path = '' as $$
declare
    insertion_position integer;
    ordered_items text[];
begin
    perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
    select position into insertion_position from public.playlist_items
    where playlist_id = p_playlist and id = p_before;
    if not found then
        raise exception 'The reference track is no longer in this playlist';
    end if;

    perform public.edit_led_playlist(p_playlist, 'add', p_revision, null, p_items, '{}');
    select array_agg(entry.id order by
        case when incoming.sequence is null then entry.position else insertion_position end,
        incoming.sequence nulls last)
    into ordered_items
    from public.playlist_items as entry
    left join jsonb_array_elements(p_items) with ordinality as incoming(item, sequence)
        on entry.id = incoming.item->>'item_id'
    where entry.playlist_id = p_playlist;
    perform public.edit_led_playlist(p_playlist, 'order', p_revision + 1, null, '[]', ordered_items);
end;
$$;

revoke all on function public.insert_led_playlist_items(uuid, integer, jsonb, text) from public, anon, authenticated;
grant execute on function public.insert_led_playlist_items(uuid, integer, jsonb, text) to authenticated;
