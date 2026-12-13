-- Refuse markup and absurd values in rows other users see. Run once in the
-- Supabase SQL editor (re-runnable). NOT VALID: new and updated rows are checked, old ones aren't.
--
-- movie_id formats the app writes, all inside [a-z0-9:_-]:
--   tt0068646            IMDb, via Cinemeta
--   al:21                AniList
--   wall-e, 2001space    built-in library
--   c_1765400000000      "add it yourself"
--   c_lb_the_thing_1982  Letterboxd import, no catalog match (title cap 500 + 12)
-- Postgres caps regex {m,n} at 255, so the length is a separate char_length check.
-- likes, dislikes, rewatches and hot_take_replies inherit this via their FK to rankings.

alter table public.rankings
  drop constraint if exists rankings_movie_id_format,
  drop constraint if exists rankings_score_range,
  drop constraint if exists rankings_position_range,
  drop constraint if exists rankings_text_lengths,
  add constraint rankings_movie_id_format check (movie_id ~ '^[a-z0-9:_-]+$' and char_length(movie_id) <= 512) not valid,
  add constraint rankings_score_range check (score between 0 and 10) not valid,
  add constraint rankings_position_range check (position between 0 and 100000) not valid,
  add constraint rankings_text_lengths check (
    char_length(title) <= 500 and char_length(genre) <= 100
    and char_length(director) <= 200 and char_length(poster) <= 2048) not valid;

alter table public.watchlist
  drop constraint if exists watchlist_movie_id_format,
  drop constraint if exists watchlist_text_lengths,
  add constraint watchlist_movie_id_format check (movie_id ~ '^[a-z0-9:_-]+$' and char_length(movie_id) <= 512) not valid,
  add constraint watchlist_text_lengths check (
    char_length(title) <= 500 and char_length(genre) <= 100
    and char_length(director) <= 200 and char_length(poster) <= 2048) not valid;

alter table public.watch_party_items
  drop constraint if exists watch_party_items_movie_id_format,
  drop constraint if exists watch_party_items_text_lengths,
  add constraint watch_party_items_movie_id_format check (movie_id ~ '^[a-z0-9:_-]+$' and char_length(movie_id) <= 512) not valid,
  add constraint watch_party_items_text_lengths check (
    char_length(title) <= 500 and char_length(genre) <= 100
    and char_length(director) <= 200 and char_length(poster) <= 2048) not valid;

-- Avatars: the app uploads one resized JPEG per user; 2 MB and four image
-- types leave room for that and refuse anything else.
update storage.buckets
   set file_size_limit = 2097152,
       allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
 where id = 'avatars';

-- Checks (SQL editor). Run the first before applying: a row it lists would make
-- that user's next sync batch fail once the constraint is on, so delete it first.
--   select user_id, movie_id from public.rankings where movie_id !~ '^[a-z0-9:_-]+$' or char_length(movie_id) > 512;
--   select conname, convalidated from pg_constraint where conname like '%movie_id_format' or conname like '%_range' or conname like '%text_lengths';
--   select id, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars';
