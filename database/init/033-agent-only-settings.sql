CREATE TABLE public.config_setting (
    key TEXT PRIMARY KEY CHECK (key ~ '^[A-Z][A-Z0-9_]{0,127}$'),
    description TEXT NOT NULL DEFAULT '',
    group_key TEXT REFERENCES public.config_group(key) ON DELETE SET NULL,
    sort_order INTEGER
);

INSERT INTO public.config_setting (key, description, group_key, sort_order)
SELECT key, description, group_key, sort_order FROM public.global_config;

ALTER TABLE public.agent_config
    DROP CONSTRAINT agent_config_key_fkey,
    ADD CONSTRAINT agent_config_key_fkey FOREIGN KEY (key) REFERENCES public.config_setting(key);

ALTER TABLE public.global_config
    ADD CONSTRAINT global_config_key_fkey FOREIGN KEY (key) REFERENCES public.config_setting(key),
    DROP COLUMN description,
    DROP COLUMN group_key,
    DROP COLUMN sort_order;
