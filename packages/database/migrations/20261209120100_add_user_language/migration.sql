-- Pushes were translated with the language of whoever triggered them (the
-- sender's Accept-Language), and the re-engagement cron hardcoded pt-BR. The
-- language belongs to the person who receives the push, so it is stored on the
-- user and synced from the app.
ALTER TABLE "User" ADD COLUMN "language" TEXT;

-- Users located in Brazil get pt-BR. The geocoder stores the country as
-- display text in the phone's language, and a Portuguese phone writes it
-- "Brasil" (an English phone writes "Brazil", and that user most likely reads
-- English, so they are left for the app to sync). Anyone else stays null until
-- the app syncs their real language.
UPDATE "User"
SET "language" = 'pt-BR'
WHERE lower(trim("country")) IN ('br', 'brasil');
