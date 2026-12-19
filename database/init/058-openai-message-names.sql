INSERT INTO public.config_setting (key, description, group_key, sort_order)
VALUES ('AGENT_OPENAI_MESSAGE_NAMES', 'Send message names to the primary model', 'models', 55)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.global_config (key) VALUES ('AGENT_OPENAI_MESSAGE_NAMES')
ON CONFLICT (key) DO NOTHING;