-- Public bucket for customer applications explicitly published by their owners.
insert into storage.buckets (id, name, public, file_size_limit)
values ('buildora-published-apps', 'buildora-published-apps', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;
