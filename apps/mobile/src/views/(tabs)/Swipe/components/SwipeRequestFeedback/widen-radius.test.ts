import { hasAttributePreferences } from "./widen-radius";

describe("hasAttributePreferences", () => {
  it.each([
    { preferredBreedId: "breed-1" },
    { preferredColor: "BLACK" },
    { preferredSize: "SMALL" },
    { preferredMinAge: 2 },
    { preferredMaxAge: 8 },
  ])("is true for %j", (dog) => {
    expect(hasAttributePreferences(dog)).toBe(true);
  });
});
