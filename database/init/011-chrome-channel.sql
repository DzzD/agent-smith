INSERT INTO channel (uid, name)
VALUES ('chrome', 'Chrome')
ON CONFLICT (uid) DO NOTHING;
