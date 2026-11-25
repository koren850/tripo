-- v4: each person's language ("en" or one of the trip's languages)
ALTER TABLE people ADD COLUMN lang TEXT NOT NULL DEFAULT 'en';
