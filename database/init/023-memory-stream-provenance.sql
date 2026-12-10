BEGIN;

ALTER TABLE public.memory DROP CONSTRAINT memory_stream_uuid_fkey;
ALTER TABLE public.memory ADD CONSTRAINT memory_stream_uuid_fkey
    FOREIGN KEY (stream_uuid) REFERENCES public.stream(uuid) ON DELETE SET NULL;

COMMIT;