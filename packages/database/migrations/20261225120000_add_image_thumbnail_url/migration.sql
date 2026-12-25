-- The Messages tab and the chat header draw every photo in a box of at most
-- 80x100 points, and downloaded the full 1080x1920 photo for it. The image job
-- now stores a small copy next to the original and keeps its URL here.
--
-- Null means there is no small copy (a photo from before this column, or one
-- whose copy failed) and the app shows the original, as it always did. A
-- nullable column with no default only touches the catalog, so no row is
-- rewritten and nothing is locked for longer than an instant.
ALTER TABLE "Image" ADD COLUMN "thumbnailUrl" TEXT;
