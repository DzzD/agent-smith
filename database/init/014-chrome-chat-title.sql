ALTER TABLE stream_chrome_user
    ADD COLUMN title TEXT CHECK (char_length(btrim(title)) BETWEEN 1 AND 80);
