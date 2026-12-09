-- Likes You reads the likes a dog has received, newest first, a page at a time.
-- Without this the planner walks every row of Interest_responderId_idx and sorts.
CREATE INDEX "interest_responder_received_idx" ON "Interest"("responderId", "lastPositiveAt" DESC, "id");
