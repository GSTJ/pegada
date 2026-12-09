jest.mock<Record<string, unknown>>("@/hooks/use-disable-swipe-back", () => ({
  useDisableSwipeBack: () => jest.fn(),
}));

import { labelText } from ".";

describe("labelText", () => {
  it("prints the raw value when no formatter is given", () => {
    expect(labelText(25, 301)).toBe("25");
  });

  it("runs the value through the formatter", () => {
    expect(labelText(25, 301, (km) => `${km / 5} mi`)).toBe("5 mi");
  });

  it("shows the infinity notch whatever the formatter says", () => {
    expect(labelText(301, 301, (km) => `${km} mi`)).toBe("∞");
  });
});
