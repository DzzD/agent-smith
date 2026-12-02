ALTER TABLE chrome_user ADD COLUMN full_name TEXT;
UPDATE chrome_user SET full_name = login;
ALTER TABLE chrome_user
    ALTER COLUMN full_name SET NOT NULL,
    ADD CONSTRAINT chrome_user_full_name_check CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120);
