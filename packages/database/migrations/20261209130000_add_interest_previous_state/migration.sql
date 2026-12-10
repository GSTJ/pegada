-- A Premium rewind has to put an Interest back the way it was, including the
-- like it counted against the daily limit. This holds the state the latest
-- swipe replaced; the rewind clears it, so repeating a rewind is a no-op.
ALTER TABLE "Interest" ADD COLUMN "previousState" JSONB;

-- The like push is remembered per pair, outside the Interest a rewind deletes,
-- so an undo followed by a re-like does not send the same push twice.
CREATE TABLE "LikePush" (
    "requesterId" TEXT NOT NULL,
    "responderId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LikePush_pkey" PRIMARY KEY ("requesterId","responderId")
);
