INSERT INTO public.config_setting (key, description, group_key, sort_order)
VALUES ('AGENT_OPENAI_OPTIONS', 'Additional request options for the primary model (JSON object)', 'models', 56)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.global_config (key, value)
VALUES ('AGENT_OPENAI_OPTIONS', '{"tool_choice":"auto","parallel_tool_calls":true,"temperature":1,"reasoning_effort":"low"}'::jsonb)
ON CONFLICT (key) DO NOTHING;