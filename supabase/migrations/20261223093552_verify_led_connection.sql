create table public.todos (
    title text primary key
);

alter table public.todos enable row level security;
revoke all on public.todos from anon, authenticated;
grant select on public.todos to anon, authenticated;

create policy "Read connection test"
on public.todos for select to anon, authenticated
using (title = 'Led connection test');

insert into public.todos (title) values ('Led connection test');
