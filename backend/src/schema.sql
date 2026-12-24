CREATE TABLE IF NOT EXISTS bible_books (
    book_id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL,
    testament VARCHAR(50) NOT NULL,
    category VARCHAR(50) NOT NULL,
    num_chapters INTEGER
);

CREATE TABLE IF NOT EXISTS users (
    user_id SERIAL PRIMARY KEY,
    google_id VARCHAR(255) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS name VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS picture_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_goal INTEGER NOT NULL DEFAULT 7;

-- A guest has no Google account yet: an empty google_id is what marks one.
ALTER TABLE users ALTER COLUMN google_id DROP NOT NULL;
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

-- Lets /auth/guest sweep guests who never logged anything. Rows that predate the column
-- get the time it was added, which only delays their sweep.
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS reading_cycles (
    cycle_id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    cycle_number INTEGER,
    UNIQUE(user_id, cycle_number)
);

CREATE INDEX IF NOT EXISTS idx_reading_cycles_user ON reading_cycles(user_id);

INSERT INTO bible_books (name, testament, category, num_chapters)
VALUES
    ('Genesis', 'Old Testament', 'Law', 50),
    ('Exodus', 'Old Testament', 'Law', 40),
    ('Leviticus', 'Old Testament', 'Law', 27),
    ('Numbers', 'Old Testament', 'Law', 36),
    ('Deuteronomy', 'Old Testament', 'Law', 34),
    ('Joshua', 'Old Testament', 'History', 24),
    ('Judges', 'Old Testament', 'History', 21),
    ('Ruth', 'Old Testament', 'History', 4),
    ('1 Samuel', 'Old Testament', 'History', 31),
    ('2 Samuel', 'Old Testament', 'History', 24),
    ('1 Kings', 'Old Testament', 'History', 22),
    ('2 Kings', 'Old Testament', 'History', 25),
    ('1 Chronicles', 'Old Testament', 'History', 29),
    ('2 Chronicles', 'Old Testament', 'History', 36),
    ('Ezra', 'Old Testament', 'History', 10),
    ('Nehemiah', 'Old Testament', 'History', 13),
    ('Esther', 'Old Testament', 'History', 10),
    ('Job', 'Old Testament', 'Poetry', 42),
    ('Psalms', 'Old Testament', 'Poetry', 150),
    ('Proverbs', 'Old Testament', 'Poetry', 31),
    ('Ecclesiastes', 'Old Testament', 'Poetry', 12),
    ('Song of Solomon', 'Old Testament', 'Poetry', 8),
    ('Isaiah', 'Old Testament', 'Major Prophets', 66),
    ('Jeremiah', 'Old Testament', 'Major Prophets', 52),
    ('Lamentations', 'Old Testament', 'Major Prophets', 5),
    ('Ezekiel', 'Old Testament', 'Major Prophets', 48),
    ('Daniel', 'Old Testament', 'Major Prophets', 12),
    ('Hosea', 'Old Testament', 'Minor Prophets', 14),
    ('Joel', 'Old Testament', 'Minor Prophets', 3),
    ('Amos', 'Old Testament', 'Minor Prophets', 9),
    ('Obadiah', 'Old Testament', 'Minor Prophets', 1),
    ('Jonah', 'Old Testament', 'Minor Prophets', 4),
    ('Micah', 'Old Testament', 'Minor Prophets', 7),
    ('Nahum', 'Old Testament', 'Minor Prophets', 3),
    ('Habakkuk', 'Old Testament', 'Minor Prophets', 3),
    ('Zephaniah', 'Old Testament', 'Minor Prophets', 3),
    ('Haggai', 'Old Testament', 'Minor Prophets', 2),
    ('Zechariah', 'Old Testament', 'Minor Prophets', 14),
    ('Malachi', 'Old Testament', 'Minor Prophets', 4),
    ('Matthew', 'New Testament', 'Gospels', 28),
    ('Mark', 'New Testament', 'Gospels', 16),
    ('Luke', 'New Testament', 'Gospels', 24),
    ('John', 'New Testament', 'Gospels', 21),
    ('Acts', 'New Testament', 'Church History', 28),
    ('Romans', 'New Testament', 'Paul''s Epistles', 16),
    ('1 Corinthians', 'New Testament', 'Paul''s Epistles', 16),
    ('2 Corinthians', 'New Testament', 'Paul''s Epistles', 13),
    ('Galatians', 'New Testament', 'Paul''s Epistles', 6),
    ('Ephesians', 'New Testament', 'Paul''s Epistles', 6),
    ('Philippians', 'New Testament', 'Paul''s Epistles', 4),
    ('Colossians', 'New Testament', 'Paul''s Epistles', 4),
    ('1 Thessalonians', 'New Testament', 'Paul''s Epistles', 5),
    ('2 Thessalonians', 'New Testament', 'Paul''s Epistles', 3),
    ('1 Timothy', 'New Testament', 'Paul''s Epistles', 6),
    ('2 Timothy', 'New Testament', 'Paul''s Epistles', 4),
    ('Titus', 'New Testament', 'Paul''s Epistles', 3),
    ('Philemon', 'New Testament', 'Paul''s Epistles', 1),
    ('Hebrews', 'New Testament', 'General Epistles', 13),
    ('James', 'New Testament', 'General Epistles', 5),
    ('1 Peter', 'New Testament', 'General Epistles', 5),
    ('2 Peter', 'New Testament', 'General Epistles', 3),
    ('1 John', 'New Testament', 'General Epistles', 5),
    ('2 John', 'New Testament', 'General Epistles', 1),
    ('3 John', 'New Testament', 'General Epistles', 1),
    ('Jude', 'New Testament', 'General Epistles', 1),
    ('Revelation', 'New Testament', 'General Epistles', 22)
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS chapter_progress (
  user_id        INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
  cycle_id       INTEGER REFERENCES reading_cycles(cycle_id) ON DELETE CASCADE,
  book_id        INTEGER REFERENCES bible_books(book_id) ON DELETE CASCADE,
  pass_number    INTEGER NOT NULL DEFAULT 1,
  chapter_number INTEGER NOT NULL,
  logged_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tz_offset      SMALLINT,
  PRIMARY KEY (user_id, cycle_id, book_id, pass_number, chapter_number)
);

-- Minutes east of UTC where the chapter was logged, so its local day stays put when the
-- reader travels. NULL (rows from before this column) follows the viewer's offset instead.
ALTER TABLE chapter_progress ADD COLUMN IF NOT EXISTS tz_offset SMALLINT;

-- A book can be read more than once in a cycle: Reset starts a new pass instead of
-- deleting. Existing rows become pass 1; the key widens to take the pass in.
ALTER TABLE chapter_progress ADD COLUMN IF NOT EXISTS pass_number INTEGER NOT NULL DEFAULT 1;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.key_column_usage
    WHERE table_name = 'chapter_progress' AND constraint_name = 'chapter_progress_pkey'
      AND column_name = 'pass_number'
  ) THEN
    ALTER TABLE chapter_progress
      DROP CONSTRAINT chapter_progress_pkey,
      ADD PRIMARY KEY (user_id, cycle_id, book_id, pass_number, chapter_number);
  END IF;
END $$;

-- The pass a book is on. Its own table because a pass that was just started has no rows
-- yet. No row means pass 1.
CREATE TABLE IF NOT EXISTS book_passes (
  cycle_id     INTEGER REFERENCES reading_cycles(cycle_id) ON DELETE CASCADE,
  book_id      INTEGER REFERENCES bible_books(book_id) ON DELETE CASCADE,
  current_pass INTEGER NOT NULL,
  PRIMARY KEY (cycle_id, book_id)
);

-- Migrate existing chapter_progress.logged_at from TIMESTAMP to TIMESTAMPTZ
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'chapter_progress' AND column_name = 'logged_at'
      AND data_type = 'timestamp without time zone'
  ) THEN
    ALTER TABLE chapter_progress
      ALTER COLUMN logged_at TYPE TIMESTAMPTZ USING logged_at::TIMESTAMPTZ;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_chapter_progress_user_cycle_book
  ON chapter_progress(user_id, cycle_id, book_id);

CREATE INDEX IF NOT EXISTS idx_chapter_progress_user_logged_at
  ON chapter_progress(user_id, logged_at);

-- Drop tables superseded by chapter_progress
DROP TABLE IF EXISTS reading_log;
DROP TABLE IF EXISTS progress;
