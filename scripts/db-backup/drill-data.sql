-- 復元の練習に使う作り物のデータ。本番の値は一つも入っていない
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'authenticated', 'authenticated',
  'drill-user' || i || '@example.com', '{"provider":"apple","providers":["apple"]}', jsonb_build_object('name', '練習 ' || i, 'note', E'改行\nと"引用"'), now(), now()
from generate_series(1, 40) i;
insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
select 'drill-sub-' || id, id, jsonb_build_object('sub', 'drill-sub-' || id, 'email', email), 'apple', now(), now() from auth.users;
insert into auth.sessions (id, user_id, created_at, updated_at)
select gen_random_uuid(), id, now(), now() from auth.users order by id limit 2;
-- 書き出しの形式（COPY）で壊れやすい文字を混ぜる: 改行・タブ・バックスラッシュ・行だけの \. ・絵文字・空文字・NULL
insert into public.stamps (user_id, spot_id, goshuincho_id, visited_at, image_path, memo, is_public)
select g.user_id, s.id, g.id, date '2026-01-01' + n, g.user_id || '/' || (1790000000000 + n) || '-drill.jpg',
  (array[E'一行目\n二行目\tタブ', E'\\.', E'C:\\temp\\', '⛩️ 御朱印 ''引用'' "二重"', '', null])[1 + n % 6], n % 5 = 0
from generate_series(1, 900) n
join lateral (select * from public.goshuincho order by user_id offset n % 40 limit 1) g on true
join lateral (select id from public.spots order by name, id offset n % 100 limit 1) s on true;
insert into public.wishlists (user_id, spot_id) select u.id, s.id from auth.users u cross join (select id from public.spots order by name, id limit 3) s;
select vault.create_secret('drill-secret', 'service_role_key');
