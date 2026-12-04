INSERT INTO channel (uid, name) VALUES ('task', 'Task') ON CONFLICT (uid) DO NOTHING;
