-- RevenueCat webhooks arrive late, twice, and out of order. Each plan change
-- now records the timestamp of the event that caused it, and a change only
-- applies when its event is newer than this, so a retried EXPIRATION cannot
-- wipe premium after the RENEWAL that followed it. Nullable: rows that predate
-- the column have no event to compare against, and the first event wins.
ALTER TABLE "User" ADD COLUMN "planEventAt" TIMESTAMP(3);
