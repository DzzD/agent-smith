CREATE TABLE public.admin_user (
    uuid UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    login TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    inserted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.admin_session (
    token_hash TEXT PRIMARY KEY,
    user_uuid UUID NOT NULL REFERENCES public.admin_user(uuid) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    inserted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX admin_session_user_uuid_idx ON public.admin_session (user_uuid);
CREATE INDEX admin_session_expires_at_idx ON public.admin_session (expires_at);
