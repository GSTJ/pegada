type EmptyStateInput = {
  /** Which kind of empty the server measured, or null for the plain one. */
  reason: "filters" | "sparse" | null;
  city: string | null | undefined;
  /** Dogs within 25 km, for the sparse message. */
  nearby: number;
  /** That 25 km, already in the device's unit: "25 km" or "16 mi". */
  nearbyRadius: string;
};

type Copy<Key extends string, Params = undefined> = Params extends undefined
  ? { key: Key; params?: undefined }
  : { key: Key; params: Params };

type TitleCopy =
  | Copy<"swipeRequestFeedback.emptyTitle">
  | Copy<"swipeRequestFeedback.filtersTitle">
  | Copy<"swipeRequestFeedback.sparseTitle", { city: string }>
  | Copy<"swipeRequestFeedback.sparseTitleNoCity">;

type DescriptionCopy =
  | Copy<"swipeRequestFeedback.emptyDescription">
  | Copy<"swipeRequestFeedback.filtersDescription">
  | Copy<
      "swipeRequestFeedback.sparseCount",
      { count: number; distance: string }
    >
  | Copy<"swipeRequestFeedback.sparseFirst">;

const getSparseTitle = (city: string | null | undefined): TitleCopy =>
  city
    ? { key: "swipeRequestFeedback.sparseTitle", params: { city } }
    : { key: "swipeRequestFeedback.sparseTitleNoCity" };

const getSparseDescription = (
  nearby: number,
  nearbyRadius: string,
): DescriptionCopy =>
  nearby > 0
    ? {
        key: "swipeRequestFeedback.sparseCount",
        params: { count: nearby, distance: nearbyRadius },
      }
    : { key: "swipeRequestFeedback.sparseFirst" };

/** The headline of the empty deck, from why the server says it is empty. */
export const getEmptyTitle = ({ reason, city }: EmptyStateInput): TitleCopy => {
  if (reason === "filters") return { key: "swipeRequestFeedback.filtersTitle" };
  if (reason === "sparse") return getSparseTitle(city);

  return { key: "swipeRequestFeedback.emptyTitle" };
};

/** The line under it. */
export const getEmptyDescription = ({
  reason,
  nearby,
  nearbyRadius,
}: EmptyStateInput): DescriptionCopy => {
  if (reason === "filters") {
    return { key: "swipeRequestFeedback.filtersDescription" };
  }
  if (reason === "sparse") return getSparseDescription(nearby, nearbyRadius);

  return { key: "swipeRequestFeedback.emptyDescription" };
};
