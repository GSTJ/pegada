-- A Premium rewind has to put an Interest back the way it was, including the
-- like it counted against the daily limit. This holds the state the latest
-- swipe replaced; the rewind clears it, so repeating a rewind is a no-op.
ALTER TABLE "Interest" ADD COLUMN "previousState" JSONB;
